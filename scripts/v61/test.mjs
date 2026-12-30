import assert from 'node:assert/strict';
import {
  rolling,
  detect,
  cards,
  addDay,
  inclusive,
  meets,
} from '../../src/modules/offers-manager/catalog/extraordinary.ts';
const d = '2026-12-22',
  price = (r) => r.price;
const base = {
  fecha_consulta: d,
  origen: 'MDE',
  destino_vuelo: 'AUA',
  hotel_code: '73440',
  habitacion: 'Suite',
  regimen: 'TODO INCLUIDO',
  noches: 3,
  ida: '2027-04-11',
  regreso: '2027-04-14',
  id: 1,
  moneda: 'COP',
  price: 750,
  deeplink_hotel:
    'https://viajes.avioa.co/home?distribution=2-0&hotelDestination=Hotel%3A%3A73440',
};
const h = new Map(),
  rooms = [base, { ...base, habitacion: 'Estudio', price: 900, id: 2 }];
for (let i = 1; i <= 22; i++) {
  const date = '2026-12-' + String(i).padStart(2, '0'),
    day = new Map();
  addDay(
    day,
    date,
    rooms.map((r) => ({
      ...r,
      fecha_consulta: date,
      price: i === 22 ? 100 : 1000,
    })),
    price,
  );
  h.set(date, day);
}
h.set('2026-10-22', h.get(d));
const run = (rows = rooms) => cards(detect(rolling(h, d), d, rows, price, 10));
const [x] = run();
assert.equal(run().length, 1);
assert.equal(x.alternatives.length, 1);
assert.equal(x.samples, 21);
assert.equal(x.confidence, 'Alta');
assert.equal(x.level, 'Excepcional');
assert.equal(x.alternatives[0].level, 'Oportunidad');
assert.equal(run([{ ...base, price: 850 }])[0].level, 'Extraordinaria');
assert.equal(run([{ ...base, price: 901 }]).length, 0);
assert(meets(x, 25));
assert(inclusive('Todo incluido'));
assert(!inclusive('SOLO HABITACION'));
assert.equal(
  run([base, { ...rooms[1], ida: '2027-04-12', regreso: '2027-04-15' }]).length,
  2,
);
for (const n of [7, 3]) {
  const sub = new Map([...h].slice(0, n));
  const deal = cards(detect(rolling(sub, d), d, [base], price))[0];
  assert.equal(deal.confidence, n === 7 ? 'Media' : 'Baja');
  assert.equal(deal.warnings.length, n === 7 ? 0 : 1);
}
console.log(
  'OK V6.1 clasificación, confianza, agrupación, ventana móvil y separación de fechas',
);
const flagged = {
  ...base,
  hotel_name: 'Resort All Inclusive',
  regimen: 'SOLO HABITACION',
};
const past = new Map();
for (let i = 10; i < 19; i++) {
  const date = '2026-12-' + i;
  addDay(
    past,
    date,
    [{ ...flagged, fecha_consulta: date, price: 1000 }],
    price,
  );
}
assert.equal(cards(detect(past, d, [flagged], price))[0].warnings.length, 1);
import { spawnSync } from 'node:child_process';
const lines = [];
for (let i = 10; i <= 15; i++) {
  for (const [j, final] of [700, 900, null].entries()) {
    if (i === 14 && final === null) continue;
    lines.push({
      ...base,
      id: i * 10 + j,
      origen: ['BOG', 'MDE', 'CLO'][j],
      fecha_consulta: '2026-12-' + i,
      price: i < 13 ? 1000 : i === 13 ? 750 : (final ?? 750),
    });
  }
}
const child = spawnSync(
  process.execPath,
  [
    '--experimental-strip-types',
    'scripts/v61/replay.mjs',
    '2026-12-13',
    '2026-12-15',
    'AUA',
    '73440',
  ],
  {
    input: [...lines, { complete: true }]
      .map((v) => JSON.stringify(v))
      .join('\n'),
    encoding: 'utf8',
  },
);
assert.equal(child.status, 0, child.stderr);
assert.match(
  child.stdout,
  /evaluadas 3 igual o menor 1 subió 1 sin evidencia 1/,
);
assert.match(child.stdout, /destinos vendidos 3 · hoteles vendidos 3/);
assert.match(child.stdout, /D\+1\/2\/3\/7 1\/1\/0\/0/);
console.log(
  'OK seguimiento, aumentos, ausencia de datos, régimen y cruce comercial',
);
