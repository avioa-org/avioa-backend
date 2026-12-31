import sys,tempfile,threading,json,http.client,time,datetime as dt
from pathlib import Path
from unittest.mock import patch
from contextlib import closing
sys.path.insert(0,str(Path(__file__).resolve().parent))
import pilot as p
import server,ui
from operation64 import remaining

def test():
    p.init()
    c=dict(id=7,code='T',price=940,minimum=1000,median=1100,origin='BOG',airport='PUJ',
           nights=3,departure='2099-02-01',returnDate='2099-02-04',taxPercent=18,fixedServices=10,
           room='Estudio',board='TODO INCLUIDO',rate=dict(id=7,hotel='Test',code='T',category=p.EXTRA,
           departure='2099-02-01'),info={})
    v=dict(precio=500,origen='BOG',destino='PUJ',ida=c['departure'],regreso=c['returnDate'],
           noches=3,moneda='COP',link='https://www.google.com/travel/flights')
    r=dict(price=680,room=c['room'],board=c['board'])
    h=dict(link='https://viajes.avioa.co/home',rates=[r])
    good=p.evaluate(c,v,h)
    assert good[1]['price']==940 and good[1]['flight']==590
    assert p.category(960,c)==p.EXTRA and p.category(1010,c)=='Oportunidad especial'
    for change in (dict(price=720),dict(room='Otra'),dict(board='DESAYUNO')):
        assert p.evaluate(c,v,dict(h,rates=[dict(r,**change)]))[1] is None
    assert p.evaluate(c,v,dict(soldOut=True))[1] is None
    try:p.evaluate(c,dict(v,noches=4),h)
    except ValueError:pass
    else:raise AssertionError()
    with patch.object(p,'evidence',return_value=None),patch.object(p,'guard',return_value=True),patch.object(p.w,'invoke',side_effect=[v,TimeoutError(),h]) as inv:
        assert p.verify(c)==good and inv.call_count==3
    with patch.object(p,'evidence',return_value=None),patch.object(p,'guard',return_value=True),patch.object(p.w,'invoke',side_effect=[v,h]) as inv:
        assert p.verify(c)==good and not inv.called
        assert p.verify(dict(c,_manual=True))==good and inv.call_count==2
    with patch.object(time,'time',return_value=time.time()+601),patch.object(p.w,'invoke',return_value=v) as inv:
        assert p.lookup(c,'flight')==v and inv.called
    assert p.cachekey(c,'flight')!=p.cachekey(dict(c,origin='MDE'),'flight')
    assert p.cachekey(c,'hotel')==p.cachekey(dict(c,board='DESAYUNO'),'hotel')
    assert p.classify(958,c)==p.EXTRA and p.classify(959,c) is None
    big=dict(c,price=3000000,minimum=3300000,median=3400000)
    assert p.classify(3050000,big)==p.EXTRA and p.classify(3050001,big) is None
    demote=dict(c,price=950,median=1100)
    assert p.classify(965,demote)=='Oportunidad especial'
    rank=dict(c,price=1000,median=1010,rate=dict(c['rate'],includes=True),
              pool={str(i):[990,False,str(i)] for i in range(2)})
    assert p.classify(1010,rank)==p.TOP
    rank['pool']['3']=[995,False,'3']
    assert p.classify(1010,rank) is None
    fresh=dict(c,_manual=False,days=8,warnings='',rate=dict(c['rate'],day=p.today(),air=v['link'],booking=h['link']))
    with patch.object(p,'capture',return_value=dict(checkedAt=p.w.now().isoformat(),offer=good[1])),patch.object(p.w,'invoke',side_effect=AssertionError()):
        assert p.verify(fresh)==good
    print('OK tolerancia en COP y porcentaje, reclasificación, tres puestos, caché, caducidad y consulta forzada')
    p.enqueue([c,c])
    def row():
        with closing(p.db()) as conn:return conn.execute('SELECT * FROM deals').fetchone()
    assert not p.feed()['items']
    p.process(row(),lambda _:good)
    assert len(p.feed()['items'])==1
    srv=server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler)
    srv.key='t'*43
    threading.Thread(target=srv.serve_forever,daemon=True).start()
    def call(payload=None,key=srv.key):
        with closing(http.client.HTTPConnection(*srv.server_address,timeout=3)) as client:
            client.request('POST' if payload else 'GET','/request' if payload else '/feed',
                       json.dumps(payload) if payload else None,{'Authorization':'Bearer '+key})
            res=client.getresponse()
            return res.status,json.loads(res.read())
    try:
        assert call(key='wrong')[0]==403 and call()[1]['items'][0]['id']==7
        req=dict(id=7,version=1,action='verify')
        assert call(req)[0]==200 and call(req)[0]==409
        stale=row()
        assert call(dict(req,action='report',version=2,reason='Disponibilidad'))[0]==200
        assert not call()[1]['items'] and row()['priority']==4
        p.process(stale,lambda _:good)
        assert not p.feed()['items']
        p.process(row(),lambda _:good)
        assert p.feed()['items']
        with patch.object(time,'time',return_value=time.time()+43201):assert not p.feed()['items']
        assert call(dict(req,action='report',version=row()['version'],reason=''))[0]==400
        assert call(dict(req,action='report',version=row()['version'],reason='Cancelación',note='Revisar plazo'))[0]==200
        p.process(row(),lambda _:good)
        assert row()['status']=='Revisión humana pendiente' and not p.feed()['items']
        p.process(row(),lambda _:('Agotado',None))
        assert not p.feed()['items']
    finally:
        srv.shutdown()
        srv.server_close()
    now=dt.datetime(2026,12,30,12,tzinfo=p.w.TZ)
    with closing(p.db()) as conn:
        conn.execute('CREATE TABLE attempts(month,ts)')
        conn.executemany('INSERT INTO attempts VALUES(?,?)',[('2026-12',now.timestamp())]*600)
    assert remaining([p.DB],now,90000)==0
    js=ui.module()
    assert 'Verificar ahora' in js and 'Reportar inconsistencias' in js and 'q.pending' not in js
    print('OK precio, viaje, régimen, reintento, acceso HTTP, reporte, concurrencia, caducidad y cuota')
if __name__=='__main__':
    with tempfile.TemporaryDirectory() as tmp:
        p.BASE=p.w.HOME=Path(tmp)
        p.DB=p.BASE/'test.sqlite'
        test()
