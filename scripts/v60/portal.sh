#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
patch="$PWD/portal.patch"
branch=feat/v60-ofertas-extraordinarias
d=$(mktemp -d "$HOME/portal-v60-XXXXXXXX")
echo "Frontend aislado en $d/portal"
git clone --depth 1 --branch main git@github.com:apoyotecnologia02-gif/avioa-frontend.git "$d/portal"
cd "$d/portal"
git switch -c "$branch"
test "$(git hash-object components/offers-manager/OffersPortalPage.tsx)" = 8acec857cda32f89e7d2da4bbd863114944d944c || { echo 'Cambió la página de ofertas. Revisar antes de aplicar.'; exit 1; }
git apply --check "$patch"
git apply --index "$patch"
git diff --cached --check
git --no-pager diff --cached --stat
git commit -m "V6.0: pestaña de ofertas extraordinarias con avisos personales"
if [[ "${1:-}" == publicar ]]; then
 git push -u origin "HEAD:refs/heads/$branch"
else
 echo "Solo local. Para publicar desde $d/portal ejecutar git push -u origin HEAD:refs/heads/$branch"
fi
