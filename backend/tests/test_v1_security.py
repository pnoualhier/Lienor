from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
import uuid

from fastapi.testclient import TestClient

from app.api.deps import AuthContext, get_auth_context
from app.core.config import Settings
from app.core.database import get_db
from app.core.permissions import DEFAULT_ROLE_PERMISSIONS
from app.core.security import hash_password, hash_token, validate_password_policy
from app.main import create_app
from app.services.synapse_admin import SynapseProvisionError, format_matrix_user_id


class _FakeResult:
    def __init__(self, *, scalar=None, first_row=None):
        self._scalar = scalar
        self._first_row = first_row

    def scalar_one_or_none(self):
        return self._scalar

    def first(self):
        return self._first_row


class _FakeDB:
    def __init__(self, results):
        self._results = list(results)

    async def execute(self, _stmt):
        return self._results.pop(0) if self._results else _FakeResult()

    async def commit(self):
        return None


def _member(role: str, status: str = "active", username: str = "user"):
    now = datetime.now(timezone.utc)
    return SimpleNamespace(
        id=uuid.uuid4(),
        username=username,
        password_hash=hash_password("StrongPassword2026!"),
        matrix_user_id=f"@{username}:lienor.local",
        matrix_provision_status="provisioned",
        matrix_provision_error=None,
        first_name="Test",
        last_name="User",
        display_name="Test User",
        avatar_filename=None,
        bio=None,
        birth_date=None,
        privacy_preferences={"show_birth_date": True, "show_bio": True, "visible_to_guests": False},
        role=role,
        status=status,
        mfa_enabled=False,
        mfa_secret_encrypted=None,
        mfa_recovery_hashes=[],
        failed_login_attempts=0,
        locked_until=None,
        joined_at=now,
        suspended_at=None,
    )


def _client(fake_db, actor_role: str | None = None):
    app = create_app()

    async def _db():
        yield fake_db

    app.dependency_overrides[get_db] = _db
    if actor_role is not None:
        actor = _member(actor_role, username=f"actor_{actor_role}")
        session = SimpleNamespace(
            id=uuid.uuid4(),
            expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
        )
        ctx = AuthContext(
            member=actor,
            session=session,
            permissions=set(DEFAULT_ROLE_PERMISSIONS[actor_role]),
        )
        app.dependency_overrides[get_auth_context] = lambda: ctx
    return TestClient(app)


def test_admin_cannot_reset_owner_password():
    owner = _member("owner", username="owner")
    client = _client(_FakeDB([_FakeResult(scalar=owner)]), actor_role="admin")
    res = client.post(f"/api/v1/admin/members/{owner.id}/password-reset")
    assert res.status_code == 403
    assert "error" in res.json()


def test_admin_cannot_list_or_revoke_owner_devices():
    owner = _member("owner", username="owner")
    c_list = _client(_FakeDB([_FakeResult(scalar=owner)]), actor_role="admin")
    assert c_list.get(f"/api/v1/admin/members/{owner.id}/devices").status_code == 403

    c_revoke = _client(_FakeDB([_FakeResult(scalar=owner)]), actor_role="admin")
    assert c_revoke.post(f"/api/v1/admin/members/{owner.id}/devices/revoke-all").status_code == 403


def test_admin_cannot_reactivate_admin_or_owner():
    owner = _member("owner", status="suspended", username="owner")
    client = _client(_FakeDB([_FakeResult(scalar=owner)]), actor_role="admin")
    assert client.post(f"/api/v1/admin/members/{owner.id}/reactivate").status_code == 403


def test_suspended_member_cannot_consume_password_reset():
    suspended = _member("member", status="suspended", username="claire")
    raw_token = "rst_" + "a" * 32
    reset_entry = SimpleNamespace(
        id=uuid.uuid4(),
        member_id=suspended.id,
        token_hash=hash_token(raw_token),
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=30),
        used_at=None,
    )
    client = _client(_FakeDB([_FakeResult(first_row=(reset_entry, suspended))]))
    res = client.post(
        "/api/v1/auth/password-reset/consume",
        json={"reset_token": raw_token, "new_password": "NewStrongPassword2026!"},
    )
    assert res.status_code == 403


def test_cors_allowed_origins_filters_wildcard():
    settings = Settings(CORS_ALLOWED_ORIGINS="*, https://lienor.exemple.tld/ , *")
    assert settings.allowed_origins_list == ["https://lienor.exemple.tld"]


def test_password_policy_bounds():
    assert validate_password_policy("short") is not None
    assert validate_password_policy("a" * 129) is not None
    assert validate_password_policy("UnePhraseLongue2026!") is None


def test_matrix_localpart_validation_rejects_injection():
    assert format_matrix_user_id("claire.martin", "lienor.local") == "@claire.martin:lienor.local"
    try:
        format_matrix_user_id("bad:user/../../x", "lienor.local")
        raise AssertionError("Expected SynapseProvisionError")
    except SynapseProvisionError as exc:
        assert exc.code == "INVALID_MATRIX_LOCALPART"


def test_admin_cannot_retry_matrix_for_owner():
    owner = _member("owner", username="owner")
    owner.matrix_provision_status = "failed"
    client = _client(_FakeDB([_FakeResult(scalar=owner)]), actor_role="admin")
    res = client.post(f"/api/v1/admin/members/{owner.id}/matrix/retry")
    assert res.status_code == 403


def test_admin_cannot_revoke_admin_invitation():
    invitation = SimpleNamespace(
        id=uuid.uuid4(),
        status="pending",
        intended_role="admin",
    )
    client = _client(_FakeDB([_FakeResult(scalar=invitation)]), actor_role="admin")
    res = client.post(f"/api/v1/invitations/{invitation.id}/revoke")
    assert res.status_code == 403
    assert invitation.status == "pending"


def test_matrix_retry_refuses_to_link_an_existing_mxid(monkeypatch):
    target = _member("member", username="new_member")
    target.matrix_provision_status = "failed"
    target.matrix_user_id = "@existing:lienor.local"

    class _Synapse:
        async def user_exists(self, _mxid):
            return True

    monkeypatch.setattr(
        "app.api.v1.endpoints.admin.SynapseAdminClient",
        lambda: _Synapse(),
    )
    client = _client(_FakeDB([_FakeResult(scalar=target)]), actor_role="owner")
    res = client.post(f"/api/v1/admin/members/{target.id}/matrix/retry")
    assert res.status_code == 409
    assert target.matrix_user_id == "@existing:lienor.local"
