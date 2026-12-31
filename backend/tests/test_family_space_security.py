from types import SimpleNamespace
import uuid

import pytest

from app.api.v1.endpoints.family_space import list_groups, list_relations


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

    async def execute(self, _stmt):
        return self.results.pop(0)


def _guest_context(member_id: uuid.UUID):
    return SimpleNamespace(member=SimpleNamespace(id=member_id, role="guest"))


def _member(member_id: uuid.UUID, visible: bool):
    return SimpleNamespace(
        id=member_id,
        status="active",
        privacy_preferences={"visible_to_guests": visible},
    )


@pytest.mark.asyncio
async def test_guest_relations_are_empty_when_reduced_directory_is_disabled() -> None:
    db = _DB([_Result(scalar=None)])
    assert await list_relations(_guest_context(uuid.uuid4()), db) == []


@pytest.mark.asyncio
async def test_guest_relations_exclude_hidden_members() -> None:
    self_id = uuid.uuid4()
    visible_id = uuid.uuid4()
    hidden_id = uuid.uuid4()
    visible_relation = SimpleNamespace(
        id=uuid.uuid4(), member_a_id=self_id, member_b_id=visible_id, relation_type="proche"
    )
    hidden_relation = SimpleNamespace(
        id=uuid.uuid4(), member_a_id=self_id, member_b_id=hidden_id, relation_type="proche"
    )
    db = _DB(
        [
            _Result(scalar=SimpleNamespace(value={"value": True})),
            _Result(rows=[_member(self_id, False), _member(visible_id, True), _member(hidden_id, False)]),
            _Result(rows=[visible_relation, hidden_relation]),
        ]
    )

    result = await list_relations(_guest_context(self_id), db)

    assert [item.id for item in result] == [visible_relation.id]


@pytest.mark.asyncio
async def test_guest_groups_exclude_hidden_members_and_empty_groups() -> None:
    self_id = uuid.uuid4()
    visible_id = uuid.uuid4()
    hidden_id = uuid.uuid4()
    group_id = uuid.uuid4()
    hidden_group_id = uuid.uuid4()
    groups = [
        SimpleNamespace(id=group_id, name="Visible", description=None),
        SimpleNamespace(id=hidden_group_id, name="Hidden", description=None),
    ]
    memberships = [
        SimpleNamespace(group_id=group_id, member_id=self_id),
        SimpleNamespace(group_id=group_id, member_id=hidden_id),
        SimpleNamespace(group_id=hidden_group_id, member_id=hidden_id),
    ]
    db = _DB(
        [
            _Result(scalar=SimpleNamespace(value={"value": True})),
            _Result(rows=[_member(self_id, False), _member(visible_id, True), _member(hidden_id, False)]),
            _Result(rows=groups),
            _Result(rows=memberships),
        ]
    )

    result = await list_groups(_guest_context(self_id), db)

    assert len(result) == 1
    assert result[0].id == group_id
    assert result[0].member_ids == [self_id]
