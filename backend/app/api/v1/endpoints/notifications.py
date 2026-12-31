from datetime import datetime, timezone
import ipaddress
import json
from urllib.parse import urlparse
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_auth_context
from app.core.config import get_settings
from app.core.database import get_db
from app.models.foundation import NotificationPreference, PushSubscription
from app.schemas.auth import MessageResponse
from app.schemas.notifications import (
    NotificationPreferencesPayload,
    NotificationPreferencesResponse,
    PushSubscriptionCreateRequest,
    PushSubscriptionSummary,
    PushTestResponse,
    VapidPublicKeyResponse,
)

router = APIRouter(prefix="/notifications", tags=["notifications"])


def _validate_push_endpoint(raw_url: str) -> str:
    """Restrict Web Push endpoints to valid public HTTPS hosts (defense against SSRF)."""
    parsed = urlparse(raw_url.strip())
    if parsed.scheme != "https" or not parsed.hostname:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="L’endpoint de notification push doit utiliser HTTPS.",
        )

    host = parsed.hostname.lower()
    if host in {"localhost", "127.0.0.1", "::1"} or host.endswith(".local"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Adresse de service push non autorisée.",
        )

    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        ip = None

    if ip is not None and (
        ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Adresse IP privée interdite pour un endpoint push.",
        )

    return raw_url.strip()


def _serialize_preferences(pref: NotificationPreference | None) -> NotificationPreferencesResponse:
    if pref is None:
        return NotificationPreferencesResponse()
    return NotificationPreferencesResponse(
        enabled=pref.enabled,
        direct_messages=pref.direct_messages,
        group_messages=pref.group_messages,
        mentions_only=pref.mentions_only,
        invitations=pref.invitations,
        calls_if_supported=pref.calls_if_supported,
        silent_mode=pref.silent_mode,
        quiet_hours_start=pref.quiet_hours_start,
        quiet_hours_end=pref.quiet_hours_end,
        include_preview=False,
        updated_at=pref.updated_at,
    )


@router.get("/vapid-public-key", response_model=VapidPublicKeyResponse)
async def get_vapid_public_key() -> VapidPublicKeyResponse:
    settings = get_settings()
    configured = bool(settings.vapid_public_key.strip() and settings.vapid_private_key.strip())
    return VapidPublicKeyResponse(
        configured=configured,
        public_key=settings.vapid_public_key.strip() if configured else None,
    )


@router.get("/preferences", response_model=NotificationPreferencesResponse)
async def get_notification_preferences(
    context: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
) -> NotificationPreferencesResponse:
    result = await db.execute(
        select(NotificationPreference).where(NotificationPreference.member_id == context.member.id)
    )
    return _serialize_preferences(result.scalar_one_or_none())


@router.put("/preferences", response_model=NotificationPreferencesResponse)
async def update_notification_preferences(
    payload: NotificationPreferencesPayload,
    context: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
) -> NotificationPreferencesResponse:
    result = await db.execute(
        select(NotificationPreference).where(NotificationPreference.member_id == context.member.id)
    )
    pref = result.scalar_one_or_none()
    if pref is None:
        pref = NotificationPreference(member_id=context.member.id)
        db.add(pref)

    pref.enabled = payload.enabled
    pref.direct_messages = payload.direct_messages
    pref.group_messages = payload.group_messages
    pref.mentions_only = payload.mentions_only
    pref.invitations = payload.invitations
    pref.calls_if_supported = payload.calls_if_supported
    pref.silent_mode = payload.silent_mode
    pref.quiet_hours_start = payload.quiet_hours_start
    pref.quiet_hours_end = payload.quiet_hours_end
    # Privacy invariant: server-side push never carries plaintext private message previews.
    pref.include_preview = False

    await db.commit()
    await db.refresh(pref)
    return _serialize_preferences(pref)


@router.get("/subscriptions", response_model=list[PushSubscriptionSummary])
async def list_push_subscriptions(
    context: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
) -> list[PushSubscriptionSummary]:
    result = await db.execute(
        select(PushSubscription)
        .where(PushSubscription.member_id == context.member.id)
        .order_by(PushSubscription.created_at.desc())
    )
    rows = result.scalars().all()
    return [
        PushSubscriptionSummary(
            id=row.id,
            device_label=row.device_label,
            endpoint_host=urlparse(row.endpoint).hostname or "inconnu",
            is_active=row.is_active,
            created_at=row.created_at,
            last_used_at=row.last_used_at,
        )
        for row in rows
    ]


@router.post(
    "/subscriptions",
    response_model=PushSubscriptionSummary,
    status_code=status.HTTP_201_CREATED,
)
async def create_push_subscription(
    payload: PushSubscriptionCreateRequest,
    request: Request,
    context: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
) -> PushSubscriptionSummary:
    endpoint = _validate_push_endpoint(payload.endpoint)
    user_agent = (request.headers.get("user-agent") or "")[:255] or None

    existing_res = await db.execute(
        select(PushSubscription).where(PushSubscription.endpoint == endpoint)
    )
    existing = existing_res.scalar_one_or_none()
    if existing is not None:
        if existing.member_id != context.member.id:
            # Reassign endpoint cleanly only if the browser itself is now logged in as this member
            existing.member_id = context.member.id
        existing.p256dh = payload.keys.p256dh
        existing.auth = payload.keys.auth
        existing.device_label = payload.device_label.strip()
        existing.user_agent = user_agent
        existing.is_active = True
        sub = existing
    else:
        sub = PushSubscription(
            member_id=context.member.id,
            endpoint=endpoint,
            p256dh=payload.keys.p256dh,
            auth=payload.keys.auth,
            device_label=payload.device_label.strip(),
            user_agent=user_agent,
            is_active=True,
        )
        db.add(sub)

    await db.commit()
    await db.refresh(sub)
    return PushSubscriptionSummary(
        id=sub.id,
        device_label=sub.device_label,
        endpoint_host=urlparse(sub.endpoint).hostname or "inconnu",
        is_active=sub.is_active,
        created_at=sub.created_at,
        last_used_at=sub.last_used_at,
    )


@router.delete("/subscriptions/{subscription_id}", response_model=MessageResponse)
async def delete_push_subscription(
    subscription_id: uuid.UUID,
    context: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    result = await db.execute(
        select(PushSubscription).where(
            PushSubscription.id == subscription_id,
            PushSubscription.member_id == context.member.id,
        )
    )
    sub = result.scalar_one_or_none()
    if sub is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Abonnement push introuvable.",
        )
    await db.delete(sub)
    await db.commit()
    return MessageResponse(message="Abonnement push supprimé.")


@router.post("/test", response_model=PushTestResponse)
async def send_test_push(
    context: AuthContext = Depends(get_auth_context),
    db: AsyncSession = Depends(get_db),
) -> PushTestResponse:
    settings = get_settings()
    if not settings.vapid_public_key.strip() or not settings.vapid_private_key.strip():
        return PushTestResponse(
            sent=0,
            failed=0,
            configured=False,
            detail="Les clés VAPID ne sont pas encore configurées sur le serveur.",
        )

    try:
        from pywebpush import webpush  # type: ignore[import-untyped]
    except ImportError:
        return PushTestResponse(
            sent=0,
            failed=0,
            configured=False,
            detail="Le paquet pywebpush n’est pas installé sur ce serveur.",
        )

    result = await db.execute(
        select(PushSubscription).where(
            PushSubscription.member_id == context.member.id,
            PushSubscription.is_active.is_(True),
        )
    )
    subs = result.scalars().all()
    if not subs:
        return PushTestResponse(
            sent=0,
            failed=0,
            configured=True,
            detail="Aucun appareil abonné aux notifications push pour ce compte.",
        )

    opaque_payload = json.dumps(
        {
            "kind": "test",
            "title": "Lienor",
            "body": "Notification push opaque de test reçue.",
            "url": "/parametres",
            "tag": "lienor-test",
            "silent": False,
        }
    )

    sent = 0
    failed = 0
    now = datetime.now(timezone.utc)
    for sub in subs:
        try:
            webpush(
                subscription_info={
                    "endpoint": sub.endpoint,
                    "keys": {"p256dh": sub.p256dh, "auth": sub.auth},
                },
                data=opaque_payload,
                vapid_private_key=settings.vapid_private_key.strip(),
                vapid_claims={"sub": settings.vapid_subject.strip()},
                ttl=120,
            )
            sub.last_used_at = now
            sent += 1
        except Exception as exc:
            resp = getattr(exc, "response", None)
            status_code = getattr(resp, "status_code", None)
            if status_code in (404, 410):
                sub.is_active = False
            failed += 1

    await db.commit()
    return PushTestResponse(
        sent=sent,
        failed=failed,
        configured=True,
        detail=f"{sent} notification(s) envoyée(s), {failed} échec(s).",
    )
