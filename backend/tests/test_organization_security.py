from types import SimpleNamespace
import uuid

import pytest
from fastapi import HTTPException

from app.api.v1.endpoints.organization import vote_poll


class _Scalars:
    def __init__(self, rows):
        self.rows = rows

    def all(self):
        return self.rows


class _Result:
    def __init__(self, scalar=None, rows=None):
        self.scalar = scalar
        self.rows = rows or []

    def scalar_one_or_none(self):
        return self.scalar

    def scalars(self):
        return _Scalars(self.rows)


class _DB:
    def __init__(self, results):
        self.results = list(results)
        self.added = []
        self.committed = False

    async def execute(self, _stmt):
        return self.results.pop(0)

    def add(self, value):
        self.added.append(value)

    async def delete(self, _value):
        return None

    async def commit(self):
        self.committed = True


def _context():
    return SimpleNamespace(member=SimpleNamespace(id=uuid.uuid4()))


@pytest.mark.asyncio
async def test_vote_rejects_option_from_another_poll() -> None:
    poll_id = uuid.uuid4()
    option_id = uuid.uuid4()
    poll = SimpleNamespace(id=poll_id, is_closed=False, multiple_choice=False)
    db = _DB([_Result(scalar=poll), _Result(scalar=None)])

    with pytest.raises(HTTPException) as exc:
        await vote_poll(poll_id, option_id, _context(), db)

    assert exc.value.status_code == 400
    assert not db.committed
    assert not db.added


@pytest.mark.asyncio
async def test_vote_accepts_option_belonging_to_poll() -> None:
    poll_id = uuid.uuid4()
    option_id = uuid.uuid4()
    poll = SimpleNamespace(id=poll_id, is_closed=False, multiple_choice=False)
    option = SimpleNamespace(id=option_id, poll_id=poll_id)
    db = _DB(
        [
            _Result(scalar=poll),
            _Result(scalar=option),
            _Result(rows=[]),
            _Result(scalar=None),
        ]
    )

    result = await vote_poll(poll_id, option_id, _context(), db)

    assert result == {"ok": True}
    assert db.committed
    assert len(db.added) == 1
    assert db.added[0].poll_id == poll_id
    assert db.added[0].option_id == option_id
