from datetime import date
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, require_permission
from app.core.database import get_db
from app.models.modules import (
    FamilyNote,
    FamilyPoll,
    PollOption,
    PollVote,
    SharedTask,
    ShoppingItem,
    ShoppingList,
)
from app.modules.guard import require_module_enabled

router = APIRouter(
    prefix="/organization",
    tags=["organization"],
    dependencies=[Depends(require_module_enabled("organization"))],
)


class ShoppingListCreate(BaseModel):
    title: str = Field(min_length=1, max_length=120)


class ShoppingItemCreate(BaseModel):
    label: str = Field(min_length=1, max_length=160)
    quantity: str | None = Field(default=None, max_length=60)


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=180)
    description: str | None = Field(default=None, max_length=1000)
    due_date: date | None = None
    assignee_id: uuid.UUID | None = None


class TaskStatusUpdate(BaseModel):
    status: str = Field(pattern="^(todo|doing|done)$")


class NoteCreate(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    content: str = Field(min_length=1, max_length=5000)
    is_pinned: bool = False


class PollCreate(BaseModel):
    question: str = Field(min_length=3, max_length=240)
    options: list[str] = Field(min_length=2, max_length=10)
    multiple_choice: bool = False


class PollCloseRequest(BaseModel):
    decision_summary: str | None = Field(default=None, max_length=500)


# --- Shopping lists ---
@router.get("/shopping-lists")
async def list_shopping_lists(
    _context: AuthContext = Depends(require_permission("organization:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    lists = (await db.execute(select(ShoppingList).order_by(ShoppingList.created_at.desc()))).scalars().all()
    items = (await db.execute(select(ShoppingItem).order_by(ShoppingItem.created_at.asc()))).scalars().all()
    by_list: dict[uuid.UUID, list[dict]] = {}
    for item in items:
        by_list.setdefault(item.list_id, []).append(
            {
                "id": str(item.id),
                "label": item.label,
                "quantity": item.quantity,
                "is_checked": item.is_checked,
            }
        )
    return [{"id": str(lst.id), "title": lst.title, "items": by_list.get(lst.id, [])} for lst in lists]


@router.post("/shopping-lists", status_code=status.HTTP_201_CREATED)
async def create_shopping_list(
    payload: ShoppingListCreate,
    context: AuthContext = Depends(require_permission("organization:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    lst = ShoppingList(title=payload.title.strip(), created_by_id=context.member.id)
    db.add(lst)
    await db.commit()
    await db.refresh(lst)
    return {"id": str(lst.id), "title": lst.title, "items": []}


@router.post("/shopping-lists/{list_id}/items", status_code=status.HTTP_201_CREATED)
async def add_shopping_item(
    list_id: uuid.UUID,
    payload: ShoppingItemCreate,
    context: AuthContext = Depends(require_permission("organization:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    item = ShoppingItem(
        list_id=list_id,
        label=payload.label.strip(),
        quantity=payload.quantity.strip() if payload.quantity else None,
        added_by_id=context.member.id,
    )
    db.add(item)
    await db.commit()
    await db.refresh(item)
    return {"id": str(item.id), "label": item.label, "quantity": item.quantity, "is_checked": False}


@router.patch("/shopping-items/{item_id}/toggle")
async def toggle_shopping_item(
    item_id: uuid.UUID,
    _context: AuthContext = Depends(require_permission("organization:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    res = await db.execute(select(ShoppingItem).where(ShoppingItem.id == item_id))
    item = res.scalar_one_or_none()
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Article introuvable.")
    item.is_checked = not item.is_checked
    await db.commit()
    return {"id": str(item.id), "is_checked": item.is_checked}


@router.delete("/shopping-lists/{list_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_shopping_list(
    list_id: uuid.UUID,
    _context: AuthContext = Depends(require_permission("organization:write")),
    db: AsyncSession = Depends(get_db),
) -> None:
    res = await db.execute(select(ShoppingList).where(ShoppingList.id == list_id))
    lst = res.scalar_one_or_none()
    if lst is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Liste introuvable.")
    await db.delete(lst)
    await db.commit()


# --- Shared tasks ---
@router.get("/tasks")
async def list_tasks(
    _context: AuthContext = Depends(require_permission("organization:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (await db.execute(select(SharedTask).order_by(SharedTask.due_date.asc().nullslast(), SharedTask.created_at.desc()))).scalars().all()
    return [
        {
            "id": str(t.id),
            "title": t.title,
            "description": t.description,
            "status": t.status,
            "due_date": t.due_date.isoformat() if t.due_date else None,
            "assignee_id": str(t.assignee_id) if t.assignee_id else None,
        }
        for t in rows
    ]


@router.post("/tasks", status_code=status.HTTP_201_CREATED)
async def create_task(
    payload: TaskCreate,
    context: AuthContext = Depends(require_permission("organization:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    task = SharedTask(
        title=payload.title.strip(),
        description=payload.description.strip() if payload.description else None,
        due_date=payload.due_date,
        assignee_id=payload.assignee_id,
        created_by_id=context.member.id,
    )
    db.add(task)
    await db.commit()
    await db.refresh(task)
    return {
        "id": str(task.id),
        "title": task.title,
        "description": task.description,
        "status": task.status,
        "due_date": task.due_date.isoformat() if task.due_date else None,
        "assignee_id": str(task.assignee_id) if task.assignee_id else None,
    }


@router.patch("/tasks/{task_id}")
async def update_task_status(
    task_id: uuid.UUID,
    payload: TaskStatusUpdate,
    _context: AuthContext = Depends(require_permission("organization:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    res = await db.execute(select(SharedTask).where(SharedTask.id == task_id))
    task = res.scalar_one_or_none()
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tâche introuvable.")
    task.status = payload.status
    await db.commit()
    return {"id": str(task.id), "status": task.status}


@router.delete("/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_task(
    task_id: uuid.UUID,
    _context: AuthContext = Depends(require_permission("organization:write")),
    db: AsyncSession = Depends(get_db),
) -> None:
    res = await db.execute(select(SharedTask).where(SharedTask.id == task_id))
    task = res.scalar_one_or_none()
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tâche introuvable.")
    await db.delete(task)
    await db.commit()


# --- Notes ---
@router.get("/notes")
async def list_notes(
    _context: AuthContext = Depends(require_permission("organization:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (await db.execute(select(FamilyNote).order_by(FamilyNote.is_pinned.desc(), FamilyNote.updated_at.desc()))).scalars().all()
    return [
        {
            "id": str(n.id),
            "title": n.title,
            "content": n.content,
            "is_pinned": n.is_pinned,
            "author_id": str(n.author_id),
            "updated_at": n.updated_at.isoformat(),
        }
        for n in rows
    ]


@router.post("/notes", status_code=status.HTTP_201_CREATED)
async def create_note(
    payload: NoteCreate,
    context: AuthContext = Depends(require_permission("organization:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    note = FamilyNote(
        title=payload.title.strip(),
        content=payload.content.strip(),
        is_pinned=payload.is_pinned,
        author_id=context.member.id,
    )
    db.add(note)
    await db.commit()
    await db.refresh(note)
    return {
        "id": str(note.id),
        "title": note.title,
        "content": note.content,
        "is_pinned": note.is_pinned,
        "author_id": str(note.author_id),
        "updated_at": note.updated_at.isoformat(),
    }


@router.delete("/notes/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_note(
    note_id: uuid.UUID,
    _context: AuthContext = Depends(require_permission("organization:write")),
    db: AsyncSession = Depends(get_db),
) -> None:
    res = await db.execute(select(FamilyNote).where(FamilyNote.id == note_id))
    note = res.scalar_one_or_none()
    if note is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Note introuvable.")
    await db.delete(note)
    await db.commit()


# --- Polls & collective decisions ---
@router.get("/polls")
async def list_polls(
    context: AuthContext = Depends(require_permission("organization:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    polls = (await db.execute(select(FamilyPoll).order_by(FamilyPoll.created_at.desc()))).scalars().all()
    options = (await db.execute(select(PollOption))).scalars().all()
    votes = (await db.execute(select(PollVote))).scalars().all()
    opts_by_poll: dict[uuid.UUID, list[PollOption]] = {}
    for o in options:
        opts_by_poll.setdefault(o.poll_id, []).append(o)
    votes_by_opt: dict[uuid.UUID, list[uuid.UUID]] = {}
    for v in votes:
        votes_by_opt.setdefault(v.option_id, []).append(v.member_id)

    return [
        {
            "id": str(p.id),
            "question": p.question,
            "multiple_choice": p.multiple_choice,
            "is_closed": p.is_closed,
            "decision_summary": p.decision_summary,
            "options": [
                {
                    "id": str(o.id),
                    "label": o.label,
                    "votes": len(votes_by_opt.get(o.id, [])),
                    "voted_by_me": context.member.id in votes_by_opt.get(o.id, []),
                }
                for o in opts_by_poll.get(p.id, [])
            ],
        }
        for p in polls
    ]


@router.post("/polls", status_code=status.HTTP_201_CREATED)
async def create_poll(
    payload: PollCreate,
    context: AuthContext = Depends(require_permission("organization:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    cleaned = [o.strip() for o in payload.options if o.strip()]
    if len(cleaned) < 2:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Au moins deux choix sont requis.")
    poll = FamilyPoll(
        question=payload.question.strip(),
        multiple_choice=payload.multiple_choice,
        created_by_id=context.member.id,
    )
    db.add(poll)
    await db.flush()
    created_opts: list[dict] = []
    for label in cleaned:
        opt = PollOption(poll_id=poll.id, label=label[:160])
        db.add(opt)
        await db.flush()
        created_opts.append({"id": str(opt.id), "label": opt.label, "votes": 0, "voted_by_me": False})
    await db.commit()
    return {
        "id": str(poll.id),
        "question": poll.question,
        "multiple_choice": poll.multiple_choice,
        "is_closed": False,
        "decision_summary": None,
        "options": created_opts,
    }


@router.post("/polls/{poll_id}/vote/{option_id}")
async def vote_poll(
    poll_id: uuid.UUID,
    option_id: uuid.UUID,
    context: AuthContext = Depends(require_permission("organization:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    poll = (await db.execute(select(FamilyPoll).where(FamilyPoll.id == poll_id))).scalar_one_or_none()
    if poll is None or poll.is_closed:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Sondage introuvable ou clôturé.")
    option = (
        await db.execute(
            select(PollOption).where(
                PollOption.id == option_id,
                PollOption.poll_id == poll_id,
            )
        )
    ).scalar_one_or_none()
    if option is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cette option n’appartient pas à ce sondage.",
        )
    if not poll.multiple_choice:
        prev = (
            await db.execute(
                select(PollVote).where(
                    PollVote.poll_id == poll_id, PollVote.member_id == context.member.id
                )
            )
        ).scalars().all()
        for pv in prev:
            await db.delete(pv)
    existing = (
        await db.execute(
            select(PollVote).where(
                PollVote.poll_id == poll_id,
                PollVote.option_id == option_id,
                PollVote.member_id == context.member.id,
            )
        )
    ).scalar_one_or_none()
    if existing:
        await db.delete(existing)
    else:
        db.add(PollVote(poll_id=poll_id, option_id=option_id, member_id=context.member.id))
    await db.commit()
    return {"ok": True}


@router.post("/polls/{poll_id}/close")
async def close_poll(
    poll_id: uuid.UUID,
    payload: PollCloseRequest,
    _context: AuthContext = Depends(require_permission("organization:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    poll = (await db.execute(select(FamilyPoll).where(FamilyPoll.id == poll_id))).scalar_one_or_none()
    if poll is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Sondage introuvable.")
    poll.is_closed = True
    poll.decision_summary = payload.decision_summary.strip() if payload.decision_summary else None
    await db.commit()
    return {"id": str(poll.id), "is_closed": True, "decision_summary": poll.decision_summary}
