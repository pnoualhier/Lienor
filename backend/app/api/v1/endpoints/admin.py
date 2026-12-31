from datetime import datetime, timedelta, timezone
from typing import Any
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import desc, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, require_permission
from app.core.config import get_settings
from app.core.database import get_db
from app.core.permissions import (
    DEFAULT_ROLE_PERMISSIONS,
    MODULE_PERMISSIONS_CATALOG,
    ROLES,
    is_valid_permission,
)
from app.core.security import generate_secure_token, hash_token
from app.models.foundation import (
    AppSetting,
    AuditLog,
    FamilyMember,
    ModulePermission,
    PasswordResetToken,
    UserSession,
)
from app.schemas.auth import (
    AuditLogItem,
    DevicesListResponse,
    FamilySettingsUpdateRequest,
    MatrixDeviceItem,
    MemberSummary,
    MessageResponse,
    PasswordResetIssuedResponse,
    PermissionUpdateRequest,
    RoleUpdateRequest,
    SessionDeviceItem,
)
from app.services.audit import record_audit_event
from app.services.auth import build_member_summary, revoke_all_member_sessions
from app.services.synapse_admin import (
    SynapseAdminClient,
    SynapseProvisionError,
    format_matrix_user_id,
)

router = APIRouter(prefix="/admin", tags=["admin"])


async def _count_active_owners(db: AsyncSession) -> int:
    res = await db.execute(
        select(func.count(FamilyMember.id)).where(
            FamilyMember.role == "owner",
            FamilyMember.status == "active",
        )
    )
    return int(res.scalar_one() or 0)


@router.get("/members", response_model=list[MemberSummary])
async def list_members(
    _context: AuthContext = Depends(require_permission("members", "read")),
    db: AsyncSession = Depends(get_db),
) -> list[MemberSummary]:
    res = await db.execute(select(FamilyMember).order_by(FamilyMember.joined_at))
    return [build_member_summary(m) for m in res.scalars().all()]


@router.patch("/members/{member_id}/role", response_model=MemberSummary)
async def update_member_role(
    member_id: uuid.UUID,
    payload: RoleUpdateRequest,
    context: AuthContext = Depends(require_permission("roles", "assign_member_guest")),
    db: AsyncSession = Depends(get_db),
) -> MemberSummary:
    res = await db.execute(select(FamilyMember).where(FamilyMember.id == member_id))
    target = res.scalar_one_or_none()
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Membre introuvable.")

    involves_elevated = target.role in ("owner", "admin") or payload.role in ("owner", "admin")
    if involves_elevated and "roles:assign_admin" not in context.permissions:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Seul un propriétaire peut modifier un rôle Administrateur ou Propriétaire.",
        )

    if target.role == "owner" and payload.role != "owner":
        if await _count_active_owners(db) <= 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Impossible de rétrograder le dernier propriétaire actif.",
            )

    old_role = target.role
    target.role = payload.role
    await record_audit_event(
        db,
        event_type="MEMBER_ROLE_CHANGED",
        actor_id=context.member.id,
        target_member_id=target.id,
        metadata={"from_role": old_role, "to_role": payload.role},
    )
    await db.commit()
    await db.refresh(target)
    return build_member_summary(target)


@router.post("/members/{member_id}/suspend", response_model=MemberSummary)
async def suspend_member(
    member_id: uuid.UUID,
    context: AuthContext = Depends(require_permission("members", "suspend")),
    db: AsyncSession = Depends(get_db),
) -> MemberSummary:
    res = await db.execute(select(FamilyMember).where(FamilyMember.id == member_id))
    target = res.scalar_one_or_none()
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Membre introuvable.")
    if target.id == context.member.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Vous ne pouvez pas suspendre votre propre compte.",
        )
    if target.role in ("owner", "admin") and "roles:assign_admin" not in context.permissions:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Seul un propriétaire peut suspendre un administrateur ou propriétaire.",
        )
    if target.role == "owner" and await _count_active_owners(db) <= 1:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Impossible de suspendre le dernier propriétaire actif.",
        )

    target.status = "suspended"
    target.suspended_at = datetime.now(timezone.utc)
    revoked_count = await revoke_all_member_sessions(db, target.id, reason="member_suspended")

    matrix_disabled = False
    matrix_error: str | None = None
    if target.matrix_user_id and target.matrix_provision_status == "provisioned":
        synapse = SynapseAdminClient()
        if synapse.is_configured:
            try:
                await synapse.deactivate_user(target.matrix_user_id, erase=False)
                target.matrix_provision_status = "disabled"
                matrix_disabled = True
            except SynapseProvisionError as exc:
                target.matrix_provision_error = exc.code
                matrix_error = exc.message

    await record_audit_event(
        db,
        event_type="MEMBER_SUSPENDED",
        actor_id=context.member.id,
        target_member_id=target.id,
        metadata={"revoked_sessions": revoked_count, "matrix_disabled": matrix_disabled},
    )
    await db.commit()
    await db.refresh(target)
    if matrix_error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Compte suspendu localement, mais désactivation Matrix impossible : {matrix_error}",
        )
    return build_member_summary(target)


@router.post("/members/{member_id}/reactivate", response_model=MemberSummary)
async def reactivate_member(
    member_id: uuid.UUID,
    context: AuthContext = Depends(require_permission("members", "reactivate")),
    db: AsyncSession = Depends(get_db),
) -> MemberSummary:
    res = await db.execute(select(FamilyMember).where(FamilyMember.id == member_id))
    target = res.scalar_one_or_none()
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Membre introuvable.")
    if target.role in ("owner", "admin") and "roles:assign_admin" not in context.permissions:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Seul un propriétaire peut réactiver un administrateur ou propriétaire.",
        )

    target.status = "active"
    target.suspended_at = None
    target.failed_login_attempts = 0
    target.locked_until = None

    matrix_reactivated = False
    matrix_error: str | None = None
    if target.matrix_user_id and target.matrix_provision_status == "disabled":
        synapse = SynapseAdminClient()
        if synapse.is_configured:
            try:
                await synapse.reactivate_user(target.matrix_user_id)
                target.matrix_provision_status = "provisioned"
                target.matrix_provision_error = None
                matrix_reactivated = True
            except SynapseProvisionError as exc:
                target.matrix_provision_error = exc.code
                matrix_error = exc.message

    await record_audit_event(
        db,
        event_type="MEMBER_REACTIVATED",
        actor_id=context.member.id,
        target_member_id=target.id,
        metadata={"matrix_reactivated": matrix_reactivated},
    )
    await db.commit()
    await db.refresh(target)
    if matrix_error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Compte réactivé localement, mais réactivation Matrix impossible : {matrix_error}",
        )
    return build_member_summary(target)


@router.post("/members/{member_id}/password-reset", response_model=PasswordResetIssuedResponse)
async def issue_password_reset(
    member_id: uuid.UUID,
    context: AuthContext = Depends(require_permission("members", "reset_password")),
    db: AsyncSession = Depends(get_db),
) -> PasswordResetIssuedResponse:
    res = await db.execute(select(FamilyMember).where(FamilyMember.id == member_id))
    target = res.scalar_one_or_none()
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Membre introuvable.")
    if target.role in ("owner", "admin") and "roles:assign_admin" not in context.permissions:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Seul un propriétaire peut réinitialiser le mot de passe d’un administrateur ou propriétaire.",
        )

    settings = get_settings()
    raw_token = generate_secure_token(32)
    expires_at = datetime.now(timezone.utc) + timedelta(
        minutes=settings.password_reset_ttl_minutes
    )
    db.add(
        PasswordResetToken(
            member_id=target.id,
            token_hash=hash_token(raw_token),
            created_by_id=context.member.id,
            expires_at=expires_at,
        )
    )
    await record_audit_event(
        db,
        event_type="PASSWORD_RESET_ISSUED",
        actor_id=context.member.id,
        target_member_id=target.id,
    )
    await db.commit()

    base_url = settings.public_app_url or ""
    reset_url = (
        f"{base_url}/reinitialisation#token={raw_token}"
        if base_url
        else f"/reinitialisation#token={raw_token}"
    )
    return PasswordResetIssuedResponse(
        member_id=target.id,
        reset_token=raw_token,
        reset_url=reset_url,
        expires_at=expires_at,
    )


@router.post("/members/{member_id}/matrix/retry", response_model=MemberSummary)
async def retry_matrix_provisioning(
    member_id: uuid.UUID,
    context: AuthContext = Depends(require_permission("members", "retry_matrix")),
    db: AsyncSession = Depends(get_db),
) -> MemberSummary:
    res = await db.execute(select(FamilyMember).where(FamilyMember.id == member_id))
    target = res.scalar_one_or_none()
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Membre introuvable.")
    if target.role in ("owner", "admin") and "roles:assign_admin" not in context.permissions:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Seul un propriétaire peut relancer le provisionnement Matrix d’un administrateur ou propriétaire.",
        )
    if target.matrix_provision_status == "provisioned":
        return build_member_summary(target)

    synapse = SynapseAdminClient()
    temp_password = generate_secure_token(24)
    try:
        mxid = target.matrix_user_id or format_matrix_user_id(target.username)
        if await synapse.user_exists(mxid):
            target.matrix_provision_status = "failed"
            target.matrix_provision_error = "MATRIX_USER_EXISTS"
            await db.commit()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Cet identifiant Matrix existe déjà et ne peut pas être lié automatiquement.",
            )
        await synapse.provision_user(
            matrix_user_id=mxid,
            display_name=target.display_name,
            password=temp_password,
            is_admin=False,
        )
        target.matrix_user_id = mxid
        target.matrix_provision_status = "provisioned"
        target.matrix_provision_error = None
    except SynapseProvisionError as exc:
        target.matrix_provision_status = "failed"
        target.matrix_provision_error = exc.code
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=exc.message,
        ) from exc

    await record_audit_event(
        db,
        event_type="MATRIX_IDENTITY_PROVISIONED",
        actor_id=context.member.id,
        target_member_id=target.id,
    )
    await db.commit()
    await db.refresh(target)
    return build_member_summary(target)


@router.get("/members/{member_id}/devices", response_model=DevicesListResponse)
async def admin_list_member_devices(
    member_id: uuid.UUID,
    _context: AuthContext = Depends(require_permission("devices", "manage_any")),
    db: AsyncSession = Depends(get_db),
) -> DevicesListResponse:
    res_member = await db.execute(select(FamilyMember).where(FamilyMember.id == member_id))
    target = res_member.scalar_one_or_none()
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Membre introuvable.")
    if target.role in ("owner", "admin") and "roles:assign_admin" not in _context.permissions:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Seul un propriétaire peut consulter les appareils d’un administrateur ou propriétaire.",
        )

    now = datetime.now(timezone.utc)
    res_sessions = await db.execute(
        select(UserSession)
        .where(
            UserSession.member_id == target.id,
            UserSession.session_type == "full",
            UserSession.revoked_at.is_(None),
            UserSession.expires_at > now,
        )
        .order_by(desc(UserSession.last_seen_at))
    )
    sessions = [
        SessionDeviceItem(
            id=s.id,
            device_name=s.device_name,
            user_agent_summary=s.user_agent_summary,
            matrix_device_id=s.matrix_device_id,
            created_at=s.created_at,
            last_seen_at=s.last_seen_at,
            expires_at=s.expires_at,
            is_current=False,
        )
        for s in res_sessions.scalars().all()
    ]

    matrix_devices: list[MatrixDeviceItem] = []
    matrix_available = False
    matrix_note: str | None = None
    if target.matrix_user_id and target.matrix_provision_status == "provisioned":
        synapse = SynapseAdminClient()
        if synapse.is_configured:
            try:
                raw = await synapse.list_devices(target.matrix_user_id)
                matrix_devices = [
                    MatrixDeviceItem(
                        device_id=d.device_id,
                        display_name=d.display_name,
                        last_seen_ts=d.last_seen_ts,
                    )
                    for d in raw
                ]
                matrix_available = True
            except SynapseProvisionError as exc:
                matrix_note = exc.message

    return DevicesListResponse(
        sessions=sessions,
        matrix_devices=matrix_devices,
        matrix_available=matrix_available,
        matrix_note=matrix_note,
    )


@router.post("/members/{member_id}/devices/revoke-all", response_model=MessageResponse)
async def admin_revoke_member_devices(
    member_id: uuid.UUID,
    context: AuthContext = Depends(require_permission("devices", "manage_any")),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    res = await db.execute(select(FamilyMember).where(FamilyMember.id == member_id))
    target = res.scalar_one_or_none()
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Membre introuvable.")
    if target.role in ("owner", "admin") and "roles:assign_admin" not in context.permissions:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Seul un propriétaire peut révoquer les appareils d’un administrateur ou propriétaire.",
        )

    revoked_sessions = await revoke_all_member_sessions(
        db, target.id, reason="admin_revoked_all"
    )
    revoked_matrix = 0
    matrix_error: str | None = None
    if target.matrix_user_id and target.matrix_provision_status == "provisioned":
        synapse = SynapseAdminClient()
        if synapse.is_configured:
            try:
                revoked_matrix = await synapse.delete_all_devices(target.matrix_user_id)
            except SynapseProvisionError as exc:
                matrix_error = exc.message

    await record_audit_event(
        db,
        event_type="ADMIN_DEVICES_REVOKED",
        actor_id=context.member.id,
        target_member_id=target.id,
        metadata={"sessions": revoked_sessions, "matrix_devices": revoked_matrix},
    )
    await db.commit()
    if matrix_error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Sessions Lienor révoquées, mais appareils Matrix non révoqués : {matrix_error}",
        )
    return MessageResponse(
        message=f"{revoked_sessions} session(s) Lienor et {revoked_matrix} appareil(s) Matrix révoqués."
    )


@router.get("/settings")
async def get_family_settings(
    _context: AuthContext = Depends(require_permission("family_settings", "read")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    settings = get_settings()
    res = await db.execute(select(AppSetting))
    stored = {row.key: row.value.get("value") for row in res.scalars().all()}
    return {
        "family_name": stored.get("family_name", "Famille"),
        "default_invitation_ttl_hours": stored.get(
            "default_invitation_ttl_hours", settings.invite_default_ttl_hours
        ),
        "allow_guest_directory": bool(stored.get("allow_guest_directory", False)),
    }


@router.patch("/settings", response_model=MessageResponse)
async def update_family_settings(
    payload: FamilySettingsUpdateRequest,
    context: AuthContext = Depends(require_permission("family_settings", "update")),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    updates = payload.model_dump(exclude_none=True)
    for key, val in updates.items():
        stmt = (
            insert(AppSetting)
            .values(key=key, value={"value": val}, updated_by_id=context.member.id)
            .on_conflict_do_update(
                index_elements=[AppSetting.key],
                set_={"value": {"value": val}, "updated_by_id": context.member.id},
            )
        )
        await db.execute(stmt)

    await record_audit_event(
        db,
        event_type="SETTINGS_UPDATED",
        actor_id=context.member.id,
        metadata={"keys": sorted(updates.keys())},
    )
    await db.commit()
    return MessageResponse(message="Paramètres familiaux enregistrés.")


@router.get("/permissions")
async def get_permissions_matrix(
    _context: AuthContext = Depends(require_permission("permissions", "read")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    res = await db.execute(select(ModulePermission))
    overrides = {(r.role, r.module, r.action): r.allowed for r in res.scalars().all()}
    matrix: dict[str, dict[str, bool]] = {}
    for role in ROLES:
        role_map: dict[str, bool] = {}
        defaults = DEFAULT_ROLE_PERMISSIONS.get(role, set())
        for module, actions in MODULE_PERMISSIONS_CATALOG.items():
            for action in actions:
                key = f"{module}:{action}"
                role_map[key] = overrides.get((role, module, action), key in defaults)
        matrix[role] = role_map
    return {
        "roles": list(ROLES),
        "catalog": {k: list(v) for k, v in MODULE_PERMISSIONS_CATALOG.items()},
        "matrix": matrix,
    }


@router.patch("/permissions", response_model=MessageResponse)
async def update_permission(
    payload: PermissionUpdateRequest,
    context: AuthContext = Depends(require_permission("permissions", "update")),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    if not is_valid_permission(payload.module, payload.action):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Permission ou module inconnu.",
        )
    if payload.role == "owner" and not payload.allowed and payload.module in ("permissions", "roles"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Impossible de retirer les droits de gouvernance au propriétaire.",
        )

    stmt = (
        insert(ModulePermission)
        .values(
            role=payload.role,
            module=payload.module,
            action=payload.action,
            allowed=payload.allowed,
            updated_by_id=context.member.id,
        )
        .on_conflict_do_update(
            index_elements=[ModulePermission.role, ModulePermission.module, ModulePermission.action],
            set_={"allowed": payload.allowed, "updated_by_id": context.member.id},
        )
    )
    await db.execute(stmt)
    await record_audit_event(
        db,
        event_type="PERMISSION_UPDATED",
        actor_id=context.member.id,
        metadata={
            "role": payload.role,
            "permission": f"{payload.module}:{payload.action}",
            "allowed": payload.allowed,
        },
    )
    await db.commit()
    return MessageResponse(message="Permission mise à jour.")


@router.get("/audit", response_model=list[AuditLogItem])
async def list_audit_logs(
    _context: AuthContext = Depends(require_permission("audit", "read")),
    db: AsyncSession = Depends(get_db),
) -> list[AuditLogItem]:
    res = await db.execute(select(AuditLog).order_by(desc(AuditLog.created_at)).limit(100))
    return [
        AuditLogItem(
            id=row.id,
            event_type=row.event_type,
            actor_id=row.actor_id,
            target_member_id=row.target_member_id,
            target_invitation_id=row.target_invitation_id,
            metadata=row.metadata_ or {},
            created_at=row.created_at,
        )
        for row in res.scalars().all()
    ]
