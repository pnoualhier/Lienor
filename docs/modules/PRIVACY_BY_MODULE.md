# Confidentialité et sécurité par module — Lienor

Ce document distingue **explicitement** trois niveaux de protection dans Lienor afin de ne jamais entretenir d’ambiguïté :

1. **Chiffrement de bout en bout Matrix (E2EE)** : utilisé exclusivement par la messagerie (`Matrix Synapse` + `matrix-sdk-crypto-wasm` / Rust Crypto). Le serveur ne peut pas lire le contenu des messages ni des pièces jointes.
2. **Chiffrement côté client `AES-256-GCM` (WebCrypto)** : utilisé pour les fichiers photos/vidéos des **Albums privés**. Le serveur backend ne reçoit que des blobs chiffrés et l’empreinte SHA-256 de la clé ; la clé secrète n’est jamais transmise au backend Lienor.
3. **Données applicatives en base `lienor_app` (non E2EE Matrix)** : protégées par HTTPS/TLS en transit, isolation réseau Docker, authentification par session, rôles/permissions et contrôle d’accès serveur. **Elles restent lisibles par l’administrateur système du serveur Debian.**

## Tableau récapitulatif

| Module | Données collectées et stockées | Stockage | Droits d’accès | Chiffrement réel | Export / Suppression |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`auth`** (socle) | Identifiant, nom, prénom, rôle, hash Argon2id, secret TOTP optionnel, sessions, invitations hachées, journal d’audit | PostgreSQL `lienor_app` | Compte personnel ; administration selon permissions `members:*`, `invitations:*`, `audit:read` | Mots de passe Argon2id, secrets TOTP Fernet, jetons d’invitation hachés ; **aucune** clé privée Matrix | Suspension/suppression de compte et révocation de sessions via l’administration ; purge PostgreSQL côté Debian |
| **`messaging`** (socle) | Conversations, messages, vocaux, réactions, médias chiffrés, profils de clés d’appareils | Synapse + `synapse_db` + cache local chiffré/IndexedDB séparé | Uniquement les participants vérifiés de chaque salon | **E2EE intégral** (Olm/Megolm + `EncryptedFile v2` ; clés dans IndexedDB navigateur) | Déconnexion efface le cache hors ligne local ; suppression/désactivation d’un appareil via `/appareils` |
| **`devices`** (socle) | Identifiants d’appareils, abonnements Web Push, préférences de notification et heures calmes | PostgreSQL `lienor_app` + Synapse | Membre concerné ; révocation d’urgence par `devices:manage_any` | Notifications push **strictement opaques** (aucun message privé en clair) | Suppression de l’abonnement push depuis `/appareils` ou à la déconnexion |
| **`family_space`** | Biographie, date de naissance, relations familiales, groupes et préférences de visibilité | PostgreSQL `lienor_app` | Filtré selon les préférences de confidentialité et le rôle (`guest` restreint) | **Non E2EE Matrix** (base `lienor_app`, protégé par TLS + RBAC) | Modification des préférences sur `/profil` ; suppression de relations/groupes via l’API |
| **`albums`** | Titre, description, événement, commentaires, réactions, fichiers photos/vidéos | Métadonnées dans `lienor_app` ; blobs `.enc` sur volume `ALBUM_STORAGE_DIR` | Membres explicitement ajoutés à l’album (`viewer`, `contributor`, `manager`) + détenteurs de la clé | **Fichiers chiffrés côté client en `AES-256-GCM`** (IV aléatoire 12 octets + SHA-256). *Attention : les titres, descriptions, commentaires et réactions sont stockés en clair dans `lienor_app`.* | Téléchargement déchiffré fichier par fichier ; suppression d’un média ou album supprime le fichier `.enc` associé ; effacement du trousseau local IndexedDB à la déconnexion. *(Export ZIP global non implémenté.)* |
| **`calendar`** | Titre, description, lieu, dates, rappels, confirmations (RSVP) ; projection des anniversaires autorisés | PostgreSQL `lienor_app` | Membres ayant `calendar:read` ; écriture réservée à `calendar:write` | **Non E2EE Matrix** (base `lienor_app`, protégé par TLS + RBAC) | Suppression d’événement par son auteur ou administrateur. *(Export `.ics` et planificateur automatique de rappels push à finaliser.)* |
| **`organization`** | Listes de courses, éléments, tâches assignées, notes familiales, sondages et votes | PostgreSQL `lienor_app` | Membres ayant `organization:read` ; écriture réservée à `organization:write` | **Non E2EE Matrix** (base `lienor_app`, protégé par TLS + RBAC) | Suppression des éléments depuis l’interface `/services`. *(Export global non implémenté.)* |
| **Modules en conception** (`genealogy`, `recipes`, `journal`, `location`, `documents`, `directory`) | Aucune donnée collectée à ce jour (routes bloquées en `404`/`400`) | Aucun | Aucun | Exigence validée avant développement : E2EE strict pour `location`, `AES-256-GCM` client pour `documents` | Sans objet tant que non implémentés |

## Recommandations d’exploitation sur Debian

- Activer le chiffrement de disque complet (LUKS) sur le serveur Debian et sur les sauvegardes hors site pour protéger la base `lienor_app` qui contient les métadonnées non E2EE.
- Vérifier les droits système sur le répertoire `ALBUM_STORAGE_DIR` et inclure PostgreSQL + ce volume dans la stratégie de sauvegarde chiffrée.
- Documenter clairement aux membres de la famille que les clés d’albums privés doivent être transmises uniquement via la **messagerie chiffrée Lienor (Matrix E2EE)**.
