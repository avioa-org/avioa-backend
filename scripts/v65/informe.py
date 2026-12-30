import csv,json,sys
from contextlib import ExitStack
from pathlib import Path

root=Path(sys.argv[1])
headers=dict(day='Captura',origin='Origen',destination='Destino',hotel='Hotel',code='Código',nights='Noches',
 board='Régimen',room='Habitación',departure='Ida',returnDate='Regreso',price='Precio COP por persona',transfers='Traslados',
 transferCost='Traslado COP',days='Días hotel',minimum='Mínimo hotel',median='Mediana hotel',discount='Ahorro % vs mediana hotel',
 destinationDays='Días destino',destinationMin='Mínimo destino',destinationMedian='Mediana destino',p05='Percentil 5 destino',
 destinationDiscount='Ahorro % vs mediana destino',competitors='Competidores',ceiling='Techo',ceilingSource='Fuente techo',
 month='Mes salida',monthDays='Días comparables mes',monthMedian='Mediana mes',betterBoard='Régimen superior hoy',betterPrice='Precio superior hoy',
 priorBetterDay='Captura régimen superior previo',priorBetterPrice='Precio régimen superior previo',opportunity='Clasificación previa',
 reason='Motivo',accepted='Seleccionada',warnings='Advertencias',comparison='Comparación',name='Control',old='V6.4',new='V6.5',verdict='Veredicto V6.5',
 common='Coinciden',removed='Salen',added='Entran',oldFloor='Mínimo V6.4',oldDrop='Descuento V6.4 %',best='Mejor precio del corte',
 bestRoom='Habitación ganadora',bestDeparture='Salida ganadora',rows='Filas',rejected='Filas excluidas',id='ID')
def cell(v):
    if isinstance(v,bool):return 'Sí' if v else 'No'
    if isinstance(v,str) and v.lstrip().startswith(('=','+','-','@')):return "'"+v
    return v
writers={}
summary=None
with ExitStack() as stack:
    for line in sys.stdin:
        name,r=json.loads(line)
        if name=='resumen':
            summary=r
            continue
        if name not in ('control','seleccion','anterior','diario','matriz'):raise ValueError('Sección desconocida')
        if name not in writers:
            keys=list(headers) if name=='control' else [k for k in headers if k in r]
            if name=='control':keys='name day price room board old verdict reason best bestRoom bestDeparture minimum median p05 ceiling priorBetterDay priorBetterPrice warnings'.split()
            w=csv.writer(stack.enter_context((root/(name+'.csv')).open('x',encoding='utf-8-sig',newline='')),delimiter=';')
            w.writerow([headers[k] for k in keys])
            writers[name]=(w,keys)
        w,keys=writers[name]
        w.writerow([cell(r.get(k)) for k in keys])
        if name=='control':
            print('CONTROL',r['name'],'| V6.4',r['old'],'| V6.5',r['verdict'],'|',r['reason'],'| mejor',r.get('best'),'| mediana',r.get('median'),'| techo',r.get('ceiling'))
if not summary:raise SystemExit('Informe incompleto')
s=summary
if s['old']!=s['common']+s['removed'] or s['new']!=s['common']+s['added']:raise ValueError('Totales inconsistentes')
print('PERIODO',s['start'],s['end'],'| días con filas',s['days'],'| filas',s['rows'])
print('TARJETAS-DÍA V6.4',s['old'],'| V6.5',s['new'],'| comunes',s['common'],'| salen',s['removed'],'| entran',s['added'])
print('CATEGORÍAS',s['kinds'])
print('DESTINOS',s['destinations'])
print('EXCLUIDAS',s['rejected'],'| regímenes desconocidos',s['excluded'])
(root/'resumen.json').write_text(json.dumps(s,ensure_ascii=False,indent=2))
