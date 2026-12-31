import { createInterface } from 'node:readline';
import { since } from '../../src/modules/offers-manager/catalog/extraordinary.ts';
import { Market } from '../v65/motor.mjs';
import { shortlist, datesFor, Timeline } from '../v651/motor.mjs';
import { select, History } from '../v652/motor.mjs';
const [start, end] = process.argv.slice(2);
const market = new Market(),
  previous = new Timeline(),
  history = new History();
const emit = (k, x) => console.log(JSON.stringify([k, x]));
function evaluate(day, rows) {
  const { metrics, rejected } = market.evaluate(day, rows);
  const old = shortlist(metrics),
    current = select(metrics);
  if (old.size !== current.size) throw Error('Cambio de cobertura ' + day);
  for (const [k, x] of current) {
    const a = old.get(k);
    if (
      a?.id !== x.id ||
      a.price !== x.price ||
      a.position !== x.position ||
      (a.category !== x.category &&
        !(x.criterion && a.category === 'Oportunidad especial'))
    )
      throw Error('Diferencia inesperada ' + day + ' ' + k);
  }
  const before = previous.step(day, old, metrics);
  if (day >= start) datesFor(day, rows, current);
  const after = history.step(day, current, metrics);
  if (day < start) return;
  for (const x of metrics.values()) if (x.days>=3 && !x.betterBoard && x.minimum && 100*x.price<=103*x.minimum) emit("peer",[day,x.origin,x.destination,x.nights,x.board,x.code,x.price,x.transfers]);
  const index = new Map(
    before.filter((x) => old.has(x.key)).map((x) => [x.key, x]),
  );
  for (const x of after) {
    const a = index.get(x.key);
    emit('card', { ...x, oldCategory: a.category, oldEvent: a.event });
  }
  emit('day', {
    day,
    rows: rows.length,
    rejected: rejected.size,
    old: old.size,
    current: current.size,
  });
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
