// Same comparison code and commercial export as the December replay.
import {createInterface} from 'node:readline';
import {addDay,detect,cards,withFloors,since} from '../../src/modules/offers-manager/catalog/extraordinary.ts';
const day='2026-12-30', first=since(day), history=new Map(), current=[];
const ids=new Set(['5125','MASTER-2196748','MASTER-951537']);
let complete=false;
const price=r=>r.price;
for await(const line of createInterface({input:process.stdin})){
  if(complete)throw Error('Contenido después del cierre');
  const r=JSON.parse(line);
  if(r.complete===true){complete=true;continue;}
  if(!ids.has(String(r.hotel_code))||r.destino_vuelo!=='PUJ'||r.noches!==3||r.transfer!=='with')continue;
  const date=r.fecha_consulta.slice(0,10);
  if(date===day)current.push(r);
  else if(date>=first && date<day)addDay(history,date,[r],price);
}
if(!complete)throw Error('Histórico incompleto');
const items=withFloors(cards(detect(history,day,current,price,15)),history,day);
process.stdout.write(JSON.stringify(items));
