from dataclasses import dataclass
from datetime import datetime, timezone

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.permissions import compute_effective_permissions
from app.core.security import hash_token
from app.models.foundation import FamilyMember, ModulePermission, UserSession


@dataclass
class AuthContext:
    member: FamilyMember
    session: UserSession
    permissions: set[str]


async def get_role_permissions(db: AsyncSession, role: str) -> set[str]:
    result = await db.execute(
        select(ModulePermission.module, ModulePermission.action, ModulePermission.allowed).where(
            ModulePermission.role == role
        )
    )
    overrides = [(row[0], row[1], row[2]) for row in result.all()]
    return compute_effective_permissions(role, overrides)


async def get_auth_context(
    authorization: str | None = Header(default=None),
    db: AsyncSession = Depends(get_db),
) -> AuthContext:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentification requise.",
        )

    raw_token = authorization.removeprefix("Bearer ").strip()
    if len(raw_token) < 20:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Jeton de session invalide.",
        )

    token_digest = hash_token(raw_token)
    now = datetime.now(timezone.utc)

    result = await db.execute(
        select(UserSession, FamilyMember)
        .join(FamilyMember, UserSession.member_id == FamilyMember.id)
        .where(
            UserSession.token_hash == token_digest,
            UserSession.session_type == "full",
        )
    )
    row = result.first()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session invalide ou expirée.",
        )

    session, member = row
    if session.revoked_at is not None or session.expires_at <= now:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expirée ou révoquée. Veuillez vous reconnecter.",
        )

    if member.status != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Ce compte familial est suspendu ou désactivé.",
        )

    session.last_seen_at = now
    await db.commit()

    permissions = await get_role_permissions(db, member.role)
    return AuthContext(member=member, session=session, permissions=permissions)


def require_permission(module: str, action: str | None = None):
    # Les endpoints historiques passent (module, action), les modules plus
    # récents utilisent la forme compacte "module:action".
    if action is None:
        module, separator, action = module.partition(":")
        if not separator or not module or not action:
            raise ValueError("Permission attendue sous la forme 'module:action'.")
    required = f"{module}:{action}"

    async def _dependency(context: AuthContext = Depends(get_auth_context)) -> AuthContext:
        if required not in context.permissions:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Permissions insuffisantes pour cette action.",
            )
        return context

    return _dependency
