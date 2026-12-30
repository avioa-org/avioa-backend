#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
patch="$PWD/portal.patch"
branch=feat/v60-ofertas-extraordinarias
d=$(mktemp -d "$HOME/portal-v63-XXXXXXXX")
echo "Frontend aislado en $d/portal"
git clone --depth 1 --single-branch --branch "$branch" git@github.com:apoyotecnologia02-gif/avioa-frontend.git "$d/portal"
cd "$d/portal"

if git apply --reverse --check "$patch" 2>/dev/null; then echo 'V6.3 ya instalada en la rama'; exit 0; fi

test "$(git rev-parse HEAD)" = 16fa12083ddbcb9e7f7f8af83ba78e195f504cef || { echo "Cambió la rama del portal. Revisar antes de continuar."; exit 1; }
git apply --index --check "$patch"
git apply --index "$patch"
git diff --cached --check
git --no-pager diff --cached --stat
git commit -m "V6.3: reportes compartidos, copia protegida y vigencia"
if [[ "${1:-}" == publicar ]]; then
 git push origin "HEAD:refs/heads/$branch"
else
 echo "Solo local. Desde $d/portal puedes publicar con git push origin HEAD:refs/heads/$branch"
fi
