import sqlite3, datetime as dt, sys, tempfile
from pathlib import Path
from contextlib import closing
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'v63'))
import worker as w
from operation64 import capture, remaining, operating, TZ

t=dt.datetime(2026,12,30,10,0,tzinfo=TZ)
assert not operating(t.replace(hour=7,minute=29)) and operating(t.replace(hour=7,minute=30))
assert not operating(t.replace(hour=21))
with tempfile.TemporaryDirectory() as folder:
    root=Path(folder)
    paths=[root/f'{i}.sqlite' for i in range(3)]
    for p in paths:
        with closing(sqlite3.connect(p)) as db:
            db.execute('CREATE TABLE attempts(ts REAL,month TEXT,kind TEXT)')
    assert remaining(paths,t,90000)==600
    with closing(sqlite3.connect(paths[-1])) as db:
        db.executemany("INSERT INTO attempts VALUES(?,'2026-12','vuelo')",[(t.timestamp(),)]*599)
        db.commit()
        assert remaining(paths,t,90000)==1 and remaining(paths,t,3299)==0
        db.execute("INSERT INTO attempts VALUES(?,'2026-12','manual')",(t.timestamp(),))
        db.commit()
        assert remaining(paths,t,90000)==0 and remaining(paths,t+dt.timedelta(days=1),90000)==600
    print("OK V6.4 presupuesto compartido 599/600, corte mensual, cambio de día y horario Colombia")
    h=root/'cazador_ofertas/data/ofertas.db'
    f=root/'serpapi_vuelos/vuelos.db'
    for p in (h,f):p.parent.mkdir(parents=True)
    hotel='https://viajes.avioa.co/home'
    flight='https://www.google.com/travel/flights'
    with closing(sqlite3.connect(h)) as db:
        db.execute("""CREATE TABLE paquetes(id,fecha_consulta,origen,destino_vuelo,hotel_code,ida,regreso,noches,
            habitacion,regimen,moneda,deeplink_hotel,id_vuelo,precio_vuelo,link_vuelo,origen_detalle_tarifa,precio_hotel_total)""")
        db.execute("""INSERT INTO paquetes VALUES(1,'2026-12-30','MDE','AUA','DIVI','2027-04-11',
            '2027-04-14',3,'Suite','AI','COP',?,2,1000000,?,'portal',1800000)""",(hotel,flight))
        db.commit()
    with closing(sqlite3.connect(f)) as db:
        db.execute("CREATE TABLE ofertas(id,habilitado_hotel,visto_en,origen,destino,ida,regreso,noches,moneda,precio,link)")
        db.execute("""INSERT INTO ofertas VALUES(2,1,'2026-12-30T13:00:00Z','MDE','AUA','2027-04-11','2027-04-14',3,'COP',1000000,?)""",(flight,))
        db.commit()
    card=dict(id=1,origin='MDE',airport='AUA',code='DIVI',departure='2027-04-11',returnDate='2027-04-14',
              nights=3,room='Suite',board='AI',price=2050000,previous=2500000,taxPercent=10,fixedServices=50000,
              hotelUrl=hotel,flightUrl=flight,samples=7,warnings=[])
    job=dict(card=card,reuse=True)
    assert capture(job,root,t,w.evaluate)['offer']['price']==2050000
    assert not capture(dict(job,reuse=False),root,t,w.evaluate)
    assert not capture(job,root,t.replace(hour=20),w.evaluate)
    for patch in (dict(samples=6),dict(price=1),dict(warnings=['Revisar']),dict(room='otra')):
        assert not capture(dict(job,card=dict(card,**patch)),root,t,w.evaluate)
    print('OK V6.4 captura completa, manual, baja confianza, datos incompatibles y vencimiento a 12 horas')
