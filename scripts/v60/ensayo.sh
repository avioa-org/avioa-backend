#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
P=/opt/infra/projects/cazador_ofertas
DAY=${1:-$(TZ=America/Bogota date +%F)}
IMAGE=node:24-alpine
docker image inspect "$IMAGE" >/dev/null 2>&1 || docker pull "$IMAGE"
run_node() {
 docker run --rm -i --network none --read-only --cap-drop ALL --security-opt=no-new-privileges --cpus=0.5 --memory=512m --pids-limit=32 \
 -v "$PWD/src/modules/offers-manager/catalog:/src/modules/offers-manager/catalog:ro" \
 -v "$PWD/scripts/v60:/scripts/v60:ro" "$IMAGE" node --experimental-strip-types "$@"
}
run_node /scripts/v60/test.mjs </dev/null
ionice -c3 nice -n 15 "$P/.venv/bin/python" -I -B scripts/v60/historico.py "$DAY" |
 run_node /scripts/v60/replay.mjs "$DAY"
