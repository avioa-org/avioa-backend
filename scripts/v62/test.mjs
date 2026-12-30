import assert from 'node:assert/strict';
import {
  addDay,
  detect,
  since,
} from '../../src/modules/offers-manager/catalog/extraordinary.ts';
const d = '2026-12-22',
  base = {
    fecha_consulta: d,
    origen: 'MDE',
    destino_vuelo: 'AUA',
    hotel_code: '73440',
    habitacion: 'Suite estudio',
    regimen: 'TODO INCLUIDO',
    noches: 3,
    ida: '2027-04-11',
    regreso: '2027-04-14',
    id: 1,
    moneda: 'COP',
    price: 850,
    deeplink_hotel:
      'https://viajes.avioa.co/home?distribution=2-0&hotelDestination=Hotel%3A%3A73440',
  };
import { cards } from '../../src/modules/offers-manager/catalog/extraordinary.ts';
const hist = new Map(),
  price = (r) => r.price;
for (const day of ['2026-12-01', '2026-12-02', '2026-12-03']) {
  addDay(
    hist,
    day,
    [{ ...base, fecha_consulta: day, price: 1000, transfer: 'with' }],
    price,
  );
}
const check = (transfer, p) =>
  detect(hist, d, [{ ...base, price: p, transfer }], price, 10);
assert.equal(check('without', 500).length, 0);
for (const day of ['2026-12-04', '2026-12-05', '2026-12-06']) {
  addDay(
    hist,
    day,
    [{ ...base, fecha_consulta: day, price: 800, transfer: 'without' }],
    price,
  );
}
assert.equal(check('without', 750).length, 0);
assert.equal(cards(check('without', 681))[0].priority, false);
const both = cards([...check('without', 680), ...check('with', 850)]);
assert.equal(both.length, 2);
assert.ok(both.every((x) => x.priority && x.attention));
assert.equal(both.find((x) => x.transfer === 'without').previous, 800);
console.log(
  'OK V6.2 precios finales, aislamiento de traslados, aviso desde 15 % y confianza baja',
);

import {withFloors} from '../../src/modules/offers-manager/catalog/extraordinary.ts';
const extended=withFloors(both,hist,d);
assert.ok(extended.every(x=>x.floors.length===1&&x.floors[0].previous===x.previous));
for(const field of ['code','airport','origin','nights','transfer']){
  assert.equal(withFloors([{...both[0],[field]:'otro'}],hist,d)[0].floors.length,0);
}
assert.equal(withFloors(both,hist,'2027-05-01')[0].floors.length,0);
console.log('OK V6.3.1 referencias independientes por hotel, ruta, duración, traslado y ventana');
