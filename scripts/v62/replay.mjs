import { createInterface } from 'node:readline';
import {
  addDay,
  detect,
  group,
  rolling,
  meets,
  inclusive,
  cards,
} from '../../src/modules/offers-manager/catalog/extraordinary.ts';
const [, , start, end, markets = '', soldHotels = ''] = process.argv;
const next = (d) =>
  new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10);
const parse = (s) =>
  new Set(
    s
      .toUpperCase()
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
  );
const sold = parse(markets),
  hotels = parse(soldHotels);
const key = (k, a, b) => JSON.stringify([k, a, b]);
const daily = new Map(),
  leaders = new Map(),
  thresholds = [10, 15, 20, 25],
  totals = [0, 0, 0, 0];
let active = [],
  processed = 0,
  followed = 0,
  higher = 0,
  unknown = 0,
  open = 0,
  kept = [0, 0, 0, 0],
  matched = 0,
  matchedHotel = 0,
  ai = 0,
  without = 0,
  review = 0;
const price = (r) => r.price;
function increment(m, k) {
  m.set(k, (m.get(k) || 0) + 1);
}
function day(d, rows) {
  const prices = new Map(),
    minima = new Map();
  let rejected = 0;
  for (const r of rows) {
    const k = group(r);
    if (!k) {
      rejected++;
      continue;
    }
    const id = key(k, r.ida, r.regreso);
    prices.set(id, Math.min(prices.get(id) ?? Infinity, r.price));
  }
  addDay(minima, d, rows, price);
  if (d >= start) {
    // Follow the cheapest date-specific commercial option, regardless of later alert status.
    active = active.filter((x) => {
      const p = prices.get(x.id);
      if (!x.age)
        console.log(
          'SEGUIMIENTO',
          d,
          x.label,
          'inicial',
          x.price,
          'hoy',
          p ?? 'sin evidencia',
        );
      if (p === undefined || p > x.price) {
        if (!x.age) {
          if (p === undefined) unknown++;
          else higher++;
        }
        return false;
      }
      x.age++;
      const i = [1, 2, 3, 7].indexOf(x.age);
      if (i >= 0) kept[i]++;
      return x.age < 7;
    });
    const signals = detect(rolling(daily, d), d, rows, price, 10);
    const sizes = thresholds.map((t, i) => {
      const n = cards(signals.filter((x) => meets(x, t))).length;
      totals[i] += n;
      return n;
    });
    const deals = cards(signals.filter((x) => meets(x, 15)));
    const all = deals.filter((x) => inclusive(x.board)).length;
    const warnings = deals.filter((x) =>
      [x, ...x.alternatives].some((r) => r.warnings.length),
    ).length;
    without += deals.filter((x) => x.transfer === 'without').length;
    ai += all;
    review += warnings;
    console.log(
      'DÍA',
      d,
      'filas',
      rows.length,
      'inválidas',
      rejected,
      'tarjetas ≥10/15/20/25%',
      sizes.join('/'),
      'TI ≥15',
      all,
      'revisar ≥15',
      warnings,
      rows.length ? '' : 'SIN FILAS APTAS',
    );
    if (rows.length) processed++;
    for (const x of deals) {
      increment(leaders, [x.airport, x.code, x.hotel].join(' | '));
      if (sold.has(x.airport)) matched++;
      if (hotels.has(x.code)) matchedHotel++;
      const cheapest = [x, ...x.alternatives].sort(
        (a, b) => a.price - b.price,
      )[0];
      if (d < end) {
        followed++;
        active.push({
          id: key(cheapest.comparable, x.departure, x.returnDate),
          price: cheapest.price,
          label: [
            x.origin,
            x.airport,
            x.hotel,
            cheapest.room,
            x.board,
            x.departure,
            x.returnDate,
          ].join(' | '),
          age: 0,
        });
      } else open++;
    }
    for (const x of cards(signals)) {
      console.log(
        'FICHA',
        d,
        x.origin,
        x.airport,
        x.hotel,
        '|',
        x.board,
        x.transfer === 'with' ? 'Incluye traslados.' : 'No incluye traslados.',
        x.departure,
        x.returnDate,
        '|',
        1 + x.alternatives.length,
        'habitaciones',
      );
      for (const r of [x, ...x.alternatives])
        console.log(
          '  ',
          r.room,
          '|',
          r.level,
          r.drop + '%',
          'COP',
          r.price,
          'mínimo',
          r.previous,
          'ahorro',
          r.savings,
          'confianza',
          r.confidence,
          r.samples,
          'días',
          r.warnings.join(' · '),
        );
    }
  }
  daily.set(d, minima);
}
let current,
  rows = [],
  complete = false;
for await (const line of createInterface({ input: process.stdin })) {
  const r = JSON.parse(line);
  if (r.complete === true) {
    complete = true;
    continue;
  }
  const d = r.fecha_consulta.slice(0, 10);
  if (d > end || d < current) throw Error('Desorden de capturas');
  if (current && current !== d) {
    day(current, rows);
    rows = [];
    for (let gap = next(current); gap < d; gap = next(gap))
      if (gap >= start) day(gap, []);
  } else if (!current)
    for (let gap = start; gap < d; gap = next(gap)) day(gap, []);
  current = d;
  rows.push(r);
}
if (!complete) throw Error('Copia incompleta. Descartar la salida.');
if (current) day(current, rows);
for (let gap = current ? next(current) : start; gap <= end; gap = next(gap))
  if (gap >= start) day(gap, []);
if (!processed) throw Error('Sin datos para el periodo solicitado');
console.log(
  'RESUMEN V6.2',
  start,
  end,
  'días con filas',
  processed,
  'tarjetas-día ≥10/15/20/25%',
  totals.join('/'),
);
console.log(
  '≥15% · sin traslado',
  without,
  '· todo incluido',
  ai,
  '· por validar',
  review,
  '· destinos vendidos',
  sold.size ? matched : 'sin cruce',
  '· hoteles vendidos',
  hotels.size ? matchedHotel : 'sin cruce',
);
console.log(
  'D+1 ≥15% · evaluadas',
  followed,
  'igual o menor',
  kept[0],
  'subió',
  higher,
  'sin evidencia',
  unknown,
  'último corte pendiente',
  open,
);
console.log(
  'Continuidad observada al mismo precio o menor D+1/2/3/7',
  kept.join('/'),
);
for (const [h, n] of [...leaders].sort((a, b) => b[1] - a[1]).slice(0, 15))
  console.log('TOP ≥15%', n, h);
