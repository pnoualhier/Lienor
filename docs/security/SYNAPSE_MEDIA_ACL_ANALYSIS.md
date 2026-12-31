# Lienor — analyse de la limite ACL des médias Synapse

**Date de l’analyse :** 2026-12-31 (UTC)

**Version analysée :** Synapse `1.140.0`, configuration Lienor `enable_authenticated_media: true`

**Statut de la validation :** **VALIDÉ PARTIELLEMENT**

> Cette analyse ne modifie pas le comportement Matrix. Elle distingue les résultats du
> laboratoire précédent, l’inspection du code source et les scénarios non exécutés.

## 1. Résumé technique

MSC3916 authentifie les requêtes de téléchargement de médias. Il ne fournit pas, à lui seul,
un contrôle d’autorisation par salon. Dans Synapse 1.140, l’endpoint
`/_matrix/client/v1/media/download/{serverName}/{mediaId}` :

1. appelle `auth.get_user_by_req(request, allow_guest=True)` pour exiger un utilisateur ou un
   invité authentifié ;
2. transmet ensuite `serverName` et `mediaId` au media repository ;
3. ne transmet aucun `roomId` et ne vérifie pas l’appartenance de l’utilisateur à un salon.

Le media repository recherche le média par son identifiant et le sert. Un MXC connu agit donc
comme un identifiant de capacité pour le **ciphertext**, pas comme une preuve d’appartenance à
une conversation. Le chiffrement E2EE protège le clair, mais ne transforme pas cette limite en
contrôle d’accès serveur.

### Sources primaires consultées

- Synapse 1.140.0, `synapse/rest/client/media.py`, `DownloadResource` :
  https://github.com/element-hq/synapse/blob/v1.140.0/synapse/rest/client/media.py
- Synapse 1.140.0, `synapse/media/media_repository.py`, `get_local_media` :
  https://github.com/element-hq/synapse/blob/v1.140.0/synapse/media/media_repository.py
- Synapse 1.140.0, `synapse/config/repository.py` et `synapse/config/ratelimiting.py` :
  https://github.com/element-hq/synapse/blob/v1.140.0/synapse/config/repository.py
- MSC3916, notamment les sections « Authentication on all endpoints » et les limites futures :
  https://github.com/matrix-org/matrix-spec-proposals/blob/main/proposals/3916-authentication-for-media.md
- API d’administration des médias Synapse :
  https://element-hq.github.io/synapse/latest/admin_api/media_admin_api.html

## 2. Reproduction déjà observée

Le scénario `deploy/scripts/verify-e2ee-integration.ts` a été exécuté précédemment sur une
instance Synapse/PostgreSQL isolée avec des comptes de test. Il n’a pas été relancé dans cette
mission ciblée.

| Scénario | Résultat observé précédemment | Portée |
| :--- | :--- | :--- |
| Membre Bob télécharge un média chiffré | HTTP réussi, déchiffrement octet par octet | Test SDK/Synapse réel de laboratoire |
| Eve, non-membre, rejoint le salon ou lit l’historique | Join et historique refusés | Contrôle Matrix du salon |
| Eve, non-membre, connaît le MXC | HTTP `200` pour document, audio et image | **Limitation confirmée** : ciphertext uniquement |
| Requête sans authentification | Requête refusée (`401`, `403` ou `404` selon le chemin ; code exact non consigné) | Authentification requise |
| Identifiant média modifié | HTTP `404` pour les trois types testés | Ne prouve pas une ACL par salon |
| Jeton Eve révoqué puis URL réutilisée | Requête refusée (`401` ou `403` ; code exact non consigné) | Révocation du jeton, pas test complet d’un utilisateur révoqué |
| Média chiffré | Le serveur ne fournit pas le clair sans les métadonnées `EncryptedFile` | Protection E2EE du contenu |

Le résultat global du script était `PARTIEL AVEC LIMITATIONS`, et non une validation d’ACL par
salon.

## 3. Matrice des scénarios demandés

| Scénario | Résultat à documenter | Statut de la preuve |
| :--- | :--- | :--- |
| Membre avec accès autorisé | Téléchargement et déchiffrement fonctionnels | Validé en laboratoire SDK |
| Non-membre connaissant le MXC | HTTP `200` pour le ciphertext | Limitation réelle observée |
| Utilisateur non authentifié | Accès refusé | Observé précédemment ; code HTTP exact non consigné |
| Utilisateur révoqué | Jeton révoqué refusé ; révocation complète du compte/appareil non retestée | Validé partiellement |
| Média supprimé | Aucun résultat d’essai ; API admin de suppression existante | Non validé |
| Média chiffré | Serveur ne fournit que le ciphertext sans les métadonnées de déchiffrement | Validé dans le périmètre E2EE |
| Média non chiffré | Aucun test d’injection dans cette exécution ; risque de lecture du clair pour tout utilisateur authentifié possédant le MXC | Non validé, risque élevé |
| Ancien média ou événement redacté | Aucun test de suppression/redacté ; ne pas supposer une purge automatique | Non validé |
| Abus de bande passante/stockage | Aucun test de charge ; limites natives partielles, non configurées spécifiquement | Non validé |

## 4. Risques réels et risques théoriques

### Risques réels

1. **Divulgation du ciphertext** à tout utilisateur authentifié qui connaît un MXC, même sans
   appartenance au salon. Cela expose aussi des métadonnées de média selon la réponse HTTP.
2. **Exposition du clair si un média non chiffré existe.** Un client conforme à Lienor refuse le
   repli en clair dans un salon chiffré, mais cela ne protège pas contre un client
   malveillant, une ancienne version ou un média importé sans chiffrement.
3. **Conservation des médias.** La redaction d’un événement ne doit pas être assimilée à une
   suppression du fichier. Synapse propose des API d’administration de suppression/quarantaine
   et une rétention configurable, mais leur effet sur les anciens MXC doit être testé.
4. **Consommation abusive.** Un utilisateur authentifié peut répétitivement télécharger un média
   connu. La configuration actuelle ne définit pas de quota de téléchargement local par salon.

### Risques théoriques ou conditionnels

- Le MXC est haute entropie ; l’attaque par devinette n’est pas démontrée. Le risque principal
  est la fuite d’un MXC existant via les événements, liens, journaux ou copies.
- Un administrateur peut lire les ciphertexts et les métadonnées de stockage, mais ne peut pas
  déchiffrer un média E2EE sans les clés côté client. Un média non chiffré serait en revanche
  lisible par l’administrateur du stockage.
- Les copies déjà téléchargées/déchiffrées sur un appareil ou dans une sauvegarde ne sont pas
  recallées par la révocation d’un utilisateur.

## 5. Contrôles Synapse existants et leurs limites

| Contrôle | Ce qu’il fait | Ce qu’il ne fait pas |
| :--- | :--- | :--- |
| `enable_authenticated_media: true` | Marque les nouveaux médias comme authentifiés et ferme les endpoints historiques non authentifiés | Ne vérifie pas l’appartenance au salon sur les endpoints client authentifiés |
| `rc_media_create` | Limite la création d’identifiants MXC via `/_matrix/media/v1/create` | Ne limite pas les téléchargements de médias locaux existants |
| `remote_media_download_per_second` / burst | Limite le téléchargement de médias distants par IP | Ne constitue pas une ACL locale par salon |
| `max_upload_size` | Limite la taille d’un upload individuel | Ne limite pas la bande passante de téléchargement ni le stockage total |
| `media_upload_limits` | Peut limiter les octets uploadés par utilisateur sur une période | Ne fournit pas de contrôle d’accès par salon |
| `media_retention` | Peut purger les médias locaux/cache après inactivité | Ne supprime pas automatiquement tous les médias anciens ou les événements redactés et peut affecter l’historique |
| API admin media | Permet suppression, quarantaine et purge administrative | Nécessite une procédure et des tests ; ne change pas la règle de lecture par MXC |

La configuration Lienor actuelle active l’authentification des médias et fixe la taille maximale
d’upload, mais ne personnalise pas de quota de téléchargement, de rétention ou de limites
d’upload par période.

## 6. Solutions étudiées

| Option | Sécurité | Compatibilité Matrix/clients | Impact médias existants | Maintenance/régression | Avis |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **A. Documenter la limite** | Ne corrige rien | Aucune modification | Aucun | Faible | Acceptable seulement avec acceptation explicite du risque et serveur fermé |
| **B. Protections serveur complémentaires** | Limitation de débit, quotas, rétention, supervision et procédure admin | Compatible si elles ne bloquent pas les endpoints standards | À tester sur copie ; rétention peut affecter l’historique | Moyenne | **Recommandation principale**, sans prétendre obtenir une ACL par salon |
| **C. Contrôle strict compatible Matrix** | Pourrait réduire l’accès au ciphertext | Nécessite une correspondance événement/MXC, un proxy ou un media repository externe ; MSC3911 ne doit pas être supposé disponible | Migration et historique complexes | Élevée, risque de régression | À étudier seulement si une ACL stricte est un besoin bloquant |
| **D. Risque bloquant avant production** | Approprié si des médias en clair ou des utilisateurs non fiables doivent être exclus | Pas de correction immédiate fournie | Nécessite une décision de conception | Bloquant tant que non résolu | À choisir si le modèle de confiance ne permet pas de résidu ciphertext |

Un proxy qui devinerait le salon à partir du MXC ou qui créerait des URLs signées sans index
fiable des événements serait incompatible avec les clients standards et difficile à maintenir.
Aucune telle implémentation n’est recommandée dans cette mission.

## 7. Recommandation finale

**Recommandation principale : B — ajouter des protections serveur complémentaires sans modifier
le protocole Matrix.**

Actions proposées, à réaliser et tester séparément :

1. Conserver `enable_authenticated_media: true` ; ne pas le désactiver pour « simplifier » les
   tests, car cela rouvrirait les endpoints historiques non authentifiés.
2. Définir avec le propriétaire une politique de rétention et de quotas d’upload/téléchargement,
   puis tester `rc_media_create`, `media_upload_limits`, `media_retention` et, si le module est
   disponible, une limitation de débit au reverse proxy sur une copie isolée. Ces contrôles
   réduisent les abus mais ne créent pas d’ACL par salon.
3. Ajouter une procédure d’administration pour suppression/quarantaine des médias et vérifier
   les anciens MXC, les événements redactés et les médias historiques avant toute purge.
4. Maintenir l’interdiction applicative des pièces jointes en clair dans les salons chiffrés et
   tester un client malveillant dans un environnement isolé.
5. Documenter que le serveur est fermé à des membres de famille de confiance et que les
   ciphertexts restent accessibles aux autres comptes authentifiés possédant le MXC.

**Condition de bascule vers D :** si le modèle de production autorise des comptes authentifiés
non fiables, accepte des médias non chiffrés, ou exige un contrôle strict d’accès au ciphertext,
cette limite doit être traitée comme bloquante avant production. Dans ce cas, une solution C
compatible Matrix devra être conçue et migrée séparément ; il ne faut pas improviser un proxy.

## 8. Actions correctives et validations restantes

- Aucun changement de code ou de configuration n’a été appliqué dans cette mission.
- Tester les scénarios média supprimé, média non chiffré, ancien média/redacté, utilisateur
  révoqué complet et abus de bande passante sur une instance isolée.
- Faire accepter formellement la réserve par le propriétaire ou choisir l’option D avant la
  mise en production.
- Ne pas présenter E2EE comme un substitut au contrôle d’accès serveur.

**Conclusion :** le comportement est reproductible et compris, mais la validation complète de
l’ACL reste partielle. La recommandation B est conditionnelle au modèle de confiance familial
et à l’absence de médias en clair ; à défaut, la limite doit bloquer la production.
