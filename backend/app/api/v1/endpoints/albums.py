from datetime import date, datetime
from pathlib import Path
import re
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, require_permission
from app.core.config import get_settings
from app.core.database import get_db
from app.models.modules import Album, AlbumComment, AlbumMedia, AlbumMember, AlbumReaction
from app.modules.guard import require_module_enabled

router = APIRouter(
    prefix="/albums",
    tags=["albums"],
    dependencies=[Depends(require_module_enabled("albums"))],
)

_SAFE_BLOB_NAME = re.compile(r"^[0-9a-f]{32}\.enc$")


def _resolve_album_blob(filename: str) -> Path:
    if not _SAFE_BLOB_NAME.match(filename):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Média introuvable.")
    base_dir = Path(get_settings().album_storage_dir).resolve()
    base_dir.mkdir(parents=True, exist_ok=True)
    target = (base_dir / filename).resolve()
    if not str(target).startswith(str(base_dir) + "/"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Chemin non autorisé.")
    return target


async def _get_album_role(
    db: AsyncSession, album_id: uuid.UUID, member_id: uuid.UUID, is_admin: bool
) -> str | None:
    if is_admin:
        return "manager"
    res = await db.execute(
        select(AlbumMember).where(
            AlbumMember.album_id == album_id,
            AlbumMember.member_id == member_id,
        )
    )
    row = res.scalar_one_or_none()
    return row.access_role if row else None


class AlbumCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=140)
    description: str | None = Field(default=None, max_length=1000)
    event_tag: str | None = Field(default=None, max_length=80)
    event_date: date | None = None
    encryption_key_fingerprint: str = Field(min_length=16, max_length=64)


class AlbumSummary(BaseModel):
    id: uuid.UUID
    title: str
    description: str | None
    event_tag: str | None
    event_date: str | None
    encryption_key_fingerprint: str
    created_by_id: uuid.UUID
    my_role: str
    media_count: int
    created_at: datetime


class AlbumShareRequest(BaseModel):
    member_id: uuid.UUID
    access_role: str = Field(pattern="^(viewer|contributor|manager)$")


class CommentCreateRequest(BaseModel):
    body: str = Field(min_length=1, max_length=1000)


class ReactionToggleRequest(BaseModel):
    emoji: str = Field(min_length=1, max_length=16)


class AlbumMediaSummary(BaseModel):
    id: uuid.UUID
    album_id: uuid.UUID
    uploader_id: uuid.UUID
    original_filename: str
    mimetype: str
    size_bytes: int
    iv_b64: str
    sha256_b64: str
    caption: str | None
    taken_at: datetime | None
    created_at: datetime
    comments: list[dict]
    reactions: list[dict]


@router.get("", response_model=list[AlbumSummary])
async def list_albums(
    context: AuthContext = Depends(require_permission("albums:read")),
    db: AsyncSession = Depends(get_db),
) -> list[AlbumSummary]:
    is_admin = "albums:manage" in context.permissions
    albums = (await db.execute(select(Album).order_by(Album.event_date.desc().nullslast(), Album.created_at.desc()))).scalars().all()
    memberships = (
        await db.execute(select(AlbumMember).where(AlbumMember.member_id == context.member.id))
    ).scalars().all()
    role_by_album = {m.album_id: m.access_role for m in memberships}
    media_rows = (await db.execute(select(AlbumMedia.album_id))).all()
    counts: dict[uuid.UUID, int] = {}
    for (aid,) in media_rows:
        counts[aid] = counts.get(aid, 0) + 1

    out: list[AlbumSummary] = []
    for a in albums:
        my_role = role_by_album.get(a.id) or ("manager" if is_admin or a.created_by_id == context.member.id else None)
        if not my_role:
            continue
        out.append(
            AlbumSummary(
                id=a.id,
                title=a.title,
                description=a.description,
                event_tag=a.event_tag,
                event_date=a.event_date.isoformat() if a.event_date else None,
                encryption_key_fingerprint=a.encryption_key_fingerprint,
                created_by_id=a.created_by_id,
                my_role=my_role,
                media_count=counts.get(a.id, 0),
                created_at=a.created_at,
            )
        )
    return out


@router.post("", response_model=AlbumSummary, status_code=status.HTTP_201_CREATED)
async def create_album(
    payload: AlbumCreateRequest,
    context: AuthContext = Depends(require_permission("albums:create")),
    db: AsyncSession = Depends(get_db),
) -> AlbumSummary:
    album = Album(
        title=payload.title.strip(),
        description=payload.description.strip() if payload.description else None,
        event_tag=payload.event_tag.strip() if payload.event_tag else None,
        event_date=payload.event_date,
        encryption_key_fingerprint=payload.encryption_key_fingerprint.strip(),
        created_by_id=context.member.id,
    )
    db.add(album)
    await db.flush()
    db.add(AlbumMember(album_id=album.id, member_id=context.member.id, access_role="manager"))
    await db.commit()
    await db.refresh(album)
    return AlbumSummary(
        id=album.id,
        title=album.title,
        description=album.description,
        event_tag=album.event_tag,
        event_date=album.event_date.isoformat() if album.event_date else None,
        encryption_key_fingerprint=album.encryption_key_fingerprint,
        created_by_id=album.created_by_id,
        my_role="manager",
        media_count=0,
        created_at=album.created_at,
    )


@router.delete("/{album_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_album(
    album_id: uuid.UUID,
    context: AuthContext = Depends(require_permission("albums:read")),
    db: AsyncSession = Depends(get_db),
) -> None:
    role = await _get_album_role(db, album_id, context.member.id, "albums:manage" in context.permissions)
    if role != "manager":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Droits insuffisants.")
    res = await db.execute(select(Album).where(Album.id == album_id))
    album = res.scalar_one_or_none()
    if album is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Album introuvable.")
    media_rows = (await db.execute(select(AlbumMedia).where(AlbumMedia.album_id == album_id))).scalars().all()
    for m in media_rows:
        try:
            _resolve_album_blob(m.storage_filename).unlink(missing_ok=True)
        except Exception:
            pass
    await db.delete(album)
    await db.commit()


@router.post("/{album_id}/members", status_code=status.HTTP_204_NO_CONTENT)
async def share_album_member(
    album_id: uuid.UUID,
    payload: AlbumShareRequest,
    context: AuthContext = Depends(require_permission("albums:read")),
    db: AsyncSession = Depends(get_db),
) -> None:
    role = await _get_album_role(db, album_id, context.member.id, "albums:manage" in context.permissions)
    if role != "manager":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Seul un gestionnaire peut partager cet album.")
    res = await db.execute(
        select(AlbumMember).where(AlbumMember.album_id == album_id, AlbumMember.member_id == payload.member_id)
    )
    existing = res.scalar_one_or_none()
    if existing:
        existing.access_role = payload.access_role
    else:
        db.add(AlbumMember(album_id=album_id, member_id=payload.member_id, access_role=payload.access_role))
    await db.commit()


@router.get("/{album_id}/media", response_model=list[AlbumMediaSummary])
async def list_album_media(
    album_id: uuid.UUID,
    context: AuthContext = Depends(require_permission("albums:read")),
    db: AsyncSession = Depends(get_db),
) -> list[AlbumMediaSummary]:
    role = await _get_album_role(db, album_id, context.member.id, "albums:manage" in context.permissions)
    if role is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Accès refusé à cet album.")
    rows = (
        await db.execute(
            select(AlbumMedia)
            .where(AlbumMedia.album_id == album_id)
            .order_by(AlbumMedia.taken_at.desc().nullslast(), AlbumMedia.created_at.desc())
        )
    ).scalars().all()
    media_ids = [r.id for r in rows]
    comments_by_media: dict[uuid.UUID, list[dict]] = {}
    reactions_by_media: dict[uuid.UUID, list[dict]] = {}
    if media_ids:
        comments = (await db.execute(select(AlbumComment).where(AlbumComment.media_id.in_(media_ids)).order_by(AlbumComment.created_at.asc()))).scalars().all()
        for c in comments:
            comments_by_media.setdefault(c.media_id, []).append(
                {
                    "id": str(c.id),
                    "author_id": str(c.author_id),
                    "body": c.body,
                    "created_at": c.created_at.isoformat(),
                }
            )
        reactions = (await db.execute(select(AlbumReaction).where(AlbumReaction.media_id.in_(media_ids)))).scalars().all()
        for r in reactions:
            reactions_by_media.setdefault(r.media_id, []).append(
                {"emoji": r.emoji, "member_id": str(r.member_id)}
            )

    return [
        AlbumMediaSummary(
            id=row.id,
            album_id=row.album_id,
            uploader_id=row.uploader_id,
            original_filename=row.original_filename,
            mimetype=row.mimetype,
            size_bytes=row.size_bytes,
            iv_b64=row.iv_b64,
            sha256_b64=row.sha256_b64,
            caption=row.caption,
            taken_at=row.taken_at,
            created_at=row.created_at,
            comments=comments_by_media.get(row.id, []),
            reactions=reactions_by_media.get(row.id, []),
        )
        for row in rows
    ]


@router.post("/{album_id}/media", response_model=AlbumMediaSummary, status_code=status.HTTP_201_CREATED)
async def upload_encrypted_album_media(
    album_id: uuid.UUID,
    file: UploadFile = File(...),
    original_filename: str = Form(...),
    mimetype: str = Form(...),
    iv_b64: str = Form(...),
    sha256_b64: str = Form(...),
    caption: str = Form(""),
    context: AuthContext = Depends(require_permission("albums:read")),
    db: AsyncSession = Depends(get_db),
) -> AlbumMediaSummary:
    role = await _get_album_role(db, album_id, context.member.id, "albums:manage" in context.permissions)
    if role not in ("contributor", "manager"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Ajout non autorisé sur cet album.")

    max_bytes = get_settings().album_max_bytes
    data = await file.read(max_bytes + 1)
    if not data or len(data) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Taille du fichier chiffré invalide ou supérieure à 50 Mo.",
        )

    storage_name = f"{uuid.uuid4().hex}.enc"
    target = _resolve_album_blob(storage_name)
    target.write_bytes(data)

    row = AlbumMedia(
        album_id=album_id,
        uploader_id=context.member.id,
        storage_filename=storage_name,
        original_filename=Path(original_filename).name[:200] or "souvenir",
        mimetype=mimetype[:120] or "application/octet-stream",
        size_bytes=len(data),
        iv_b64=iv_b64[:64],
        sha256_b64=sha256_b64[:64],
        caption=caption.strip()[:500] or None,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return AlbumMediaSummary(
        id=row.id,
        album_id=row.album_id,
        uploader_id=row.uploader_id,
        original_filename=row.original_filename,
        mimetype=row.mimetype,
        size_bytes=row.size_bytes,
        iv_b64=row.iv_b64,
        sha256_b64=row.sha256_b64,
        caption=row.caption,
        taken_at=row.taken_at,
        created_at=row.created_at,
        comments=[],
        reactions=[],
    )


@router.get("/media/{media_id}/blob")
async def download_encrypted_album_blob(
    media_id: uuid.UUID,
    context: AuthContext = Depends(require_permission("albums:read")),
    db: AsyncSession = Depends(get_db),
) -> FileResponse:
    res = await db.execute(select(AlbumMedia).where(AlbumMedia.id == media_id))
    media = res.scalar_one_or_none()
    if media is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Média introuvable.")
    role = await _get_album_role(db, media.album_id, context.member.id, "albums:manage" in context.permissions)
    if role is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Accès refusé.")
    target = _resolve_album_blob(media.storage_filename)
    if not target.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Fichier absent du stockage.")
    return FileResponse(
        target,
        media_type="application/octet-stream",
        filename=media.storage_filename,
        headers={"Cache-Control": "private, no-store"},
    )


@router.post("/media/{media_id}/comments", status_code=status.HTTP_201_CREATED)
async def add_album_comment(
    media_id: uuid.UUID,
    payload: CommentCreateRequest,
    context: AuthContext = Depends(require_permission("albums:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    res = await db.execute(select(AlbumMedia).where(AlbumMedia.id == media_id))
    media = res.scalar_one_or_none()
    if media is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Média introuvable.")
    role = await _get_album_role(db, media.album_id, context.member.id, "albums:manage" in context.permissions)
    if role not in ("contributor", "manager"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Accès refusé.")
    c = AlbumComment(media_id=media_id, author_id=context.member.id, body=payload.body.strip())
    db.add(c)
    await db.commit()
    await db.refresh(c)
    return {"id": str(c.id), "author_id": str(c.author_id), "body": c.body, "created_at": c.created_at.isoformat()}


@router.post("/media/{media_id}/reactions", status_code=status.HTTP_200_OK)
async def toggle_album_reaction(
    media_id: uuid.UUID,
    payload: ReactionToggleRequest,
    context: AuthContext = Depends(require_permission("albums:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    res = await db.execute(select(AlbumMedia).where(AlbumMedia.id == media_id))
    media = res.scalar_one_or_none()
    if media is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Média introuvable.")
    role = await _get_album_role(db, media.album_id, context.member.id, "albums:manage" in context.permissions)
    if role not in ("contributor", "manager"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Accès refusé.")
    existing_res = await db.execute(
        select(AlbumReaction).where(
            AlbumReaction.media_id == media_id,
            AlbumReaction.member_id == context.member.id,
            AlbumReaction.emoji == payload.emoji.strip(),
        )
    )
    existing = existing_res.scalar_one_or_none()
    if existing:
        await db.delete(existing)
        await db.commit()
        return {"active": False}
    db.add(AlbumReaction(media_id=media_id, member_id=context.member.id, emoji=payload.emoji.strip()))
    await db.commit()
    return {"active": True}
