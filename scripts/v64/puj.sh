#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
unset AVIOA_V63_LIVE AVIOA_V64_LIVE AVIOA_V64 AVIOA_V63
[[ $# == 1 && ( $1 == plan || $1 == real ) ]] || { echo "Usa plan o real"; exit 1; }
mode=$1
P=/opt/infra/projects/cazador_ofertas
F=/opt/infra/projects/searchapi_vuelos
D="$HOME/.avioa-v64/puj-20261230"
mkdir -p "$D"
exec 9>"$D/lanzador.lock"
flock -n 9 || { echo "Lanzamiento activo"; exit 1; }
if [[ -e "$D/iniciado" || -e "$D/cancelar" || -e "$D/resultados.jsonl" ]]; then
 echo 'Serie iniciada o cancelada. No se duplica.'; exit 1
fi
flock -n "$D/serie.lock" true || { echo 'Piloto en curso'; exit 1; }
py="$P/.venv/bin/python"
"$py" -I -B scripts/v64/test_piloto.py
if [[ "$mode" == plan ]]; then
 bash scripts/v64/probar_sql.sh
fi
ops="$PWD/scripts/v63"
(
 cd "$F"
 .venv/bin/python -I -B - "$ops" <<'PY'
import sys
from pathlib import Path
sys.path[:0]=[str(Path.cwd()),sys.argv[1]]
from config import settings as cfg
from operation64 import remaining,TZ
from datetime import datetime
from searchapi_client.client import Cliente
from searchapi_client.flights import confirm_pair
from pipeline import madrid,santa_marta,rio_vuelta
if not cfg.SEARCHAPI_KEY or not {'BOG','MDE'}<={r['origin'] for r in cfg.DESTINOS if r['code']=='PUJ' and r['noches']==3}:
    sys.exit('Falta configuración PUJ o SearchApi')
paths=[cfg.SEARCHAPI_STATE,Path.home()/'.avioa-solo-vuelos-v53/consumo.sqlite',Path.home()/'.avioa-v63/consumo.sqlite']
free=remaining(paths,datetime.now(TZ),cfg.SEARCHAPI_MONTHLY_LIMIT)
print('Margen de revalidaciones tras reservas',free)
if free<36:sys.exit('Fuera de horario o margen insuficiente')
PY
)
tmp=$(mktemp "$D/plan.XXXXXXXX")
trap 'rm -f -- "$tmp"' EXIT
bundle=$(tar -cf - scripts/v64/candidatas.mjs src/modules/offers-manager/catalog/extraordinary.ts | base64 -w0)
ionice -c3 nice -n 15 "$py" -I -B scripts/v62/historico.py 2026-12-30 2026-12-30 |
 docker run --rm -i --network none --read-only --cap-drop ALL --security-opt=no-new-privileges \
 --cpus=0.5 --memory=512m --pids-limit=32 --user node \
 --tmpfs /v62:rw,noexec,nosuid,nodev,size=2m,mode=1777 node:24-alpine sh -ec '
 cd /v62
 printf "%s" "$1" | base64 -d | tar -xf -
 exec node --experimental-strip-types scripts/v64/candidatas.mjs' v62 "$bundle" >"$tmp"
"$py" -I -B scripts/v64/piloto.py plan <"$tmp"
if [[ "$mode" == real ]]; then
 nohup nice -n 15 "$py" -I -B -u scripts/v64/piloto.py real 9>&- <"$tmp" >>"$D/piloto.log" 2>&1 &
 pid=$!
 echo "PID $pid · LOG $D/piloto.log"
 sleep 2
 tail -8 "$D/piloto.log"
 kill -0 "$pid" 2>/dev/null || wait "$pid"
fi
