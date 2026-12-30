#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
D=$(mktemp -d "$HOME/avioa-portal-v64-XXXXXXXX")
echo "Clon privado $D/portal"
git clone --depth 1 --single-branch --branch feat/v60-ofertas-extraordinarias \
  git@github.com:apoyotecnologia02-gif/avioa-frontend.git "$D/portal"
cd "$D/portal"
if [[ "$(git rev-parse HEAD)" != ff825df158b833638909bb504629af4c6365c950 ]]; then
  echo 'La rama del portal cambió. Se detiene sin aplicar el parche.'
  exit 1
fi
git apply --check "$here/portal.patch"
git apply "$here/portal.patch"
sha256sum -c "$here/portal.sha256"
git diff --check
git diff --stat
python3 -I -B "$here/portal.py" "$D/portal"
echo "Ensayo local del frontend en $D/portal sin commit, push ni despliegue"
