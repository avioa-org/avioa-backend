"""Read-only baseline. Never infer a missing price from the rejection reason."""
from collections import Counter
import json
from pathlib import Path
from contextlib import closing

def baseline(p,day,cases):
    path=Path.home()/'.avioa-v66/pilot.sqlite'
    if not path.exists():return
    with closing(p.cat.connect(path)) as db:
        by_id={r['id']:r for r in db.execute("SELECT * FROM deals WHERE json_extract(source,'$.rate.day')=?",(day,))}
    print(day,'V6.6 · estado guardado',dict(Counter(r['status'] for r in by_id.values())))
    count=Counter()
    for c in cases:
        if c['rate']['day']!=day:continue
        back=by_id.get(c['id'])
        if not back:count['sin piloto anterior']+=1
        elif not back['offer']:count['sin precio revalidado guardado']+=1
        else:
            price=json.loads(back['offer'])['price']
            count[p.classify(price,c) or 'fuera de criterio']+=1
    print('V6.6.1 · comparación con evidencia anterior',dict(count))
