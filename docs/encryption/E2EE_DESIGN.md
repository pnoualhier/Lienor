# Lienor — Conception du Chiffrement de Bout en Bout (E2EE)

> **Statut** : implémenté et partiellement validé en laboratoire isolé (Synapse 1.140.0, SDK Rust Crypto et Chromium) pour les échanges Alice/Bob, les médias, la sauvegarde des clés et des parcours antérieurs de récupération/SAS. Les tests Playwright/Chromium du dépôt sont exécutés avec API mockée pour les routes ; les validations sur appareils physiques et le déploiement Debian de production restent à exécuter. La limite d’ACL média MSC3916 demeure explicite.
> **Moteur cryptographique** : `matrix-js-sdk` (v45.x) + `@matrix-org/matrix-sdk-crypto-wasm` (`vodozemac`, Rust)
> **Règle absolue** : Aucune cryptographie propriétaire. Aucun accès serveur aux clés privées de déchiffrement ni à la clé de récupération.

---

## 1. Architecture cryptographique

Lienor s'appuie intégralement sur les protocoles cryptographiques standardisés de Matrix, implémentés dans la bibliothèque Rust auditée **`vodozemac`** compilée en WebAssembly :

| Couche | Protocole / Algorithme standard | Rôle dans Lienor | Où vivent les clés privées |
| :--- | :--- | :--- | :--- |
| **Canaux 1:1 (échange de clés)** | **Olm** (Double Ratchet, Curve25519 + Ed25519 + AES-256-CBC / HMAC-SHA-256) | Chiffre les messages `to_device` entre deux appareils (ex. partage des clés de session de salon) | Exclusivement dans `IndexedDB` (sur chaque appareil) |
| **Salons (messages & événements)** | **Megolm** (`m.megolm.v1.aes-sha2`) | Chiffre les événements de salon de manière efficace pour tous les appareils membres | Exclusivement dans `IndexedDB` (+ copie **chiffrée** dans SSSS Key Backup) |
| **Identité utilisateur & appareils** | **Cross-Signing** (3 paires Ed25519 : *Master*, *Self-Signing*, *User-Signing*) | Permet de signer ses propres appareils et ceux des autres membres familiaux sans revérifier chaque appareil individuellement | Clés privées en mémoire/IndexedDB lors de la session, sauvegardées **chiffrées** dans SSSS |
| **Sauvegarde secrète serveur** | **SSSS** (*Secure Secret Storage & Sharing*, AES-256-CTR + HMAC-SHA-256 + dérivation HKDF) | Stocke les clés privées de Cross-Signing et la clé de sauvegarde Megolm sous forme de blobs opaques dans `account_data` sur Synapse | La **Recovery Key** (256 bits) n'est **jamais** envoyée au serveur |
| **Pièces jointes & vignettes** | **`EncryptedFile`** (`AES-256-CTR` + hash `SHA-256`) | Chiffre chaque fichier et sa vignette localement avant upload vers Synapse ; la clé AES et l'IV circulent uniquement dans l'événement `m.room.encrypted` | Événement E2EE uniquement |

### Ce que le serveur Synapse stocke réellement
- **Clés publiques** d'identité et d'appareils (`device_keys`, `one_time_keys`, `fallback_keys`, clés publiques Cross-Signing).
- **Messages chiffrés** (`m.room.encrypted`).
- **Blobs chiffrés de sauvegarde** (`m.megolm_backup.v1.curve25519-aes-sha2` et secrets SSSS dans `account_data`), mathématiquement indéchiffrables sans la **Recovery Key** du client.
- **Blobs médias chiffrés** (`media_store`), indéchiffrables sans la clé AES contenue dans l'événement chiffré.

---

## 2. Création des salons chiffrés dès la naissance

La politique Lienor interdit la création de salons non chiffrés :
1. **Côté Frontend (`src/matrix/`)** : Toute création de salon (direct ou groupe) injecte obligatoirement dans `initial_state` :
   ```json
   {
     "type": "m.room.encryption",
     "state_key": "",
     "content": {
       "algorithm": "m.megolm.v1.aes-sha2",
       "rotation_period_ms": 604800000,
       "rotation_period_msgs": 100
     }
   }
   ```
   *(Rotation automatique de la session Megolm tous les 7 jours ou 100 messages.)*
2. **Côté Serveur (Synapse)** : Double sécurité via `homeserver.yaml` :
   ```yaml
   encryption_enabled_by_default_for_room_type: all
   ```
3. **Verrou anti-régression** : Un événement `m.room.encryption` est **irréversible** dans Matrix (un salon chiffré ne peut jamais repasser en clair). L'interface signale clairement et refuse d'envoyer un message si un salon est détecté sans état de chiffrement (anomalie grave).
4. **Messages à destination d'appareils non vérifiés** : En mode familial, le défaut recommandé est de chiffrer pour tous les appareils légitimes de l'utilisateur tout en affichant un **indicateur visuel de confiance** (vérifié / non vérifié / signature modifiée). Le blocage strict des appareils non vérifiés (`error_on_unverified_users`) peut être laissé en option avancée car il bloque facilement les grands-parents changeant de téléphone avant d'avoir vérifié leur appareil.

---

## 3. Persistance des clés cryptographiques avec IndexedDB

### Stockage utilisé
Lors de l'appel à `await matrixClient.initRustCrypto({ useIndexedDB: true, cryptoDatabasePrefix: 'lienor-crypto' })`, le moteur Rust crée une base `IndexedDB` dédiée sur l'origine HTTPS de la PWA. Cette base contient :
- Les clés privées Olm de l'appareil courant.
- Les sessions Olm actives avec les autres appareils.
- Les clés de session Megolm entrantes et sortantes.
- Les clés privées de Cross-Signing (si l'appareil a été bootstrappé/déverrouillé).
- Le cache des listes d'appareils et des vérifications.

### Risques IndexedDB identifiés et mitigations

| Risque | Causes | Gravité | Mitigation architecturale |
| :--- | :--- | :--- | :--- |
| **Corruption multi-onglets** | Deux onglets ouvrent simultanément `IndexeddbCryptoStore` | **Critique** | Verrou exclusif `navigator.locks` (`lienor-matrix-crypto`) + repli `BroadcastChannel`. Un seul onglet actif par navigateur. |
| **Corruption par Service Worker** | Le SW tente d'ouvrir le store crypto lors d'un événement `push` | **Critique** | Interdiction absolue d'importer/initialiser `matrix-sdk-crypto-wasm` dans le Service Worker. Push opaque V1. |
| **Éviction de stockage (iOS / pression disque)** | Inactivité prolongée d'une PWA iOS ou stockage téléphone plein | **Élevé** | Appel à `navigator.storage.persist()` + **Sauvegarde SSSS + Key Backup obligatoire** dès la première connexion. |
| **Effacement des données navigateur** | L'utilisateur clique « Effacer l'historique / données de site » | **Élevé** | Avertissement explicite dans les paramètres + récupération via **Recovery Key** ou vérification par un autre appareil. |
| **Changement de domaine / origine** | Passage de `app.a.tld` à `app.b.tld` | **Élevé** | `IndexedDB` est strictement lié à l'origine (protocole + hôte + port). Le nom de domaine final doit être figé avant l'ouverture à la famille. |
| **Navigation privée / incognito** | IndexedDB effacé à la fermeture de la fenêtre | **Moyen** | Détection indicative si possible + recommandation d'installer la PWA en mode normal. |
| **Incompatibilité de schéma WASM lors d'une mise à jour** | Saut majeur de `matrix-sdk-crypto-wasm` | **Moyen** | Tester systématiquement les montées de version de `matrix-js-sdk` sur une session existante avant déploiement ; sauvegardes SSSS actives. |

### Correctifs de confidentialité du cache applicatif

- `src/matrix/offlineStore.ts` est passé en version 2 : les instantanés de timeline ne
  conservent plus `media`, donc ni clés/IV/hash `EncryptedFile` ni URL de média. Les
  timelines de version 1, susceptibles de contenir ces métadonnées, sont effacés une fois
  lors de la migration ; la synchronisation Matrix les reconstruit.
- `src/services/albumCrypto.ts` est passé en version 2 : les clés brutes d’albums sont
  indexées par `(ownerId, albumId)` et les anciennes entrées non scopées sont écartées.
  Ces clés restent des données locales extractibles sur l’appareil, pas des `CryptoKey`
  non extractibles.
- Les timelines déchiffrés restent donc en clair dans IndexedDB sur l’appareil de confiance.
  La déconnexion et la révocation ne peuvent pas recaller des copies déjà exportées ou
  déchiffrées hors du contrôle du navigateur.

### Interdiction explicite
- **Ne jamais** exporter manuellement les clés privées IndexedDB vers le backend FastAPI ou dans `localStorage`.
- **Ne jamais** vider `IndexedDB` automatiquement au simple rechargement ou en cas d'erreur réseau temporaire (uniquement lors d'une déconnexion explicite après avertissement si la sauvegarde SSSS n'est pas active).

---

## 4. Gestion des identités et des appareils

1. **Identité utilisateur** : Représentée par `user_id` Matrix (`@prenom:domaine`) et ancrée cryptographiquement par la **Master Key** de Cross-Signing.
2. **Appareils (`device_id`)** : Chaque installation de la PWA sur un navigateur/téléphone distinct crée un `device_id` unique et sa propre paire de clés Olm.
   - **Nommage lisible** : À la connexion, Lienor attribue ou propose un nom d'affichage d'appareil compréhensible (ex. « iPhone de Marie », « PC portable Salon ») au lieu d'un identifiant technique opaque.
3. **État de confiance d'un appareil** :
   - **Vérifié** : signé par la *Self-Signing Key* de son propriétaire (si l'utilisateur est lui-même vérifié ou si l'appareil est le nôtre).
   - **Non vérifié** : nouvel appareil pas encore validé (bandeau d'alerte discret mais clair invitant à vérifier).
   - **Modifié / Suspect** : l'identité Cross-Signing d'un membre a changé (ex. réinitialisation totale de ses clés) → bandeau d'alerte rouge très visible demandant une nouvelle vérification hors bande.
4. **Hygiène des appareils** : Un écran « Mes appareils » permet de consulter la liste de ses sessions actives, voir leur statut de vérification et leur dernière activité, et révoquer un ancien appareil perdu ou vendu (suppression Synapse + confirmation mot de passe via UIA *User-Interactive Authentication*).

---

## 5. Procédure de vérification des appareils (Cross-Signing + SAS)

```mermaid
sequenceDiagram
    actor A as Appareil A (Déjà vérifié)
    participant SYN as Matrix Synapse (relais to_device)
    actor B as Appareil B (Nouvel appareil)

    B->>SYN: Demande de vérification (m.key.verification.request)
    SYN-->>A: Relais demande
    A->>B: Accepte & propose méthode SAS (emoji)
    Note over A,B: Échange Diffie-Hellman éphémère (HKDF -> 7 emojis)
    A->>A: Affiche 7 emojis (ex. 🦊 🎈 🔑 🍎 🚂 🌙 🎸)
    B->>B: Affiche 7 emojis
    Note over A,B: L'utilisateur compare visuellement (ou en direct/téléphone pour vérifier un proche)
    A->>B: Confirmation "Les emojis correspondent" + envoi m.key.verification.mac
    B->>A: Confirmation "Les emojis correspondent" + envoi m.key.verification.mac
    A->>SYN: Signe l'appareil B avec la Self-Signing Key (Cross-Signing)
    B->>SYN: Restaure les clés de session via SSSS / partage secret sécurisé
```

### Deux cas d'usage familiaux documentés
1. **Auto-vérification (même membre, 2 appareils)** : Quand Alice installe Lienor sur sa tablette en plus de son téléphone, elle lance la vérification SAS depuis le téléphone, compare les 7 emojis affichés côte à côte, et valide. La tablette obtient automatiquement l'accès au Cross-Signing et à la sauvegarde des clés (pas besoin de retaper la Recovery Key !).
2. **Vérification d'un autre membre familial** : Alice et Bob comparent les 7 emojis en face à face ou lors d'un appel téléphonique classique. Une fois validé, la *User-Signing Key* d'Alice signe la *Master Key* de Bob : tous les appareils futurs vérifiés par Bob seront automatiquement de confiance pour Alice.

---

## 6. Procédure d'onboarding et de récupération des clés (SSSS + Key Backup)

### A. Initialisation à la toute première connexion (Obligatoire)
1. Après la création du compte sur invitation et la première connexion, la PWA appelle `initRustCrypto()`.
2. L'assistant guide l'utilisateur en 3 écrans simples :
   - **Écran 1 (Pédagogique)** : Explication courte en français simple : *« Vos messages sont chiffrés. Le serveur ne peut pas les lire. Gardez précieusement votre clé de récupération pour retrouver vos souvenirs si vous perdez votre téléphone. »*
   - **Écran 2 (Activation)** : `bootstrapCrossSigning()` + `bootstrapSecretStorage()` + création du `KeyBackup` Megolm v1 côté serveur (toutes les clés privées sont chiffrées **localement** avant d'être déposées sur Synapse).
   - **Écran 3 (Sauvegarde)** : Affichage de la **Clé de récupération** (Recovery Key officielle Matrix format base58), avec bouton « Copier », bouton « Télécharger le fichier `.txt` », et case de confirmation explicite (« J'ai sauvegardé ma clé en lieu sûr — ex. gestionnaire de mots de passe ou coffre papier familial »).

> **Note importante** : La clé générée aléatoirement par le SDK (Recovery Key haute entropie) est **fortement recommandée** plutôt qu'une simple phrase secrète faible choisie par l'utilisateur.

### B. Récupération après perte d'appareil ou purge iOS (Scénario nominal)
1. **Cas 1 — L'utilisateur possède encore un autre appareil vérifié** :
   - Il se connecte sur le nouvel appareil.
   - Il clique « Vérifier avec un autre appareil » (procédure SAS emoji).
   - Dès la validation, le nouvel appareil reçoit les secrets SSSS et déchiffre automatiquement tout l'historique depuis le `KeyBackup` serveur.
2. **Cas 2 — L'utilisateur n'a plus aucun appareil vérifié (ou purge IndexedDB unique)** :
   - Il se connecte sur le nouvel appareil.
   - Il choisit « Restaurer avec ma clé de récupération ».
   - Il saisit (ou importe) sa **Recovery Key** → la clé est traitée **localement** dans WASM (jamais envoyée au serveur) → le client vérifie le MAC SSSS, restaure ses clés de Cross-Signing et télécharge/déchiffre les clés Megolm depuis Synapse.
   - **Résultat** : 100 % de l'historique chiffré est retrouvé, sans intervention de l'administrateur.

### C. Scénario de dernier recours — Perte totale (tous appareils + Recovery Key perdus)
- **Réalité cryptographique** : Ni l'administrateur Debian ni personne d'autre ne peut récupérer les anciens messages chiffrés.
- **Procédure de réinitialisation propre (`Reset Identity`)** :
  1. L'utilisateur confirme explicitement (double confirmation) qu'il accepte la perte irréversible de l'accès à son ancien historique.
  2. Le client génère une nouvelle identité Cross-Signing + une nouvelle sauvegarde SSSS + une nouvelle Recovery Key.
  3. Les autres membres familiaux voient un bandeau d'alerte indiquant que la clé d'identité du membre a changé et sont invités à le revérifier (SAS emoji).
  4. Les **nouveaux** messages redeviennent chiffrés normalement.

---

## 7. Cycle de vie des clés et déconnexion

- **Déconnexion volontaire** : Avant de fermer la session et de purger l'`IndexedDB` local (`lienor-crypto-*` et `lienor-matrix-session`), la PWA vérifie que la sauvegarde des clés (`KeyBackup`) est active. Si elle ne l’est pas, un avertissement inline bloque la suppression jusqu’à confirmation explicite.
- **Rotation des clés de salon (Megolm)** : Automatique tous les 7 jours / 100 messages, et **immédiate** à chaque départ ou expulsion d'un membre du salon (assurant la confidentialité persistante vers l'avant pour les futurs messages).
- **Médias chiffrés** : Une clé AES-256-CTR unique est générée par fichier uploadé (aucune réutilisation de clé ou d'IV).

---

## 8. Implémentation effective (Prompt 3) et validation

### Versions épinglées installées
- **`matrix-js-sdk`** : `45.4.0`
- **`@matrix-org/matrix-sdk-crypto-wasm`** : `19.3.1` (`vodozemac`, fichier WASM `~4,7 Mo` pris en charge par Vite/Workbox avec `maximumFileSizeToCacheInBytes: 10 MiB`)

### Cartographie des modules
| Fichier | Rôle |
| :--- | :--- |
| `src/matrix/types.ts` | Types de session, appareils, messages, médias chiffrés, états de vérification |
| `src/matrix/tabLock.ts` | Verrou exclusif mono-onglet (`navigator.locks` + repli `BroadcastChannel`) |
| `src/matrix/sessionStore.ts` | Persistance dédiée de la session Matrix dans `IndexedDB` (`lienor-matrix-session`) et purge sélective au logout |
| `src/matrix/encryptedMedia.ts` | Chiffrement/déchiffrement client `EncryptedFile` v2 (`AES-256-CTR` + `SHA-256` via WebCrypto) et téléchargement authentifié MSC3916 |
| `src/matrix/matrixManager.ts` | Instance singleton `MatrixClient`, `initRustCrypto({ useIndexedDB: true })`, Cross-Signing, SSSS, Key Backup, vérification SAS, appareils |
| `src/matrix/messagingService.ts` | Création de salons chiffrés (`m.room.encryption` obligatoire), garde-fou bloquant tout envoi en clair, réponses, éditions, suppressions, réactions, épingles, pagination, accusés de lecture |
| `src/store/MatrixContext.tsx` | Synchronisation temps réel React des événements Matrix et de la vérification SAS |
| `src/components/messaging/*` | Onboarding/récupération SSSS, modale SAS emojis, création de conversation, bulles/médias déchiffrés, composeur verrouillé si non chiffré, tiroir de gestion de groupe |
| `src/pages/MessagingPage.tsx` | Espace de messagerie responsive mobile-first avec recherche locale dans les messages déchiffrés |
| `deploy/scripts/verify-e2ee.py` | Contrôles serveur d’isolation partiels ; ne valide pas Rust Crypto, SAS, SSSS ou MSC3916 |
| `deploy/scripts/verify-e2ee-integration.ts` | Scénario Bun reproductible avec vrais clients Rust Crypto : Alice/Bob, événements bruts, Eve et médias |

### Résultats réellement exécutés — laboratoire isolé

Les tests suivants ont été exécutés contre Synapse `1.140.0` et PostgreSQL `17`, avec des comptes et volumes propres au laboratoire :

- **Alice/Bob/Eve avec deux clients Rust Crypto** : salon privé chiffré, messages dans les deux sens, déchiffrement effectif, événements bruts `m.room.encrypted` sans clair, refus de join/lecture pour Eve.
- **Médias** : image, document et audio chiffrés avec `EncryptedFile v2`, téléchargement authentifié, déchiffrement octet par octet, refus d’un ciphertext altéré, identifiants média modifiés refusés (`404`) et réutilisation d’une URL avec un jeton révoqué refusée. Le test d’injection d’un média en clair dans un salon chiffré est bloqué par le correctif fail-closed.
- **Multi-appareils et récupération** : nouveau appareil sans Recovery Key incapable de déchiffrer l’historique, mauvaise Recovery Key refusée, bonne Recovery Key restaurant `1/1` session, ancien message redevenu lisible. La révocation du deuxième appareil invalide son jeton (`401`) mais n’efface pas le clair déjà déchiffré en mémoire.
- **SAS** : auto-vérification entre deux appareils et vérification croisée entre deux comptes distincts ; emojis/nombres identiques, état `Done`, puis confiance Cross-Signing vérifiée après propagation.
- **Chromium avec IndexedDB** : restauration de session après rechargement, persistance des clés, absence du jeton Matrix dans `localStorage`, sauvegarde/restauration via `matrixManager.ts` et révocation. Ce sont des contextes Chromium isolés, pas des téléphones physiques.
- **État asynchrone du backup** : les tests unitaires couvrent `not_configured`, `unknown`, `pending`, `confirmed` et `failed`; une séquence Synapse/SDK réelle est passée de `not_configured` à `pending`, puis `confirmed`, avec événement `sessionsRemaining=0` et absence de faux état confirmé.
- **Playwright du dépôt** : 9 tests Chromium exécutés avec succès. Six tests de routes utilisent une API mockée ; trois tests exercent les migrations IndexedDB réelles. Ils ne valident pas un backend/Matrix réel.

### Commandes reproductibles

Préparer trois comptes de test sur une instance Synapse isolée, puis :

```bash
# Contrôles serveur uniquement — résultat volontairement partiel
MATRIX_URL=http://127.0.0.1:18008 \
TEST_USER_A=alice TEST_PASS_A=... TEST_USER_B=bob TEST_PASS_B=... \
TEST_USER_C=eve TEST_PASS_C=... \
python3 deploy/scripts/verify-e2ee.py

# Vrai scénario client avec matrix-js-sdk et Rust Crypto
MATRIX_URL=http://127.0.0.1:18008 \
TEST_USER_A=alice TEST_PASS_A=... TEST_USER_B=bob TEST_PASS_B=... \
TEST_USER_C=eve TEST_PASS_C=... \
bun deploy/scripts/verify-e2ee-integration.ts
```

Le second script ne valide pas SAS/SSSS, la restauration, les appareils physiques ou le rendu React. `ALLOW_PLAINTEXT_INJECTION=1` est réservé au laboratoire et ne doit jamais être utilisé sur un serveur de production.

### Limites et validations restant à exécuter

- Le endpoint MSC3916 exige un jeton, mais Synapse ne contrôle pas l’appartenance au salon : un utilisateur authentifié connaissant le `mxc` peut télécharger le ciphertext. Le clair nécessite les métadonnées `EncryptedFile` dans l’événement chiffré ; ne pas revendiquer une ACL média par salon.
- Le téléversement des clés de sauvegarde est asynchrone (délai SDK jusqu’à environ 10 secondes). L’interface distingue désormais `non configurée`, `inconnu`, `en cours`, `confirmée` et `en échec`; `KeyBackupStatus(true)` seul ne suffit plus à annoncer une confirmation. Attendre la fin du téléversement avant une restauration ou une déconnexion.
- Tester sur deux appareils physiques Android/iOS : SAS, perte/révocation, changement de mot de passe, reconnexion réseau, messages vocaux et médias interrompues.
- Les 9 tests Playwright du dépôt sont exécutés, mais six routes sont mockées et trois tests IndexedDB ne couvrent pas le parcours React de la modale SAS. Le parcours SAS et les appareils physiques restent à valider.
- Valider le déploiement Debian réel, TLS/Caddy, les migrations et les sauvegardes/restaurations PostgreSQL. Aucun de ces tests de production n’est déclaré ici.

