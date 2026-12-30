import json
from pathlib import Path
base=Path.home()/'.avioa-v64/puj-20261230'
p=base/'resultados.jsonl'
if not p.exists():raise SystemExit('Sin resultados todavía. Consulta piloto.log')
def cop(x):
    return '—' if x is None else f'{x:,.0f}'.replace(',','.')
rows=[]
for line in p.read_text().splitlines():
    try:r=json.loads(line)
    except json.JSONDecodeError:raise SystemExit('Última línea incompleta. Vuelve a consultar el registro.')
    rows.append(r)
    print('\n',r['hotel'],r['origen'],r['salida'],r['regreso'],r['hora'],sep=' | ')
    print(r['habitacion'],r['regimen'],r['estado'],sep=' | ')
    print('COP por persona · captura',cop(r['captura']),'· actual',cop(r['actual_cop']),'· mínimo',cop(r['minimo']))
    if r['descuento'] is not None:print('Ahorro frente al mínimo',r['descuento'],'%')
    for a in r['alternativas']:
        print('ALTERNATIVA',a['room'],a['board'],cop(a['price']),str(a['drop'])+'%',sep=' | ')
    print('HTTP',r['intentos_http'],'· hotel',r['consultas_hotel'],'· segundos',r['segundos'])
    print(' · '.join(r['traza']),r['detalle'] or '')
print('\nResultados',len(rows),'de 3 · originales confirmadas con descuento',sum(bool(r['original']) for r in rows))
print('Alternativas',sum(len(r['alternativas']) for r in rows),'· intentos HTTP de casos registrados',sum(r['intentos_http'] for r in rows))
