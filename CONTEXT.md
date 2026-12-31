# CONTEXT — Lienor

Ce document résume le contexte technique actuel de **Lienor** afin de faciliter la reprise, la maintenance, les audits et les évolutions ultérieures.

---

## 1. Identité et objectif du projet

- **Nom officiel** : **Lienor** *(remplace intégralement l’ancien nom de conception « Familink » — aucune référence restante dans `src/`, `backend/`, `deploy/`, `docs/` ou `README.md`)*.
- **Nature** : plateforme et messagerie familiale privée, accessible **uniquement sur invitation**, installable en **PWA** (Android, iOS, ordinateur) et auto-hébergée sur **Debian 12 / 13** via Docker Compose.
- **Langue** : français pour l’interface, les erreurs utilisateur et la documentation.
- **Charte visuelle** :
  - Fond clair albâtre `#F7F7F5`, surface `#FFFFFF`, texte encre `#1C2420`
  - Couleur principale pin profond `#1E4C42` / `#1F4E46`, sauge `#5CA495`, accent or brossé `#D8B978`
  - Typographies : `Fraunces` (titres), `Plus Jakarta Sans` (interface), `IBM Plex Mono` (données/jetons)
  - Emblème PWA : toit protecteur + deux anneaux entrelacés albâtre et or brossé (`public/pwa-192x192.png`, `public/pwa-512x512.png`, `public/pwa-maskable-512x512.png`, `public/apple-touch-icon.png`, `public/icon.svg`, `public/icon-maskable.svg`).

---

## 2. Stack technique exacte

### Frontend (PWA)
- **Gestionnaire de paquets / runtime** : **Bun `1.4.5`** (lockfile unique `bun.lock`, `packageManager` aligné dans `package.json`, `Dockerfile` et CI).
- **Framework** : React `19.0.1`, TypeScript strict (`tsc --noEmit`), Vite `8.3.0`, React Router `7.18.8`, Tailwind CSS `4.3.3` (`@tailwindcss/vite`).
- **Messagerie & E2EE** : `matrix-js-sdk@^45.4.0` + `@matrix-org/matrix-sdk-crypto-wasm` (`vodozemac`, initialisé via `initRustCrypto` avec IndexedDB isolé par utilisateur/appareil).
- **PWA** : `vite-plugin-pwa@^2.0.0` (stratégie `injectManifest` avec `src/sw.ts`).
- **Tests** : `bun test` (unitaires WebCrypto `EncryptedFile` v2 & logique heures calmes notifications). `src/**/__tests__` est exclu de `tsconfig.json` pour préserver un typage navigateur strict sans globals Node/Bun.

### Backend (API métier familiale)
- **Runtime** : Python `3.12+`, FastAPI, SQLAlchemy 2.0 async, Alembic (head : `0004_modular_family_platform`), PostgreSQL 17 (`lienor_app`).
- **Sécurité** : `argon2-cffi` (Argon2id), `pyotp` (MFA TOTP), `cryptography` (Fernet pour les secrets MFA au repos), jetons aléatoires hachés SHA-256.
- **Dépendances séparées** : `backend/requirements.txt` (runtime prod) et `backend/requirements-dev.txt` (`pytest==8.3.5`, `pytest-asyncio==0.26.0`).
- **Stockage fichiers** : volumes dédiés `lienor_avatars` (`/data/avatars`) et `lienor_albums` (`/data/albums`).

### Infrastructure Matrix & déploiement
- **Matrix Synapse** : serveur privé sans fédération, inscription publique fermée (`/_matrix/client/v3/register` → `403`), médias authentifiés MSC3916 (`enable_authenticated_media: true`), PostgreSQL 17 dédié (`synapse_db`, `UTF8` / `C.UTF-8`).
- **Reverse Proxy** : Caddy 2 (`HTTPS 443/tcp`, `Permissions-Policy: microphone=(self)` pour les messages vocaux, blocage `403` de `/_synapse/admin/*`).
- **Réseaux Docker** : `lienor_edge`, `lienor_app`, `lienor_db_app` (isolé), `lienor_db_matrix` (isolé), `lienor_egress` (sortie HTTPS du backend uniquement pour Web Push VAPID).

---

## 3. Architecture des composants et invariants de sécurité

1. **Séparation stricte FastAPI / Synapse** :
   - **FastAPI** gère les invitations, comptes familiaux, RBAC (`owner`, `admin`, `member`, `guest`), sessions API (`Bearer` en mémoire côté client uniquement), MFA, profils, notifications push VAPID, registre de modules et stockage chiffré des albums.
   - **Synapse** gère l’authentification Matrix, les salons, les événements E2EE, les sauvegardes SSSS et les médias authentifiés.
   - **Aucune clé cryptographique privée** n’est transmise à FastAPI ni au Service Worker.
2. **Enveloppe d’erreur API standardisée** (`backend/app/core/errors.py`) :
   - Toutes les erreurs HTTP renvoient `{"error": {"code", "message", "request_id"}}`.
   - Le frontend (`apiClient.ts`, `notificationsService.ts`, `modulesApi.ts`, `ModulesContext.tsx`) lit `body?.error?.message`.
3. **Verrous RBAC** :
   - Un `admin` sans `roles:assign_admin` ne peut ni rétrograder, ni suspendre, ni réactiver, ni réinitialiser le mot de passe, ni lister/révoquer les appareils d’un compte `owner` ou `admin`.
   - Un compte suspendu/désactivé ne peut pas consommer de jeton de réinitialisation de mot de passe.
   - `owner` conserve toujours les droits de gouvernance (`permissions:read`, `permissions:update`, `roles:assign_admin`).
4. **Invariants E2EE & PWA** :
   - Une seule instance `MatrixClient` par session active protégée par verrou mono-onglet (`src/matrix/tabLock.ts`).
   - Envoi bloqué côté client dans tout salon non chiffré (`assertRoomEncrypted` + blocage UI dans `MessageComposer` et `MessagingPage`).
   - La session Matrix n’est persistée dans `lienor-matrix-session` **qu’après** réussite de `initRustCrypto` et `startClient`.
   - La déconnexion Lienor (`AppShell.tsx`) appelle `logoutMatrix(false)` afin de révoquer le jeton Matrix et vider le cache hors ligne sur un appareil partagé sans détruire à l’aveugle des clés locales non sauvegardées.
   - `src/sw.ts` n’importe jamais `@matrix-org/matrix-sdk-crypto-wasm` et maintient `/api/*`, `/_matrix/*`, `/_synapse/*`, `/health` strictement en `NetworkOnly`.
5. **Pièces jointes & messages vocaux** :
   - Chiffrement client `AES-256-CTR` + empreinte `SHA-256` conforme à la spécification Matrix `EncryptedFile` v2 (`src/matrix/encryptedMedia.ts`).
   - Téléchargement authentifié via `mxcUrlToHttp(..., useAuthentication: true)` (MSC3916).

---

## 4. Variables d’environnement : séparation stricte

- `/.env.example` : uniquement pour l’environnement d’aperçu web (aucun secret, pas destiné à Debian).
- `/deploy/.env.docker.example` : modèle complet pour le serveur Debian / Docker Compose (initialisé par `deploy/scripts/init-env.sh` et vérifié sans fuite par `--check`).
- Les éventuelles anciennes clés `FAMILINK_*` visibles dans un gestionnaire de secrets externe d’aperçu doivent être remplacées par `LIENOR_*`.

---

## 5. État actuel (après Consolidation V1 — Parties 1/2 et 2/2)

- **Modules livrés** : Socle technique, Authentification/Invitations/MFA/RBAC, Messagerie E2EE, PWA/hors ligne/Web Push/Vocaux, Registre de modules + `family_space`, `albums` (`AES-256-GCM`), `calendar`, `organization`.
- **Tests exécutés et verts en environnement local** :
  - `bun test` : 9/9 tests réussis (28 assertions) — `EncryptedFile` v2 + heures calmes notifications.
  - `tsc --noEmit` (`lint_applet`) et build production Vite + PWA + WASM (`compile_applet`).
  - `python3 -m compileall` sur `backend/app`, `backend/alembic`, `backend/tests`, `deploy/scripts/verify-e2ee.py`.
  - Validation syntaxique shell (`init-env.sh`, `verify-stack.sh`, `docker-entrypoint.sh`) et scan hygiène/branding (0 occurrence `familink`, `dangerouslySetInnerHTML`, `window.alert|confirm|open`).
- **Ce qui reste à valider hors sandbox avant usage familial** :
  - Exécution de `pytest -q` (`backend/requirements-dev.txt`) en CI GitHub Actions ou venv Debian (`pytest`/`fastapi`/`pyyaml` absents ici).
  - Déploiement réel Docker Compose sur Debian 12/13 (PostgreSQL 17, Synapse, Caddy TLS, `verify-stack.sh`).
  - Tests manuels multi-appareils physiques (desktop, Android Chrome, iOS Safari PWA installée : SAS, récupération base58, rotation Megolm, vocaux `MediaRecorder`, Web Push VAPID, sauvegarde/restauration de dumps).

---

## 6. Limites connues et compromis assumés

- **Cache hors ligne (`lienor-offline-cache`)** : stocke jusqu’à 150 messages déchiffrés en clair en IndexedDB pour permettre la lecture hors connexion ; purgé à la déconnexion explicite.
- **Avatars de groupe Matrix (`m.room.avatar`)** : authentifiés MSC3916 mais non chiffrés E2EE (contrainte du protocole Matrix pour l’état de salon).
- **Réactions mises en file hors ligne** : `flushOfflineQueue` appelle `toggleReaction(..., null)` sans connaître un éventuel identifiant de réaction existant sur le serveur (risque mineur de doublon à la reconnexion).
- **Inscription & Synapse** : le provisioning `synapse.provision_user` précède `db.commit()` ; un échec DB rare après coup laisserait un compte Matrix orphelin.
- **Taux de requêtes (`client_rate_key`)** : lit la première adresse de `X-Forwarded-For` (sûr uniquement tant que le port `8000` du backend reste interne).

---

## 7. Commandes de référence

```bash
# Frontend
bun install --frozen-lockfile
bun run lint && bun test && bun run build

# Backend (environnement de test dédié)
cd backend && python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt && pytest -q

# Debian / Docker Compose
./deploy/scripts/init-env.sh <domaine> <email>
./deploy/scripts/init-env.sh --check
docker compose up -d --build
./deploy/scripts/verify-stack.sh
```
