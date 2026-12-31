from typing import Any
import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import redact_sensitive, request_id_var
from app.models.foundation import AuditLog


async def record_audit_event(
    db: AsyncSession,
    *,
    event_type: str,
    actor_id: uuid.UUID | None = None,
    target_member_id: uuid.UUID | None = None,
    target_invitation_id: uuid.UUID | None = None,
    metadata: dict[str, Any] | None = None,
) -> AuditLog:
    sanitized_meta = redact_sensitive(metadata or {})
    entry = AuditLog(
        event_type=event_type,
        actor_id=actor_id,
        target_member_id=target_member_id,
        target_invitation_id=target_invitation_id,
        request_id=request_id_var.get(),
        metadata_=sanitized_meta if isinstance(sanitized_meta, dict) else {},
    )
    db.add(entry)
    return entry
