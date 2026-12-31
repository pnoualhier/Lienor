from dataclasses import dataclass
import logging
import re
from typing import Any
from urllib.parse import quote

import httpx

from app.core.config import get_settings

logger = logging.getLogger("lienor.synapse_admin")

_LOCALPART_SAFE = re.compile(r"^[a-z0-9._=\-/+]{2,64}$")


class SynapseProvisionError(Exception):
    """Structured non-sensitive error returned when Synapse Admin API fails."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass
class MatrixDeviceInfo:
    device_id: str
    display_name: str | None
    last_seen_ts: int | None
    last_seen_ip_present: bool


def format_matrix_user_id(username: str, server_name: str | None = None) -> str:
    localpart = username.strip().lower()
    if not _LOCALPART_SAFE.match(localpart):
        raise SynapseProvisionError(
            "INVALID_MATRIX_LOCALPART",
            "L’identifiant ne peut pas être converti en identifiant Matrix valide.",
        )
    domain = (server_name or get_settings().synapse_server_name).strip()
    return f"@{localpart}:{domain}"


class SynapseAdminClient:
    """
    Server-side client communicating strictly over the internal Docker network
    with Matrix Synapse Admin API. Never fetches, receives, or stores private E2EE keys.
    """

    def __init__(self) -> None:
        settings = get_settings()
        self.base_url = settings.synapse_internal_url
        self.admin_token = settings.synapse_admin_access_token.strip()
        self.timeout = settings.synapse_timeout_sec

    @property
    def is_configured(self) -> bool:
        return bool(self.base_url and self.admin_token)

    def _headers(self) -> dict[str, str]:
        if not self.is_configured:
            raise SynapseProvisionError(
                "SYNAPSE_ADMIN_UNCONFIGURED",
                "La passerelle d’administration Matrix n’est pas configurée.",
            )
        return {
            "Authorization": f"Bearer {self.admin_token}",
            "Accept": "application/json",
            "Content-Type": "application/json",
        }

    async def user_exists(self, matrix_user_id: str) -> bool:
        encoded = quote(matrix_user_id, safe="")
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                res = await client.get(
                    f"{self.base_url}/_synapse/admin/v2/users/{encoded}",
                    headers=self._headers(),
                )
            if res.status_code == 200:
                return True
            if res.status_code == 404:
                return False
            raise SynapseProvisionError(
                f"SYNAPSE_HTTP_{res.status_code}",
                "Impossible de vérifier l’existence du compte Matrix.",
            )
        except httpx.HTTPError as exc:
            logger.warning(
                "Synapse user check failed",
                extra={"extra_fields": {"error_type": type(exc).__name__}},
            )
            raise SynapseProvisionError(
                "SYNAPSE_UNREACHABLE",
                "Le serveur Matrix est temporairement injoignable.",
            ) from exc

    async def provision_user(
        self,
        matrix_user_id: str,
        display_name: str,
        password: str,
        is_admin: bool = False,
    ) -> None:
        """Create a Matrix account without allowing duplicates."""
        if not self.is_configured:
            raise SynapseProvisionError(
                "SYNAPSE_ADMIN_UNCONFIGURED",
                "Le jeton d’administration Matrix n’est pas configuré.",
            )

        if await self.user_exists(matrix_user_id):
            raise SynapseProvisionError(
                "MATRIX_USER_EXISTS",
                "Cet identifiant Matrix existe déjà.",
            )

        encoded = quote(matrix_user_id, safe="")
        payload: dict[str, Any] = {
            "password": password,
            "displayname": display_name,
            "admin": is_admin,
            "deactivated": False,
        }
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                res = await client.put(
                    f"{self.base_url}/_synapse/admin/v2/users/{encoded}",
                    headers=self._headers(),
                    json=payload,
                )
            if res.status_code not in (200, 201):
                logger.warning(
                    "Synapse user provisioning returned unexpected status",
                    extra={"extra_fields": {"status_code": res.status_code}},
                )
                raise SynapseProvisionError(
                    f"SYNAPSE_PROVISION_HTTP_{res.status_code}",
                    "La création du compte Matrix a échoué.",
                )
        except httpx.HTTPError as exc:
            logger.warning(
                "Synapse provisioning network failure",
                extra={"extra_fields": {"error_type": type(exc).__name__}},
            )
            raise SynapseProvisionError(
                "SYNAPSE_UNREACHABLE",
                "Le serveur Matrix n’a pas répondu lors du provisionnement.",
            ) from exc

    async def deactivate_user(self, matrix_user_id: str, erase: bool = False) -> None:
        encoded = quote(matrix_user_id, safe="")
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                res = await client.post(
                    f"{self.base_url}/_synapse/admin/v1/deactivate/{encoded}",
                    headers=self._headers(),
                    json={"erase": erase},
                )
            if res.status_code not in (200, 404):
                raise SynapseProvisionError(
                    f"SYNAPSE_DEACTIVATE_HTTP_{res.status_code}",
                    "Impossible de désactiver le compte Matrix.",
                )
        except httpx.HTTPError as exc:
            raise SynapseProvisionError(
                "SYNAPSE_UNREACHABLE",
                "Le serveur Matrix est injoignable pour la désactivation.",
            ) from exc

    async def reactivate_user(self, matrix_user_id: str) -> None:
        encoded = quote(matrix_user_id, safe="")
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                res = await client.put(
                    f"{self.base_url}/_synapse/admin/v2/users/{encoded}",
                    headers=self._headers(),
                    json={"deactivated": False},
                )
            if res.status_code != 200:
                raise SynapseProvisionError(
                    f"SYNAPSE_REACTIVATE_HTTP_{res.status_code}",
                    "Impossible de réactiver le compte Matrix.",
                )
        except httpx.HTTPError as exc:
            raise SynapseProvisionError(
                "SYNAPSE_UNREACHABLE",
                "Le serveur Matrix est injoignable pour la réactivation.",
            ) from exc

    async def sync_password(self, matrix_user_id: str, new_password: str) -> None:
        """Update password and ask Synapse to log out existing devices."""
        encoded = quote(matrix_user_id, safe="")
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                res = await client.put(
                    f"{self.base_url}/_synapse/admin/v2/users/{encoded}",
                    headers=self._headers(),
                    json={"password": new_password, "logout_devices": True},
                )
            if res.status_code != 200:
                raise SynapseProvisionError(
                    f"SYNAPSE_PASSWORD_HTTP_{res.status_code}",
                    "La synchronisation du mot de passe Matrix a échoué.",
                )
        except httpx.HTTPError as exc:
            raise SynapseProvisionError(
                "SYNAPSE_UNREACHABLE",
                "Le serveur Matrix est injoignable pour synchroniser le mot de passe.",
            ) from exc

    async def list_devices(self, matrix_user_id: str) -> list[MatrixDeviceInfo]:
        if not self.is_configured:
            return []
        encoded = quote(matrix_user_id, safe="")
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                res = await client.get(
                    f"{self.base_url}/_synapse/admin/v2/users/{encoded}/devices",
                    headers=self._headers(),
                )
            if res.status_code == 404:
                return []
            if res.status_code != 200:
                raise SynapseProvisionError(
                    f"SYNAPSE_DEVICES_HTTP_{res.status_code}",
                    "Impossible de lister les appareils Matrix.",
                )
            data = res.json()
            devices = data.get("devices", [])
            return [
                MatrixDeviceInfo(
                    device_id=str(item.get("device_id", "")),
                    display_name=item.get("display_name"),
                    last_seen_ts=item.get("last_seen_ts"),
                    last_seen_ip_present=bool(item.get("last_seen_ip")),
                )
                for item in devices
                if item.get("device_id")
            ]
        except httpx.HTTPError as exc:
            raise SynapseProvisionError(
                "SYNAPSE_UNREACHABLE",
                "Le serveur Matrix est injoignable pour lire les appareils.",
            ) from exc

    async def delete_device(self, matrix_user_id: str, device_id: str) -> None:
        encoded_user = quote(matrix_user_id, safe="")
        encoded_device = quote(device_id, safe="")
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                res = await client.delete(
                    f"{self.base_url}/_synapse/admin/v2/users/{encoded_user}/devices/{encoded_device}",
                    headers=self._headers(),
                )
            if res.status_code not in (200, 404):
                raise SynapseProvisionError(
                    f"SYNAPSE_DELETE_DEVICE_HTTP_{res.status_code}",
                    "Impossible de révoquer cet appareil dans Matrix.",
                )
        except httpx.HTTPError as exc:
            raise SynapseProvisionError(
                "SYNAPSE_UNREACHABLE",
                "Le serveur Matrix est injoignable pour révoquer l’appareil.",
            ) from exc

    async def delete_all_devices(self, matrix_user_id: str) -> int:
        devices = await self.list_devices(matrix_user_id)
        if not devices:
            return 0
        encoded_user = quote(matrix_user_id, safe="")
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                res = await client.post(
                    f"{self.base_url}/_synapse/admin/v2/users/{encoded_user}/delete_devices",
                    headers=self._headers(),
                    json={"devices": [d.device_id for d in devices]},
                )
            if res.status_code != 200:
                raise SynapseProvisionError(
                    f"SYNAPSE_DELETE_DEVICES_HTTP_{res.status_code}",
                    "Impossible de révoquer les appareils Matrix.",
                )
            return len(devices)
        except httpx.HTTPError as exc:
            raise SynapseProvisionError(
                "SYNAPSE_UNREACHABLE",
                "Le serveur Matrix est injoignable pour révoquer les appareils.",
            ) from exc
