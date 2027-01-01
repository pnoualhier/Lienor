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

> 🛡️ **État du projet — V1.5, préparation à la production**
>
> Le guide Cloudflare Tunnel + Zero Trust (`10dfb68`) est vert sur la CI GitHub Actions
> (run `53197510371`, quatre jobs). La release candidate `v1.5.0-rc1` reste associée au commit
> `c5ca01f`. Les correctifs de clôture `4b8548d` et les runs précédents restent documentés dans
> le changelog.
> Les tests unitaires, Playwright avec API mockée et le build ne remplacent pas les validations
> sur Debian/TLS de production, les appareils Android/iOS physiques, Web Push réel ou l’ACL
> Matrix par salon. Le [rapport de préparation production](docs/releases/V1.5_FINAL_PRODUCTION_READINESS.md)
> est la référence la plus récente et son verdict est **FEU ROUGE** tant que le déclencheur
> Web Push événementiel et les validations réelles restent non résolus.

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
| 💬 **Messagerie E2EE** | Salons directs et groupes, réponses, éditions, réactions, suppressions, recherche locale, pagination — échanges Alice/Bob et SAS validés en laboratoire SDK/Chromium ; validation physique restante | `matrix-js-sdk` + Matrix Rust Crypto ; envoi bloqué si non chiffré ; SAS/SSSS validés en laboratoire, validation production/physique restante |
| 📎 **Médias & vocaux** | Photos, vidéos, PDF/fichiers et messages vocaux enregistrés dans le navigateur — chiffrement/déchiffrement image, document et audio validés en laboratoire ; tests mobiles restants | Chiffrement client `AES-256-CTR` + `SHA-256` (`EncryptedFile` v2) ; MSC3916 testé : jeton requis mais pas d’ACL par salon, ciphertext seulement sans métadonnées E2EE |
| 🔑 **Clés & appareils** | Vérification croisée SAS, sauvegarde SSSS + clé de récupération base58 et gestion d’appareils — SAS, restauration et révocation validés en laboratoire ; appareils physiques restants | Clés privées stockées localement ; restauration et vérification croisée validées en laboratoire, test physique restant |
| 📲 **PWA & hors ligne** | Manifest standalone, icônes, file d’attente hors ligne, alertes opaques et test Web Push direct | Repli local implémenté ; aucun déclencheur Matrix → Push serveur dans le dépôt ; validation Web Push réelle non validée |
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
| `synapse` | **Matrix Synapse privé** — base dédiée ; inscription publique désactivée, fédération bloquée par whitelist vide et listener client seul ; limite MSC3916 documentée | `lienor_app`, `lienor_db_matrix` |
| `postgres-app` | **PostgreSQL 17** dédié à FastAPI (`lienor_app`, migrations Alembic `0001`–`0004`) | `lienor_db_app` *(isolé)* |
| `postgres-matrix` | **PostgreSQL 17** dédié à Synapse (`synapse_db`, `UTF8` / collations `C`) | `lienor_db_matrix` *(isolé)* |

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
│   ├── tests/                  # Suite pytest (foundation, auth/family, security, notifications, modules)
│   ├── requirements.txt        # Dépendances runtime (production, dont requests pour le transport push)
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
bun run lint:e2e # Typage des tests Playwright
bun test         # Tests unitaires WebCrypto E2EE, backup et notifications
bun run test:e2e # Tests Chromium (routes mockées et IndexedDB)
bun run build    # Build production PWA + Service Worker + WASM
```

Pour installer le navigateur utilisé par les tests E2E : `bunx playwright install chromium`.
Les tests de routes utilisent une API mockée ; ils ne remplacent pas un test Matrix/backend réel.

### Tester Lienor sur desktop ou mobile

La release candidate [`v1.5.0-rc1`](https://github.com/pnoualhier/Lienor/releases/tag/v1.5.0-rc1)
fournit un paquet Debian (`.deb`) et une archive PWA (`.zip`). Le paquet installe le bundle
Docker Compose sous `/opt/lienor` et un wrapper `lienor` ; il ne s’agit ni d’un APK ni d’une
application native desktop. Ces artefacts sont des supports de test, pas une validation de production.

#### Paquet Debian (`.deb`)

Après avoir téléchargé les artefacts de la release, depuis le répertoire contenant le `.deb` :

```bash
sudo apt install ./lienor_1.5.0-rc1_all.deb
sudo lienor init <domaine-de-test> <email-de-test>
sudo lienor up
sudo lienor verify
```

Le paquet n’installe pas Docker et ne démarre aucun service automatiquement. Prérequis et
détails de sécurité : [`docs/deployment/DEBIAN_PACKAGE.md`](docs/deployment/DEBIAN_PACKAGE.md).
Pour tester seulement l’interface sur desktop, utiliser `sudo lienor preview` puis
**http://127.0.0.1:4173/**.

#### Aperçu statique sur desktop — interface seule

```bash
bun install --frozen-lockfile
bun run build
bun run preview --host 127.0.0.1 --port 4173 --strictPort
```

Ouvrir ensuite **http://127.0.0.1:4173/** dans le navigateur de la machine. Arrêter le preview
avec `Ctrl+C`. Cette commande sert uniquement les fichiers de `dist/` : elle ne démarre ni
FastAPI, ni PostgreSQL, ni Synapse. Les pages publiques sont visibles, mais la connexion,
les conversations et les médias nécessitent la stack complète. Pour tester seulement
l’interface sur téléphone, déposer le contenu de `dist/` sur un hébergeur HTTPS de test ;
ne pas ouvrir `index.html` en `file://`.

#### Stack complète pour desktop et mobile

Lienor s’installe sur un **serveur Debian 12 ou 13** avec Docker Compose. Le serveur exécute le
frontend PWA, FastAPI, Matrix Synapse, les deux bases PostgreSQL et Caddy ; le téléphone n’héberge
pas ces services. Utiliser un domaine et des comptes de **test**, jamais des données familiales réelles.

##### 1. Choisir le mode réseau et créer l’enregistrement DNS

Pour le sous-domaine `lienor.swinux.ch`, deux architectures sont possibles :

| Mode | Type d’enregistrement DNS | Valeur à saisir | Ports du serveur |
| :--- | :--- | :--- | :--- |
| Serveur avec IP publique | `A` (ou `AAAA` pour IPv6) | IP publique du serveur Debian | `80/tcp` et `443/tcp` accessibles depuis Internet |
| Cloudflare Tunnel + Zero Trust | `CNAME` | cible fournie par Cloudflare pour le tunnel, souvent `UUID.cfargotunnel.com` | pas besoin d’ouvrir ces ports ; adaptation du reverse proxy et politique Access requises |

**Dans le formulaire de votre fournisseur DNS**, si le champ « Source » ajoute déjà `.swinux.ch`,
saisissez `lienor` dans « Source ». La « Valeur » dépend du type choisi :

```text
Accès direct :
  Type  : A
  Source: lienor
  Valeur: IP_PUBLIQUE_DU_SERVEUR

Cloudflare Tunnel + Zero Trust :
  Type  : CNAME
  Source: lienor
  Valeur: UUID_DU_TUNNEL.cfargotunnel.com
```

`IP_PUBLIQUE_DU_SERVEUR` et `UUID_DU_TUNNEL` sont des emplacements à remplacer, pas des valeurs à
copier littéralement. **Un CNAME ne pointe pas vers une IP** : pour une IP directe, choisissez `A`.
La cible exacte du tunnel est celle affichée par Cloudflare lors de la création du *public hostname*.
En accès direct, il faut aussi rediriger les ports `80` et `443` de la box/routeur vers l’IP locale du
serveur Debian si cette redirection n’est pas déjà faite par l’hébergeur.

##### 2. Préparer le serveur Debian

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y ca-certificates curl gnupg git openssl python3 python3-venv ufw
```

Installez ensuite **Docker Engine et Docker Compose v2** en suivant la
[section 3 du guide Debian](docs/deployment/DEBIAN_INSTALL.md#3-installation-de-docker-engine-et-docker-compose),
puis vérifiez :

```bash
docker --version
docker compose version
```

Pour l’accès direct, vérifiez aussi que le DNS répond avec l’IP publique attendue :

```bash
dig +short lienor.swinux.ch
```

##### 3. Installer le paquet Debian

Sur le serveur Debian, téléchargez le `.deb`, le ZIP PWA et `SHA256SUMS` dans le même dossier,
puis exécutez :

```bash
sha256sum -c SHA256SUMS
sudo apt install ./lienor_1.5.0-rc1_all.deb
```

Le paquet installe le bundle sous `/opt/lienor` et la commande `lienor`. Il n’installe pas Docker
et ne démarre aucun service automatiquement.

##### 4. Initialiser et démarrer Lienor

Remplacez l’adresse e-mail d’exemple par une adresse valide que vous contrôlez :

```bash
sudo lienor init lienor.swinux.ch admin@swinux.ch
sudo lienor check
sudo lienor up
sudo lienor status
```

`lienor init` génère `/opt/lienor/.env` avec des droits `600` et ne l’écrase pas s’il existe déjà.
Ne jamais committer ce fichier ni afficher ses secrets. `lienor up` construit et démarre la stack
Docker Compose.

Suivez ensuite la [section 6 du guide Debian](docs/deployment/DEBIAN_INSTALL.md#6-initialisation-du-premier-compte-propriétaire-owner-et-passerelle-matrix)
pour créer le compte technique Matrix et le premier compte propriétaire. Ne partagez jamais le
jeton d’administration Matrix dans un rapport, un commit ou un journal public.

Une fois les services sains et le DNS/TLS opérationnels, lancez :

```bash
sudo lienor verify
```

##### 5. Tester depuis desktop et mobile

Ouvrez **https://lienor.swinux.ch** :

- Android : Chrome → installer l’application depuis le navigateur ;
- iPhone/iPad : Safari → Partager → « Sur l’écran d’accueil » ; Web Push nécessite une version
  iOS/iPadOS compatible et la PWA installée.

Une adresse `http://<IP-LAN>:4173` peut servir au débogage statique, mais **ne suffit pas** pour
l’installation PWA, le Service Worker, le microphone ou Web Push : ces fonctions requièrent un contexte
HTTPS de confiance. Ne pas désactiver la vérification des certificats pour contourner ce point.

##### Variante Cloudflare Tunnel + Zero Trust — procédure à tester

Pour ne pas ouvrir les ports `80`/`443` sur la box, suivre le
[guide complet Cloudflare Tunnel + Zero Trust](docs/deployment/CLOUDFLARE_TUNNEL_ZERO_TRUST.md).
En résumé :

1. Installer `cloudflared` sur Debian et créer un tunnel avec une connexion sortante.
2. Associer `lienor.swinux.ch` au tunnel ; le DNS utilise le **CNAME** vers la cible Cloudflare,
   pas l’IP du serveur.
3. Adapter Caddy et Docker Compose : dans ce scénario Cloudflare termine le TLS public et Caddy
   doit servir le trafic local en HTTP sur une adresse loopback. Le `Caddyfile` direct avec HTTPS
   automatique ne doit pas être utilisé inchangé.
4. Créer une application **Zero Trust Access** pour `lienor.swinux.ch`, avec une politique `Allow`
   limitée aux identités autorisées et MFA si disponible. Protéger tous les chemins API et Matrix.
5. Tester l’authentification, la synchronisation Matrix/WebSocket, les médias, la PWA et le refus
   des utilisateurs non autorisés avant toute utilisation.

**Proton VPN ne remplace pas un fournisseur d’identité Zero Trust.** Le protocole WireGuard affiché
dans le client Proton est une connexion sortante vers Proton, pas un serveur VPN familial. Il n’est
pas nécessaire de router `cloudflared` à travers Proton.

**Statut :** cette variante est documentée comme procédure de référence, mais n’a pas été exécutée
ou validée sur un serveur réel. Ne pas désactiver Zero Trust pour contourner un échec de test.

### 🐍 Backend (Python 3.12+ / pytest)

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
DATABASE_URL='postgresql+psycopg://lienor:test@localhost:5432/lienor_test' \
ENVIRONMENT='development' pytest -q
```

Ces tests utilisent des doublures (`TestClient`, fakes SQLAlchemy et mocks) : ils ne
connectent pas à PostgreSQL/Synapse et ne valident pas les notifications Push réelles.

**Résultats de clôture sur l’état local** : `bun test` 27/27, `pytest -q` 70/70,
TypeScript frontend et tests E2E, Playwright Chromium 9/9 et build PWA réussis.
La CI du commit publié `0386e8a` est verte (run `53044190361`, quatre jobs) ; les runs
`53033261727` et `53033466906` confirment les étapes précédentes.

### Validations restant à exécuter sur une infrastructure réelle

- Déploiement Debian/TLS/Caddy de production et migration d’une copie de base réelle ;
- automatisation et restauration hors site des sauvegardes, sans confondre base et clés E2EE ;
- Web Push VAPID avec réception effective sur navigateur/PWA, y compris Android et iOS ;
- envoi, réception, déchiffrement et lecture croisée des messages vocaux sur mobile ;
- implémentation et validation du déclencheur serveur Matrix → Web Push, absent du dépôt inspecté ;
- parcours SAS/SSSS, multi-appareils et révocation sur deux appareils physiques ;
- contrôle de l’ACL Matrix par salon : Synapse renvoie encore le ciphertext à un non-membre
  authentifié connaissant le MXC, sans les métadonnées `EncryptedFile` du clair.

Ces points ne sont pas déclarés validés par les tests unitaires du dépôt. Le détail et le
verdict les plus récents sont dans [`docs/releases/V1.5_FINAL_PRODUCTION_READINESS.md`](docs/releases/V1.5_FINAL_PRODUCTION_READINESS.md).

---

## 🐧 Déploiement sur Debian

Consultez la procédure complète dans la section **« Stack complète pour desktop et mobile »**
ci-dessus, ainsi que le **[guide Debian](docs/deployment/DEBIAN_INSTALL.md)** et le
[guide du paquet `.deb`](docs/deployment/DEBIAN_PACKAGE.md). Les dumps et restaurations ont été
testés dans des bases Docker isolées ; le déploiement Debian/TLS réel et l’automatisation des
sauvegardes hors site restent à valider. Aucun script de sauvegarde automatisé n’est implémenté
dans cette clôture.

> ⚠️ **Clés privées E2EE** : elles ne quittent jamais les appareils des membres. Pensez à conserver votre **clé de récupération base58** dans un gestionnaire de mots de passe hors ligne.

---

## 📚 Documentation complète

- 📄 **[`CONTEXT.md`](CONTEXT.md)** — Contexte technique, invariants de sécurité, décisions et limites connues
- 📝 **[`CHANGELOG.md`](CHANGELOG.md)** — Historique des versions et des corrections V1
- 🏛️ [`docs/architecture/ARCHITECTURE.md`](docs/architecture/ARCHITECTURE.md) — Architecture globale
- 🧭 [`docs/architecture/DECISIONS.md`](docs/architecture/DECISIONS.md) — Décisions d’architecture (ADR)
- 🗺️ [`docs/architecture/ROADMAP.md`](docs/architecture/ROADMAP.md) — Feuille de route
- ✅ [`docs/releases/V1.5_FINAL_VALIDATION.md`](docs/releases/V1.5_FINAL_VALIDATION.md) — Rapport de clôture V1.5
- 🚦 [`docs/releases/V1.5_FINAL_PRODUCTION_READINESS.md`](docs/releases/V1.5_FINAL_PRODUCTION_READINESS.md) — Préparation à la production et verdict le plus récent
- 📱 [`docs/releases/PHYSICAL_DEVICE_VALIDATION.md`](docs/releases/PHYSICAL_DEVICE_VALIDATION.md) — Grille de test Android/iOS physique
- 🐧 [`docs/releases/DEBIAN_PRODUCTION_VALIDATION.md`](docs/releases/DEBIAN_PRODUCTION_VALIDATION.md) — Recette Debian/TLS et sauvegardes
- 🔔 [`docs/releases/WEB_PUSH_REAL_VALIDATION.md`](docs/releases/WEB_PUSH_REAL_VALIDATION.md) — Validation Web Push réelle
- 🎙️ [`docs/releases/VOICE_MESSAGES_REAL_VALIDATION.md`](docs/releases/VOICE_MESSAGES_REAL_VALIDATION.md) — Validation des messages vocaux
- 🧱 [`docs/security/SYNAPSE_MEDIA_ACL_ANALYSIS.md`](docs/security/SYNAPSE_MEDIA_ACL_ANALYSIS.md) — Analyse ACL des médias Synapse
- 🛡️ [`docs/security/SECURITY_MODEL.md`](docs/security/SECURITY_MODEL.md) — Modèle de sécurité et permissions
- 🔐 [`docs/encryption/E2EE_DESIGN.md`](docs/encryption/E2EE_DESIGN.md) — Conception E2EE (Rust Crypto, IndexedDB, SSSS)
- 🗄️ [`docs/database/DATA_MODEL.md`](docs/database/DATA_MODEL.md) — Modèle de données PostgreSQL
- 🚀 [`docs/deployment/DEBIAN_INSTALL.md`](docs/deployment/DEBIAN_INSTALL.md) — Guide d’installation, vérification & sauvegardes Debian
- 📦 [`docs/deployment/DEBIAN_PACKAGE.md`](docs/deployment/DEBIAN_PACKAGE.md) — Paquet `.deb` de la release candidate et artefacts PWA
- ☁️ [`docs/deployment/CLOUDFLARE_TUNNEL_ZERO_TRUST.md`](docs/deployment/CLOUDFLARE_TUNNEL_ZERO_TRUST.md) — Procédure Cloudflare Tunnel + Zero Trust à tester
- 🧩 [`docs/modules/MODULE_GUIDE.md`](docs/modules/MODULE_GUIDE.md) — Guide de création d’un futur module
- 👁️ [`docs/modules/PRIVACY_BY_MODULE.md`](docs/modules/PRIVACY_BY_MODULE.md) — Confidentialité réelle par module
