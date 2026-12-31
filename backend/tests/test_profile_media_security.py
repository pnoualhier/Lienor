from types import SimpleNamespace
import uuid

import pytest
from fastapi import HTTPException

from app.api.deps import AuthContext
from app.api.v1.endpoints import profile as profile_module
from app.api.v1.endpoints.profile import get_avatar


class _FakeResult:
    def __init__(self, scalar=None):
        self._scalar = scalar

    def scalar_one_or_none(self):
        return self._scalar


class _FakeDB:
    def __init__(self, results):
        self._results = list(results)

    async def execute(self, _stmt):
        return self._results.pop(0) if self._results else _FakeResult()


def _context(role="member", member_id=None):
    return AuthContext(
        member=SimpleNamespace(id=member_id or uuid.uuid4(), role=role),
        session=SimpleNamespace(),
        permissions=set(),
    )


def _target(filename, *, status="active", visible=False, member_id=None):
    return SimpleNamespace(
        id=member_id or uuid.uuid4(),
        status=status,
        avatar_filename=filename,
        privacy_preferences={"visible_to_guests": visible},
    )


@pytest.fixture
def avatar_filename(tmp_path, monkeypatch):
    filename = f"{uuid.uuid4().hex}.png"
    (tmp_path / filename).write_bytes(b"\x89PNG\r\n\x1a\n isolated-test")
    monkeypatch.setattr(
        profile_module,
        "get_settings",
        lambda: SimpleNamespace(avatar_storage_dir=str(tmp_path)),
    )
    return filename


@pytest.mark.asyncio
async def test_guest_cannot_fetch_hidden_avatar(avatar_filename):
    context = _context(role="guest")
    target = _target(avatar_filename, visible=False)
    db = _FakeDB(
        [
            _FakeResult(scalar=target),
            _FakeResult(scalar=SimpleNamespace(value={"value": True})),
        ]
    )
    with pytest.raises(HTTPException) as exc:
        await get_avatar(avatar_filename, context=context, db=db)
    assert exc.value.status_code == 404


@pytest.mark.asyncio
async def test_guest_cannot_fetch_visible_avatar_when_directory_is_disabled(avatar_filename):
    context = _context(role="guest")
    target = _target(avatar_filename, visible=True)
    db = _FakeDB(
        [
            _FakeResult(scalar=target),
            _FakeResult(scalar=SimpleNamespace(value={"value": False})),
        ]
    )
    with pytest.raises(HTTPException) as exc:
        await get_avatar(avatar_filename, context=context, db=db)
    assert exc.value.status_code == 404


@pytest.mark.asyncio
async def test_guest_can_fetch_visible_avatar_when_directory_is_enabled(avatar_filename):
    context = _context(role="guest")
    target = _target(avatar_filename, visible=True)
    db = _FakeDB(
        [
            _FakeResult(scalar=target),
            _FakeResult(scalar=SimpleNamespace(value={"value": True})),
        ]
    )
    response = await get_avatar(avatar_filename, context=context, db=db)
    assert response.headers["cache-control"] == "private, no-store"


@pytest.mark.asyncio
async def test_suspended_member_avatar_is_not_served(avatar_filename):
    context = _context()
    target = _target(avatar_filename, status="suspended")
    db = _FakeDB([_FakeResult(scalar=target)])
    with pytest.raises(HTTPException) as exc:
        await get_avatar(avatar_filename, context=context, db=db)
    assert exc.value.status_code == 404


@pytest.mark.asyncio
async def test_legitimate_member_avatar_response_is_not_cached(avatar_filename):
    context = _context()
    target = _target(avatar_filename)
    db = _FakeDB([_FakeResult(scalar=target)])
    response = await get_avatar(avatar_filename, context=context, db=db)
    assert response.headers["cache-control"] == "private, no-store"
    assert response.headers["x-content-type-options"] == "nosniff"
