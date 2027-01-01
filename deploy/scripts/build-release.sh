#!/usr/bin/env bash
set -euo pipefail

# Build the Debian deployment bundle and the portable PWA archive from a clean commit.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

DEB_VERSION="${DEB_VERSION:-1.5.0~rc1}"
RELEASE_VERSION="${RELEASE_VERSION:-1.5.0-rc1}"
OUT_DIR="${RELEASE_OUT:-/tmp/lienor-release-${RELEASE_VERSION}}"
DEB_FILE="$OUT_DIR/lienor_${DEB_VERSION}_all.deb"
PWA_FILE="$OUT_DIR/lienor-pwa-${RELEASE_VERSION}.zip"

for tool in bun dpkg-deb python3 sha256sum git; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "Erreur : l’outil requis est absent : $tool" >&2
    exit 1
  fi
done

if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "Erreur : committez ou stashez les modifications avant de construire la release." >&2
  exit 1
fi
if [[ -n "$(git ls-files --others --exclude-standard)" ]]; then
  echo "Erreur : des fichiers non suivis sont présents ; la release doit correspondre à un commit propre." >&2
  exit 1
fi

rm -rf "$OUT_DIR"
mkdir -p "$OUT_DIR"

bun install --frozen-lockfile
# The release PWA is same-origin by default. Docker Compose/Caddy supplies the
# API and Matrix routes; no local URL or credential is baked into the artifact.
VITE_API_BASE_URL="" VITE_MATRIX_BASE_URL="" VITE_APP_NAME="Lienor" bun run build

test -f dist/index.html
test -f dist/manifest.webmanifest
test -f dist/sw.js

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT
STAGE="$WORK_DIR/root"
mkdir -p "$STAGE/opt/lienor" "$STAGE/usr/bin" "$STAGE/DEBIAN"

# Copy only tracked files. In particular, never copy .env, signing keys, local
# databases, node_modules, editor files or other ignored working-tree data.
while IFS= read -r -d '' file; do
  [[ -f "$file" ]] || continue
  case "$file" in
    .env.example|deploy/.env.docker.example)
      ;;
    .env|.env.*|*/.env|*/.env.*|*.signing.key|homeserver.yaml|*/homeserver.yaml)
      echo "Erreur : refus d’inclure un fichier sensible dans le paquet : $file" >&2
      exit 1
      ;;
  esac
  mode=0644
  if [[ -x "$file" || "$file" == deploy/scripts/*.sh || "$file" == backend/docker-entrypoint.sh ]]; then
    mode=0755
  fi
  install -D -m "$mode" "$file" "$STAGE/opt/lienor/$file"
done < <(git ls-files -z)

# The PWA is intentionally included even though dist/ is ignored by Git.
cp -a dist "$STAGE/opt/lienor/dist"
install -m 0755 deploy/packaging/lienor "$STAGE/usr/bin/lienor"

cat > "$STAGE/DEBIAN/control" <<EOF
Package: lienor
Version: $DEB_VERSION
Section: net
Priority: optional
Architecture: all
Maintainer: Lienor maintainers <noreply@github.com>
Depends: bash, coreutils, python3, openssl
Suggests: docker.io
Homepage: https://github.com/pnoualhier/Lienor
Description: Lienor private family communication deployment bundle
 Installs the Lienor PWA, FastAPI backend, Matrix Synapse and Docker Compose
 files under /opt/lienor, plus the /usr/bin/lienor administration wrapper.
 This is a test release candidate, not a production validation.
EOF

{
  echo "release=$RELEASE_VERSION"
  echo "commit=$(git rev-parse HEAD)"
} > "$STAGE/opt/lienor/RELEASE"
chmod 0644 "$STAGE/opt/lienor/RELEASE"

dpkg-deb --root-owner-group --build "$STAGE" "$DEB_FILE"

python3 - "$ROOT/dist" "$PWA_FILE" <<'PY'
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile
import sys

source = Path(sys.argv[1])
target = Path(sys.argv[2])
with ZipFile(target, "w", compression=ZIP_DEFLATED, compresslevel=9) as archive:
    for path in sorted(source.rglob("*")):
        if path.is_file():
            archive.write(path, path.relative_to(source).as_posix())
PY

(
  cd "$OUT_DIR"
  sha256sum "$(basename "$DEB_FILE")" "$(basename "$PWA_FILE")" > SHA256SUMS
)

printf 'Release artifacts created in %s\n' "$OUT_DIR"
printf '  %s\n' "$(basename "$DEB_FILE")" "$(basename "$PWA_FILE")" SHA256SUMS
