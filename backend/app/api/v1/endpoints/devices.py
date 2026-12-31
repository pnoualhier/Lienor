from datetime import datetime, timezone
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, require_permission
from app.core.database import get_db
from app.models.foundation import UserSession
from app.schemas.auth import (
    DevicesListResponse,
    MatrixDeviceItem,
    MessageResponse,
    SessionDeviceItem,
)
from app.services.audit import record_audit_event
from app.services.auth import revoke_all_member_sessions
from app.services.synapse_admin import SynapseAdminClient, SynapseProvisionError

router = APIRouter(prefix="/devices", tags=["devices"])


@router.get("", response_model=DevicesListResponse)
async def list_my_devices(
    context: AuthContext = Depends(require_permission("devices", "manage_own")),
    db: AsyncSession = Depends(get_db),
) -> DevicesListResponse:
    now = datetime.now(timezone.utc)
    res = await db.execute(
        select(UserSession)
        .where(
            UserSession.member_id == context.member.id,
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
            is_current=(s.id == context.session.id),
        )
        for s in res.scalars().all()
    ]

    matrix_devices: list[MatrixDeviceItem] = []
    matrix_available = False
    matrix_note: str | None = None

    if context.member.matrix_user_id and context.member.matrix_provision_status == "provisioned":
        synapse = SynapseAdminClient()
        if synapse.is_configured:
            try:
                raw_devices = await synapse.list_devices(context.member.matrix_user_id)
                matrix_devices = [
                    MatrixDeviceItem(
                        device_id=d.device_id,
                        display_name=d.display_name,
                        last_seen_ts=d.last_seen_ts,
                    )
                    for d in raw_devices
                ]
                matrix_available = True
                matrix_note = (
                    "La vérification cryptographique (Cross-Signing / SAS) est effectuée "
                    "exclusivement sur vos appareils et n’est jamais stockée sur le serveur."
                )
            except SynapseProvisionError as exc:
                matrix_note = exc.message
        else:
            matrix_note = "Passerelle d’administration Matrix non configurée."
    else:
        matrix_note = "Identité Matrix non encore provisionnée."

    return DevicesListResponse(
        sessions=sessions,
        matrix_devices=matrix_devices,
        matrix_available=matrix_available,
        matrix_note=matrix_note,
    )


@router.post("/sessions/{session_id}/revoke", response_model=MessageResponse)
async def revoke_my_session(
    session_id: uuid.UUID,
    context: AuthContext = Depends(require_permission("devices", "manage_own")),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    res = await db.execute(
        select(UserSession).where(
            UserSession.id == session_id,
            UserSession.member_id == context.member.id,
        )
    )
    target = res.scalar_one_or_none()
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session introuvable.")

    if target.revoked_at is None:
        target.revoked_at = datetime.now(timezone.utc)
        target.revoke_reason = "user_revoked"

    matrix_revoked = False
    matrix_error: str | None = None
    if target.matrix_device_id and context.member.matrix_user_id:
        synapse = SynapseAdminClient()
        if synapse.is_configured:
            try:
                await synapse.delete_device(context.member.matrix_user_id, target.matrix_device_id)
                matrix_revoked = True
            except SynapseProvisionError as exc:
                matrix_revoked = False
                matrix_error = exc.message

    await record_audit_event(
        db,
        event_type="DEVICE_SESSION_REVOKED",
        actor_id=context.member.id,
        target_member_id=context.member.id,
        metadata={"matrix_device_revoked": matrix_revoked},
    )
    await db.commit()
    if matrix_error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Session Lienor révoquée, mais appareil Matrix non révoqué : {matrix_error}",
        )
    return MessageResponse(message="Session révoquée.")


@router.post("/matrix/{device_id}/revoke", response_model=MessageResponse)
async def revoke_my_matrix_device(
    device_id: str,
    context: AuthContext = Depends(require_permission("devices", "manage_own")),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    if not context.member.matrix_user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Aucune identité Matrix associée à ce compte.",
        )

    synapse = SynapseAdminClient()
    try:
        await synapse.delete_device(context.member.matrix_user_id, device_id)
    except SynapseProvisionError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=exc.message,
        ) from exc

    # Also revoke any Lienor session linked to that Matrix device ID
    now = datetime.now(timezone.utc)
    res = await db.execute(
        select(UserSession).where(
            UserSession.member_id == context.member.id,
            UserSession.matrix_device_id == device_id,
            UserSession.revoked_at.is_(None),
        )
    )
    for session in res.scalars().all():
        session.revoked_at = now
        session.revoke_reason = "matrix_device_revoked"

    await record_audit_event(
        db,
        event_type="MATRIX_DEVICE_REVOKED",
        actor_id=context.member.id,
        target_member_id=context.member.id,
        metadata={"device_id": device_id[:32]},
    )
    await db.commit()
    return MessageResponse(message="Appareil Matrix révoqué.")


@router.post("/revoke-all-others", response_model=MessageResponse)
async def revoke_all_other_devices(
    context: AuthContext = Depends(require_permission("devices", "manage_own")),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    """Lost-device emergency action: revoke all other Lienor sessions."""
    count = await revoke_all_member_sessions(
        db,
        context.member.id,
        reason="lost_device_revoke_others",
        exclude_session_id=context.session.id,
    )
    await record_audit_event(
        db,
        event_type="OTHER_DEVICES_REVOKED",
        actor_id=context.member.id,
        target_member_id=context.member.id,
        metadata={"revoked_sessions": count},
    )
    await db.commit()
    return MessageResponse(message=f"{count} autre(s) session(s) révoquée(s).")
