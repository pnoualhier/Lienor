# Lienor V1.5 — validation d’un déploiement Debian de production

**Date de l’état des lieux :** 2026-12-31 (UTC)

**Statut Debian réel + TLS :** **NON VALIDÉ**

**Statut sauvegardes hors site :** **NON VALIDÉ**

> Aucun serveur Debian de production, nom de domaine public, certificat Let’s Encrypt ou
> accès SSH vers une cible n’a été identifié. L’hôte Debian 13 de travail ne constitue pas,
> à lui seul, une validation de ce déploiement.

## 1. Ce qui a réellement été exécuté

Les tests suivants appartenaient au laboratoire Docker isolé de la pré-validation :

- cinq services (`postgres-app`, `postgres-matrix`, `synapse`, `backend`, `frontend`)
  `running` et `healthy` après redémarrage ;
- séparation des bases `lienor_app` et `synapse_db`, avec les collations attendues ;
- tête Alembic unique `0004_modular_family_platform` et génération SQL hors ligne de
  462 lignes ;
- healthchecks backend, Synapse et frontend sains ;
- configuration Caddy validée syntaxiquement, sans certificat public réel ;
- dumps et restaurations dans des bases isolées : sondes applicative et Matrix, revision
  Alembic et tables Matrix principales retrouvées.

Ces résultats ne sont pas une installation sur un serveur Debian cible, une validation TLS
public, une reprise après redémarrage du serveur ou une sauvegarde hors site. Les ressources
du laboratoire ont été supprimées après capture des preuves.

## 2. Environnement de recette requis

| Élément | État constaté |
| :--- | :--- |
| Hôte de travail | Debian 13 x86_64, sans configuration de déploiement Lienor |
| Serveur Debian cible | Non accessible/identifié |
| Domaine de test HTTPS | Non fourni |
| Certificat TLS public | Non émis/testé |
| Fichier `.env` de recette | Absent ; aucun secret lu ou affiché |
| Comptes utilisateur de test | À créer exclusivement sur l’instance de recette |
| Sauvegarde hors site | Non configurée et non testée |

## 3. Recette d’installation prête à exécuter

Les commandes ci-dessous sont une procédure à adapter à une cible explicite. Elles ne doivent
pas être exécutées sur une installation contenant des données à conserver sans sauvegarde
préalable et environnement de destination isolé.

### 3.1 Préparer la cible

```bash
# À exécuter sur le serveur Debian cible, après vérification du domaine et des DNS.
sudo apt update && sudo apt upgrade -y
sudo apt install -y ca-certificates curl gnupg git openssl python3 python3-venv \
  python3-httpx ufw fail2ban docker-ce docker-ce-cli containerd.io \
  docker-buildx-plugin docker-compose-plugin

# Vérifier Docker Compose sans afficher de secret.
docker compose version
```

Installer Docker selon le guide officiel Debian si les paquets ne sont pas déjà disponibles.
Ouvrir uniquement SSH, HTTP pour ACME et HTTPS dans le pare-feu. Ne pas publier les ports
internes PostgreSQL, FastAPI ou Synapse.

### 3.2 Initialiser une installation de test

```bash
cd /opt/lienor
chmod +x deploy/scripts/init-env.sh deploy/scripts/verify-stack.sh
./deploy/scripts/init-env.sh <DOMAIN_DE_TEST> <EMAIL_DE_TEST>
./deploy/scripts/init-env.sh --check
docker compose --env-file .env config -q
docker compose build
docker compose up -d
docker compose ps
./deploy/scripts/verify-stack.sh
```

`<DOMAIN_DE_TEST>` et `<EMAIL_DE_TEST>` sont des variables à remplacer par les valeurs de
recette, jamais par des valeurs de production copiées dans ce document. Le script ne doit pas
écraser un `.env` existant.

### 3.3 Contrôler les services, les bases et les migrations

```bash
docker compose ps
docker compose logs --tail=100 backend synapse reverse-proxy

docker compose exec backend alembic current
docker compose exec backend alembic heads

docker compose exec postgres-app sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
docker compose exec postgres-matrix sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

Vérifier manuellement dans les bases de test que les schémas applicatif et Matrix restent
séparés. Ne pas afficher les mots de passe, jetons ou clés dans les journaux.

### 3.4 Vérifier TLS et l’exposition réseau

Définir le domaine de recette, puis adapter les commandes :

```bash
DOMAIN_DE_TEST='matrix-recette.example.org'  # Remplacer par le domaine réel de recette
curl -I "https://${DOMAIN_DE_TEST}/"
curl -I "https://${DOMAIN_DE_TEST}/api/v1/health"
openssl s_client -connect "${DOMAIN_DE_TEST}:443" -servername "$DOMAIN_DE_TEST" </dev/null
```

Contrôler :

- chaîne de certificat, émetteur, dates de validité et renouvelable ACME ;
- redirection HTTP → HTTPS et en-têtes de sécurité ;
- absence d’accès public aux routes `/_synapse/admin/*` et aux ports internes ;
- présence du certificat dans le volume Caddy persistant après redémarrage.

### 3.5 Tester les parcours utilisateur et Matrix

Créer uniquement des comptes de test Alice, Bob et Eve sur cette instance. Exécuter, depuis
un poste disposant des dépendances Bun :

```bash
MATRIX_URL="https://<DOMAIN_DE_TEST>" \
TEST_USER_A=test_alice TEST_PASS_A='<SECRET_DE_TEST>' \
TEST_USER_B=test_bob TEST_PASS_B='<SECRET_DE_TEST>' \
TEST_USER_C=test_eve TEST_PASS_C='<SECRET_DE_TEST>' \
bun deploy/scripts/verify-e2ee-integration.ts
```

Le script crée des salons et des messages : ne l’utiliser que sur des comptes et une instance
de test. Conserver le résultat `PARTIEL AVEC LIMITATIONS` si l’ACL média Synapse demeure ;
ne pas le présenter comme une validation E2EE globale.

Tester également manuellement une connexion FastAPI, une conversation, un média chiffré et
la déconnexion/reconnexion. Ne pas utiliser de comptes ou données familiales réels.

### 3.6 Redémarrer et vérifier la reprise

```bash
docker compose restart
docker compose ps
./deploy/scripts/verify-stack.sh
```

Pour un test de redémarrage du serveur complet, utiliser uniquement une machine de recette :
redémarrer le système, attendre les healthchecks, vérifier les volumes, les migrations, TLS,
une connexion et une conversation Matrix. Conserver les journaux expurgés.

## 4. Grille de recette Debian/TLS

| ID | Test | Résultat attendu | Statut |
| :--- | :--- | :--- | :--- |
| D01 | Installer les dépendances sur Debian cible | Versions et installation documentées | Non exécuté |
| D02 | Déployer Compose | Services démarrés et healthchecks sains | Non exécuté |
| D03 | Vérifier PostgreSQL applicatif et Matrix | Deux bases séparées et accessibles | Non exécuté |
| D04 | Vérifier Alembic | Tête unique, aucune migration destructive | Non exécuté |
| D05 | Vérifier les communications internes | Backend/Synapse/frontend joignables selon le réseau prévu | Non exécuté |
| D06 | Vérifier HTTPS et les certificats | Chaîne TLS valide, renouvellement et redirections contrôlés | Non exécuté |
| D07 | Tester une connexion utilisateur de test | Session FastAPI et Matrix cohérentes | Non exécuté |
| D08 | Tester une conversation Matrix | Messages chiffrés et déchiffrement effectifs | Non exécuté |
| D09 | Tester les médias chiffrés | aller-retour document/audio/image et intégrité | Non exécuté |
| D10 | Redémarrer le serveur de recette | Reprise des services, volumes et sessions selon le comportement documenté | Non exécuté |
| D11 | Effectuer une sauvegarde | Archives SQL/volumes/chiffrement disponibles et lisibles | Non exécuté |
| D12 | Restaurer dans un environnement isolé | Bases et volumes restaurés sans toucher à la source | Non exécuté |
| D13 | Vérifier l’intégrité restaurée | Sondes, revision Alembic, tables et login de test réussis | Non exécuté |
| D14 | Contrôler secrets dans Git, journaux et exposition publique | Aucun secret réel détecté ni affiché | Non exécuté |

## 5. Stratégie de sauvegarde hors site recommandée

Cette section est une **recommandation de conception**, pas une configuration existante.
Aucun script `backup.sh`, dépôt distant chiffré ou restauration hors site n’est actuellement
configuré dans le dépôt.

### Données à inclure dans une même cohérence de sauvegarde

1. Base PostgreSQL applicative `lienor_app`.
2. Base PostgreSQL Matrix `synapse_db`.
3. Volume `synapse_config`, notamment `homeserver.yaml` et la clé de signature Synapse.
4. Volume `synapse_media` pour les médias Matrix, y compris les ciphertexts.
5. Volumes `lienor_avatars` et `lienor_albums`.
6. Configuration `.env` et secrets nécessaires au redémarrage, stockés séparément et chiffrés.
7. Clés VAPID et jetons d’administration uniquement dans le coffre de secrets protégé, jamais
   dans Git, les journaux ou une archive publique.

Les clés privées E2EE et les Recovery Keys des membres ne sont pas sur le serveur. Une
restauration PostgreSQL ne restaure donc pas les clés E2EE d’un utilisateur ; chaque membre
doit disposer de sa Recovery Key ou d’un autre appareil vérifié.

### Fréquence, conservation et stockage proposés

- **Fréquence :** dump PostgreSQL quotidien avec point de cohérence, et sauvegarde des
  volumes/config selon une fenêtre définie ; ajouter un instantané après toute migration ou
  modification importante.
- **Conservation de départ à valider :** 30 sauvegardes quotidiennes et 12 mensuelles, à
  ajuster selon la capacité, la politique de rétention des médias et les exigences de
  récupération. Ce ne sont pas des valeurs implémentées.
- **Chiffrement :** archive chiffrée avec un outil maintenu tel que `age`, `restic` ou `borg`,
  avec une phrase secrète stockée dans un gestionnaire de secrets distinct.
- **Stockage :** au moins une copie hors site et une copie géographiquement distincte ; privilégier
  une stratégie 3-2-1. Le stockage doit être inaccessible publiquement.
- **Contrôle :** vérifier les empreintes, la lisibilité des archives et une restauration à
  blanc avant de considérer la sauvegarde comme opérationnelle.

### Dépendances et risques

- Les dumps PostgreSQL et les volumes médias doivent être cohérents entre eux ; une restauration
  partielle peut laisser des événements Matrix sans média ou des albums sans blobs.
- La perte de la clé de signature Synapse ou du `.env` peut empêcher la reprise même si les
  dumps sont intacts.
- La rétention automatique des médias peut supprimer des contenus historiques ; elle doit être
  choisie avec les membres et ne doit pas être confusionnée avec une politique de suppression
  des événements.
- Les copies déjà déchiffrées sur les appareils ne sont pas recallées par une restauration ou
  une révocation d’appareil.

## 6. Procédure de restauration isolée à exécuter

1. Choisir une destination explicitement vide et isolée ; ne jamais utiliser `pg_restore --clean`
   sur une base de production.
2. Restaurer les deux dumps dans les bases de destination dédiées.
3. Restaurer les volumes dans des volumes Docker nouvellement créés pour le test.
4. Fournir une copie protégée du `.env` de test sans modifier le `.env` source.
5. Démarrer la pile isolée, vérifier Alembic, les healthchecks et les sondes de données.
6. Tester une connexion de test et, avec une Recovery Key ou un appareil déjà vérifié, un
   ancien message chiffré.
7. Conserver les résultats et les empreintes dans un rapport expurgé.

## 7. Conclusion

La recette est documentée, mais **aucun test réel Debian/TLS ou hors site n’a été exécuté
dans cette mission**. Le statut reste `NON VALIDÉ` jusqu’aux preuves D01–D14 et à une
restauration hors site réellement configurée et testée.
