import assert from 'node:assert/strict';
import { Market } from '../v65/motor.mjs';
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
import {
  categories as C,
  shortlist,
  classify as decide,
  Timeline,
  datesFor,
} from './motor.mjs';
const base = { days: 3, minimum: 1000, median: 1100, price: 850 };
assert.equal(decide(base, 1), C[0]);
assert.equal(decide({ ...base, price: 851 }, 1), C[1]);
assert.equal(decide({ ...base, price: 1030 }, 4), C[1]);
assert.equal(decide({ ...base, price: 1031 }, 1), null);
assert.equal(decide({ ...base, median: 1000, price: 950 }, 1), C[1]);
assert.equal(decide({ ...base, median: 1000, price: 951 }, 3), C[2]);
assert.equal(decide({ ...base, median: 1000, price: 951 }, 4), null);
assert.equal(decide({ ...base, days: 2 }, 1), null);
assert.equal(decide({ ...base, betterBoard: 'TODO INCLUIDO' }, 1), null);
const m = new Market();
for (const d of ['27', '28', '29']) {
  const day = '2026-12-' + d;
  m.evaluate(
    day,
    [1, 2, 3, 4, 5].map((i) =>
      row(1000, { hotel_code: String(i), fecha_consulta: day }),
    ),
  );
}
const rows = [1, 2, 3, 4, 5].map((i) =>
  row(i === 1 ? 850 : 1000 + i, { hotel_code: String(i) }),
);
rows.push(
  row(850, { hotel_code: '1', habitacion: 'Superior' }),
  row(850, { hotel_code: '1', ida: '2027-04-12', regreso: '2027-04-15' }),
  row(850, {
    hotel_code: '1',
    transfer: 'without',
    ida: '2027-04-13',
    regreso: '2027-04-16',
  }),
);
const { metrics } = m.evaluate(today, rows),
  selection = shortlist(metrics);
assert.equal(selection.size, 3);
datesFor(today, rows, selection);
const win = [...selection.values()][0];
assert.equal(win.category, C[0]);
assert.equal(win.dates.length, 2);
assert.equal(win.room, 'Superior');
assert.equal(win.review, true);
const t = new Timeline();
function event(d, p) {
  const day = '2026-12-' + d;
  const cards = new Map([[win.key, { ...win, price: p, day }]]);
  return t.step(day, cards, cards)[0].event;
}
assert.equal(event(20, 1000), 'Nueva');
assert.equal(event(21, 990), 'Continúa');
assert.equal(event(22, 980), 'Mejora ≥2%');
assert.equal(t.step('2026-12-23', new Map(), new Map()).length, 0);
assert.equal(event(24, 980), 'Continúa');
assert.equal(
  t.step('2026-12-25', new Map(), metrics)[0].event,
  'Fuera de criterio',
);
assert.equal(event(26, 980), 'Reaparece');
console.log(
  'OK V6.5.1 · umbrales, prioridad, tres puestos, fechas, traslados, ausencia, mejora y reaparición',
);
