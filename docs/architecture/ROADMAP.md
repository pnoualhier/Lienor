# Lienor — Feuille de Route, Synthèse Technique et Points de Validation

> **Statut** : Phase 0 terminée (Conception) — **Développement non démarré, en attente de validation humaine**

---

## 1. Feuille de route progressive

Le développement suivra une approche strictement incrémentale afin de valider les risques techniques majeurs le plus tôt possible et d'éviter l'effet tunnel.

| Phase | Objectif | Livrables clés | Critère de validation (Go / No-Go) |
| :--- | :--- | :--- | :--- |
| **Phase 0** *(actuelle)* | Architecture et conception | 7 documents d'architecture, sécurité, E2EE, données, déploiement, décisions | Validation humaine de tous les points de la section 3 |
| **Phase 1 — Socle & Spike E2EE** | Valider la pile technique sur environnement local/staging | Docker Compose dev (PG17 + Synapse fermé + FastAPI squelette + Caddy local TLS), *spike* Vite + `matrix-js-sdk` v45 + `initRustCrypto()` WASM + verrou `navigator.locks` | Build Vite WASM propre ; 2 navigateurs échangent un message chiffré persistant après rechargement ; zéro corruption multi-onglets |
| **Phase 2 — Identités, Invitations & Sécurité** | Fermer le cercle familial et sécuriser les comptes | FastAPI complet (invitations hachées, admin Synapse interne, RBAC, audit, logging masqué), migrations Alembic, écrans PWA Auth + Invitation + Bootstrap `owner` CLI | Inscription publique refusée ; invitation unique consommée atomiquement ; aucun secret/token dans les logs ; `/_synapse/admin` inaccessible depuis l'extérieur |
| **Phase 3 — Messagerie E2EE, Médias & Onboarding Clés** | Cœur fonctionnel familial quotidien | Salons privés chiffrés dès la création, timeline/messages/réactions/éditions, pièces jointes & vignettes chiffrées (MSC3916), onboarding SSSS + Recovery Key + vérification SAS emoji, écran Mes appareils | Tests Playwright E2E Alice↔Bob réussis ; médias illisibles sans token et chiffrés sur disque ; récupération complète d'historique après suppression IndexedDB via Recovery Key |
| **Phase 4 — PWA Mobile, Web Push & Durcissement Debian** | Expérience installable réelle + mise en production | Manifest PWA, Service Worker (cache shell uniquement), guide installation iOS, Sygnal + Web Push opaque VAPID, scripts `backup.sh` / `restore-check.sh`, déploiement Debian durci | Tests sur vrais téléphones Android (Chrome) et iOS (Safari écran d'accueil) : push reçu app fermée, reprise réseau, test de restauration à blanc réussi |
| **Phase 5 — Évolutions optionnelles (hors V1)** | Améliorations décidées après usage familial réel | Évaluation **MatrixRTC / LiveKit** (appels audio/vidéo), évaluation **MSC4186** (Simplified Sliding Sync), évaluation stockage externe S3 si forte volumétrie médias | Décision humaine basée sur le retour d'expérience de la famille |

---

## 2. Synthèse des décisions techniques

1. **Application familiale fermée** : Matrix Synapse auto-hébergé avec fédération désactivée, inscription publique fermée et accès invités désactivé.
2. **Séparation propre Synapse / FastAPI** :
   - **Synapse** = source de vérité unique des mots de passe, sessions, appareils, salons, messages E2EE, blobs SSSS et médias (MSC3916).
   - **FastAPI** = métier familial strict (invitations hachées SHA-256, rôles `owner`/`admin`/`member`, journal d'audit, config publique). Aucun mot de passe ni clé privée ne transite durablement ni n'est stocké dans FastAPI.
3. **Double isolation PostgreSQL 17** : une instance unique hébergeant deux bases (`synapse_db` en `C.UTF-8` et `lienor_app`) et deux rôles cloisonnés.
4. **E2EE standardisé exclusivement** : `matrix-js-sdk` (v45.x) + `@matrix-org/matrix-sdk-crypto-wasm` (`vodozemac` Rust). Zéro cryptographie propriétaire, zéro `libolm` legacy.
5. **Chiffrement obligatoire dès la création** : `m.room.encryption` (`m.megolm.v1.aes-sha2`) injecté dans `initial_state` côté frontend **et** `encryption_enabled_by_default_for_room_type: all` côté Synapse.
6. **Protection IndexedDB** : verrou exclusif mono-onglet (`navigator.locks` + repli `BroadcastChannel`) pour éviter la corruption multi-onglets, et interdiction d'ouvrir le store crypto depuis le Service Worker.
7. **Récupération et vérification obligatoires** : onboarding guidé créant le **Cross-Signing** + **SSSS Key Backup** + **Recovery Key** dès la première connexion (critique face à l'éviction iOS Safari) ; vérification SAS par 7 emojis.
8. **Pièces jointes chiffrées** : chiffrement client `AES-256-CTR` + `SHA-256` et vignettes générées localement ; stockage dans `media_store` Synapse avec `enable_authenticated_media: true` (MSC3916).
9. **Web Push opaque V1** : Sygnal (`type: webpush`, VAPID RFC 8292) avec charge utile générique (`event_id_only`) afin de ne rien exposer à Apple/Google/Mozilla et de préserver l'intégrité d'IndexedDB.
10. **Synchronisation V1 classique** : `/_matrix/client/v3/sync` avec *lazy loading* (migration MSC4186 différée).
11. **Appels audio/vidéo hors V1** : reportés en Phase 5 en raison des limites natives des PWA iOS/Android et de la complexité réseau (LiveKit/MatrixRTC + TURN/UDP).
12. **Déploiement Debian durci** : Docker Compose, tags d'images figés, réseau DB interne isolé, Caddy 2 (HTTPS unique sur `443/tcp`, `/_synapse/admin/*` bloqué), sauvegardes chiffrées 3-2-1 testées.

---

## 3. Points nécessitant une validation humaine avant Phase 1

Merci de confirmer ou d'ajuster les décisions suivantes avant le lancement de l'implémentation :

1. **Nom de domaine définitif et stratégie d'URL**
   - Souhaitez-vous un **domaine unique** (recommandé : `https://lienor.votredomaine.tld` avec `/api/*` et `/_matrix/*`) ou des sous-domaines séparés ?
   - *Rappel critique* : `IndexedDB` est lié à l'origine exacte — le domaine final doit être figé avant l'ouverture à la famille.
2. **Désactivation totale de la fédération Matrix**
   - Confirmez-vous que Lienor doit rester 100 % fermé (aucun contact avec des comptes Matrix externes comme `@user:matrix.org`) ?
3. **Politique de notifications push opaques en V1**
   - Acceptez-vous que les notifications sur l'écran verrouillé affichent uniquement *« Nouveau message dans Lienor »* (sans nom d'expéditeur ni aperçu du texte) en V1, pour garantir la confidentialité face à Apple/Google/Mozilla et éviter les conflits IndexedDB ?
4. **Politique d'historique pour les nouveaux membres d'un salon**
   - Préférez-vous par défaut `history_visibility: "invited"` (un nouvel invité ne voit que les messages à partir de son invitation — plus sûr) ou `"shared"` (il peut recevoir les clés des anciens messages si l'émetteur les partage) ?
5. **Appareils non vérifiés dans un salon familial**
   - Validez-vous le défaut recommandé : chiffrer pour les nouveaux appareils non vérifiés avec un **bandeau d'alerte clair** invitant à vérifier (évite de bloquer les membres peu technophiles), plutôt qu'un blocage strict des messages ?
6. **Reverse Proxy Debian**
   - Préférez-vous **Caddy 2** (recommandé, Let's Encrypt automatique minimal) ou **Nginx** (si déjà installé/maîtrisé sur votre serveur Debian) ?
7. **Limites de stockage et sauvegardes**
   - Quelle taille maximale par pièce jointe souhaitez-vous (`50 Mo` recommandé en V1) ?
   - Où seront stockées les sauvegardes chiffrées hors site (disque/NAS distant, stockage objet S3 tiers chiffré, second serveur) ?
8. **Report des appels audio/vidéo hors V1**
   - Confirmez-vous le report des appels audio/vidéo (MatrixRTC/LiveKit) après la stabilisation de la messagerie V1 ?
9. **Périmètre exact des fonctionnalités V1**
   - Quelles fonctionnalités de messagerie sont strictement indispensables pour la V1 (ex. messages texte, salons directs et groupes, photos/vidéos/documents, réactions, réponses, édition/suppression) ?
10. **Environnement serveur Debian**
    - Disposez-vous déjà du serveur Debian (version exacte Debian 12 ou 13, CPU/RAM/espace disque) pour dimensionner `docker-compose.yml` et `postgres` dès la Phase 1 ?

---

> **Prochaine étape** : Aucun code fonctionnel ne sera écrit et aucune dépendance ne sera installée tant que ces choix d'architecture n'auront pas été validés.
