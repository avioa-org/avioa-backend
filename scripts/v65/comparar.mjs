import { createInterface } from 'node:readline';
import {
  cards,
  detect,
  rolling,
  addDay,
  since,
} from '../../src/modules/offers-manager/catalog/extraordinary.ts';
import { Market, meal } from './motor.mjs';
const [start, end] = process.argv.slice(2);
const first = since(start);
since(end);
const market = new Market(),
  legacy = new Map();
const tests = [
  [
    'Divi Aruba',
    '2026-12-22',
    'MDE',
    'AUA',
    3379429,
    /DIVI DUTCH VILLAGE/i,
    '2027-04-11',
    4,
    /suite estudio/i,
  ],
  [
    'Serenade TI',
    '2026-12-29',
    'BOG',
    'PUJ',
    2477480,
    /SERENADE PUNTA CANA BEACH/i,
    '2027-10-20',
    4,
    /deluxe.*jard/i,
  ],
  [
    'Royalton Splash',
    '2026-12-29',
    'BOG',
    'PUJ',
    2548386,
    /ROYALTON SPLASH/i,
    '2027-10-20',
    4,
    /deluxe/i,
  ],
  [
    'Serenade Swim-Up',
    '2026-12-30',
    'BOG',
    'PUJ',
    3043954,
    /SERENADE PUNTA CANA BEACH/i,
    '2027-06-11',
    3,
    /swim.up/i,
  ],
];
const output = (file, data) => console.log(JSON.stringify([file, data]));
const stats = {
  days: 0,
  rows: 0,
  old: 0,
  new: 0,
  common: 0,
  removed: 0,
  added: 0,
  unknown: 0,
  rejected: 0,
};
const kinds = new Map(),
  excluded = new Map(),
  destinations = new Map();
function inc(m, k) {
  m.set(k, (m.get(k) || 0) + 1);
}
const price = (x) => x.price;
function compare(day, rows) {
  const { decisions, metrics, selected, rejected } = market.evaluate(day, rows);
  const past = rolling(legacy, day);
  if (day >= start) {
    const prev = cards(detect(past, day, rows, price, 15));
    const previous = new Map();
    for (const x of prev)
      for (const r of [x, ...x.alternatives]) previous.set(r.id, x);
    const common = new Set();
    const chosen = new Set(selected.map((x) => x.id));
    for (const x of selected) {
      const old = previous.get(x.id);
      if (old) common.add(old.key);
      inc(kinds, x.reason);
      inc(destinations, x.destination);
      output('seleccion', { ...x, comparison: old ? 'Ambas' : 'Nueva V6.5' });
    }
    for (const x of prev) {
      const match = [x, ...x.alternatives].find((r) => chosen.has(r.id));
      const z = match ?? x,
        why = decisions.get(z.id);
      output('anterior', {
        day,
        origin: z.origin,
        destination: z.airport,
        hotel: z.hotel,
        nights: z.nights,
        board: z.board,
        room: z.room,
        departure: z.departure,
        returnDate: z.returnDate,
        price: z.price,
        oldFloor: z.previous,
        oldDrop: z.drop,
        comparison: match ? 'Ambas' : 'Sale de V6.5',
        reason: why?.reason,
        best: why?.price,
        median: why?.median,
        ceiling: why?.ceiling,
      });
    }
    for (const x of metrics.values()) output('matriz', x);
    for (const [
      name,
      date,
      o,
      d,
      p,
      hotel,
      departure,
      rank,
      room,
    ] of tests.filter((a) => a[1] === day)) {
      const found = rows.filter(
        (r) =>
          r.origen === o &&
          r.destino_vuelo === d &&
          r.noches === 3 &&
          r.ida === departure &&
          r.price === p &&
          meal(r.regimen) === rank &&
          room.test(r.habitacion) &&
          hotel.test(r.hotel_name),
      );
      if (!found.length)
        output('control', {
          name,
          day,
          price: p,
          old: 'N/D',
          verdict: 'Sin coincidencia exacta',
          reason: 'Comprobar captura y reglas de precio',
        });
      for (const r of found) {
        const x = decisions.get(r.id);
        output('control', {
          name,
          day,
          price: p,
          old: previous.has(r.id) ? 'Sí' : 'No',
          verdict: x?.accepted ? 'Entra' : 'Fuera',
          reason: x?.reason,
          room: r.habitacion,
          board: r.regimen,
          best: x?.price,
          bestRoom: x?.room,
          bestDeparture: x?.departure,
          minimum: x?.minimum,
          median: x?.median,
          p05: x?.p05,
          ceiling: x?.ceiling,
          priorBetterDay: x?.priorBetterDay,
          priorBetterPrice: x?.priorBetterPrice,
          warnings: x?.warnings,
        });
      }
    }
    for (const row of rows)
      if (rejected.get(row.id) === 'Régimen sin homologar') {
        stats.unknown++;
        inc(excluded, row.regimen);
      }
    const count = {
      old: prev.length,
      new: selected.length,
      common: common.size,
      removed: prev.length - common.size,
      added: selected.length - common.size,
    };
    output('diario', {
      day,
      rows: rows.length,
      ...count,
      rejected: rejected.size,
    });
    for (const k in count) stats[k] += count[k];
    stats.days += Number(rows.length > 0);
    stats.rows += rows.length;
    stats.rejected += rejected.size;
  }
  const minima = new Map();
  addDay(minima, day, rows, price);
  legacy.set(day, minima);
}
const next = (d) =>
  new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10);
let cursor = first,
  rows = [],
  complete = false;
for await (const line of createInterface({ input: process.stdin })) {
  if (complete) throw Error('Datos después del cierre');
  const r = JSON.parse(line);
  if (r.complete === true) {
    complete = true;
    continue;
  }
  const day = r.fecha_consulta.slice(0, 10);
  if (day < cursor || day > end) throw Error('Fecha fuera de orden o rango');
  while (cursor < day) {
    compare(cursor, rows);
    rows = [];
    cursor = next(cursor);
  }
  rows.push(r);
}
if (!complete) throw Error('Copia incompleta');
while (cursor <= end) {
  compare(cursor, rows);
  rows = [];
  cursor = next(cursor);
}
if (start === '2026-12-01' && end === '2026-12-30' && stats.old !== 49)
  console.error(
    'AVISO · V6.4 no reproduce las 49 tarjetas-día previas. Revisar datos o precios antes de comparar.',
  );
if (!stats.days) throw Error('Sin capturas');
output('resumen', {
  start,
  end,
  ...stats,
  kinds: Object.fromEntries(kinds),
  destinations: Object.fromEntries(destinations),
  excluded: Object.fromEntries(excluded),
});
