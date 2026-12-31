from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
import logging
import time
import uuid

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.router import api_v1_router
from app.core.config import get_settings
from app.core.database import engine
from app.core.errors import register_exception_handlers
from app.core.logging import configure_logging, request_id_var
from app.schemas.system import LivenessResponse

settings = get_settings()
configure_logging(settings.log_level)
logger = logging.getLogger("lienor.http")


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    logger.info(
        "Starting Lienor API",
        extra={"extra_fields": {"version": settings.app_version, "env": settings.environment}},
    )
    yield
    await engine.dispose()
    logger.info("Lienor API stopped cleanly")


def create_app() -> FastAPI:
    app = FastAPI(
        title="Lienor API",
        version=settings.app_version,
        docs_url="/api/docs" if settings.environment != "production" else None,
        redoc_url=None,
        openapi_url="/api/openapi.json" if settings.environment != "production" else None,
        lifespan=lifespan,
    )

    register_exception_handlers(app)

    if settings.allowed_origins_list:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.allowed_origins_list,
            allow_credentials=False,
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
            allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
        )

    @app.middleware("http")
    async def request_context_middleware(request: Request, call_next) -> Response:
        incoming_id = request.headers.get("x-request-id", "").strip()
        req_id = incoming_id[:64] if incoming_id else uuid.uuid4().hex
        token = request_id_var.set(req_id)
        started = time.perf_counter()
        try:
            response = await call_next(request)
        finally:
            duration_ms = round((time.perf_counter() - started) * 1000.0, 2)
            request_id_var.reset(token)

        response.headers["X-Request-ID"] = req_id
        # Log route/method/status only — never query strings, bodies, cookies, or Authorization.
        logger.info(
            "HTTP request handled",
            extra={
                "extra_fields": {
                    "request_id": req_id,
                    "method": request.method,
                    "path": request.url.path,
                    "status_code": response.status_code,
                    "duration_ms": duration_ms,
                }
            },
        )
        return response

    @app.get("/health", response_model=LivenessResponse, tags=["health"])
    async def liveness() -> LivenessResponse:
        return LivenessResponse(status="ok", service=settings.app_name)

    app.include_router(api_v1_router, prefix=settings.api_v1_prefix)
    return app


app = create_app()
