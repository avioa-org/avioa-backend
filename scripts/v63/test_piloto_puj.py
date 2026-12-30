import sys, tempfile, json, datetime, sqlite3, contextlib
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parent))
import piloto_puj as p
with tempfile.TemporaryDirectory() as d,patch.object(p.w,'now',return_value=datetime.datetime(2026,12,30,16,tzinfo=p.w.TZ)),patch.object(p.w,'calm',return_value=True),patch.object(p.w,'invoke') as fetch:
    root=Path(d)
    p.BASE=root/'pilot'
    p.w.HOME=root
    p.LOGS=root/'logs'
    p.w.HOTELS=root/'hot'
    (p.w.HOTELS/'data').mkdir(parents=True)
    (p.LOGS/p.SERIES).mkdir(parents=True)
    log=p.LOGS/'coordinador_cazadores.log'
    report=p.LOGS/p.SERIES/'recuperacion.json'
    log.write_text('===== COORDINADOR INICIO 2026-12-30T12:30:01+00:00 =====\n'+p.SERIES+'\nFIN COLA | procesadas=1088\nRECUPERACION {}\n')
    assert not p.closed()
    report.write_text(json.dumps(dict(dia=p.DAY,completa=True)))
    assert not p.closed()
    with log.open('a') as f:print('===== COORDINADOR FIN 2026-12-30T20:07:56+00:00 =====',file=f)
    report.write_text(json.dumps(dict(dia=p.DAY,completa=False)))
    assert not p.closed()
    report.write_text(json.dumps(dict(dia=p.DAY,completa=True)))
    # Only synthetic data. No production modules required.
    (p.w.HOTELS/'sync_google_sheets.py').write_text("""
_AVIOA_REGLAS={'services':{'flightTAPercent':18}}
def columna_cargo(*args):return '0'
def _componentes_comerciales(r):
    return 0,(59000 if r['hotel_code']=='5125' else 118000),47200,r['precio_paquete_persona']
""")
    with contextlib.closing(sqlite3.connect(p.w.HOTELS/'data/ofertas.db')) as db:
        db.execute('create table paquetes(hotel_code,destino_vuelo,regimen,habitacion,noches,precio_vuelo,precio_paquete_persona,precio_hotel_total,fecha_consulta,origen,ida,regreso,moneda)')
        for r in p.CASES:
            db.execute('insert into paquetes values(?,?,?,?,?,?,?,?,?,?,?,?,?)',(r['code'],'PUJ',r['board'],r['room'],3,1000000,r['price'],3000000,p.DAY,r['origin'],r['departure'],r['returnDate'],'COP'))
        db.commit()
    def provider(root,mode,r):
        if mode=='flight':return dict(origen=r['origin'],destino='PUJ',ida=r['departure'],regreso=r['returnDate'],noches=3,moneda='COP',precio=1000000,link='https://www.google.com/travel/flights')
        return dict(link='https://viajes.avioa.co/home',rates=[dict(room=r['room'],board=r['board'],price=3000000)])
    fetch.side_effect=provider
    with patch.object(p.fcntl,'flock',return_value=None):
        p.run()
        try:p.run()
        except SystemExit as e:assert 'ya iniciada' in str(e)
        else:raise AssertionError('Segunda ejecución')
    assert fetch.call_count==4
    rows=[json.loads(x) for x in (p.BASE/'resultados.jsonl').read_text().splitlines()]
    assert len(rows)==2 and all(x['estado']=='Disponible' for x in rows)
    print('OK SIMULACIÓN · espera, cierre, dos casos y protección contra duplicados')
