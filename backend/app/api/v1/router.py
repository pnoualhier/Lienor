from fastapi import APIRouter

from app.api.v1.endpoints import (
    admin,
    albums,
    auth,
    calendar,
    devices,
    family_space,
    health,
    invitations,
    modules,
    notifications,
    organization,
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
api_v1_router.include_router(modules.router)
api_v1_router.include_router(family_space.router)
api_v1_router.include_router(albums.router)
api_v1_router.include_router(calendar.router)
api_v1_router.include_router(organization.router)
