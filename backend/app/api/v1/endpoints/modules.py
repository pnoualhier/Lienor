from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, require_permission
from app.core.database import get_db
from app.models.modules import ModuleState
from app.modules.guard import get_effective_module_states
from app.modules.registry import MODULE_REGISTRY, get_dependents, get_module_definition

router = APIRouter(prefix="/modules", tags=["modules"])


class ModuleDescriptor(BaseModel):
    id: str
    name: str
    description: str
    version: str
    category: str
    status: str
    enabled: bool
    dependencies: list[str]
    permissions: list[str]
    route_prefix: str | None
    frontend_route: str | None
    migrations: list[str]
    doc_path: str
    e2ee_note: str


class ToggleModuleRequest(BaseModel):
    enabled: bool


@router.get("", response_model=list[ModuleDescriptor])
async def list_modules(db: AsyncSession = Depends(get_db)) -> list[ModuleDescriptor]:
    effective = await get_effective_module_states(db)
    return [
        ModuleDescriptor(
            id=mod.id,
            name=mod.name,
            description=mod.description,
            version=mod.version,
            category=mod.category,
            status=mod.status,
            enabled=effective.get(mod.id, False),
            dependencies=list(mod.dependencies),
            permissions=list(mod.permissions),
            route_prefix=mod.route_prefix,
            frontend_route=mod.frontend_route,
            migrations=list(mod.migrations),
            doc_path=mod.doc_path,
            e2ee_note=mod.e2ee_note,
        )
        for mod in MODULE_REGISTRY.values()
    ]


@router.patch("/{module_id}", response_model=ModuleDescriptor)
async def toggle_module(
    module_id: str,
    payload: ToggleModuleRequest,
    context: AuthContext = Depends(require_permission("permissions:update")),
    db: AsyncSession = Depends(get_db),
) -> ModuleDescriptor:
    mod_def = get_module_definition(module_id)
    if mod_def is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Module introuvable.")
    if mod_def.status == "core":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Les modules socle ne peuvent pas être désactivés.",
        )
    if mod_def.status == "planned":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ce module est en conception et ne peut pas encore être activé.",
        )

    effective = await get_effective_module_states(db)
    if payload.enabled:
        missing = [dep for dep in mod_def.dependencies if not effective.get(dep, False)]
        if missing:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Dépendances requises inactives : {', '.join(missing)}.",
            )
    else:
        active_dependents = [dep for dep in get_dependents(module_id) if effective.get(dep, False)]
        if active_dependents:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Désactivez d’abord les modules dépendants : {', '.join(active_dependents)}.",
            )

    res = await db.execute(select(ModuleState).where(ModuleState.module_id == module_id))
    row = res.scalar_one_or_none()
    if row is None:
        row = ModuleState(
            module_id=module_id,
            enabled=payload.enabled,
            updated_by_id=context.member.id,
        )
        db.add(row)
    else:
        row.enabled = payload.enabled
        row.updated_by_id = context.member.id

    await db.commit()
    new_effective = await get_effective_module_states(db)
    return ModuleDescriptor(
        id=mod_def.id,
        name=mod_def.name,
        description=mod_def.description,
        version=mod_def.version,
        category=mod_def.category,
        status=mod_def.status,
        enabled=new_effective.get(mod_def.id, False),
        dependencies=list(mod_def.dependencies),
        permissions=list(mod_def.permissions),
        route_prefix=mod_def.route_prefix,
        frontend_route=mod_def.frontend_route,
        migrations=list(mod_def.migrations),
        doc_path=mod_def.doc_path,
        e2ee_note=mod_def.e2ee_note,
    )
