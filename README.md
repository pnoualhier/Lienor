# Lienor

Application familiale privée, installable (PWA), auto-hébergée sur serveur Debian et accessible uniquement sur invitation.

> **État actuel — Prompt 5 (Plateforme familiale modulaire)** : Lienor intègre désormais un registre central de modules activables/désactivables (`backend/app/modules/registry.py` et garde serveur `require_module_enabled`), l’**Espace familial** (`/espace-familial`), les **Albums privés chiffrés côté client** en `AES-256-GCM` (`/albums`), le **Calendrier familial** (`/calendrier`), l’**Organisation familiale** (`/services`), l’architecture préparatoire des 6 modules futurs (désactivés par défaut), une navigation et un accueil personnalisés selon les modules actifs, la documentation de confidentialité par module et un workflow GitHub Actions CI (`.github/workflows/ci.yml`). *Les migrations `0001`–`0004`, la suite `pytest` et les tests multi-appareils doivent encore être exécutés sur le serveur Debian cible.*

## Architecture du dépôt

```text
.
├── src/                        # Frontend PWA React + TypeScript strict + Vite + Tailwind + React Router
│   ├── components/             # AppShell, RouteGuards, ErrorBoundary, PWAInstallButton, OfflineIndicator, ResilientImage
│   ├── config/                 # Configuration publique d'environnement (VITE_*)
│   ├── hooks/                  # useTheme, useOnlineStatus, usePWAInstall
│   ├── lib/                    # Gestion centralisée des erreurs
│   ├── pages/                  # Accueil, Présentation, Connexion, Inscription, Réinitialisation, Profil, Appareils, Admin, Paramètres
│   ├── services/               # Client API typé (jeton Bearer en mémoire uniquement)
│   └── store/                  # État client (AuthContext, vérification backend)
├── public/                     # Icônes PWA (SVG + PNG 180/192/512/maskable)
├── backend/                    # API FastAPI (Python 3.12+, SQLAlchemy 2.0 async, Alembic, Argon2id, pyotp, Fernet)
│   ├── alembic/                # Migrations base applicative lienor_app (0001 à 0004)
│   ├── app/                    # Config, sécurité, permissions, modules, services, CLI bootstrap-owner, routes v1
│   ├── tests/                  # Tests unitaires pytest (test_foundation.py, test_auth_family.py, test_modules_platform.py)
│   ├── requirements.txt        # Dépendances runtime (production)
│   ├── requirements-dev.txt    # Dépendances dev/test (pytest, pytest-asyncio)
│   └── Dockerfile
├── deploy/
│   ├── caddy/                  # Reverse proxy TLS automatique (Caddy 2)
│   ├── nginx/                  # Serveur statique frontend non-root
│   ├── scripts/                # init-env.sh (--check), verify-stack.sh et verify-e2ee.py
│   ├── synapse/                # Template homeserver.yaml privé et config logs
│   └── .env.docker.example     # Modèle complet des variables Debian/Docker (sans secrets)
├── docs/                       # Conception, décisions (ADR), sécurité, E2EE, PWA, modules, déploiement
├── .github/workflows/ci.yml    # CI GitHub Actions (Bun, Python/pytest, Docker Compose, hygiène)
├── bun.lock                    # Lockfile unique frontend (Bun 1.4.5)
├── Dockerfile                  # Build multi-stage frontend PWA (oven/bun:1.4.5-slim → Nginx non-root)
├── docker-compose.yml          # Pile complète (6 services, volumes lienor_avatars et lienor_albums)
└── .env.example                # Variables d'environnement de l'aperçu web uniquement
```

## Services Docker Compose

| Service | Rôle | Réseau interne |
| :--- | :--- | :--- |
| `reverse-proxy` | Caddy 2 (HTTPS `443/tcp`, `80/tcp` ACME, CSP, blocage `/_synapse/admin/*`) | `lienor_edge`, `lienor_app` |
| `frontend` | PWA statique Nginx non-root (`8080` interne, MIME `.wasm`) | `lienor_app` |
| `backend` | API FastAPI versionnée (auth, invitations, profil, appareils, modules, albums, santé) | `lienor_app`, `lienor_db_app`, `lienor_egress` (sortie HTTPS push) |
| `synapse` | Matrix Synapse privé (inscription & fédération désactivées, MSC3916) | `lienor_app`, `lienor_db_matrix` |
| `postgres-app` | PostgreSQL 17 dédié à FastAPI (`lienor_app`) | `lienor_db_app` (isolé) |
| `postgres-matrix` | PostgreSQL 17 dédié à Synapse (`synapse_db`, `UTF8`/`C.UTF-8`) | `lienor_db_matrix` (isolé) |

## Démarrage rapide (développement et tests)

### Frontend (Bun 1.4.5, lockfile `bun.lock`)

```bash
bun install --frozen-lockfile
bun run dev      # Serveur Vite sur http://localhost:3000
bun run lint     # Vérification TypeScript stricte (tsc --noEmit)
bun run build    # Build production + génération du Service Worker PWA
```

### Backend (Python 3.12+ / pytest)

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
pytest -q
```

## Déploiement sur serveur Debian

Voir le guide détaillé : **[`docs/deployment/DEBIAN_INSTALL.md`](docs/deployment/DEBIAN_INSTALL.md)**.

Résumé :

```bash
chmod +x deploy/scripts/init-env.sh deploy/scripts/verify-stack.sh
./deploy/scripts/init-env.sh lienor.votredomaine.tld admin@votredomaine.tld
./deploy/scripts/init-env.sh --check
docker compose up -d --build
./deploy/scripts/verify-stack.sh
```

## Documentation complète

- `docs/architecture/ARCHITECTURE.md` — Architecture globale et diagrammes
- `docs/architecture/DECISIONS.md` — Décisions techniques (ADR)
- `docs/architecture/ROADMAP.md` — Feuille de route
- `docs/security/SECURITY_MODEL.md` — Modèle de sécurité et permissions
- `docs/encryption/E2EE_DESIGN.md` — Conception E2EE (Rust Crypto, IndexedDB, SSSS)
- `docs/database/DATA_MODEL.md` — Modèle de données PostgreSQL
- `docs/deployment/DEPLOYMENT_DESIGN.md` — Conception de déploiement
- `docs/deployment/DEBIAN_INSTALL.md` — Guide d’installation Debian pas à pas
- `docs/modules/MODULE_GUIDE.md` — Guide de création d’un futur module
- `docs/modules/PRIVACY_BY_MODULE.md` — Confidentialité et chiffrement réel par module
