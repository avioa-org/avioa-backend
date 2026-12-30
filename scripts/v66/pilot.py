"""Private pilot. Explicit provider opt-in. No calls to the publishing workers."""
import math, contextlib, csv, datetime as dt, fcntl, json, os, sqlite3, subprocess, sys, time
from decimal import Decimal
from pathlib import Path

HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE),str(HERE.parent/'v63'),str(HERE.parent/'v653')]
import worker as w
import piloto_puj as old
import catalogo as cat
BASE=Path.home()/'.avioa-v66'
DB=BASE/'pilot.sqlite'
EXTRA='Extraordinaria'
LIMIT=3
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
          seconds REAL DEFAULT 0, actor TEXT DEFAULT 'worker');
        """)

def candidates(folder,chosen=None):
    sys.path.insert(0,str(w.HOTELS))
    import sync_google_sheets as s
    s._AVIOA_TOTAL_PENDIENTE=False
    data=cat.build(folder,w.HOTELS,s)
    lookup={x['id']:x for rows in data['days'].values() for x in rows}
    with (folder/'comparativo.csv').open(encoding='utf-8-sig') as f:
        rows=list(csv.DictReader(f,delimiter=';'))
    today=w.now().date().isoformat()
    available=[r for r in rows if r['Ida']>today and r['Captura']<=today]
    # Named December controls first. Otherwise prefer fresh extraordinary fares.
    controls=[280087,303651]
    def order(r):
        i=int(r['ID'])
        return (controls.index(i) if i in controls else 2,
                r['Categoría V6.5.2']!=EXTRA,'nickelodeon' not in r['Hotel'].lower(),
                -dt.date.fromisoformat(r['Captura']).toordinal(),-float(r['Ahorro % vs mínimo']))
    result=[]
    seen=set()
    for r in sorted(available,key=order):
        pid=int(r['ID'])
        if chosen and pid not in chosen:continue
        if not chosen and (r['Categoría V6.5.2']!=EXTRA or r['Código'] in seen):continue
        x=lookup[pid]
        if not x['room'] or int(r['Días hotel'])<3:continue
        # Keep pilot selection conservative when a rank is only valid in a past snapshot.
        if r['Categoría V6.5.2'] not in (EXTRA,'Oportunidad especial'):continue
        c=dict(id=pid,days=int(r['Días hotel']),origin=r['Origen'],airport=r['Destino'],nights=x['nights'],
               departure=x['departure'],returnDate=x['back'],room=x['room'],board=r['Régimen'],
               code=x['code'],price=x['price'],minimum=int(r['Mínimo hotel']),median=r['Mediana hotel'],
               rate=x,info=data['hotels'].get(x['code'],{}),
               taxPercent=s._AVIOA_REGLAS['services']['flightTAPercent'],
               fixedServices=x['medical']+x['transfer'])
        result.append(c)
        seen.add(x['code'])
        if len(result)==LIMIT:break
    if not result or (chosen and set(chosen)!={x['id'] for x in result}):
        raise SystemExit('Sin coincidencia vigente de fechas y categoría. Usa IDs principales de extraordinarias o especiales.')
    return result

def category(p,c):
    m=c['minimum']
    median=Decimal(c['median'])
    if not 0<m<=median:raise ValueError('referencia')
    if 100*p<=95*m or (100*p<=96*m and 100*p<=90*median):return EXTRA
    if 100*p<=103*m and 100*p<=95*median:return 'Oportunidad especial'
    return None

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
    ranking=list(cat.boards)
    if any(0<r['price']<=best['price'] and w.normalize(r['board']) in ranking and
           ranking.index(w.normalize(r['board']))<ranking.index(c['board']) for r in h['rates']):
        return 'Hay mejor alimentación al mismo precio o menor',None
    p=w.calculate(c,v,best['price'])['price']
    kind=category(p,c)
    if not kind or (kind!=EXTRA and c['rate']['category']==EXTRA):return 'Perdió la categoría',None
    if p>c['price']:return 'Subió de precio',None
    # Do not carry old cancellation or flight information into a new verification.
    flight=v['precio']+math.floor((v['precio']-(v.get('cargo_fijo') or 0))*c['taxPercent']/100+.5)
    x=dict(c['rate'],price=p,flight=flight,stay=p-flight-c['fixedServices'],
           cancellation=best.get('cancellation'),free=best.get('free'),until=best.get('until'),
           penalty=best.get('penalty'),air=v['link'],booking=h['link'],category=kind,lowHistory=c.get('days',7)<7)
    return 'Disponible',x

def guard():
    if (BASE/'pause').exists() or not w.operating(w.now()):return False
    for name in ('coordinador-cazadores','hoteles-modo','proceso-completo','travel-compositor','searchapi-vuelos'):
        file=Path('/tmp/avioa-'+name+'.lock')
        if file.exists():
            try:
                with file.open('rb') as f:fcntl.flock(f,fcntl.LOCK_SH|fcntl.LOCK_NB)
            except BlockingIOError:return False
    active=subprocess.run(['pgrep','-f','[c]oordinar_cazadores.sh|[s]imultaneo_v52.py|[c]ola_hoteles_v42.py|[l]otes_hoteles_directos.py|[s]olo_vuelos_v53.py|[s]earchapi_vuelos/.venv/bin/python .*run.py'],capture_output=True)
    return active.returncode==1 and w.calm()

def verify(c):
    stamp=time.time()
    v=w.invoke(w.FLIGHTS,'flight',c)
    if not v:return 'Vuelo no confirmado',None
    for i in range(2):
        if time.time()-stamp>=600 or not guard():raise w.Diagnostic('pausa_recursos')
        try:
            h=w.invoke(w.HOTELS,'hotel',dict(c,includePolicies66=True))
            if not h or not (h.get('soldOut') or h.get('rates')):raise w.Diagnostic('sin_tarifas')
            break
        except Exception:
            if i:raise
    if time.time()-stamp>=600 or not w.operating(w.now()):raise w.Diagnostic('consulta_vencida')
    return evaluate(c,v,h)

def enqueue(cases):
    with contextlib.closing(db()) as con:
        con.execute('BEGIN IMMEDIATE')
        for c in cases:
            con.execute('INSERT OR IGNORE INTO deals(id,source,due) VALUES(?,?,?)',
                        (c['id'],json.dumps(c,allow_nan=False),time.time()))
        con.commit()

def action(pid,kind,actor,version):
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
        con.execute('INSERT INTO audit(id,at,action,actor) VALUES(?,?,?,?)',(pid,t,kind,actor))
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
    before=old.attempts()
    try:
        if c['departure']<=w.now().date().isoformat():status,x='Viaje vencido',None
        else:status,x=check(c)
    except Exception as exc:
        status,x='Error técnico · '+w.classify(exc),None
    end=time.time()
    count=old.attempts()-before
    local=dt.datetime.fromtimestamp(start,w.TZ)
    tomorrow=dt.datetime.combine(local.date()+dt.timedelta(days=1),dt.time(),tzinfo=w.TZ)
    expire=min(start+43200,tomorrow.timestamp())
    if x and expire<=end:status,x='Verificación caducada',None
    tries=0 if x else row['tries']+1
    due=expire if x else end+900 if status.startswith('Error técnico') and tries<3 else None
    with contextlib.closing(db()) as con:
        con.execute('BEGIN IMMEDIATE')
        ok=con.execute("""UPDATE deals SET status=?,offer=?,due=?,checked=?,expiry=?,priority=1,
                 tries=?,version=version+1 WHERE id=? AND version=?""",
                 (status,json.dumps(x,allow_nan=False) if x else None,due,start,expire,tries,c['id'],row['version'])).rowcount
        if not ok:status='Resultado obsoleto ignorado'
        con.execute('INSERT INTO audit(id,at,action,attempts,seconds) VALUES(?,?,?,?,?)',
                    (c['id'],end,status,count,round(end-start,1)))
        con.commit()
    print(c['id'],c['rate']['hotel'],status,'COP',x['price'] if x and ok else '-','HTTP',count,'s',round(end-start,1),flush=True)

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
        except BlockingIOError:return False
        with contextlib.closing(db()) as con:
            row=con.execute("""SELECT * FROM deals WHERE due<=? AND
                (? IS NULL OR (id=? AND status='Pendiente'))
                ORDER BY priority DESC,due,id LIMIT 1""",(time.time(),pid,pid)).fetchone()
        if not row:return False
        if not guard() or budget()<12:
            print('En espera por horario, carga, cuota o proceso activo',flush=True)
            return False
        os.environ['AVIOA_V64_LIVE']='1'
        process(row)
        return True

def main(args):
    os.umask(0o077)
    init()
    mode=args[0] if args else 'plan'
    if mode=='status':
        with contextlib.closing(db()) as con:
            for row in con.execute('SELECT * FROM deals'):
                x=json.loads(row['source'])
                print(row['id'],x['rate']['hotel'],row['status'],'visible',any(v['id']==row['id'] for v in feed()['items']))
            for row in con.execute('SELECT id,action,attempts,seconds FROM audit ORDER BY at DESC LIMIT 15'):print(*row)
        return
    if mode=='worker':
        if args!=['worker','--real']:sys.exit('Falta --real')
        deadline=time.monotonic()+3600
        while time.monotonic()<deadline and not (BASE/'pause').exists():
            time.sleep(2 if tick() else 30)
        return
    if mode not in ('plan','real') or len(args)>4:sys.exit('Usa plan o real y hasta tres IDs')
    folder=Path((Path.home()/'.avioa_v652_informe').read_text().strip())
    cases=candidates(folder,{int(i) for i in args[1:]})
    for c in cases: print(c['id'],c['rate']['hotel'],c['departure'],c['price'],c['board'],flush=True)
    print('Máximo HTTP en esta pasada',12*len(cases),flush=True)
    if mode=='plan':return
    if budget()<12:sys.exit('Margen insuficiente o fuera de horario')
    if not guard():sys.exit('Pausa por carga, horario, bloqueo o cazador activo')
    enqueue(cases)
    for c in cases:
        tick(c['id'])
    main(['status'])
if __name__=='__main__':main(sys.argv[1:])
