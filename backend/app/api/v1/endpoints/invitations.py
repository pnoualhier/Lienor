from datetime import datetime, timedelta, timezone
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, require_permission
from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import generate_secure_token, hash_token
from app.models.foundation import AppSetting, Invitation
from app.schemas.auth import (
    InvitationCreatedResponse,
    InvitationCreateRequest,
    InvitationItem,
    InvitationValidateRequest,
    InvitationValidateResponse,
    MessageResponse,
)
from app.services.audit import record_audit_event

router = APIRouter(prefix="/invitations", tags=["invitations"])


def _effective_status(inv: Invitation, now: datetime) -> str:
    if inv.status == "pending" and inv.expires_at <= now:
        return "expired"
    return inv.status


def _to_item(inv: Invitation, now: datetime) -> InvitationItem:
    return InvitationItem(
        id=inv.id,
        recipient_label=inv.recipient_label,
        intended_role=inv.intended_role,  # type: ignore[arg-type]
        status=_effective_status(inv, now),  # type: ignore[arg-type]
        created_at=inv.created_at,
        expires_at=inv.expires_at,
        consumed_at=inv.consumed_at,
        revoked_at=inv.revoked_at,
        created_by_id=inv.created_by_id,
        accepted_by_id=inv.accepted_by_id,
    )


@router.post("/validate", response_model=InvitationValidateResponse)
async def validate_invitation(
    payload: InvitationValidateRequest,
    db: AsyncSession = Depends(get_db),
) -> InvitationValidateResponse:
    """Validate an invitation token sent via POST body (never URL query string)."""
    now = datetime.now(timezone.utc)
    digest = hash_token(payload.token)
    res = await db.execute(select(Invitation).where(Invitation.token_hash == digest))
    inv = res.scalar_one_or_none()
    if inv is None or inv.status != "pending" or inv.expires_at <= now:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invitation invalide, expirée, révoquée ou déjà utilisée.",
        )

    return InvitationValidateResponse(
        valid=True,
        intended_role=inv.intended_role,  # type: ignore[arg-type]
        recipient_label=inv.recipient_label,
        expires_at=inv.expires_at,
    )


@router.post("", response_model=InvitationCreatedResponse, status_code=status.HTTP_201_CREATED)
async def create_invitation(
    payload: InvitationCreateRequest,
    context: AuthContext = Depends(require_permission("invitations", "read")),
    db: AsyncSession = Depends(get_db),
) -> InvitationCreatedResponse:
    required_action = f"invitations:create_{payload.intended_role}"
    if required_action not in context.permissions:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Vous n’avez pas la permission de créer une invitation pour ce rôle.",
        )

    settings = get_settings()
    ttl_hours = payload.ttl_hours
    if ttl_hours is None:
        ttl_hours = settings.invite_default_ttl_hours
        setting_res = await db.execute(
            select(AppSetting).where(AppSetting.key == "default_invitation_ttl_hours")
        )
        setting = setting_res.scalar_one_or_none()
        if setting is not None:
            stored_ttl = setting.value.get("value")
            if isinstance(stored_ttl, int) and 1 <= stored_ttl <= 720:
                ttl_hours = stored_ttl
    now = datetime.now(timezone.utc)
    raw_token = generate_secure_token(32)
    invitation = Invitation(
        token_hash=hash_token(raw_token),
        intended_role=payload.intended_role,
        recipient_label=payload.recipient_label.strip(),
        status="pending",
        created_by_id=context.member.id,
        expires_at=now + timedelta(hours=ttl_hours),
        created_at=now,
    )
    db.add(invitation)
    await db.flush()

    await record_audit_event(
        db,
        event_type="INVITATION_CREATED",
        actor_id=context.member.id,
        target_invitation_id=invitation.id,
        metadata={"intended_role": payload.intended_role, "ttl_hours": ttl_hours},
    )
    await db.commit()
    await db.refresh(invitation)

    base_url = settings.public_app_url or ""
    invite_url = f"{base_url}/inscription#token={raw_token}" if base_url else f"/inscription#token={raw_token}"

    return InvitationCreatedResponse(
        invitation=_to_item(invitation, now),
        invitation_token=raw_token,
        invitation_url=invite_url,
    )


@router.get("", response_model=list[InvitationItem])
async def list_invitations(
    _context: AuthContext = Depends(require_permission("invitations", "read")),
    db: AsyncSession = Depends(get_db),
) -> list[InvitationItem]:
    now = datetime.now(timezone.utc)
    res = await db.execute(select(Invitation).order_by(desc(Invitation.created_at)).limit(200))
    return [_to_item(inv, now) for inv in res.scalars().all()]


@router.post("/{invitation_id}/revoke", response_model=MessageResponse)
async def revoke_invitation(
    invitation_id: uuid.UUID,
    context: AuthContext = Depends(require_permission("invitations", "revoke")),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    now = datetime.now(timezone.utc)
    res = await db.execute(
        select(Invitation).where(Invitation.id == invitation_id).with_for_update()
    )
    inv = res.scalar_one_or_none()
    if inv is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invitation introuvable.")
    if inv.status != "pending":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Seule une invitation en attente peut être révoquée.",
        )
    if inv.intended_role == "admin" and not (
        {"invitations:create_admin", "roles:assign_admin"} & context.permissions
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Seul un propriétaire peut révoquer une invitation administrateur.",
        )

    inv.status = "revoked"
    inv.revoked_at = now
    await record_audit_event(
        db,
        event_type="INVITATION_REVOKED",
        actor_id=context.member.id,
        target_invitation_id=inv.id,
    )
    await db.commit()
    return MessageResponse(message="Invitation révoquée.")
