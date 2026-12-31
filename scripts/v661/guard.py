import time,sys,os,subprocess
from pathlib import Path

def resources(w,active):
    sys.path.insert(0,str(w.HOTELS))
    try:
        import recursos_v52 as mon
    finally:
        sys.path.pop(0)
    before=mon.contador()
    for _ in range(3):
        time.sleep(1)
        after=mon.contador()
        m=mon.medir(before,after)
        before=after
        limits=dict(cpu=55 if active else 70,presion=10 if active else 15,robo=8,
                    carga=m['nucleos']*(.65 if active else .9),espera=10)
        low=6 if active else 4
        hits=[f'{k}={m[k]:.2f} >= {n:.2f}' for k,n in limits.items() if m[k]>=n]
        if m['ram']<low:hits.append(f"RAM={m['ram']:.2f} < {low} GiB")
        if hits:return ', '.join(hits)
    return ''

def check(w,base,scan=False):
    reason=''
    if (base/'pause').exists():reason='pausa manual'
    elif not w.operating(w.now()):reason='horario 07:30–21:00 Bogotá'
    else:
        proc=subprocess.run(['pgrep','-f','[c]oordinar_cazadores.sh|[s]imultaneo_v52.py|[c]ola_hoteles_v42.py|[l]otes_hoteles_directos.py|[s]olo_vuelos_v53.py|[s]earchapi_vuelos/.venv/bin/python .*run.py'],capture_output=True)
        active=proc.returncode==0
        # Read the lock table without taking a lock used by production.
        locks=Path('/proc/locks').read_text()
        for name in ('coordinador-cazadores','hoteles-modo','proceso-completo','travel-compositor','searchapi-vuelos'):
            try: st=Path('/tmp/avioa-'+name+'.lock').stat()
            except FileNotFoundError:continue
            if f'{os.major(st.st_dev):02x}:{os.minor(st.st_dev):02x}:{st.st_ino} ' in locks:
                active=True
                break
        if proc.returncode not in (0,1):reason='fallo de pgrep'
        elif active and not scan and os.getenv('V661_PARALLEL')!='si':reason='cazador activo'
        else:reason=resources(w,active)
    if reason:print(w.now().isoformat(),'FRENO',reason,'· siguiente control en 30 s',flush=True)
    return not reason
