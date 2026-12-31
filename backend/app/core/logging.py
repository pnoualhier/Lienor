from contextvars import ContextVar
from datetime import datetime, timezone
import json
import logging
import sys
from typing import Any

request_id_var: ContextVar[str] = ContextVar("request_id", default="-")

REDACTED_VALUE = "[REDACTED]"
SENSITIVE_KEYS = frozenset(
    {
        "password",
        "new_password",
        "current_password",
        "access_token",
        "refresh_token",
        "token",
        "invitation_token",
        "authorization",
        "cookie",
        "set-cookie",
        "secret",
        "api_key",
        "admin_api_token",
        "vapid_private_key",
        "recovery_key",
        "database_url",
    }
)


def redact_sensitive(value: Any) -> Any:
    """Recursively mask sensitive keys so secrets never reach logs."""
    if isinstance(value, dict):
        sanitized: dict[str, Any] = {}
        for key, item in value.items():
            key_lower = str(key).lower()
            if key_lower in SENSITIVE_KEYS or any(
                marker in key_lower for marker in ("password", "token", "secret", "authorization")
            ):
                sanitized[key] = REDACTED_VALUE
            else:
                sanitized[key] = redact_sensitive(item)
        return sanitized
    if isinstance(value, list):
        return [redact_sensitive(item) for item in value]
    return value


class JsonLogFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            "request_id": request_id_var.get(),
        }
        extra_fields = getattr(record, "extra_fields", None)
        if isinstance(extra_fields, dict):
            payload.update(redact_sensitive(extra_fields))
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False)


def configure_logging(level: str = "INFO") -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonLogFormatter())

    root_logger = logging.getLogger()
    root_logger.handlers.clear()
    root_logger.addHandler(handler)
    root_logger.setLevel(getattr(logging, level.upper(), logging.INFO))

    # Avoid leaking duplicate or noisy uvicorn access logs with raw headers/query strings
    for logger_name in ("uvicorn", "uvicorn.error"):
        logger = logging.getLogger(logger_name)
        logger.handlers.clear()
        logger.propagate = True
    uvicorn_access = logging.getLogger("uvicorn.access")
    uvicorn_access.handlers.clear()
    uvicorn_access.disabled = True
