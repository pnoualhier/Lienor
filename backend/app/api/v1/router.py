from fastapi import APIRouter

from app.api.v1.endpoints import (
    admin,
    auth,
    devices,
    health,
    invitations,
    notifications,
    profile,
    system,
)

api_v1_router = APIRouter()
api_v1_router.include_router(health.router)
api_v1_router.include_router(system.router)
api_v1_router.include_router(auth.router)
api_v1_router.include_router(invitations.router)
api_v1_router.include_router(profile.router)
api_v1_router.include_router(devices.router)
api_v1_router.include_router(admin.router)
api_v1_router.include_router(notifications.router)
