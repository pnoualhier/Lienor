from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.core.logging import REDACTED_VALUE, redact_sensitive
from app.main import create_app


def _clear_settings_cache():
    get_settings.cache_clear()


def test_liveness_endpoint():
    app = create_app()
    client = TestClient(app)
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok", "service": "lienor-api"}
    assert "X-Request-ID" in res.headers


def test_readiness_ok():
    app = create_app()
    client = TestClient(app)
    with (
        patch("app.api.v1.endpoints.health.check_database_health", AsyncMock(return_value=(True, 1.2))),
        patch("app.api.v1.endpoints.health.check_matrix_health", AsyncMock(return_value=("ok", 2.5))),
    ):
        res = client.get("/api/v1/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["api_version"] == "v1"
    assert body["checks"]["database"]["status"] == "ok"
    assert body["checks"]["matrix"]["status"] == "ok"


def test_readiness_degraded_returns_503():
    app = create_app()
    client = TestClient(app)
    with (
        patch("app.api.v1.endpoints.health.check_database_health", AsyncMock(return_value=(False, None))),
        patch("app.api.v1.endpoints.health.check_matrix_health", AsyncMock(return_value=("ok", 1.0))),
    ):
        res = client.get("/api/v1/health")
    assert res.status_code == 503
    assert res.json()["status"] == "degraded"


def test_system_info_requires_configured_admin_token(monkeypatch):
    monkeypatch.setenv("LIENOR_ADMIN_API_TOKEN", "")
    _clear_settings_cache()
    app = create_app()
    client = TestClient(app)
    res = client.get("/api/v1/system/info")
    assert res.status_code == 503


def test_system_info_rejects_missing_or_invalid_token(monkeypatch):
    valid_token = "a" * 32
    monkeypatch.setenv("LIENOR_ADMIN_API_TOKEN", valid_token)
    _clear_settings_cache()
    app = create_app()
    client = TestClient(app)

    assert client.get("/api/v1/system/info").status_code == 401
    assert (
        client.get("/api/v1/system/info", headers={"Authorization": "Bearer wrong"}).status_code
        == 401
    )


def test_system_info_allows_valid_admin_token(monkeypatch):
    valid_token = "b" * 32
    monkeypatch.setenv("LIENOR_ADMIN_API_TOKEN", valid_token)
    _clear_settings_cache()
    app = create_app()
    client = TestClient(app)

    with (
        patch("app.api.v1.endpoints.system.check_database_health", AsyncMock(return_value=(True, 1.0))),
        patch("app.api.v1.endpoints.system.check_matrix_health", AsyncMock(return_value=("ok", 2.0))),
    ):
        res = client.get(
            "/api/v1/system/info",
            headers={"Authorization": f"Bearer {valid_token}"},
        )
    assert res.status_code == 200
    body = res.json()
    assert body["api_version"] == "v1"
    assert "admin_api_token" not in body
    assert "database_url" not in body


def test_log_redaction_masks_sensitive_fields():
    sample = {
        "path": "/api/v1/system/info",
        "authorization": "Bearer secret-value",
        "password": "my-super-password",
        "nested": {"invitation_token": "tok_123", "safe_key": "ok"},
    }
    redacted = redact_sensitive(sample)
    assert redacted["authorization"] == REDACTED_VALUE
    assert redacted["password"] == REDACTED_VALUE
    assert redacted["nested"]["invitation_token"] == REDACTED_VALUE
    assert redacted["nested"]["safe_key"] == "ok"
