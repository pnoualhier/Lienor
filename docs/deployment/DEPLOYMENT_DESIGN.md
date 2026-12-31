# Lienor — Architecture de Déploiement Debian (Docker Compose)

> **Statut** : Conception historique — pré-validation partie 1/2.
> **État Compose actuel** : deux conteneurs PostgreSQL, pas de service Sygnal et pas de scripts de sauvegarde automatisés.
> Les diagrammes et tableaux ci-dessous décrivent des cibles ; ils ne prouvent pas le déploiement réel.
> **Hôte cible** : Serveur privé **Debian 13 (Trixie)** (ou Debian 12 Bookworm LTS)

---

## 1. Dimensionnement matériel recommandé

Pour un cercle familial (5 à 100 utilisateurs, fédération à vérifier, sans appels A/V en V1) :

| Ressource | Minimum viable | Recommandé (confort + médias) |
| :--- | :--- | :--- |
| **CPU** | 2 vCPU | 2 à 4 vCPU |
| **RAM** | 4 Go | 8 Go (Synapse + 2 PostgreSQL + FastAPI + Caddy ; Sygnal futur en sus) |
| **Disque OS + DB** | 40 Go SSD | 80 Go+ NVMe/SSD (sauvegardes locales temporaires incluses) |
| **Stockage médias** | Selon volume photo/vidéo | Partition/volume dédié extensible (ex. 200 Go–1 To, ou disque RAID 1) |
| **Réseau** | IP publique stable + DNS | 100 Mbps+ symétrique recommandé |

---

## 2. Topologie réseau et durcissement Debian

```mermaid
flowchart LR
    INTERNET["Internet<br/>(Appareils familiaux)"]
    FW["Pare-feu UFW / nftables<br/>Autorisés : 443/tcp, 80/tcp (ACME)<br/>SSH sur port/VPN admin uniquement"]

    subgraph Host["Hôte Debian (Docker Engine + Compose v2)"]
        CADDY["Caddy 2 (Reverse Proxy TLS)<br/>Réseau : lienor_edge + lienor_app"]

        subgraph AppNet["lienor_app (interne)"]
            WEB["lienor-web<br/>(assets Vite + WASM + SW)"]
            API["lienor-api<br/>(FastAPI / Uvicorn)"]
            SYN["synapse<br/>(Matrix Synapse)"]
        end

        subgraph DBNet["lienor_db_app + lienor_db_matrix (internal: true)"]
            PG_APP["postgres-app<br/>(lienor_app)"]
            PG_MATRIX["postgres-matrix<br/>(synapse_db)"]
        end
    end

    INTERNET --> FW --> CADDY
    CADDY --> WEB
    CADDY -->|"/api/*"| API
    CADDY -->|"/_matrix/* (hors admin)"| SYN
    API --> SYN
    API --> PG_APP
    SYN --> PG_MATRIX
```

### Ports exposés sur l'hôte Debian
- `80/tcp` : uniquement pour le défi HTTP-01 Let's Encrypt et la redirection forcée vers HTTPS.
- `443/tcp` : unique point d'entrée applicatif (HTTPS / WSS).
- **SSH (`22/tcp` ou port personnalisé)** : authentification par clé publique uniquement (`PasswordAuthentication no`), `PermitRootLogin no`, protégé par `fail2ban` (ou idéalement restreint à un VPN d'administration WireGuard).
- **Ports strictement NON exposés** : `5432` (PostgreSQL), `8008` (Synapse), `8448` (fédération Matrix à désactiver/vérifier), `8000` (FastAPI). Aucun port Sygnal n’est nécessaire puisqu’il n’est pas déployé.

### Règles de routage Reverse Proxy (Caddy / Nginx)
Sur un **domaine unique** (recommandé pour simplifier CORS et CSP — ex. `lienor.domaine.tld`) :
- `/_synapse/admin/*` → **BLOQUÉ** (HTTP `403` ou `404` depuis l'extérieur !).
- `/_matrix/client/*`, `/_matrix/media/*`, `/_matrix/client/v1/media/*` → `synapse:8008`.
- `/api/*` → `lienor-api:8000`.
- `/` (et fallback SPA vers `/index.html`) → `lienor-web` (avec type MIME `application/wasm` garanti pour les fichiers `.wasm` et en-têtes `Cache-Control: no-cache` sur `sw.js` et `index.html`, `immutable` sur les assets hashés).

> **Alternative sous-domaines** : `app.lienor.tld` (PWA), `api.lienor.tld` (FastAPI), `matrix.lienor.tld` (Synapse). L'approche **domaine unique** reste préférable en V1 car elle évite le partage CORS complexe, simplifie la CSP (`connect-src 'self' wss://lienor.tld`) et garantit la même origine.

---

## 3. Services Docker Compose prévus

| Service | Image (tag exact figé en prod) | Utilisateur / Privilèges | Volumes persistants | Healthcheck |
| :--- | :--- | :--- | :--- | :--- |
| **`caddy`** | `caddy:2-alpine` | `cap_add: NET_BIND_SERVICE` | `caddy_data`, `caddy_config`, `./caddy/Caddyfile:ro` | HTTP check interne |
| **`lienor-web`** | Build interne (Nginx/Caddy static non-root) | Non-root | Aucun (stateless) | `wget/curl /healthz` |
| **`lienor-api`** | Build interne Python 3.12-slim | Non-root (`appuser`) | Aucun (stateless) | `GET /api/v1/health` |
| **`synapse`** | `ghcr.io/element-hq/synapse:<ver>` | UID non-root (`991:991`) | `synapse_config` (`homeserver.yaml`, signing key), `synapse_media` | `curl http://localhost:8008/health` |
| **`sygnal`** | **Non déployé** dans Compose actuel | — | — | — |
| **`postgres-app` / `postgres-matrix`** | `postgres:17-alpine` (tags flottants à épingler) | `postgres` interne | `postgres_app_data`, `postgres_matrix_data` | `pg_isready` |

### Bonnes pratiques conteneurs obligatoires
- **Tags d’images** : plusieurs tags sont encore flottants (`caddy:2.9-alpine`, `postgres:17-alpine`, `python:3.12-slim`) ; les épingler avant une production figée.
- **Réseau DB isolé** : `lienor_db` configuré avec `internal: true` (aucune sortie Internet directe depuis PostgreSQL).
- **Redémarrage contrôlé** : `restart: unless-stopped`.
- **Rotation des logs Docker** : `json-file` avec `max-size: "10m"` et `max-file: "5"` sur chaque service pour éviter la saturation du disque.
- **Limites mémoire** : définir `mem_limit` raisonnable par service (notamment Synapse et PostgreSQL) pour éviter qu'une fuite mémoire ne tue tout le serveur via OOM killer.
- **Lecture seule quand possible** : `read_only: true` (+ `tmpfs: /tmp`) sur `lienor-web`, `lienor-api`, `sygnal`.
- **Sécurité de configuration** : `.env` et fichiers clés (`*.signing.key`, `vapid_private.pem`) en `chmod 600` et absents du dépôt Git.

---

## 4. Stratégie de sauvegarde et de restauration — **proposition non implémentée**

### Éléments critiques à sauvegarder
1. **Base `synapse_db`** : dump logique cohérent (`pg_dump -Fc synapse_db`).
2. **Base `lienor_app`** : dump logique cohérent (`pg_dump -Fc lienor_app`).
3. **Clés et configuration Synapse** : `homeserver.yaml`, `<server>.signing.key`, `log.config`.
4. **Configuration & secrets Lienor** : `.env` et `VAPID_PRIVATE_KEY` (si perdue, les abonnements push existants sont à renouveler).
5. **Volume médias (`synapse_media`)** : blobs déjà chiffrés côté client (`AES-256-CTR`), incrémental via `restic` ou `borgbackup`.

> **Avertissement critique** : La perte de `<server>.signing.key` ou une désynchronisation entre `synapse_db` et `synapse_media` rend l'instance incohérente. Les dumps DB et la synchronisation médias doivent être coordonnés dans le même script quotidien.

### Cadence recommandée — scripts absents, à implémenter séparément
- **Quotidien (ex. 03h00 via `systemd timer`)** : un futur `backup.sh` générerait les dumps `pg_dump`, chiffrerait l’archive et la copierait hors site. **Ce script n’existe pas.**
- **Rétention type** : 7 quotidiennes, 4 hebdomadaires, 6 mensuelles (à définir avec la future solution).
- **Test de restauration (`restore-check.sh`)** : à créer et exécuter tous les trimestres dans un environnement isolé. **Aucun test de restauration n’a été exécuté.**
- **Point de vue confidentialité** : Le chiffrement hors site (clé conservée par le propriétaire en lieu sûr, distincte du serveur) protège même les métadonnées sociales (`synapse_db`, `lienor_app`).

---

## 5. Supervision, mises à jour et exploitation

### Supervision légère (sans usine à gaz)
- Endpoints de santé : `/api/v1/health` (FastAPI + ping DB) et `/health` interne Synapse.
- Surveillance de l'espace disque (alerte dès **80 %** — cause n°1 de panne sur les serveurs auto-hébergés familiaux).
- Surveillance d'expiration TLS (automatisée par Caddy, alerte externe optionnelle via sonde uptime externe sur `/api/v1/health`).
- Aucun outil de télémétrie intrusive ni de traceur tiers dans la PWA.

### Procédure de mise à jour contrôlée
1. Lire les notes de version (Synapse, PostgreSQL, `matrix-js-sdk`) — attention particulière aux sauts de schéma DB et de `matrix-sdk-crypto-wasm`.
2. Sauvegarder manuellement les deux bases et les volumes avant mise à jour ; aucun `backup.sh` automatisé n’est disponible.
3. Mettre à jour les tags de version dans `docker-compose.yml` / `.env` (versionnement Git privé de la config).
4. Déployer (`docker compose pull && docker compose up -d`).
5. Exécuter les vérifications post-déploiement (santé API, `/sync`, envoi d'un message E2EE test, téléchargement média authentifié).
6. Mises à jour de sécurité Debian automatisées via `unattended-upgrades` (avec fenêtre de redémarrage maîtrisée).
