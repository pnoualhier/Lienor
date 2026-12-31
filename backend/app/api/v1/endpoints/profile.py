from pathlib import Path
import re
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_auth_context
from app.core.config import get_settings
from app.core.database import get_db
from app.models.foundation import AppSetting, FamilyMember
from app.schemas.auth import MemberSummary, MessageResponse, ProfileUpdateRequest
from app.services.auth import build_member_summary

router = APIRouter(prefix="/profile", tags=["profile"])

_ALLOWED_AVATAR_NAME = re.compile(r"^[0-9a-f]{32}\.(jpg|png|webp)$")


def _detect_image_extension(data: bytes) -> str | None:
    """Validate actual file header magic bytes instead of trusting client MIME type."""
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def _resolve_avatar_path(filename: str) -> Path:
    if not _ALLOWED_AVATAR_NAME.match(filename):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image introuvable.")
    base_dir = Path(get_settings().avatar_storage_dir).resolve()
    target = (base_dir / filename).resolve()
    if not str(target).startswith(str(base_dir) + "/"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Accès interdit.")
    return target


@router.get("/me", response_model=MemberSummary)
async def get_my_profile(context: AuthContext = Depends(get_auth_context)) -> MemberSummary:
    return build_member_summary(context.member)


@router.patch("/me", response_model=MemberSummary)
async def update_my_profile(
    payload: ProfileUpdateRequest,
    context: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
) -> MemberSummary:
    member = context.member
    first_name = payload.first_name.strip() if payload.first_name is not None else member.first_name
    last_name = payload.last_name.strip() if payload.last_name is not None else member.last_name
    display_name = (
        payload.display_name.strip()
        if payload.display_name is not None
        else f"{first_name} {last_name}".strip()
    )
    if len(display_name) > 120:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Le nom d’affichage ne doit pas dépasser 120 caractères.",
        )

    member.first_name = first_name
    member.last_name = last_name
    member.display_name = display_name
    if payload.bio is not None:
        member.bio = payload.bio.strip() or None
    if "birth_date" in payload.model_fields_set:
        member.birth_date = payload.birth_date
    if payload.privacy_preferences is not None:
        member.privacy_preferences = payload.privacy_preferences.model_dump()

    await db.commit()
    await db.refresh(member)
    return build_member_summary(member)


@router.post("/me/avatar", response_model=MemberSummary)
async def upload_my_avatar(
    file: UploadFile = File(...),
    context: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
) -> MemberSummary:
    settings = get_settings()
    content = await file.read(settings.avatar_max_bytes + 1)
    if len(content) > settings.avatar_max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="La photo de profil ne doit pas dépasser 2 Mo.",
        )

    ext = _detect_image_extension(content)
    if ext is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Format d’image non pris en charge. Utilisez JPEG, PNG ou WebP.",
        )

    base_dir = Path(settings.avatar_storage_dir).resolve()
    base_dir.mkdir(parents=True, exist_ok=True)

    new_filename = f"{uuid.uuid4().hex}.{ext}"
    new_path = _resolve_avatar_path(new_filename)
    new_path.write_bytes(content)

    old_filename = context.member.avatar_filename
    context.member.avatar_filename = new_filename
    await db.commit()
    await db.refresh(context.member)

    if old_filename and _ALLOWED_AVATAR_NAME.match(old_filename):
        old_path = _resolve_avatar_path(old_filename)
        if old_path.exists():
            old_path.unlink(missing_ok=True)

    return build_member_summary(context.member)


@router.delete("/me/avatar", response_model=MessageResponse)
async def delete_my_avatar(
    context: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    old_filename = context.member.avatar_filename
    context.member.avatar_filename = None
    await db.commit()

    if old_filename and _ALLOWED_AVATAR_NAME.match(old_filename):
        old_path = _resolve_avatar_path(old_filename)
        if old_path.exists():
            old_path.unlink(missing_ok=True)

    return MessageResponse(message="Photo de profil supprimée.")


@router.get("/avatars/{filename}")
async def get_avatar(
    filename: str,
    context: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
) -> FileResponse:
    target = _resolve_avatar_path(filename)
    result = await db.execute(select(FamilyMember).where(FamilyMember.avatar_filename == filename))
    member = result.scalar_one_or_none()
    if member is None or member.status != "active":
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image introuvable.")

    if context.member.role == "guest" and member.id != context.member.id:
        setting_result = await db.execute(
            select(AppSetting).where(AppSetting.key == "allow_guest_directory")
        )
        setting = setting_result.scalar_one_or_none()
        guest_directory = bool(setting is not None and setting.value.get("value", False))
        visible_to_guests = bool(
            (member.privacy_preferences or {}).get("visible_to_guests", False)
        )
        if not guest_directory or not visible_to_guests:
            # Use 404 for hidden profiles to avoid avatar-based enumeration.
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image introuvable.")

    if not target.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image introuvable.")
    return FileResponse(
        target,
        headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store"},
    )
