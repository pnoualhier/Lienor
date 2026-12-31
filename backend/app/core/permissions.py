from typing import Final

ROLES: Final[tuple[str, ...]] = ("owner", "admin", "member", "guest")

# Extensible module -> action catalog. Future modules (albums, calendar, etc.)
# can simply register new entries here and store per-role overrides in module_permissions.
MODULE_PERMISSIONS_CATALOG: Final[dict[str, tuple[str, ...]]] = {
    "profile": ("edit_own", "view_directory"),
    "members": ("read", "suspend", "reactivate", "reset_password", "retry_matrix"),
    "invitations": ("read", "create_member", "create_guest", "create_admin", "revoke"),
    "roles": ("assign_member_guest", "assign_admin"),
    "devices": ("manage_own", "manage_any"),
    "family_settings": ("read", "update"),
    "audit": ("read",),
    "permissions": ("read", "update"),
    "family_space": ("read", "manage"),
    "albums": ("read", "create", "manage"),
    "calendar": ("read", "write"),
    "organization": ("read", "write"),
}

DEFAULT_ROLE_PERMISSIONS: Final[dict[str, set[str]]] = {
    "owner": {
        "profile:edit_own",
        "profile:view_directory",
        "members:read",
        "members:suspend",
        "members:reactivate",
        "members:reset_password",
        "members:retry_matrix",
        "invitations:read",
        "invitations:create_member",
        "invitations:create_guest",
        "invitations:create_admin",
        "invitations:revoke",
        "roles:assign_member_guest",
        "roles:assign_admin",
        "devices:manage_own",
        "devices:manage_any",
        "family_settings:read",
        "family_settings:update",
        "audit:read",
        "permissions:read",
        "permissions:update",
        "family_space:read",
        "family_space:manage",
        "albums:read",
        "albums:create",
        "albums:manage",
        "calendar:read",
        "calendar:write",
        "organization:read",
        "organization:write",
    },
    "admin": {
        "profile:edit_own",
        "profile:view_directory",
        "members:read",
        "members:suspend",
        "members:reactivate",
        "members:reset_password",
        "members:retry_matrix",
        "invitations:read",
        "invitations:create_member",
        "invitations:create_guest",
        "invitations:revoke",
        "roles:assign_member_guest",
        "devices:manage_own",
        "devices:manage_any",
        "family_settings:read",
        "audit:read",
        "permissions:read",
        "family_space:read",
        "family_space:manage",
        "albums:read",
        "albums:create",
        "albums:manage",
        "calendar:read",
        "calendar:write",
        "organization:read",
        "organization:write",
    },
    "member": {
        "profile:edit_own",
        "profile:view_directory",
        "devices:manage_own",
        "family_settings:read",
        "family_space:read",
        "albums:read",
        "albums:create",
        "calendar:read",
        "calendar:write",
        "organization:read",
        "organization:write",
    },
    "guest": {
        "profile:edit_own",
        "devices:manage_own",
        "family_space:read",
        "albums:read",
        "calendar:read",
    },
}


def compute_effective_permissions(
    role: str,
    overrides: list[tuple[str, str, bool]] | None = None,
) -> set[str]:
    """Combine default role permissions with DB overrides (module, action, allowed)."""
    effective = set(DEFAULT_ROLE_PERMISSIONS.get(role, set()))
    if overrides:
        for module, action, allowed in overrides:
            key = f"{module}:{action}"
            if module in MODULE_PERMISSIONS_CATALOG and action in MODULE_PERMISSIONS_CATALOG[module]:
                # Owner always retains critical governance access to prevent self-lockout
                if role == "owner" and key in ("permissions:read", "permissions:update", "roles:assign_admin"):
                    effective.add(key)
                    continue
                if allowed:
                    effective.add(key)
                else:
                    effective.discard(key)
    return effective


def is_valid_permission(module: str, action: str) -> bool:
    return module in MODULE_PERMISSIONS_CATALOG and action in MODULE_PERMISSIONS_CATALOG[module]
