import tempfile
import unittest
import csv,json,sqlite3
from types import SimpleNamespace
from pathlib import Path
from catalogo import build,render,safe

class Test(unittest.TestCase):
    def test_domains(self):
        for url in ['http://www.google.com','https://www.google.com@bad.test','javascript:alert(1)']:
            self.assertEqual(safe(url,'www.google.com'),'')
    def test_catalog(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)
            (p/'data').mkdir()
            db=sqlite3.connect(p/'data/ofertas.db')
            db.execute('CREATE TABLE paquetes(id,fecha_consulta,hotel_code,origen,destino_vuelo,noches,ida,regreso,habitacion)')
            for i in (1,2):
                db.execute("INSERT INTO paquetes VALUES (?,'2026-12-22','73440','MDE','AUA',3,?,?,?)",
                           (i,'2027-04-1'+str(i),'2027-04-1'+str(i+3),'Suite estudio'))
            db.commit()
            db.close()
            db=sqlite3.connect(p/'data/fichas_hoteles_piloto.db')
            db.executescript("""CREATE TABLE fichas_hoteles(hotel_id,descripcion,instalaciones,imagen_principal);
            CREATE TABLE fichas_detalle_piloto(hotel_id,imagenes_json,politicas);
            INSERT INTO fichas_hoteles VALUES('73440','</script>','','https://cdn.travelconline.com/test.jpg');""")
            db.close()
            (p/'resumen.json').write_text('{"tarjetas_dia":1}')
            with (p/'comparativo.csv').open('w') as f:
                w=csv.writer(f,delimiter=';')
                w.writerow('Código;Captura;Origen;Destino;ID;Fechas y habitaciones;Noches;Precio COP por persona;Traslados;Hotel;Régimen;Categoría V6.5.2;Evento V6.5.2'.split(';'))
                w.writerow(['73440','2026-12-22','MDE','AUA',1,'A · #1 / B · #2',3,3379429,'Incluidos','Divi Dutch','TODO INCLUIDO','Extraordinaria','Nueva'])
            fake=SimpleNamespace(columna_cargo=lambda *a:'0',_componentes_comerciales=lambda r:(1000000,100000,30000,3379429))
            data=build(p,p,fake)
            rates=data['days']['2026-12-22']
            self.assertEqual(len(rates),2)
            self.assertEqual(rates[0]['destination'],'Aruba')
            self.assertEqual(rates[0]['origin'],'Medellín')
            self.assertEqual(rates[0]['stay'],2249429)
            self.assertEqual(len(data['hotels']['73440']['images']),1)
            render(data,p)
            html=(p/'catalogo.html').read_text()
            self.assertEqual(html.count('</script>'),1)
            self.assertNotIn('Mediana',html)
            fake._componentes_comerciales=lambda r:(1,1,1,123)
            with self.assertRaises(ValueError):build(p,p,fake)
if __name__=='__main__':
    unittest.main()
