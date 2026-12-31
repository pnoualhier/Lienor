# Lienor — Architecture Générale et Conception Technique

> **Statut du document** : Conception historique — V1 partiellement implémentée, pré-validation partie 1/2.
> Les parties décrivant Sygnal, `whoami` ou une instance PostgreSQL unique sont des propositions
> non alignées avec le code actuel ; se référer à `ROADMAP.md` pour l’état réellement validé.
> **Cible d'hébergement** : Serveur privé Debian (auto-hébergé, Docker Compose)
> **Accès** : Application familiale privée visant l’accès sur invitation ; fédération et inscription publique à vérifier sur Synapse réel.

---

## 1. Analyse de faisabilité technique

L'architecture retenue (**React/TypeScript/Vite PWA + FastAPI + PostgreSQL + Matrix Synapse + Matrix Rust Crypto + Docker Compose sur Debian**) est **techniquement faisable, mature et cohérente** pour un cercle familial privé (ordre de grandeur : 5 à 100 utilisateurs, quelques dizaines de salons).

### Points forts structurels
- **Standardisation cryptographique** : Matrix + Olm/Megolm (implémentés via `matrix-sdk-crypto-wasm` / vodozemac) évitent toute cryptographie propriétaire et fournissent le chiffrement de bout en bout (E2EE), le *Cross-Signing* et la sauvegarde chiffrée des clés (SSSS).
- **Séparation claire des responsabilités** : Synapse gère la messagerie temps réel, les clés publiques, le dépôt de médias et le chiffrement E2EE côté protocole. FastAPI orchestre la logique familiale privée (invitations, profils, administration, audit applicatif, passerelle de configuration) sans jamais manipuler le contenu en clair ni les clés privées.
- **Sobriété d'exploitation** : Un seul serveur Debian modeste (2 à 4 vCPU, 4 à 8 Go de RAM, stockage SSD dimensionné selon la volumétrie médias) suffit largement tant que la fédération est désactivée.
- **Distribution sans magasin d'applications** : La PWA couvre Android, iOS et ordinateur à partir d'un unique dépôt frontend.

### Points de vigilance majeurs (risques de faisabilité)
1. **Concurrence IndexedDB multi-onglets / Service Worker** : `matrix-sdk-crypto-wasm` suppose un **écrivain unique** sur son magasin IndexedDB. Deux onglets ou un Service Worker écrivant simultanément corrompent les *ratchets* Olm/Megolm. Une gouvernance de verrou exclusif (`navigator.locks` + `BroadcastChannel`) est obligatoire.
2. **Éviction de stockage sur iOS Safari** : WebKit peut purger les données locales d'une PWA inactive de façon prolongée. La sauvegarde chiffrée côté serveur (SSSS + Key Backup) n'est pas optionnelle mais vitale.
3. **Notifications push chiffrées sur iOS** : Exigent l'ajout manuel à l'écran d'accueil (iOS 16.4+), un geste utilisateur explicite, et passent par un Push Gateway (Sygnal) + VAPID. Le déchiffrement dans le Service Worker entre en conflit avec la contrainte d'écrivain unique IndexedDB (d'où la recommandation V1 de notifications opaques — voir `DECISIONS.md` ADR-006).
4. **Appels audio/vidéo en PWA** : Les limitations système (pas de CallKit/ConnectionService quand l'app est tuée, suspension audio en arrière-plan sur iOS) empêchent une fiabilité équivalente à une app native pour la sonnerie entrante hors ligne.

---

## 2. Compatibilité des versions des composants

| Composant | Version cible / Branche | Contraintes de compatibilité | Statut |
| :--- | :--- | :--- | :--- |
| **OS hôte** | **Debian 13 (Trixie)** (ou Debian 12 Bookworm LTS) | Docker Engine + plugin `docker compose` v2+ | Compatible |
| **PostgreSQL** | **PostgreSQL 17** (image officielle `postgres:17-alpine`) | Requis ≥ 13 par Synapse ; compatible `psycopg` v3 et SQLAlchemy 2.0 ; encodage `UTF8`, collations `C` pour Synapse 1.140 | Compatible |
| **Matrix Synapse** | `ghcr.io/element-hq/synapse` (branche stable v1.14x–v1.16x+, tag figé en production) | Python ≥ 3.11 embarqué dans l'image ; `psycopg2` embarqué pour PG ; `enable_authenticated_media: true` (MSC3916) | Compatible |
| **Python (Backend FastAPI)** | **Python 3.12+** (ou 3.13) | FastAPI ≥ 0.115, Pydantic v2, SQLAlchemy 2.0 `[asyncio]`, `psycopg[binary]` v3, Alembic | Compatible |
| **React / TypeScript / Vite** | **React 19.x**, **TypeScript**, **Vite 8.x** | `matrix-js-sdk` est *framework-agnostic* (aucune dépendance React peer) ; éviter `matrix-react-sdk` (conflits peer React 19) | Compatible sous réserve de config Vite WASM |
| **`matrix-js-sdk`** | **v45.x** (dernière version figée dans le lockfile) | Intègre et épingle `@matrix-org/matrix-sdk-crypto-wasm` (branche v19.x / `matrix-rust-sdk`) ; ne **pas** installer de version divergente de `matrix-sdk-crypto-wasm` | Compatible (version épinglée) |
| **Sygnal (Push Gateway)** | Non déployé dans Docker Compose actuel | Prévu seulement pour un push événementiel futur ; le test Web Push direct VAPID est implémenté | Non implémenté |
| **Reverse Proxy** | **Caddy 2.x** (recommandé) ou **Nginx** | TLS 1.2/1.3, support WebSockets (`wss://`), HTTP/2, en-têtes `X-Forwarded-*`, limites de taille upload pour médias | Compatible |
| **Appels (Phase ultérieure)** | **LiveKit** + **`lk-jwt-service`** (MatrixRTC / MSC4143) ou `coturn` (1:1 legacy) | Nécessite ports UDP ouverts (ou TCP 7881 fallback) et sous-domaine `wss://` dédié | Reporté hors V1 |

> **Point de vigilance Vite + `matrix-js-sdk` / WASM** : Le binaire `.wasm` fourni par `@matrix-org/matrix-sdk-crypto-wasm` doit être servi avec le type MIME `application/wasm` et correctement copié/résolu par Vite (`optimizeDeps.exclude` sur le paquet WASM si nécessaire, configuration `assetsInlineLimit`, et polyfill minimal éventuel de `global` / `Buffer` si une sous-dépendance l'exige). Un *spike* technique minimal est planifié avant tout développement fonctionnel (voir `ROADMAP.md`).

> **Note sur les versions exactes** : Au moment de l'initialisation du dépôt de production, les tags Docker et versions npm devront être épinglés de manière exacte (jamais `:latest` en production) et vérifiés via les notes de version officielles de Synapse et `matrix-js-sdk`.

---

## 3. Diagramme général d'architecture

```mermaid
flowchart TB
    subgraph Clients["Appareils familiaux (PWA Installable)"]
        PWA_A["PWA Mobile (Android / iOS)<br/>React + TS + Vite<br/>matrix-js-sdk + Rust Crypto WASM<br/>IndexedDB (Clés privées E2EE)"]
        PWA_B["PWA Desktop<br/>React + TS + Vite<br/>matrix-js-sdk + Rust Crypto WASM<br/>IndexedDB (Clés privées E2EE)"]
    end

    subgraph PushExt["Services Push Navigateurs (Tiers)"]
        PUSH_GW["FCM / APNs WebPush / Mozilla Autopush<br/>(Payload chiffré RFC 8291, contenu opaque)"]
    end

    subgraph Debian["Serveur Debian (Docker Compose)"]
        PROXY["Reverse Proxy TLS (Caddy / Nginx)<br/>443/tcp (HTTPS / WSS)"]

        subgraph NetApp["Réseau Docker interne : lienor_app"]
            FRONTEND["Static Hosting PWA<br/>(Bundle Vite + WASM + SW)"]
            FASTAPI["Backend FastAPI (Python)<br/>Invitations, Membres, Config,<br/>Admin, Audit, Push Helper"]
            SYNAPSE["Matrix Synapse<br/>Messagerie, Sync, E2EE Keys (pub),<br/>Salles, Médias authentifiés"]
            SYGNAL["Sygnal (Push Gateway)<br/>VAPID / Web Push"]
        end

        subgraph NetDB["Réseau Docker interne isolé : lienor_db"]
            PG["PostgreSQL 17<br/>Base 1 : lienor_app<br/>Base 2 : synapse_db"]
        end

        subgraph Volumes["Volumes persistants (chiffrement disque recommandé)"]
            VOL_MEDIA["Volume Médias Synapse<br/>(/data/media_store)"]
            VOL_PG["Volume Données PG<br/>(/var/lib/postgresql/data)"]
            VOL_SYN["Volume Config/Clés Synapse<br/>(signing key, homeserver.yaml)"]
        end
    end

    PWA_A <-->|HTTPS / WSS| PROXY
    PWA_B <-->|HTTPS / WSS| PROXY
    PROXY -->|"/"| FRONTEND
    PROXY -->|"/api/*"| FASTAPI
    PROXY -->|"/_matrix/*"| SYNAPSE

    FASTAPI <-->|"SQL (role: lienor_user)"| PG
    FASTAPI -->|"Admin API / HTTP interne"| SYNAPSE
    SYNAPSE <-->|"SQL (role: synapse_user)"| PG
    SYNAPSE --> VOL_MEDIA
    SYNAPSE --> VOL_SYN
    PG --> VOL_PG

    SYNAPSE -->|"Push interne HTTP"| SYGNAL
    SYGNAL -->|"Web Push VAPID (HTTPS)"| PUSH_GW
    PUSH_GW -.->|"Notification réveil (opaque)"| PWA_A
    PUSH_GW -.->|"Notification réveil (opaque)"| PWA_B
```

**Principes d'isolation visibles dans ce diagramme :**
1. **Un seul point d'entrée exposé** : le reverse proxy TLS (`443/tcp`). Ni PostgreSQL, ni FastAPI, ni Synapse, ni Sygnal ne sont exposés directement sur Internet.
2. **Séparation stricte des bases de données** : Docker Compose actuel utilise deux conteneurs PostgreSQL et deux volumes (`postgres-app`/`lienor_app`, `postgres-matrix`/`synapse_db`) avec des rôles séparés.
3. **Isolation cryptographique** : les clés privées E2EE restent exclusivement dans `IndexedDB` sur les appareils clients (et sauvegardées sous forme chiffrée côté Synapse via SSSS — jamais déchiffrables par le serveur).

---

## 4. Diagrammes des échanges

### 4.1 Inscription sur invitation (sans exposition de mot de passe dans les journaux)

```mermaid
sequenceDiagram
    actor Admin as Administrateur (PWA)
    actor Invite as Invité (PWA)
    participant API as FastAPI
    participant DB as PostgreSQL (lienor_app)
    participant SYN as Matrix Synapse

    Admin->>API: POST /api/v1/invitations (rôle, expiration, note)
    API->>DB: Stocke hash(token_invitation), statut=PENDING, expiré_le
    API-->>Admin: Retourne lien d'invitation (token en clair affiché 1 seule fois)
    Admin->>Invite: Transmet le lien via canal externe sûr

    Invite->>API: POST /api/v1/invitations/validate (token dans le body JSON)
    API->>DB: Vérifie hash(token), expiration, non-consommé
    API-->>Invite: Invitation valide (métadonnées minimales)

    Invite->>API: POST /api/v1/auth/register (token, username, first_name, last_name, password)
    Note over API: Ne journalise jamais password ni token
    API->>SYN: Création compte via Admin API (désactivation inscription publique)
    SYN-->>API: matrix_user_id (@prenom:lienor.local)
    API->>DB: Transaction : crée profil member, marque invitation CONSUMED, log audit
    API-->>Invite: Compte créé (hash Argon2id stocké côté FastAPI, mot de passe en clair non stocké)

    Invite->>SYN: POST /_matrix/client/v3/login (m.login.password)
    SYN-->>Invite: access_token, device_id, user_id
    Note over Invite: Initialise initRustCrypto(), génère clés appareil<br/>et propose la configuration Cross-Signing + SSSS (Recovery Key)
```

### 4.2 Envoi et réception d'un message chiffré de bout en bout (E2EE)

```mermaid
sequenceDiagram
    actor Alice as Alice (PWA + Rust Crypto)
    participant SYN as Matrix Synapse
    participant SYG as Sygnal
    participant PUSH as FCM / APNs WebPush
    actor Bob as Bob (PWA + Rust Crypto)

    Note over Alice,Bob: Salon créé avec m.room.encryption (m.megolm.v1.aes-sha2)
    Alice->>Alice: Chiffrement local du message (Megolm) dans WASM
    Alice->>SYN: PUT /_matrix/client/v3/rooms/{roomId}/send/m.room.encrypted/{txnId}
    Note over SYN: Synapse ne voit que le ciphertext + métadonnées (sender, room, ts)
    SYN-->>Alice: event_id

    par Synchronisation active
        Bob->>SYN: GET /_matrix/client/v3/sync (long-polling)
        SYN-->>Bob: Événement m.room.encrypted + to-device keys si nouvelle session
        Bob->>Bob: Déchiffrement local (Olm/Megolm) dans WASM
    and Notification réveil (si Bob hors ligne / en arrière-plan)
        SYN->>SYG: POST /_matrix/push/v1/notify (event_id_only)
        SYG->>PUSH: Web Push VAPID chiffré RFC 8291 (texte générique opaque)
        PUSH-->>Bob: Alerte "Nouveau message dans Lienor"
    end
```

### 4.3 Téléversement et téléchargement d'une pièce jointe chiffrée (MSC3916)

```mermaid
sequenceDiagram
    actor Alice as Alice (PWA)
    participant SYN as Matrix Synapse
    actor Bob as Bob (PWA)

    Alice->>Alice: Génère clé symétrique AES-256-CTR aléatoire (WASM/WebCrypto)
    Alice->>Alice: Chiffre le fichier localement -> blob chiffré + hash SHA-256
    Alice->>SYN: POST /_matrix/media/v3/upload (Bearer access_token, blob chiffré)
    Note over SYN: Stocke uniquement le blob chiffré (aucun aperçu en clair côté serveur)
    SYN-->>Alice: content_uri (mxc://serveur/mediaId)
    Alice->>Alice: Insère mxc:// + clé AES + IV + hash SHA-256 dans le message E2EE
    Alice->>SYN: Envoie l'événement m.room.encrypted

    Bob->>SYN: Reçoit l'événement via /sync et le déchiffre localement
    Bob->>SYN: GET /_matrix/client/v1/media/download/{server}/{mediaId} (Bearer access_token)
    SYN-->>Bob: Blob chiffré (exige authentification MSC3916)
    Bob->>Bob: Vérifie SHA-256, déchiffre localement en AES-256-CTR, affiche le média
```

---

## 5. Architecture Frontend (PWA)

- **Stack** : React 19, TypeScript (mode strict), Vite 8, Tailwind CSS.
- **Organisation en couches** :
  1. `ui/` : composants visuels purs (sans appel direct réseau ou crypto).
  2. `features/` : modules métier (auth/invitation, onboarding E2EE, salons/timeline, médias, appareils/sécurité, administration familiale, notifications).
  3. `matrix/` : adaptateur encapsulant `matrix-js-sdk` et `matrix-sdk-crypto-wasm` (cycle de vie client, verrou multi-onglets `navigator.locks`, gestion `/sync`, gestion E2EE, upload/download médias chiffrés).
  4. `api/` : client HTTP typé vers FastAPI (`/api/v1/*`) — gestion des invitations, profils familiaux, administration, état de santé.
  5. `sw/` : Service Worker (cache applicatif shell + assets versionnés, réception des événements `push` et `notificationclick`, **aucune écriture directe dans `IndexeddbCryptoStore`**).
  6. `store/` : état réactif léger (sessions, statut de verrouillage d'onglet, état de vérification E2EE, statut réseau).

### Contraintes spécifiques PWA & Matrix
- **Single-tab leader election** : Au démarrage, la PWA acquiert un verrou exclusif `navigator.locks.request('lienor-matrix-crypto', ...)` (avec repli `BroadcastChannel` pour les navigateurs anciens). Un onglet secondaire affiche un écran clair « Lienor est déjà ouvert dans un autre onglet » avec un bouton de reprise de contrôle (jamais d'ouverture concurrente du store crypto).
- **Installation guidée** :
  - Android / Desktop Chromium : capture de l'événement `beforeinstallprompt` pour proposer l'installation.
  - iOS / iPadOS Safari : détection du mode non-`standalone` et affichage d'instructions visuelles (« Partager → Sur l'écran d'accueil »).
- **Stratégie de cache Service Worker** : Cache *Stale-While-Revalidate* / *Cache-First* uniquement pour le shell applicatif (JS/CSS/WASM/icônes versionnés). **Aucun** stockage en clair de messages déchiffrés ni de médias déchiffrés dans le Cache API du Service Worker.
- **Persistance stockage** : Appel à `navigator.storage.persist()` après connexion (particulièrement utile sur Android/Chrome/Firefox) et affichage discret du statut si le stockage persistant est refusé.
- **Cohabitation Auth PWA** : Le jeton d'accès Matrix (`access_token`) et le jeton de session FastAPI doivent être gérés proprement (voir section 7 et `SECURITY_MODEL.md`). Aucun jeton dans l'URL, aucune journalisation console en production.

---

## 6. Architecture Backend (FastAPI)

Le backend FastAPI est **volontairement minimal et découplé** : il ne duplique **jamais** les fonctions déjà résolues par Matrix Synapse.

### Responsabilités de FastAPI
- Cycle de vie des **invitations familiales** (création par admin, validation, révocation, expiration, consommation atomique).
- **Provisionnement des comptes** sur Synapse via l'API d'administration interne (alors que `enable_registration: false` sur Synapse).
- Gestion des **métadonnées familiales applicatives** hors protocole Matrix (rôle applicatif `owner` / `admin` / `member`, statut actif/suspendu, date d'invitation, paramètres globaux du foyer).
- **Authentification Lienor** : sessions applicatives opaques (`Bearer` haché en base), rôles RBAC, MFA et synchronisation du mot de passe Matrix lors de l’inscription/réinitialisation ; ce n’est pas une validation `whoami` Matrix pour chaque appel.
- **Journal d'audit administratif** (qui a invité qui, révocation de compte, changement de rôle) sans jamais journaliser de mots de passe, de jetons ou de contenus de messages.
- **Configuration publique client** (`/api/v1/config`) exposant uniquement l'URL du homeserver, la clé publique VAPID et les indicateurs de fonctionnalités activées.
- **Aide à la désactivation / révocation** : lors de la suspension d'un membre, FastAPI déclenche la désactivation sur Synapse (invalidation des jetons et appareils) et met à jour son statut interne.

### Ce que FastAPI ne fait **pas**
- Ne reçoit, ne stocke et ne transmet **aucune** clé privée E2EE ni phrase de récupération SSSS.
- Ne proxie **pas** les messages ou les médias (le client parle directement à Synapse via le reverse proxy).
- Ne stocke **pas de mot de passe en clair** en base `lienor_app` ; il stocke des hash Argon2id pour les comptes Lienor.
- N'exécute pas de logique de synchronisation de messagerie.

---

## 7. Architecture Matrix (Synapse) et séparation avec FastAPI

| Domaine | Matrix Synapse | FastAPI (`lienor-api`) |
| :--- | :--- | :--- |
| Identifiants & mots de passe | Source Matrix pour les identités Matrix | Comptes Lienor avec hash Argon2id et synchronisation Matrix lors inscription/réinitialisation |
| Sessions & appareils (`device_id`) | Source Matrix pour les devices Matrix | Sessions Lienor opaques hachées, révocation locale et gestion des devices Matrix |
| Salons, membres de salon, permissions Matrix | **Source de vérité** (`power_levels`, `m.room.encryption`) | Peut consulter ou déclencher des actions admin contrôlées |
| Messages & synchronisation | **Source de vérité** (`/sync`, événements chiffrés) | Aucun accès aux messages |
| Pièces jointes & avatars | **Source de vérité** (`media_store`, MSC3916 authentifié) | Aucun stockage de médias |
| Sauvegarde des clés E2EE (SSSS) | Stocke les **blobs chiffrés** (`key_backup`, `account_data`) | Aucun accès |
| Invitations familiales privées | Désactivées (`enable_registration: false`) | **Source de vérité** (tokens hachés, rôles initiaux, expiration) |
| Rôles globaux du foyer & audit admin | Non gérés nativement | **Source de vérité** (`family_members`, `audit_logs`) |
| Push notifications | Pas de sender événementiel Sygnal déployé | Test Web Push direct VAPID et abonnements par membre ; clé publique seulement exposée |

### Configuration cible Synapse (principes — à vérifier sur instance réelle)
- **Fédération désactivée** : `federation_domain_whitelist: []`, aucun listener fédération exposé, `/.well-known/matrix/server` non publié.
- **Inscription publique fermée** : `enable_registration: false`.
- **Chiffrement obligatoire par défaut** : `encryption_enabled_by_default_for_room_type: all` (doublé de `m.room.encryption` forcé explicitement dans le frontend à chaque création de salon).
- **Médias authentifiés obligatoires (MSC3916)** : `enable_authenticated_media: true`, interdiction de servir des médias sans jeton d'accès valide.
- **Invités désactivés** : `allow_guest_access: false`.
- **Limite de taille upload** : configurable (ex. 50 Mo pour photos/courtes vidéos) pour protéger le disque Debian.
- **Admin API interne uniquement** : `/_synapse/admin/*` bloqué au niveau du reverse proxy externe ; joignable uniquement depuis le réseau Docker interne par FastAPI (et idéalement avec un compte technique dédié).

---

## 8. Mécanismes de synchronisation

1. **V1 — Synchronisation classique `/_matrix/client/v3/sync` (long-polling)** :
   - Parfaitement supportée par `matrix-js-sdk` v45 et Synapse sans configuration expérimentale.
   - Pour un usage familial (quelques dizaines de salons et < 100 utilisateurs), le coût mémoire/bande passante de `/sync` avec un filtre initial (*lazy loading* des membres + limite de timeline initiale ex. 20 événements par salon) est très faible et hautement fiable.
   - Reprise incrémentale via le `next_batch` token stocké par le SDK dans IndexedDB.
2. **Stratégie de reconnexion & hors ligne** :
   - Backoff exponentiel géré par `matrix-js-sdk` avec détection `online` / `offline` navigateur et `visibilitychange` (reprise immédiate au retour au premier plan sur mobile).
   - File d'envoi locale (messages en attente) gérée côté client avec identifiant de transaction idempotent (`txnId`) pour éviter les doublons.
3. **Évolution future — Simplified Sliding Sync (MSC4186)** :
   - MSC4186 a été accepté dans la spécification Matrix (2026) et intégré nativement à Synapse.
   - En V1, on **ne l'active pas** prématurément afin de réduire la surface de bugs d'intégration côté `matrix-js-sdk` web. L'abstraction du module `src/matrix/` permettra une bascule ultérieure si le nombre de salons ou d'historique devient important.
4. **Synchronisation des clés E2EE** :
   - Les événements `to_device`, `device_lists` et `one_time_keys_count` transitent nativement dans `/sync`.
   - Aucune requête HTTP manuelle parallèle ne doit court-circuiter la boucle interne de `OlmMachine`.

---

## 9. Stockage des pièces jointes

- **Moteur V1** : Dépôt média natif de Matrix Synapse (`media_store_path` sur un volume Docker dédié monté sur une partition/disque sauvegardé).
- **Chiffrement** : **Toutes** les pièces jointes envoyées dans des salons chiffrés sont chiffrées côté client (`AES-256-CTR` + vérification d'intégrité `SHA-256` selon la spécification Matrix `EncryptedFile`) **avant** leur téléversement. Le serveur ne stocke donc que des blobs opaques inexploitables.
- **Accès authentifié (MSC3916)** : Téléchargement exclusivement via `/_matrix/client/v1/media/download/...` (et `/thumbnail/...` si utilisé — **attention** : les miniatures côté serveur sont impossibles pour les médias chiffrés E2EE ; les vignettes doivent être générées **et chiffrées côté client** avant upload !).
- **Quotas et hygiène disque** :
  - `max_upload_size` explicite (ex. `50M` en V1).
  - Compression/redimensionnement client optionnel avant chiffrement (avec consentement/paramètre utilisateur) pour maîtriser la consommation disque familiale.
  - Pas de stockage S3 en V1 (sur-ingénierie pour un serveur Debian unique). Un adaptateur de stockage compatible S3 (ex. MinIO ou stockage externe) est envisageable en phase ultérieure si la volumétrie photo/vidéo familiale dépasse la capacité locale.

---

## 10. Contraintes des notifications sur iOS et Android

| Critère | Android (Chrome / Edge / Firefox) | iOS / iPadOS (Safari WebKit) |
| :--- | :--- | :--- |
| **Support Web Push** | Complet (navigateur et PWA installée) | **Uniquement si la PWA est ajoutée à l'écran d'accueil** (iOS 16.4+) |
| **Invite d'installation** | `beforeinstallprompt` disponible | Aucune API programmatique — guide manuel obligatoire |
| **Demande de permission** | Possible au clic utilisateur | **Obligatoirement déclenchée par un geste utilisateur direct** après ouverture en mode `standalone` |
| **Transport** | FCM Web Push / Mozilla Autopush | APNs Web Push |
| **Fiabilité en arrière-plan** | Élevée (hors mode économie de batterie agressif) | Moyenne (throttling système possible si peu ouverte) |
| **Badge d'icône** | Badging API partiellement supportée | Badging API supportée sur PWA installée (iOS 16.4+) |
| **Politique payload V1** | **Opaque / réveil uniquement** (`event_id_only`) | **Opaque / réveil uniquement** (`event_id_only`) |

### Conséquence architecturale (état actuel)
Le backend expose un test Web Push direct VAPID et le Service Worker affiche toujours un texte opaque.
**Sygnal et l’envoi événementiel Matrix ne sont pas déployés** ; les notifications de messages en arrière-plan
ne sont donc pas validées. Le repli local reste opaque et ne lit pas les clés IndexedDB Crypto.

> **Compromis documenté** : En V1, l'utilisateur ne voit pas l'aperçu du message ni le nom de l'expéditeur sur l'écran verrouillé (en échange d'une confidentialité maximale et d'une absence de risque de corruption IndexedDB).

---

## 11. Limites techniques des appels audio et vidéo dans une PWA

Les appels audio/vidéo **ne font pas partie de la V1** (hors périmètre initial recommandé pour sécuriser le cœur messagerie E2EE), mais l'architecture anticipe leurs limites réelles en PWA :

1. **Absence d'intégration téléphonie native** : Une PWA ne dispose pas d'API CallKit (iOS) ni ConnectionService (Android). Un appel entrant lorsque la PWA est fermée ou que le téléphone est verrouillé ne peut produire qu'une notification push éphémère, **jamais une sonnerie continue plein écran** fiable.
2. **Contraintes iOS WebKit WebRTC** :
   - Restrictions d'autoplay audio (nécessite une interaction utilisateur préalable).
   - Coupure/suspension du flux micro ou caméra lors du passage en arrière-plan ou du verrouillage d'écran.
   - Comportement imparfait lors du basculement haut-parleur / Bluetooth / oreillette.
3. **Architecture réseau requise (non triviale)** :
   - Appels 1:1 legacy (`m.call.*`) : nécessitent un serveur **`coturn`** (TURN/STUN) auto-hébergé avec ports UDP ouverts et identifiants temporaires HMAC pour traverser les NAT mobiles (4G/5G).
   - Appels de groupe chiffrés : le standard moderne est **MatrixRTC (MSC4143)** adossé à **LiveKit SFU + `lk-jwt-service`**, qui ajoute 2 conteneurs, des ports UDP ouverts (`50000-50200/udp` + `7881/tcp`) et un sous-domaine `wss://`.
4. **Recommandation** : Concevoir l'interface et la configuration pour ne **pas** activer les appels en V1. Réévaluer MatrixRTC + LiveKit en Phase 4 après stabilisation complète de la messagerie, du E2EE et des notifications push.

---

## 12. Arborescence définitive du projet

```text
lienor/
├── docs/
│   ├── architecture/
│   │   ├── ARCHITECTURE.md
│   │   ├── DECISIONS.md
│   │   └── ROADMAP.md
│   ├── database/
│   │   └── DATA_MODEL.md
│   ├── deployment/
│   │   └── DEPLOYMENT_DESIGN.md
│   ├── encryption/
│   │   └── E2EE_DESIGN.md
│   └── security/
│       └── SECURITY_MODEL.md
├── frontend/                       # PWA React + TypeScript + Vite
│   ├── public/
│   │   ├── icons/                  # Icônes PWA (192, 512, maskable, apple-touch-icon)
│   │   └── manifest.webmanifest
│   ├── src/
│   │   ├── api/                    # Client REST typé vers FastAPI (/api/v1/*)
│   │   ├── app/                    # Router, providers, gardes de route
│   │   ├── components/             # UI partagée et accessible
│   │   ├── features/
│   │   │   ├── admin/              # Invitations, membres, journal d'audit
│   │   │   ├── auth/               # Connexion, acceptation d'invitation
│   │   │   ├── chat/               # Liste salons, timeline, compositeur
│   │   │   ├── encryption/         # Onboarding E2EE, vérification SAS, récupération
│   │   │   ├── media/              # Aperçu/envoi pièces jointes chiffrées
│   │   │   ├── notifications/      # Activation Web Push + guide installation iOS
│   │   │   └── settings/           # Appareils, stockage, déconnexion
│   │   ├── matrix/                 # Adaptateur matrix-js-sdk + Rust Crypto + lock multi-onglets
│   │   ├── store/                  # État client léger
│   │   ├── sw/                     # Service Worker (shell cache + Web Push opaque)
│   │   └── main.tsx
│   ├── index.html
│   ├── package.json
│   ├── tsconfig.json
│   └── vite.config.ts
├── backend/                        # API FastAPI (Python 3.12+)
│   ├── app/
│   │   ├── api/
│   │   │   ├── deps.py             # Injection DB, sessions Lienor, RBAC
│   │   │   └── v1/
│   │   │       ├── routers/
│   │   │       │   ├── audit.py
│   │   │       │   ├── config.py
│   │   │       │   ├── health.py
│   │   │       │   ├── invitations.py
│   │   │       │   └── members.py
│   │   │       └── router.py
│   │   ├── core/
│   │   │   ├── config.py           # Pydantic Settings (aucun secret en dur)
│   │   │   ├── database.py         # SQLAlchemy 2.0 async + psycopg3
│   │   │   ├── logging.py          # Logging structuré JSON avec masquage des secrets
│   │   │   └── security.py         # Hachage tokens invitation, HMAC, utilitaires sûrs
│   │   ├── models/                 # Modèles ORM SQLAlchemy 2.0
│   │   ├── schemas/                # Schémas Pydantic v2
│   │   ├── services/
│   │   │   ├── invitations.py
│   │   │   ├── members.py
│   │   │   └── synapse_admin.py    # Client HTTP interne vers Synapse Admin API
│   │   └── main.py                 # Lifespan FastAPI
│   ├── alembic/                    # Migrations base lienor_app
│   ├── tests/
│   ├── pyproject.toml
│   └── Dockerfile
├── deploy/                         # Déploiement Debian + Docker Compose
│   ├── caddy/
│   │   └── Caddyfile.example
│   ├── postgres/
│   │   └── init/                   # Script de création des 2 bases et 2 rôles
│   ├── synapse/
│   │   └── homeserver.yaml.template
│   ├── sygnal/
│   │   └── sygnal.yaml.template
│   ├── scripts/
│   │   ├── # Sauvegardes automatisées non implémentées (backup.sh / restore-check.sh à créer séparément)
│   ├── .env.example
│   └── docker-compose.yml
└── README.md
```

---

## 13. Stratégie de tests

> La partie 1 a exécuté les tests unitaires Bun/pytest et les builds locaux. La partie 2 a également exécuté des scénarios Synapse/Rust Crypto et Chromium/IndexedDB en laboratoire.
> Les intégrations backend sur PostgreSQL réel, les tests mobiles, le déploiement réseau et les restaurations Debian restent des cibles non validées.

| Niveau | Cible | Outils prévus | Scénarios critiques |
| :--- | :--- | :--- | :--- |
| **Tests unitaires Backend** | Logique FastAPI (invitations, RBAC, masquage logs) | `pytest`, `pytest-asyncio` | Expiration/double consommation d'invitation, absence de fuite de tokens/mots de passe dans les logs, refus RBAC |
| **Tests d'intégration Backend** | FastAPI + PostgreSQL réel + mock/instance Synapse | `pytest`, `httpx`, Testcontainers / Compose test | Migrations Alembic, atomicité transactionnelle d'acceptation d'invitation, révocation d'un membre |
| **Tests unitaires Frontend** | Adaptateur Matrix, gestion d'erreurs, validation formulaires | `bun:test` | Calcul de chiffrement/déchiffrement fichier, détection mode `standalone` iOS, verrou multi-onglets |
| **Tests E2E Multi-appareils** | Clients Matrix ↔ Synapse, puis navigateur ↔ IndexedDB | Bun + `matrix-js-sdk` ; Playwright temporaire pour le laboratoire | Alice/Bob, médias, SAS, récupération et révocation validés en laboratoire ; parcours React complet restant à automatiser |
| **Tests de sécurité** | Exposition réseau, auth MSC3916, en-têtes CSP, logs | `grep`/audit automatisé, tests négatifs API, vérif TLS | Téléchargement média refusé sans token, `/_synapse/admin` inaccessible depuis l'extérieur, inscription publique refusée, aucun secret dans les logs |
| **Tests mobiles réels (manuels)** | PWA installée sur Android (Chrome) et iOS (Safari) | Appareils physiques familiaux | Installation écran d'accueil, réception Web Push opaque app fermée, reprise après perte réseau, comportement verrouillage/reconnexion |
| **Tests de restauration** | Sauvegardes Debian (PG + médias + clés Synapse) | Script `restore-check.sh` en environnement isolé | Restauration intégrale à blanc + reconnexion d'un client + déchiffrement historique via Recovery Key |

---

## 14. Limites connues et compromis assumés

1. **Un seul serveur physique (SPOF)** : Un serveur Debian unique implique un point unique de défaillance. Acceptable pour un usage familial si des sauvegardes chiffrées hors site régulières et testées sont en place.
2. **Pas de fédération Matrix** : Choix délibéré de sécurité et de simplicité. Les membres ne pourront pas communiquer avec des comptes Matrix externes (`@user:matrix.org`).
3. **Perte définitive possible sans clé de récupération** : En E2EE strict, si un membre perd tous ses appareils vérifiés **et** sa clé de récupération (SSSS), son historique chiffré est irrécupérable — même par l'administrateur Debian. C'est une propriété fondamentale de sécurité, pas un bug.
4. **Métadonnées visibles par le serveur** : Synapse (et donc l'administrateur Debian) connaît qui appartient à quel salon, qui envoie un événement, à quelle heure et de quelle taille approximative. Le chiffrement E2EE protège le **contenu** et les **pièces jointes**, pas le graphe social ni les horodatages. Les médias authentifiés exigent un jeton mais n’imposent pas l’appartenance au salon : un utilisateur authentifié connaissant le `mxc` peut télécharger le ciphertext, sans pouvoir le déchiffrer sans les métadonnées E2EE.
5. **Notifications sans aperçu en V1** : Sacrifice ergonomique volontaire pour ne pas exposer de métadonnées ni de texte aux fournisseurs push (Apple/Google/Mozilla) et ne pas corrompre `IndexedDB` via le Service Worker.
6. **Appels A/V reportés** : Évite d'introduire de la complexité réseau (TURN/SFU) et de décevoir sur les limites natives iOS PWA tant que la messagerie de base n'est pas éprouvée.
