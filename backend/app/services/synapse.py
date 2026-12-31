import time
from typing import Literal

import httpx

from app.core.config import get_settings


async def check_matrix_health() -> tuple[Literal["ok", "error", "unconfigured"], float | None]:
    """Probe the internal Synapse /health endpoint without exposing credentials or internals."""
    settings = get_settings()
    base_url = settings.synapse_internal_url
    if not base_url:
        return "unconfigured", None

    started = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=settings.synapse_timeout_sec) as client:
            response = await client.get(f"{base_url}/health")
        latency_ms = round((time.perf_counter() - started) * 1000.0, 2)
        if response.status_code == 200:
            return "ok", latency_ms
        return "error", latency_ms
    except httpx.HTTPError:
        return "error", None
