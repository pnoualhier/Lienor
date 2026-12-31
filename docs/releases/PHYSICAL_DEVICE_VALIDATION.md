# Lienor V1.5 — validation sur appareils physiques Android et iOS

**Date de l’état des lieux :** 2026-12-31 (UTC)

**Statut :** **NON VALIDÉ** — aucun appareil physique Android ou iOS n’est accessible depuis
l’environnement de travail.

> Cette grille est une procédure de recette manuelle, pas une preuve de fonctionnement sur
> téléphone. Les tests Chromium, les mocks Playwright et le micro simulé déjà documentés ne
> remplacent pas les essais ci-dessous.

## 1. Environnement et preuves disponibles

| Élément | Constat |
| :--- | :--- |
| Hôte de travail | Linux Debian 13 x86_64 ; ce n’est pas un téléphone et pas un serveur de production identifié |
| Android | `adb`, `fastboot` et appareil connecté absents ; aucun essai physique |
| iOS | `ideviceinfo`, `ios-deploy` et `xcrun` absents ; aucun iPhone/iPad accessible |
| Serveur de recette | Aucun domaine HTTPS de recette ou serveur Debian de production identifiable |
| Comptes | Aucun compte familial utilisé ; les comptes de test du laboratoire précédent étaient isolés |
| Captures/preuves physiques | Aucune capture ou journal physique disponible |

Les résultats antérieurs restent valables seulement pour leur périmètre :

- 9 tests Playwright Chromium, dont six routes avec API mockée et trois tests IndexedDB ;
- scénario Matrix SDK/Synapse de laboratoire : messages et médias chiffrés, avec trois
  limitations ACL média ;
- enregistrement Chromium avec périphérique micro simulé, sans envoi/réception entre deux
  utilisateurs et sans téléphone.

Voir `docs/releases/V1.5_FINAL_VALIDATION.md` pour les commandes et résultats exacts.

## 2. Prérequis de la recette manuelle

1. Utiliser deux comptes de test dédiés, sans données familiales réelles.
2. Déployer une instance de recette accessible en HTTPS avec un domaine stable, car
   l’installation PWA, le Service Worker, le micro et Web Push en dépendent.
3. Préparer un appareil Android avec Chrome et, si possible, un iPhone avec Safari.
4. Noter avant le premier essai : modèle, OS, navigateur, version de Lienor/commit, date et
   opérateur. Ne pas renseigner de mot de passe, jeton, Recovery Key ou endpoint Push dans
   ce document.
5. Pour chaque essai, conserver au maximum une capture expurgée ou un journal sans secret.
   Les résultats doivent être `réussi`, `échec`, `bloqué` ou `non applicable`, avec une date.

## 3. Procédure Android — Chrome

| ID | Étape manuelle | Résultat attendu à observer | Résultat observé |
| :--- | :--- | :--- | :--- |
| A01 | Ouvrir l’URL de recette dans Chrome Android | Page publique Lienor chargée en HTTPS, sans erreur de certificat | Non exécuté |
| A02 | Installer depuis le menu Chrome « Installer l’application » | Icône Lienor créée sur l’écran d’accueil | Non exécuté |
| A03 | Lancer depuis l’icône et vérifier `display-mode: standalone` | Ouverture en application, sans barre de navigation Chrome classique | Non exécuté |
| A04 | Se connecter avec le compte de test A | Session authentifiée, aucun jeton affiché ou journalisé | Non exécuté |
| A05 | Naviguer entre accueil, messages, profil et appareils | Les routes et permissions restent cohérentes | Non exécuté |
| A06 | Ouvrir une conversation privée existante | Historique et état de chiffrement sont affichés | Non exécuté |
| A07 | Envoyer un message texte de test depuis A vers B | Message chiffré envoyé et visible côté B | Non exécuté |
| A08 | Recevoir une réponse de B sur A | Réponse déchiffrée, sans erreur cryptographique | Non exécuté |
| A09 | Envoyer/recevoir une image et un document de test | Médias déchiffrés lisibles par le membre autorisé | Non exécuté |
| A10 | Fermer Chrome puis rouvrir Lienor | Session et conversation restaurées sans nouvelle connexion Matrix inutile | Non exécuté |
| A11 | Mettre l’application en arrière-plan pendant plusieurs minutes | Pas de perte de session ni de message en cours | Non exécuté |
| A12 | Réactiver l’application et synchroniser | Synchronisation Matrix reprise, historique à jour | Non exécuté |
| A13 | Redémarrer le téléphone puis rouvrir Lienor | Session persistante ou reconnexion explicite sans perte des clés | Non exécuté |
| A14 | Couper puis rétablir le réseau | Erreur compréhensible, file d’attente ou nouvelle tentative, sans faux succès | Non exécuté |
| A15 | Autoriser puis refuser la permission microphone | Refus explicité ; enregistrement possible seulement après autorisation | Non exécuté |
| A16 | Enregistrer, arrêter, écouter et annuler un vocal | Aperçu local, coupure du micro et annulation sans envoi | Non exécuté |
| A17 | Envoyer un vocal de A à B, puis le lire sur B | Média chiffré reçu, déchiffré et lu sur B | Non exécuté |
| A18 | Tester lecture, pause, reprise et progression du vocal | Contrôles audio fonctionnels et durée cohérente | Non exécuté |
| A19 | Activer les notifications et envoyer un test Push opaque | Notification reçue sans contenu privé ; ouverture vers la bonne route | Non exécuté |
| A20 | Tester application ouverte, arrière-plan et fermée | Comportement Push documenté séparément pour chaque état | Non exécuté |
| A21 | Déconnecter A puis reconnecter | Nettoyage local approprié et restauration contrôlée de la session | Non exécuté |
| A22 | Révoquer un appareil de test et vérifier les nouveaux messages | Ancien appareil ne reçoit plus les nouvelles clés ; copies déjà déchiffrées non effacées | Non exécuté |

## 4. Procédure iOS — Safari avec PWA installée

Les conditions iOS doivent être vérifiées sur le matériel réel. En particulier, Web Push
nécessite une version iOS/iPadOS compatible et l’installation sur l’écran d’accueil ; un onglet
Safari classique ne suffit pas. Ne pas transposer automatiquement les résultats Android.

| ID | Étape manuelle | Résultat attendu à observer | Résultat observé |
| :--- | :--- | :--- | :--- |
| I01 | Ouvrir l’URL de recette dans Safari iOS | Page publique Lienor chargée en HTTPS | Non exécuté |
| I02 | Choisir Partager → « Sur l’écran d’accueil » | PWA installée avec l’icône Apple prévue | Non exécuté |
| I03 | Lancer depuis l’écran d’accueil | Ouverture en mode application/standalone | Non exécuté |
| I04 | Se connecter avec le compte de test A | Session authentifiée, sans exposition de secret | Non exécuté |
| I05 | Naviguer entre les routes principales | Navigation et permissions cohérentes | Non exécuté |
| I06 | Ouvrir une conversation chiffrée | Historique et indicateur de chiffrement affichés | Non exécuté |
| I07 | Envoyer un message de A vers B et recevoir la réponse | Échange déchiffré dans les deux sens | Non exécuté |
| I08 | Envoyer/recevoir image et document | Médias lisibles par le membre autorisé | Non exécuté |
| I09 | Fermer Safari puis rouvrir la PWA | Session restaurée sans perte de clés | Non exécuté |
| I10 | Suspendre l’application puis la réactiver | Pas de perte de session ou de saisie | Non exécuté |
| I11 | Redémarrer l’iPhone puis rouvrir la PWA | Persistance ou reconnexion explicite documentée | Non exécuté |
| I12 | Couper/rétablir le réseau et réessayer | Reconnexion et file d’attente sans faux succès | Non exécuté |
| I13 | Refuser puis autoriser le microphone dans Safari | Refus compréhensible ; micro utilisable après autorisation | Non exécuté |
| I14 | Enregistrer un vocal et vérifier le format produit | Format Safari réellement observé, par exemple `audio/mp4`, sans le supposer | Non exécuté |
| I15 | Envoyer un vocal iOS vers Android et inversement | Lecture croisée réelle ou anomalie codec documentée | Non exécuté |
| I16 | Tester lecture, pause, reprise et progression | Contrôles audio fonctionnels sur Safari | Non exécuté |
| I17 | Installer la PWA puis autoriser les notifications | `PushManager` disponible uniquement si les conditions iOS sont réunies | Non exécuté |
| I18 | Recevoir une notification Push opaque et l’ouvrir | Notification sans clair ; destination exacte à observer, sans garantie universelle | Non exécuté |
| I19 | Tester Push application ouverte, arrière-plan et fermée | Résultats distincts consignés, y compris les limites de suspension iOS | Non exécuté |
| I20 | Déconnecter/reconnecter et révoquer un appareil | Session, clés et anciens contenus traités sans promesse d’effacement des copies | Non exécuté |

## 5. Grille de preuve à compléter

| Appareil | OS/version | Navigateur/version | Lienor commit | Essai IDs | Résultat | Date | Preuve expurgée |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Android à renseigner | À renseigner | Chrome à renseigner | À renseigner | A01–A22 | Non exécuté | — | — |
| iPhone à renseigner | iOS/iPadOS à renseigner | Safari à renseigner | À renseigner | I01–I20 | Non exécuté | — | — |

## 6. Anomalies et validations impossibles

- Aucune anomalie physique n’a été observée, car aucun essai physique n’a été effectué.
- Installation standalone, persistance après redémarrage, notifications, codecs vocaux et
  déchiffrement sur mobile restent non vérifiés.
- La validation Web Push réelle et le parcours vocal entre deux utilisateurs sont également
  dépendants de cette recette et d’un serveur de recette configuré.
- Aucune validation universelle Android/iOS ne doit être déduite d’un navigateur desktop.

**Conclusion :** la validation physique Android et iOS reste en attente. Cette procédure doit
être exécutée sur le matériel cible avant de changer le statut en `VALIDÉ`.
