from datetime import datetime, timezone
from types import SimpleNamespace
import uuid

import pytest
from fastapi import HTTPException

from app.api.deps import AuthContext
from app.api.v1.endpoints.albums import (
    CommentCreateRequest,
    ReactionToggleRequest,
    add_album_comment,
    toggle_album_reaction,
)


class _FakeResult:
    def __init__(self, scalar=None):
        self._scalar = scalar

    def scalar_one_or_none(self):
        return self._scalar


class _FakeDB:
    def __init__(self, results):
        self._results = list(results)
        self.added = []
        self.commits = 0

    async def execute(self, _stmt):
        return self._results.pop(0) if self._results else _FakeResult()

    def add(self, obj):
        self.added.append(obj)

    async def commit(self):
        self.commits += 1

    async def refresh(self, obj):
        if getattr(obj, "id", None) is None:
            obj.id = uuid.uuid4()
        if getattr(obj, "created_at", None) is None:
            obj.created_at = datetime.now(timezone.utc)


def _context():
    return AuthContext(
        member=SimpleNamespace(id=uuid.uuid4()),
        session=SimpleNamespace(),
        permissions={"albums:read"},
    )


def _media():
    return SimpleNamespace(album_id=uuid.uuid4())


def _role_db(role, *, reaction=False):
    results = [
        _FakeResult(scalar=_media()),
        _FakeResult(
            scalar=SimpleNamespace(access_role=role) if role is not None else None
        ),
    ]
    if reaction:
        results.append(_FakeResult(scalar=None))
    return _FakeDB(results)


@pytest.mark.asyncio
async def test_viewer_cannot_add_album_comment():
    db = _role_db("viewer")
    with pytest.raises(HTTPException) as exc:
        await add_album_comment(
            uuid.uuid4(),
            CommentCreateRequest(body="ne doit pas être enregistré"),
            context=_context(),
            db=db,
        )
    assert exc.value.status_code == 403
    assert db.added == []
    assert db.commits == 0


@pytest.mark.asyncio
async def test_viewer_cannot_toggle_album_reaction():
    db = _role_db("viewer")
    with pytest.raises(HTTPException) as exc:
        await toggle_album_reaction(
            uuid.uuid4(),
            ReactionToggleRequest(emoji="👍"),
            context=_context(),
            db=db,
        )
    assert exc.value.status_code == 403
    assert db.added == []
    assert db.commits == 0


@pytest.mark.asyncio
async def test_nonmember_cannot_add_album_comment():
    db = _role_db(None)
    with pytest.raises(HTTPException) as exc:
        await add_album_comment(
            uuid.uuid4(),
            CommentCreateRequest(body="accès refusé"),
            context=_context(),
            db=db,
        )
    assert exc.value.status_code == 403
    assert db.added == []


@pytest.mark.asyncio
async def test_contributor_can_comment_and_react():
    comment_db = _role_db("contributor")
    comment = await add_album_comment(
        uuid.uuid4(),
        CommentCreateRequest(body="commentaire autorisé"),
        context=_context(),
        db=comment_db,
    )
    assert comment["body"] == "commentaire autorisé"
    assert len(comment_db.added) == 1
    assert comment_db.commits == 1

    reaction_db = _role_db("contributor", reaction=True)
    reaction = await toggle_album_reaction(
        uuid.uuid4(),
        ReactionToggleRequest(emoji="👍"),
        context=_context(),
        db=reaction_db,
    )
    assert reaction == {"active": True}
    assert len(reaction_db.added) == 1
    assert reaction_db.commits == 1
