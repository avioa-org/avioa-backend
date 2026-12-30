#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
P=/opt/infra/projects/cazador_ofertas
DAY=${1:-2026-12-01}
END=${2:-2026-12-30}
unset AVIOA_V64 AVIOA_V64_LIVE AVIOA_V63 AVIOA_V63_LIVE
IMAGE=node:24-alpine
# Only static source goes in the archive. Keep stdin for the snapshot stream.
files=(scripts/v65/motor.mjs scripts/v65/test.mjs scripts/v651/{motor,test}.mjs scripts/v652/{comparar,motor,test,queue}.mjs src/modules/offers-manager/catalog/extraordinary.ts)
for f in "${files[@]}" scripts/v65/exportar.py; do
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
run_node scripts/v65/test.mjs </dev/null
run_node scripts/v651/test.mjs </dev/null
run_node scripts/v652/test.mjs </dev/null
if [[ "$DAY" == pruebas ]]; then exit 0; fi
D=$(mktemp -d "$HOME/avioa-v652-XXXXXXXX")
echo "INFORME $D"
ionice -c3 nice -n 15 "$P/.venv/bin/python" -I -B scripts/v65/exportar.py "$DAY" "$END" |
 run_node scripts/v652/comparar.mjs "$DAY" "$END" |
 python3 -I -B scripts/v652/informe.py "$D" | tee "$D/resumen.log"
echo "OK V6.5.2 · simulación comercial sin publicar · $D"
