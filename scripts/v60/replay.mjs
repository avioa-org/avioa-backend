import {createInterface} from 'node:readline';
import {addDay,detect,since,group} from '../../src/modules/offers-manager/catalog/extraordinary.ts';
const day=process.argv[2],first=since(day),history=new Map(),rows=[],price=r=>r.price;
let n=0,days=new Set(),valid=0;
for await(const line of createInterface({input:process.stdin})){
 const r=JSON.parse(line), d=r.fecha_consulta.slice(0,10);
 if(d<first||d>day)continue;
 if(d===day){rows.push(r);if(group(r))valid++}
 else{n++;days.add(d);addDay(history,d,[r],price)}
}
console.log("Ensayo local con precios de Sheets · COP por persona · corte",day);
console.log("Histórico",n,"filas en",days.size,"días · grupos válidos",history.size,"· corte",rows.length,"· válidas",valid);
if(!valid||!history.size)throw Error("Sin filas comparables. Revisar fecha, habitación y ocupación.");
const items=detect(history,day,rows,price);
console.log("Ofertas extraordinarias por verificar",items.length);
for(const a of items)console.log([a.origin,a.airport,a.hotel,a.room,a.board,a.departure,a.returnDate,a.nights+" noches","COP "+a.price,"mínimo "+a.previous,"ahorro "+a.savings,a.drop+"%","días "+a.samples,"referencia "+a.referenceDay].join(" | "));
const divi=rows.filter(r=>String(r.hotel_code)==="73440"&&r.regimen?.toUpperCase()==="TODO INCLUIDO"&&r.habitacion?.toUpperCase()==="SUITE ESTUDIO").sort((a,b)=>price(a)-price(b))[0];
if(divi) console.log("Control Divi Suite estudio AI",price(divi),"referencia",history.get(group(divi))??"sin historial comparable");
