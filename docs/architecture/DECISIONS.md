# Lienor — Décisions d'Architecture (ADR)

Ce document recense les décisions techniques structurantes de Lienor, leurs justifications, alternatives écartées, compromis et risques associés.

> **Légende des statuts** :
> - `VALIDÉ` : décision actée avant le Prompt 0.
> - `PROPOSÉ` : recommandation architecturale en attente de validation humaine.

---

## ADR-001 — Matrix Synapse comme moteur de messagerie privé (sans fédération)
- **Statut** : `VALIDÉ` (précisé en `PROPOSÉ` pour la désactivation fédération)
- **Contexte** : Lienor est une messagerie familiale privée sur invitation.
- **Décision** : Utiliser Matrix Synapse auto-hébergé avec fédération désactivée (`federation_domain_whitelist: []`, pas de port 8448 exposé) et inscription publique désactivée (`enable_registration: false`).
- **Alternatives écartées** :
  - Moteur temps réel maison (WebSocket + crypto maison) : risque cryptographique inacceptable et charge de maintenance élevée.
  - XMPP : écosystème PWA + E2EE Rust WASM moins intégré que Matrix.
  - Synapse fédéré : augmente fortement la surface d'attaque et la consommation ressources sans besoin familial.
- **Conséquences & compromis** : Protocole éprouvé et audité ; impossibilité native d'échanger avec des serveurs Matrix externes (souhaitable pour un espace familial fermé).

---

## ADR-002 — Chiffrement E2EE exclusif via `matrix-js-sdk` + Matrix Rust Crypto WASM
- **Statut** : `VALIDÉ`
- **Contexte** : L'ancien moteur crypto JavaScript (`libolm` / legacy crypto) est déprécié au profit du moteur Rust (`vodozemac` / `matrix-sdk-crypto-wasm`).
- **Décision** : Initialiser systématiquement le client avec `matrixClient.initRustCrypto()`, épingler une version compatible de `matrix-js-sdk` (v45.x) sans jamais réintroduire `libolm` ni écrire de cryptographie propriétaire.
- **Alternatives écartées** :
  - Legacy `libolm` JS : fin de vie, moins sûr, vulnérable aux divergences d'implémentation.
  - `matrix-react-sdk` : couplage UI rigide et incompatibilités peer avec React 19.
- **Risques & mitigations** : Complexité de packaging `.wasm` dans Vite et contrainte d'écrivain unique sur IndexedDB → traités par un *spike* technique dédié (Phase 1) et un verrou exclusif multi-onglets (ADR-005).

---

## ADR-003 — Séparation stricte Synapse / FastAPI et source unique d'authentification
- **Statut** : `PROPOSÉ`
- **Contexte** : Deux composants serveur coexistent (Synapse et FastAPI). Un double système de mots de passe créerait des failles de désynchronisation et doublerait le stockage sensible.
- **Décision** :
  - **Synapse** est l'unique autorité des identifiants, mots de passe, sessions (`access_token`), appareils (`device_id`), messages, médias et blobs E2EE.
  - **FastAPI** gère uniquement le métier familial (invitations hachées, rôles applicatifs, journal d'audit administratif, configuration client publique).
  - FastAPI authentifie ses routes `/api/v1/*` en validant le `Bearer access_token` Matrix auprès de Synapse (`whoami`, avec cache TTL court indexé par `SHA-256(token)`).
- **Alternatives écartées** :
  - Base utilisateurs et mots de passe dupliquée dans FastAPI + JWT propre : double risque de fuite, révocation complexe lors de la déconnexion d'un appareil Matrix.
  - Proxy complet de `/_matrix/*` à travers FastAPI : goulot d'étranglement inutiles sur le long-polling `/sync` et risque d'exposition accidentelle des tokens/médias dans les middlewares applicatifs.
- **Conséquences & compromis** : Légère dépendance interne de FastAPI vers Synapse (latence locale Docker < 2 ms), compensée par un cache court et un modèle de sécurité beaucoup plus simple et sûr.

---

## ADR-004 — Isolation de base de données : 2 bases et 2 rôles dans PostgreSQL 17
- **Statut** : `PROPOSÉ`
- **Contexte** : Le projet valide PostgreSQL comme SGBD unique.
- **Décision** : Déployer une instance PostgreSQL 17 unique contenant deux bases distinctes (`synapse_db` et `lienor_app`) avec deux rôles strictement cloisonnés (`synapse_user` et `lienor_user`). FastAPI n'a **aucun** accès direct aux tables de Synapse et réciproquement.
- **Alternatives écartées** :
  - Deux instances PostgreSQL séparées : doublon RAM/IOPS et complexité de sauvegarde inutile pour < 100 utilisateurs.
  - Schéma partagé ou lecture SQL directe des tables Synapse depuis FastAPI : couplage catastrophique aux migrations internes de Synapse.
- **Conséquences & compromis** : Empreinte mémoire réduite et sauvegardes cohérentes ; possibilité de scinder physiquement en deux instances ultérieurement sans changer de code.

---

## ADR-005 — Politique d'écrivain unique IndexedDB (verrou multi-onglets)
- **Statut** : `PROPOSÉ`
- **Contexte** : `matrix-sdk-crypto-wasm` ne supporte pas l'accès concurrent multi-onglets ou tab + Service Worker sur le même `IndexeddbCryptoStore` (risque de corruption définitive des *ratchets* Olm/Megolm).
- **Décision** : Utiliser l'API `navigator.locks` (avec repli `BroadcastChannel`) pour garantir qu'**un seul onglet actif** instancie le moteur crypto Rust. Tout onglet secondaire affiche un écran « Session active dans un autre onglet » avec possibilité de reprendre le verrou.
- **Alternatives écartées** :
  - `SharedWorker` unique hébergeant WASM : support encore inégal / fragile sur iOS Safari WebKit et complexité de débogage élevée.
  - Magasin en mémoire (`useIndexedDB: false`) pour les onglets secondaires : provoque des créations d'appareils éphémères ou des échecs de déchiffrement fréquents et confus pour une famille.
- **Conséquences & compromis** : Ergonomie mono-onglet assumée (un seul onglet actif à la fois par navigateur), mais intégrité cryptographique garantie.

---

## ADR-006 — Notifications Web Push opaques en V1 via Sygnal (sans déchiffrement Service Worker)
- **Statut** : `PROPOSÉ`
- **Contexte** : Les notifications push transitent par les serveurs d'Apple (APNs), Google (FCM) ou Mozilla (Autopush). De plus, un Service Worker ouvrant `IndexeddbCryptoStore` entrerait en conflit avec l'onglet principal (voir ADR-005).
- **Décision** : Utiliser **Sygnal** en mode `webpush` (VAPID RFC 8292 + chiffrement transport RFC 8291) avec des notifications `event_id_only` **opaques** (titre/corps génériques : *« Nouveau message sur Lienor »*). Le déchiffrement a lieu exclusivement au premier plan lorsque l'utilisateur ouvre la PWA.
- **Alternatives écartées** :
  - Push avec contenu en clair depuis Synapse : impossible avec E2EE et fuite grave de confidentialité.
  - Déchiffrement dans le Service Worker : risque critique de corruption des clés IndexedDB + timeouts de cycle de vie SW sur iOS.
- **Conséquences & compromis** : Confidentialité maximale (aucun texte ni expéditeur transmis aux tiers) et stabilité crypto ; absence d'aperçu sur l'écran verrouillé en V1 (point soumis à validation humaine).

---

## ADR-007 — Synchronisation `/sync` classique en V1 (MSC4186 différé)
- **Statut** : `PROPOSÉ`
- **Contexte** : Simplified Sliding Sync (MSC4186) est désormais accepté dans la spécification Matrix (2026) et intégré dans Synapse. Cependant, l'utilisation classique de `/sync` reste plus simple et mieux éprouvée dans `matrix-js-sdk` côté navigateur.
- **Décision** : Démarrer en V1 avec `/_matrix/client/v3/sync` configuré avec *lazy loading* des membres et pagination à la demande. Encapsuler la couche de sync pour permettre une migration ultérieure vers MSC4186 si nécessaire.
- **Conséquences & compromis** : Risque d'intégration réduit pour un cercle familial ; temps de chargement initial légèrement supérieur uniquement si un utilisateur accumule des centaines de salons.

---

## ADR-008 — Stockage des pièces jointes chiffrées dans Synapse (`media_store` + MSC3916)
- **Statut** : `PROPOSÉ`
- **Contexte** : Il faut stocker des photos, documents et petites vidéos familiales de manière chiffrée et privée.
- **Décision** : Utiliser le dépôt média natif de Synapse avec `enable_authenticated_media: true` (MSC3916). Toutes les pièces jointes et leurs vignettes sont chiffrées côté client (`AES-256-CTR` + `SHA-256`) avant upload.
- **Alternatives écartées** :
  - MinIO / S3 dès la V1 : complexité opérationnelle inutile sur un serveur Debian unique.
  - Endpoint média FastAPI parallèle : contournement du protocole Matrix et duplication de logique d'autorisation.
- **Conséquences & compromis** : Aucun aperçu serveur possible (les vignettes doivent être générées dans le navigateur avant chiffrement), mais sécurité totale et simplicité de sauvegarde (un seul volume média).

---

## ADR-009 — Report des appels audio/vidéo (MatrixRTC / LiveKit) hors V1
- **Statut** : `PROPOSÉ`
- **Contexte** : Les appels WebRTC dans une PWA souffrent de limitations structurelles (absence de CallKit/ConnectionService sur iOS/Android, suspension audio en arrière-plan, nécessité d'un serveur SFU LiveKit + `lk-jwt-service` ou `coturn` et de ports UDP ouverts).
- **Décision** : Exclure les appels audio/vidéo de la V1 et les planifier comme phase optionnelle (Phase 4) après validation complète de la messagerie, du E2EE, des médias et des notifications.
- **Conséquences & compromis** : Délai de livraison et fiabilité de la V1 fortement améliorés ; les familles devront patienter ou utiliser un autre outil pour les appels urgents durant la V1.

---

## ADR-010 — Reverse Proxy Caddy 2 (recommandé) ou Nginx
- **Statut** : `PROPOSÉ`
- **Contexte** : Une PWA (Service Worker, Web Push, `navigator.locks`, WebCrypto) exige impérativement HTTPS valide.
- **Décision** : Placer **Caddy 2** en frontal unique (renouvellement automatique Let's Encrypt, configuration concise et sûre par défaut, HTTP/2, WebSockets). **Nginx** reste une alternative acceptable si l'administrateur Debian le maîtrise déjà mieux.
- **Conséquences & compromis** : Simplicité d'exploitation et réduction des erreurs de configuration TLS.

---

## ADR-011 — Sauvegarde obligatoire SSSS dès l'onboarding (contre l'éviction iOS)
- **Statut** : `PROPOSÉ`
- **Contexte** : L'éviction locale de `IndexedDB` sur iOS Safari après inactivité prolongée ou pression disque peut faire perdre les clés Megolm locales d'un membre familial peu technophile.
- **Décision** : Intégrer obligatoirement dans le parcours d'initialisation de compte (onboarding E2EE) la création du **Cross-Signing** + **Key Backup chiffré (SSSS)** avec génération d'une **Clé de récupération** claire, imprimable/exportable, et un guide pédagogique familial.
- **Conséquences & compromis** : Légère friction à la première connexion (1 à 2 minutes), mais indispensable pour éviter la perte irréversible des souvenirs familiaux.

---

## ADR-012 — Authentification Lienor (Argon2id + sessions + MFA TOTP) couplée au provisionnement Matrix Admin API
- **Statut** : `IMPLÉMENTÉ` (fait évoluer l'ADR-003 pour répondre au Prompt 2)
- **Contexte** : Le socle d'espace familial exige des fonctionnalités natives côté Lienor avant même l'ouverture de la messagerie : création de compte par invitation, réinitialisation de mot de passe contrôlée par l'administrateur, sessions révocables avec expiration, protection anti-force brute, authentification multifacteur TOTP optionnelle, profils enrichis, et rôles (`owner`, `admin`, `member`, `guest`) à permissions modulaires.
- **Décision** :
  - **FastAPI** gère l'authentification applicative Lienor : hachage **Argon2id** (`argon2-cffi`), sessions opaques en base `user_sessions` (jeton aléatoire stocké **haché SHA-256** uniquement), défi MFA court (`session_type='mfa_challenge'`), secret TOTP chiffré au repos via **Fernet** (`MFA_ENCRYPTION_KEY`), codes de secours hachés SHA-256, et verrouillage/rate-limiting (`login_attempts` + `locked_until`).
  - **Côté navigateur**, le jeton de session Bearer Lienor est conservé **exclusivement en mémoire React** (jamais dans `localStorage` ni `sessionStorage`).
  - **Matrix Synapse** reste l'autorité exclusive de la messagerie, des clés publiques et du chiffrement E2EE. FastAPI provisionne, désactive, réactive, synchronise le mot de passe et révoque les appareils via l'API d'administration interne (`/_synapse/admin/*`, bloquée publiquement par Caddy).
  - **Invariant absolu** : aucune clé privée Matrix, clé Olm/Megolm, clé Cross-Signing ou `Recovery Key` SSSS n'est jamais transmise ni stockée sur FastAPI ou dans `lienor_app`.
- **Compromis & risques** : En cas d'indisponibilité temporaire de Synapse à l'inscription, le compte Lienor est créé avec `matrix_provision_status='failed'` et un administrateur peut relancer le provisionnement (`/api/v1/admin/members/{id}/matrix/retry`) sans bloquer l'espace familial ni créer de doublon.

