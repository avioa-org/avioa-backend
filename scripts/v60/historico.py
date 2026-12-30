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
from sync_google_sheets import _componentes_comerciales, columna_cargo

day = dt.date.fromisoformat(sys.argv[1])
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
          FROM paquetes WHERE fecha_consulta>=? AND fecha_consulta<? AND moneda='COP'
          ORDER BY fecha_consulta,id"""
        skipped = 0
        for row in db.execute(query, ((day-dt.timedelta(days=60)).isoformat(),(day+dt.timedelta(days=1)).isoformat())):
            r = dict(row)
            try:
                _, transfer, _, price = _componentes_comerciales(r)
                if transfer == 'Pendiente de cotizar' or not price:
                    skipped += 1
                    continue
                r['price'] = int(price)
            except (ValueError, TypeError, ArithmeticError):
                skipped += 1
                continue
            print(json.dumps(r,ensure_ascii=False,allow_nan=False))
        print('Excluidos por precio o traslado incompleto',skipped,file=sys.stderr)
