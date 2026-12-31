#!/usr/bin/env bash
set -euo pipefail

# Lienor — Initialisation sécurisée et validation de l'environnement et de Matrix Synapse
# Usage:
#   ./deploy/scripts/init-env.sh <domaine> <email_acme>
#   ./deploy/scripts/init-env.sh --check

REQUIRED_KEYS=(
  LIENOR_DOMAIN
  CADDY_ACME_EMAIL
  LIENOR_ADMIN_API_TOKEN
  MFA_ENCRYPTION_KEY
  POSTGRES_APP_DB
  POSTGRES_APP_USER
  POSTGRES_APP_PASSWORD
  POSTGRES_MATRIX_DB
  POSTGRES_MATRIX_USER
  POSTGRES_MATRIX_PASSWORD
  SYNAPSE_SERVER_NAME
  SYNAPSE_MAX_UPLOAD_SIZE
  CADDY_MAX_UPLOAD_SIZE
  SYNAPSE_REGISTRATION_SHARED_SECRET
  SYNAPSE_MACAROON_SECRET_KEY
  SYNAPSE_FORM_SECRET
  ALBUM_STORAGE_DIR
  ALBUM_MAX_BYTES
)

# Parse KEY=VALUE files without executing their contents. This is important for
# --check, which may be run on a file supplied by somebody else.
declare -A ENV_VALUES=()
load_env_file() {
  local env_file="$1"
  local line key value
  ENV_VALUES=()
  while IFS= read -r line || [[ -n "${line}" ]]; do
    line="${line%$'\r'}"
    if [[ "${line}" =~ ^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*=(.*)$ ]]; then
      key="${BASH_REMATCH[2]}"
      value="${BASH_REMATCH[3]}"
      value="${value#"${value%%[![:space:]]*}"}"
      value="${value%"${value##*[![:space:]]}"}"
      if (( ${#value} >= 2 )) && [[ ( "${value:0:1}" == '"' && "${value: -1}" == '"' ) || ( "${value:0:1}" == "'" && "${value: -1}" == "'" ) ]]; then
        value="${value:1:${#value}-2}"
      fi
      ENV_VALUES["${key}"]="${value}"
    fi
  done < "${env_file}"
}

check_env_file() {
  local env_file="${1:-.env}"
  if [[ ! -f "${env_file}" ]]; then
    echo "Erreur: fichier ${env_file} introuvable." >&2
    return 1
  fi

  local missing=0
  local placeholder=0
  local val admin_token

  load_env_file "${env_file}"

  for key in "${REQUIRED_KEYS[@]}"; do
    val="${ENV_VALUES[${key}]-}"
    if [[ -z "${val}" ]]; then
      echo "[manquant] Variable indispensable vide ou absente : ${key}" >&2
      missing=1
    elif [[ "${val}" == *"CHANGE_ME"* ]]; then
      echo "[exemple] Valeur d'exemple non remplacée pour : ${key}" >&2
      placeholder=1
    fi
  done

  admin_token="${ENV_VALUES[LIENOR_ADMIN_API_TOKEN]-}"
  if (( ${#admin_token} < 24 )); then
    echo "[faible] LIENOR_ADMIN_API_TOKEN doit contenir au moins 24 caractères." >&2
    missing=1
  fi

  if (( missing != 0 || placeholder != 0 )); then
    echo "Validation de ${env_file} échouée (aucun secret affiché)." >&2
    return 1
  fi

  echo "[ok] Toutes les variables indispensables de ${env_file} sont renseignées (aucun secret affiché)."
  if [[ -z "${ENV_VALUES[SYNAPSE_ADMIN_ACCESS_TOKEN]-}" ]]; then
    echo "[info] SYNAPSE_ADMIN_ACCESS_TOKEN est vide : à compléter après le premier démarrage Synapse."
  fi
  if [[ -z "${ENV_VALUES[VAPID_PUBLIC_KEY]-}" || -z "${ENV_VALUES[VAPID_PRIVATE_KEY]-}" ]]; then
    echo "[info] Clés VAPID non configurées : les notifications Web Push resteront inactives tant qu'elles sont vides."
  fi
  return 0
}

if [[ "${1:-}" == "--check" ]]; then
  check_env_file "${2:-.env}"
  exit $?
fi

DOMAIN="${1:-}"
ACME_EMAIL="${2:-}"

if [[ -z "${DOMAIN}" || -z "${ACME_EMAIL}" ]]; then
  echo "Usage: $0 <domaine> <email_acme>" >&2
  echo "       $0 --check [chemin_env]" >&2
  exit 1
fi

if [[ ! "${DOMAIN}" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ || "${DOMAIN}" == *".."* ]]; then
  echo "Erreur: domaine invalide ; utilisez un nom DNS sans espaces ni caractères spéciaux." >&2
  exit 1
fi
if [[ ! "${ACME_EMAIL}" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]]; then
  echo "Erreur: adresse email ACME invalide." >&2
  exit 1
fi

for tool in openssl python3; do
  if ! command -v "${tool}" >/dev/null 2>&1; then
    echo "Erreur: ${tool} est requis." >&2
    exit 1
  fi
done

if [[ -f ".env" ]]; then
  echo "Erreur: .env existe déjà et ne sera pas écrasé. Vérifiez-le avec '$0 --check' ou sauvegardez-le avant régénération." >&2
  exit 1
fi

APP_DB_PASS="$(openssl rand -hex 24)"
MATRIX_DB_PASS="$(openssl rand -hex 24)"
ADMIN_API_TOKEN="$(openssl rand -hex 32)"
REG_SECRET="$(openssl rand -hex 32)"
MACAROON_SECRET="$(openssl rand -hex 32)"
FORM_SECRET="$(openssl rand -hex 32)"
MFA_KEY="$(python3 -c 'import base64, os; print(base64.urlsafe_b64encode(os.urandom(32)).decode())')"

umask 077
cat > .env <<EOF
# ==============================================================================
# Lienor — Configuration de déploiement (générée par deploy/scripts/init-env.sh)
# Ne jamais committer ce fichier. Droits recommandés : 600.
# ==============================================================================
LIENOR_DOMAIN="${DOMAIN}"
CADDY_ACME_EMAIL="${ACME_EMAIL}"
VITE_APP_NAME="Lienor"
VITE_API_BASE_URL=""
VITE_MATRIX_BASE_URL="https://${DOMAIN}"

ENVIRONMENT="production"
LOG_LEVEL="INFO"
LIENOR_ADMIN_API_TOKEN="${ADMIN_API_TOKEN}"
MFA_ENCRYPTION_KEY="${MFA_KEY}"
SYNAPSE_ADMIN_ACCESS_TOKEN=""
SESSION_TTL_HOURS="24"
SESSION_ABSOLUTE_MAX_DAYS="30"
INVITE_DEFAULT_TTL_HOURS="72"
LOGIN_MAX_ATTEMPTS="5"
LOGIN_LOCKOUT_MINUTES="15"

POSTGRES_APP_DB="lienor_app"
POSTGRES_APP_USER="lienor_app_user"
POSTGRES_APP_PASSWORD="${APP_DB_PASS}"

POSTGRES_MATRIX_DB="synapse_db"
POSTGRES_MATRIX_USER="synapse_db_user"
POSTGRES_MATRIX_PASSWORD="${MATRIX_DB_PASS}"

SYNAPSE_SERVER_NAME="${DOMAIN}"
SYNAPSE_MAX_UPLOAD_SIZE="50M"
CADDY_MAX_UPLOAD_SIZE="50MB"
SYNAPSE_REGISTRATION_SHARED_SECRET="${REG_SECRET}"
SYNAPSE_MACAROON_SECRET_KEY="${MACAROON_SECRET}"
SYNAPSE_FORM_SECRET="${FORM_SECRET}"

# Web Push VAPID (laisser vide tant que la paire EC P-256 n'est pas générée)
VAPID_PUBLIC_KEY=""
VAPID_PRIVATE_KEY=""
VAPID_SUBJECT="mailto:${ACME_EMAIL}"

# Stockage confiné des avatars et des albums chiffrés côté client
AVATAR_STORAGE_DIR="/data/avatars"
AVATAR_MAX_BYTES="2097152"
ALBUM_STORAGE_DIR="/data/albums"
ALBUM_MAX_BYTES="52428800"
EOF
chmod 600 .env

echo "[ok] .env généré (droits 600, hors Git)."
check_env_file .env

# Rendu de homeserver.yaml + log.config + clé de signature dans le volume Docker synapse_config
if command -v docker >/dev/null 2>&1; then
  load_env_file .env
  for key in "${!ENV_VALUES[@]}"; do
    export "${key}=${ENV_VALUES[${key}]}"
  done

  if [[ ! -f "deploy/synapse/homeserver.yaml.template" || ! -f "deploy/synapse/log.config" ]]; then
    echo "Erreur: modèles Matrix Synapse introuvables dans deploy/synapse/." >&2
    exit 1
  fi

  TMP_DIR="$(mktemp -d)"
  trap 'rm -rf "${TMP_DIR}"' EXIT
  chmod 700 "${TMP_DIR}"

  python3 - <<'PY' "${TMP_DIR}/homeserver.yaml"
import os, re, sys
from pathlib import Path
template = Path("deploy/synapse/homeserver.yaml.template").read_text(encoding="utf-8")
for key in (
    "SYNAPSE_SERVER_NAME",
    "LIENOR_DOMAIN",
    "POSTGRES_MATRIX_USER",
    "POSTGRES_MATRIX_PASSWORD",
    "POSTGRES_MATRIX_DB",
    "SYNAPSE_MAX_UPLOAD_SIZE",
    "SYNAPSE_REGISTRATION_SHARED_SECRET",
    "SYNAPSE_MACAROON_SECRET_KEY",
    "SYNAPSE_FORM_SECRET",
):
    template = template.replace(f"${{{key}}}", os.environ[key])
unresolved = re.findall(r"\$\{[A-Z0-9_]+\}", template)
if unresolved:
    raise SystemExit(f"Variables Synapse non résolues : {', '.join(sorted(set(unresolved)))}")
Path(sys.argv[1]).write_text(template, encoding="utf-8")
PY

  docker compose run --rm --no-deps --entrypoint sh -v "${TMP_DIR}:/tmp/init:ro" synapse -c \
    "cp /tmp/init/homeserver.yaml /data/homeserver.yaml && chown 991:991 /data/homeserver.yaml && chmod 600 /data/homeserver.yaml"
  docker compose run --rm --no-deps --entrypoint sh -v "$PWD/deploy/synapse/log.config:/tmp/log.config:ro" synapse -c \
    "cp /tmp/log.config /data/log.config && chown 991:991 /data/log.config && chmod 644 /data/log.config"

  # Les volumes Docker nommés sont root-owned à la création. Synapse tourne
  # avec UID/GID 991 et doit pouvoir écrire dans son media_store.
  docker compose run --rm --no-deps --entrypoint sh synapse -c \
    "chown -R 991:991 /data/media_store && chmod 700 /data/media_store"

  # Génère une clé de signature Synapse unique si absente
  docker compose run --rm --no-deps --entrypoint sh -e SYNAPSE_SERVER_NAME="${SYNAPSE_SERVER_NAME}" synapse -c \
    "if [ ! -f \"/data/\${SYNAPSE_SERVER_NAME}.signing.key\" ]; then python3 -m synapse.app.homeserver --generate-keys --config-path /data/homeserver.yaml; chown 991:991 \"/data/\${SYNAPSE_SERVER_NAME}.signing.key\"; chmod 600 \"/data/\${SYNAPSE_SERVER_NAME}.signing.key\"; fi"

  echo "[ok] Configuration Matrix Synapse et clé de signature initialisées dans le volume persistant."
else
  echo "[info] Docker non détecté : relancez l'initialisation Synapse sur le serveur Debian."
fi
