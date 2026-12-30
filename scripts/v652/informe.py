import csv
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

root = Path(sys.argv[1])
src = Path(__file__).parent
data = defaultdict(list)
days = []
end = None
for line in sys.stdin:
    section, item = json.loads(line)
    if end:
        raise ValueError('Líneas después del cierre')
    if section == 'card':
        data[item['day']].append(item)
    elif section == 'day':
        days.append(item)
    elif section == 'fin':
        end = item
    else:
        raise ValueError('Sección desconocida')
if not end or not any(d['rows'] for d in days):
    sys.exit('Copia incompleta o vacía')

def safe(v):
    if isinstance(v, bool):
        return 'Sí' if v else 'No'
    if isinstance(v, str) and v.lstrip().startswith(('=', '+', '-', '@')):
        return "'" + v
    return v

def save(name, headers, rows):
    with (root / (name+'.csv')).open('x', encoding='utf-8-sig', newline='') as f:
        writer = csv.writer(f, delimiter=';')
        writer.writerow(headers.values())
        for r in rows:
            writer.writerow([safe(r.get(k)) for k in headers])

headers = dict(day='Captura', origin='Origen', destination='Destino', hotel='Hotel',
               code='Código', nights='Noches', board='Régimen', price='Precio COP por persona',
               oldCategory='Categoría V6.5.1', category='Categoría V6.5.2', criterion='Criterio',
               oldEvent='Evento V6.5.1', event='Evento V6.5.2', misses='Cortes fuera de criterio',
               lastSeen='Captura anterior', anchor='Precio destacado', position='Puesto elegible',
               minimum='Mínimo hotel', median='Mediana hotel', floorDiscount='Ahorro % vs mínimo',
               discount='Ahorro % vs mediana', pair='Ahorro pareja COP vs mediana',
               days='Días hotel', transfers='Traslados', room='Habitación', departure='Ida',
               returnDate='Regreso', detail='Fechas y habitaciones', warnings='Advertencias',
               review='Revisión adicional', status='Estado de simulación', id='ID', key='Clave')
all_cards = []
for d in days:
    cards = data[d['day']]
    if len(cards) != d['old'] or len(cards) != d['current'] or len({x['key'] for x in cards})!=len(cards):
        raise ValueError('Cobertura o duplicados')
    for x in cards:
        x['detail']=' / '.join(f"{t['departure']} a {t['returnDate']} · {t['room']} · #{t['id']}" for t in x['dates'])
    all_cards.extend(cards)
    d['oldNews']=sum(x['oldEvent']!='Continúa' for x in cards)
    d['news']=sum(x['event']!='Continúa' for x in cards)
    d['oldExtra']=sum(x['oldCategory']=='Extraordinaria' for x in cards)
    d['extra']=sum(bool(x['criterion']) for x in cards)
    d['base']=8*len(cards)
    d['initial']=4*d['extra']
    d['demand']=d['base']+d['initial']
    d['margin']=600-d['demand']

save('diario',dict(day='Captura',rows='Filas',rejected='Excluidas',old='V6.5.1',current='V6.5.2',
                   oldNews='Novedades anteriores',news='Novedades actuales',oldExtra='Extraordinarias anteriores',
                   extra='Extraordinarias actuales',base='HTTP periódicas',initial='HTTP iniciales extra',
                   demand='Demanda HTTP estimada',margin='Margen sobre 600'),days)
extra = sorted([x for x in all_cards if x['criterion']],key=lambda x:-x['floorDiscount'])
news = [x for x in all_cards if x['event']!='Continúa']
save('comparativo',headers,all_cards)
save('extraordinarias',headers,extra)
save('novedades',headers,news)
save('cambios',headers,[x for x in all_cards if x['event']!=x['oldEvent'] or x['category']!=x['oldCategory']])
total=lambda k:sum(x[k] for x in days)
def summary(cat,event):
    return dict(categorias=Counter(x[cat] for x in all_cards),eventos=Counter(x[event] for x in all_cards),
                novedades=sum(x[event]!='Continúa' for x in all_cards))
s=dict(**end,filas=total('rows'),dias_con_datos=sum(bool(d['rows']) for d in days),
       tarjetas_dia=total('current'),claves=len({x['key'] for x in all_cards}),
       v651=summary('oldCategory','oldEvent'),v652=summary('category','event'),
       criterios=Counter(x['criterion'] for x in extra),
       destinos_extra=Counter(x['destination'] for x in extra),
       regimenes_extra=Counter(x['board'] for x in extra),
       hoteles_extra=len({x['code'] for x in extra}),dias_extra=sum(bool(d['extra']) for d in days),
       pico_extra=max(d['extra'] for d in days),extra_con_menos_de_7_dias=sum(x['days']<7 for x in extra),
       http_periodicas=total('base'),http_iniciales_extra=total('initial'),
       demanda_modelada=total('demand'),pico_modelado=max(d['demand'] for d in days),
       dias_sobre_600=sum(d['margin']<0 for d in days),ultimo_corte=days[-1])
if (end['start'],end['end'])==('2026-12-01','2026-12-30') and (total('rows'),total('old'),total('oldNews'),total('oldExtra'))!=(131622,805,290,2):
    print('AVISO · Datos o precios diferentes al ensayo de referencia de diciembre')
for k,v in s.items():
    print(k.upper(),json.dumps(v,ensure_ascii=False))
print('CONTROL · filas históricas, sin verificar inventario')
for x in extra:
    print(x['day'],x['origin'],x['destination'],x['hotel'],x['board'],x['price'],x['criterion'],x['event'],sep=' | ')
# The page is standalone. Untrusted supplier strings are escaped for script context
# and displayed only as text nodes.
payload=json.dumps({d['day']:[{k:x[k] for k in headers} for x in data[d['day']]] for d in days},
                   ensure_ascii=False).replace('<',r'\u003c')
html=(src/'vista.html').read_text().replace('/*QUEUE*/',(src/'queue.mjs').read_text().replace('export class Queue','class Queue')).replace('/*DATA*/',payload)
(root/'catalogo.html').write_text(html)
(root/'resumen.json').write_text(json.dumps(s,ensure_ascii=False,indent=2))
