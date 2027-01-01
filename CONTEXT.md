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
- **Tests** : `bun test` (unitaires WebCrypto `EncryptedFile` v2, backup asynchrone, cache et notifications), `playwright test` (routes React avec API mockée et migrations IndexedDB Chromium). `src/**/__tests__` est exclu de `tsconfig.json` pour préserver un typage navigateur strict sans globals Node/Bun.

### Backend (API métier familiale)
- **Runtime** : Python `3.12+`, FastAPI, SQLAlchemy 2.0 async, Alembic (head : `0004_modular_family_platform`), PostgreSQL 17 (`lienor_app`).
- **Sécurité** : `argon2-cffi` (Argon2id), `pyotp` (MFA TOTP), `cryptography` (Fernet pour les secrets MFA au repos), jetons aléatoires hachés SHA-256.
- **Dépendances séparées** : `backend/requirements.txt` (runtime prod) et `backend/requirements-dev.txt` (`pytest==8.3.5`, `pytest-asyncio==0.26.0`).
- **Stockage fichiers** : volumes dédiés `lienor_avatars` (`/data/avatars`) et `lienor_albums` (`/data/albums`).

### Infrastructure Matrix & déploiement
- **Matrix Synapse** : serveur privé visé, base PostgreSQL 17 dédiée (`synapse_db`, `UTF8` / collations `C`) ; fédération, inscription publique et MSC3916 doivent être vérifiés sur instance réelle.
- **Reverse Proxy** : Caddy 2 (`HTTPS 443/tcp`, `Permissions-Policy: microphone=(self)` pour les messages vocaux, blocage `403` de `/_synapse/admin/*`).
- **Accès réseau Debian** : accès direct avec enregistrement DNS `A`/`AAAA`, IP publique et ports `80`/`443`, ou Cloudflare Tunnel + Zero Trust avec `CNAME` vers la cible Cloudflare, adaptation du reverse proxy et politique Access. La procédure de référence est dans `docs/deployment/CLOUDFLARE_TUNNEL_ZERO_TRUST.md` ; elle n’est pas validée. Proton VPN ne remplace pas un fournisseur d’identité Zero Trust.
- **Réseaux Docker** : `lienor_edge`, `lienor_app`, `lienor_db_app` (isolé), `lienor_db_matrix` (isolé), `lienor_egress` (bridge Docker classique, sans allowlist HTTPS).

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
   - Téléchargement Matrix authentifié via `mxcUrlToHttp(..., useAuthentication: true)` ; la configuration MSC3916 du serveur reste à vérifier.

---

## 4. Variables d’environnement : séparation stricte

- `/.env.example` : uniquement pour l’environnement d’aperçu web (aucun secret, pas destiné à Debian).
- `/deploy/.env.docker.example` : modèle complet pour le serveur Debian / Docker Compose (initialisé par `deploy/scripts/init-env.sh` et vérifié sans fuite par `--check`).
- Les éventuelles anciennes clés `FAMILINK_*` visibles dans un gestionnaire de secrets externe d’aperçu doivent être remplacées par `LIENOR_*`.

---

## 5. État actuel (clôture V1.5 et préparation à la production)

- **Modules présents** : socle technique, authentification/invitations/MFA/RBAC, messagerie Matrix, PWA/hors ligne, notifications directes, vocaux, registre de modules, `family_space`, `albums`, `calendar` et `organization`.
- **Correctifs de clôture (`4b8548d`)** : machine à états asynchrone pour la sauvegarde des clés, cache hors ligne v2 sans métadonnées média, trousseau d’albums scopé par propriétaire, refus fail-closed des médias en clair, ACL albums/avatars, nettoyage des sessions 401, tests Playwright et corrections des scripts Synapse. Les détails sont dans `docs/releases/V1.5_FINAL_VALIDATION.md`.
- **Corrections partie 2/2** : blocage des messages/médias en clair dans un salon E2EE, propagation des erreurs de purge à la déconnexion, garde-fou SSSS existant, template Synapse valide (`deny`, whitelist de fédération vide) et base Matrix en collations `C`.
- **Tests et preuves** : `bun test` 27/27 (69 assertions), `pytest -q` 70/70, TypeScript frontend et E2E, Playwright Chromium 9/9, build PWA, Compose, template Synapse et `actionlint` réussis. Le scénario Matrix de laboratoire donne 14 PASS, 0 FAIL et 3 LIMITATION ; le preview PWA local a aussi été vérifié en HTTP et dans Chromium.
- **CI distante** : le commit `10dfb68` (guide Cloudflare Tunnel + Zero Trust) est vert avec le run `53197510371` (quatre jobs). La release candidate `v1.5.0-rc1` reste associée au commit `c5ca01f`. Les runs `53194863414` (`082ef26`), `53109035305` (`c5ca01f`), `53033261727` (`4b8548d`), `53033466906` (`aa12242`) et `53026331749` (base `38a8569`) sont également verts.
- **Validation de production** : le [rapport le plus récent](docs/releases/V1.5_FINAL_PRODUCTION_READINESS.md) conserve le verdict **FEU ROUGE**. Les validations physiques Android/iOS, Debian/TLS réel, Web Push réel, parcours vocal complet et sauvegardes hors site ne sont pas effectués. Le déclencheur serveur Matrix → Web Push est absent du dépôt inspecté ; l’ACL média Synapse est analysée dans `docs/security/SYNAPSE_MEDIA_ACL_ANALYSIS.md`.
- **Outils de test** : le build PWA est dans `dist/` et peut être servi avec `bun run preview --host 127.0.0.1 --port 4173 --strictPort`. Le preview statique ne démarre pas le backend. Pour mobile, utiliser une stack complète en HTTPS.
- **Release candidate `v1.5.0-rc1`** : le paquet `lienor_1.5.0-rc1_all.deb` installe le bundle sous `/opt/lienor` avec le wrapper `/usr/bin/lienor` ; l’archive `lienor-pwa-1.5.0-rc1.zip` contient le build PWA. Le paquet ne fournit ni APK ni application native desktop et ne change pas le verdict **FEU ROUGE**. Voir `docs/deployment/DEBIAN_PACKAGE.md`.

---

## 6. Limites connues et compromis assumés

- **Cache hors ligne (`lienor-offline-cache` v2)** : stocke jusqu’à 150 messages déchiffrés en clair en IndexedDB pour la lecture hors connexion, mais exclut les objets média et leurs clés/IV/hash ; les timelines v1 sont purgés lors de la migration. La purge est tentée à la déconnexion et une suppression bloquée est signalée. Les copies déjà déchiffrées/exportées ne sont pas recallables.
- **Clés d’albums locales** : la base v2 isole les clés par `(ownerId, albumId)` et écarte les anciennes entrées non scopées, mais les clés brutes restent extractibles sur l’appareil ; elles ne sont pas des `CryptoKey` non extractibles.
- **Web Push événementiel** : seul `POST /api/v1/notifications/test` appelle `pywebpush` dans le backend inspecté. Aucun consommateur Matrix/Sygnal ne déclenche l’envoi après un message ; le repli local opaque ne constitue pas un Push serveur.
- **ACL médias Synapse** : MSC3916 exige un jeton mais ne vérifie pas l’appartenance au salon. Un non-membre authentifié peut obtenir le ciphertext avec un MXC connu ; le clair E2EE reste protégé sans les métadonnées `EncryptedFile`. La recommandation B est conditionnelle au modèle de confiance et à l’absence de médias en clair.
- **Avatars de groupe Matrix (`m.room.avatar`)** : authentifiés MSC3916 mais non chiffrés E2EE (contrainte du protocole Matrix pour l’état de salon).
- **Réactions mises en file hors ligne** : `flushOfflineQueue` appelle `toggleReaction(..., null)` sans connaître un éventuel identifiant de réaction existant sur le serveur (risque mineur de doublon à la reconnexion).
- **Inscription & Synapse** : le provisioning `synapse.provision_user` précède `db.commit()` ; un échec DB rare après coup laisserait un compte Matrix orphelin.
- **Taux de requêtes (`client_rate_key`)** : ignore `X-Forwarded-For` et utilise `X-Real-IP`, réécrit par Caddy sur le saut interne ; le backend n’est pas publié publiquement. À vérifier sur le déploiement réel.

---

## 7. Commandes de référence

```bash
# Frontend
bun install --frozen-lockfile
bun run lint && bun run lint:e2e && bun test && bun run test:e2e && bun run build

# PWA statique — interface seule, pas de backend
bun run preview --host 127.0.0.1 --port 4173 --strictPort

# Backend (environnement de test dédié)
cd backend && python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
DATABASE_URL='postgresql+psycopg://lienor:test@localhost:5432/lienor_test' \
ENVIRONMENT='development' pytest -q

# Debian / Docker Compose
./deploy/scripts/init-env.sh <domaine> <email>
./deploy/scripts/init-env.sh --check
docker compose up -d --build
./deploy/scripts/verify-stack.sh

# Paquet Debian de la release candidate (après installation du .deb)
sudo lienor init <domaine> <email>
sudo lienor up
sudo lienor verify
sudo lienor preview  # interface statique uniquement sur 127.0.0.1:4173

# Reconstruction reproductible des artefacts depuis un commit propre
./deploy/scripts/build-release.sh
```

Le preview PWA ne sert que `dist/`. Pour les conversations, les médias, le microphone ou
Web Push sur mobile, utiliser la stack Debian complète avec un domaine HTTPS de test.
