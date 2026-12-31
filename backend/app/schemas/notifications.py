from datetime import datetime
import re
import uuid

from pydantic import BaseModel, Field, field_validator

_HHMM_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


class VapidPublicKeyResponse(BaseModel):
    configured: bool
    public_key: str | None = None


class NotificationPreferencesPayload(BaseModel):
    enabled: bool = True
    direct_messages: bool = True
    group_messages: bool = True
    mentions_only: bool = False
    invitations: bool = True
    calls_if_supported: bool = True
    silent_mode: bool = False
    quiet_hours_start: str | None = None
    quiet_hours_end: str | None = None
    # Strictly false by default: never expose plaintext private message content in push payloads.
    include_preview: bool = False

    @field_validator("quiet_hours_start", "quiet_hours_end")
    @classmethod
    def validate_hhmm(cls, value: str | None) -> str | None:
        if value is None or value == "":
            return None
        if not _HHMM_RE.match(value):
            raise ValueError("Format horaire attendu : HH:MM.")
        return value


class NotificationPreferencesResponse(NotificationPreferencesPayload):
    updated_at: datetime | None = None


class PushSubscriptionKeys(BaseModel):
    p256dh: str = Field(min_length=16, max_length=256)
    auth: str = Field(min_length=8, max_length=128)


class PushSubscriptionCreateRequest(BaseModel):
    endpoint: str = Field(min_length=12, max_length=2048)
    keys: PushSubscriptionKeys
    device_label: str = Field(default="Navigateur PWA", min_length=1, max_length=120)


class PushSubscriptionSummary(BaseModel):
    id: uuid.UUID
    device_label: str
    endpoint: str
    endpoint_host: str
    is_active: bool
    created_at: datetime
    last_used_at: datetime | None = None


class PushTestResponse(BaseModel):
    sent: int
    failed: int
    configured: bool
    detail: str
