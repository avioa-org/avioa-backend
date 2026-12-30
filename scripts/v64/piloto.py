"""One-shot, read-only PUJ pilot. No SQL alert queue or publication methods."""
import contextlib, datetime as dt, fcntl, json, os, sys, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'v63'))
import piloto_puj as old
import worker as w

BASE=Path.home()/'.avioa-v64'/'puj-20261230'
CASES=[old.CASES[0],dict(origin='BOG',code='MASTER-2196748',hotel='Serenade Punta Cana',
       departure='2027-06-11',returnDate='2027-06-14',room='Habitación Deluxe Swim-Up',
       board='PENSION COMPLETA',price=3043954,previous=3852630),old.CASES[1]]
note=old.note

def guard():
    t=w.now()
    if t.date().isoformat()!=old.DAY or not w.operating(t):
        raise SystemExit('Fuera del 30 de diciembre de 2026, 07:30 a 21:00 de Bogotá')
    if (BASE/'cancelar').exists():
        raise SystemExit('Cancelado por el operador')
    if not old.closed():
        raise SystemExit('Falta cierre de recuperación o hay una ejecución activa')

def prepare(items):
    # Recheck the three exact commercial quotes and obtain the local service rules.
    prior=old.CASES
    try:
        old.CASES=CASES
        cases=old.prepare()
    finally:
        old.CASES=prior
    for c in cases:
        found=[x for x in items if all(x[k]==c[k] for k in
            ('code','origin','airport','departure','returnDate','nights','transfer','price','previous'))
            and all(w.normalize(x[k])==w.normalize(c[k]) for k in ('room','board'))]
        if len(found)!=1 or found[0]['samples']<3 or c['price']*100>85*c['previous']:
            raise SystemExit('No coincide el histórico de '+c['hotel'])
        x=found[0]
        c.update({k:x[k] for k in ('destination','warnings','confidence','samples','referenceDay',
                                  'referenceDeparture','floors')})
        c['alternatives']=[]
        note('CAPTURA OK',c['hotel'],c['price'],'mínimo',c['previous'],'días',c['samples'])
    return cases

class Series:
    def __init__(self, invoke):
        self.invoke=invoke
        self.start=old.attempts()
        self.calls=0
        self.cache={}
        self.hotels=0
        self.air=None

    def dispatch(self,root,mode,card):
        guard()
        if mode=='hotel':
            self.hotels+=1
            return self.invoke(root,mode,card)
        # Each flight subprocess has its own hard cap of 12 attempts in worker.flight.
        if mode!='flight' or self.calls>=3 or not 0<=old.attempts()-self.start<=24:
            raise w.Diagnostic('tope_piloto')
        self.calls+=1
        stamp=time.time()
        v=self.invoke(root,mode,card)
        if v:
            self.air=v['precio']
            self.cache[self.key]=dict(at=stamp,value={k:v[k] for k in
                ('origen','destino','ida','regreso','noches','moneda','precio','cargo_fijo','llegada_ida','link') if k in v})
        return v

    def check(self,c):
        self.key=tuple(c[k] for k in ('origin','airport','departure','returnDate','nights'))
        cached=self.cache.get(self.key)
        self.air=None
        self.hotels=0
        before=old.attempts()
        start=time.monotonic()
        prev=w.invoke
        try:
            w.invoke=self.dispatch
            result=w.verify(dict(card=c,day=old.DAY,retryFlight=cached))
        finally:
            w.invoke=prev
        trace=result.get('trace',[])
        if self.air is None and cached and 'vuelo reutilizado' in trace:
            self.air=cached['value']['precio']
        def same(x):
            return all(w.normalize(x[k])==w.normalize(c[k]) for k in ('room','board'))
        def label(x):
            return {k:x[k] for k in ('room','board','price','previous','drop','samples')}
        others=[]
        exact=None
        for group in [result,*result.get('additional',[])]:
            item=group.get('offer')
            if not item:continue
            for x in [item,*item.get('alternatives',[])]:
                if same(x):exact=label(x)
                else:others.append(label(x))
        price=next((x['price'] for x in result.get('prices',[]) if same(x)),None)
        status=result['status']
        if status=='Disponible' and not exact:
            status='Sin descuento' if price is not None else 'Habitación original no confirmada'
        return dict(hotel=c['hotel'],origen=c['origin'],salida=c['departure'],regreso=c['returnDate'],
                    habitacion=c['room'],regimen=c['board'],captura=c['price'],minimo=c['previous'],
                    estado=status,original=exact,alternativas=others,vuelo_cop=self.air,actual_cop=price,
                    variacion=price-c['price'] if price else None,
                    descuento=round(100*(1-price/c['previous']),2) if price else None,
                    consultas_hotel=self.hotels,intentos_http=old.attempts()-before,
                    segundos=round(time.monotonic()-start,1),traza=trace,detalle=result.get('detail'),
                    hora=w.now().isoformat(timespec='seconds'))

def ready():
    for _ in range(10):
        guard()
        if w.calm():return
        note('Esperando recursos')
        time.sleep(15)
    raise SystemExit('Pausa por carga persistente')

def run(cases):
    BASE.mkdir(mode=0o700,parents=True,exist_ok=True)
    with (BASE/'serie.lock').open('a') as lock,(w.HOME/'worker.lock').open('a') as shared:
        for f in (lock,shared):
            fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)
        ready()
        path=BASE/'resultados.jsonl'
        if path.exists() or (BASE/'iniciado').exists():
            raise SystemExit('Serie ya iniciada, no se duplica')
        series=Series(w.invoke)
        (BASE/'iniciado').touch(exist_ok=False)
        os.environ['AVIOA_V64_LIVE']='1'
        with path.open('x') as out:
            for c in cases:
                ready()
                note('CONSULTANDO',c['hotel'])
                r=series.check(c)
                line=json.dumps(r,ensure_ascii=False,allow_nan=False)
                print(line,file=out,flush=True)
                note('RESULTADO',line)
        note('FIN PILOTO sin publicar · intentos HTTP',old.attempts()-series.start)

if __name__=='__main__':
    os.umask(0o077)
    if sys.argv[1:] not in (['plan'],['real']):sys.exit('Usa plan o real')
    guard()
    cases=prepare(json.load(sys.stdin))
    if sys.argv[1]=='real':run(cases)
    else:note('PLAN OK · sin consultas reales')
