# Lienor — Modèle de Sécurité et Gestion des Permissions

> **Statut** : V1 partiellement implémentée — pré-validation technique partie 1/2.
> Les mesures ci-dessous décrivent le modèle et le code existant ; elles ne constituent pas
> une validation sur PostgreSQL/Synapse, les navigateurs, les appareils ou les sauvegardes réelles.

---

## 1. Principes de sécurité non négociables

1. **Zero-knowledge contenu côté serveur** : Le serveur (Debian, Caddy, FastAPI, Synapse, PostgreSQL, Sygnal) ne reçoit **jamais** les clés privées de déchiffrement des conversations ni la clé de récupération SSSS en clair.
2. **Zéro cryptographie propriétaire** : 100 % des primitives E2EE reposent sur les standards Matrix (Olm/Megolm, Cross-Signing Ed25519, SSSS AES-256-CTR/HMAC-SHA-256, médias `EncryptedFile`) via `@matrix-org/matrix-sdk-crypto-wasm` (`vodozemac`).
3. **Zéro fuite de secrets dans les journaux** : Mots de passe, `access_token`, jetons d'invitation en clair, clés VAPID privées, mots de passe PostgreSQL et clés de signature Synapse ne doivent **jamais** apparaître dans les logs applicatifs, les logs proxy, les traces d'erreurs ou la console navigateur.
4. **Chiffrement dès la création** : tout salon est créé avec `m.room.encryption` dans `initial_state` ;
   la configuration Synapse correspondante doit être vérifiée sur une instance réelle.
5. **Surface d'attaque minimale** : application fermée par invitations ; fédération, inscription publique,
   invités et médias authentifiés (MSC3916) restent à vérifier sur Synapse/Caddy réels.

---

## 2. Frontières de confiance et modèle de menace (STRIDE synthétique)

### Acteurs considérés
- **Membre familial légitime** (authentifié, peut posséder plusieurs appareils).
- **Propriétaire / Administrateur du foyer** (gère les invitations, les rôles et le serveur Debian).
- **Attaquant externe** (sans invitation, tente l'accès réseau, le scan, le vol de médias, la force brute).
- **Fournisseurs push tiers** (Apple APNs, Google FCM, Mozilla Autopush).
- **Compromission serveur passive** (accès en lecture seule aux bases PostgreSQL ou aux sauvegardes médias).

### Matrice des menaces principales et mesures d'atténuation

| Menace | Cible | Impact | Mesure d'atténuation prévue |
| :--- | :--- | :--- | :--- |
| **Usurpation / Inscription non autorisée** | Synapse / FastAPI | Critique | `enable_registration: false`, `allow_guest_access: false`, jetons d'invitation CSPRNG (256 bits) stockés **hachés en SHA-256**, usage unique, expiration courte (ex. 72 h ou 7 jours), rate-limiting strict |
| **Exposition de contenu en base / sauvegardes** | PostgreSQL / `media_store` | Critique | E2EE obligatoire dès la création (`m.room.encryption`) + chiffrement client des pièces jointes + chiffrement au repos des sauvegardes hors site (`age` / `restic`) |
| **Fuite de secrets dans les logs** | FastAPI / Caddy / Frontend | Élevé | Filtre structuré JSON de masquage (clés `password`, `authorization`, `token`, `cookie`, `secret`, `recovery`), absence de `body` logging, masquage de `Authorization` dans Caddy, interdiction de passer des tokens dans les query strings (utiliser `POST` body ou en-tête `Authorization`) |
| **Accès non autorisé aux médias** | Synapse media | Élevé | `enable_authenticated_media: true` (MSC3916) + blobs chiffrés côté client (même un attaquant obtenant l'URL `mxc://` ne peut ni télécharger ni déchiffrer) |
| **Attaque MITM / Substitution de clés publiques** | Réseau / Synapse compromis | Élevé | TLS 1.2/1.3 strict + HSTS + **Cross-Signing** + **Vérification manuelle des appareils par SAS (emoji)** entre membres familiaux |
| **Vol de session via XSS** | PWA Frontend | Critique | Content Security Policy (CSP) stricte sans `unsafe-inline` pour les scripts, absence d'injection HTML brute, audit des dépendances npm, en-têtes `X-Content-Type-Options`, `Referrer-Policy: no-referrer`, `Frame-Ancestors: 'none'` |
| **Corruption de clés par concurrence** | IndexedDB | Élevé | Verrou exclusif mono-onglet (`navigator.locks`) et aucun accès `IndexeddbCryptoStore` depuis le Service Worker |
| **Fuite via notifications push** | APNs / FCM / Autopush | Moyen | Payload Sygnal `event_id_only` + texte générique opaque (ni expéditeur, ni sujet, ni extrait) |
| **Accès direct à l'API Admin Synapse** | `/_synapse/admin/*` | Critique | Route explicitement bloquée (HTTP 403/404) dans Caddy/Nginx ; joignable uniquement sur le réseau Docker interne par FastAPI |
| **Brute force / Déni de service** | `/api/v1/invitations/*`, `/login` | Moyen | Rate limiting au reverse proxy + rate limiting natif Synapse (`rc_login`) + FastAPI + Fail2ban sur Debian (SSH & proxy) |
| **Suppression / abus par compte compromis** | Salons familiaux | Élevé | Révocation instantanée d'appareil ou désactivation de compte sur Synapse + rotation automatique des clés Megolm à l'expulsion d'un membre |

---

## 3. Gestion des utilisateurs et des identités

### Format d'identité
- **Identifiant Matrix** : `@<identifiant>:<domaine_prive>` (ex. `@alice:lienor.domaine.tld`), en minuscules, immuable une fois créé (conforme à la spécification Matrix).
- **Nom d'affichage familial** : modifiables librement (ex. « Alice », « Papi Jean »).
- **Identifiant interne FastAPI** : UUID v4 lié de manière unique à `matrix_user_id`.

### Cycle de vie d'un compte
1. **Invitation** : Créée par un `owner` ou `admin` via FastAPI. Le lien transmis contient un jeton aléatoire de 256 bits (encodé base64url). **Seul le hash SHA-256** du jeton est stocké en base PostgreSQL.
2. **Validation & acceptation** :
   - Le frontend envoie le jeton dans le **corps JSON d'une requête `POST`** (pour éviter que le jeton n'apparaisse dans les logs d'accès HTTP/proxy liés aux URL `GET`).
   - FastAPI vérifie le hash en comparaison à temps constant (`hmac.compare_digest`), vérifie que le statut est `PENDING` et que `expires_at > now()`.
   - FastAPI crée le compte via l'API Admin interne de Synapse. Le mot de passe en clair transite en TLS/réseau interne pour cette création ; FastAPI stocke uniquement son hash Argon2id pour la session Lienor et ne le journalise pas.
   - Transaction atomique : marquage de l'invitation `CONSUMED`, création du profil `family_members`, écriture de l'événement `INVITATION_ACCEPTED` dans `audit_logs`.
3. **Politique de mot de passe** : Minimum 12 caractères (recommandation : phrase secrète familiale mémorisable ou gestionnaire de mots de passe), vérifié côté client et côté FastAPI avant transmission à Synapse.
4. **Ajout d'un nouvel appareil** : L'utilisateur se connecte sur son nouveau téléphone/PC avec son mot de passe Matrix → un nouveau `device_id` est généré → il doit **vérifier cet appareil** (via un appareil déjà vérifié en SAS/emoji ou via sa clé de récupération SSSS) pour obtenir l'historique E2EE.
5. **Suspension / Départ d'un membre** :
   - Action réservée à `owner` (ou `admin` pour un `member`).
   - FastAPI passe le membre en statut `SUSPENDED` / `REMOVED`, déclenche la désactivation de l'utilisateur dans Synapse (`deactivate: true` ou blocage + révocation des `access_token`), et journalise l'action.
   - Note importante E2EE : les salons où l'utilisateur était présent font automatiquement une rotation des clés Megolm pour tout message **futur** dès qu'il est retiré du salon. Les messages **déjà reçus** avant son départ ne peuvent techniquement pas être retirés de son appareil (limite inhérente à tout chiffrement E2EE).

---

## 4. Modèle de permissions (RBAC Familial + Matrix `power_levels`)

Lienor distingue deux niveaux complémentaires : **les permissions d'administration du foyer** (gérées par FastAPI) et **les permissions dans chaque salon** (gérées nativement par Matrix Synapse).

### 4.1 Rôles applicatifs du foyer (FastAPI)

| Action | `owner` (Fondateur) | `admin` | `member` | `guest` |
| :--- | :---: | :---: | :---: | :---: |
| Modifier son profil & gérer ses propres appareils | Oui | Oui | Oui | Oui |
| Voir l'annuaire familial | Oui | Oui | Oui | Non (configurable) |
| Créer / révoquer une invitation `member` ou `guest` | Oui | Oui | Non | Non |
| Créer une invitation `admin` | Oui | Non | Non | Non |
| Suspendre / réactiver un `member` ou `guest` | Oui | Oui | Non | Non |
| Suspendre / modifier le rôle d'un `admin` ou `owner` | Oui | Non | Non | Non |
| Gérer les appareils d'un autre membre | Oui | Oui | Non | Non |
| Modifier les paramètres familiaux & la matrice de permissions | Oui | Non | Non | Non |
| Consulter le journal d'audit administratif | Oui | Oui | Non | Non |
| Lire les messages privés d'autrui | **Non (impossible, E2EE)** | **Non (impossible, E2EE)** | **Non (impossible, E2EE)** | **Non (impossible, E2EE)** |

*Garde-fous* :
- Il doit toujours exister au moins un compte `owner` actif (interdiction d'auto-suspension et de rétrogradation du dernier `owner`).
- Le propriétaire conserve systématiquement les droits `permissions:read`, `permissions:update` et `roles:assign_admin` pour empêcher tout verrouillage accidentel.
- La table `module_permissions` permet d'étendre le contrôle d'accès aux futurs modules sans modifier la logique d'authentification.

### 4.2 Permissions dans les salons (Matrix `power_levels`)

| Niveau Matrix | Rôle dans le salon | Actions autorisées |
| :---: | :--- | :--- |
| **100** | Créateur / Propriétaire du salon | Modifier nom/avatar, changer les niveaux de pouvoir, promouvoir modérateurs, gérer les paramètres critiques, expulser/bannir |
| **50** | Modérateur du salon | Inviter d'autres membres familiaux, expulser/bannir des membres de niveau < 50, supprimer (redact) des messages inappropriés |
| **0** | Membre standard | Lire, envoyer des messages et pièces jointes chiffrées, réagir, modifier/supprimer ses propres messages |

### 4.3 Règle d'invitation aux salons
- Un salon privé familial est toujours créé avec `preset: "private_chat"` ou `preset: "trusted_private_chat"`, `visibility: "private"`, `join_rule: "invite"`, `history_visibility: "invited"` (recommandé pour ne pas exposer l'historique avant l'invitation, sauf choix explicite `"shared"` du créateur avec avertissement clair).
- Un membre ne peut voir ni rejoindre aucun salon sans y avoir été explicitement invité.

---

## 5. Journalisation sûre, authentification et protection des fichiers

### Authentification Lienor (Prompt 2 / ADR-012)
- **Mots de passe** : hachés avec **Argon2id** (`memory_cost=65536`, `time_cost=3`, `parallelism=2`, longueur minimale 12 caractères), rehachage transparent si les paramètres évoluent.
- **Sessions** : jetons CSPRNG de 256 bits stockés uniquement sous forme de hash **SHA-256** dans `user_sessions` (expiration configurable, révocation unitaire ou globale lors d'un changement de mot de passe / appareil perdu).
- **Double authentification optionnelle (MFA)** : TOTP (`pyotp`), secret chiffré au repos avec **Fernet** (`MFA_ENCRYPTION_KEY`), 8 codes de secours à usage unique stockés hachés SHA-256, défi temporaire `mfa_challenge` distinct d'une session authentifiée et protégé par rate-limiting.
- **Anti-force brute** : comptage des échecs par identifiant et par empreinte SHA-256 d'adresse IP (`login_attempts`), verrouillage temporaire (`429 Too Many Requests`).
- **Liens d'invitation et de réinitialisation** : jetons transmis dans le **fragment d'URL (`#token=...`)** et renvoyés au backend dans le **corps JSON d'une requête `POST`** afin qu'ils n'apparaissent jamais dans les logs HTTP ni les en-têtes `Referer`.
- **Photos de profil (avatars)** : contrôle des *magic bytes* réels (JPEG/PNG/WebP), taille maximale 2 Mo, renommage UUID strict, vérification `Path.resolve()` contre toute traversée de chemin, et accès uniquement authentifié via `/api/v1/profile/avatars/{filename}`.

### Règles de journalisation (FastAPI)
- Format JSON structuré envoyé sur `stdout` (collecté par Docker logging driver avec rotation stricte : ex. `max-size: 10m`, `max-file: 5`).
- Liste noire de champs systématiquement masqués (`"[REDACTED]"`):
  `password`, `new_password`, `current_password`, `access_token`, `refresh_token`, `token`, `invitation_token`, `authorization`, `cookie`, `set-cookie`, `secret`, `api_key`, `vapid_private_key`, `recovery_key`.
- Désactivation du logging des corps de requêtes (`request.body`) dans Uvicorn/FastAPI et Caddy.
- Aucune donnée d'URL contenant des jetons : les opérations de validation d'invitation utilisent `POST /api/v1/invitations/validate` (jeton dans le body JSON).
- Les identifiants de corrélation (`request_id`) sont générés aléatoirement pour tracer une requête sans exposer de donnée sensible.

### Gestion des jetons côté client (PWA)
- Le jeton Bearer de session Lienor est conservé **exclusivement en mémoire React** (jamais dans `localStorage`, `sessionStorage` ni `window.location`).
- L'état de vérification cryptographique des appareils Matrix est effectué côté client (Cross-Signing / SAS) et n'est jamais falsifié ni persisté côté backend Lienor (`verification_state: "client_managed"`).
- En-têtes HTTP de sécurité stricts servis par Caddy sur la PWA :
  - `Strict-Transport-Security: max-age=31536000; includeSubDomains`
  - `Content-Security-Policy` stricte (`default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'` requis pour le chargement WebAssembly de Rust Crypto, `connect-src 'self' wss://<domaine>`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`)
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: no-referrer`
  - `Permissions-Policy` restrictive : `camera=(), microphone=(self), geolocation=(), payment=()` ;
    le microphone est nécessaire aux messages vocaux, la caméra reste désactivée hors appels futurs.

### Gestion des secrets serveur (Debian)
- Fichier `.env` hors dépôt Git (`chmod 600`, propriétaire root/utilisateur de déploiement uniquement).
- `MFA_ENCRYPTION_KEY`, `LIENOR_ADMIN_API_TOKEN`, `SYNAPSE_ADMIN_ACCESS_TOKEN`, clé de signature Synapse (`*.signing.key`) et mots de passe PostgreSQL conservés uniquement dans des fichiers/volumes protégés (`chmod 600`) et inclus dans la sauvegarde chiffrée hors site.
- Rotation documentée en cas de suspicion de compromission.
