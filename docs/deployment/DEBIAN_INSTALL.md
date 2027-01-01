# Lienor — Guide d’installation sur Debian (12 ou 13)

Ce guide décrit l’installation complète du socle technique Lienor (frontend PWA, backend FastAPI, Matrix Synapse privé, deux bases PostgreSQL 17 isolées et reverse proxy HTTPS Caddy) sur un serveur **Debian 12 (Bookworm)** ou **Debian 13 (Trixie)**.

---

## 1. Prérequis

- Serveur Debian 12 ou 13 (recommandé : 2–4 vCPU, 8 Go de RAM, 40+ Go SSD).
- Un nom de domaine de test. En accès direct, un enregistrement DNS `A` (et éventuellement `AAAA`)
  pointant vers l’IP publique du serveur, **figé définitivement** (le stockage `IndexedDB` PWA dépend
  de l’origine exacte). Avec Cloudflare Tunnel, voir la variante non validée documentée dans le README.
- Accès SSH par clé publique (utilisateur non-root avec `sudo`).
- En accès direct uniquement : ports `80/tcp` et `443/tcp` accessibles depuis Internet (et aucun
  autre port applicatif ouvert). Avec Cloudflare Tunnel, ne pas ouvrir ces ports sur la box.

> **Périmètre de ce guide :** les commandes Caddy/TLS ci-dessous décrivent l’accès direct avec IP
> publique. Un tunnel Cloudflare termine le TLS à un autre niveau et demande une adaptation du
> reverse proxy local ; cette variante n’est pas validée par les tests du dépôt. Voir la section
> correspondante du README et la [documentation Cloudflare](https://developers.cloudflare.com/tunnel/concepts/routing/).

---

## 2. Préparation du serveur et pare-feu

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y ca-certificates curl gnupg git openssl python3 python3-venv python3-httpx ufw fail2ban

# Pare-feu minimal (SSH + HTTP ACME + HTTPS uniquement)
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status
```

`deploy/scripts/verify-e2ee.py` importe `httpx` : exécutez-le dans un venv contenant
`backend/requirements-dev.txt`, avec des comptes de test dédiés. Il ne valide pas l’E2EE
complète ; son résultat est explicitement partiel.

Pour le véritable scénario client avec les dépendances Bun déjà présentes :

```bash
MATRIX_URL=https://matrix.votredomaine.tld \
TEST_USER_A=test_alice TEST_PASS_A=... TEST_USER_B=test_bob TEST_PASS_B=... \
TEST_USER_C=test_eve TEST_PASS_C=... \
bun deploy/scripts/verify-e2ee-integration.ts
```

Le modèle `deploy/synapse/homeserver.yaml.template` a été validé avec Synapse 1.140.
La fédération est bloquée par `federation_domain_whitelist: []` et le listener n’expose
que le client ; Synapse 1.140 ne reconnaît pas d’option `allow_federation`. La base
Matrix doit être initialisée avec `UTF8`, `lc_collate=C` et `lc_ctype=C`.

---

## 3. Installation de Docker Engine et Docker Compose

```bash
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian \
  $(. /etc/os-release && echo "${VERSION_CODENAME}") stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker "$USER"
```

Reconnectez-vous en SSH puis vérifiez :

```bash
docker --version
docker compose version
```

---

## 4. Récupération du projet et initialisation sécurisée

> **Alternative avec le paquet Debian** : la release candidate `v1.5.0-rc1` fournit un `.deb`
> qui installe ce bundle sous `/opt/lienor` et le wrapper `lienor`. Voir
> [`DEBIAN_PACKAGE.md`](DEBIAN_PACKAGE.md) pour les commandes et les limites. Le paquet ne
> remplace pas les prérequis Docker Compose, TLS et les validations réelles de production.

```bash
sudo mkdir -p /opt/lienor
sudo chown "$USER":"$USER" /opt/lienor
git clone <URL_DU_DEPOT_LIENOR> /opt/lienor
cd /opt/lienor

chmod +x deploy/scripts/init-env.sh deploy/scripts/verify-stack.sh
./deploy/scripts/init-env.sh lienor.votredomaine.tld admin@votredomaine.tld
./deploy/scripts/init-env.sh --check
```

Ce script :
1. Génère un fichier `.env` (aligné sur le modèle `deploy/.env.docker.example`) avec des secrets aléatoires forts (`openssl rand`), permissions `600`, ignoré par Git (incluant `ALBUM_STORAGE_DIR`, `AVATAR_STORAGE_DIR`, `VAPID_*` et les paramètres de session).
2. Refuse d’écraser un `.env` existant ; l’option `--check` vérifie la présence de toutes les variables indispensables sans afficher aucun secret.
3. Génère `homeserver.yaml` et `log.config` dans le volume Docker persistant `synapse_config` et crée la clé de signature unique `<domaine>.signing.key` (permissions `600`, UID `991:991`).

> **Important** : Ne committez jamais `.env` ni les fichiers `*.signing.key`. Conservez une copie chiffrée du `.env` et de la clé de signature dans votre gestionnaire de mots de passe / coffre de sauvegarde hors site. Le fichier `.env.example` à la racine concerne uniquement l’aperçu web ; le déploiement Debian utilise `deploy/.env.docker.example`.

---

## 5. Démarrage de la pile Docker Compose

```bash
docker compose build
docker compose up -d
docker compose ps
```

Au démarrage :
- `postgres-app` initialise sa base en `UTF8` / `C.UTF-8` ; `postgres-matrix` utilise `UTF8` avec `lc_collate=C` et `lc_ctype=C`, locale acceptée par Synapse 1.140.
- `backend` applique automatiquement les migrations Alembic (`alembic upgrade head`) puis démarre Uvicorn sans logs d’accès bruts.
- `synapse` applique ses migrations sur `synapse_db` ; la désactivation effective de la
  fédération et de l’inscription publique doit être vérifiée sur cette instance.
- `reverse-proxy` (Caddy) obtient automatiquement le certificat TLS Let’s Encrypt et expose uniquement HTTPS sur `443/tcp`.

---

## 6. Initialisation du premier compte propriétaire (`owner`) et passerelle Matrix

Une fois la pile démarrée, créez un compte technique administrateur dans Synapse pour permettre à FastAPI de provisionner et désactiver les identités Matrix automatiquement :

```bash
# 1. Créer le compte technique admin dans Synapse (mot de passe fort saisi de manière interactive)
docker compose exec synapse register_new_matrix_user \
  -c /data/homeserver.yaml http://127.0.0.1:8008 \
  --admin --user lienor_admin

# 2. Récupérer un jeton d'accès pour ce compte technique depuis le réseau interne Docker
#    (sans jamais afficher le mot de passe dans l'historique shell)
read -rs -p "Mot de passe lienor_admin : " SYN_PASS; echo
docker compose exec -e SYN_PASS="$SYN_PASS" backend python -c '
import os, httpx
r = httpx.post("http://synapse:8008/_matrix/client/v3/login", json={
  "type": "m.login.password",
  "identifier": {"type": "m.id.user", "user": "lienor_admin"},
  "password": os.environ["SYN_PASS"],
  "initial_device_display_name": "lienor-backend-admin"
})
r.raise_for_status()
print(r.json()["access_token"])
'
unset SYN_PASS
```

Ajoutez ce jeton dans `.env` à la ligne `SYNAPSE_ADMIN_ACCESS_TOKEN="..."`, puis redémarrez `backend` :

```bash
docker compose up -d backend
```

Créez ensuite le **premier compte Propriétaire (`owner`)** de la famille via le CLI sécurisé (le mot de passe est saisi de manière masquée et haché avec Argon2id) :

```bash
docker compose exec -it backend python -m app.cli bootstrap-owner \
  --username proprietaire \
  --first-name Prenom \
  --last-name Nom
```

> **Important** : `bootstrap-owner` refuse de s’exécuter si un compte `owner` existe déjà. Ne partagez jamais `SYNAPSE_ADMIN_ACCESS_TOKEN` ni `MFA_ENCRYPTION_KEY`.

---

## 7. Vérification complète après installation

Exécutez le script fourni :

```bash
./deploy/scripts/verify-stack.sh
```

Ce script contrôle :
1. L’état sain de tous les conteneurs.
2. La disponibilité des deux bases PostgreSQL (`postgres-app` et `postgres-matrix`).
3. La communication interne `backend → synapse:8008/health`.
4. L’accès HTTPS externe à `/`, `/health` et `/api/v1/health`.
5. Le blocage public (`HTTP 403`) de `/_synapse/admin/*`.
6. La protection de `/api/v1/system/info` (`401` sans jeton, `200` avec `LIENOR_ADMIN_API_TOKEN`).
7. La désactivation de l’inscription publique Matrix (`/_matrix/client/v3/register` → `403`).
8. La persistance après redémarrage des services.

L’image de production `backend` n’embarque pas `pytest` (dépendances séparées dans `backend/requirements-dev.txt`). Pour exécuter les tests backend sur Debian ou en CI, utilisez un environnement virtuel dédié :

```bash
# Tests unitaires backend (environnement de dev/test isolé)
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
DATABASE_URL='postgresql+psycopg://lienor:test@localhost:5432/lienor_test' \
ENVIRONMENT='development' pytest -q
cd ..

# Vérifier qu'une route d'administration refuse tout accès non authentifié (HTTP 401)
curl -s -o /dev/null -w "%{http_code}\n" "https://$(grep ^LIENOR_DOMAIN .env | cut -d= -f2 | tr -d '"')/api/v1/admin/members"
```

### Notifications Web Push (optionnel — clés VAPID)

Suivre la procédure de génération réelle dans [`docs/pwa/PWA_AND_NOTIFICATIONS.md`](../pwa/PWA_AND_NOTIFICATIONS.md).
Ne jamais utiliser de clés fictives ni exposer `VAPID_PRIVATE_KEY` au frontend. Le test
Web Push réel reste à exécuter sur navigateur/appareil. Le réseau Docker `lienor_egress`
est une bridge classique : il ne constitue **pas** une allowlist HTTPS sortante.

---

## 8. Commandes d’exploitation courantes

```bash
# Consulter les journaux en direct (sans secrets grâce au masquage applicatif)
docker compose logs -f --tail=100 backend synapse reverse-proxy

# Vérifier l'état des migrations Alembic
docker compose exec backend alembic current

# Redémarrer un service proprement
docker compose restart backend

# Mettre à jour après revue des versions d'images dans docker-compose.yml
docker compose pull
docker compose up -d --build
```

---

## 9. Sauvegarde et restauration

### Données critiques à sauvegarder

- Base applicative PostgreSQL `postgres-app` (`lienor_app`).
- Base Matrix PostgreSQL `postgres-matrix` (`synapse_db`).
- Volume `synapse_config` (contient `homeserver.yaml` et surtout `<domaine>.signing.key`, indispensable pour la validité de l’instance Synapse).
- Volume `synapse_media` (médias chiffrés et authentifiés Matrix).
- Volumes `lienor_avatars` et `lienor_albums` (avatars et médias d’albums chiffrés côté client).
- Fichier `.env` (chiffré hors serveur, notamment `MFA_ENCRYPTION_KEY`, `SYNAPSE_ADMIN_ACCESS_TOKEN`, `LIENOR_ADMIN_API_TOKEN`, clés `VAPID_*`).

> **Note E2EE** : les clés cryptographiques privées des conversations et les clés de récupération base58 ne sont **jamais** stockées sur le serveur. Chaque membre doit conserver sa clé de récupération hors ligne dans un gestionnaire de mots de passe.

### Sauvegarde à chaud — exemple manuel, non automatisé ; restaurations isolées testées

> **Avertissement** : les commandes ci-dessous produisent des dumps et une copie de `.env`
> **non chiffrés** dans le répertoire local. Elles ne constituent pas une sauvegarde 3-2-1.
> Il faut chiffrer l’archive, la copier hors site et tester une restauration avant usage.
> Aucun `backup.sh` ou `restore-check.sh` automatisé n’est implémenté dans le dépôt.

```bash
BACKUP_DIR="/var/backups/lienor/$(date +%Y%m%d-%H%M)"
mkdir -p "$BACKUP_DIR" && chmod 700 "$BACKUP_DIR"

# Dumps SQL des deux bases isolées
docker compose exec -T postgres-app pg_dump -U "$(grep ^POSTGRES_APP_USER .env | cut -d= -f2 | tr -d '"')" -Fc "$(grep ^POSTGRES_APP_DB .env | cut -d= -f2 | tr -d '"')" > "$BACKUP_DIR/lienor_app.dump"
docker compose exec -T postgres-matrix pg_dump -U "$(grep ^POSTGRES_MATRIX_USER .env | cut -d= -f2 | tr -d '"')" -Fc "$(grep ^POSTGRES_MATRIX_DB .env | cut -d= -f2 | tr -d '"')" > "$BACKUP_DIR/synapse_db.dump"

# Archive des volumes persistants (à effectuer idéalement après docker compose stop pour cohérence totale)
for vol in synapse_config synapse_media lienor_avatars lienor_albums; do
  docker run --rm -v "lienor_${vol}:/from:ro" -v "$BACKUP_DIR:/to" alpine tar -czf "/to/${vol}.tar.gz" -C /from .
done

# Copier .env séparément vers un coffre chiffré hors site (ex. restic/borg/age)
cp .env "$BACKUP_DIR/env.backup" && chmod 600 "$BACKUP_DIR/env.backup"
```

### Restauration sur un nouveau serveur Debian

> Cette procédure contient `pg_restore --clean --if-exists` : ne l’exécuter que sur une
> base de destination explicitement choisie, jamais sur une base contenant des données à conserver.

1. Cloner le dépôt, restaurer `.env` (`chmod 600`).
2. Restaurer les volumes `synapse_config`, `synapse_media`, `lienor_avatars` et `lienor_albums` dans les volumes Docker nommés avant le démarrage de Synapse et du backend.
3. Démarrer uniquement `postgres-app` et `postgres-matrix` (`docker compose up -d postgres-app postgres-matrix`), attendre l’état `healthy`.
4. Restaurer les dumps avec `pg_restore --clean --if-exists` dans chaque base dédiée.
5. Lancer la pile complète (`docker compose up -d`), exécuter `./deploy/scripts/verify-stack.sh` et vérifier un login + déchiffrement d’un ancien message depuis un appareil déjà vérifié ou avec la clé de récupération.

---

## 10. Dépannage rapide

- **Le certificat TLS échoue** : vérifiez le DNS (`dig lienor.votredomaine.tld`), que les ports `80` et `443` ne sont pas bloqués par la box/hébergeur, et consultez `docker compose logs reverse-proxy`.
- **Synapse reste en état `unhealthy` ou redémarre** : vérifiez que `postgres-matrix` est `healthy` et que `lc_collate`/`lc_ctype` sont `C` (`docker compose logs synapse`).
- **FastAPI renvoie `503` sur `/api/v1/health`** : consultez les champs `checks.database` et `checks.matrix` de la réponse JSON ainsi que `docker compose logs backend`.
- **Erreur `401` ou `503` sur `/api/v1/system/info`** : assurez-vous que `LIENOR_ADMIN_API_TOKEN` contient au moins 24 caractères dans `.env` et est transmis dans l’en-tête `Authorization: Bearer <jeton>`.

---

## 11. Preuves de clôture isolées et recette Debian réelle restante

### Exécuté dans un environnement Docker isolé

Les contrôles suivants ont été exécutés avec un projet Compose jetable, des ports élevés et
des bases ne contenant aucune donnée familiale :

- cinq services (`postgres-app`, `postgres-matrix`, `synapse`, `backend`, `frontend`)
  `running` et `healthy` après redémarrage ;
- bases séparées : application `lienor_app` en `C.UTF-8`, Matrix `synapse_db` en `C` ;
  aucune table applicative détectée dans le schéma Matrix ;
- Alembic : tête unique `0004_modular_family_platform` et génération SQL hors ligne de
  462 lignes ;
- healthchecks backend/Synapse/frontend sains ; configuration Caddy validée (`Valid
  configuration`, sans certificat public réel) ;
- dumps et restaurations dans des bases isolées : sonde applicative, revision Alembic,
  sonde Matrix et tables Matrix principales retrouvées.

Ces résultats ne constituent **pas** une validation d’un serveur Debian de production,
d’un domaine public, d’un certificat Let’s Encrypt ou d’une donnée réelle.

### Recette obligatoire sur le serveur Debian cible

1. Sauvegarder puis cloner une copie des bases et volumes ; ne jamais utiliser de données
   familiales pour un test destructif.
2. Exécuter `./deploy/scripts/init-env.sh --check`, `docker compose config -q`, construire
   et démarrer la pile, puis `./deploy/scripts/verify-stack.sh`.
3. Vérifier `docker compose ps`, les healthchecks, les deux bases/collations, Alembic
   `current`, la fédération/inscription Synapse et les journaux Caddy.
4. Obtenir un certificat TLS sur le domaine réel, tester HTTPS, redirections, en-têtes et
   l’absence d’exposition des interfaces administratives et des services Matrix internes.
5. Faire un dump des deux bases et des volumes, chiffrer l’archive hors site, restaurer
   dans une pile isolée et vérifier un login ainsi qu’un ancien message avec une clé de
   récupération ou un appareil déjà vérifié.
6. Compléter la grille Android/iOS de `docs/pwa/PWA_AND_NOTIFICATIONS.md` sur appareils
   physiques. La restauration PostgreSQL ne restaure pas les clés E2EE d’un utilisateur.

Aucun script automatisé de sauvegarde/restauration 3-2-1 n’est inclus dans cette clôture.

