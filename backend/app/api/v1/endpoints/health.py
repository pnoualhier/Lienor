from datetime import datetime, timezone

from fastapi import APIRouter, Response, status

from app.core.config import get_settings
from app.core.database import check_database_health
from app.schemas.system import (
    DatabaseCheck,
    MatrixCheck,
    ReadinessChecks,
    ReadinessResponse,
)
from app.services.synapse import check_matrix_health

router = APIRouter(tags=["health"])


@router.get("/health", response_model=ReadinessResponse)
async def api_health(response: Response) -> ReadinessResponse:
    settings = get_settings()
    db_ok, db_latency = await check_database_health()
    matrix_status, matrix_latency = await check_matrix_health()

    overall_ok = db_ok and matrix_status in ("ok", "unconfigured")
    if not overall_ok:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE

    return ReadinessResponse(
        status="ok" if overall_ok else "degraded",
        service=settings.app_name,
        api_version="v1",
        timestamp=datetime.now(timezone.utc),
        checks=ReadinessChecks(
            database=DatabaseCheck(
                status="ok" if db_ok else "error",
                latency_ms=db_latency,
            ),
            matrix=MatrixCheck(
                status=matrix_status,
                latency_ms=matrix_latency,
            ),
        ),
    )
