import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, require_permission
from app.core.database import get_db
from app.models.foundation import AppSetting, FamilyMember
from app.models.modules import FamilyGroup, FamilyGroupMember, FamilyRelation
from app.modules.guard import require_module_enabled

router = APIRouter(
    prefix="/family",
    tags=["family_space"],
    dependencies=[Depends(require_module_enabled("family_space"))],
)

_ALLOWED_RELATIONS = {
    "parent",
    "enfant",
    "conjoint",
    "fratrie",
    "grand-parent",
    "petit-enfant",
    "oncle/tante",
    "cousin",
    "proche",
}


async def _guest_directory_allowed(db: AsyncSession) -> bool:
    result = await db.execute(
        select(AppSetting).where(AppSetting.key == "allow_guest_directory")
    )
    setting = result.scalar_one_or_none()
    return bool(setting is not None and setting.value.get("value", False))


async def _guest_visible_member_ids(context: AuthContext, db: AsyncSession) -> set[uuid.UUID]:
    result = await db.execute(select(FamilyMember).where(FamilyMember.status == "active"))
    return {
        row.id
        for row in result.scalars().all()
        if row.id == context.member.id
        or bool((row.privacy_preferences or {}).get("visible_to_guests", False))
    }


class FamilyMemberCard(BaseModel):
    id: uuid.UUID
    username: str
    display_name: str
    role: str
    bio: str | None
    birth_date: str | None
    has_avatar: bool
    matrix_user_id: str | None


class RelationCreateRequest(BaseModel):
    member_a_id: uuid.UUID
    member_b_id: uuid.UUID
    relation_type: str = Field(min_length=2, max_length=40)


class RelationSummary(BaseModel):
    id: uuid.UUID
    member_a_id: uuid.UUID
    member_b_id: uuid.UUID
    relation_type: str


class GroupCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    member_ids: list[uuid.UUID] = Field(default_factory=list)


class GroupSummary(BaseModel):
    id: uuid.UUID
    name: str
    description: str | None
    member_ids: list[uuid.UUID]


@router.get("/members", response_model=list[FamilyMemberCard])
async def list_family_members(
    context: AuthContext = Depends(require_permission("family_space:read")),
    db: AsyncSession = Depends(get_db),
) -> list[FamilyMemberCard]:
    res = await db.execute(
        select(FamilyMember)
        .where(FamilyMember.status == "active")
        .order_by(FamilyMember.display_name.asc())
    )
    rows = res.scalars().all()
    is_guest = context.member.role == "guest"
    if is_guest and not await _guest_directory_allowed(db):
        rows = [row for row in rows if row.id == context.member.id]

    cards: list[FamilyMemberCard] = []
    for row in rows:
        prefs = row.privacy_preferences or {}
        if is_guest and row.id != context.member.id and not prefs.get("visible_to_guests", False):
            continue
        show_bio = prefs.get("show_bio", True) or row.id == context.member.id
        show_bday = prefs.get("show_birth_date", True) or row.id == context.member.id
        cards.append(
            FamilyMemberCard(
                id=row.id,
                username=row.username,
                display_name=row.display_name,
                role=row.role,
                bio=row.bio if show_bio else None,
                birth_date=row.birth_date.isoformat() if (show_bday and row.birth_date) else None,
                has_avatar=bool(row.avatar_filename),
                matrix_user_id=row.matrix_user_id,
            )
        )
    return cards


@router.get("/relations", response_model=list[RelationSummary])
async def list_relations(
    context: AuthContext = Depends(require_permission("family_space:read")),
    db: AsyncSession = Depends(get_db),
) -> list[RelationSummary]:
    if context.member.role == "guest":
        if not await _guest_directory_allowed(db):
            return []
        visible_ids = await _guest_visible_member_ids(context, db)
    else:
        visible_ids = None

    res = await db.execute(select(FamilyRelation))
    return [
        RelationSummary(
            id=r.id,
            member_a_id=r.member_a_id,
            member_b_id=r.member_b_id,
            relation_type=r.relation_type,
        )
        for r in res.scalars().all()
        if visible_ids is None or (r.member_a_id in visible_ids and r.member_b_id in visible_ids)
    ]


@router.post("/relations", response_model=RelationSummary, status_code=status.HTTP_201_CREATED)
async def create_relation(
    payload: RelationCreateRequest,
    context: AuthContext = Depends(require_permission("family_space:manage")),
    db: AsyncSession = Depends(get_db),
) -> RelationSummary:
    if payload.member_a_id == payload.member_b_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Un membre ne peut pas avoir de lien familial avec lui-même.",
        )
    rel_type = payload.relation_type.strip().lower()
    if rel_type not in _ALLOWED_RELATIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Type de lien familial non reconnu.",
        )
    rel = FamilyRelation(
        member_a_id=payload.member_a_id,
        member_b_id=payload.member_b_id,
        relation_type=rel_type,
        created_by_id=context.member.id,
    )
    db.add(rel)
    await db.commit()
    await db.refresh(rel)
    return RelationSummary(
        id=rel.id,
        member_a_id=rel.member_a_id,
        member_b_id=rel.member_b_id,
        relation_type=rel.relation_type,
    )


@router.delete("/relations/{relation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_relation(
    relation_id: uuid.UUID,
    _context: AuthContext = Depends(require_permission("family_space:manage")),
    db: AsyncSession = Depends(get_db),
) -> None:
    res = await db.execute(select(FamilyRelation).where(FamilyRelation.id == relation_id))
    rel = res.scalar_one_or_none()
    if rel is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lien introuvable.")
    await db.delete(rel)
    await db.commit()


@router.get("/groups", response_model=list[GroupSummary])
async def list_groups(
    context: AuthContext = Depends(require_permission("family_space:read")),
    db: AsyncSession = Depends(get_db),
) -> list[GroupSummary]:
    if context.member.role == "guest":
        if not await _guest_directory_allowed(db):
            return []
        visible_ids = await _guest_visible_member_ids(context, db)
    else:
        visible_ids = None

    groups = (await db.execute(select(FamilyGroup).order_by(FamilyGroup.name.asc()))).scalars().all()
    memberships = (await db.execute(select(FamilyGroupMember))).scalars().all()
    by_group: dict[uuid.UUID, list[uuid.UUID]] = {}
    for membership in memberships:
        if visible_ids is not None and membership.member_id not in visible_ids:
            continue
        by_group.setdefault(membership.group_id, []).append(membership.member_id)
    return [
        GroupSummary(
            id=group.id,
            name=group.name,
            description=group.description,
            member_ids=by_group.get(group.id, []),
        )
        for group in groups
        if visible_ids is None or by_group.get(group.id)
    ]


@router.post("/groups", response_model=GroupSummary, status_code=status.HTTP_201_CREATED)
async def create_group(
    payload: GroupCreateRequest,
    context: AuthContext = Depends(require_permission("family_space:manage")),
    db: AsyncSession = Depends(get_db),
) -> GroupSummary:
    group = FamilyGroup(
        name=payload.name.strip(),
        description=payload.description.strip() if payload.description else None,
        created_by_id=context.member.id,
    )
    db.add(group)
    await db.flush()
    unique_ids = set(payload.member_ids) | {context.member.id}
    for mid in unique_ids:
        db.add(FamilyGroupMember(group_id=group.id, member_id=mid))
    await db.commit()
    await db.refresh(group)
    return GroupSummary(
        id=group.id,
        name=group.name,
        description=group.description,
        member_ids=list(unique_ids),
    )


@router.delete("/groups/{group_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_group(
    group_id: uuid.UUID,
    _context: AuthContext = Depends(require_permission("family_space:manage")),
    db: AsyncSession = Depends(get_db),
) -> None:
    res = await db.execute(select(FamilyGroup).where(FamilyGroup.id == group_id))
    group = res.scalar_one_or_none()
    if group is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Groupe introuvable.")
    await db.delete(group)
    await db.commit()
