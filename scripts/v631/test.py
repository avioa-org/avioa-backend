import sys
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'v63'))
import worker as w

room='Junior Suite (con vista a la piscina)'
card=dict(origin='MDE',airport='PUJ',code='MASTER-951537',destination='Punta Cana',
          hotel='Ocean El Faro',departure='2027-10-19',returnDate='2027-10-22',nights=3,
          room='Junior Suite (vista al mar)',board='SOLO HABITACION',price=2988745,
          previous=4074891,transfer='with',fixedServices=165200,taxPercent=18,warnings=[])
ref=dict(room=room,board='TODO INCLUIDO',previous=2612888,samples=46,
         referenceDay='2026-11-06',referenceDeparture='2027-08-30')
card['floors']=[ref]
job=dict(card=card,day='2026-12-30')
v=dict(origen='MDE',destino='PUJ',ida=card['departure'],regreso=card['returnDate'],
       noches=3,moneda='COP',precio=1068065,link='https://www.google.com/travel/flights')
h=dict(link='https://viajes.avioa.co/home',
       rates=[dict(room=room,board=ref['board'],price=2499239)])
original=dict(h,rates=[dict(room=card['room'],board=card['board'],price=3000000)])
def test(responses,modes,j=job,clock=None):
    with patch.object(w,'calm',return_value=True),patch.object(w,'invoke',side_effect=responses) as child,patch.object(w.time,'time',return_value=1000,side_effect=clock):
        result=w.verify(j)
        assert [call.args[1] for call in child.call_args_list]==modes,child.call_args_list
        return result
retry=['flight','hotel','hotel']
r=test([v,TimeoutError(),h],retry)
assert r['status'].startswith('Habitación') and not r['additional'] and 'offer' not in r
assert r['prices'][0]['price']==2675137
print('OK Ocean El Faro · reproducción parcial · 1 vuelo, 2 intentos de hotel · original oculta · alternativa COP 2675137 frente a 2612888, descartada')
r=test([v,Exception('Execution context was destroyed https://privado'),original],retry)
assert r['status']=='Disponible' and 'navegacion_contexto' in str(r['trace']) and 'privado' not in str(r)
assert 'floors' not in r['offer']
r=test([v,TimeoutError(),TimeoutError()],retry)
assert 'offer' not in r and r['detail']=='hotel · tiempo_agotado'
cache=dict(job,retryFlight=r['retryFlight'])
assert test([original],['hotel'],cache)['status']=='Disponible'
cache['retryFlight']['at']=400
assert test([v,original],['flight','hotel'],cache)['status']=='Disponible'
assert test([v,original,v],['flight','hotel','flight'],clock=[1000,1002,1600,1601,1602,1603])['status']=='Disponible'
assert test([v,dict(soldOut=True)],['flight','hotel'])['status']=='Agotado'
assert test([None],['flight'])['status']=='Vuelo no confirmado'
assert test([v,ValueError('No se verifico el rango')],['flight','hotel'])['status']=='Error técnico'
print('OK Navegador nuevo, caducidad a 600 s, diagnóstico, agotados y ocultación')
qualifying=dict(job,card=dict(card,floors=[dict(ref,previous=3400000)]))
r=test([v,h],['flight','hotel'],qualifying)
assert len(r['additional'])==1 and 'offer' not in r
o=r['additional'][0]['offer']
assert o['samples']==46 and o['previous']==3400000 and o['board']==ref['board']
for change in [dict(samples=2),dict(room='Otra'),dict(board='DESAYUNO')]:
    j=dict(job,card=dict(card,floors=[dict(ref,previous=4000000,**change)]))
    assert not test([v,h],['flight','hotel'],j)['additional']
print('OK Caso sintético positivo y rechazo por muestras, habitación o régimen')
