# Lienor — Feuille de route et état de validation

> **Statut après la clôture de pré-validation V1.5** : la base V1 et les correctifs de
> consolidation sont implémentés. Les échanges Matrix/E2EE, les états de sauvegarde des clés,
> les tests Playwright/Chromium et les restaurations Docker isolées ont été éprouvés.
> Les validations physiques Android/iOS, le déploiement Debian/TLS de production, Web Push
> réel et l’ACL Matrix par salon restent explicitement ouverts. Aucune nouvelle fonctionnalité
> métier V1.5 n’a été développée pendant cette clôture.

---

## 1. Feuille de route progressive et état constaté

| Phase | État réel | Validation encore nécessaire |
| :---- | :------- | :-------------------------- |
| **Phase 0 — Architecture et conception** | **Terminée comme conception**, avec des documents parfois obsolètes en cours d’harmonisation | Revue humaine des choix de confidentialité, de domaine et de sauvegarde |
| **Phase 1 — Socle technique** | **Implémenté et testé en laboratoire isolé** : Compose, FastAPI, Vite, Matrix SDK/Rust Crypto, healthchecks et séparation PostgreSQL validés | Déploiement Debian/TLS/Caddy de production et migration d’une copie de base réelle |
| **Phase 2 — Identités, invitations et sécurité** | **Partiellement implémenté** : comptes, sessions, invitations, RBAC, audit et migrations existent ; cleanup 401 corrigé | Migrations sur base réelle, consommation atomique des invitations, isolation et provisionnement Matrix |
| **Phase 3 — Messagerie, médias et onboarding clés** | **Partiellement implémenté** : messagerie, médias/vocaux, SAS/SSSS, récupération et états asynchrones de backup sont codés ; Playwright et SDK de laboratoire exécutés | Appareils physiques, parcours vocal complet et limite MSC3916 (ciphertext accessible à un non-membre authentifié) |
| **Phase 4 — PWA, notifications et Debian** | **Partiellement implémenté** : PWA, repli local opaque, API VAPID, enregistrement Chromium et restaurations isolées validés | Réception Web Push réelle, mobile/iOS, Sygnal/événementiel, sauvegardes automatisées et TLS réel |
| **Phase 5 — Évolutions optionnelles** | **Prévue pour une version ultérieure** | Décision humaine après usage familial réel ; hors périmètre V1.5 de cette mission |

## 2. Décisions techniques et limites d’implémentation

1. **Application familiale fermée** : le template Synapse a été validé avec le binaire 1.140 ; la whitelist de fédération vide bloque les domaines distants et seul le listener client est exposé. La configuration du serveur Debian reste à contrôler après déploiement.
2. **Séparation Synapse / FastAPI** : Synapse porte les identités Matrix, salons et messages E2EE. FastAPI gère ses propres comptes, sessions et rôles ; il stocke des hash Argon2id et peut transmettre un mot de passe à Synapse lors de l’inscription ou d’une réinitialisation.
3. **Double isolation PostgreSQL** : Docker Compose définit **deux conteneurs et deux volumes** (`postgres-app`/`lienor_app` et `postgres-matrix`/`synapse_db`), pas une instance unique.
4. **E2EE standardisée** : `matrix-js-sdk` et Rust Crypto/WASM sont utilisés côté client. Les échanges Alice/Bob, les médias et une séquence réelle d’état de backup ont été validés en laboratoire SDK ; les appareils physiques restent à tester.
5. **Chiffrement dès la création** : l’état `m.room.encryption` est injecté par le client et les salons chiffrés ont été validés sur Synapse réel de laboratoire.
6. **Protection IndexedDB** : les verrous et la séparation des bases sont implémentés. Le cache hors ligne v2 exclut les objets média et leurs clés ; les timelines v1 sont purgés une fois. Les clés d’albums sont isolées par `(ownerId, albumId)` et les anciennes clés non scopées sont écartées. Une suppression bloquée reste une erreur visible.
7. **Récupération et vérification** : les mécanismes SAS/SSSS/Recovery Key existent et des validations SDK/Chromium antérieures sont documentées ; la séquence d’état asynchrone du backup a aussi été testée sur Synapse réel. Le parcours complet sur deux appareils physiques reste obligatoire.
8. **Pièces jointes** : le chiffrement client `AES-256-CTR` + `SHA-256` est testé unitairement et sur Synapse réel de laboratoire, avec identifiants modifiés refusés et jeton révoqué refusé. MSC3916 exige un jeton mais ne fournit pas d’ACL par salon : un non-membre authentifié peut encore recevoir le ciphertext avec un MXC connu ; cette limite n’est pas masquée.
9. **Notifications** : l’API VAPID, les préférences et les heures silencieuses ont été testées avec une paire EC P-256 isolée ; l’enregistrement vocal a été testé dans Chromium avec micro simulé. **La réception Web Push réelle n’a pas été validée**, Sygnal/l’envoi événementiel Matrix n’est pas déployé et les heures silencieuses locales ne constituent pas une garantie serveur sans fuseau horaire par appareil.
10. **Synchronisation** : l’API classique `/_matrix/client/v3/sync` est utilisée ; MSC4186 reste différé.
11. **Appels audio/vidéo** : hors V1, à réexaminer en phase 5.
12. **Déploiement Debian** : Docker Compose, healthchecks, séparation des bases, Alembic et restaurations isolées ont été validés. Le déploiement Debian/TLS réel reste à faire ; les tags d’images ne sont pas tous figés et les sauvegardes chiffrées 3-2-1 avec `backup.sh`/`restore-check.sh` ne sont pas implémentées.

## 3. Points restant à valider avant production ou V1.5

1. Exécuter les migrations sur une copie de base réelle et vérifier les migrations sans verrouiller les comptes existants.
2. Contrôler sur le Synapse Debian de production la fédération, l’inscription publique et MSC3916 ; traiter ou documenter formellement l’absence d’ACL média par salon.
3. Refaire les parcours physiques SAS/SSSS/récupération, multi-appareils et révocation sur deux appareils Android/iOS.
4. Tester Web Push avec de vraies clés VAPID sur Chrome/Android et Safari/iOS installé en PWA ; ne pas utiliser de clés fictives ni déclarer iOS validé sans iPhone réel.
5. Tester l’envoi, la réception, le déchiffrement et la lecture croisée des messages vocaux, ainsi que la coupure effective du microphone sur mobile.
6. Définir et tester une procédure de sauvegarde chiffrée hors site ainsi qu’une restauration à blanc ; ne pas confondre restauration PostgreSQL et récupération des clés E2EE.
7. Confirmer le domaine final, la politique de visibilité des invités et les heures silencieuses avec fuseau horaire par appareil.
8. Conserver le run GitHub Actions du commit de correctifs `4b8548d` (`53033261727`, vert)
   et exécuter un run distinct pour le commit de finalisation du rapport de clôture.

> **État** : la clôture technique est documentée dans `docs/releases/V1.5_FINAL_VALIDATION.md`.
> Les validations listées ci-dessus restent nécessaires avant production ; elles ne sont pas
> déclarées réussies par les tests locaux. Aucune nouvelle fonctionnalité V1.5 ne doit être
> déduite de cette feuille de route.
