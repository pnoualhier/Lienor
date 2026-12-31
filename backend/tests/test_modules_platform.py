from app.core.permissions import MODULE_PERMISSIONS_CATALOG, compute_effective_permissions
from app.core.database import Base
from app.modules.registry import MODULE_REGISTRY, get_dependents, get_module_definition
import app.models  # noqa: F401  # Register all SQLAlchemy models for Alembic metadata.


def test_registry_contains_expected_statuses() -> None:
    core_ids = {m.id for m in MODULE_REGISTRY.values() if m.status == "core"}
    active_ids = {m.id for m in MODULE_REGISTRY.values() if m.status == "active"}
    planned_ids = {m.id for m in MODULE_REGISTRY.values() if m.status == "planned"}

    assert core_ids == {"auth", "messaging", "devices"}
    assert active_ids == {"family_space", "albums", "calendar", "organization"}
    assert planned_ids == {
        "genealogy",
        "recipes",
        "journal",
        "location",
        "documents",
        "directory",
    }


def test_planned_modules_are_disabled_and_unrouted() -> None:
    for mod in MODULE_REGISTRY.values():
        if mod.status == "planned":
            assert mod.default_enabled is False
            assert mod.route_prefix is None
            assert mod.frontend_route is None


def test_dependencies_and_dependents_consistency() -> None:
    for mod in MODULE_REGISTRY.values():
        for dep in mod.dependencies:
            assert get_module_definition(dep) is not None, f"Missing dependency {dep} for {mod.id}"
    assert set(get_dependents("family_space")) == {"albums", "calendar"}


def test_active_module_permissions_are_registered() -> None:
    for mod in MODULE_REGISTRY.values():
        if mod.status == "active":
            for perm in mod.permissions:
                module, action = perm.split(":", 1)
                assert module in MODULE_PERMISSIONS_CATALOG
                assert action in MODULE_PERMISSIONS_CATALOG[module]


def test_role_permissions_for_modular_platform() -> None:
    guest_perms = compute_effective_permissions("guest")
    assert "family_space:read" in guest_perms
    assert "albums:read" in guest_perms
    assert "calendar:read" in guest_perms
    assert "albums:manage" not in guest_perms
    assert "organization:write" not in guest_perms

    owner_perms = compute_effective_permissions(
        "owner",
        overrides=[("permissions", "update", False), ("roles", "assign_admin", False)],
    )
    assert "permissions:update" in owner_perms
    assert "roles:assign_admin" in owner_perms


def test_alembic_metadata_registers_module_tables() -> None:
    assert {
        "module_states",
        "family_relations",
        "albums",
        "calendar_events",
        "family_polls",
        "poll_votes",
    } <= set(Base.metadata.tables)
