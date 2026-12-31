from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "lienor-api"
    app_version: str = "0.2.0"
    api_v1_prefix: str = "/api/v1"
    environment: Literal["development", "staging", "production"] = "production"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"

    # Dedicated application PostgreSQL database (never Synapse DB)
    database_url: str = Field(
        default="postgresql+psycopg://lienor:CHANGE_ME@postgres-app:5432/lienor_app",
        alias="DATABASE_URL",
    )
    database_pool_size: int = 5
    database_max_overflow: int = 5
    database_connect_timeout_sec: int = 5

    # Public URL of the PWA (used to format invitation and reset links)
    public_app_url: str = Field(default="", alias="PUBLIC_APP_URL")

    # Internal Matrix Synapse base URL & server-side Admin API token (never exposed)
    synapse_internal_url: str = Field(default="http://synapse:8008", alias="SYNAPSE_INTERNAL_URL")
    synapse_server_name: str = Field(default="lienor.local", alias="SYNAPSE_SERVER_NAME")
    synapse_admin_access_token: str = Field(default="", alias="SYNAPSE_ADMIN_ACCESS_TOKEN")
    synapse_timeout_sec: float = 5.0

    # Strict CORS allowlist (comma-separated origins, never wildcard in production)
    cors_allowed_origins: str = Field(default="", alias="CORS_ALLOWED_ORIGINS")

    # Administrative bearer token protecting /api/v1/system/info
    admin_api_token: str = Field(default="", alias="LIENOR_ADMIN_API_TOKEN")

    # Fernet key (base64 urlsafe 32-byte key) to encrypt TOTP MFA secrets at rest
    mfa_encryption_key: str = Field(default="", alias="MFA_ENCRYPTION_KEY")

    # Session & authentication security policy
    session_ttl_hours: int = Field(default=24, alias="SESSION_TTL_HOURS", ge=1)
    session_absolute_max_days: int = Field(default=30, alias="SESSION_ABSOLUTE_MAX_DAYS", ge=1)
    mfa_challenge_ttl_minutes: int = Field(default=5, alias="MFA_CHALLENGE_TTL_MINUTES")
    invite_default_ttl_hours: int = Field(default=72, alias="INVITE_DEFAULT_TTL_HOURS", ge=1, le=720)
    password_reset_ttl_minutes: int = Field(default=60, alias="PASSWORD_RESET_TTL_MINUTES")
    login_max_attempts: int = Field(default=5, alias="LOGIN_MAX_ATTEMPTS")
    login_lockout_minutes: int = Field(default=15, alias="LOGIN_LOCKOUT_MINUTES")

    # Local confined storage for profile avatars
    avatar_storage_dir: str = Field(default="/data/avatars", alias="AVATAR_STORAGE_DIR")
    avatar_max_bytes: int = Field(default=2 * 1024 * 1024, alias="AVATAR_MAX_BYTES")

    # Local confined storage for client-side encrypted album media blobs
    album_storage_dir: str = Field(default="/data/albums", alias="ALBUM_STORAGE_DIR")
    album_max_bytes: int = Field(default=50 * 1024 * 1024, alias="ALBUM_MAX_BYTES")

    # Web Push VAPID configuration (server-side private key never exposed)
    vapid_public_key: str = Field(default="", alias="VAPID_PUBLIC_KEY")
    vapid_private_key: str = Field(default="", alias="VAPID_PRIVATE_KEY")
    vapid_subject: str = Field(default="mailto:admin@lienor.local", alias="VAPID_SUBJECT")

    @field_validator("synapse_internal_url", "public_app_url")
    @classmethod
    def strip_trailing_slash(cls, value: str) -> str:
        return value.strip().rstrip("/")

    @property
    def allowed_origins_list(self) -> list[str]:
        if not self.cors_allowed_origins.strip():
            return []
        return [
            origin.strip().rstrip("/")
            for origin in self.cors_allowed_origins.split(",")
            if origin.strip() and origin.strip() != "*"
        ]


@lru_cache
def get_settings() -> Settings:
    return Settings()
