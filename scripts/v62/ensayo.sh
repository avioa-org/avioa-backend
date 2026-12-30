#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
P=/opt/infra/projects/cazador_ofertas
DAY=${1:-$(TZ=America/Bogota date +%F)}
IMAGE=node:24-alpine
# Only static source goes in the archive. Keep stdin for the snapshot stream.
files=(scripts/v61/test.mjs scripts/v61/replay.mjs scripts/v60/test.mjs scripts/v62/test.mjs scripts/v62/replay.mjs src/modules/offers-manager/catalog/extraordinary.ts)
for f in "${files[@]}" scripts/v62/historico.py; do
  [[ -f "$f" && -r "$f" && ! -L "$f" ]] || { echo "Archivo local ausente o ilegible: $f" >&2; exit 1; }
done
bundle=$(tar -cf - -- "${files[@]}" | base64 -w0)
docker image inspect "$IMAGE" >/dev/null 2>&1 || docker pull "$IMAGE"
run_node() {
  docker run --rm -i --network none --read-only --cap-drop ALL \
    --security-opt=no-new-privileges --cpus=0.5 --memory=512m --pids-limit=32 \
    --user node --tmpfs /v62:rw,noexec,nosuid,nodev,size=2m,mode=1777 \
    "$IMAGE" sh -ec '
      umask 077
      cd /v62
      printf "%s" "$1" | base64 -d | tar -xf -
      shift
      exec node --experimental-strip-types "$@"
    ' v62 "$bundle" "$@"
}
run_node scripts/v60/test.mjs </dev/null
run_node scripts/v61/test.mjs </dev/null
python3 -I -B scripts/v62/test_worker.py
run_node scripts/v62/test.mjs </dev/null
ionice -c3 nice -n 15 "$P/.venv/bin/python" -I -B scripts/v62/historico.py "$DAY" "${2:-$DAY}" |
  run_node scripts/v62/replay.mjs "$DAY" "${2:-$DAY}" "${DESTINOS_VENDIDOS:-}" "${HOTELES_VENDIDOS:-}"
