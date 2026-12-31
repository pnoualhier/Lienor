from datetime import datetime, timezone
import base64
from types import SimpleNamespace
import uuid

import pytest
from fastapi import HTTPException
from cryptography.hazmat.primitives import serialization
from py_vapid import Vapid
import pywebpush

from app.api.v1.endpoints import notifications
from app.schemas.notifications import PushSubscriptionCreateRequest


class _Result:
    def __init__(self, value=None):
        self.value = value

    def scalar_one_or_none(self):
        return self.value


class _DB:
    def __init__(self, value=None):
        self.value = value
        self.added = []
        self.committed = False

    async def execute(self, _stmt):
        return _Result(self.value)

    def add(self, value):
        self.added.append(value)

    async def commit(self):
        self.committed = True

    async def refresh(self, _value):
        return None


class _QueueResult:
    def __init__(self, scalar=None, rows=None):
        self.scalar = scalar
        self.rows = rows or []

    def scalar_one_or_none(self):
        return self.scalar

    def scalars(self):
        rows = self.rows

        class _Scalars:
            def all(self):
                return rows

        return _Scalars()


class _QueueDB(_DB):
    def __init__(self, results):
        super().__init__()
        self.results = list(results)

    async def execute(self, _stmt):
        return self.results.pop(0)


def _payload(endpoint: str) -> PushSubscriptionCreateRequest:
    return PushSubscriptionCreateRequest(
        endpoint=endpoint,
        keys={"p256dh": "p256dh-test-key-1234", "auth": "auth-test-key"},
        device_label="Test device",
    )


def _context(member_id: uuid.UUID):
    return SimpleNamespace(member=SimpleNamespace(id=member_id), permissions=set())


def _subscription(member_id: uuid.UUID, endpoint: str):
    now = datetime.now(timezone.utc)
    return SimpleNamespace(
        id=uuid.uuid4(),
        member_id=member_id,
        endpoint=endpoint,
        p256dh="old-p256dh",
        auth="old-auth",
        device_label="Old device",
        user_agent=None,
        is_active=True,
        created_at=now,
        last_used_at=None,
    )


@pytest.mark.parametrize(
    "endpoint",
    [
        "http://fcm.googleapis.com/push",
        "https://user:password@example.com/push",
        "https://example.com:8443/push",
        "https://example.com:bad/push",
        "https://127.0.0.1/push",
        "https://10.0.0.8/push",
    ],
)
def test_push_endpoint_rejects_unsafe_url(endpoint: str) -> None:
    with pytest.raises(HTTPException) as exc:
        notifications._validate_push_endpoint(endpoint)
    assert exc.value.status_code == 400


@pytest.mark.asyncio
async def test_push_endpoint_rejects_private_dns_answer(monkeypatch) -> None:
    def private_answer(*_args, **_kwargs):
        return [(2, 1, 6, "", ("10.0.0.8", 443))]

    monkeypatch.setattr(notifications.socket, "getaddrinfo", private_answer)
    with pytest.raises(HTTPException) as exc:
        await notifications._resolve_push_endpoint("https://push.example.com/subscription")
    assert exc.value.status_code == 400


@pytest.mark.asyncio
async def test_push_endpoint_rejects_empty_dns_answer(monkeypatch) -> None:
    monkeypatch.setattr(notifications.socket, "getaddrinfo", lambda *_args, **_kwargs: [])
    with pytest.raises(HTTPException) as exc:
        await notifications._resolve_push_endpoint("https://push.example.com/subscription")
    assert exc.value.status_code == 400


@pytest.mark.asyncio
async def test_push_subscription_cannot_be_reassigned(monkeypatch) -> None:
    owner_id = uuid.uuid4()
    other_id = uuid.uuid4()
    endpoint = "https://fcm.googleapis.com/fcm/send/existing"
    existing = _subscription(owner_id, endpoint)
    db = _DB(existing)

    async def unexpected_dns(_endpoint):
        raise AssertionError("DNS must not be used before ownership is checked")

    monkeypatch.setattr(notifications, "_resolve_push_endpoint", unexpected_dns)
    with pytest.raises(HTTPException) as exc:
        await notifications.create_push_subscription(
            _payload(endpoint),
            SimpleNamespace(headers={}),
            _context(other_id),
            db,
        )

    assert exc.value.status_code == 409
    assert existing.member_id == owner_id
    assert not db.committed


@pytest.mark.asyncio
async def test_push_subscription_same_member_can_update(monkeypatch) -> None:
    member_id = uuid.uuid4()
    endpoint = "https://fcm.googleapis.com/fcm/send/existing"
    existing = _subscription(member_id, endpoint)
    db = _DB(existing)

    async def public_endpoint(value: str) -> str:
        return value

    monkeypatch.setattr(notifications, "_resolve_push_endpoint", public_endpoint)
    result = await notifications.create_push_subscription(
        _payload(endpoint),
        SimpleNamespace(headers={}),
        _context(member_id),
        db,
    )

    assert result.endpoint == endpoint
    assert existing.member_id == member_id
    assert existing.p256dh == "p256dh-test-key-1234"
    assert db.committed


def test_invalid_vapid_pair_is_not_reported_as_configured() -> None:
    settings = SimpleNamespace(
        vapid_public_key="not-a-valid-public-key",
        vapid_private_key="not-a-valid-private-key",
    )
    configured, public_key, error = notifications._vapid_configuration(settings)
    assert not configured
    assert public_key is None
    assert error == "Le format de la paire VAPID est invalide."


def test_valid_vapid_pair_is_accepted_without_network() -> None:
    vapid = Vapid()
    vapid.generate_keys()
    private_der = vapid.private_key.private_bytes(
        serialization.Encoding.DER,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    )
    public_raw = vapid.public_key.public_bytes(
        serialization.Encoding.X962,
        serialization.PublicFormat.UncompressedPoint,
    )
    b64url = lambda value: base64.urlsafe_b64encode(value).rstrip(b"=").decode()
    settings = SimpleNamespace(
        vapid_public_key=b64url(public_raw),
        vapid_private_key=b64url(private_der),
    )
    configured, public_key, error = notifications._vapid_configuration(settings)
    assert configured
    assert public_key == settings.vapid_public_key
    assert error is None


@pytest.mark.asyncio
async def test_test_push_respects_disabled_preference(monkeypatch) -> None:
    member_id = uuid.uuid4()
    settings = SimpleNamespace(
        vapid_public_key="public",
        vapid_private_key="private",
        vapid_subject="mailto:test@example.com",
    )
    monkeypatch.setattr(notifications, "get_settings", lambda: settings)
    monkeypatch.setattr(
        notifications,
        "_vapid_configuration",
        lambda _settings: (True, "public", None),
    )
    db = _QueueDB([_QueueResult(scalar=SimpleNamespace(enabled=False))])

    result = await notifications.send_test_push(_context(member_id), db)

    assert result.sent == 0
    assert result.failed == 0
    assert "désactivées" in result.detail


@pytest.mark.asyncio
async def test_test_push_uses_non_redirecting_session(monkeypatch) -> None:
    member_id = uuid.uuid4()
    endpoint = "https://fcm.googleapis.com/fcm/send/test"
    settings = SimpleNamespace(
        vapid_public_key="public",
        vapid_private_key="private",
        vapid_subject="mailto:test@example.com",
    )
    monkeypatch.setattr(notifications, "get_settings", lambda: settings)
    monkeypatch.setattr(
        notifications,
        "_vapid_configuration",
        lambda _settings: (True, "public", None),
    )

    async def public_endpoint(value: str) -> str:
        return value

    monkeypatch.setattr(notifications, "_resolve_push_endpoint", public_endpoint)
    captured = {}

    def fake_webpush(**kwargs):
        captured.update(kwargs)
        return object()

    monkeypatch.setattr(pywebpush, "webpush", fake_webpush)
    subscription = _subscription(member_id, endpoint)
    db = _QueueDB(
        [
            _QueueResult(scalar=SimpleNamespace(enabled=True)),
            _QueueResult(rows=[subscription]),
        ]
    )

    result = await notifications.send_test_push(_context(member_id), db)

    assert result.sent == 1
    assert result.failed == 0
    session = captured["requests_session"]
    assert session.max_redirects == 0
    assert session.trust_env is False
    assert captured["timeout"] == 15
    assert subscription.last_used_at is not None
