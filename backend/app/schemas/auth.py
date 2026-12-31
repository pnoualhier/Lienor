from datetime import date, datetime
from typing import Any, Literal
import uuid

from pydantic import BaseModel, ConfigDict, Field, field_validator

RoleLiteral = Literal["owner", "admin", "member", "guest"]
InviteRoleLiteral = Literal["admin", "member", "guest"]
MemberStatusLiteral = Literal["active", "suspended", "removed"]
InvitationStatusLiteral = Literal["pending", "consumed", "revoked", "expired"]


class PrivacyPreferences(BaseModel):
    model_config = ConfigDict(extra="forbid")

    show_birth_date: bool = True
    show_bio: bool = True
    visible_to_guests: bool = False


class MemberSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: uuid.UUID
    username: str
    first_name: str
    last_name: str
    display_name: str
    role: RoleLiteral
    status: MemberStatusLiteral
    matrix_user_id: str | None
    matrix_provision_status: str
    matrix_provision_error: str | None = None
    avatar_url: str | None = None
    bio: str | None = None
    birth_date: date | None = None
    privacy_preferences: PrivacyPreferences
    mfa_enabled: bool
    joined_at: datetime
    suspended_at: datetime | None = None


class AuthMeResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    member: MemberSummary
    permissions: list[str]
    session_id: uuid.UUID
    session_expires_at: datetime


class RegisterByInvitationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    invitation_token: str = Field(min_length=16, max_length=256)
    username: str = Field(min_length=3, max_length=32, pattern=r"^[a-zA-Z0-9._-]+$")
    first_name: str = Field(min_length=1, max_length=80)
    last_name: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=12, max_length=128)
    device_name: str = Field(default="Navigateur web", min_length=1, max_length=120)

    @field_validator("username")
    @classmethod
    def normalize_username(cls, value: str) -> str:
        return value.strip().lower()


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str = Field(min_length=2, max_length=64)
    password: str = Field(min_length=1, max_length=128)
    device_name: str = Field(default="Navigateur web", min_length=1, max_length=120)

    @field_validator("username")
    @classmethod
    def normalize_username(cls, value: str) -> str:
        return value.strip().lower()


class LoginResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mfa_required: bool = False
    challenge_token: str | None = None
    access_token: str | None = None
    expires_at: datetime | None = None
    member: MemberSummary | None = None
    permissions: list[str] = Field(default_factory=list)
    matrix_warning: str | None = None


class MfaVerifyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    challenge_token: str = Field(min_length=16, max_length=256)
    code: str = Field(min_length=6, max_length=20)
    device_name: str = Field(default="Navigateur web", min_length=1, max_length=120)


class MfaSetupResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    secret: str
    otpauth_uri: str


class MfaEnableRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str = Field(min_length=6, max_length=10)


class MfaEnableResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    enabled: bool
    recovery_codes: list[str]


class MfaDisableRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current_password: str = Field(min_length=1, max_length=128)


class PasswordResetConsumeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reset_token: str = Field(min_length=16, max_length=256)
    new_password: str = Field(min_length=12, max_length=128)


class PasswordResetIssuedResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    member_id: uuid.UUID
    reset_token: str
    reset_url: str
    expires_at: datetime


class InvitationValidateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=16, max_length=256)


class InvitationValidateResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    valid: bool
    intended_role: InviteRoleLiteral
    recipient_label: str
    expires_at: datetime


class InvitationCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    recipient_label: str = Field(min_length=1, max_length=120)
    intended_role: InviteRoleLiteral = "member"
    ttl_hours: int | None = Field(default=None, ge=1, le=720)


class InvitationItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: uuid.UUID
    recipient_label: str
    intended_role: InviteRoleLiteral
    status: InvitationStatusLiteral
    created_at: datetime
    expires_at: datetime
    consumed_at: datetime | None = None
    revoked_at: datetime | None = None
    created_by_id: uuid.UUID
    accepted_by_id: uuid.UUID | None = None


class InvitationCreatedResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    invitation: InvitationItem
    invitation_token: str
    invitation_url: str


class ProfileUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    first_name: str | None = Field(default=None, min_length=1, max_length=80)
    last_name: str | None = Field(default=None, min_length=1, max_length=80)
    display_name: str | None = Field(default=None, min_length=1, max_length=120)
    bio: str | None = Field(default=None, max_length=500)
    birth_date: date | None = None
    privacy_preferences: PrivacyPreferences | None = None


class SessionDeviceItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: uuid.UUID
    device_name: str
    user_agent_summary: str | None = None
    matrix_device_id: str | None = None
    created_at: datetime
    last_seen_at: datetime
    expires_at: datetime
    is_current: bool


class MatrixDeviceItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    device_id: str
    display_name: str | None = None
    last_seen_ts: int | None = None
    verification_state: Literal["client_managed"] = "client_managed"


class DevicesListResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sessions: list[SessionDeviceItem]
    matrix_devices: list[MatrixDeviceItem]
    matrix_available: bool
    matrix_note: str | None = None


class RoleUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: RoleLiteral


class PermissionUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: RoleLiteral
    module: str = Field(min_length=1, max_length=40)
    action: str = Field(min_length=1, max_length=40)
    allowed: bool


class FamilySettingsUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    family_name: str | None = Field(default=None, min_length=1, max_length=120)
    default_invitation_ttl_hours: int | None = Field(default=None, ge=1, le=720)
    allow_guest_directory: bool | None = None


class AuditLogItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: int
    event_type: str
    actor_id: uuid.UUID | None = None
    target_member_id: uuid.UUID | None = None
    target_invitation_id: uuid.UUID | None = None
    metadata: dict[str, Any]
    created_at: datetime


class MessageResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    message: str
