from datetime import datetime, timezone
import platform

from fastapi import APIRouter, Depends

from app.core.config import get_settings
from app.core.database import check_database_health
from app.core.security import verify_admin_token
from app.schemas.system import SystemInfoResponse
from app.services.synapse import check_matrix_health

router = APIRouter(prefix="/system", tags=["system"])


@router.get(
    "/info",
    response_model=SystemInfoResponse,
    dependencies=[Depends(verify_admin_token)],
)
async def system_info() -> SystemInfoResponse:
    """Administration-only endpoint exposing non-sensitive runtime diagnostics."""
    settings = get_settings()
    db_ok, _ = await check_database_health()
    matrix_status, _ = await check_matrix_health()

    return SystemInfoResponse(
        service=settings.app_name,
        app_version=settings.app_version,
        api_version="v1",
        environment=settings.environment,
        python_version=platform.python_version(),
        database_status="ok" if db_ok else "error",
        matrix_status=matrix_status,
        timestamp=datetime.now(timezone.utc),
    )
