import { createInterface } from 'node:readline';
import {
  cards,
  detect,
  rolling,
  addDay,
  since,
} from '../../src/modules/offers-manager/catalog/extraordinary.ts';
import { Market } from '../v65/motor.mjs';
import { shortlist, datesFor, Timeline } from './motor.mjs';
const [start, end] = process.argv.slice(2);
const market = new Market(),
  legacy = new Map(),
  timeline = new Timeline();
const emit = (k, x) => console.log(JSON.stringify([k, x]));
const price = (x) => x.price;
function evaluate(day, rows) {
  const baseline = rolling(legacy, day);
  const { metrics, selected, rejected } = market.evaluate(day, rows);
  const current = shortlist(metrics);
  if (day >= start) datesFor(day, rows, current);
  const events = timeline.step(day, current, metrics);
  if (day >= start) {
    const prev = cards(detect(baseline, day, rows, price, 15));
    const priorIds = new Set(
      prev.flatMap((x) => [x, ...x.alternatives].map((r) => r.id)),
    );
    const lastIds = new Set(selected.map((x) => x.id));
    for (const x of prev)
      emit('v64', {
        day,
        origin: x.origin,
        destination: x.airport,
        hotel: x.hotel,
        nights: x.nights,
        board: x.board,
        price: x.price,
        departure: x.departure,
        room: x.room,
        id: x.id,
      });
    for (const x of selected) emit('v65', x);
    for (const x of events) {
      if (!current.has(x.key)) {
        emit('salidas', x);
        continue;
      }
      emit('v651', { ...x, v64: priorIds.has(x.id), v65: lastIds.has(x.id) });
    }
    for (const x of metrics.values())
      emit('matriz', {
        ...x,
        v64: priorIds.has(x.id),
        v65: lastIds.has(x.id),
        category: current.get(x.key)?.category ?? '',
      });
    emit('diario', {
      day,
      rows: rows.length,
      rejected: rejected.size,
      v64: prev.length,
      v65: selected.length,
      v651: current.size,
      missing: timeline.active.size - current.size,
    });
  }
  const minima = new Map();
  addDay(minima, day, rows, price);
  legacy.set(day, minima);
}
const next = (d) =>
  new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10);
let cursor = since(start),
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
    evaluate(cursor, rows);
    rows = [];
    cursor = next(cursor);
  }
  rows.push(r);
}
if (!complete) throw Error('Copia incompleta');
while (cursor <= end) {
  evaluate(cursor, rows);
  rows = [];
  cursor = next(cursor);
}
emit('fin', { start, end });
