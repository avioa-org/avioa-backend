#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
patch="$PWD/portal.patch"
branch=feat/v60-ofertas-extraordinarias
d=$(mktemp -d "$HOME/portal-v61-XXXXXXXX")
echo "Frontend aislado en $d/portal"
git clone --depth 1 --single-branch --branch "$branch" git@github.com:apoyotecnologia02-gif/avioa-frontend.git "$d/portal"
cd "$d/portal"
f=components/offers-manager/ExtraordinaryOffers.tsx
if git apply --reverse --check "$patch" 2>/dev/null; then echo 'V6.1 ya instalada en la rama'; exit 0; fi
test "$(git hash-object "$f")" = a20b84c1a3de0f85dda9cff334224deaa4c384c9 || { echo 'Cambió el frontend. Revisar antes de publicar.'; exit 1; }
git apply --check "$patch"
git apply --index "$patch"
git diff --cached --check
git --no-pager diff --cached --stat
git commit -m "V6.1: agrupar habitaciones y filtrar ofertas por categoría, régimen y revisión"
if [[ "${1:-}" == publicar ]]; then
 git push origin "HEAD:refs/heads/$branch"
else
 echo "Solo local. Desde $d/portal puedes publicar con git push origin HEAD:refs/heads/$branch"
fi
