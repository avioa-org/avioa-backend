"""Vista privada sobre un informe V6.5.2 existente. Sin llamadas a proveedores."""
import csv
import json
import re
import sqlite3
import sys
import tempfile
from contextlib import closing
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path('/opt/infra/projects/cazador_ofertas')
SOURCE = Path(__file__).parent
cities = dict(BOG='Bogotá', MDE='Medellín', CTG='Cartagena', SMR='Santa Marta',
              ADZ='San Andrés', BLB='Panamá', PUJ='Punta Cana', AUA='Aruba',
              CUN='Cancún', MBJ='Jamaica', MEX='Ciudad de México', EZE='Buenos Aires',
              SCL='Santiago de Chile', MCO='Orlando', MAD='Madrid', CUR='Curazao',
              SDQ='Santo Domingo', GIG='Río de Janeiro', RCH='La Guajira',
              LET='Leticia', SJD='Los Cabos', IST='Estambul', LIM='Lima',
              GUA='Ciudad de Guatemala', MIA='Miami')
boards = {'TODO INCLUIDO':'Todo incluido','PENSION COMPLETA':'Pensión completa',
          'MEDIA PENSION':'Media pensión','DESAYUNO':'Desayuno','SOLO HABITACION':'Solo alojamiento'}

def safe(url, domain):
    try:
        u=urlsplit(url or '')
        if u.scheme=='https' and u.netloc==domain and not re.search(r'[\s\\]',url):
            return url
    except (ValueError,TypeError):
        pass
    return ''

def connect(file):
    db=sqlite3.connect(file.resolve().as_uri()+'?mode=ro',uri=True,timeout=2)
    db.row_factory=sqlite3.Row
    db.execute('PRAGMA query_only=ON')
    return db

def photos(root, codes):
    out={}
    file=root/'data/fichas_hoteles_piloto.db'
    if not file.is_file():
        return out
    with closing(connect(file)) as db:
        for row in db.execute("""SELECT f.hotel_id,f.descripcion,f.instalaciones,
          f.imagen_principal,d.imagenes_json,d.politicas FROM fichas_hoteles f
          LEFT JOIN fichas_detalle_piloto d ON f.hotel_id=d.hotel_id"""):
            code=str(row['hotel_id']).strip().upper()
            if code not in codes:
                continue
            try:
                links=json.loads(row['imagenes_json'] or '[]')
            except ValueError:
                links=[]
            if not isinstance(links,list):
                links=[]
            images=[safe(v,'cdn.travelconline.com') for v in [row['imagen_principal'],*links] if isinstance(v,str)]
            out[code]=dict(images=list(dict.fromkeys(filter(bool,images)))[:12],
                           description=row['descripcion'],services=row['instalaciones'],rules=row['politicas'])
    return out

def build(folder, root, commercial):
    with (folder/'comparativo.csv').open(encoding='utf-8-sig') as f:
        rows=list(csv.DictReader(f,delimiter=';'))
    summary=json.loads((folder/'resumen.json').read_text())
    if len(rows)!=summary['tarjetas_dia'] or not rows:
        raise ValueError('Informe incompleto')
    snapshots={}
    hotels=photos(root,{x['Código'] for x in rows})
    with closing(connect(root/'data/ofertas.db')) as db:
        charge= commercial.columna_cargo(db,'paquetes','cargo_fijo_vuelo')
        for x in rows:
            code=x['Código']
            day=x['Captura']
            if x['Origen'] not in cities or x['Destino'] not in cities:
                raise ValueError('Ciudad pendiente de homologar '+x['Origen']+' '+x['Destino'])
            ids=list(dict.fromkeys([int(x['ID'])]+[int(n) for n in re.findall(r' · #([0-9]+)(?= / |$)',x['Fechas y habitaciones'])]))
            for pid in ids:
                row=db.execute(f'SELECT *, {charge} AS fee653 FROM paquetes WHERE id=?',(pid,)).fetchone()
                if not row:
                    raise ValueError(f'Falta paquete {pid}')
                r=dict(row)
                r['cargo_fijo_vuelo']=r.pop('fee653')
                if (r['fecha_consulta'][:10],str(r['hotel_code']).strip().upper(),r['origen'],r['destino_vuelo'],r['noches']) != (day,code,x['Origen'],x['Destino'],int(x['Noches'])):
                    raise ValueError(f'Captura distinta para {pid}')
                flight,transfer,medical,price=commercial._componentes_comerciales(r)
                if int(price)!=int(x['Precio COP por persona']):
                    raise ValueError(f'Precio cambiado en paquete {pid}. Regenera el informe.')
                amount=int(transfer) if x['Traslados']=='Incluidos' else 0
                stay=int(price)-int(flight)-int(medical)-amount
                rate=dict(id=pid,day=day,origin=cities[x['Origen']],destination=cities[x['Destino']],
                          code=code,hotel=x['Hotel'],nights=r['noches'],board=boards[x['Régimen']],
                          category=x['Categoría V6.5.2'],news=x['Evento V6.5.2']!='Continúa',
                          room=r.get('habitacion'),departure=r['ida'],back=r['regreso'],
                          price=int(price),includes=x['Traslados']=='Incluidos',flight=int(flight),
                          transfer=amount,medical=int(medical),stay=stay,
                          cancellation=r.get('politica_cancelacion'),penalty=r.get('penalidad_cancelacion'),
                          free=r.get('cancelacion_gratuita'),until=r.get('cancelacion_gratis_hasta'),
                          air=safe(r.get('link_vuelo'),'www.google.com'),
                          booking=safe(r.get('deeplink_hotel'),'viajes.avioa.co'))
                snapshots.setdefault(day,[]).append(rate)
    return dict(days=snapshots,hotels=hotels)

def render(data,out):
    raw=json.dumps(data,ensure_ascii=False,allow_nan=False).replace('<',r'\u003c')
    page=(SOURCE/'vista.html').read_text().replace('/*QUEUE*/',(SOURCE.parent/'v652/queue.mjs').read_text().replace('export class Queue','class Queue')).replace('/*DATA*/',raw)
    (out/'catalogo.html').write_text(page,encoding='utf-8')

if __name__=='__main__':
    sys.path.insert(0,str(ROOT))
    import sync_google_sheets as commercial
    commercial._AVIOA_TOTAL_PENDIENTE=False
    folder=Path((Path.home()/'.avioa_v652_informe').read_text().strip())
    data=build(folder,ROOT,commercial)
    out=Path(tempfile.mkdtemp(prefix='avioa-v653-',dir=Path.home()))
    render(data,out)
    print('Días',len(data['days']),'· opciones con fecha',sum(map(len,data['days'].values())))
    codes={x['code'] for a in data['days'].values() for x in a}
    print('Hoteles con fotos registradas',sum(bool(v['images']) for v in data['hotels'].values()),'de',len(codes))
    print('CATALOGO',out/'catalogo.html')
