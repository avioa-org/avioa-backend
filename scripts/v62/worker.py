"""One leased check per tick. Only --live plus an explicit opt-in enables providers."""
import asyncio
import contextlib
import datetime as dt
import fcntl
import json
import math
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
import time
from zoneinfo import ZoneInfo

TZ = ZoneInfo("America/Bogota")
ROOT = Path("/opt/infra/projects")
FLIGHTS, HOTELS = ROOT/"searchapi_vuelos", ROOT/"cazador_ofertas"
HOME = Path.home()/".avioa-v62"
def now():
    return dt.datetime.now(TZ)

def sql(query, **args):
    # All values are passed via quoted psql variables. Never interpolate offer fields into SQL.
    cmd=["psql","-X","-qAt","-w","-v","ON_ERROR_STOP=1","service=avioa_v62"]
    for k,v in args.items():
        cmd.extend(["-v",k+"="+str(v)])
    return subprocess.run(cmd,input=query,text=True,check=True,timeout=20,capture_output=True).stdout.strip()

CLAIM="""
WITH due AS (
 SELECT j.alert,j.hours,a.card FROM avioa_v62_job j JOIN avioa_v62_alert a ON a.id=j.alert
 WHERE j.finished IS NULL AND j.due<=now()
 AND j.due>now()-interval '2 hours'
 AND (j.claimed IS NULL OR j.claimed<now()-interval '25 minutes')
 AND a.state NOT IN ('Descartada','Oferta comercial creada')
 AND (a.card->>'departure')::date>(now() AT TIME ZONE 'America/Bogota')::date
 AND (j.hours<48 OR EXISTS(SELECT 1 FROM avioa_v62_job old
    WHERE old.alert=j.alert AND old.hours=24 AND old.result->>'status'='Igual o menor'))
 ORDER BY j.due LIMIT 1 FOR UPDATE OF j SKIP LOCKED
)
UPDATE avioa_v62_job j SET claimed=now() FROM due
WHERE j.alert=due.alert AND j.hours=due.hours
RETURNING json_build_object('id',j.alert,'h',j.hours,'token',j.claimed,'card',due.card);
"""
FINISH="""
WITH updated AS (
 UPDATE avioa_v62_job SET result=:'result'::jsonb,finished=now()
 WHERE alert=:'id' AND hours=:'h'::int AND claimed=:'token'::timestamptz AND finished IS NULL
 RETURNING alert,result
)
UPDATE avioa_v62_alert a SET state='Precio actualizado',version=version+1, actor='Revalidación',
 events=events||jsonb_build_array(jsonb_build_object('state','Precio actualizado','actor','Revalidación','at',now()))
FROM updated u WHERE u.alert=a.id AND a.state NOT IN ('Descartada','Oferta comercial creada')
AND u.result ? 'price' AND (u.result->>'price')::numeric<>(u.result->>'initial')::numeric;
"""

def calm():
    sys.path.insert(0,str(HOTELS))
    try:
        from recursos_v52 import contador, medir, frenos
        before=contador()
        for _ in range(3):
            time.sleep(1)
            after=contador()
            if frenos(medir(before,after)):
                return False
            before=after
        return True
    finally:
        sys.path.pop(0)

def target(card):
    items=[card,*card.get("alternatives",[])]
    return min((r for r in items if r['savings']*100>=15*r['previous']),key=lambda r:r['price'])

def calculate(r,v,hotel):
    if not v or not hotel:
        return {"status":"Sin evidencia"}
    if (v["origen"],v["destino"],v["ida"],v["regreso"],v["noches"],v["moneda"]) != (
          r["origin"],r["airport"],r["departure"],r["returnDate"],r["nights"],"COP"):
        raise ValueError("Cambio de viaje")
    fixed=v.get('cargo_fijo') or 0
    flight=v['precio']
    if not (fixed in (0,125000,250000) and flight>fixed and hotel>0
            and 0<=r['taxPercent']<=100 and r['fixedServices']>=0):
        raise ValueError("Componentes inválidos")
    total=math.floor(flight+hotel/2+(flight-fixed)*r["taxPercent"]/100+r["fixedServices"]+.5)
    return dict(price=total,initial=r["price"],status="Igual o menor" if total<=r["price"] else "Subió")

def flight(r):
    from config import settings as cfg
    from searchapi_client.client import Cliente
    from searchapi_client.flights import confirm_pair
    from pipeline import madrid,santa_marta,rio_vuelta as rio
    dest=r["airport"]
    route=next(dict(v,noches=r["nights"]) for v in cfg.DESTINOS
               if v["origin"]==r["origin"] and v["code"]==dest and (dest=='GIG' or v['noches']==r['nights']))
    pair=dict(ida=r["departure"],regreso=r["returnDate"],noches=r["nights"],precio_est=0)
    journal=HOME/"consumo.sqlite"
    day=now().date()
    month=day.strftime('%Y-%m')
    def count(path,period):
        with contextlib.closing(sqlite3.connect(path.as_uri()+"?mode=ro",uri=True,timeout=1)) as db:
            return db.execute("SELECT count(*) FROM attempts WHERE "+period[0],(period[1],)).fetchone()[0]
    def remaining():
        paths=[cfg.SEARCHAPI_STATE,Path.home()/'.avioa-solo-vuelos-v53/consumo.sqlite',journal]
        monthly=sum(count(p,('month=?',month)) for p in paths)
        daily=count(journal,("date(ts,'unixepoch','-5 hours')=?",day.isoformat()))
        return min(120-daily, min(cfg.SEARCHAPI_MONTHLY_LIMIT,90000)-monthly-2700)
    class Limited(Cliente):
        def _pedir(self,*args,**kwargs):
            if now().date()!=day or remaining()<1:
                from searchapi_client.client import LimiteAgotado
                raise LimiteAgotado("Reserva de operación")
            return super()._pedir(*args,**kwargs)
    with contextlib.closing(Limited(cfg.SEARCHAPI_KEY,journal,12,4000,timeout=20,pause=max(1,cfg.PAUSA_SEG))) as cli:
        if dest=='GIG':
            plans=rio.evaluar(cli,route,pair,{r["nights"]})
            if not plans:return None
            floor=min(p["price"] for p in plans)
            results=[]
            for p in rio.orden_reservas([x for x in plans if rio.en_banda(x["price"],floor)]):
                booking=cli.buscar({**rio.parametros(route),"engine":"google_flights","outbound_date":pair["ida"],
                    "return_date":pair["regreso"],"booking_token":p["inbound"]["booking_token"]},tipo="rio_vendedor_vuelta")
                legs=rio.tramos_confirmados(booking,p)
                seller=rio.vendedor_directo(booking,*legs) if legs else None
                if seller and (not cfg.MAX_PRECIO_PAQUETE or seller["price"]<=cfg.MAX_PRECIO_PAQUETE):
                    results.append(rio.oferta(p,seller,*legs))
                if len(results)>=2:break
            return min(results,key=lambda x:x['precio'],default=None)
        confirm={"MAD":madrid.confirmar,"SMR":santa_marta.confirm_pair}.get(dest,confirm_pair)
        return confirm(cli,route,pair,cfg.FILTRAR_ESCALAS,cfg.MAX_PRECIO_PAQUETE)

async def hotel(r):
    import lotes_hoteles_directos as l
    out=dt.date.fromisoformat(r["returnDate"])
    start=out-dt.timedelta(days=r["nights"])
    if not re.fullmatch(r'[A-Za-z0-9_-]+',r['code']) or start<dt.date.fromisoformat(r["departure"]):
        raise ValueError('Estancia inválida')
    url=l.generar_deeplink_hotel(r['code'],start,r["nights"])
    async with asyncio.timeout(330):
        async with l.NavegadorHotel(timeout_seconds=90) as nav:
            html=await nav.obtener_html(url)
    l.verificar_ocupacion_y_fechas(html,start.isoformat(),out.isoformat(),r["nights"])
    rates=l.obtener_tarifas(html,start.isoformat(),now().date().isoformat())
    norm=lambda s:" ".join(s.upper().split())
    return min((x['precio_cop'] for x in rates if norm(x['habitacion'])==norm(r['room'])
                and norm(x['regimen'])==norm(r['board'])),default=None)

def invoke(root,mode,r):
    proc=subprocess.run([str(root/'.venv/bin/python'),'-I','-B',str(Path(__file__).resolve()),mode],
        input=json.dumps(r),text=True,cwd=root,timeout=420,check=True,capture_output=True)
    return json.loads(proc.stdout.splitlines()[-1])

def run():
    os.umask(0o077)
    HOME.mkdir(mode=0o700,exist_ok=True)
    with (HOME/'worker.lock').open('a') as lock:
        try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:return
        if not calm():return
        raw=sql(CLAIM)
        if not raw:return
        job=json.loads(raw)
        r=target(job["card"])
        try:
            v=invoke(FLIGHTS,"flight",r)
            if v and r['airport']=='GIG' and (dt.date.fromisoformat(r['returnDate'])-
                dt.datetime.fromisoformat(v['llegada_ida']).date()).days!=r['nights']:
                v=None
            if v and not calm():
                result={"status":"Sin evidencia por carga"}
            else:
                cost=invoke(HOTELS,"hotel",r) if v else None
                result=calculate(r,v,cost)
        except Exception as exc:
            result={"status":"Sin evidencia · "+type(exc).__name__}
        result.update(room=r['room'],at=now().isoformat())
        sql(FINISH,id=job["id"],h=job["h"],token=job["token"],result=json.dumps(result,allow_nan=False))
        print(job['id'][:10],job['h'],result['status'])

if __name__=='__main__':
    mode=sys.argv[1] if len(sys.argv)==2 else ''
    if os.environ.get('AVIOA_V62_LIVE')!='1' or mode not in ('--live','flight','hotel'):
        sys.exit('Consultas reales desactivadas')
    if mode=='--live':
        run()
    else:
        sys.path.insert(0,str(FLIGHTS if mode=='flight' else HOTELS))
        row=json.load(sys.stdin)
        with contextlib.redirect_stdout(sys.stderr):
            response=flight(row) if mode=='flight' else asyncio.run(hotel(row))
        print(json.dumps(response,allow_nan=False))
