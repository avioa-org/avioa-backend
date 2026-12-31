import sys,json
from pathlib import Path
with (Path(sys.argv[1])/'peers.jsonl').open('x') as out:
    for line in sys.stdin:
        typ,item=json.loads(line)
        if typ=='peer':
            print(json.dumps(item),file=out)
        else:
            sys.stdout.write(line)
