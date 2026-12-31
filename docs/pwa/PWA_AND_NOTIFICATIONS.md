# Lienor — PWA, mode hors ligne, notifications push et messages vocaux

> **Statut** : Implémenté — Prompt 4
> **Architecture** : `vite-plugin-pwa` (`injectManifest`) + Service Worker dédié (`src/sw.ts`) + cache hors ligne IndexedDB séparé (`src/matrix/offlineStore.ts`) + API Web Push VAPID FastAPI (`backend/app/api/v1/endpoints/notifications.py`).

---

## 1. Installation PWA et cycle de mise à jour

- **Manifest Web App** (généré par `vite.config.ts`) :
  - `id: "/"`, `start_url: "/"`, `scope: "/"`, `display: "standalone"`, `orientation: "portrait-primary"`.
  - `name: "Lienor — Espace familial privé"`, `short_name: "Lienor"` (≤ 12 caractères).
  - Icônes séparées : `pwa-192x192.png` (`any`), `pwa-512x512.png` (`any`), `pwa-maskable-512x512.png` (`maskable` avec zone de sécurité), `apple-touch-icon.png` (180×180 PNG pour iOS Safari) et `icon.svg`.
  - Raccourcis système (`shortcuts`) : **Messages** (`/messages`) et **Paramètres** (`/parametres`).
  - `theme-color` adaptatif clair (`#F7F7F5`) / sombre (`#121413`) pour la barre système et l’écran de démarrage.
- **Guide d’installation intégré (`PWAInstallButton`)** :
  - Android / Chrome / Edge : déclenche l’invite native `beforeinstallprompt`.
  - iPhone / iPad (Safari) : affiche un guide pas-à-pas (**Partager → Sur l’écran d’accueil**).
  - Ordinateur (Firefox, Safari macOS, etc.) : affiche l’instruction adaptée au navigateur.
  - Se masque automatiquement lorsque Lienor tourne déjà en mode `standalone`.
- **Mises à jour maîtrisées (`PWAUpdateBanner`)** :
  - Stratégie `registerType: 'prompt'` : aucune recharge brutale pendant la saisie d’un message ou l’enregistrement d’un vocal.
  - Lorsqu’une nouvelle version est prête, un bandeau discret propose **Actualiser** (envoi `SKIP_WAITING` au Service Worker).

---

## 2. Mode hors ligne et frontières de sécurité

| Stockage | Contenu | Protection |
| :--- | :--- | :--- |
| **Cache Storage (Service Worker `src/sw.ts`)** | Uniquement fichiers statiques publics (JS, CSS, HTML, icônes, polices, WASM Rust Crypto `~4,7 Mo`). | Routes `/api/*`, `/_matrix/*`, `/_synapse/*` et `/health` forcées en **`NetworkOnly`** (aucune réponse privée ni jeton mis en cache HTTP). |
| **IndexedDB `lienor-crypto-*`** | Clés privées Olm / Megolm / Cross-Signing (gérées par `matrix-js-sdk` Rust Crypto). | Jamais ouvert par le Service Worker ; protégé par verrou exclusif mono-onglet (`navigator.locks`). |
| **IndexedDB `lienor-offline-cache`** | Instantanés **déjà déchiffrés** des salons/messages (plafonné à 150 messages/salon), profil d’affichage non sensible et file d’attente d’opérations (`send_text`, `send_edit`, `react`, `mark_read`). | Aucun mot de passe, aucun jeton Bearer ni code MFA. **Totalement effacé à la déconnexion explicite.** |

- Les opérations en file d’attente repartent automatiquement dès le retour du réseau (`online` + synchronisation Matrix `Prepared`/`Syncing`), et repassent obligatoirement par le garde-fou `assertRoomEncrypted`.
- L’envoi de **pièces jointes ou de messages vocaux chiffrés** requiert une connexion active (pas de mise en cache de blobs volumineux non chiffrés).

---

## 3. Notifications Push et confidentialité

### Règle de confidentialité par défaut
**Aucun contenu de message privé en clair ne transite dans une notification push.** Les payloads envoyés via Web Push et les replis locaux sont strictement opaques :
- Message privé : *« Nouveau message privé reçu. »*
- Groupe familial : *« Nouveau message dans un groupe familial. »*
- Mention : *« Vous avez été mentionné dans une conversation. »*
- Invitation : *« Nouvelle invitation à rejoindre une conversation. »*
- Appel (réservé futur) : *« Appel entrant (ouvrez Lienor pour répondre). »*

### Contraintes Safari iOS (critique)
- Web Push fonctionne sur **iOS / iPadOS 16.4+ uniquement si Lienor est installée sur l’écran d’accueil** (mode `standalone`).
- Tant que l’application est ouverte dans un onglet Safari classique, `PushManager` est indisponible : l’interface affiche un guide clair et bascule automatiquement sur le repli intégré (badges de messages non lus + bannières dans l’app).

### Déploiement VAPID sur Debian
1. Générer une paire de clés EC P-256 dédiée (ex. via `py_vapid` ou `web-push generate-vapid-keys`).
2. Renseigner `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` et `VAPID_SUBJECT` dans le `.env` du serveur Debian (modèle dans `deploy/.env.docker.example`).
3. Appliquer la migration Alembic **`0003_push_notifications`** (`notification_preferences`, `push_subscriptions`).
4. Les URLs d’abonnements push sont vérifiées côté backend (`https://` obligatoire, blocage des adresses privées/loopback/locales) et associées au membre authentifié.

---

## 4. Messages vocaux chiffrés

- **Enregistrement (`VoiceRecorder`)** : API standard `MediaRecorder`, sélection automatique du format compatible :
  - `audio/webm;codecs=opus` (Chrome, Android, Firefox, Edge),
  - `audio/mp4` (Safari iOS / macOS),
  - `audio/ogg;codecs=opus` (repli Firefox).
- **Flux complet** : enregistrement avec chronomètre (limite 5 min), arrêt, écoute locale avant envoi, suppression/annulation (avec coupure immédiate du micro), puis **chiffrement client `EncryptedFile` v2 (AES-256-CTR + SHA-256)** avant upload sur Synapse.
- **Lecture (`VoiceMessagePlayer`)** : téléchargement authentifié MSC3916, vérification SHA-256 et déchiffrement local, lecture/pause, barre de progression déplaçable, durée et téléchargement.

---

## 5. Matrice de validation multi-plateformes (à exécuter sur le déploiement HTTPS Debian)

> Les tests ci-dessous requièrent des appareils réels et le certificat HTTPS de votre serveur Debian (Web Push, installation PWA et `MediaRecorder` iOS ne peuvent pas être simulés de manière fiable dans un environnement sans téléphone physique ni clés VAPID).

| Scénario | Android (Chrome) | iPhone (Safari PWA) | Safari macOS | Chrome Desktop | Firefox Desktop |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Installation en mode `standalone` | Invite `beforeinstallprompt` + icône maskable | Partager → Écran d’accueil (icône PNG 180px) | Fichier → Ajouter au Dock | Bouton / menu installer | Vérifier repli / extension PWA |
| Mise à jour maîtrisée | Bandeau « Actualiser » sans perte de saisie | Idem | Idem | Idem | Idem |
| Notifications push opaques | Reçues écran verrouillé, sans texte en clair | Reçues **après installation écran d’accueil** (iOS 16.4+) | Reçues si autorisées | Reçues | Reçues |
| Refus permission / mode silencieux | Repli badges non lus + pas de son | Guide iOS + repli badges | Repli badges | Repli badges | Repli badges |
| Perte réseau & reconnexion | Historique déchiffré lisible + envoi différé au retour | Idem | Idem | Idem | Idem |
| Enregistrement vocal | Format `webm/opus` + écoute + envoi chiffré | Format `audio/mp4` + écoute + envoi chiffré | `audio/mp4` | `webm/opus` | `webm/opus` ou `ogg/opus` |
| Lecture médias déchiffrés | Lecture/pause/seek audio + vidéo/image | Lecture/pause/seek audio (vérifier codec mp4/webm inter-appareils) | OK | OK | OK |

> **Point de vigilance codec croisé** : un vocal enregistré sur Chrome Android (`audio/webm;codecs=opus`) peut nécessiter Safari iOS récent (17+) pour la lecture native. Vérifier systématiquement la lecture croisée **Android → iPhone** et **iPhone → Android** lors de la recette familiale.
