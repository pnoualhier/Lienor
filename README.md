<div align="center">

<img src="docs/assets/lienor-logo.png" alt="Logo Lienor" width="112" height="112" />

# Lienor

**Application familiale privée, chiffrée de bout en bout, installable (PWA) et auto-hébergée sur Debian.**

[![React 19](https://img.shields.io/badge/React-19-1E4C42?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![TypeScript Strict](https://img.shields.io/badge/TypeScript-strict-1E4C42?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Bun 1.4.5](https://img.shields.io/badge/Bun-1.4.5-1E4C42?style=flat-square&logo=bun&logoColor=white)](https://bun.sh/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python%203.12+-1E4C42?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Matrix Synapse](https://img.shields.io/badge/Matrix-Rust%20Crypto%20E2EE-D8B978?style=flat-square&labelColor=1E4C42)](https://matrix.org/)
[![PostgreSQL 17](https://img.shields.io/badge/PostgreSQL-17-1E4C42?style=flat-square&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Docker Compose](https://img.shields.io/badge/Docker%20Compose-Debian%2012%2F13-1E4C42?style=flat-square&logo=docker&logoColor=white)](docker-compose.yml)

[Aperçus](#-aperçus-de-linterface) · [Fonctionnalités](#-fonctionnalités-principales) · [Architecture](#-architecture-et-services) · [Démarrage rapide](#-démarrage-rapide) · [Déploiement Debian](#-déploiement-sur-debian) · [Documentation](#-documentation-complète)

</div>

---

> 🛡️ **État du projet — Consolidation V1 terminée (Parties 1/2 & 2/2)**
>
> Les dépendances (`bun.lock`, `requirements-dev.txt`), la CI GitHub Actions, la configuration Docker Compose, la sécurité RBAC/E2EE, les scripts Debian et la procédure de sauvegarde/restauration ont été consolidés.
> **Verdict actuel :** *V1 prête sous réserve des tests manuels identifiés* (exécution de `pytest` en CI/Debian, déploiement réel sous Caddy/TLS et validation croisée multi-appareils Android / iOS / desktop).

---

## ✨ Aperçus de l’interface

*Aperçus vectoriels illustratifs fidèles au design system de Lienor (palette albâtre `#F7F7F5`, pin profond `#1E4C42`, or brossé `#D8B978`).*

### 💬 Messagerie familiale chiffrée de bout en bout (Desktop)
![Aperçu de la messagerie chiffrée Lienor sur ordinateur](docs/assets/preview-messaging.svg)

### 📱 Application installable PWA (Android & iOS)
![Aperçu mobile PWA : conversations, vérification SAS et albums privés](docs/assets/preview-mobile-pwa.svg)

### ⚙️ Administration, invitations & registre de modules
![Aperçu de l’espace d’administration et des modules Lienor](docs/assets/preview-admin-modules.svg)

---

## 🧩 Fonctionnalités principales

| Domaine | Ce qui est inclus | Protection / garantie |
| :--- | :--- | :--- |
| 🔐 **Accès fermé** | Inscription publique désactivée, invitations à usage unique et durée limitée, liens de réinitialisation | Jetons aléatoires hachés **SHA-256** côté serveur, consommation atomique (`FOR UPDATE`) |
| 👤 **Comptes & RBAC** | Rôles `owner`, `admin`, `member`, `guest`, MFA TOTP optionnelle (codes de secours), journal d’audit | Mots de passe **Argon2id**, secrets MFA chiffrés **Fernet**, blocage escalade `admin → owner` |
| 💬 **Messagerie E2EE** | Salons directs et groupes, réponses, éditions, réactions, suppressions, recherche locale, pagination | `matrix-js-sdk` v45 + **Matrix Rust Crypto** (`vodozemac`), envoi bloqué si non chiffré |
| 📎 **Médias & vocaux** | Photos (avec vignettes), vidéos, PDF/fichiers et messages vocaux enregistrés dans le navigateur | Chiffrement client **`AES-256-CTR` + `SHA-256`** (`EncryptedFile` v2) & MSC3916 |
| 🔑 **Clés & appareils** | Vérification croisée **SAS** (7 symboles), sauvegarde SSSS + clé de récupération base58, gestion d’appareils | Clés privées stockées uniquement en **IndexedDB** local (jamais transmises à FastAPI) |
| 📲 **PWA & hors ligne** | Manifest standalone, logo adaptatif/maskable, file d’attente hors ligne, alertes Web Push opaques | Service Worker `injectManifest` (routes `/api/*` et `/_matrix/*` strictement `NetworkOnly`) |
| 🏠 **Espace familial** | Profils enrichis, anniversaires, liens de parenté, confidentialité granulaire | Module activable/désactivable via le registre serveur (`require_module_enabled`) |
| 🖼️ **Albums privés** | Création d’albums, photos/vidéos, commentaires, réactions, tri chronologique/événement | Chiffrement côté client **`AES-256-GCM`** avant stockage sur `lienor_albums` |
| 📅 **Agenda & services** | Calendrier familial partagé et outils d’organisation (listes, tâches) | Désactivés proprement côté API et interface lorsqu’ils sont coupés |

---

## 🏗️ Architecture et services

![Schéma d’architecture Docker Compose et isolation des réseaux Lienor](docs/assets/architecture.svg)

| Service | Rôle | Réseaux Docker |
| :--- | :--- | :--- |
| `reverse-proxy` | **Caddy 2** — HTTPS `443/tcp` (TLS Let’s Encrypt), CSP, blocage `/_synapse/admin/*` | `lienor_edge`, `lienor_app` |
| `frontend` | **Nginx non-root** — PWA statique, Service Worker et module `.wasm` Rust Crypto | `lienor_app` |
| `backend` | **FastAPI** — auth, invitations, RBAC, profil, appareils, modules, albums, Web Push | `lienor_app`, `lienor_db_app`, `lienor_egress` |
| `synapse` | **Matrix Synapse privé** — fédération & inscription publique désactivées, MSC3916 | `lienor_app`, `lienor_db_matrix` |
| `postgres-app` | **PostgreSQL 17** dédié à FastAPI (`lienor_app`, migrations Alembic `0001`–`0004`) | `lienor_db_app` *(isolé)* |
| `postgres-matrix` | **PostgreSQL 17** dédié à Synapse (`synapse_db`, `UTF8` / `C.UTF-8`) | `lienor_db_matrix` *(isolé)* |

---

## 📲 Installer Lienor en mode PWA (logo & icônes)

Lienor embarque un nouvel emblème vectoriel et bitmap dédié (toit de foyer protecteur + deux anneaux entrelacés albâtre & or brossé sur fond pin profond `#1E4C42`) prêt pour l’écran d’accueil :

| Fichier | Usage | Dimensions |
| :--- | :--- | :--- |
| `public/pwa-192x192.png` | Icône standard & raccourcis manifest (Android / desktop) | `192 × 192` |
| `public/pwa-512x512.png` | Icône haute définition & écran de démarrage | `512 × 512` |
| `public/pwa-maskable-512x512.png` | Icône adaptative Android (`purpose: "maskable"`) avec marge de sécurité | `512 × 512` |
| `public/apple-touch-icon.png` | Icône écran d’accueil iOS / iPadOS | `180 × 180` |
| `public/icon.svg` / `public/icon-maskable.svg` | Favicon navigateur & déclinaisons vectorielles | vectoriel |

- **Android / Chrome / Edge** : ouvrir Lienor en HTTPS puis choisir *« Installer l’application »*.
- **iOS / iPadOS (Safari)** : bouton *Partager* → *« Sur l’écran d’accueil »* (requis pour les notifications Web Push sous iOS 16.4+).

---

## 🗂️ Organisation du dépôt

```text
.
├── src/                        # Frontend PWA React 19 + TypeScript strict + Vite + Tailwind v4
│   ├── components/             # AppShell, RouteGuards, ErrorBoundary, modales & bulles messagerie
│   ├── matrix/                 # Singleton MatrixClient, Rust Crypto, EncryptedFile v2, file hors ligne, tests Bun
│   ├── pages/                  # Accueil, Messages, Famille, Albums, Agenda, Services, Profil, Appareils, Admin, Paramètres
│   ├── services/               # Clients API typés (jeton Bearer en mémoire uniquement)
│   └── store/                  # AuthContext, MatrixContext, ModulesContext, AppStateContext
├── public/                     # Logo & icônes PWA (SVG + PNG 180 / 192 / 512 / maskable)
├── backend/                    # API FastAPI (SQLAlchemy 2.0 async, Alembic, Argon2id, pyotp, Fernet)
│   ├── alembic/                # Migrations base lienor_app (0001 à 0004)
│   ├── app/                    # Config, sécurité, permissions, modules, services, CLI bootstrap-owner, routes v1
│   ├── tests/                  # Suite pytest (foundation, auth/family, v1_security, modules_platform)
│   ├── requirements.txt        # Dépendances runtime (production)
│   └── requirements-dev.txt    # Dépendances dev/test (pytest, pytest-asyncio)
├── deploy/                     # Caddy, Nginx, scripts init-env.sh (--check), verify-stack.sh, verify-e2ee.py, .env.docker.example
├── docs/                       # Architecture, ADR, sécurité, E2EE, PWA, modules, déploiement & visuels README
├── .github/workflows/ci.yml    # CI GitHub Actions (Bun lint/test/build, Python/pytest, Compose, hygiène)
├── CONTEXT.md                  # Contexte technique de référence pour les mainteneurs
├── CHANGELOG.md                # Journal détaillé des évolutions et correctifs
├── bun.lock                    # Lockfile unique frontend (Bun 1.4.5)
├── docker-compose.yml          # Pile complète (6 services, 4 volumes applicatifs/médias)
└── .env.example                # Variables d’aperçu web uniquement (voir deploy/.env.docker.example pour Debian)
```

---

## 🚀 Démarrage rapide

### 🖥️ Frontend (Bun 1.4.5)

```bash
bun install --frozen-lockfile
bun run dev      # Serveur de développement Vite (port 3000)
bun run lint     # Vérification TypeScript stricte (tsc --noEmit)
bun test         # Tests unitaires WebCrypto E2EE & notifications
bun run build    # Build production PWA + Service Worker + WASM
```

### 🐍 Backend (Python 3.12+ / pytest)

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
pytest -q
```

---

## 🐧 Déploiement sur Debian

Consultez le guide complet : **[`docs/deployment/DEBIAN_INSTALL.md`](docs/deployment/DEBIAN_INSTALL.md)** *(inclut la procédure de **sauvegarde et restauration** des bases PostgreSQL, de la clé de signature Synapse et des volumes `synapse_media`, `lienor_avatars` et `lienor_albums`)*.

```bash
chmod +x deploy/scripts/init-env.sh deploy/scripts/verify-stack.sh
./deploy/scripts/init-env.sh lienor.votredomaine.tld admin@votredomaine.tld
./deploy/scripts/init-env.sh --check
docker compose up -d --build
./deploy/scripts/verify-stack.sh
```

> ⚠️ **Clés privées E2EE** : elles ne quittent jamais les appareils des membres. Pensez à conserver votre **clé de récupération base58** dans un gestionnaire de mots de passe hors ligne.

---

## 📚 Documentation complète

- 📄 **[`CONTEXT.md`](CONTEXT.md)** — Contexte technique, invariants de sécurité, décisions et limites connues
- 📝 **[`CHANGELOG.md`](CHANGELOG.md)** — Historique des versions et des corrections V1
- 🏛️ [`docs/architecture/ARCHITECTURE.md`](docs/architecture/ARCHITECTURE.md) — Architecture globale
- 🧭 [`docs/architecture/DECISIONS.md`](docs/architecture/DECISIONS.md) — Décisions d’architecture (ADR)
- 🗺️ [`docs/architecture/ROADMAP.md`](docs/architecture/ROADMAP.md) — Feuille de route
- 🛡️ [`docs/security/SECURITY_MODEL.md`](docs/security/SECURITY_MODEL.md) — Modèle de sécurité et permissions
- 🔐 [`docs/encryption/E2EE_DESIGN.md`](docs/encryption/E2EE_DESIGN.md) — Conception E2EE (Rust Crypto, IndexedDB, SSSS)
- 🗄️ [`docs/database/DATA_MODEL.md`](docs/database/DATA_MODEL.md) — Modèle de données PostgreSQL
- 🚀 [`docs/deployment/DEBIAN_INSTALL.md`](docs/deployment/DEBIAN_INSTALL.md) — Guide d’installation, vérification & sauvegardes Debian
- 🧩 [`docs/modules/MODULE_GUIDE.md`](docs/modules/MODULE_GUIDE.md) — Guide de création d’un futur module
- 👁️ [`docs/modules/PRIVACY_BY_MODULE.md`](docs/modules/PRIVACY_BY_MODULE.md) — Confidentialité réelle par module
