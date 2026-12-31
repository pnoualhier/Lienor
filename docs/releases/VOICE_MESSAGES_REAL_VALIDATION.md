# Lienor V1.5 — validation réelle des messages vocaux

**Date de l’analyse :** 2026-12-31 (UTC)

**Statut du parcours complet entre deux utilisateurs :** **NON VALIDÉ**

> Le module vocal existe et le chiffrement des médias a été éprouvé dans le laboratoire SDK.
> Aucun parcours complet enregistrement → envoi → réception → déchiffrement → écoute entre
> deux utilisateurs sur appareils réels n’a été exécuté.

## 1. Environnement et preuves disponibles

| Élément | État |
| :--- | :--- |
| Alice/Bob sur appareils physiques | Non disponibles |
| Comptes de test | Comptes Matrix isolés du laboratoire précédent uniquement |
| Enregistrement Chromium | Réussi avec micro simulé : autorisation, arrêt, aperçu et annulation |
| Format observé dans ce test factice | WebM, durée `Infinity` ; ce n’est pas un format mobile validé |
| Média audio SDK/Synapse | Aller-retour chiffré/déchiffré et refus d’un ciphertext altéré déjà observé |
| Parcours React vocal complet | Non exécuté entre deux utilisateurs |
| Android/iOS | Non validé |

Le test SDK sur un fichier audio ne doit pas être confondu avec le parcours `VoiceRecorder` →
`MessageComposer` → `MessagingPage` → `VoiceMessagePlayer`.

## 2. Implémentation examinée, sans modification

- `src/components/messaging/VoiceRecorder.tsx` utilise `getUserMedia` et `MediaRecorder`, avec
  une limite de 300 secondes et des formats candidates WebM/Opus, MP4 et Ogg/Opus.
- `src/components/messaging/MessageComposer.tsx` transmet le fichier à
  `onSendAttachment`.
- `src/pages/MessagingPage.tsx` appelle `sendEncryptedAttachmentMessage` uniquement si le
  salon est chiffré et si le client est en ligne.
- `src/matrix/messagingService.ts` chiffre le fichier avant upload avec le mécanisme
  `EncryptedFile` existant, puis envoie l’événement Matrix.
- `src/components/messaging/VoiceMessagePlayer.tsx` télécharge via `downloadMatrixMedia`,
  déchiffre localement et expose lecture, pause, progression et téléchargement.

Aucune réécriture de ce parcours n’a été effectuée.

## 3. Scénario complet demandé

| Étape | Action | Preuve disponible | Statut |
| :--- | :--- | :--- | :--- |
| 1 | Alice autorise le microphone | Test Chromium avec micro simulé uniquement | Validé partiellement |
| 2 | Alice enregistre et arrête | Enregistrement/arrêt/aperçu simulé réussi | Validé partiellement |
| 3 | Le fichier est préparé | Blob local créé dans le test simulé | Validé partiellement |
| 4 | Le média est chiffré | Mécanisme `EncryptedFile` et test SDK audio réussis | Validé partiellement |
| 5 | Le message vocal est envoyé dans la conversation | Non exécuté via le composant React complet | Non validé |
| 6 | Bob reçoit le message | Non exécuté via le parcours vocal complet | Non validé |
| 7 | Bob télécharge le média | Téléchargement SDK audio de laboratoire seulement | Validé partiellement |
| 8 | Bob déchiffre le média | Déchiffrement SDK audio de laboratoire réussi | Validé partiellement |
| 9 | Bob écoute le message | Non exécuté sur un appareil réel | Non validé |
| 10 | Le message reste accessible après reconnexion | Non exécuté pour un vocal via React | Non validé |

## 4. Tests complémentaires à exécuter

| Test | Résultat attendu | Statut |
| :--- | :--- | :--- |
| Refus de l’autorisation microphone | Message clair, aucun enregistrement, micro coupé | Non exécuté |
| Absence de microphone | Erreur explicite, pas de blob envoyé | Non exécuté |
| Enregistrement interrompu | Pas de faux message réussi ; état récupérable | Non exécuté |
| Enregistrement vide | Refus ou gestion explicite d’un blob vide, sans envoi silencieux | Non exécuté |
| Enregistrement long | Limitation à 300 s et comportement à la coupure documentés | Non exécuté |
| Perte de réseau pendant l’envoi | Erreur visible, pas de faux succès, nouvelle tentative possible | Non exécuté |
| Échec d’envoi puis retry | Aucun doublon involontaire, média intact | Non exécuté |
| Lecture, pause, reprise | Contrôles audio fonctionnels | Non exécuté |
| Progression et seek | Position et durée cohérentes | Non exécuté |
| Suppression/annulation | Micro coupé, blob local révoqué, aucun envoi | Non exécuté |
| Reconnexion | Ancien vocal déchiffrable si les clés sont disponibles | Non exécuté |
| Android Chrome | Format réel, envoi/réception/lecture croisée | Non exécuté |
| Safari iOS PWA | Format réel, permissions, lecture croisée | Non exécuté |
| Desktop Chrome/Firefox/Safari | Formats et lecture compatibles documentés séparément | Non exécuté |

## 5. Sécurité et confidentialité

- Le chiffrement est effectué côté client avant l’upload ; le serveur Matrix reçoit le
  ciphertext, pas le fichier audio en clair dans le parcours prévu.
- L’ACL média Synapse reste une limite distincte : un non-membre authentifié peut obtenir le
  ciphertext avec un MXC connu, mais pas le clair sans les métadonnées `EncryptedFile`.
- Les composants examinés ne journalisent volontairement ni le blob audio ni les clés. Cela
  ne constitue pas un audit exhaustif de tous les journaux du serveur.
- Aucun jeton, endpoint ou clé cryptographique ne doit être copié dans les preuves de test.
- Les copies audio déjà déchiffrées/exportées ne peuvent pas être recallées par déconnexion
  ou révocation d’appareil.

## 6. Procédure manuelle de recette entre deux utilisateurs

1. Utiliser Alice et Bob sur deux appareils ou profils de test isolés, avec une instance HTTPS
   de recette et des comptes Matrix de test.
2. Sur Alice, autoriser le micro, enregistrer quelques secondes, arrêter et écouter l’aperçu.
3. Envoyer le vocal dans une conversation chiffrée avec Bob ; noter le format MIME et la taille.
4. Sur Bob, ouvrir la conversation, télécharger/déchiffrer et écouter le message.
5. Tester pause, reprise, progression et téléchargement sur Bob.
6. Fermer/rouvrir les applications et reconnecter le réseau ; vérifier que le vocal reste
   accessible si les clés sont disponibles.
7. Répéter dans les deux sens Android → iOS et iOS → Android, sans supposer l’identité des
   codecs.
8. Répéter les cas refus micro, absence micro, enregistrement vide/interrompu/long, perte
   réseau et retry.
9. Conserver uniquement des preuves expurgées : modèle/OS/navigateur/version, date, format,
   taille, résultat et anomalie. Ne pas enregistrer le contenu audio dans ce document.

## 7. Conclusion

Le module est présent et une partie de la cryptographie a été testée, mais le parcours vocal
réel complet reste **NON VALIDÉ**. Les essais sur appareils physiques, les formats mobiles et
les cas d’erreur restent à exécuter avant toute validation de production.
