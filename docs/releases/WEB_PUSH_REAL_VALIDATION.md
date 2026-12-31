# Lienor V1.5 — validation réelle de Web Push

**Date de l’analyse :** 2026-12-31 (UTC)

**Statut du parcours complet B → A :** **ÉCHEC**

**Statut des essais sur appareil réel :** **NON VALIDÉ**

> Le constat d’échec ne repose pas sur l’absence de téléphone : l’implémentation inspectée ne
> contient pas de déclencheur serveur qui transforme un événement Matrix en envoi Web Push.
> Les essais de réception sur appareil réel sont en outre impossibles dans cet environnement.

## 1. Environnement et preuves existantes

| Élément | Résultat |
| :--- | :--- |
| Appareil Android/iOS réel | Non accessible |
| Navigateur avec abonnement Push réel | Non obtenu dans les contextes de test Chromium |
| Clés VAPID de production | Non utilisées ; une paire EC P-256 temporaire isolée avait servi aux tests API |
| Réception par un fournisseur Push | Non observée |
| Tests antérieurs | Configuration VAPID, préférences, heures silencieuses et API de test avec mocks |
| Test micro/vocal | Sans rapport avec la réception Push ; ne pas le compter comme preuve Push |

Les tests antérieurs ne valident pas le parcours complet demandé. Voir
`docs/releases/V1.5_FINAL_VALIDATION.md` pour les résultats exacts.

## 2. Constat d’implémentation

### Éléments présents

- `src/services/notificationsService.ts` gère les préférences, les permissions, l’abonnement
  `PushManager` et l’enregistrement de l’endpoint côté FastAPI.
- `backend/app/api/v1/endpoints/notifications.py` expose les abonnements, les préférences
  et `POST /api/v1/notifications/test`.
- L’endpoint de test construit un payload opaque et appelle `pywebpush` pour les abonnements
  actifs du compte.
- `src/sw.ts` gère les événements `push` et `notificationclick` avec une URL same-origin.
- `src/store/MatrixContext.tsx` peut afficher un repli local opaque quand un événement arrive
  alors que le document est masqué.

### Anomalie fonctionnelle constatée

Le seul appel effectif à `pywebpush` dans le backend est dans `send_test_push`, route
`/notifications/test`. Aucun service Sygnal, consommateur Matrix ou autre déclencheur serveur
appelle cet envoi lorsqu’un message de Bob arrive pour Alice. `docker-compose.yml` ne définit
pas de tel service. Le repli local dans `MatrixContext.tsx` n’envoie pas de notification Web
Push serveur.

Par conséquent, le scénario « Bob envoie un message → le serveur déclenche une notification →
Alice la reçoit » n’est pas implémenté dans le dépôt inspecté. Ce point doit faire l’objet
d’une mission de développement séparée et autorisée ; il n’a pas été corrigé dans cette mission
de validation.

## 3. Scénario demandé, étape par étape

| Étape | Scénario | Preuve disponible | Statut |
| :--- | :--- | :--- | :--- |
| 1 | Alice autorise les notifications sur son appareil | Aucun essai physique | Non validé |
| 2 | Le navigateur crée un abonnement Push | Tentatives Chromium sans abonnement exploitable | Non validé |
| 3 | L’abonnement est enregistré côté serveur | Tests API avec mocks uniquement | Validé partiellement |
| 4 | Bob envoie un message à Alice | Échange Matrix de laboratoire possible, sans lien Push | Validé partiellement |
| 5 | Le serveur déclenche une notification | Aucun déclencheur événementiel dans le dépôt | **Échec** |
| 6 | Le fournisseur Push transmet la notification | Aucun essai réel | Non validé |
| 7 | L’appareil d’Alice reçoit la notification | Aucun appareil réel | Non validé |
| 8 | Alice ouvre la notification | Aucun essai réel ; le test actuel pointe vers `/parametres` | Non validé |
| 9 | L’application ouvre la bonne conversation | Aucune correspondance événement → conversation validée | Non validé |

## 4. Situations complémentaires

| Situation | Analyse/code | Validation réelle |
| :--- | :--- | :--- |
| Application ouverte | Repli local possible ; Push serveur non déclenché | Non exécuté |
| Application en arrière-plan | Repli local conditionné à la visibilité ; Push non déclenché | Non exécuté |
| Application fermée | Service Worker présent, mais aucun événement Matrix → Push | Non exécuté |
| Session expirée | Cleanup 401 testé dans le frontend ; réception Push non testée | Non exécuté |
| Utilisateur déconnecté | Désabonnement local/server prévu ; aucun essai fournisseur | Non exécuté |
| Abonnement révoqué | Le code de test marque `is_active=false` sur réponse 404/410 | Non exécuté avec un fournisseur réel |
| Abonnement expiré | Même limite ; aucun journal fournisseur réel | Non exécuté |
| Plusieurs appareils | La route de test itère les abonnements du compte | Non exécuté sur appareils réels |
| Suppression d’un abonnement | Route DELETE et `unsubscribe()` présents | Non exécuté de bout en bout |
| Renouvellement d’un abonnement | Mise à jour de l’endpoint/clés prévue | Non exécuté de bout en bout |

## 5. Confidentialité

- Le payload de test est opaque et ne contient pas de texte de message privé.
- Les préférences serveur forcent `include_preview=false`.
- Aucun payload propre à un événement Matrix n’existe dans le dépôt : la confidentialité du
  futur payload événementiel ne peut donc pas être validée.
- Aucune clé privée VAPID, Recovery Key, access token ou endpoint sensible ne doit être copié
  dans les journaux ou ce rapport.
- L’URL de navigation doit rester same-origin et ne pas contenir de contenu de message.

## 6. Compatibilité à tester séparément

| Plateforme | Statut | Conditions et points à observer |
| :--- | :--- | :--- |
| Chrome Android | Non validé | Installation PWA, permission, arrière-plan/fermeture, ouverture de notification |
| Autres navigateurs Android | Non validé | Ne pas généraliser depuis Chrome |
| Safari iOS en PWA | Non validé | iOS/iPadOS compatible, installation écran d’accueil, suspension et ouverture |
| Navigateurs desktop | Non validé | Service Worker, permission et comportement multi-onglets |

## 7. Procédure à exécuter après correction du déclencheur

1. Déployer une instance de recette avec de vraies clés VAPID protégées et un domaine HTTPS.
2. Installer la PWA sur un appareil de test et autoriser les notifications.
3. Vérifier que l’abonnement apparaît dans `/api/v1/notifications/subscriptions` sans
   afficher l’endpoint dans un rapport public.
4. Faire envoyer un message opaque de Bob à Alice et observer le consommateur serveur, sans journaliser
   le contenu du message.
5. Vérifier la réception sur Alice dans les états ouvert, arrière-plan et fermé.
6. Ouvrir la notification et vérifier la conversation exacte, sans donnée sensible dans l’URL.
7. Répéter avec plusieurs appareils, session expirée, déconnexion, suppression, expiration 404/410
   et renouvellement.
8. Conserver les codes HTTP du fournisseur de façon expurgée et distinguer chaque résultat.

## 8. Conclusion

Le parcours complet ne peut pas être déclaré validé. Le statut **ÉCHEC** signale l’absence du
déclencheur serveur événementiel ; les validations matérielles restent en outre **NON VALIDÉES**.
Une correction de développement et une recette réelle sont nécessaires avant de pouvoir changer
ce statut.
