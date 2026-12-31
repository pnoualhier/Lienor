from fastapi import Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.modules import ModuleState
from app.modules.registry import MODULE_REGISTRY, get_module_definition


async def get_effective_module_states(db: AsyncSession) -> dict[str, bool]:
    result = await db.execute(select(ModuleState))
    db_states = {row.module_id: row.enabled for row in result.scalars().all()}

    effective: dict[str, bool] = {}
    for mod_id, mod_def in MODULE_REGISTRY.items():
        if mod_def.status == "core":
            effective[mod_id] = True
        elif mod_def.status == "planned":
            effective[mod_id] = False
        else:
            effective[mod_id] = db_states.get(mod_id, mod_def.default_enabled)

    # Cascade-disable if any dependency is disabled
    changed = True
    while changed:
        changed = False
        for mod_id, mod_def in MODULE_REGISTRY.items():
            if effective[mod_id] and any(not effective.get(dep, False) for dep in mod_def.dependencies):
                effective[mod_id] = False
                changed = True
    return effective


def require_module_enabled(module_id: str):
    """FastAPI dependency strictly blocking API access when a module or its dependency is disabled."""

    async def _guard(db: AsyncSession = Depends(get_db)) -> None:
        mod_def = get_module_definition(module_id)
        if mod_def is None or mod_def.status == "planned":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Module indisponible.",
            )
        states = await get_effective_module_states(db)
        if not states.get(module_id, False):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Le module « {mod_def.name} » est actuellement désactivé.",
            )

    return _guard
