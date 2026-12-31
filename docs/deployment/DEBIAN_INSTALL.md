# Lienor — Guide d’installation sur Debian (12 ou 13)

Ce guide décrit l’installation complète du socle technique Lienor (frontend PWA, backend FastAPI, Matrix Synapse privé, deux bases PostgreSQL 17 isolées et reverse proxy HTTPS Caddy) sur un serveur **Debian 12 (Bookworm)** ou **Debian 13 (Trixie)**.

---

## 1. Prérequis

- Serveur Debian 12 ou 13 (recommandé : 2–4 vCPU, 8 Go de RAM, 40+ Go SSD).
- Un nom de domaine pointant vers l’IP publique du serveur (enregistrement DNS `A` et éventuellement `AAAA`), **figé définitivement** (le stockage `IndexedDB` PWA dépend de l’origine exacte).
- Accès SSH par clé publique (utilisateur non-root avec `sudo`).
- Ports `80/tcp` et `443/tcp` accessibles depuis Internet (et aucun autre port applicatif ouvert).

---

## 2. Préparation du serveur et pare-feu

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y ca-certificates curl gnupg git openssl python3 ufw fail2ban

# Pare-feu minimal (SSH + HTTP ACME + HTTPS uniquement)
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status
```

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

```bash
sudo mkdir -p /opt/lienor
sudo chown "$USER":"$USER" /opt/lienor
git clone <URL_DU_DEPOT_LIENOR> /opt/lienor
cd /opt/lienor

chmod +x deploy/scripts/init-env.sh deploy/scripts/verify-stack.sh
./deploy/scripts/init-env.sh lienor.votredomaine.tld admin@votredomaine.tld
```

Ce script :
1. Génère un fichier `.env` (aligné sur le modèle `deploy/.env.docker.example`) avec des secrets aléatoires forts (`openssl rand`), permissions `600`, ignoré par Git.
2. Génère `homeserver.yaml` et `log.config` dans le volume Docker persistant `synapse_config`.
3. Crée la clé de signature unique `<domaine>.signing.key` (permissions `600`, UID `991:991`).

> **Important** : Ne committez jamais `.env` ni les fichiers `*.signing.key`. Conservez une copie chiffrée du `.env` et de la clé de signature dans votre gestionnaire de mots de passe / coffre de sauvegarde hors site.

---

## 5. Démarrage de la pile Docker Compose

```bash
docker compose build
docker compose up -d
docker compose ps
```

Au démarrage :
- `postgres-app` et `postgres-matrix` initialisent leurs bases isolées en `UTF8` / `C.UTF-8`.
- `backend` applique automatiquement les migrations Alembic (`alembic upgrade head`) puis démarre Uvicorn sans logs d’accès bruts.
- `synapse` applique ses migrations sur `synapse_db` et démarre sans fédération ni inscription publique.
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

Vérifiez également sur Debian les tests backend et le RBAC :

```bash
# Tests unitaires et fonctionnels backend
docker compose exec backend pytest -q

# Vérifier qu'une route d'administration refuse tout accès non authentifié (HTTP 401)
curl -s -o /dev/null -w "%{http_code}\n" "https://$(grep ^LIENOR_DOMAIN .env | cut -d= -f2 | tr -d '"')/api/v1/admin/members"
```

---

## 8. Commandes d’exploitation courantes

```bash
# Consulter les journaux en direct (sans secrets grâce au masquage applicatif)
docker compose logs -f --tail=100 backend synapse reverse-proxy

# Vérifier l'état des migrations Alembic
docker compose exec backend alembic current

# Redémarrer un service proprement
docker compose restart backend

# Mettre à jour après mise à jour des tags figés dans docker-compose.yml
docker compose pull
docker compose up -d --build
```

---

## 9. Dépannage rapide

- **Le certificat TLS échoue** : vérifiez le DNS (`dig lienor.votredomaine.tld`), que les ports `80` et `443` ne sont pas bloqués par la box/hébergeur, et consultez `docker compose logs reverse-proxy`.
- **Synapse reste en état `unhealthy` ou redémarre** : vérifiez que `postgres-matrix` est `healthy` et que la collation est `C.UTF-8` (`docker compose logs synapse`).
- **FastAPI renvoie `503` sur `/api/v1/health`** : consultez les champs `checks.database` et `checks.matrix` de la réponse JSON ainsi que `docker compose logs backend`.
- **Erreur `401` ou `503` sur `/api/v1/system/info`** : assurez-vous que `LIENOR_ADMIN_API_TOKEN` contient au moins 24 caractères dans `.env` et est transmis dans l’en-tête `Authorization: Bearer <jeton>`.
