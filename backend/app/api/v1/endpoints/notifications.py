from datetime import datetime, timezone
import asyncio
import ipaddress
import json
import socket
from urllib.parse import urlparse
import uuid

import requests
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
    try:
        port = parsed.port
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Le port de l’endpoint de notification push est invalide.",
        ) from exc
    if parsed.username or parsed.password or port not in (None, 443):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="L’endpoint de notification push doit utiliser HTTPS sur le port 443.",
        )

    host = parsed.hostname.lower().rstrip(".")
    if host in {"localhost", "127.0.0.1", "::1"} or host.endswith(".local"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Adresse de service push non autorisée.",
        )

    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        ip = None

    if ip is not None and not ip.is_global:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Adresse IP privée ou non publique interdite pour un endpoint push.",
        )

    return raw_url.strip()


async def _resolve_push_endpoint(raw_url: str) -> str:
    """Validate every DNS address before pywebpush performs a request."""
    endpoint = _validate_push_endpoint(raw_url)
    host = urlparse(endpoint).hostname or ""
    try:
        addresses = await asyncio.to_thread(
            socket.getaddrinfo,
            host,
            443,
            type=socket.SOCK_STREAM,
        )
    except (OSError, UnicodeError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Le service push ne peut pas être résolu.",
        ) from exc

    valid_addresses = 0
    for address in addresses:
        try:
            ip = ipaddress.ip_address(address[4][0])
        except (ValueError, IndexError):
            continue
        valid_addresses += 1
        if not ip.is_global:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Le service push résout vers une adresse privée ou non publique.",
            )
    if valid_addresses == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Le service push ne fournit aucune adresse IP exploitable.",
        )
    return endpoint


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


def _vapid_configuration(settings) -> tuple[bool, str | None, str | None]:
    public_key = settings.vapid_public_key.strip()
    private_key = settings.vapid_private_key.strip()
    if not public_key or not private_key:
        return False, None, "Les clés VAPID ne sont pas configurées sur le serveur."
    try:
        from cryptography.hazmat.primitives import serialization
        from py_vapid import Vapid

        vapid = Vapid.from_string(private_key)
        configured_public = Vapid.from_raw_public(public_key.encode())
        derived_public = vapid.public_key.public_bytes(
            serialization.Encoding.X962,
            serialization.PublicFormat.UncompressedPoint,
        )
        expected_public = configured_public.public_key.public_bytes(
            serialization.Encoding.X962,
            serialization.PublicFormat.UncompressedPoint,
        )
        if derived_public != expected_public:
            return False, None, "La paire VAPID publique/privée est incohérente."
    except Exception:
        return False, None, "Le format de la paire VAPID est invalide."
    return True, public_key, None


@router.get("/vapid-public-key", response_model=VapidPublicKeyResponse)
async def get_vapid_public_key() -> VapidPublicKeyResponse:
    configured, public_key, _error = _vapid_configuration(get_settings())
    return VapidPublicKeyResponse(configured=configured, public_key=public_key if configured else None)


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
            endpoint=row.endpoint,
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
    user_agent = (request.headers.get("user-agent") or "")[:255] or None

    existing_res = await db.execute(
        select(PushSubscription).where(PushSubscription.endpoint == payload.endpoint.strip())
    )
    existing = existing_res.scalar_one_or_none()
    if existing is not None and existing.member_id != context.member.id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cet endpoint push est déjà associé à un autre membre.",
        )

    endpoint = await _resolve_push_endpoint(payload.endpoint)
    if existing is not None:
        existing.endpoint = endpoint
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
        endpoint=sub.endpoint,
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
    configured, _public_key, vapid_error = _vapid_configuration(settings)
    if not configured:
        return PushTestResponse(
            sent=0,
            failed=0,
            configured=False,
            detail=vapid_error or "Les clés VAPID ne sont pas configurées sur le serveur.",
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

    pref_result = await db.execute(
        select(NotificationPreference).where(
            NotificationPreference.member_id == context.member.id
        )
    )
    preference = pref_result.scalar_one_or_none()
    if preference is not None and not preference.enabled:
        return PushTestResponse(
            sent=0,
            failed=0,
            configured=True,
            detail="Les notifications sont désactivées dans les préférences de ce membre.",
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
    session = requests.Session()
    # Never follow a push endpoint redirect to a different, potentially private service.
    session.max_redirects = 0
    session.trust_env = False
    try:
        for sub in subs:
            try:
                endpoint = await _resolve_push_endpoint(sub.endpoint)
                webpush(
                    subscription_info={
                        "endpoint": endpoint,
                        "keys": {"p256dh": sub.p256dh, "auth": sub.auth},
                    },
                    data=opaque_payload,
                    vapid_private_key=settings.vapid_private_key.strip(),
                    vapid_claims={"sub": settings.vapid_subject.strip()},
                    ttl=120,
                    timeout=15,
                    requests_session=session,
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
    finally:
        session.close()
    return PushTestResponse(
        sent=sent,
        failed=failed,
        configured=True,
        detail=f"{sent} notification(s) envoyée(s), {failed} échec(s).",
    )
