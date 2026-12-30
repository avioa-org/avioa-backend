import sys, tempfile, datetime as dt, json, sqlite3, contextlib, subprocess
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parent))
import piloto as p
w=p.w
t=dt.datetime(2026,12,30,16,tzinfo=w.TZ)
def fake(root,mode,c):
    if mode=='flight':
        return dict(origen=c['origin'],destino='PUJ',ida=c['departure'],regreso=c['returnDate'],
                    noches=3,moneda='COP',precio=1000000,link='https://www.google.com/travel/flights')
    if c['origin']=='MDE':
        return dict(link='https://viajes.avioa.co/home',rates=[dict(room='Piscina',board='AI',price=1500000)])
    return dict(link='https://viajes.avioa.co/home',rates=[dict(room=c['room'],board=c['board'],price=2900000)])
with tempfile.TemporaryDirectory() as folder,patch.object(w,'now',return_value=t),patch.object(p.old,'closed',return_value=True),patch.object(w,'calm',return_value=True),patch.object(w,'invoke',side_effect=fake),patch.object(w,'sql',side_effect=AssertionError('SQL externo')),patch.object(p,'note'):
    p.BASE=Path(folder)/'pilot'
    w.HOME=Path(folder)
    w.HOTELS=Path(folder)/'hot'
    (w.HOTELS/'data').mkdir(parents=True)
    (w.HOTELS/'sync_google_sheets.py').write_text("""
_AVIOA_REGLAS={'services':{'flightTAPercent':18}}
def columna_cargo(*args):return '0'
def _componentes_comerciales(r):return 0,59000,47200,r['precio_paquete_persona']
""")
    items=[]
    with contextlib.closing(sqlite3.connect(w.HOTELS/'data/ofertas.db')) as db:
        db.execute('create table paquetes(hotel_code,destino_vuelo,regimen,habitacion,noches,precio_vuelo,precio_paquete_persona,precio_hotel_total,fecha_consulta,origen,ida,regreso,moneda)')
        for c in p.CASES:
            db.execute('insert into paquetes values(?,?,?,?,?,?,?,?,?,?,?,?,?)',(c['code'],'PUJ',c['board'],c['room'],3,1000000,c['price'],3000000,p.old.DAY,c['origin'],c['departure'],c['returnDate'],'COP'))
            items.append(dict(c,airport='PUJ',destination='Punta Cana',nights=3,transfer='with',warnings=[],confidence='Baja',samples=5,referenceDay='2026-11-15',referenceDeparture='2027-04-01',floors=[dict(room='PISCINA',board='AI',samples=8,previous=3800000)]))
        db.commit()
    if len(sys.argv)>1:items=json.loads(Path(sys.argv[1]).read_text())
    cards=p.prepare(items)
    assert len(cards)==3
    try:p.prepare(items[:2])
    except SystemExit:pass
    else:raise AssertionError('Falta captura')
    p.run(cards)
    results=[json.loads(line) for line in (p.BASE/'resultados.jsonl').read_text().splitlines()]
    assert len(results)==3 and w.invoke.call_count==5 and results[0]['original']
    assert 'vuelo reutilizado' in results[1]['traza']
    assert not results[2]['original'] and results[2]['alternativas']
    try:p.run(cards)
    except SystemExit:pass
    else:raise AssertionError('Serie duplicada')
    series=p.Series(fake)
    series.calls=3
    try:series.dispatch(None,'flight',cards[0])
    except w.Diagnostic:pass
    else:raise AssertionError('Cuarto vuelo')
print('OK simulación PUJ · 3 capturas, vuelo compartido, alternativa separada, tope y duplicados')
