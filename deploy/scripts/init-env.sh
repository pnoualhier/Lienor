#!/usr/bin/env bash
set -euo pipefail

# Lienor — Initialisation sécurisée de l'environnement et de Matrix Synapse
# Usage: ./deploy/scripts/init-env.sh lienor.votredomaine.tld admin@votredomaine.tld

DOMAIN="${1:-}"
ACME_EMAIL="${2:-}"

if [[ -z "${DOMAIN}" || -z "${ACME_EMAIL}" ]]; then
  echo "Usage: $0 <domaine> <email_acme>" >&2
  exit 1
fi

if ! command -v openssl >/dev/null 2>&1; then
  echo "Erreur: openssl est requis." >&2
  exit 1
fi

if [[ -f ".env" ]]; then
  echo "Erreur: .env existe déjà. Supprimez-le ou sauvegardez-le manuellement avant régénération." >&2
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
EOF
chmod 600 .env

echo "[ok] .env généré (droits 600, hors Git)."

# Rendu de homeserver.yaml + log.config + clé de signature dans le volume Docker synapse_config
if command -v docker >/dev/null 2>&1; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a

  docker volume create "$(basename "$PWD")_synapse_config" >/dev/null 2>&1 || true

  # Rendu sécurisé de homeserver.yaml via python3 (sans dépendre d'envsubst)
  TMP_DIR="$(mktemp -d)"
  trap 'rm -rf "${TMP_DIR}"' EXIT
  chmod 700 "${TMP_DIR}"

  python3 - <<'PY' "${TMP_DIR}/homeserver.yaml"
import os, sys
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
Path(sys.argv[1]).write_text(template, encoding="utf-8")
PY

  docker compose run --rm --no-deps --entrypoint sh -v "${TMP_DIR}:/tmp/init:ro" synapse -c \
    "cp /tmp/init/homeserver.yaml /data/homeserver.yaml && chown 991:991 /data/homeserver.yaml && chmod 600 /data/homeserver.yaml"
  docker compose run --rm --no-deps --entrypoint sh -v "$PWD/deploy/synapse/log.config:/tmp/log.config:ro" synapse -c \
    "cp /tmp/log.config /data/log.config && chown 991:991 /data/log.config && chmod 644 /data/log.config"

  # Génère une clé de signature Synapse unique si absente
  docker compose run --rm --no-deps --entrypoint sh synapse -c \
    "if [ ! -f /data/${SYNAPSE_SERVER_NAME}.signing.key ]; then python3 -m synapse.config._base --generate-keys --config-path /data/homeserver.yaml; chown 991:991 /data/${SYNAPSE_SERVER_NAME}.signing.key; chmod 600 /data/${SYNAPSE_SERVER_NAME}.signing.key; fi"

  echo "[ok] Configuration Matrix Synapse et clé de signature initialisées dans le volume persistant."
else
  echo "[info] Docker non détecté : relancez l'initialisation Synapse sur le serveur Debian."
fi
