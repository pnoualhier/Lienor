from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
import pyotp
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_auth_context, get_role_permissions
from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import (
    constant_time_equals,
    decrypt_mfa_secret,
    encrypt_mfa_secret,
    generate_recovery_codes,
    hash_password,
    hash_token,
    normalize_recovery_code,
    password_needs_rehash,
    validate_password_policy,
    verify_password,
)
from app.models.foundation import (
    FamilyMember,
    Invitation,
    PasswordResetToken,
    UserSession,
)
from app.schemas.auth import (
    AuthMeResponse,
    LoginRequest,
    LoginResponse,
    MessageResponse,
    MfaDisableRequest,
    MfaEnableRequest,
    MfaEnableResponse,
    MfaSetupResponse,
    MfaVerifyRequest,
    PasswordResetConsumeRequest,
    RegisterByInvitationRequest,
)
from app.services.audit import record_audit_event
from app.services.auth import (
    build_member_summary,
    client_rate_key,
    create_session,
    is_rate_limited,
    record_login_attempt,
    revoke_all_member_sessions,
    summarize_user_agent,
)
from app.services.synapse_admin import (
    SynapseAdminClient,
    SynapseProvisionError,
    format_matrix_user_id,
)

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", response_model=LoginResponse, status_code=status.HTTP_201_CREATED)
async def register_by_invitation(
    payload: RegisterByInvitationRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> LoginResponse:
    """Create a family account strictly from a valid single-use invitation token."""
    policy_error = validate_password_policy(payload.password)
    if policy_error:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=policy_error)

    now = datetime.now(timezone.utc)
    token_digest = hash_token(payload.invitation_token)

    # Atomic row lock prevents concurrent double consumption of the same invitation
    inv_result = await db.execute(
        select(Invitation)
        .where(Invitation.token_hash == token_digest)
        .with_for_update()
    )
    invitation = inv_result.scalar_one_or_none()
    if invitation is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invitation invalide. L’inscription publique est désactivée.",
        )
    if invitation.status == "revoked":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cette invitation a été révoquée.",
        )
    if invitation.status == "consumed":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cette invitation a déjà été utilisée.",
        )
    if invitation.expires_at <= now or invitation.status == "expired":
        invitation.status = "expired"
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cette invitation a expiré.",
        )

    existing_user = await db.execute(
        select(FamilyMember).where(FamilyMember.username == payload.username)
    )
    if existing_user.scalar_one_or_none() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cet identifiant est déjà utilisé.",
        )

    display_name = f"{payload.first_name.strip()} {payload.last_name.strip()}".strip()
    if len(display_name) > 120:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Le nom d’affichage combiné ne doit pas dépasser 120 caractères.",
        )
    matrix_user_id: str | None = None
    matrix_status = "pending"
    matrix_error: str | None = None
    matrix_warning: str | None = None

    synapse = SynapseAdminClient()
    try:
        candidate_mxid = format_matrix_user_id(payload.username)
        await synapse.provision_user(
            matrix_user_id=candidate_mxid,
            display_name=display_name,
            password=payload.password,
            is_admin=False,
        )
        matrix_user_id = candidate_mxid
        matrix_status = "provisioned"
    except SynapseProvisionError as exc:
        if exc.code == "MATRIX_USER_EXISTS":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Cet identifiant Matrix existe déjà. Choisissez un autre identifiant.",
            ) from exc
        matrix_status = "failed"
        matrix_error = exc.code
        matrix_warning = (
            "Votre compte Lienor est créé, mais le provisionnement de votre identité Matrix "
            "a été différé. Un administrateur pourra le relancer."
        )

    member = FamilyMember(
        username=payload.username,
        password_hash=hash_password(payload.password),
        first_name=payload.first_name.strip(),
        last_name=payload.last_name.strip(),
        display_name=display_name,
        role=invitation.intended_role,
        status="active",
        matrix_user_id=matrix_user_id,
        matrix_provision_status=matrix_status,
        matrix_provision_error=matrix_error,
    )
    db.add(member)
    await db.flush()

    invitation.status = "consumed"
    invitation.consumed_at = now
    invitation.accepted_by_id = member.id

    session, raw_session_token = await create_session(
        db,
        member=member,
        device_name=payload.device_name,
        user_agent_summary=summarize_user_agent(request),
    )

    await record_audit_event(
        db,
        event_type="INVITATION_ACCEPTED",
        actor_id=member.id,
        target_member_id=member.id,
        target_invitation_id=invitation.id,
        metadata={
            "role": member.role,
            "matrix_status": matrix_status,
        },
    )
    await db.commit()
    await db.refresh(member)

    permissions = sorted(await get_role_permissions(db, member.role))
    return LoginResponse(
        mfa_required=False,
        access_token=raw_session_token,
        expires_at=session.expires_at,
        member=build_member_summary(member),
        permissions=permissions,
        matrix_warning=matrix_warning,
    )


@router.post("/login", response_model=LoginResponse)
async def login(
    payload: LoginRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> LoginResponse:
    settings = get_settings()
    rate_key = client_rate_key(request)
    if await is_rate_limited(db, payload.username, rate_key):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Trop de tentatives. Veuillez patienter avant de réessayer.",
        )

    now = datetime.now(timezone.utc)
    result = await db.execute(
        select(FamilyMember).where(FamilyMember.username == payload.username)
    )
    member = result.scalar_one_or_none()

    if member is not None and member.locked_until is not None and member.locked_until > now:
        await record_login_attempt(
            db, identifier=payload.username, client_key=rate_key, succeeded=False
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Compte temporairement verrouillé suite à plusieurs tentatives infructueuses.",
        )

    if member is None or not verify_password(payload.password, member.password_hash):
        await record_login_attempt(
            db, identifier=payload.username, client_key=rate_key, succeeded=False
        )
        if member is not None:
            member.failed_login_attempts += 1
            if member.failed_login_attempts >= settings.login_max_attempts:
                member.locked_until = now + timedelta(minutes=settings.login_lockout_minutes)
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Identifiant ou mot de passe incorrect.",
        )

    if member.status != "active":
        await record_login_attempt(
            db, identifier=payload.username, client_key=rate_key, succeeded=False
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Ce compte familial est suspendu ou désactivé.",
        )

    # Upgrade Argon2id hash parameters transparently when needed
    if password_needs_rehash(member.password_hash):
        member.password_hash = hash_password(payload.password)

    member.failed_login_attempts = 0
    member.locked_until = None
    await record_login_attempt(
        db, identifier=payload.username, client_key=rate_key, succeeded=True
    )

    if member.mfa_enabled and member.mfa_secret_encrypted:
        _challenge_session, challenge_token = await create_session(
            db,
            member=member,
            device_name=payload.device_name,
            user_agent_summary=summarize_user_agent(request),
            session_type="mfa_challenge",
        )
        await db.commit()
        return LoginResponse(
            mfa_required=True,
            challenge_token=challenge_token,
        )

    session, raw_token = await create_session(
        db,
        member=member,
        device_name=payload.device_name,
        user_agent_summary=summarize_user_agent(request),
    )
    await db.commit()

    permissions = sorted(await get_role_permissions(db, member.role))
    return LoginResponse(
        mfa_required=False,
        access_token=raw_token,
        expires_at=session.expires_at,
        member=build_member_summary(member),
        permissions=permissions,
    )


@router.post("/mfa/verify", response_model=LoginResponse)
async def verify_mfa_login(
    payload: MfaVerifyRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> LoginResponse:
    now = datetime.now(timezone.utc)
    challenge_digest = hash_token(payload.challenge_token)
    res = await db.execute(
        select(UserSession, FamilyMember)
        .join(FamilyMember, UserSession.member_id == FamilyMember.id)
        .where(
            UserSession.token_hash == challenge_digest,
            UserSession.session_type == "mfa_challenge",
        )
        .with_for_update()
    )
    row = res.first()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Défi MFA invalide ou expiré.",
        )

    challenge, member = row
    if challenge.revoked_at is not None or challenge.expires_at <= now or member.status != "active":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Défi MFA expiré. Veuillez vous reconnecter.",
        )

    if await is_rate_limited(db, member.username, client_rate_key(request)):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Trop de tentatives MFA. Veuillez patienter avant de réessayer.",
        )

    if not member.mfa_enabled or not member.mfa_secret_encrypted:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="L’authentification multifacteur n’est pas active sur ce compte.",
        )

    cleaned_code = normalize_recovery_code(payload.code)
    secret = decrypt_mfa_secret(member.mfa_secret_encrypted)
    totp = pyotp.TOTP(secret)
    verified = totp.verify(cleaned_code, valid_window=1)

    used_recovery = False
    if not verified:
        recovery_digest = hash_token(cleaned_code)
        hashes = list(member.mfa_recovery_hashes or [])
        for idx, stored in enumerate(hashes):
            if constant_time_equals(recovery_digest, stored):
                hashes.pop(idx)
                member.mfa_recovery_hashes = hashes
                verified = True
                used_recovery = True
                break

    if not verified:
        await record_login_attempt(
            db,
            identifier=member.username,
            client_key=client_rate_key(request),
            succeeded=False,
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Code de vérification invalide.",
        )

    challenge.revoked_at = now
    challenge.revoke_reason = "mfa_completed"

    session, raw_token = await create_session(
        db,
        member=member,
        device_name=payload.device_name,
        user_agent_summary=summarize_user_agent(request),
    )
    if used_recovery:
        await record_audit_event(
            db,
            event_type="MFA_RECOVERY_CODE_USED",
            actor_id=member.id,
            target_member_id=member.id,
            metadata={"remaining_codes": len(member.mfa_recovery_hashes or [])},
        )
    await db.commit()

    permissions = sorted(await get_role_permissions(db, member.role))
    return LoginResponse(
        mfa_required=False,
        access_token=raw_token,
        expires_at=session.expires_at,
        member=build_member_summary(member),
        permissions=permissions,
    )


@router.post("/logout", response_model=MessageResponse)
async def logout(
    context: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    context.session.revoked_at = datetime.now(timezone.utc)
    context.session.revoke_reason = "logout"
    await db.commit()
    return MessageResponse(message="Session fermée avec succès.")


@router.get("/me", response_model=AuthMeResponse)
async def get_me(context: AuthContext = Depends(get_auth_context)) -> AuthMeResponse:
    return AuthMeResponse(
        member=build_member_summary(context.member),
        permissions=sorted(context.permissions),
        session_id=context.session.id,
        session_expires_at=context.session.expires_at,
    )


@router.post("/password-reset/consume", response_model=MessageResponse)
async def consume_password_reset(
    payload: PasswordResetConsumeRequest,
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    policy_error = validate_password_policy(payload.new_password)
    if policy_error:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=policy_error)

    now = datetime.now(timezone.utc)
    digest = hash_token(payload.reset_token)
    res = await db.execute(
        select(PasswordResetToken, FamilyMember)
        .join(FamilyMember, PasswordResetToken.member_id == FamilyMember.id)
        .where(PasswordResetToken.token_hash == digest)
        .with_for_update()
    )
    row = res.first()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Lien de réinitialisation invalide.",
        )

    reset_entry, member = row
    if member.status != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Ce compte familial est suspendu ou désactivé.",
        )
    if reset_entry.used_at is not None or reset_entry.expires_at <= now:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Ce lien de réinitialisation est expiré ou déjà utilisé.",
        )

    member.password_hash = hash_password(payload.new_password)
    member.failed_login_attempts = 0
    member.locked_until = None
    reset_entry.used_at = now

    # Revoke all active Lienor sessions after a password reset
    await revoke_all_member_sessions(db, member.id, reason="password_reset")

    # Mark any other pending reset tokens for this member as used
    await db.execute(
        update(PasswordResetToken)
        .where(
            PasswordResetToken.member_id == member.id,
            PasswordResetToken.used_at.is_(None),
            PasswordResetToken.id != reset_entry.id,
        )
        .values(used_at=now)
    )

    matrix_warning = False
    if member.matrix_user_id and member.matrix_provision_status == "provisioned":
        synapse = SynapseAdminClient()
        if synapse.is_configured:
            try:
                await synapse.sync_password(member.matrix_user_id, payload.new_password)
            except SynapseProvisionError:
                matrix_warning = True

    await record_audit_event(
        db,
        event_type="PASSWORD_RESET_COMPLETED",
        actor_id=member.id,
        target_member_id=member.id,
        metadata={"matrix_sync_warning": matrix_warning},
    )
    await db.commit()

    return MessageResponse(
        message=(
            "Mot de passe mis à jour. Toutes vos sessions précédentes ont été fermées."
            if not matrix_warning
            else "Mot de passe Lienor mis à jour, mais la synchronisation Matrix est à vérifier."
        )
    )


@router.post("/mfa/setup", response_model=MfaSetupResponse)
async def setup_mfa(
    context: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
) -> MfaSetupResponse:
    if context.member.mfa_enabled:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="La double authentification est déjà activée.",
        )

    secret = pyotp.random_base32()
    context.member.mfa_secret_encrypted = encrypt_mfa_secret(secret)
    await db.commit()

    totp = pyotp.TOTP(secret)
    otpauth_uri = totp.provisioning_uri(
        name=context.member.username,
        issuer_name="Lienor",
    )
    return MfaSetupResponse(secret=secret, otpauth_uri=otpauth_uri)


@router.post("/mfa/enable", response_model=MfaEnableResponse)
async def enable_mfa(
    payload: MfaEnableRequest,
    context: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
) -> MfaEnableResponse:
    if not context.member.mfa_secret_encrypted:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Veuillez d’abord initialiser la configuration MFA.",
        )

    secret = decrypt_mfa_secret(context.member.mfa_secret_encrypted)
    totp = pyotp.TOTP(secret)
    if not totp.verify(payload.code.strip().replace(" ", ""), valid_window=1):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Code TOTP invalide. Vérifiez l’heure de votre appareil.",
        )

    raw_codes = generate_recovery_codes(8)
    context.member.mfa_enabled = True
    context.member.mfa_recovery_hashes = [
        hash_token(normalize_recovery_code(c)) for c in raw_codes
    ]
    await record_audit_event(
        db,
        event_type="MFA_ENABLED",
        actor_id=context.member.id,
        target_member_id=context.member.id,
    )
    await db.commit()

    return MfaEnableResponse(enabled=True, recovery_codes=raw_codes)


@router.post("/mfa/disable", response_model=MessageResponse)
async def disable_mfa(
    payload: MfaDisableRequest,
    context: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    if not verify_password(payload.current_password, context.member.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Mot de passe actuel incorrect.",
        )

    context.member.mfa_enabled = False
    context.member.mfa_secret_encrypted = None
    context.member.mfa_recovery_hashes = []
    await record_audit_event(
        db,
        event_type="MFA_DISABLED",
        actor_id=context.member.id,
        target_member_id=context.member.id,
    )
    await db.commit()

    return MessageResponse(message="Double authentification désactivée.")
