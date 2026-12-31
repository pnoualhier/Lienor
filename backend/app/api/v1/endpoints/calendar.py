from datetime import date, datetime
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, require_permission
from app.core.database import get_db
from app.models.foundation import FamilyMember
from app.models.modules import CalendarEvent, CalendarRsvp
from app.modules.guard import require_module_enabled

router = APIRouter(
    prefix="/calendar",
    tags=["calendar"],
    dependencies=[Depends(require_module_enabled("calendar"))],
)


class EventCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=2000)
    location: str | None = Field(default=None, max_length=200)
    starts_at: datetime
    ends_at: datetime | None = None
    all_day: bool = False
    reminder_minutes: int | None = Field(default=60, ge=0, le=10080)
    invite_member_ids: list[uuid.UUID] = Field(default_factory=list)


class RsvpUpdateRequest(BaseModel):
    status: str = Field(pattern="^(accepted|declined|maybe)$")


class EventSummary(BaseModel):
    id: str
    title: str
    description: str | None
    location: str | None
    starts_at: str
    ends_at: str | None
    all_day: bool
    reminder_minutes: int | None
    is_birthday: bool
    created_by_id: str | None
    rsvps: list[dict]


@router.get("/events", response_model=list[EventSummary])
async def list_events(
    context: AuthContext = Depends(require_permission("calendar:read")),
    db: AsyncSession = Depends(get_db),
) -> list[EventSummary]:
    events = (await db.execute(select(CalendarEvent).order_by(CalendarEvent.starts_at.asc()))).scalars().all()
    rsvps = (await db.execute(select(CalendarRsvp))).scalars().all()
    rsvp_by_event: dict[uuid.UUID, list[dict]] = {}
    for r in rsvps:
        rsvp_by_event.setdefault(r.event_id, []).append(
            {"member_id": str(r.member_id), "status": r.status}
        )

    out: list[EventSummary] = [
        EventSummary(
            id=str(e.id),
            title=e.title,
            description=e.description,
            location=e.location,
            starts_at=e.starts_at.isoformat(),
            ends_at=e.ends_at.isoformat() if e.ends_at else None,
            all_day=e.all_day,
            reminder_minutes=e.reminder_minutes,
            is_birthday=False,
            created_by_id=str(e.created_by_id),
            rsvps=rsvp_by_event.get(e.id, []),
        )
        for e in events
    ]

    # Auto-project birthdays respecting privacy_preferences
    members = (await db.execute(select(FamilyMember).where(FamilyMember.status == "active"))).scalars().all()
    is_guest = context.member.role == "guest"
    year = date.today().year
    for m in members:
        if not m.birth_date:
            continue
        prefs = m.privacy_preferences or {}
        if is_guest and m.id != context.member.id and not prefs.get("visible_to_guests", False):
            continue
        if not prefs.get("show_birth_date", True) and m.id != context.member.id:
            continue
        try:
            bday = date(year, m.birth_date.month, m.birth_date.day)
        except ValueError:
            bday = date(year, 2, 28)
        out.append(
            EventSummary(
                id=f"birthday-{m.id}",
                title=f"Anniversaire de {m.display_name}",
                description=None,
                location=None,
                starts_at=f"{bday.isoformat()}T09:00:00+00:00",
                ends_at=None,
                all_day=True,
                reminder_minutes=1440,
                is_birthday=True,
                created_by_id=None,
                rsvps=[],
            )
        )
    out.sort(key=lambda item: item.starts_at)
    return out


@router.post("/events", response_model=EventSummary, status_code=status.HTTP_201_CREATED)
async def create_event(
    payload: EventCreateRequest,
    context: AuthContext = Depends(require_permission("calendar:write")),
    db: AsyncSession = Depends(get_db),
) -> EventSummary:
    ev = CalendarEvent(
        title=payload.title.strip(),
        description=payload.description.strip() if payload.description else None,
        location=payload.location.strip() if payload.location else None,
        starts_at=payload.starts_at,
        ends_at=payload.ends_at,
        all_day=payload.all_day,
        reminder_minutes=payload.reminder_minutes,
        created_by_id=context.member.id,
    )
    db.add(ev)
    await db.flush()
    rsvps_out: list[dict] = []
    db.add(CalendarRsvp(event_id=ev.id, member_id=context.member.id, status="accepted"))
    rsvps_out.append({"member_id": str(context.member.id), "status": "accepted"})
    for mid in set(payload.invite_member_ids):
        if mid == context.member.id:
            continue
        db.add(CalendarRsvp(event_id=ev.id, member_id=mid, status="invited"))
        rsvps_out.append({"member_id": str(mid), "status": "invited"})
    await db.commit()
    await db.refresh(ev)
    return EventSummary(
        id=str(ev.id),
        title=ev.title,
        description=ev.description,
        location=ev.location,
        starts_at=ev.starts_at.isoformat(),
        ends_at=ev.ends_at.isoformat() if ev.ends_at else None,
        all_day=ev.all_day,
        reminder_minutes=ev.reminder_minutes,
        is_birthday=False,
        created_by_id=str(ev.created_by_id),
        rsvps=rsvps_out,
    )


@router.put("/events/{event_id}/rsvp", status_code=status.HTTP_200_OK)
async def update_rsvp(
    event_id: uuid.UUID,
    payload: RsvpUpdateRequest,
    context: AuthContext = Depends(require_permission("calendar:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    res = await db.execute(
        select(CalendarRsvp).where(
            CalendarRsvp.event_id == event_id,
            CalendarRsvp.member_id == context.member.id,
        )
    )
    rsvp = res.scalar_one_or_none()
    if rsvp is None:
        rsvp = CalendarRsvp(event_id=event_id, member_id=context.member.id, status=payload.status)
        db.add(rsvp)
    else:
        rsvp.status = payload.status
    await db.commit()
    return {"event_id": str(event_id), "status": payload.status}


@router.delete("/events/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_event(
    event_id: uuid.UUID,
    context: AuthContext = Depends(require_permission("calendar:write")),
    db: AsyncSession = Depends(get_db),
) -> None:
    res = await db.execute(select(CalendarEvent).where(CalendarEvent.id == event_id))
    ev = res.scalar_one_or_none()
    if ev is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Événement introuvable.")
    if ev.created_by_id != context.member.id and context.member.role not in ("owner", "admin"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Suppression non autorisée.")
    await db.delete(ev)
    await db.commit()
