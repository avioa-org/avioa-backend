import assert from 'node:assert/strict';
import { Market, pick, meal, classify } from './motor.mjs';
const today = '2026-12-30';
let id = 0;
function row(price, change = {}) {
  const r = {
    fecha_consulta: today,
    origen: 'BOG',
    destino_vuelo: 'PUJ',
    hotel_code: '100',
    hotel_name: 'Playa',
    habitacion: 'Deluxe',
    regimen: 'TODO INCLUIDO',
    noches: 3,
    ida: '2027-04-11',
    regreso: '2027-04-14',
    id: ++id,
    moneda: 'COP',
    price,
    transfer: 'with',
    cost: 0,
    ...change,
  };
  return {
    ...r,
    deeplink_hotel:
      'https://viajes.avioa.co/home?distribution=2-0&hotelDestination=Hotel::' +
      r.hotel_code,
  };
}
function seed(prices = [1000, 1200, 1300], more = () => []) {
  const m = new Market();
  prices.forEach((price, i) => {
    const fecha_consulta = '2026-12-' + (10 + i);
    m.evaluate(fecha_consulta, [
      row(price, { fecha_consulta }),
      row(price * 10, { habitacion: 'Presidencial', fecha_consulta }),
      ...more(fecha_consulta),
    ]);
  });
  return m;
}
assert.equal(meal('Pensión completa'), 3);
assert.equal(meal('All-Inclusive'), 4);
assert.equal(meal('Otro'), -1);
let x = seed().evaluate(today, [row(1000, { habitacion: 'Suite' }), row(1500)]);
assert.equal(x.selected[0].median, 1200);
assert.equal(x.selected[0].days, 3);
assert.equal(x.selected[0].reason, 'Extraordinaria');
assert.equal(
  seed().evaluate(today, [row(999)]).selected[0].reason,
  'Récord histórico',
);
assert.equal(
  seed([1000, 1000, 1000]).evaluate(today, [row(901)]).selected.length,
  0,
);
assert.equal(
  seed([1000, 1000, 1000]).evaluate(today, [row(900)]).selected.length,
  1,
);
assert.equal(
  seed([1000, 1300, 1300]).evaluate(today, [row(1050)]).selected.length,
  1,
);
assert.equal(
  seed([1000, 1300, 1300]).evaluate(today, [row(1051)]).selected.length,
  0,
);
assert.equal(seed([1200, 1200]).evaluate(today, [row(500)]).selected.length, 0);
for (const change of [
  { origen: 'MDE' },
  { destino_vuelo: 'CUN' },
  { hotel_code: '200' },
  { noches: 2 },
  { regimen: 'Desayuno' },
])
  assert.equal(seed().evaluate(today, [row(500, change)]).selected.length, 0);
const superior = row(700, { habitacion: 'Superior' });
assert.equal(
  seed().evaluate(today, [row(700), superior]).selected[0].room,
  'Superior',
);
const pc = row(750, { regimen: 'Pensión completa' });
x = seed(undefined, (fecha_consulta) => [
  row(2000, { fecha_consulta, regimen: 'FB' }),
]).evaluate(today, [row(700), pc]);
assert.match(x.decisions.get(pc.id).reason, /superior/);
x = seed([5000, 5400, 5500]).evaluate(today, [
  row(3900),
  ...['2', '3', '4'].map((hotel_code) => row(2000, { hotel_code })),
]);
assert.equal(x.selected.length, 0);
assert.match(x.decisions.values().next().value.reason, /techo/);
assert.equal(
  classify(
    1000,
    { n: 4, min: 850, median: 990 },
    { days: 4, p05: 1000, median: 1500 },
  ),
  'Extraordinaria del destino',
);
assert.equal(
  classify(
    1001,
    { n: 4, min: 850, median: 990 },
    { days: 4, p05: 1000, median: 1500 },
  ),
  'Fuera de umbrales',
);
x = seed([1100, 1100, 1100]).evaluate(today, [row(1080, { cost: 100 })]);
assert.equal(x.selected[0].median, 1200);
assert.equal(
  seed().evaluate(today, [row(700, { transfer: 'without' })]).selected[0]
    .transfers,
  'No incluye traslados',
);
const m = new Market();
for (const fecha_consulta of ['2026-10-30', '2026-10-31', '2026-11-01'])
  m.evaluate(fecha_consulta, [row(900, { fecha_consulta })]);
assert.equal(m.evaluate(today, [row(500)]).selected.length, 0);
assert.throws(() => m.evaluate(today, []));
console.log(
  'OK V6.5 mínimos diarios, habitación, regímenes, duración, rutas, dominancia, límites, competencia, traslados y ventana',
);
const hotel = 'MASTER-2196748';
const limited = seed([4000000, 4200000, 4100000], (fecha_consulta) => [
  row(2800000, { hotel_code: hotel, fecha_consulta }),
]);
limited.evaluate('2026-12-29', [
  row(2477480, { fecha_consulta: '2026-12-29', hotel_code: hotel }),
]);
const test29 = limited.evaluate(today, [
  row(3043954, { hotel_code: hotel, regimen: 'PENSION COMPLETA' }),
]);
const metric = [...test29.metrics.values()][0];
assert.equal(metric.code, hotel);
assert.equal(metric.priorBetterPrice, 2477480);
assert.equal(metric.days, 0);
assert.equal(test29.selected.length, 0);
const and = seed().evaluate(today, [
  row(500, { regimen: 'DESCONOCIDO' }),
  row(600, { habitacion: 'Presidencial' }),
  row(550),
]);
assert.equal(and.selected[0].price, 550);
assert.equal(and.rejected.size, 1);
console.log(
  'OK régimen anterior sin asumir vigencia, códigos de hotel, desconocidos y prioridad del precio',
);
