# Lienor — PWA, mode hors ligne, notifications push et messages vocaux

> **Statut** : Partiellement implémenté et partiellement testé — pré-validation partie 1/2.
> Les tests unitaires/build ne valident pas Web Push, MediaRecorder, MSC3916 ou le parcours mobile réel.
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
| **IndexedDB `lienor-offline-cache`** | Instantanés **déjà déchiffrés** des salons/messages (plafonné à 150 messages/salon), profil d’affichage non sensible et file d’attente d’opérations (`send_text`, `send_edit`, `react`, `mark_read`). | Aucun mot de passe, aucun jeton Bearer ni code MFA. Purge demandée à la déconnexion ; une suppression bloquée remonte une erreur au lieu d’annoncer un faux succès. |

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

Les clés doivent être de vraies clés EC P-256 générées sur le serveur ; ne jamais en
inventer, ne jamais les écrire dans le frontend et ne jamais committer la clé privée.
Avec le venv backend, on peut générer un fichier temporaire protégé :

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
umask 077
python3 - <<'PY'
import base64
import os
from pathlib import Path
from cryptography.hazmat.primitives import serialization
from py_vapid import Vapid

v = Vapid()
v.generate_keys()
private_der = v.private_key.private_bytes(
    serialization.Encoding.DER,
    serialization.PrivateFormat.PKCS8,
    serialization.NoEncryption(),
)
public_raw = v.public_key.public_bytes(
    serialization.Encoding.X962,
    serialization.PublicFormat.UncompressedPoint,
)
b64url = lambda value: base64.urlsafe_b64encode(value).rstrip(b"=").decode()
path = Path("../vapid-keys.env")
path.write_text(
    f'VAPID_PUBLIC_KEY="{b64url(public_raw)}"\n'
    f'VAPID_PRIVATE_KEY="{b64url(private_der)}"\n',
    encoding="utf-8",
)
os.chmod(path, 0o600)
print(f"Clés réelles écrites dans {path} (mode 600), à fusionner dans .env serveur.")
PY
```

Puis renseigner `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` et `VAPID_SUBJECT` dans le
`.env` Debian, appliquer la migration **`0003_push_notifications`**, et supprimer le
fichier temporaire après fusion. Les URLs d’abonnements sont validées en HTTPS avec
résolution DNS et refus des adresses privées/locales ; les redirections ne sont pas
suivies par le transport push.

**Limite actuelle** : seul `POST /api/v1/notifications/test` envoie un push de test.
Aucun sender événementiel Matrix/Sygnal n’est déployé. Les heures silencieuses sont
appliquées par le repli local avec l’heure du navigateur ; une application serveur des
horaires par appareil nécessiterait de stocker un fuseau horaire explicite.

---

## 4. Messages vocaux chiffrés

- **Enregistrement (`VoiceRecorder`)** : API standard `MediaRecorder`, sélection automatique du format compatible :
  - `audio/webm;codecs=opus` (Chrome, Android, Firefox, Edge),
  - `audio/mp4` (Safari iOS / macOS),
  - `audio/ogg;codecs=opus` (repli Firefox).
- **Flux complet** : enregistrement avec chronomètre (limite 5 min), arrêt, écoute locale avant envoi, suppression/annulation (avec coupure immédiate du micro), puis **chiffrement client `EncryptedFile` v2 (AES-256-CTR + SHA-256)** avant upload sur Synapse.
- **Lecture (`VoiceMessagePlayer`)** : téléchargement Matrix authentifié, vérification SHA-256 et déchiffrement local, lecture/pause, barre de progression déplaçable, durée et téléchargement. MSC3916 a été testé sur Synapse de laboratoire : un jeton est requis, mais il n’existe pas d’ACL média par salon ; seule la protection E2EE du contenu reste garantie sans les métadonnées.

---

## 5. Matrice de validation multi-plateformes — **tests physiques non exécutés**

> Les contextes Chromium de laboratoire ont validé la persistance IndexedDB et les échanges E2EE, mais pas cette matrice mobile/PWA.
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
