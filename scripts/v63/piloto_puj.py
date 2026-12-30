"""Piloto puntual de dos capturas. No llama a run(), SQL de alertas ni publicaciones."""
import contextlib, fcntl, json, os, sqlite3, subprocess, sys, time
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
import worker as w

DAY='2026-12-30'
SERIES='paralelo_20261230T123002_1242842'
BASE=w.HOME/'piloto-puj-20261230'
LOGS=w.HOTELS/'logs'
CASES=[
 dict(origin='BOG',code='5125',hotel='Grand Palladium Palace',departure='2027-06-11',returnDate='2027-06-14',
      room='Habitación Premium (con vista)',board='TODO INCLUIDO',price=2909227,previous=3580392),
 dict(origin='MDE',code='MASTER-951537',hotel='Ocean El Faro',departure='2027-10-19',returnDate='2027-10-22',
      room='Junior Suite (vista al mar)',board='SOLO HABITACION',price=2988745,previous=4074891)]
def note(*x):
    print(w.now().isoformat(timespec='seconds'),*x,flush=True)

def safe_time():
    n=w.now()
    if n.date().isoformat()!=DAY or (n.hour,n.minute)>=(23,25):
        raise SystemExit("CANCELADO fuera de la ventana del 30 de diciembre en Bogotá")
    if (BASE/'cancelar').exists():
        raise SystemExit("CANCELADO por el operador")

def closed():
    p=LOGS/SERIES/'recuperacion.json'
    if not p.is_file():return False
    try: info=json.loads(p.read_text())
    except json.JSONDecodeError:return False
    if info.get('dia')!=DAY or info.get('completa') is not True:return False
    with (LOGS/'coordinador_cazadores.log').open('rb') as f:
        f.seek(max(0,os.fstat(f.fileno()).st_size-4_000_000))
        text=f.read().decode(errors='replace')
    last=text.rsplit('===== COORDINADOR INICIO ',1)
    if len(last)!=2 or not last[1].startswith(DAY+'T'):return False
    run=last[1]
    for tag in (SERIES,'FIN COLA |','RECUPERACION {','===== COORDINADOR FIN '):
        if tag not in run:return False
        run=run.split(tag,1)[1]
    try:end=w.dt.datetime.fromisoformat(run.split()[0])
    except (ValueError,IndexError):return False
    if end.tzinfo is None or end.astimezone(w.TZ).date().isoformat()!=DAY:return False
    for name in ('coordinador-cazadores','hoteles-modo','proceso-completo','travel-compositor','searchapi-vuelos'):
        lock=Path('/tmp/avioa-'+name+'.lock')
        if lock.exists():
            try:
                with lock.open('rb') as f:fcntl.flock(f,fcntl.LOCK_SH|fcntl.LOCK_NB)
            except BlockingIOError:return False
    return True

def wait_ready():
    i=0
    while True:
        safe_time()
        if closed():
            if w.calm() and closed():
                safe_time()
                return
            why='Esperando recursos o liberación de procesos'
        else: why='Esperando recuperación completa y cierre de la serie '+SERIES
        if i%10==0:note(why)
        i+=1
        time.sleep(30)

def prepare():
    sys.path.insert(0,str(w.HOTELS))
    try:
        from sync_google_sheets import _componentes_comerciales, columna_cargo, _AVIOA_REGLAS
    finally:sys.path.pop(0)
    path=w.HOTELS/'data/ofertas.db'
    cards=[]
    with contextlib.closing(sqlite3.connect(path.as_uri()+'?mode=ro',uri=True,timeout=2)) as db:
        db.row_factory=sqlite3.Row
        db.execute('pragma query_only=on')
        charge=columna_cargo(db,'paquetes','cargo_fijo_vuelo')
        for r in CASES:
            rows=db.execute(f"""select hotel_code,destino_vuelo,regimen,habitacion,noches,precio_vuelo,
              precio_paquete_persona,precio_hotel_total,{charge} as cargo_fijo_vuelo from paquetes
              where fecha_consulta=? and origen=? and destino_vuelo='PUJ' and cast(hotel_code as text)=?
              and ida=? and regreso=? and moneda='COP' and noches=3""",
              (DAY,r['origin'],r['code'],r['departure'],r['returnDate']))
            norm=lambda a:' '.join(str(a).upper().split())
            for row in rows:
                if norm(row['habitacion'])!=norm(r['room']) or norm(row['regimen'])!=norm(r['board']):continue
                _,transfer,medical,total=_componentes_comerciales(dict(row))
                if total!=r['price'] or not isinstance(transfer,(float,int)) or transfer<=0:continue
                cards.append(dict(r,airport='PUJ',nights=3,transfer='with',fixedServices=medical+transfer,
                    taxPercent=_AVIOA_REGLAS['services']['flightTAPercent'],warnings=[]))
                break
            else:raise RuntimeError('No coincide la captura original de '+r['hotel'])
    return cards

def attempts():
    p=w.HOME/'consumo.sqlite'
    if not p.exists():return 0
    with contextlib.closing(sqlite3.connect(p.as_uri()+'?mode=ro',uri=True)) as db:
        return db.execute('select count(*) from attempts').fetchone()[0]

def check(r):
    first=attempts()
    start=time.monotonic()
    output=dict(hotel=r['hotel'],origen=r['origin'],habitacion=r['room'],regimen=r['board'],
        salida=r['departure'],regreso=r['returnDate'],captura=r['price'],minimo=r['previous'],
        consultas_hotel=0)
    stage='vuelo'
    try:
        v=w.invoke(w.FLIGHTS,'flight',r)
        if v:
            output['vuelo_cop']=v['precio']
            stage='hotel'
            if not closed() or not w.calm():raise RuntimeError('Carga')
            safe_time()
            output['consultas_hotel']=1
            data=w.invoke(w.HOTELS,'hotel',r)
        else:data=None
        stage='evaluación'
        result=w.evaluate(r,v,data)
        output['estado']=result['status']
        if result.get('prices'):
            p=result['prices'][0]['price']
            output.update(actual_cop=p,variacion=p-r['price'],ahorro_pct=round(100*(1-p/r['previous']),2))
    except Exception as exc:
        cause=type(exc).__name__
        if isinstance(exc,subprocess.CalledProcessError):
            import re
            m=re.search(r'([A-Za-z_][A-Za-z_0-9]*):', (exc.stderr or '').strip().split('\n')[-1])
            if m:cause=m.group(1)
        output.update(estado='Error técnico',etapa=stage,causa=cause)
    output.update(intentos_http=attempts()-first,segundos=round(time.monotonic()-start,1))
    return output

def run():
    safe_time()
    BASE.mkdir(mode=0o700,parents=True,exist_ok=True)
    with (BASE/'espera.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        if (BASE/'iniciado').exists():raise SystemExit('Serie ya iniciada. No se repite.')
        (BASE/'pid').write_text(str(os.getpid()))
        note('PROGRAMADO',DAY,'dos ofertas, máximo 24 intentos HTTP de vuelos')
        wait_ready()
        cards=prepare()
        os.environ['AVIOA_V63_LIVE']='1'
        with (w.HOME/'worker.lock').open('a') as lock2:
            fcntl.flock(lock2,fcntl.LOCK_EX|fcntl.LOCK_NB)
            safe_time()
            (BASE/'iniciado').touch(exist_ok=False)
            for r in cards:
                wait_ready()
                note('CONSULTANDO',r['hotel'])
                out=check(r)
                line=json.dumps(out,ensure_ascii=False,allow_nan=False)
                with (BASE/'resultados.jsonl').open('a') as f:print(line,file=f)
                note('RESULTADO',line)
            note('FIN PILOTO sin publicar')
if __name__=='__main__':
    os.umask(0o077)
    if sys.argv[1:]==['esperar']:run()
    elif sys.argv[1:]==['plan']:
        safe_time()
        for r in prepare():note('CAPTURA OK',r['hotel'],r['origin'],r['price'])
        note('Cierre confirmado',closed())
    else:sys.exit('Usa plan o esperar')
