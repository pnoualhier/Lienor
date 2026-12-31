#!/usr/bin/env bash
set -euo pipefail

# Lienor — Script de vérification complète de la pile Docker Compose sur Debian
# Usage: ./deploy/scripts/verify-stack.sh

if [[ ! -f ".env" ]]; then
  echo "Erreur: fichier .env introuvable. Lancez d'abord ./deploy/scripts/init-env.sh." >&2
  exit 1
fi

./deploy/scripts/init-env.sh --check .env

set -a
# shellcheck disable=SC1091
source .env
set +a

BASE_URL="https://${LIENOR_DOMAIN}"

echo "0) Validation de la configuration Docker Compose..."
docker compose config -q

echo "1) État des conteneurs..."
docker compose ps

echo "2) Connexion aux deux bases PostgreSQL..."
docker compose exec -T postgres-app pg_isready -U "${POSTGRES_APP_USER}" -d "${POSTGRES_APP_DB}"
docker compose exec -T postgres-matrix pg_isready -U "${POSTGRES_MATRIX_USER}" -d "${POSTGRES_MATRIX_DB}"

echo "3) Communication interne Synapse / Backend et volumes d'écriture..."
docker compose exec -T backend python -c "import urllib.request; print('Synapse /health:', urllib.request.urlopen('http://synapse:8008/health', timeout=5).read().decode().strip())"
docker compose exec -T backend sh -c "test -w '${AVATAR_STORAGE_DIR:-/data/avatars}' && test -w '${ALBUM_STORAGE_DIR:-/data/albums}'"
echo "[ok] Volumes avatars et albums accessibles en écriture."

echo "4) Vérification HTTPS externe et routes publiques..."
curl -fsS -o /dev/null -w "Frontend / : HTTP %{http_code}\n" "${BASE_URL}/"
curl -fsS "${BASE_URL}/health" && echo ""
curl -fsS "${BASE_URL}/api/v1/health" && echo ""

echo "5) Vérification du blocage public de l'administration Synapse..."
ADMIN_CODE="$(curl -sS -o /dev/null -w "%{http_code}" "${BASE_URL}/_synapse/admin/v1/server_version")"
echo "Synapse /_synapse/admin/v1/server_version : HTTP ${ADMIN_CODE} (attendu: 403)"
if [[ "${ADMIN_CODE}" != "403" ]]; then
  echo "ALERTE: L'API d'administration Synapse ne renvoie pas 403 !" >&2
  exit 1
fi

echo "6) Vérification de la route /api/v1/system/info (protégée)..."
UNAUTH_CODE="$(curl -sS -o /dev/null -w "%{http_code}" "${BASE_URL}/api/v1/system/info")"
echo "Sans jeton : HTTP ${UNAUTH_CODE} (attendu: 401)"
if [[ "${UNAUTH_CODE}" != "401" ]]; then
  echo "ALERTE: /api/v1/system/info devrait refuser l'accès sans jeton !" >&2
  exit 1
fi
printf 'header = "Authorization: Bearer %s"\n' "${LIENOR_ADMIN_API_TOKEN}" | \
  curl -fsS -K - "${BASE_URL}/api/v1/system/info" && echo ""

echo "7) Vérification de la désactivation de l'inscription publique Matrix..."
curl -fsS "${BASE_URL}/_matrix/client/versions" | head -c 200 && echo "..."
REG_CODE="$(curl -sS -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" -d '{}' "${BASE_URL}/_matrix/client/v3/register")"
echo "Inscription publique Matrix /register : HTTP ${REG_CODE} (attendu: 403)"
if [[ "${REG_CODE}" != "403" ]]; then
  echo "ALERTE: L'inscription publique Matrix devrait renvoyer 403 !" >&2
  exit 1
fi

echo "8) Test de persistance des volumes après redémarrage..."
docker compose restart postgres-app postgres-matrix backend synapse
sleep 8
docker compose exec -T backend alembic current
curl -fsS "${BASE_URL}/api/v1/health" && echo ""

echo "[ok] Vérifications terminées avec succès."
