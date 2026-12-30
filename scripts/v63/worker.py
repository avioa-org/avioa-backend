"""One leased check per tick. Only --live plus an explicit opt-in enables providers."""
import asyncio, hashlib, unicodedata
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

sys.path.insert(0,str(Path(__file__).resolve().parent))
from operation64 import capture, operating, remaining, DAILY
TZ = ZoneInfo("America/Bogota")
ROOT = Path("/opt/infra/projects")
FLIGHTS, HOTELS = ROOT/"searchapi_vuelos", ROOT/"cazador_ofertas"
HOME = Path.home()/".avioa-v63"
def now():
    return dt.datetime.now(TZ)

def sql(query, **args):
    # All values are passed via quoted psql variables. Never interpolate offer fields into SQL.
    cmd=["psql","-X","-qAt","-w","-v","ON_ERROR_STOP=1","service=avioa_v63"]
    if 'result' in args:
        # Keep the full payload out of argv. Hex is safe for a psql meta-command.
        query="\\set payload "+args.pop('result').encode().hex()+"\n"+query
    for k,v in args.items():
        cmd.extend(["-v",k+"="+str(v)])
    return subprocess.run(cmd,input=query,text=True,check=True,timeout=20,capture_output=True).stdout.strip()

CLAIM="SELECT avioa64_claim();"
FINISH="SELECT avioa64_finish(:'id',:'token'::int,convert_from(decode(:'payload','hex'),'UTF8')::jsonb);"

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
    total=math.floor(flight+hotel/2+math.floor((flight-fixed)*r["taxPercent"]/100+.5)+r["fixedServices"]+.5)
    return dict(price=total,initial=r.get('price'),status=('Nueva alternativa' if 'price' not in r else 'Igual o menor' if total<=r['price'] else 'Subió'))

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
    paths=[cfg.SEARCHAPI_STATE,Path.home()/'.avioa-solo-vuelos-v53/consumo.sqlite',journal]
    class Limited(Cliente):
        def buscar(self, params, tipo="search", cache=False):
            return super().buscar(dict(params,no_cache="true"),tipo=tipo,cache=False)
        def _pedir(self,*args,**kwargs):
            if now().date()!=day or remaining(paths,now(),cfg.SEARCHAPI_MONTHLY_LIMIT)<1:
                from searchapi_client.client import LimiteAgotado
                raise LimiteAgotado("Reserva de operación")
            return super()._pedir(*args,**kwargs)
    with contextlib.closing(Limited(cfg.SEARCHAPI_KEY,journal,12,DAILY*31,timeout=20,pause=max(1,cfg.PAUSA_SEG))) as cli:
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
    def rate(x):
        item=dict(room=x["habitacion"],board=x["regimen"],price=x["precio_cop"])
        if r.get("includePolicies66"):
            item.update(cancellation=x.get("politica_cancelacion"),penalty=x.get("penalidad_cancelacion"),
                        free=x.get("cancelacion_gratuita"),until=x.get("cancelacion_gratis_hasta"))
        return item
    return dict(link=url,rates=[rate(x) for x in rates])

def evaluate(card,v,data):
    from urllib.parse import urlparse
    if not v:
        return {"status":"Vuelo no confirmado"}
    if data and data.get("soldOut"):return {"status":"Agotado"}
    if not data or not data.get("rates"):
        return {"status":"Error técnico","detail":"Sin tarifas verificables"}
    for link,host in [(data["link"],"viajes.avioa.co"),(v["link"],"www.google.com")]:
        u=urlparse(link)
        if u.scheme!="https" or u.hostname!=host or u.username or u.password or u.port:
            raise ValueError("Enlace no válido")
    if card['airport']=='GIG' and (dt.date.fromisoformat(card['returnDate'])-dt.datetime.fromisoformat(v['llegada_ida']).date()).days!=card['nights']:
        raise ValueError("Cambio de estancia")
    norm=normalize
    found=[]
    prices=[]
    for r in [card,*card.get("alternatives",[])]:
        hotel=min((x["price"] for x in data["rates"] if norm(x["room"])==norm(r["room"])
                   and norm(x["board"])==norm(r["board"]) and x["price"]>0),default=None)
        if not hotel:continue
        p=calculate(r,v,hotel)["price"]
        saved=r["previous"]-p
        prices.append(dict(room=r["room"],board=r["board"],price=p))
        if 100*saved<15*r["previous"]:continue
        item=dict(r,price=p,savings=saved,drop=round(100*saved/r['previous'],2),
                  level="Excepcional" if 100*saved>=25*r["previous"] else "Extraordinaria",
                  flightUrl=v["link"],hotelUrl=data['link'])
        item.pop("alternatives",None)
        item.pop("floors",None)
        found.append(item)
    if not found:
        return dict(status="Sin descuento" if prices else "Habitación o régimen no confirmado",prices=prices)
    found.sort(key=lambda x:(bool(x["warnings"]),-x['drop'],x['price']))
    return dict(status="Disponible",prices=prices,offer=dict(found[0],alternatives=found[1:],
                priority=True,attention=any(x['warnings'] for x in found)))

def invoke(root,mode,r):
    if not operating(now()):raise Diagnostic('fuera_horario')
    proc=subprocess.run([str(root/'.venv/bin/python'),'-I','-B',str(Path(__file__).resolve()),mode],
        input=json.dumps(r),text=True,cwd=root,timeout=380,check=False,capture_output=True)
    if proc.returncode:
        raise Diagnostic("subproceso_"+str(proc.returncode))
    response=json.loads(proc.stdout.splitlines()[-1])
    if isinstance(response,dict) and response.get("_failure"):
        raise Diagnostic(response["_failure"])
    return response


class Diagnostic(Exception):
    pass

def classify(exc):
    # Return bounded categories only. Browser exceptions can contain tokens and URLs.
    if isinstance(exc,Diagnostic):return str(exc)
    msg=str(exc).lower()
    if 'execution context was destroyed' in msg:return 'navegacion_contexto'
    if 'net::err_' in msg:return 'red_navegador'
    if 'sin tarifas con condiciones' in msg:return 'politicas_sin_verificar'
    if 'no se verific' in msg:return 'ocupacion_o_fechas'
    if 'timeout' in type(exc).__name__.lower() or 'timeout' in msg:return 'tiempo_agotado'
    if isinstance(exc,subprocess.CalledProcessError):return 'salida_'+str(exc.returncode)
    return type(exc).__name__[:48]

def normalize(x):
    return ' '.join(unicodedata.normalize('NFC',x).upper().split())

def assess(card,v,data,day):
    if not v or not data or not data.get('rates') or data.get('soldOut'):
        return evaluate(card,v,data)
    # Each board gets an independent alert. Only freshly matched rooms may appear.
    groups={}
    base=normalize(card['board'])
    for x in [card,*card.get('alternatives',[])]:
        if normalize(x['board'])==base:
            groups.setdefault(base,{})[normalize(x['room'])]=x
    returned={(normalize(x['board']),normalize(x['room'])):x for x in data['rates']}
    for f in card.get('floors',[]):
        key=(normalize(f['board']),normalize(f['room']))
        if key not in returned or f['samples']<3 or f['previous']<=0:continue
        board,room=key
        if room in groups.get(board,{}):continue
        sample=returned[key]
        confidence='Alta' if f['samples']>=20 else 'Media' if f['samples']>=7 else 'Baja'
        warnings=['Menos de 7 días comparables'] if confidence=='Baja' else []
        if re.search(r'ALL[ -]INCLUSIVE|TODO INCLUIDO',card.get('hotel',''),re.I) and not re.match(r'^(TODO INCLUIDO|ALL INCLUSIVE|AI)\b',board):
            warnings.append('Confirmar régimen registrado')
        row={k:card[k] for k in ('origin','airport','destination','code','hotel','nights','departure','returnDate','transfer','taxPercent','fixedServices')}
        row.update(f,room=sample['room'],board=sample['board'],confidence=confidence,
                   warnings=warnings,key=json.dumps([day,board,room]),discovered=True)
        groups.setdefault(board,{})[room]=row
    result=None
    additional=[]
    observed=[]
    for board,rooms in groups.items():
        first,*others=rooms.values()
        check=evaluate(dict(first,alternatives=others),v,data)
        observed.extend(check.get('prices',[]))
        if board==base:
            result=check
        elif check['status']=='Disponible':
            scope=[card['origin'],card['airport'],card['code'],card['departure'],card['returnDate'],card['nights'],board,card['transfer']]
            key=hashlib.sha256(json.dumps(scope,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
            additional.append(dict(id=key,offer=check['offer']))
    result.update(prices=observed,additional=additional)
    return result

def verify(job):
    card=job['card']
    trace=[]
    stage='control'
    flight_info=job.get('retryFlight')
    def fresh():
        if not flight_info:return False
        # Absolute timestamp for cross-process retries, fail closed on clock rollback.
        return 0<=time.time()-flight_info['at']<600
    def refresh():
        nonlocal flight_info,stage
        stage='vuelo'
        if fresh():
            trace.append('vuelo reutilizado')
            return True
        flight_info=None
        start=time.time()
        v=invoke(FLIGHTS,'flight',card)
        if not v:return False
        fields=('origen','destino','ida','regreso','moneda','precio','noches','cargo_fijo','link','llegada_ida')
        flight_info=dict(at=start,value={k:v[k] for k in fields if k in v})
        trace.append('vuelo nuevo')
        return True
    try:
        if not refresh():return dict(status='Vuelo no confirmado',trace=trace)
        for attempt in (1,2):
            stage='recursos'
            if not calm():raise Diagnostic('carga_alta')
            if not fresh() and not refresh():return dict(status='Vuelo no confirmado',trace=trace)
            stage='hotel'
            try:
                data=invoke(HOTELS,'hotel',card)
                if not data or not (data.get('soldOut') or data.get('rates')):
                    raise Diagnostic('sin_tarifas_verificables')
                trace.append('hotel '+str(attempt)+' completado')
                break
            except Exception as e:
                cause=classify(e)
                trace.append('hotel '+str(attempt)+' '+cause)
                if attempt==2 or cause in ('ocupacion_o_fechas','ImportError','ModuleNotFoundError'):raise
                # Every invoke starts a separate Python interpreter and browser.
        if data.get('soldOut'):return dict(status='Agotado',trace=trace)
        if not fresh() and not refresh():return dict(status='Vuelo no confirmado',trace=trace)
        if not fresh():raise Diagnostic('vuelo_vencido')
        stage='comparacion'
        result=assess(card,flight_info['value'],data,job.get('day',now().date().isoformat()))
        return dict(result,trace=trace)
    except Exception as e:
        cause=classify(e)
        result=dict(status='Error técnico',detail=stage+' · '+cause,trace=trace+[stage+' '+cause])
        if stage in ('hotel','recursos') and fresh():result['retryFlight']=flight_info
        return result

def run():
    os.umask(0o077)
    HOME.mkdir(mode=0o700,exist_ok=True)
    with (HOME/'worker.lock').open('a') as lock:
        try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:return
        if not operating(now()) or not calm():return
        raw=sql(CLAIM)
        if not raw:return
        job=json.loads(raw)
        result=capture(job,ROOT,now(),evaluate) or verify(job)
        print(job["id"][:10],json.dumps(result.get("trace",[]),ensure_ascii=False),flush=True)
        applied=sql(FINISH,id=job["id"],token=job["token"],result=json.dumps(result,allow_nan=False))
        print(job["id"][:10],result["status"] if applied=="t" else "Resultado obsoleto ignorado")

if __name__=='__main__':
    mode=sys.argv[1] if len(sys.argv)==2 else ''
    if os.environ.get('AVIOA_V64_LIVE')!='1' or mode not in ('--live','flight','hotel'):
        sys.exit('Consultas reales desactivadas')
    if not operating(now()):sys.exit('Fuera de horario')
    if mode=='--live':
        run()
    else:
        sys.path.insert(0,str(FLIGHTS if mode=='flight' else HOTELS))
        row=json.load(sys.stdin)
        with contextlib.redirect_stdout(sys.stderr):
            try:
                response=flight(row) if mode=='flight' else asyncio.run(hotel(row))
            except Exception as e:
                if mode=="hotel" and type(e).__name__=="SinDisponibilidad":
                    response={"soldOut":True}
                else:
                    response={"_failure":classify(e)}
        print(json.dumps(response,allow_nan=False))
