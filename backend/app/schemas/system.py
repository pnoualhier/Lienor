from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict


class LivenessResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["ok"]
    service: str


class DatabaseCheck(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["ok", "error"]
    latency_ms: float | None = None


class MatrixCheck(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["ok", "error", "unconfigured"]
    latency_ms: float | None = None


class ReadinessChecks(BaseModel):
    model_config = ConfigDict(extra="forbid")

    database: DatabaseCheck
    matrix: MatrixCheck


class ReadinessResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["ok", "degraded"]
    service: str
    api_version: str
    timestamp: datetime
    checks: ReadinessChecks


class SystemInfoResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    service: str
    app_version: str
    api_version: str
    environment: str
    python_version: str
    database_status: Literal["ok", "error"]
    matrix_status: Literal["ok", "error", "unconfigured"]
    timestamp: datetime
