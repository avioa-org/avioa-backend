import json, sys, tempfile
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parent))
import worker as w
r=dict(origin="MDE",airport="AUA",departure="2027-04-11",returnDate="2027-04-14",
         nights=3,room="Suite",price=2000000,previous=2500000,savings=500000,
         fixedServices=50000,taxPercent=10,board="TODO INCLUIDO",warnings=[],transfer="without")
v=dict(origen="MDE",destino="AUA",ida=r["departure"],regreso=r["returnDate"],
            noches=3,moneda="COP",precio=1000000,link="https://www.google.com/travel/flights")
h=dict(link="https://viajes.avioa.co/home",rates=[dict(room="Suite",board=r["board"],price=1800000)])
def test(price):
    return w.evaluate(r,v,dict(h,rates=[dict(h["rates"][0],price=price)]))
assert test(1800000)['offer']['price']==2050000
assert test(1600000)['offer']['price']==1950000
assert test(1950000)['offer']['drop']==15
assert test(1950002)['status']=="Sin descuento"
assert w.evaluate(r,None,None)['status']=="Vuelo no confirmado"
assert w.evaluate(r,v,{"soldOut":True})['status']=="Agotado"
assert w.evaluate(r,v,{"rates":[]})['status']=="Error técnico"
assert w.evaluate(dict(r,board='DESAYUNO'),v,h)['status'].startswith("Habitación")
assert w.evaluate(dict(r,alternatives=[dict(r,room='Junior')]),v,h)['offer']['alternatives']==[]
try:w.evaluate(r,dict(v,origen="BOG"),h)
except ValueError:pass
else:raise AssertionError("Cambio de origen")
with tempfile.TemporaryDirectory() as d,patch.object(w,'HOME',Path(d)),patch.object(w,'sql') as db,patch.object(w,'invoke') as fetch,patch.object(w,'calm') as calm:
    w.operating=lambda _:True
    calm.return_value=False
    w.run()
    db.assert_not_called()
    fetch.assert_not_called()
    calm.return_value=True
    job=json.dumps(dict(id='prueba',token=2,card=r))
    db.side_effect=[job,'t',job,'t']
    fetch.side_effect=[v,h]
    w.run()
    assert db.call_count==2 and fetch.call_count==2
    assert json.loads(db.call_args.kwargs["result"])["status"]=="Disponible"
    fetch.side_effect=TimeoutError()
    w.run()
    assert json.loads(db.call_args.kwargs["result"])["status"]=="Error técnico"
print("OK V6.3 precio, vuelo, habitación, régimen, agotado, reintento y freno de carga")
