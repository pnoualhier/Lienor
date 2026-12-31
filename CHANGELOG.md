# Changelog — Lienor

Toutes les modifications notables du projet **Lienor** sont documentées dans ce fichier.
Le format suit [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/).

---

## [Non publié] — 2026-12-31

### Identité visuelle & documentation
- **Nouveau logo PWA installé** : création de l’emblème Lienor (toit protecteur + anneaux entrelacés albâtre `#F7F7F5` et or brossé `#D8B978` sur fond pin profond `#1E4C42`) décliné en :
  - `public/pwa-192x192.png` (`192×192`)
  - `public/pwa-512x512.png` (`512×512`)
  - `public/pwa-maskable-512x512.png` (`512×512` avec marge de sécurité maskable)
  - `public/apple-touch-icon.png` (`180×180`)
  - `public/icon.svg` et `public/icon-maskable.svg` (alignés sur le nouvel emblème)
  - `docs/assets/lienor-logo.png` (aperçu arrondi pour le README)
- **Refonte du `README.md`** : ajout du logo, badges techniques, schéma d’architecture (`docs/assets/architecture.svg`) et 3 aperçus vectoriels en français (`preview-messaging.svg`, `preview-mobile-pwa.svg`, `preview-admin-modules.svg`).
- **Ajout de `CONTEXT.md`** et **`CHANGELOG.md`** à la racine du dépôt.

### Consolidation V1 — Partie 2/2 (Audit fonctionnel, sécurité, E2EE & tests)
#### Sécurité
- **Blocage d’escalade de privilèges (`backend/app/api/v1/endpoints/admin.py`)** : ajout de la garde `roles:assign_admin` sur `reactivate_member`, `issue_password_reset`, `admin_list_member_devices` et `admin_revoke_member_devices` lorsqu’un `admin` cible un compte `owner` ou `admin`.
- **Mot de passe & comptes suspendus (`backend/app/api/v1/endpoints/auth.py`)** : refus (`HTTP 403`) de la consommation d’un jeton de réinitialisation sur un compte suspendu ou désactivé.
- **Déconnexion Matrix synchronisée (`src/components/AppShell.tsx`)** : la déconnexion Lienor appelle désormais `logoutMatrix(false)` afin de révoquer le jeton Matrix et vider le cache hors ligne tout en préservant les clés locales.

#### Fiabilité & UX
- **Persistance sûre de session (`src/matrix/matrixManager.ts`)** : sauvegarde de session dans IndexedDB déplacée après le succès de `initRustCrypto` et `startClient` ; nettoyage via `stopActiveClient()` en cas d’échec de `startClient()`.
- **Affichage fidèle des échecs d’envoi (`src/components/messaging/MessageBubble.tsx`)** : icône rouge `AlertCircle` à la place de `Check` lorsque `deliveryStatus === 'failed'`.
- **Conservation des fichiers hors ligne (`src/pages/MessagingPage.tsx`)** : levée d’erreur sur `handleSendAttachment` hors connexion pour ne pas perdre la pièce jointe sélectionnée ; séparation du bandeau informatif `actionNotice` (`role="status"`) et des erreurs `actionError` (`role="alert"`).
- **File d’attente hors ligne (`src/store/MatrixContext.tsx`)** : conservation et signalement explicite des opérations en échec après 5 tentatives au lieu d’une suppression silencieuse ; correction des dépendances `useEffect`.
- **Cycle de vie React (`src/components/messaging/MessageComposer.tsx`)** : déplacement de la synchronisation de `editing.body` dans `useEffect`.
- **Parsing d’erreurs API harmonisé (`src/services/notificationsService.ts`, `src/services/modulesApi.ts`, `src/store/ModulesContext.tsx`)** : lecture de `body?.error?.message` (enveloppe standard FastAPI) avec repli sur `body?.detail`.
- **Web Push (`backend/app/api/v1/endpoints/notifications.py`)** : désactivation d’un abonnement uniquement sur `HTTP 404` / `410` (abonnement expiré), et non sur erreur réseau transitoire ou `5xx`.

#### Tests, CI & exploitation
- **Correction de `backend/tests/test_auth_family.py`** : 4 assertions mises à jour pour lire `res.json()["error"]["message"]` au lieu de `res.json()["detail"]`.
- **Nouveaux tests automatisés** :
  - `src/matrix/__tests__/encryptedMedia.test.ts` (WebCrypto AES-256-CTR + SHA-256 `EncryptedFile` v2, rejet d’altération, helpers).
  - `src/matrix/__tests__/notifications.test.ts` (`isWithinQuietHours`).
  - `backend/tests/test_v1_security.py` (gardes `admin → owner`, reset compte suspendu, filtrage wildcard CORS, politique mot de passe, validation localpart Matrix).
- **`tsconfig.json` & `.github/workflows/ci.yml`** : exclusion de `src/**/__tests__` du typage navigateur strict et ajout de l’étape `bun test` dans la CI.
- **`docs/deployment/DEBIAN_INSTALL.md`** : ajout de la section **9. Sauvegarde et restauration** (`postgres-app`, `postgres-matrix`, `synapse_config` + `*.signing.key`, `synapse_media`, `lienor_avatars`, `lienor_albums`, `.env`).

---

## Consolidation V1 — Partie 1/2 (Dépendances, CI/CD & configuration)

### Modifié / Ajouté
- **Frontend & Bun** : alignement sur **Bun `1.4.5`** (`package.json`, `Dockerfile`, `.github/workflows/ci.yml`), lockfile unique `bun.lock`.
- **Backend** : séparation `backend/requirements.txt` (runtime) et `backend/requirements-dev.txt` (`pytest`, `pytest-asyncio`), ajout de `pyproject.toml`, création de `/data/albums` dans `backend/Dockerfile`.
- **Docker Compose & Caddy** : ajout du volume `lienor_albums`, des variables `ALBUM_*`, `AVATAR_MAX_BYTES`, `VAPID_*`, `SESSION_TTL_HOURS`, `LOGIN_*`, du réseau `lienor_egress` (sortie HTTPS push) et de `Permissions-Policy: microphone=(self)` dans Caddy.
- **Scripts & hygiène** : durcissement de `deploy/scripts/init-env.sh` (`--check`, vérification `python3`) et `deploy/scripts/verify-stack.sh` (test strict `/register == 403`, `curl -K -`), ajout de `!deploy/.env.docker.example` dans `.gitignore`, clarification de `/.env.example`.

---

## Jalons précédents (Prompts 0 à 5)

- **Prompt 5 — Plateforme familiale modulaire** : registre central des modules (`backend/app/modules/registry.py`, garde serveur `require_module_enabled`), **Espace familial** (`/espace-familial`), **Albums privés** chiffrés `AES-256-GCM` (`/albums`), **Calendrier familial** (`/calendrier`), **Organisation** (`/services`), documentation de confidentialité par module (`docs/modules/PRIVACY_BY_MODULE.md`), migration Alembic `0004_modular_family_platform`, CI GitHub Actions initiale.
- **Prompt 4 — PWA mobile, hors ligne & Web Push** : manifest PWA standalone, Service Worker `injectManifest` (`src/sw.ts`), file d’attente hors ligne (`lienor-offline-cache`), notifications Web Push opaques VAPID, enregistrement et lecture de messages vocaux chiffrés.
- **Prompt 3 — Messagerie & chiffrement E2EE** : intégration `matrix-js-sdk` v45 + Matrix Rust Crypto (`initRustCrypto`), verrou mono-onglet, salons directs et groupes chiffrés dès la création, pièces jointes chiffrées `EncryptedFile` v2 (MSC3916), vérification SAS par emojis, sauvegarde SSSS + clé de récupération base58, écran Mes appareils.
- **Prompt 2 — Authentification & espace familial (+ renommage Lienor)** : renommage complet en **Lienor**, comptes sur invitation unique (jetons hachés SHA-256), Argon2id, MFA TOTP optionnelle (Fernet), réinitialisation de mot de passe, RBAC (`owner`/`admin`/`member`/`guest`), journal d’audit, CLI `bootstrap-owner`.
- **Prompt 1 — Socle technique** : frontend React/TypeScript/Vite/Tailwind/Router, backend FastAPI/SQLAlchemy/Alembic/PostgreSQL, configuration Synapse privée, Docker Compose Debian et Caddy 2.
- **Prompt 0 — Architecture et conception** : documentation complète dans `docs/` (architecture, ADR, sécurité, E2EE, modèle de données, déploiement).
