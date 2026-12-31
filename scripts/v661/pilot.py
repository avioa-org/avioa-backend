"""Private pilot. Explicit provider opt-in. No calls to the publishing workers."""
import math, contextlib, csv, datetime as dt, fcntl, json, os, sqlite3, subprocess, sys, time
from decimal import Decimal
from pathlib import Path

HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE),str(HERE.parent/'v63'),str(HERE.parent/'v653')]
import worker as w
import guard as protection, scan
from operation64 import capture
import piloto_puj as old
import catalogo as cat
BASE=Path.home()/'.avioa-v661'
DB=BASE/'pilot.sqlite'
EXTRA='Extraordinaria'
TOP='Mejor precio del destino'
CACHE={}
REASONS=('Disponibilidad','Precio','Habitación','Alimentación','Traslados','Cancelación','Enlace','Otro')
def db():
    con=sqlite3.connect(DB,timeout=4,isolation_level=None)
    con.row_factory=sqlite3.Row
    return con

def init():
    BASE.mkdir(mode=0o700,exist_ok=True)
    with contextlib.closing(db()) as c:
        c.executescript("""
        CREATE TABLE IF NOT EXISTS deals(
          id INTEGER PRIMARY KEY, source TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Pendiente',
          due REAL, priority INTEGER DEFAULT 1, version INTEGER DEFAULT 0,
          checked REAL, expiry REAL, offer TEXT, reason TEXT, tries INTEGER DEFAULT 0);
        CREATE TABLE IF NOT EXISTS audit(
          id INTEGER, at REAL, action TEXT, attempts INTEGER DEFAULT 0,
          seconds REAL DEFAULT 0, actor TEXT DEFAULT 'worker', initial INTEGER, actual INTEGER,
          category TEXT, detail TEXT, evidence TEXT);
        """)

def candidates(folder):
    if str(w.HOTELS) not in sys.path:sys.path.append(str(w.HOTELS))
    import sync_google_sheets as s
    s._AVIOA_TOTAL_PENDIENTE=False
    if not json.loads((folder/'resumen.json').read_text())['tarjetas_dia']:return []
    data=cat.build(folder,w.HOTELS,s)
    lookup={x['id']:x for rows in data['days'].values() for x in rows}
    with (folder/'comparativo.csv').open(encoding='utf-8-sig') as f:
        rows=list(csv.DictReader(f,delimiter=';'))
    today=w.now().date().isoformat()
    available=[r for r in rows if r['Ida']>today and r['Captura']<=today]
    result=[]
    for r in available:
        pid=int(r['ID'])
        x=lookup[pid]
        if not x['room'] or int(r['Días hotel'])<3:continue
        c=dict(id=pid,days=int(r['Días hotel']),origin=r['Origen'],airport=r['Destino'],nights=x['nights'],
               departure=x['departure'],returnDate=x['back'],room=x['room'],board=r['Régimen'],
               code=x['code'],price=x['price'],minimum=int(r['Mínimo hotel']),median=r['Mediana hotel'],
               warnings=r['Advertencias'],rate=x,info=data['hotels'].get(x['code'],{}),
               taxPercent=s._AVIOA_REGLAS['services']['flightTAPercent'],
               fixedServices=x['medical']+x['transfer'])
        result.append(c)
    return result

def category(p,c):
    m=c['minimum']
    median=Decimal(c['median'])
    if not 0<m<=median:raise ValueError('referencia')
    if 100*p<=95*m or (100*p<=96*m and 100*p<=90*median):return EXTRA
    if 100*p<=103*m and 100*p<=95*median:return 'Oportunidad especial'
    if 100*p<=103*m and c.get('pool'):
        own=(p,not c['rate']['includes'],c['code'])
        pos=1+sum(tuple(v)<own for k,v in c['pool'].items() if k!=c['code'])
        if pos<=3:return TOP
    return None

def classify(price,c):
    if price-c['price']>50000 or 100*price>102*c['price']:return None
    return category(price,c)

def evaluate(c,v,h):
    if not v:return 'Vuelo no confirmado',None
    if h.get('soldOut'):return 'Agotado',None
    if not cat.safe(v.get('link'),'www.google.com') or not cat.safe(h.get('link'),'viajes.avioa.co'):
        raise ValueError('enlaces')
    if c['airport']=='GIG' and (dt.date.fromisoformat(c['returnDate'])-dt.datetime.fromisoformat(v['llegada_ida']).date()).days!=c['nights']:
        raise ValueError('estancia')
    same=[r for r in h['rates'] if r['price']>0 and w.normalize(r['room'])==w.normalize(c['room'])
          and w.normalize(r['board'])==w.normalize(c['board'])]
    if not same:return 'Habitación o régimen sin confirmar',None
    best=min(same,key=lambda r:r['price'])
    p=w.calculate(c,v,best['price'])['price']
    c['_actual']=p
    kind=category(p,c)
    c['_kind']=kind
    ranking=list(cat.boards)
    if any(0<r['price']<=best['price'] and w.normalize(r['board']) in ranking and
           ranking.index(w.normalize(r['board']))<ranking.index(c['board']) for r in h['rates']):
        return 'Hay mejor alimentación al mismo precio o menor',None
    delta=p-c['price']
    if delta>50000 or delta*100>2*c['price']:return 'Supera tolerancia',None
    if not kind:return 'Perdió la categoría',None
    # Do not carry old cancellation or flight information into a new verification.
    flight=v['precio']+math.floor((v['precio']-(v.get('cargo_fijo') or 0))*c['taxPercent']/100+.5)
    x=dict(c['rate'],price=p,flight=flight,stay=p-flight-c['fixedServices'],
           cancellation=best.get('cancellation'),free=best.get('free'),until=best.get('until'),
           penalty=best.get('penalty'),air=v['link'],booking=h['link'],category=kind,lowHistory=c.get('days',7)<7)
    return 'Disponible',x

def guard():
    return protection.check(w,BASE)

def cachekey(c,mode):
    if mode=='hotel':
        return (mode,c['code'],c['returnDate'],c['nights'],2,'COP')
    return (mode,c['origin'],c['airport'],c['departure'],c['returnDate'],c['nights'],'COP')

def lookup(c,mode):
    key=cachekey(c,mode)
    now=time.time()
    stamp,value=CACHE.get(key,(0,None))
    if c.get('_manual') or not value or not 0<=now-stamp<600:
        CACHE.pop(key,None)
        c['_trace'].append(mode+' real')
        value=w.invoke(w.FLIGHTS if mode=='flight' else w.HOTELS,mode,dict(c,includePolicies66=True))
        if value and (mode=='flight' or value.get('rates')):
            CACHE[key]=(now,value)
        stamp=now
    else:c['_trace'].append(mode+' reutilizado')
    c['_checked']=min(c['_checked'],stamp)
    return value

def evidence(c):
    if c.get('_manual') or c.get('_previous') or c['rate']['day']!=w.now().date().isoformat():return
    card=dict(c,samples=c['days'],flightUrl=c['rate']['air'],hotelUrl=c['rate']['booking'])
    def match(card,v,h):
        status,x=evaluate(dict(c),v,h)
        return {'offer':dict(c['rate'],category=x['category']) if x else {}}
    res=capture(dict(card=card,reuse=True),w.ROOT,w.now(),match)
    if res:
        stamp=dt.datetime.fromisoformat(res['checkedAt']).timestamp()
        if 0<=time.time()-stamp<600:
            c.update(_checked=stamp,_actual=c['price'],_kind=res['offer']['category'])
            c['_trace'].append('captura reciente')
            return 'Disponible',res['offer']

def verify(c):
    c.setdefault('_checked',time.time())
    c.setdefault('_trace',[])
    local=evidence(c)
    if local:return local
    v=lookup(c,'flight')
    if not v:return 'Vuelo no confirmado',None
    for i in range(2):
        if time.time()-c['_checked']>=600 or not guard():raise w.Diagnostic('pausa_recursos')
        try:
            h=lookup(c,'hotel')
            if not h or not (h.get('soldOut') or h.get('rates')):raise w.Diagnostic('sin_tarifas')
            break
        except Exception:
            if i:raise
    if time.time()-c['_checked']>=600 or not w.operating(w.now()):raise w.Diagnostic('consulta_vencida')
    return evaluate(c,v,h)

def synchronize(cases):
    # A later snapshot may replace a hotel's winning date, or change the ranking.
    selected={c['id']:c for c in cases}
    with contextlib.closing(db()) as con:
        con.execute('BEGIN IMMEDIATE')
        for row in con.execute('SELECT * FROM deals').fetchall():
            if row['priority']>1 or row['reason']:continue
            prior=json.loads(row['source'])
            new=selected.get(row['id'])
            if new:
                con.execute('UPDATE deals SET source=? WHERE id=?',(json.dumps(new),row['id']))
                if row['offer']:
                    x=json.loads(row['offer'])
                    kind=classify(x['price'],new)
                    if kind:
                        x['category']=kind
                        con.execute('UPDATE deals SET offer=? WHERE id=?',(json.dumps(x),row['id']))
                    else:
                        con.execute("UPDATE deals SET offer=NULL,status='Perdió la categoría',due=NULL,version=version+1 WHERE id=?",(row['id'],))
            elif prior['rate']['day']==today() or any(scan.key(c)==scan.key(prior) for c in cases):
                if row['due'] is not None:
                    con.execute("UPDATE deals SET status='Sustituida',offer=NULL,due=NULL,version=version+1 WHERE id=?",(row['id'],))
        con.commit()
    enqueue(cases)

def enqueue(cases):
    with contextlib.closing(db()) as con:
        con.execute('BEGIN IMMEDIATE')
        for c in cases:
            con.execute("UPDATE deals SET status='Pendiente',due=? WHERE id=? AND status='Sustituida'",(time.time(),c['id']))
            con.execute('INSERT OR IGNORE INTO deals(id,source,due) VALUES(?,?,?)',
                        (c['id'],json.dumps(c,allow_nan=False),time.time()))
        con.commit()

def action(pid,kind,actor,version,reason='',note=''):
    if not isinstance(note,str) or len(note)>300 or not isinstance(reason,str):raise ValueError()
    if kind=='report' and reason not in REASONS:raise ValueError()
    if kind not in ('verify','report'):raise ValueError()
    with contextlib.closing(db()) as con:
        con.execute('BEGIN IMMEDIATE')
        t=time.time()
        x=con.execute("SELECT * FROM deals WHERE id=? AND version=? AND status='Disponible' AND expiry>?",(pid,version,t)).fetchone()
        if not x:return False
        report=kind=='report'
        if not report and (x['priority']>1 or con.execute("SELECT 1 FROM audit WHERE id=? AND action='verify' AND at>?",(pid,t-60)).fetchone()):return True
        con.execute('UPDATE deals SET priority=?,due=?,version=version+1,status=?,offer=?,tries=0 WHERE id=?',
            (4 if report else 3,t,'Reportada' if report else 'Disponible',None if report else x['offer'],pid))
        if report:
            con.execute('UPDATE deals SET reason=? WHERE id=?',(reason,pid))
        con.execute('INSERT INTO audit(id,at,action,actor,detail) VALUES(?,?,?,?,?)',(pid,t,kind,actor,reason+' '+note))
        con.commit()
        return True

def feed():
    t=time.time()
    items=[]
    hotels={}
    with contextlib.closing(db()) as con:
        for row in con.execute("SELECT * FROM deals WHERE status='Disponible' AND expiry>? AND checked<=?",(t,t)):
            x=json.loads(row['offer'])
            if x['departure']<=w.now().date().isoformat():continue
            hotels[x['code']]=json.loads(row['source'])['info']
            items.append(dict(x,version=row['version'],checked=row['checked'],expiry=row['expiry'],pending=row['priority']>1))
    return dict(items=items,hotels=hotels,protocol=66)

def process(row,check=verify):
    c=json.loads(row['source'])
    start=time.time()
    c.update(_previous=row['checked'],_checked=start,_manual=row['priority']>1 or bool(row['reason']),_trace=[])
    before=old.attempts()
    try:
        if c['departure']<=w.now().date().isoformat():status,x='Viaje vencido',None
        else:status,x=check(c)
    except Exception as exc:
        status,x='Error técnico · '+w.classify(exc),None
    if x and row['reason'] in REASONS[4:]:status,x='Revisión humana pendiente',None
    end=time.time()
    count=old.attempts()-before
    local=dt.datetime.fromtimestamp(start,w.TZ)
    tomorrow=dt.datetime.combine(local.date()+dt.timedelta(days=1),dt.time(),tzinfo=w.TZ)
    expire=min(c["_checked"]+43200,tomorrow.timestamp())
    if x and expire<=end:status,x='Verificación caducada',None
    tries=0 if x else row['tries']+1
    due=expire if x else end+900 if status.startswith('Error técnico') and tries<3 else None
    with contextlib.closing(db()) as con:
        con.execute('BEGIN IMMEDIATE')
        ok=con.execute("""UPDATE deals SET status=?,offer=?,due=?,checked=?,expiry=?,priority=1,
                 reason=CASE WHEN ? THEN NULL ELSE reason END,tries=?,version=version+1 WHERE id=? AND version=?""",
                 (status,json.dumps(x,allow_nan=False) if x else None,due,c['_checked'],expire,bool(x),tries,c['id'],row['version'])).rowcount
        if not ok:status='Resultado obsoleto ignorado'
        con.execute('INSERT INTO audit(id,at,action,attempts,seconds,initial,actual,category,evidence) VALUES(?,?,?,?,?,?,?,?,?)',
                    (c['id'],end,status,count,round(end-start,1),c['price'],c.get('_actual'),c.get('_kind'),', '.join(c['_trace'])))
        con.commit()
    print(c['id'],c['rate']['hotel'],status,'COP',c.get('_actual','-'),'original',c['price'],c['_trace'],'HTTP',count,'s',round(end-start,1),flush=True)

def budget():
    code="""import sys,os
from pathlib import Path
sys.path[:0]=[sys.argv[1],os.getcwd()]
import worker
from config import settings as cfg
from operation64 import remaining
paths=[cfg.SEARCHAPI_STATE,Path.home()/'.avioa-solo-vuelos-v53/consumo.sqlite',worker.HOME/'consumo.sqlite']
print(remaining(paths,worker.now(),cfg.SEARCHAPI_MONTHLY_LIMIT) if cfg.SEARCHAPI_KEY else 0)
"""
    return int(subprocess.check_output([str(w.FLIGHTS/'.venv/bin/python'),'-I','-B','-c',code,str(HERE.parent/'v63')],cwd=w.FLIGHTS,text=True,timeout=15).splitlines()[-1])

def tick(pid=None):
    w.HOME.mkdir(mode=0o700,exist_ok=True)
    with (w.HOME/'worker.lock').open('a') as lock:
        try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:
            print('FRENO trabajador compartido ocupado · reintento en 30 s')
            return False
        with contextlib.closing(db()) as con:
            row=con.execute("""SELECT * FROM deals WHERE due<=? AND
                (? IS NULL OR (id=? AND status='Pendiente'))
                ORDER BY priority DESC,CASE WHEN status='Disponible' THEN 0 ELSE 1 END,
                CASE WHEN json_extract(source,'$.board')='TODO INCLUIDO' THEN 0 ELSE 1 END,due,id LIMIT 1""",(time.time(),pid,pid)).fetchone()
        if not row:return False
        if not guard():return False
        left=budget()
        if left<12:
            print('FRENO margen',left,'< 12 · reintento en 30 s')
            return False
        os.environ['AVIOA_V64_LIVE']='1'
        process(row)
        return True

def today():
    return w.now().date().isoformat()

def report():
    with contextlib.closing(db()) as con:
        visible={x['id'] for x in feed()['items']}
        print('Tarifas visibles',len(visible))
        for r in con.execute("SELECT status,count(*) FROM deals GROUP BY status"):print(*r)
        print('ID | Resultado | Inicial | Actual | Diferencia | Categoría | HTTP | Evidencia')
        for r in con.execute("SELECT id,reason FROM deals WHERE reason IS NOT NULL"):print('Reporte',*r)
        for r in con.execute('SELECT id,action,initial,actual,actual-initial,category,attempts,evidence FROM audit ORDER BY at DESC LIMIT 100'):
            print(*r,sep=' | ')
        print('HTTP local del piloto',con.execute("SELECT coalesce(sum(attempts),0) FROM audit WHERE date(at,'unixepoch','-5 hours')=?",(today(),)).fetchone()[0])

def load_plan(end):
    cases=scan.scan(sys.modules[__name__],end)
    import compare
    for day in sorted({c['rate']['day'] for c in cases}):compare.baseline(sys.modules[__name__],day,cases)
    plan=scan.selection(cases,end)
    print('Selección de primera hora y corte actual',len(plan))
    for c in plan:
        print(c['id'],c['rate']['day'],c['rate']['hotel'],c['board'],c['rate']['category'],c['price'])
    return plan

def preview(end):
    cases=load_plan(end)
    print('ENSAYO · variaciones hipotéticas sin consultas')
    from collections import Counter
    for points in (0,1,2,3):
        results=Counter()
        for c in cases:
            hypothetical=(c['price']*(100+points)+50)//100
            results[classify(hypothetical,c) or 'Descartada']+=1
        print('Aumento simulado',points,'%',dict(results))

def watch():
    # Private observation only. Does not queue any provider jobs.
    end=time.monotonic()+3600
    while time.monotonic()<end and not (BASE/'pause').exists():
        if not protection.check(w,BASE,scan=True):
            time.sleep(30)
            continue
        start=time.monotonic()
        load_plan(today())
        while time.monotonic()<min(end,start+300) and not (BASE/'pause').exists():
            time.sleep(2)

def cycle(daily=False):
    # Single foreground scheduler. Missed scans never overlap a provider call.
    deadline=float('inf') if daily else time.monotonic()+3600
    next_scan=0
    previous=None
    while time.monotonic()<deadline and not (BASE/'pause').exists() :
        if not w.operating(w.now()):
            if not daily:return
            CACHE.clear()
            time.sleep(30)
            continue
        try:
            if time.monotonic()>=next_scan:
                if protection.check(w,BASE,scan=True):
                    next_scan=time.monotonic()+300
                    source=w.HOTELS/'data/ofertas.db'
                    signature=(today(),source.stat().st_mtime_ns,Path(str(source)+'-wal').stat().st_mtime_ns if Path(str(source)+'-wal').exists() else 0)
                    if signature!=previous:
                        plan=load_plan(today())
                        synchronize(plan)
                        previous=signature
                else:
                    time.sleep(30)
                    continue
            time.sleep(2 if tick() else 30)
        except Exception as exc:
            print('FRENO',type(exc).__name__,'reintento en 30 s')
            time.sleep(30)

def main(args):
    os.umask(0o077)
    init()
    if args==['status']:return report()
    if len(args)==2 and args[0]=='revisado':
        with contextlib.closing(db()) as con:
            con.execute('BEGIN IMMEDIATE')
            pid=int(args[1])
            ok=con.execute("UPDATE deals SET reason=NULL,priority=4,tries=0,due=?,version=version+1,status='Pendiente' WHERE id=? AND status='Revisión humana pendiente'",(time.time(),pid)).rowcount
            if not ok:sys.exit('Sin revisión pendiente para este ID')
            con.execute("INSERT INTO audit(id,at,action,actor) VALUES(?,?,'revisión completada','operador VPS')",(pid,time.time()))
            con.commit()
            print('Revisión registrada. Sigue oculta hasta nueva verificación.')
        return
    if args==['observar']:return watch()
    if args and args[0]=='plan':
        end=dt.date.fromisoformat(args[1]).isoformat() if len(args)>1 else today()
        preview(end)
        return
    if not args or args[0]!='real' or not 2<=len(args)<=4:sys.exit('Usa plan, status o real con 1–3 IDs o ciclo')
    with (BASE/'service.lock').open('a') as lock:
        try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:sys.exit('Ya hay un piloto V6.6.1')
        if args==['real','diario']:return cycle(True)
        if args==['real','ciclo']:
            if not w.operating(w.now()):sys.exit('Fuera de horario')
            return cycle()
        if not guard():sys.exit('No se iniciaron consultas')
        if args==['real','muestra']:
            plan=load_plan(today())
            with contextlib.closing(db()) as con:
                done={r[0] for r in con.execute('SELECT id FROM deals')}
            previous=[c for c in plan if c['morning']]
            current=[c for c in plan if not c['morning']]
            cases=(previous[:1]+current[:2]+previous[1:]+current[2:])[:3]
            if not cases:sys.exit('Sin candidatas')
            chosen={c['id'] for c in cases}
            print('Muestra (IDs existentes no se duplican)',sorted(chosen),'existentes',sorted(chosen & done))
        else:
            chosen=set(map(int,args[1:]))
            cases=[c for c in load_plan(today()) if c['id'] in chosen]
        if {c['id'] for c in cases}!=chosen:sys.exit('Selección fuera del corte')
        enqueue(cases)
        for c in cases:tick(c['id'])
        report()
if __name__=='__main__':main(sys.argv[1:])
