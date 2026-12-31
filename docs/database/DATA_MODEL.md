# Lienor — Modèle de Données Initial

> **Statut** : Modèle V1 partiellement implémenté — migrations non exécutées sur PostgreSQL réel pendant la partie 1.
> **SGBD** : deux conteneurs PostgreSQL 17 et deux volumes (`postgres-app` et `postgres-matrix`).

---

## 1. Principes de séparation des données

Docker Compose définit **deux conteneurs PostgreSQL 17**, chacun avec sa base et son rôle :

| Base de données | Rôle PostgreSQL | Propriétaire / Accès exclusif | Contenu |
| :--- | :--- | :--- | :--- |
| **`synapse_db`** | `synapse_db_user` | Matrix Synapse uniquement | Données internes gérées par Synapse (utilisateurs Matrix, appareils, clés publiques, événements `m.room.encrypted`, états de salons, blobs SSSS, références médias). **FastAPI n’y accède jamais.** |
| **`lienor_app`** | `lienor_app_user` | FastAPI (Alembic) uniquement | Comptes Lienor, sessions, invitations, profils, permissions, modules, albums, calendrier et organisation ; mots de passe en clair exclus, hash Argon2id et jetons hachés présents. |

**Exigences de schéma `synapse_db`** :
- Encodage obligatoire : `UTF8`
- Collations Synapse : `lc_collate=C` et `lc_ctype=C` avec encodage `UTF8` ; Synapse 1.140 refuse `C.UTF-8` pour `lc_ctype` dans le laboratoire de validation.

**Données strictement interdites dans `lienor_app`** :
- Aucun mot de passe en clair et aucun jeton de session/invitation/réinitialisation en clair (seuls les hachages Argon2id et SHA-256 sont stockés).
- Aucun `access_token` Matrix en clair.
- Aucune clé privée E2EE, clé Olm/Megolm, clé Cross-Signing ou `Recovery Key` SSSS.
- Aucun message, pièce jointe de messagerie ou contenu de conversation.

> **Mise à jour Prompt 2 (migration `0002_auth_family_space`)** : conformément à **ADR-012**, `lienor_app` stocke désormais l'authentification applicative Lienor (hachages Argon2id, sessions opaques hachées, jetons de réinitialisation hachés, secrets TOTP chiffrés via Fernet, tentatives de connexion), le rôle `guest`, le profil membre enrichi et la matrice extensible `module_permissions`.

---

## 2. Diagramme entité-relation (`lienor_app`)

```mermaid
erDiagram
    FAMILY_MEMBERS ||--o{ INVITATIONS : "crée (created_by_id)"
    FAMILY_MEMBERS ||--o| INVITATIONS : "accepte (accepted_by_id)"
    FAMILY_MEMBERS ||--o{ USER_SESSIONS : "possède"
    FAMILY_MEMBERS ||--o{ PASSWORD_RESET_TOKENS : "cible"
    FAMILY_MEMBERS ||--o{ AUDIT_LOGS : "exécute (actor_id)"
    FAMILY_MEMBERS ||--o{ AUDIT_LOGS : "cible (target_member_id)"

    FAMILY_MEMBERS {
        uuid id PK
        varchar username UK
        text password_hash "Argon2id"
        varchar matrix_user_id UK "nullable si provisionnement différé"
        varchar matrix_provision_status "pending | provisioned | failed | disabled"
        varchar first_name
        varchar last_name
        varchar display_name
        varchar avatar_filename "UUID sécurisé, nullable"
        varchar bio "nullable, max 500"
        date birth_date "nullable"
        jsonb privacy_preferences
        varchar role "owner | admin | member | guest"
        varchar status "active | suspended | removed"
        boolean mfa_enabled
        text mfa_secret_encrypted "Fernet, nullable"
        jsonb mfa_recovery_hashes "SHA-256"
        integer failed_login_attempts
        timestamptz locked_until "nullable"
        boolean e2ee_backup_hint
        timestamptz joined_at
        timestamptz suspended_at
        timestamptz updated_at
    }

    USER_SESSIONS {
        uuid id PK
        uuid member_id FK
        char64 token_hash UK "SHA-256"
        varchar session_type "full | mfa_challenge"
        varchar device_name
        varchar user_agent_summary "nullable"
        varchar matrix_device_id "nullable"
        timestamptz expires_at
        timestamptz revoked_at "nullable"
        varchar revoke_reason "nullable"
        timestamptz last_seen_at
        timestamptz created_at
    }

    PASSWORD_RESET_TOKENS {
        uuid id PK
        uuid member_id FK
        char64 token_hash UK "SHA-256"
        uuid created_by_id FK "nullable"
        timestamptz expires_at
        timestamptz used_at "nullable"
        timestamptz created_at
    }

    LOGIN_ATTEMPTS {
        bigserial id PK
        varchar identifier
        varchar client_key "SHA-256 de l'IP"
        boolean succeeded
        timestamptz created_at
    }

    MODULE_PERMISSIONS {
        bigserial id PK
        varchar role "owner | admin | member | guest"
        varchar module
        varchar action
        boolean allowed
        uuid updated_by_id FK "nullable"
        timestamptz updated_at
    }

    INVITATIONS {
        uuid id PK
        char64 token_hash UK "SHA-256 hex du token 256 bits"
        varchar intended_role "admin | member | guest"
        varchar recipient_label "ex: Tante Claire (note interne)"
        varchar status "pending | consumed | revoked | expired"
        uuid created_by_id FK
        uuid accepted_by_id FK "nullable"
        timestamptz expires_at
        timestamptz consumed_at "nullable"
        timestamptz revoked_at "nullable"
        timestamptz created_at
    }

    AUDIT_LOGS {
        bigserial id PK
        varchar event_type "INVITATION_CREATED | MEMBER_SUSPENDED | ..."
        uuid actor_id FK "nullable si action système"
        uuid target_member_id FK "nullable"
        uuid target_invitation_id FK "nullable"
        varchar request_id "corrélation logs HTTP"
        jsonb metadata "strictement sans secrets ni contenu"
        timestamptz created_at
    }

    APP_SETTINGS {
        varchar key PK "ex: family_name, invite_ttl_hours"
        jsonb value
        uuid updated_by_id FK "nullable"
        timestamptz updated_at
    }
```

---

## 3. Description détaillée des tables (`lienor_app`)

### 3.1 `family_members`
Stocke le registre des membres autorisés du foyer, leurs profils, leurs préférences de confidentialité, l'état du provisionnement Matrix et leurs paramètres de sécurité.

| Colonne | Type PostgreSQL | Contraintes | Description |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PRIMARY KEY`, défaut `gen_random_uuid()` | Identifiant technique interne |
| `username` | `VARCHAR(64)` | `UNIQUE NOT NULL` | Identifiant de connexion en minuscules |
| `password_hash` | `TEXT` | `NOT NULL` | Empreinte **Argon2id** (OWASP : 64 MiB, `t=3`, `p=2`) |
| `matrix_user_id` | `VARCHAR(255)` | `UNIQUE NULL` | Identifiant Matrix exact (`@localpart:server_name`), nul tant que non provisionné |
| `matrix_provision_status` | `VARCHAR(20)` | `NOT NULL`, `CHECK IN ('pending','provisioned','failed','disabled')` | État de synchronisation avec Synapse |
| `matrix_provision_error` | `VARCHAR(120)` | `NULL` | Code d'erreur technique non sensible en cas d'échec |
| `first_name`, `last_name` | `VARCHAR(80)` | `NOT NULL DEFAULT ''` | Prénom et nom |
| `display_name` | `VARCHAR(120)` | `NOT NULL` | Nom affiché |
| `avatar_filename` | `VARCHAR(120)` | `NULL` | Nom de fichier UUID (avatar stocké dans `/data/avatars`) |
| `bio` | `VARCHAR(500)` | `NULL` | Description facultative |
| `birth_date` | `DATE` | `NULL` | Date d'anniversaire facultative |
| `privacy_preferences` | `JSONB` | `NOT NULL` | `show_birth_date`, `show_bio`, `visible_to_guests` |
| `role` | `VARCHAR(20)` | `NOT NULL`, `CHECK (role IN ('owner','admin','member','guest'))` | Rôle d'administration du foyer |
| `status` | `VARCHAR(20)` | `NOT NULL`, `CHECK (status IN ('active','suspended','removed'))` | État du compte |
| `mfa_enabled` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` | Double authentification TOTP active |
| `mfa_secret_encrypted` | `TEXT` | `NULL` | Secret TOTP chiffré au repos avec Fernet (`MFA_ENCRYPTION_KEY`) |
| `mfa_recovery_hashes` | `JSONB` | `NOT NULL DEFAULT '[]'` | Empreintes SHA-256 des codes de secours à usage unique |
| `failed_login_attempts` | `INTEGER` | `NOT NULL DEFAULT 0` | Compteur d'échecs consécutifs |
| `locked_until` | `TIMESTAMPTZ` | `NULL` | Verrouillage temporaire anti-force brute |
| `e2ee_backup_hint` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` | Simple indicateur UX déclaratif (ne remplace pas l'état crypto réel côté client) |
| `joined_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Date d'entrée dans le foyer |
| `suspended_at` | `TIMESTAMPTZ` | `NULL` | Date de suspension éventuelle |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Dernière modification |

**Index** :
- Index uniques sur `username` et `matrix_user_id`
- Index sur `(status, role)` pour les vérifications RBAC et la protection du dernier `owner`.

---

### 3.2 `invitations`
Gère le cycle de vie des invitations familiales à usage unique.

| Colonne | Type PostgreSQL | Contraintes | Description |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PRIMARY KEY`, défaut `gen_random_uuid()` | Identifiant d'invitation |
| `token_hash` | `CHAR(64)` | `UNIQUE NOT NULL` | Empreinte **SHA-256 hexadécimale** du jeton aléatoire de 256 bits. Le jeton brut n'est **jamais** stocké. |
| `intended_role` | `VARCHAR(20)` | `NOT NULL`, `CHECK (intended_role IN ('admin','member','guest'))` | Rôle attribué à l'acceptation (jamais `owner` via lien) |
| `recipient_label` | `VARCHAR(120)` | `NOT NULL` | Note lisible pour l'admin (ex. « Oncle Paul ») |
| `status` | `VARCHAR(20)` | `NOT NULL`, `CHECK (status IN ('pending','consumed','revoked','expired'))` | Statut du cycle de vie |
| `created_by_id` | `UUID` | `NOT NULL REFERENCES family_members(id)` | Administrateur émetteur |
| `accepted_by_id` | `UUID` | `NULL REFERENCES family_members(id)` | Membre créé lors de la consommation |
| `expires_at` | `TIMESTAMPTZ` | `NOT NULL` | Date limite de validité (ex. +72 h ou +7 j) |
| `consumed_at` | `TIMESTAMPTZ` | `NULL` | Date exacte d'utilisation |
| `revoked_at` | `TIMESTAMPTZ` | `NULL` | Date de révocation manuelle |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Date de création |

**Règles d'intégrité** :
- `CHECK (expires_at > created_at)`
- Lors de l'acceptation, la mise à jour utilise un verrouillage transactionnel (`SELECT ... FOR UPDATE`) afin d'empêcher toute double consommation concurrente (*race condition*).

---

### 3.3 `user_sessions`, `password_reset_tokens`, `login_attempts`, `module_permissions`
- **`user_sessions`** : sessions opaques Lienor (`session_type`: `full` ou `mfa_challenge`). Seul le `token_hash` SHA-256 est persisté. Supporte `expires_at`, `revoked_at`, `revoke_reason`, `device_name`, `user_agent_summary` et l'association optionnelle `matrix_device_id`.
- **`password_reset_tokens`** : jetons de réinitialisation à usage unique émis par un administrateur (`token_hash` SHA-256, `expires_at`, `used_at`). Leur consommation révoque immédiatement toutes les sessions actives du membre.
- **`login_attempts`** : journal minimal anti-force brute (`identifier`, `client_key` = SHA-256 de l'IP, `succeeded`, `created_at`). Aucune IP brute n'est stockée.
- **`module_permissions`** : surcharges par rôle `(role, module, action)` → `allowed` complétant le catalogue par défaut (`DEFAULT_ROLE_PERMISSIONS`) pour permettre l'extension vers les futurs modules familiaux sans modifier la structure.

---

### 3.4 `audit_logs`
Journal append-only des actions administratives du foyer (sans aucune donnée sensible).

| Colonne | Type PostgreSQL | Contraintes | Description |
| :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | `PRIMARY KEY` | Identifiant séquentiel chronologique |
| `event_type` | `VARCHAR(64)` | `NOT NULL` | Code événement normalisé |
| `actor_id` | `UUID` | `NULL REFERENCES family_members(id)` | Auteur de l'action (`NULL` si bootstrap initial CLI) |
| `target_member_id` | `UUID` | `NULL REFERENCES family_members(id)` | Membre concerné |
| `target_invitation_id` | `UUID` | `NULL REFERENCES invitations(id)` | Invitation concernée |
| `request_id` | `VARCHAR(64)` | `NULL` | Corrélation technique avec les logs HTTP |
| `metadata` | `JSONB` | `NOT NULL DEFAULT '{}'::jsonb` | Métadonnées minimales (ex. ancien/nouveau rôle) — **jamais** de token, mot de passe ou IP brute |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Horodatage UTC |

**Types d'événements** :
- `OWNER_BOOTSTRAPPED`, `INVITATION_CREATED`, `INVITATION_REVOKED`, `INVITATION_ACCEPTED`
- `MEMBER_ROLE_CHANGED`, `MEMBER_SUSPENDED`, `MEMBER_REACTIVATED`, `MEMBER_REMOVED`
- `PASSWORD_RESET_ISSUED`, `PASSWORD_RESET_COMPLETED`
- `MFA_ENABLED`, `MFA_DISABLED`, `MFA_RECOVERY_CODE_USED`
- `MATRIX_IDENTITY_PROVISIONED`, `DEVICE_SESSION_REVOKED`, `MATRIX_DEVICE_REVOKED`, `OTHER_DEVICES_REVOKED`, `ADMIN_DEVICES_REVOKED`
- `SETTINGS_UPDATED`, `PERMISSION_UPDATED`

**Index** : `created_at DESC`, `event_type`, `actor_id`.

---

### 3.5 `app_settings`
Paramètres globaux simples du foyer (clé-valeur typé).

| Colonne | Type PostgreSQL | Contraintes | Description |
| :--- | :--- | :--- | :--- |
| `key` | `VARCHAR(80)` | `PRIMARY KEY` | Nom du paramètre |
| `value` | `JSONB` | `NOT NULL` | Valeur JSON validée par Pydantic |
| `updated_by_id` | `UUID` | `NULL REFERENCES family_members(id)` | Dernier modificateur |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Horodatage |

Clés initiales : `family_name`, `default_invitation_ttl_hours`, `allow_guest_directory`.

---

## 4. Stratégie de migrations et d'évolution

- **Outil** : **Alembic** intégré dans `backend/alembic/` (gérant uniquement `lienor_app`).
  - `0001_initial_schema` : socle initial (`family_members`, `invitations`, `audit_logs`, `app_settings`).
  - `0002_auth_family_space` : authentification Lienor, rôle `guest`, profils, MFA optionnelle, sessions, réinitialisation, rate limiting, permissions modulaires.
  - `0003_push_notifications` : préférences et abonnements Web Push.
  - `0004_modular_family_platform` : tables des modules famille, albums, calendrier et organisation.
  - **Attention** : la migration `0002` ajoute `password_hash` avec un default temporaire ; sur une base déjà peuplée en `0001`, son traitement des hash existants doit être vérifié avant tout `upgrade` réel.
- **Synapse** : gère ses propres migrations de schéma `synapse_db` automatiquement au démarrage du conteneur lors des mises à jour d'image.
- **Politique de mise à jour** :
  1. Toujours exécuter une sauvegarde `pg_dump` **avant** une migration Alembic ou une montée de version majeure de Synapse.
  2. Ne jamais exécuter `Base.metadata.create_all()` en production.
  3. Utiliser des scripts SQL/Alembic réversibles (`upgrade` / `downgrade`) lorsque possible.

---

## 5. Politique de rétention et minimisation des données

- **Invitations expirées/révoquées** : conservation du `token_hash` possible pour l'audit ; purge planifiée optionnelle après 1 an.
- **Tentatives de connexion (`login_attempts`)** : seules les empreintes SHA-256 des IP sont conservées ; purge possible après 30 jours.
- **Audit logs** : rétention configurable (ex. 12 à 24 mois) suffisante pour un contexte familial.
- **Messages & médias** : conservés dans `synapse_db` et `media_store` jusqu'à suppression/purge.
- **Bootstrap du premier compte `owner`** : réalisé **une seule fois** via `python -m app.cli bootstrap-owner` sur le serveur Debian (jamais via une route HTTP publique).
