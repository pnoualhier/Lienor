from datetime import datetime, timedelta, timezone
import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
import uuid

from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from starlette.requests import Request
import pyotp

from app.api.deps import AuthContext, get_auth_context
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.permissions import DEFAULT_ROLE_PERMISSIONS, compute_effective_permissions
from app.core.security import (
    encrypt_mfa_secret,
    hash_password,
    hash_token,
    verify_password,
)
from app.main import create_app
from app.models.foundation import Invitation
from app.services.auth import client_rate_key, create_session
from app.services.synapse_admin import SynapseProvisionError


class FakeResult:
    def __init__(self, *, scalar=None, first_row=None, rows=None, rowcount=1):
        self._scalar = scalar
        self._first_row = first_row
        self._rows = rows or []
        self.rowcount = rowcount

    def scalar_one_or_none(self):
        return self._scalar

    def scalar_one(self):
        return self._scalar

    def first(self):
        return self._first_row

    def all(self):
        return self._rows

    def scalars(self):
        return self

    def scalar(self):
        return self._scalar


class FakeAsyncDB:
    """Minimal AsyncSession double returning queued FakeResult objects sequentially."""

    def __init__(self, results):
        self._results = list(results)
        self.added = []
        self.commits = 0
        self.flushes = 0

    async def execute(self, _stmt):
        if not self._results:
            return FakeResult(scalar=0, rows=[])
        return self._results.pop(0)

    def add(self, obj):
        if getattr(obj, "id", None) is None:
            setattr(obj, "id", uuid.uuid4())
        now = datetime.now(timezone.utc)
        if getattr(obj, "created_at", None) is None:
            setattr(obj, "created_at", now)
        if getattr(obj, "joined_at", None) is None:
            setattr(obj, "joined_at", now)
        if getattr(obj, "privacy_preferences", None) is None:
            setattr(
                obj,
                "privacy_preferences",
                {"show_birth_date": True, "show_bio": True, "visible_to_guests": False},
            )
        if getattr(obj, "mfa_enabled", None) is None:
            setattr(obj, "mfa_enabled", False)
        if getattr(obj, "mfa_recovery_hashes", None) is None:
            setattr(obj, "mfa_recovery_hashes", [])
        if getattr(obj, "avatar_filename", None) is None:
            setattr(obj, "avatar_filename", None)
        if getattr(obj, "bio", None) is None:
            setattr(obj, "bio", None)
        if getattr(obj, "birth_date", None) is None:
            setattr(obj, "birth_date", None)
        if getattr(obj, "suspended_at", None) is None:
            setattr(obj, "suspended_at", None)
        self.added.append(obj)

    async def flush(self):
        self.flushes += 1

    async def commit(self):
        self.commits += 1

    async def refresh(self, _obj):
        return None


def _make_member(*, role="member", status="active", username="claire", password="LongSecurePassword123!"):
    now = datetime.now(timezone.utc)
    return SimpleNamespace(
        id=uuid.uuid4(),
        username=username,
        password_hash=hash_password(password),
        matrix_user_id=f"@{username}:lienor.exemple.tld",
        matrix_provision_status="provisioned",
        matrix_provision_error=None,
        first_name="Claire",
        last_name="Martin",
        display_name="Claire Martin",
        avatar_filename=None,
        bio=None,
        birth_date=None,
        privacy_preferences={"show_birth_date": True, "show_bio": True, "visible_to_guests": False},
        role=role,
        status=status,
        e2ee_backup_hint=False,
        mfa_enabled=False,
        mfa_secret_encrypted=None,
        mfa_recovery_hashes=[],
        failed_login_attempts=0,
        locked_until=None,
        joined_at=now,
        suspended_at=None,
        updated_at=now,
    )


def _make_invitation(*, status="pending", expires_delta=timedelta(hours=24), role="member", token="inv_" + "x" * 32):
    now = datetime.now(timezone.utc)
    return (
        token,
        SimpleNamespace(
            id=uuid.uuid4(),
            token_hash=hash_token(token),
            intended_role=role,
            recipient_label="Tante Claire",
            status=status,
            created_by_id=uuid.uuid4(),
            accepted_by_id=None,
            expires_at=now + expires_delta,
            consumed_at=now if status == "consumed" else None,
            revoked_at=now if status == "revoked" else None,
            created_at=now - timedelta(hours=1),
        ),
    )


def _client_with_db(fake_db, auth_context=None):
    app = create_app()

    async def _override_db():
        yield fake_db

    app.dependency_overrides[get_db] = _override_db
    if auth_context is not None:
        app.dependency_overrides[get_auth_context] = lambda: auth_context
    return TestClient(app)


def test_argon2id_hashing_and_verification():
    password = "UnePhraseSecreteFamiliale2026!"
    hashed = hash_password(password)
    assert hashed.startswith("$argon2id$")
    assert verify_password(password, hashed) is True
    assert verify_password("MauvaisMotDePasse!", hashed) is False


def test_register_without_invitation_is_rejected():
    fake_db = FakeAsyncDB([FakeResult(scalar=None)])
    client = _client_with_db(fake_db)
    res = client.post(
        "/api/v1/auth/register",
        json={
            "invitation_token": "invalid_token_without_record_123456",
            "username": "alice",
            "first_name": "Alice",
            "last_name": "Dupont",
            "password": "UnePhraseSecrete2026!",
        },
    )
    assert res.status_code == 403
    assert "inscription publique" in res.json()["error"]["message"].lower()


def test_register_missing_invitation_field_is_rejected_422():
    fake_db = FakeAsyncDB([])
    client = _client_with_db(fake_db)
    res = client.post(
        "/api/v1/auth/register",
        json={
            "username": "alice",
            "first_name": "Alice",
            "last_name": "Dupont",
            "password": "UnePhraseSecrete2026!",
        },
    )
    assert res.status_code == 422


def test_register_with_expired_invitation_is_rejected():
    token, inv = _make_invitation(status="pending", expires_delta=timedelta(minutes=-5))
    fake_db = FakeAsyncDB([FakeResult(scalar=inv)])
    client = _client_with_db(fake_db)
    res = client.post(
        "/api/v1/auth/register",
        json={
            "invitation_token": token,
            "username": "claire",
            "first_name": "Claire",
            "last_name": "Martin",
            "password": "UnePhraseSecrete2026!",
        },
    )
    assert res.status_code == 403
    assert inv.status == "expired"
    assert "expiré" in res.json()["error"]["message"].lower()


def test_register_with_revoked_invitation_is_rejected():
    token, inv = _make_invitation(status="revoked")
    fake_db = FakeAsyncDB([FakeResult(scalar=inv)])
    client = _client_with_db(fake_db)
    res = client.post(
        "/api/v1/auth/register",
        json={
            "invitation_token": token,
            "username": "claire",
            "first_name": "Claire",
            "last_name": "Martin",
            "password": "UnePhraseSecrete2026!",
        },
    )
    assert res.status_code == 403
    assert "révoquée" in res.json()["error"]["message"].lower()


def test_register_with_consumed_invitation_is_rejected():
    token, inv = _make_invitation(status="consumed")
    fake_db = FakeAsyncDB([FakeResult(scalar=inv)])
    client = _client_with_db(fake_db)
    res = client.post(
        "/api/v1/auth/register",
        json={
            "invitation_token": token,
            "username": "claire",
            "first_name": "Claire",
            "last_name": "Martin",
            "password": "UnePhraseSecrete2026!",
        },
    )
    assert res.status_code == 403
    assert "déjà été utilisée" in res.json()["error"]["message"].lower()


def test_register_with_valid_invitation_provisions_matrix_identity(monkeypatch):
    monkeypatch.setenv("SYNAPSE_SERVER_NAME", "lienor.exemple.tld")
    get_settings.cache_clear()
    token, inv = _make_invitation(status="pending", role="member")
    fake_db = FakeAsyncDB(
        [
            FakeResult(scalar=inv),   # SELECT invitation FOR UPDATE
            FakeResult(scalar=None),  # SELECT existing family_member
            FakeResult(rows=[]),      # get_role_permissions overrides
        ]
    )
    client = _client_with_db(fake_db)
    provision_mock = AsyncMock(return_value=None)
    with patch("app.api.v1.endpoints.auth.SynapseAdminClient.provision_user", provision_mock):
        res = client.post(
            "/api/v1/auth/register",
            json={
                "invitation_token": token,
                "username": "claire",
                "first_name": "Claire",
                "last_name": "Martin",
                "password": "UnePhraseSecrete2026!",
            },
        )
    assert res.status_code == 201
    body = res.json()
    assert body["access_token"]
    assert body["member"]["matrix_user_id"] == "@claire:lienor.exemple.tld"
    assert body["member"]["matrix_provision_status"] == "provisioned"
    assert body["matrix_warning"] is None
    assert inv.status == "consumed"
    provision_mock.assert_awaited_once()


def test_register_handles_matrix_provisioning_error_cleanly(monkeypatch):
    monkeypatch.setenv("SYNAPSE_SERVER_NAME", "lienor.exemple.tld")
    get_settings.cache_clear()
    token, inv = _make_invitation(status="pending", role="member")
    fake_db = FakeAsyncDB(
        [
            FakeResult(scalar=inv),
            FakeResult(scalar=None),
            FakeResult(rows=[]),
        ]
    )
    client = _client_with_db(fake_db)
    err = SynapseProvisionError("SYNAPSE_UNREACHABLE", "Synapse injoignable")
    with patch("app.api.v1.endpoints.auth.SynapseAdminClient.provision_user", AsyncMock(side_effect=err)):
        res = client.post(
            "/api/v1/auth/register",
            json={
                "invitation_token": token,
                "username": "claire",
                "first_name": "Claire",
                "last_name": "Martin",
                "password": "UnePhraseSecrete2026!",
            },
        )
    assert res.status_code == 201
    body = res.json()
    assert body["member"]["matrix_provision_status"] == "failed"
    assert body["member"]["matrix_provision_error"] == "SYNAPSE_UNREACHABLE"
    assert body["matrix_warning"] is not None


def test_register_duplicate_matrix_user_returns_409(monkeypatch):
    monkeypatch.setenv("SYNAPSE_SERVER_NAME", "lienor.exemple.tld")
    get_settings.cache_clear()
    token, inv = _make_invitation(status="pending", role="member")
    fake_db = FakeAsyncDB([FakeResult(scalar=inv), FakeResult(scalar=None)])
    client = _client_with_db(fake_db)
    err = SynapseProvisionError("MATRIX_USER_EXISTS", "Compte existant")
    with patch("app.api.v1.endpoints.auth.SynapseAdminClient.provision_user", AsyncMock(side_effect=err)):
        res = client.post(
            "/api/v1/auth/register",
            json={
                "invitation_token": token,
                "username": "claire",
                "first_name": "Claire",
                "last_name": "Martin",
                "password": "UnePhraseSecrete2026!",
            },
        )
    assert res.status_code == 409


def test_revoked_session_token_is_rejected_401():
    member = _make_member(role="member")
    now = datetime.now(timezone.utc)
    revoked_session = SimpleNamespace(
        id=uuid.uuid4(),
        member_id=member.id,
        session_type="full",
        revoked_at=now - timedelta(minutes=1),
        expires_at=now + timedelta(hours=1),
        last_seen_at=now - timedelta(minutes=2),
    )
    fake_db = FakeAsyncDB([FakeResult(first_row=(revoked_session, member))])
    client = _client_with_db(fake_db)
    res = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": "Bearer " + "z" * 40},
    )
    assert res.status_code == 401


def test_member_and_guest_blocked_from_admin_endpoints():
    for role in ("member", "guest"):
        member = _make_member(role=role)
        session = SimpleNamespace(
            id=uuid.uuid4(),
            expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
        )
        ctx = AuthContext(
            member=member,
            session=session,
            permissions=set(DEFAULT_ROLE_PERMISSIONS[role]),
        )
        client = _client_with_db(FakeAsyncDB([]), auth_context=ctx)

        assert client.get("/api/v1/admin/members").status_code == 403
        assert client.get("/api/v1/invitations").status_code == 403
        assert (
            client.post(
                "/api/v1/invitations",
                json={"recipient_label": "Test", "intended_role": "member", "ttl_hours": 24},
            ).status_code
            == 403
        )
        assert (
            client.patch(
                f"/api/v1/admin/members/{uuid.uuid4()}/role",
                json={"role": "admin"},
            ).status_code
            == 403
        )
        assert client.get("/api/v1/admin/audit").status_code == 403
        assert client.get("/api/v1/admin/permissions").status_code == 403
        assert client.patch("/api/v1/admin/settings", json={"family_name": "Hacked"}).status_code == 403


def test_login_rate_limiting_returns_429():
    fake_db = FakeAsyncDB(
        [
            FakeResult(scalar=5),  # id_failures >= login_max_attempts (5)
            FakeResult(scalar=5),  # ip_failures
        ]
    )
    client = _client_with_db(fake_db)
    res = client.post(
        "/api/v1/auth/login",
        json={"username": "claire", "password": "SomePassword123!"},
    )
    assert res.status_code == 429


def test_password_reset_revokes_previous_sessions():
    member = _make_member(role="member", password="OldSecurePassword123!")
    raw_reset = "rst_" + "r" * 32
    reset_entry = SimpleNamespace(
        id=uuid.uuid4(),
        member_id=member.id,
        token_hash=hash_token(raw_reset),
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=30),
        used_at=None,
    )
    fake_db = FakeAsyncDB(
        [
            FakeResult(first_row=(reset_entry, member)),  # SELECT reset token + member
            FakeResult(rowcount=2),                       # revoke_all_member_sessions
            FakeResult(rowcount=0),                       # invalidate other reset tokens
        ]
    )
    client = _client_with_db(fake_db)
    with patch("app.api.v1.endpoints.auth.SynapseAdminClient.sync_password", AsyncMock(return_value=None)):
        res = client.post(
            "/api/v1/auth/password-reset/consume",
            json={"reset_token": raw_reset, "new_password": "NewSecurePassword456!"},
        )
    assert res.status_code == 200
    assert reset_entry.used_at is not None
    assert verify_password("NewSecurePassword456!", member.password_hash) is True


def test_optional_totp_mfa_verification(monkeypatch):
    fernet_key = Fernet.generate_key().decode("utf-8")
    monkeypatch.setenv("MFA_ENCRYPTION_KEY", fernet_key)
    get_settings.cache_clear()

    secret = pyotp.random_base32()
    code = pyotp.TOTP(secret).now()
    member = _make_member(role="member")
    member.mfa_enabled = True
    member.mfa_secret_encrypted = encrypt_mfa_secret(secret)

    raw_challenge = "chg_" + "c" * 32
    challenge = SimpleNamespace(
        id=uuid.uuid4(),
        member_id=member.id,
        token_hash=hash_token(raw_challenge),
        session_type="mfa_challenge",
        revoked_at=None,
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=5),
    )
    fake_db = FakeAsyncDB(
        [
            FakeResult(first_row=(challenge, member)),  # SELECT challenge + member
            FakeResult(scalar=0),                       # is_rate_limited id
            FakeResult(scalar=0),                       # is_rate_limited ip
            FakeResult(rows=[]),                        # get_role_permissions
        ]
    )
    client = _client_with_db(fake_db)
    res = client.post(
        "/api/v1/auth/mfa/verify",
        json={"challenge_token": raw_challenge, "code": code},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["access_token"]
    assert challenge.revoked_at is not None


def test_owner_always_retains_governance_permissions():
    effective = compute_effective_permissions(
        "owner",
        overrides=[
            ("permissions", "update", False),
            ("permissions", "read", False),
            ("roles", "assign_admin", False),
        ],
    )
    assert "permissions:update" in effective
    assert "permissions:read" in effective
    assert "roles:assign_admin" in effective


def test_rate_limit_key_ignores_spoofed_forwarded_for():
    def request_with_forwarded_for(value: str) -> Request:
        return Request(
            {
                "type": "http",
                "method": "POST",
                "path": "/api/v1/auth/login",
                "headers": [(b"x-forwarded-for", value.encode())],
                "client": ("203.0.113.10", 12345),
            }
        )

    assert client_rate_key(request_with_forwarded_for("192.0.2.1")) == client_rate_key(
        request_with_forwarded_for("198.51.100.99")
    )

    def request_with_real_ip(value: str) -> Request:
        return Request(
            {
                "type": "http",
                "method": "POST",
                "path": "/api/v1/auth/login",
                "headers": [(b"x-real-ip", value.encode())],
                "client": ("172.18.0.2", 12345),
            }
        )

    assert client_rate_key(request_with_real_ip("192.0.2.1")) != client_rate_key(
        request_with_real_ip("192.0.2.2")
    )


def test_profile_rejects_combined_display_name_over_120_chars():
    member = _make_member()
    context = AuthContext(
        member=member,
        session=SimpleNamespace(id=uuid.uuid4()),
        permissions=set(),
    )
    client = _client_with_db(FakeAsyncDB([]), auth_context=context)
    res = client.patch(
        "/api/v1/profile/me",
        json={"first_name": "a" * 80, "last_name": "b" * 80},
    )
    assert res.status_code == 422
    assert member.display_name == "Claire Martin"


def test_session_ttl_is_capped_by_absolute_max_days():
    async def run() -> None:
        member = _make_member()
        db = FakeAsyncDB([])
        settings = Settings(
            SESSION_TTL_HOURS=240,
            SESSION_ABSOLUTE_MAX_DAYS=2,
            MFA_ENCRYPTION_KEY=Fernet.generate_key().decode(),
        )
        with patch("app.services.auth.get_settings", return_value=settings):
            session, _token = await create_session(
                db,
                member=member,
                device_name="Test",
                user_agent_summary="Test",
            )
        assert session.expires_at - session.created_at == timedelta(days=2)

    asyncio.run(run())


def test_invitation_uses_configured_default_ttl():
    actor = _make_member(role="owner", username="owner")
    context = AuthContext(
        member=actor,
        session=SimpleNamespace(id=uuid.uuid4()),
        permissions=set(DEFAULT_ROLE_PERMISSIONS["owner"]),
    )
    fake_db = FakeAsyncDB(
        [FakeResult(scalar=SimpleNamespace(value={"value": 12}))]
    )
    client = _client_with_db(fake_db, auth_context=context)

    res = client.post(
        "/api/v1/invitations",
        json={"recipient_label": "Test", "intended_role": "member"},
    )

    assert res.status_code == 201
    invitation = next(item for item in fake_db.added if isinstance(item, Invitation))
    assert invitation.expires_at - invitation.created_at == timedelta(hours=12)
