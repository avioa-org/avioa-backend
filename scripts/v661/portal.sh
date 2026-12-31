#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
D=$(mktemp -d "$HOME/portal-v661-XXXXXXXX")
git clone --depth 1 --single-branch --branch feat/v60-ofertas-extraordinarias \
 git@github.com:apoyotecnologia02-gif/avioa-frontend.git "$D/portal"
cd "$D/portal"
test "$(git rev-parse HEAD)" = ff825df158b833638909bb504629af4c6365c950 || { echo "Frontend distinto del validado";exit 1; }
git apply --check "$here/../v64/portal.patch"
git apply "$here/../v64/portal.patch"
sha256sum -c "$here/../v64/portal.sha256"
python3 -I -B "$here/prepare.py" "$PWD"
git diff --check
git status --short
echo "Frontend local $D/portal · sin push ni publicación"
