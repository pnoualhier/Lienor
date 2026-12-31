from datetime import datetime, timedelta, timezone
import hashlib
import uuid

from fastapi import Request
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.security import generate_secure_token, hash_token
from app.models.foundation import FamilyMember, LoginAttempt, UserSession
from app.schemas.auth import MemberSummary, PrivacyPreferences


def summarize_user_agent(request: Request) -> str:
    raw = (request.headers.get("user-agent") or "").strip()
    return raw[:155] if raw else "Client inconnu"


def client_rate_key(request: Request) -> str:
    # Caddy overwrites X-Real-IP on the internal reverse-proxy hop. Never trust
    # the client-supplied X-Forwarded-For chain for rate limiting.
    ip = request.headers.get("x-real-ip", "").strip()
    if not ip:
        ip = request.client.host if request.client else "unknown"
    return hashlib.sha256(ip.encode("utf-8")).hexdigest()


def build_member_summary(member: FamilyMember) -> MemberSummary:
    prefs_raw = member.privacy_preferences or {}
    prefs = PrivacyPreferences(
        show_birth_date=bool(prefs_raw.get("show_birth_date", True)),
        show_bio=bool(prefs_raw.get("show_bio", True)),
        visible_to_guests=bool(prefs_raw.get("visible_to_guests", False)),
    )
    avatar_url = (
        f"/api/v1/profile/avatars/{member.avatar_filename}" if member.avatar_filename else None
    )
    return MemberSummary(
        id=member.id,
        username=member.username,
        first_name=member.first_name,
        last_name=member.last_name,
        display_name=member.display_name,
        role=member.role,  # type: ignore[arg-type]
        status=member.status,  # type: ignore[arg-type]
        matrix_user_id=member.matrix_user_id,
        matrix_provision_status=member.matrix_provision_status,
        matrix_provision_error=member.matrix_provision_error,
        avatar_url=avatar_url,
        bio=member.bio,
        birth_date=member.birth_date,
        privacy_preferences=prefs,
        mfa_enabled=member.mfa_enabled,
        joined_at=member.joined_at,
        suspended_at=member.suspended_at,
    )


async def is_rate_limited(db: AsyncSession, identifier: str, client_key: str) -> bool:
    settings = get_settings()
    window_start = datetime.now(timezone.utc) - timedelta(minutes=settings.login_lockout_minutes)

    res_id = await db.execute(
        select(func.count(LoginAttempt.id)).where(
            LoginAttempt.identifier == identifier,
            LoginAttempt.succeeded.is_(False),
            LoginAttempt.created_at >= window_start,
        )
    )
    id_failures = int(res_id.scalar_one() or 0)

    res_ip = await db.execute(
        select(func.count(LoginAttempt.id)).where(
            LoginAttempt.client_key == client_key,
            LoginAttempt.succeeded.is_(False),
            LoginAttempt.created_at >= window_start,
        )
    )
    ip_failures = int(res_ip.scalar_one() or 0)

    return id_failures >= settings.login_max_attempts or ip_failures >= (
        settings.login_max_attempts * 3
    )


async def record_login_attempt(
    db: AsyncSession,
    *,
    identifier: str,
    client_key: str,
    succeeded: bool,
) -> None:
    db.add(
        LoginAttempt(
            identifier=identifier[:64],
            client_key=client_key[:64],
            succeeded=succeeded,
        )
    )


async def create_session(
    db: AsyncSession,
    *,
    member: FamilyMember,
    device_name: str,
    user_agent_summary: str,
    session_type: str = "full",
) -> tuple[UserSession, str]:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    ttl = (
        timedelta(minutes=settings.mfa_challenge_ttl_minutes)
        if session_type == "mfa_challenge"
        else min(
            timedelta(hours=settings.session_ttl_hours),
            timedelta(days=settings.session_absolute_max_days),
        )
    )
    raw_token = generate_secure_token(32)
    session = UserSession(
        member_id=member.id,
        token_hash=hash_token(raw_token),
        session_type=session_type,
        device_name=device_name.strip()[:120] or "Navigateur",
        user_agent_summary=user_agent_summary,
        created_at=now,
        last_seen_at=now,
        expires_at=now + ttl,
    )
    db.add(session)
    await db.flush()
    return session, raw_token


async def revoke_all_member_sessions(
    db: AsyncSession,
    member_id: uuid.UUID,
    *,
    reason: str,
    exclude_session_id: uuid.UUID | None = None,
) -> int:
    now = datetime.now(timezone.utc)
    stmt = (
        update(UserSession)
        .where(
            UserSession.member_id == member_id,
            UserSession.revoked_at.is_(None),
        )
        .values(revoked_at=now, revoke_reason=reason)
    )
    if exclude_session_id is not None:
        stmt = stmt.where(UserSession.id != exclude_session_id)
    result = await db.execute(stmt)
    return int(result.rowcount or 0)
