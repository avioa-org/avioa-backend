import tempfile,sys,subprocess,csv,json,datetime as dt,os
from collections import Counter,defaultdict
from pathlib import Path
from contextlib import closing

def controls(p,day):
    old=Path.home()/'.avioa-v66/pilot.sqlite'
    if not old.exists():return set()
    with closing(p.cat.connect(old)) as db:
        return {r['id'] for r in db.execute("SELECT * FROM deals WHERE status='Disponible'") if json.loads(r['source'])['rate']['day']==day}

def scan(p,end,folder=None):
    start=(dt.date.fromisoformat(end)-dt.timedelta(days=1)).isoformat()
    if folder is None:
        with tempfile.TemporaryDirectory(dir=p.BASE) as tmp:
            with open(Path(tmp)/'scan.log','w') as log:
                subprocess.run(['bash',str(p.HERE/'snapshot.sh'),start,end,tmp],stdout=log,check=True,timeout=240)
            return scan(p,end,Path(tmp))
    peers=defaultdict(dict)
    for line in (folder/'peers.jsonl').read_text().splitlines():
        d,o,a,n,b,k,v,t=json.loads(line)
        peers[d,o,a,n,b][k]=[v,t!='Incluidos',k]
    cases=p.candidates(folder)
    valid=controls(p,start)
    for c in cases:
        x=c['rate']
        c['pool']=peers[x['day'],c['origin'],c['airport'],c['nights'],c['board']]
        c['morning']=x['day']==start and c['id'] in valid
    for day in [start,end]:
        subset=[c for c in cases if c['rate']['day']==day]
        print(day,'Candidatas',len(subset),dict(Counter(c['rate']['category'] for c in subset)),
              'Vuelos distintos',len({p.cachekey(c,'flight') for c in subset}),
              'Estancias distintas',len({p.cachekey(c,'hotel') for c in subset}))
    print('Ayer disponibles V6.6',len(valid),'coincidencias',sum(c['morning'] for c in cases))
    return cases

def order(c):
    d=['CTG','SMR','ADZ','PUJ','BLB']
    return (not c['morning'],c['board']!='TODO INCLUIDO',d.index(c['airport']) if c['airport'] in d else 5,
            c['origin'],c['airport'],c['departure'],c['returnDate'],c['code'],c['price'])

def selection(cases,end):
    # Avoid duplicate offers for the same itinerary in consecutive snapshots.
    today={key(c) for c in cases if c['rate']['day']==end}
    return sorted([c for c in cases if c['rate']['day']==end or (c['morning'] and key(c) not in today)],key=order)

def key(c):
    return tuple(c[k] for k in ('origin','airport','code','departure','returnDate','nights','board','room'))
