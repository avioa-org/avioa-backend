import assert from 'node:assert/strict';
import {addDay,detect,since} from '../../src/modules/offers-manager/catalog/extraordinary.ts';
const d="2026-12-22",base={fecha_consulta:d,origen:"MDE",destino_vuelo:"AUA",hotel_code:"73440",habitacion:"Suite estudio",regimen:"TODO INCLUIDO",noches:3,ida:"2027-04-11",regreso:"2027-04-14",id:1,moneda:"COP",price:850,deeplink_hotel:"https://viajes.avioa.co/home?distribution=2-0&hotelDestination=Hotel%3A%3A73440"};
const h=new Map(),price=r=>r.price,run=(x={})=>detect(h,d,[{...base,...x}],price);
function add(day){const row={...base,fecha_consulta:day,price:1000};addDay(h,day,[row,row],price)}
assert.equal(since(d),"2026-10-23");
add("2026-11-12");add("2026-12-10");assert.equal(run().length,0);
add("2026-12-21");assert.equal(run()[0].drop,15);
for(const x of [{price:851},{price:0},{moneda:"USD"},{habitacion:"Otra"},{regimen:"DESAYUNO"},{origen:"BOG"},{noches:2},{ida:d},{deeplink_hotel:base.deeplink_hotel.replace("2-0","3-0")}])assert.equal(run(x).length,0);
assert.deepEqual(detect(h,d,[base,base,{...base,price:800}],price).map(x=>x.savings),[200]);
add(d);assert.equal(run().length,0);
console.log("OK umbral, días únicos, comparabilidad, fechas y duplicados");
