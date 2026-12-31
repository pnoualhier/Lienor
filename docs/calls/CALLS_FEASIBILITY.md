# Lienor — Étude de faisabilité des appels audio et vidéo (MatrixRTC / WebRTC)

> **Statut** : Étude préalable — **appels volontairement non activés dans l’interface** jusqu’à validation et déploiement de l’infrastructure Debian (`coturn` + `LiveKit`).
> **Principe directeur** : Aucun protocole d’appel propriétaire. Utilisation exclusive des standards **MatrixRTC** (MSC3401 / MSC4143) et **WebRTC**, avec chiffrement de bout en bout.

---

## 1. Synthèse exécutive

Les appels audio et vidéo dans une PWA familiale auto-hébergée sont **techniquement réalisables**, mais **soumis à de fortes contraintes réseau, serveur et mobile** (notamment sur iOS Safari).

- **Recommandation** : **ne pas** activer de bouton d’appel factice aujourd’hui. Déployer d’abord l’infrastructure média dédiée sur Debian, puis activer **MatrixRTC + LiveKit** (mode unifié 1:1 et groupe) en phase suivante.
- **Engagement honnête** : Lienor **ne peut pas garantir** la sonnerie fiable d’un appel entrant lorsque la PWA est fermée sur **iPhone / iPad** (et parfois en veille profonde sur Android selon le constructeur), car Apple et les OS mobiles ne permettent pas à une PWA d’exécuter CallKit / ConnectionService en arrière-plan.

---

## 2. Comparaison des approches techniques

| Critère | Appels 1:1 WebRTC P2P (`m.call.*`) | Groupes maillés (*Mesh*) | **MatrixRTC + SFU LiveKit (recommandé)** |
| :--- | :--- | :--- | :--- |
| **Standard Matrix** | Legacy (`m.call.invite`) | Non viable > 3 membres | **MSC3401 / MSC4143** (standard actuel Element Call) |
| **Charge réseau client** | Faible (1 flux) | Très élevée (N−1 envois) | **Faible** (1 seul flux montant vers le SFU) |
| **Traversée NAT / 4G / 5G** | Dépend fortement de **TURN** | Très instable sur mobile | **Fiable** via **TURN/TCP 443** ou UDP LiveKit |
| **Chiffrement E2EE** | DTLS-SRTP bout à bout (si TURN sans terminaison) | DTLS-SRTP | **SFrame / Insertable Streams** (clés échangées via le salon Matrix E2EE — le SFU ne voit pas l’audio/vidéo en clair) |
| **Complexité Debian** | `coturn` seul | `coturn` seul | `livekit-server` + `lk-jwt-service` + `coturn` (ou TURN intégré LiveKit) |
| **Maintenance long terme** | En cours de dépréciation pour les groupes | À écarter | Aligné sur l’écosystème Matrix moderne |

---

## 3. Infrastructure requise sur le serveur Debian

1. **Serveur TURN (`coturn`)** :
   - Indispensable derrière box domestiques, CGNAT 4G/5G et pare-feux d’entreprise.
   - Ports typiques : `3478/udp+tcp`, `5349/tcp` (TURNS TLS), plage relais UDP (ex. `49152–49252/udp`).
   - Authentification éphémère HMAC (`use-auth-secret`, *time-limited credentials*), **jamais** de mot de passe statique exposé au client.
2. **SFU LiveKit (`livekit/livekit-server`) + `lk-jwt-service`** :
   - `lk-jwt-service` échange un jeton OpenID Matrix vérifié auprès de Synapse contre un JWT LiveKit à courte durée de vie.
   - Aucun compte public ; seuls les membres autorisés du salon Matrix peuvent rejoindre la salle RTC.
   - Flux média UDP recommandé (`7882/udp` ou plage WebRTC dédiée) + repli TCP `7881/tcp` ou TURN/TLS `443`.
3. **Bande passante estimée** :
   - Audio seul : ~40–64 kbit/s par flux (~0,5 Mo/min).
   - Vidéo 720p familiale : ~1–2 Mbit/s par participant actif (attention au débit **montant** si le serveur est hébergé sur ligne domestique).
4. **Découverte `.well-known/matrix/client`** :
   - Déclarer `org.matrix.msc4143.rtc_foci` pointant vers l’URL HTTPS de `lk-jwt-service`.

---

## 4. Compatibilité des navigateurs et permissions

| Plateforme / Navigateur | WebRTC Audio/Vidéo | E2EE de groupe (SFrame / Encoded Transform) | Permissions caméra / micro | Arrière-plan / PWA fermée |
| :--- | :--- | :--- | :--- | :--- |
| **Chrome / Edge (Ordinateur)** | Complet | Supporté (`RTCRtpScriptTransform` / Insertable Streams) | Fiables (HTTPS requis) | Tab actif / notification Web Push limitée (pas de sonnerie native OS) |
| **Firefox (Ordinateur)** | Complet | Supporté (`RTCRtpScriptTransform` récent) | Fiables (HTTPS requis) | Notification Web Push limitée |
| **Safari (macOS)** | Complet | Supporté (Safari 15.4+ via `RTCRtpScriptTransform`) | Fiables (HTTPS requis) | Limité si onglet fermé |
| **Chrome (Android, PWA)** | Complet | Supporté | Fiables ; possible interruption à l’écran verrouillé | **Non garanti** si tué par l’économiseur de batterie Android |
| **Safari (iOS 16.4+, PWA installée)** | Partiel / OK au premier plan | Supporté sur versions iOS récentes (à tester sur matériel réel) | **Peut redemander** les permissions après mise en veille ou changement d’app | **Impossible** de garantir une sonnerie plein écran (pas de CallKit / VoIP Push dans les PWA) |
| **Navigateurs intégrés (ex. WebView)** | Dégradé | Inconstant | Souvent bloquées | Non recommandé |

### Contraintes spécifiques iOS / Android
- **Pas de CallKit / ConnectionService** : une notification push Web ordinaire (`Notification API`) ne peut pas réveiller l’iPhone avec un écran d’appel entrant persistant ni une sonnerie continue.
- **Audio en arrière-plan sur iOS** : Safari/PWA peut couper le microphone dès que l’utilisateur verrouille l’écran ou bascule vers une autre application.
- **Repli pragmatique** : envoyer une **notification push opaque** (« Appel entrant — ouvrez Lienor ») tout en informant clairement la famille qu’un appel dans une PWA fonctionne au mieux **application ouverte ou au premier plan**.

---

## 5. Modèle de confiance et chiffrement des appels de groupe

1. **Authentification des participants** : `lk-jwt-service` vérifie auprès de Synapse l’identité `@utilisateur:domaine` et l’appartenance au salon Matrix chiffré.
2. **Confidentialité média (E2EE)** :
   - Les trames audio et vidéo sont chiffrées **avant** de quitter l’appareil (AES-GCM via **SFrame** / WebRTC Encoded Transform).
   - Les clés média de la session RTC sont distribuées via le canal de chiffrement **Megolm** du salon Matrix déjà vérifié (**Cross-Signing**).
   - **Le serveur LiveKit et le relais TURN ne reçoivent que des paquets chiffrés** et ne peuvent ni écouter ni enregistrer les échanges.
3. **Risques résiduels documentés** :
   - Métadonnées visibles par le serveur Debian (qui appelle, heure, durée, adresses IP vues par TURN/LiveKit).
   - Un appareil non vérifié admis dans le salon pourrait accéder aux clés d’appel (mitigation : badges de vérification visibles, comme pour la messagerie).
4. **Règle d’interface** : ne jamais afficher « Appel chiffré » si la négociation SFrame n’est pas effectivement active et vérifiée sur tous les flux.

---

## 6. Prérequis avant activation dans Lienor

1. Déployer `coturn` + `livekit-server` + `lk-jwt-service` dans `docker-compose.yml` sur Debian et ouvrir les ports UDP/TCP nécessaires sur le pare-feu.
2. Valider la connectivité audio/vidéo entre **Wi-Fi domestique**, **4G/5G mobile** et **réseau strict (TCP 443)**.
3. Tester réellement l’audio bidirectionnel, la rotation de clés à la sortie d’un participant et la perte/reprise réseau sur : Android Chrome, iPhone Safari PWA, Firefox, Chrome Desktop.
4. Seulement après validation de ces 3 points : activer le module d’appels dans l’interface avec mention transparente des limites de réception en arrière-plan sur iOS.
