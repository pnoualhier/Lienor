# Changelog — Lienor

Toutes les modifications notables du projet **Lienor** sont documentées dans ce fichier.
Le format suit [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/).

---

## [Non publié] — 2027-01-01

### Release candidate Debian et PWA

- **Paquet `.deb`** : ajout d’un bundle installable `lienor_1.5.0-rc1_all.deb` sous `/opt/lienor`,
  avec le wrapper `/usr/bin/lienor` pour initialiser, démarrer, vérifier et prévisualiser la stack.
  Le paquet ne contient aucun `.env` réel, aucune clé de signature et aucune donnée utilisateur.
- **Artefacts de test** : ajout de l’archive PWA `lienor-pwa-1.5.0-rc1.zip`, des sommes SHA-256 et
  du script reproductible `deploy/scripts/build-release.sh`. La release GitHub `v1.5.0-rc1` est
  publiée en **release candidate**, sans prétendre valider la production.
- **Documentation** : README, CONTEXT et guides Debian décrivent l’installation, les prérequis
  Docker/HTTPS et les limites des tests desktop/mobile. La procédure DNS distingue l’accès direct
  (`A`/`AAAA` + IP publique + ports `80`/`443`) du Cloudflare Tunnel + Zero Trust (`CNAME` + cible
  Cloudflare, reverse proxy à adapter, politique Access et validation non effectuée). Le guide
  dédié `docs/deployment/CLOUDFLARE_TUNNEL_ZERO_TRUST.md` détaille la recette et les secrets.
- **Synchronisation de publication** : le guide Cloudflare Tunnel + Zero Trust est publié dans le
  commit `10dfb68`, avec la CI `53197510371` verte (quatre jobs). La release candidate
  `v1.5.0-rc1` reste associée au commit `c5ca01f` ; ses artefacts ne sont pas reconstruits par cette
  synchronisation documentaire.
- **Périmètre** : aucun module applicatif, Matrix/E2EE, notifications ou messages vocaux n’est
  modifié. Le verdict de préparation production reste **FEU ROUGE**.

## [Non publié] — 2026-12-31

### Clôture de pré-validation V1.5 et préparation à la production

#### Corrections et tests
- **Commit `4b8548d` — consolidation de la pré-validation** : machine à états asynchrone pour
  la sauvegarde des clés Matrix, cache hors ligne v2 sans métadonnées cryptographiques média,
  purge des timelines v1, trousseau d’albums scopé par `(ownerId, albumId)`, refus fail-closed
  des médias en clair, ACL albums/avatars et nettoyage des sessions 401.
- **Tests Playwright et infrastructure** : ajout de la configuration Chromium, de tests de routes
  avec API mockée et de tests IndexedDB réels ; correction de la génération des clés Synapse et
  des permissions du volume `media_store`. Le scénario d’intégration vérifie aussi les identifiants média
  modifiés et le rejet d’un jeton révoqué.
- **Preuves exécutées** : 27 tests frontend, 70 tests backend, 9 tests Playwright, TypeScript,
  build PWA et contrôles statiques réussis. Le scénario Matrix réel conserve 14 PASS, 0 FAIL et
  3 LIMITATION pour l’ACL média.

#### CI et documentation de clôture
- **Commits `aa12242` et `0386e8a`** : publication des preuves CI et des rapports de validation
  de production. Les runs `53033261727`, `53033466906` et `53044190361` sont verts ; le run de
  base `53026331749` l’est également.
- **README** : ajout d’un guide de test desktop/mobile, du preview PWA sur `127.0.0.1:4173`,
  des prérequis HTTPS pour mobile et des liens vers les nouveaux rapports.
- **Nouveaux documents** : grilles Android/iOS, recette Debian/TLS et sauvegardes, validation Web
  Push, validation des messages vocaux, analyse ACL Synapse et rapport final de préparation à la
  production.
- **Artefacts de test (état à cette date)** : le build PWA est produit dans `dist/`, avec preview
  HTTP et Chromium vérifiés. À cette étape, aucune release GitHub, `.deb` ou APK n’était fourni ;
  le preview statique ne remplace pas la stack complète. La release candidate décrite dans la
  section du 2027-01-01 ajoute ensuite le `.deb` et l’archive PWA.
- **Mise à jour documentaire courante** : alignement du `README.md`, de `CONTEXT.md` et de ce
  changelog sur les commits, les runs et les limites de validation publiés, sans modification
  applicative.

#### Limites de validation documentées
- **Web Push** : seul `/notifications/test` appelle `pywebpush` dans le backend inspecté ; aucun
  déclencheur Matrix → Push événementiel n’est implémenté. Le parcours B → A est donc en échec,
  indépendamment des essais sur appareils réels encore impossibles.
- **ACL médias Synapse** : MSC3916 authentifie le jeton sans contrôler l’appartenance au salon.
  La recommandation B consiste en protections serveur complémentaires, conditionnelle à un
  modèle fermé avec E2EE uniquement et à l’absence de médias en clair.
- **Validations restantes** : appareils Android/iOS physiques, Debian/TLS réel, Web Push réel,
  parcours vocal complet entre deux utilisateurs et sauvegarde hors site ne sont pas validés.
  Le verdict le plus récent est **FEU ROUGE**.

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
