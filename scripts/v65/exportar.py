"""Export a private snapshot for the console only. No Google client is created."""
import datetime as dt
import json
from pathlib import Path
import shutil
import sqlite3
import sys
import tempfile
import time
from contextlib import closing

ROOT = Path('/opt/infra/projects/cazador_ofertas')
sys.path.insert(0, str(ROOT))
import sync_google_sheets
sync_google_sheets._AVIOA_TOTAL_PENDIENTE = False
from sync_google_sheets import _componentes_comerciales, columna_cargo

from collections import Counter
day = dt.date.fromisoformat(sys.argv[1])
end = dt.date.fromisoformat(sys.argv[2])
if day>end or (end-day).days>=90:
    sys.exit("Elige entre 1 y 90 días")
source = ROOT / 'data/ofertas.db'
with tempfile.TemporaryDirectory(prefix='avioa-v60-') as folder:
    if shutil.disk_usage(folder).free < source.stat().st_size * 2 + 512*1024**2:
        sys.exit('Sin margen de disco para la copia')
    with closing(sqlite3.connect(str(Path(folder)/'test.db'))) as db:
        start = time.monotonic()
        def guard(*_):
            if time.monotonic() - start > 90:
                raise TimeoutError('Copia cancelada, reintenta cuando haya menos actividad')
        with closing(sqlite3.connect(source.as_uri()+'?mode=ro', uri=True, timeout=1)) as src:
            src.execute('PRAGMA query_only=ON')
            src.backup(db, pages=128, progress=guard, sleep=0.1)
        db.row_factory = sqlite3.Row
        db.execute('PRAGMA query_only=ON')
        charge = columna_cargo(db, 'paquetes', 'cargo_fijo_vuelo')
        cols = {r[1] for r in db.execute('PRAGMA table_info(paquetes)')}
        if 'moneda' not in cols:
            sys.exit('Falta moneda en paquetes. No se asume COP.')
        query = f"""SELECT id,fecha_consulta,origen,destino_vuelo,destino_hotel,ida,regreso,
          noches,hotel_code,hotel_name,regimen,precio_vuelo,precio_paquete_persona,
          precio_hotel_total,deeplink_hotel,habitacion,moneda,{charge} AS cargo_fijo_vuelo
          FROM paquetes WHERE fecha_consulta>=? AND fecha_consulta<?
          ORDER BY fecha_consulta,id"""
        counts = Counter()
        coverage = Counter()
        for row in db.execute(query, ((day-dt.timedelta(days=60)).isoformat(),(end+dt.timedelta(days=1)).isoformat())):
            r = dict(row)
            scope = "corte" if r["fecha_consulta"][:10]>=day.isoformat() else "referencias"
            if r['moneda'] != 'COP':
                counts[scope,'moneda'] += 1
                continue
            try:
                _, transfer, _, price = _componentes_comerciales(r)
                r['transfer'] = 'without' if transfer in ('Pendiente de cotizar','No aplica') else 'with'
                r['price'] = int(price)
                r['cost'] = int(transfer) if r['transfer']=='with' else 0
                if r['price'] <= 0: raise ValueError()
            except (ValueError, TypeError, ArithmeticError):
                counts[scope,'importe o cargo inválido'] += 1
                continue
            coverage[scope, r['transfer']] += 1
            print(json.dumps(r,ensure_ascii=False,allow_nan=False))
        for k,v in coverage.most_common():
            print('COBERTURA',*k,v,file=sys.stderr)
        for k,v in counts.most_common():
            print('EXCLUIDOS',*k,v,file=sys.stderr)
        print('EXCLUIDOS comerciales',sum(counts.values()),file=sys.stderr)
        print(json.dumps({'complete':True}))
