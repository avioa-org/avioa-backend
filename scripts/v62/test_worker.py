from pathlib import Path
import sys, tempfile, json
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parent))
import worker as w
row=dict(origin="MDE",airport="AUA",departure="2027-04-11",returnDate="2027-04-14",
         nights=3,room="Suite",price=2100000,previous=3000000,savings=900000,
         fixedServices=50000,taxPercent=10)
flight=dict(origen="MDE",destino="AUA",ida=row["departure"],regreso=row["returnDate"],
            noches=3,moneda="COP",precio=1000000)
assert w.target(dict(row,alternatives=[dict(row,price=100,savings=1)]))["room"]=="Suite"
assert w.calculate(row,flight,1800000)["price"]==2050000
assert w.calculate(row,flight,2000000)["status"]=="Subió"
assert "price" not in w.calculate(row,None,100)
try:w.calculate(row,dict(flight,origen="BOG"),100)
except ValueError:pass
else:raise AssertionError("Cambio de origen")
with tempfile.TemporaryDirectory() as d, patch.object(w,'HOME',Path(d)), patch.object(w,'sql') as db, patch.object(w,'invoke') as fetch, patch.object(w,'calm') as calm:
    calm.return_value=False
    w.run()
    db.assert_not_called()
    fetch.assert_not_called()
    calm.return_value=True
    db.return_value=json.dumps(dict(id='prueba',h=2,token='t',card=row))
    fetch.side_effect=[flight,1800000]
    w.run()
    assert db.call_count==2 and fetch.call_count==2
    assert json.loads(db.call_args.kwargs["result"])["status"]=="Igual o menor"
print("OK V6.2 revalidación simulada, fechas, precios y freno de carga")
