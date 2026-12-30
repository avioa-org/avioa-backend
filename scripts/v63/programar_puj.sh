#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
H=/opt/infra/projects/cazador_ofertas
F=/opt/infra/projects/searchapi_vuelos
D=$HOME/.avioa-v63/piloto-puj-20261230
mkdir -p "$D"
exec 9>"$D/lanzador.lock"
flock -n 9 || { echo 'Ya hay un lanzamiento en curso'; exit 1; }
test ! -e "$D/iniciado" || { echo 'Piloto ya iniciado. No se duplica.'; exit 1; }
test ! -e "$D/cancelar" || { echo 'Piloto cancelado.'; exit 1; }
flock -n "$D/espera.lock" true || { echo 'Ya está programado'; exit 0; }
unset AVIOA_V63_LIVE
"$H/.venv/bin/python" -I -B test_piloto_puj.py >"$D/simulacion.log"
tail -1 "$D/simulacion.log"
"$H/.venv/bin/python" -I -B piloto_puj.py plan
(
cd "$F"
.venv/bin/python -I -B - <<'PY'
import sys,sqlite3,contextlib
from pathlib import Path
sys.path.insert(0,str(Path.cwd()))
from config import settings as cfg
from searchapi_client.client import Cliente
from searchapi_client.flights import confirm_pair
from pipeline import madrid,santa_marta,rio_vuelta
if not cfg.SEARCHAPI_KEY:raise SystemExit("Falta configuración de SearchApi")
if not {'BOG','MDE'}<={r['origin'] for r in cfg.DESTINOS if r['code']=='PUJ' and r['noches']==3}:
    raise SystemExit("Falta una ruta PUJ de tres noches")
total=0
pilot=Path.home()/'.avioa-v63/consumo.sqlite'
for db in [cfg.SEARCHAPI_STATE,Path.home()/'.avioa-solo-vuelos-v53/consumo.sqlite',pilot]:
    if db==pilot and not db.exists():continue
    with contextlib.closing(sqlite3.connect(db.as_uri()+'?mode=ro',uri=True,timeout=2)) as con:
        total+=con.execute("SELECT COUNT(*) FROM attempts WHERE month='2026-12'").fetchone()[0]
remaining=min(cfg.SEARCHAPI_MONTHLY_LIMIT,90000)-total-2700
print('Margen local tras reserva',remaining)
if remaining<24:raise SystemExit("Sin margen local para el piloto. No se cambian topes.")
PY
)
nohup nice -n 15 "$H/.venv/bin/python" -I -B -u piloto_puj.py esperar 9>&- </dev/null >>"$D/piloto.log" 2>&1 &
pid=$!
echo "PID $pid · LOG $D/piloto.log"
sleep 2
tail -6 "$D/piloto.log"
kill -0 "$pid" 2>/dev/null || wait "$pid"
