from dataclasses import dataclass, field
from typing import Final, Literal

ModuleCategory = Literal["core", "family", "media", "planning", "organization", "planned"]
ModuleStatus = Literal["core", "active", "planned"]


@dataclass(frozen=True)
class ModuleDefinition:
    id: str
    name: str
    description: str
    version: str
    category: ModuleCategory
    status: ModuleStatus
    default_enabled: bool
    dependencies: tuple[str, ...] = field(default_factory=tuple)
    permissions: tuple[str, ...] = field(default_factory=tuple)
    route_prefix: str | None = None
    frontend_route: str | None = None
    migrations: tuple[str, ...] = field(default_factory=tuple)
    doc_path: str = "docs/modules/MODULE_GUIDE.md"
    e2ee_note: str = "Données applicatives protégées par authentification et rôles côté backend (hors E2EE Matrix)."


MODULE_REGISTRY: Final[dict[str, ModuleDefinition]] = {
    # Core operational modules (cannot be disabled)
    "auth": ModuleDefinition(
        id="auth",
        name="Comptes et invitations",
        description="Authentification Argon2id, sessions révocables, invitations à usage unique, rôles et MFA optionnelle.",
        version="1.2.0",
        category="core",
        status="core",
        default_enabled=True,
        permissions=("members:read", "invitations:read", "permissions:read"),
        route_prefix="/api/v1/auth",
        frontend_route="/admin",
        migrations=("0001_initial_schema", "0002_auth_family_space"),
        doc_path="docs/security/SECURITY_MODEL.md",
        e2ee_note="Mots de passe hachés Argon2id, secrets TOTP chiffrés Fernet, aucune clé privée Matrix.",
    ),
    "messaging": ModuleDefinition(
        id="messaging",
        name="Messagerie chiffrée",
        description="Conversations privées, groupes, messages vocaux et pièces jointes via Matrix Synapse et Rust Crypto.",
        version="1.3.0",
        category="core",
        status="core",
        default_enabled=True,
        dependencies=("auth",),
        permissions=("profile:edit_own",),
        route_prefix=None,
        frontend_route="/messages",
        migrations=(),
        doc_path="docs/encryption/E2EE_DESIGN.md",
        e2ee_note="Chiffrement de bout en bout intégral (Olm/Megolm + EncryptedFile v2).",
    ),
    "devices": ModuleDefinition(
        id="devices",
        name="Appareils et notifications",
        description="Gestion des appareils connectés, vérification SAS et préférences de notifications Web Push opaques.",
        version="1.1.0",
        category="core",
        status="core",
        default_enabled=True,
        dependencies=("auth",),
        permissions=("devices:manage_own",),
        route_prefix="/api/v1/notifications",
        frontend_route="/appareils",
        migrations=("0003_push_notifications",),
        doc_path="docs/pwa/PWA_AND_NOTIFICATIONS.md",
        e2ee_note="Notifications push strictement opaques (aucun message privé en clair).",
    ),
    # Operational modular features (toggleable by owner/admin)
    "family_space": ModuleDefinition(
        id="family_space",
        name="Espace familial",
        description="Profils enrichis, relations familiales, groupes et anniversaires dans le respect des préférences privées.",
        version="1.0.0",
        category="family",
        status="active",
        default_enabled=True,
        dependencies=("auth",),
        permissions=("family_space:read", "family_space:manage"),
        route_prefix="/api/v1/family",
        frontend_route="/espace-familial",
        migrations=("0004_modular_family_platform",),
        doc_path="docs/modules/PRIVACY_BY_MODULE.md",
        e2ee_note="Stocké en base lienor_app ; visibilité filtrée selon les préférences de confidentialité.",
    ),
    "albums": ModuleDefinition(
        id="albums",
        name="Albums et souvenirs",
        description="Albums photos/vidéos privés, classement chronologique ou par événement, commentaires et réactions.",
        version="1.0.0",
        category="media",
        status="active",
        default_enabled=True,
        dependencies=("auth", "family_space"),
        permissions=("albums:read", "albums:create", "albums:manage"),
        route_prefix="/api/v1/albums",
        frontend_route="/albums",
        migrations=("0004_modular_family_platform",),
        doc_path="docs/modules/PRIVACY_BY_MODULE.md",
        e2ee_note="Fichiers chiffrés côté client en AES-256-GCM (clé partagée hors serveur).",
    ),
    "calendar": ModuleDefinition(
        id="calendar",
        name="Calendrier familial",
        description="Calendrier partagé, événements, anniversaires automatiques, participants, confirmations et rappels.",
        version="1.0.0",
        category="planning",
        status="active",
        default_enabled=True,
        dependencies=("auth", "family_space"),
        permissions=("calendar:read", "calendar:write"),
        route_prefix="/api/v1/calendar",
        frontend_route="/calendrier",
        migrations=("0004_modular_family_platform",),
        doc_path="docs/modules/PRIVACY_BY_MODULE.md",
        e2ee_note="Stocké en base lienor_app (non chiffré E2EE Matrix) ; accès restreint aux membres autorisés.",
    ),
    "organization": ModuleDefinition(
        id="organization",
        name="Organisation familiale",
        description="Listes de courses, tâches partagées avec attribution, notes familiales, sondages et décisions collectives.",
        version="1.0.0",
        category="organization",
        status="active",
        default_enabled=True,
        dependencies=("auth",),
        permissions=("organization:read", "organization:write"),
        route_prefix="/api/v1/organization",
        frontend_route="/services",
        migrations=("0004_modular_family_platform",),
        doc_path="docs/modules/PRIVACY_BY_MODULE.md",
        e2ee_note="Stocké en base lienor_app (non chiffré E2EE Matrix) ; accès restreint au foyer.",
    ),
    # Planned modules (architecture only — NOT developed automatically)
    "genealogy": ModuleDefinition(
        id="genealogy",
        name="Arbre généalogique",
        description="Représentation des générations et histoires familiales (en attente de validation de conception).",
        version="0.0.0-draft",
        category="planned",
        status="planned",
        default_enabled=False,
        dependencies=("family_space",),
        permissions=("genealogy:read",),
        doc_path="docs/modules/MODULE_GUIDE.md",
        e2ee_note="Conception à valider avant implémentation.",
    ),
    "recipes": ModuleDefinition(
        id="recipes",
        name="Livre de recettes",
        description="Recettes transmises, ingrédients et souvenirs culinaires familiaux (non activé).",
        version="0.0.0-draft",
        category="planned",
        status="planned",
        default_enabled=False,
        dependencies=("auth",),
        permissions=("recipes:read",),
        doc_path="docs/modules/MODULE_GUIDE.md",
        e2ee_note="Conception à valider avant implémentation.",
    ),
    "journal": ModuleDefinition(
        id="journal",
        name="Journal familial",
        description="Chronique privée des grands moments et résumés mensuels (non activé).",
        version="0.0.0-draft",
        category="planned",
        status="planned",
        default_enabled=False,
        dependencies=("albums",),
        permissions=("journal:read",),
        doc_path="docs/modules/MODULE_GUIDE.md",
        e2ee_note="Conception à valider avant implémentation.",
    ),
    "location": ModuleDefinition(
        id="location",
        name="Localisation facultative",
        description="Partage de position temporaire strictement volontaire et désactivé par défaut.",
        version="0.0.0-draft",
        category="planned",
        status="planned",
        default_enabled=False,
        dependencies=("auth", "messaging"),
        permissions=("location:share",),
        doc_path="docs/modules/MODULE_GUIDE.md",
        e2ee_note="Exigera un chiffrement E2EE strict et une expiration automatique.",
    ),
    "documents": ModuleDefinition(
        id="documents",
        name="Documents familiaux",
        description="Coffre de documents administratifs familiaux chiffrés côté client (non activé).",
        version="0.0.0-draft",
        category="planned",
        status="planned",
        default_enabled=False,
        dependencies=("auth",),
        permissions=("documents:read",),
        doc_path="docs/modules/MODULE_GUIDE.md",
        e2ee_note="Exigera un chiffrement client AES-256-GCM obligatoire avant activation.",
    ),
    "directory": ModuleDefinition(
        id="directory",
        name="Annuaire familial enrichi",
        description="Coordonnées utiles, urgences et rappels familiaux avec consentement individuel (non activé).",
        version="0.0.0-draft",
        category="planned",
        status="planned",
        default_enabled=False,
        dependencies=("family_space",),
        permissions=("directory:read",),
        doc_path="docs/modules/MODULE_GUIDE.md",
        e2ee_note="Conception à valider avant implémentation.",
    ),
}


def get_module_definition(module_id: str) -> ModuleDefinition | None:
    return MODULE_REGISTRY.get(module_id)


def get_dependents(module_id: str) -> list[str]:
    return [
        mod.id
        for mod in MODULE_REGISTRY.values()
        if mod.status != "planned" and module_id in mod.dependencies
    ]
