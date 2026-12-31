# Lienor — Feuille de route et état de validation

> **Statut après les parties 1/2 et 2/2** : la conception et une grande partie du code V1 existent.
> Les phases 1 à 4 sont **partiellement implémentées** ; les échanges Matrix/E2EE ont été validés en laboratoire SDK/Chromium, mais pas sur appareils physiques ni sur le déploiement Debian de production.
> Les fonctionnalités V1.5 ne sont pas commencées.

---

## 1. Feuille de route progressive et état constaté

| Phase | État réel | Validation encore nécessaire |
| :---- | :------- | :-------------------------- |
| **Phase 0 — Architecture et conception** | **Terminée comme conception**, avec des documents parfois obsolètes en cours d’harmonisation | Revue humaine des choix de confidentialité, de domaine et de sauvegarde |
| **Phase 1 — Socle technique** | **Partiellement implémenté** : Docker Compose, FastAPI, Vite, Matrix SDK et Rust Crypto sont présents | PostgreSQL applicatif/Caddy et déploiement réels ; Synapse/Chromium de laboratoire déjà validés |
| **Phase 2 — Identités, invitations et sécurité** | **Partiellement implémenté** : comptes, sessions, invitations, RBAC, audit et migrations existent | Migrations sur base réelle, consommation atomique des invitations, isolation et provisionnement Matrix |
| **Phase 3 — Messagerie, médias et onboarding clés** | **Partiellement implémenté** : messagerie, pièces jointes, vocaux, SAS/SSSS et récupération sont codés | Parcours React/Playwright, appareils physiques et limite MSC3916 ; SDK/Chromium validés en laboratoire |
| **Phase 4 — PWA, notifications et Debian** | **Partiellement implémenté** : PWA, repli local opaque, test Web Push direct et scripts de déploiement existent | Push VAPID navigateur/mobile, Sygnal/événementiel, sauvegardes automatisées, TLS et restauration réelles |
| **Phase 5 — Évolutions optionnelles** | **Prévue pour une version ultérieure** | Décision humaine après usage familial réel ; hors périmètre V1.5 de cette mission |

## 2. Décisions techniques et limites d’implémentation

1. **Application familiale fermée** : le template Synapse a été validé avec le binaire 1.140 ; la whitelist de fédération vide bloque les domaines distants et seul le listener client est exposé. La configuration du serveur Debian reste à contrôler après déploiement.
2. **Séparation Synapse / FastAPI** : Synapse porte les identités Matrix, salons et messages E2EE. FastAPI gère ses propres comptes, sessions et rôles ; il stocke des hash Argon2id et peut transmettre un mot de passe à Synapse lors de l’inscription ou d’une réinitialisation.
3. **Double isolation PostgreSQL** : Docker Compose définit **deux conteneurs et deux volumes** (`postgres-app`/`lienor_app` et `postgres-matrix`/`synapse_db`), pas une instance unique.
4. **E2EE standardisée** : `matrix-js-sdk` et Rust Crypto/WASM sont utilisés côté client. Les échanges, la restauration et le SAS ont été validés en laboratoire SDK/Chromium ; les appareils physiques restent à tester.
5. **Chiffrement dès la création** : l’état `m.room.encryption` est injecté par le client et les salons chiffrés ont été validés sur Synapse réel de laboratoire.
6. **Protection IndexedDB** : les verrous et la séparation des bases sont implémentés ; la purge doit échouer explicitement si une suppression est bloquée, et non annoncer un faux succès.
7. **Récupération et vérification** : SAS, SSSS, Recovery Key, restauration et révocation ont été validés en laboratoire SDK/Chromium ; le parcours sur deux appareils physiques reste obligatoire.
8. **Pièces jointes** : le chiffrement client `AES-256-CTR` + `SHA-256` est testé unitairement et sur Synapse réel de laboratoire. MSC3916 exige un jeton mais ne fournit pas d’ACL par salon ; cette limite est documentée.
9. **Notifications** : le test Web Push direct et le repli local opaque sont implémentés. **Sygnal et l’envoi événementiel Matrix ne sont pas déployés.** Les heures silencieuses locales ne constituent pas une garantie serveur sans fuseau horaire par appareil.
10. **Synchronisation** : l’API classique `/_matrix/client/v3/sync` est utilisée ; MSC4186 reste différé.
11. **Appels audio/vidéo** : hors V1, à réexaminer en phase 5.
12. **Déploiement Debian** : Docker Compose et Caddy sont présents, mais les tags d’images ne sont pas tous figés. Les sauvegardes chiffrées 3-2-1 et les scripts `backup.sh`/`restore-check.sh` ne sont pas implémentés/testés.

## 3. Points restant à valider avant production ou V1.5

1. Exécuter les migrations sur une copie de base réelle et vérifier la migration `0002` sans verrouiller les comptes existants.
2. Contrôler sur le Synapse Debian de production la fédération, l’inscription publique et MSC3916 ; refaire les parcours physiques SAS/SSSS/récupération sur deux appareils.
3. Tester Web Push avec de vraies clés VAPID sur Chrome/Android et Safari/iOS installé en PWA ; ne pas utiliser de clés fictives.
4. Tester les messages vocaux et la coupure effective du microphone sur mobile.
5. Définir et tester une procédure de sauvegarde chiffrée hors site ainsi qu’une restauration à blanc.
6. Confirmer le domaine final, la politique de visibilité des invités et les heures silencieuses avec fuseau horaire par appareil.
7. Résoudre les anomalies importantes restantes recensées dans le rapport de pré-validation avant de déclarer la V1 stable.

> **État** : la partie 2/2 de pré-validation est terminée en laboratoire. Les validations listées ci-dessus restent nécessaires avant production.
> Aucune nouvelle fonctionnalité V1.5 ne doit être déduite de cette feuille de route.
