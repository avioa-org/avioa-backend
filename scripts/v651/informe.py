"""Informe privado de detecciones, nunca de disponibilidad."""
import csv
import json
import sys
from collections import Counter, defaultdict
from contextlib import ExitStack
from pathlib import Path

root = Path(sys.argv[1])
columns = dict(day='Captura', origin='Origen', destination='Destino', hotel='Hotel', code='Código',
               nights='Noches', board='Régimen', price='Precio COP por persona', category='Categoría V6.5.1',
               event='Evento', anchor='Precio destacado', lastSeen='Captura anterior', position='Puesto elegible',
               minimum='Mínimo hotel', median='Mediana hotel', floorDiscount='Ahorro % vs mínimo',
               discount='Ahorro % vs mediana', savings='Ahorro vs mediana COP', days='Días hotel',
               transfers='Traslados', room='Habitación', departure='Ida', returnDate='Regreso',
               dates='Fechas y habitaciones', warnings='Advertencias', review='Requiere revisión adicional',
               reason='Motivo V6.5', id='ID', key='Clave', v64='V6.4', v65='V6.5', v651='V6.5.1',
               rows='Filas', rejected='Excluidas', missing='Sin evidencia hoy', news='Novedades',
               extra='Extraordinaria', special='Oportunidad especial', best='Mejor precio del destino',
               checks='Verificaciones modeladas', http='HTTP estimadas', excess='HTTP sobre 600')
versions = ['v64', 'v65', 'v651']
cats = ['extra', 'special', 'best']
files = {}
days = []
end = None
counts = Counter()
kinds = Counter()
events = Counter()
unique = set()
dest = Counter()
impressive = Counter()
puj = Counter()
puj_news = Counter()
hotels = Counter()
per_day = defaultdict(Counter)
changes = Counter()

def cell(v):
    if isinstance(v, bool):
        return 'Sí' if v else 'No'
    if isinstance(v, list):
        return ' / '.join(f"{d['departure']} a {d['returnDate']} · {d['room']} · #{d['id']}" for d in v)
    if isinstance(v, str) and v.lstrip().startswith(('=', '+', '-', '@')):
        return "'" + v
    return v

def write(name, x):
    if name not in files:
        keys = ('day rows rejected v64 v65 v651 extra special best news missing checks http excess'.split()
                if name == 'diario' else list(columns)[:list(columns).index('v651')])
        w = csv.writer(stack.enter_context((root / (name+'.csv')).open('x', encoding='utf-8-sig', newline='')), delimiter=';')
        w.writerow([columns[k] for k in keys])
        files[name] = w, keys
    w, keys = files[name]
    w.writerow([cell(x.get(k)) for k in keys])

with ExitStack() as stack:
    for line in sys.stdin:
        name,x = json.loads(line)
        if end is not None:
            raise ValueError('Datos tras cierre')
        if name == 'fin':
            end = x
            continue
        if name not in versions + ['salidas','matriz','diario']:
            raise ValueError('Sección desconocida')
        d = per_day[x['day']]
        if name in versions:
            d[name] += 1
            counts[name] += 1
            if x['destination']=='PUJ':
                puj[name] += 1
                if name=='v651':
                    hotels[x['hotel']] += 1
                    if x['event'] != 'Continúa':
                        puj_news[x['hotel']] += 1
            if x['destination']=='PUJ' and 'IMPRESSIVE PUNTA CANA' in x['hotel'].upper():
                impressive[name] += 1
        if name == 'v651':
            kinds[x['category']] += 1
            events[x['event']] += 1
            unique.add(x['key'])
            dest[x['destination']] += 1
            d[next(k for k in cats if columns[k]==x['category'])] += 1
            if x['event'] != 'Continúa':
                d['news'] += 1
                write('novedades',x)
            changes['comunes65' if x['v65'] else 'entran65'] += 1
            changes['también64'] += int(x['v64'])
        if name == 'diario':
            if any(x[k] != d[k] for k in versions) or sum(d[k] for k in cats)!=x['v651']:
                raise ValueError('Conteo inconsistente')
            x.update({k:d[k] for k in cats+['news']})
            x['checks'] = 2*x['v651']
            x['http'] = 4*x['checks']
            x['excess'] = max(0,x['http']-600)
            days.append(x)
        write(name,x)

if not end or not any(x['rows'] for x in days):
    sys.exit('Informe incompleto o sin capturas')
total = lambda k: sum(x[k] for x in days)
changes['salen65'] = counts['v65']-changes['comunes65']
summary = dict(**end, filas=total('rows'), dias=sum(bool(x['rows']) for x in days),
               tarjetas_dia={k:counts[k] for k in versions}, claves_v651=len(unique),
               categorias=kinds, eventos=events, novedades=total('news'), destinos=dest,
               cruces_por_id=changes, puj={k:puj[k] for k in versions},
               impressive={k:impressive[k] for k in versions},
               puj_por_hotel={k:dict(detecciones=v,novedades=puj_news[k]) for k,v in hotels.most_common()},
               escenario_por_version={k:dict(http=8*counts[k],pico=8*max(d[k] for d in days),
                   dias_sobre_600=sum(8*d[k]>600 for d in days)) for k in versions}, estimacion_http=total('http'),
               pico_http=max(x['http'] for x in days), dias_sobre_600=sum(x['http']>600 for x in days))
if (end['start'],end['end'])==('2026-12-01','2026-12-30') and (counts['v64'],counts['v65'],total('rows'))!=(49,216,131622):
    print('AVISO · La copia difiere del control anterior de diciembre. Revisar filas y precios.')
for k,v in summary.items():
    print(k.upper(),dict(v) if isinstance(v,dict) else v)
print('ESCENARIO · 2 verificaciones por tarjeta-día × 4 HTTP de vuelo, sin reintentos ni acciones manuales')
print('ÚLTIMO CORTE',days[-1])
(root/'resumen.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2))
