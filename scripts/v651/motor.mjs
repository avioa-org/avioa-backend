import { pick } from '../v65/motor.mjs';
export const categories = [
  'Extraordinaria',
  'Oportunidad especial',
  'Mejor precio del destino',
];
const order = (a, b) =>
  a.price - b.price ||
  Number(a.transfers !== 'Incluidos') - Number(b.transfers !== 'Incluidos') ||
  a.key.localeCompare(b.key);
export function classify(x, position) {
  if (x.days < 3 || !x.minimum || !x.median || x.betterBoard) return null;
  if (100 * x.price <= 85 * x.minimum) return categories[0];
  if (100 * x.price > 103 * x.minimum) return null;
  if (100 * x.price <= 95 * x.median) return categories[1];
  return position >= 1 && position <= 3 ? categories[2] : null;
}
export function shortlist(metrics) {
  const positions = new Map(),
    result = new Map();
  for (const x of [...metrics.values()].sort(order)) {
    const route = x.key.slice(0, x.key.lastIndexOf('|'));
    let position = 0;
    if (x.days >= 3 && !x.betterBoard && 100 * x.price <= 103 * x.minimum) {
      position = (positions.get(route) || 0) + 1;
      positions.set(route, position);
    }
    const category = classify(x, position);
    if (category)
      result.set(x.key, {
        ...x,
        position: position || null,
        category,
        savings: Math.round(x.median - x.price),
        floorDiscount: Math.round((1 - x.price / x.minimum) * 10000) / 100,
        review: x.days < 7 || !!x.warnings,
      });
  }
  return result;
}
export class Timeline {
  active = new Map();
  seen = new Set();
  step(day, cards, observed) {
    const events = [];
    for (const [key, old] of this.active) {
      if (cards.has(key)) continue;
      if (observed.has(key) || old.departure <= day) {
        events.push({
          ...old,
          day,
          event: observed.has(key) ? 'Fuera de criterio' : 'Salida vencida',
          lastSeen: old.day,
        });
        this.active.delete(key);
      }
    }
    for (const x of cards.values()) {
      const old = this.active.get(x.key);
      let event = old
        ? 'Continúa'
        : this.seen.has(x.key)
          ? 'Reaparece'
          : 'Nueva';
      if (old && x.price * 100 <= old.anchor * 98) event = 'Mejora ≥2%';
      const record = {
        ...x,
        event,
        lastSeen: old?.day ?? '',
        anchor: event === 'Continúa' ? old.anchor : x.price,
      };
      this.active.set(x.key, record);
      this.seen.add(x.key);
      events.push(record);
    }
    return events;
  }
}
export function datesFor(day, rows, cards) {
  const dates = new Map();
  for (const x of pick(day, rows).valid.values()) {
    const c = cards.get(x.key);
    if (
      !c ||
      c.price !== x.price ||
      c.transfers !==
        (x.transfer === 'with' ? 'Incluidos' : 'No incluye traslados') ||
      c.transferCost !== x.cost
    )
      continue;
    const k = JSON.stringify([x.key, x.ida, x.regreso]);
    if (!dates.has(k)) dates.set(k, []);
    dates.get(k).push(x);
  }
  for (const values of dates.values()) {
    const x = pick(day, values).best.values().next().value;
    const c = cards.get(x.key);
    (c.dates ??= []).push({
      departure: x.ida,
      returnDate: x.regreso,
      room: x.habitacion,
      id: x.id,
    });
  }
  for (const x of cards.values()) {
    if (!x.dates?.some((d) => d.id === x.id))
      throw Error('Falta fecha principal');
    x.dates.sort((a, b) => a.departure.localeCompare(b.departure));
  }
}
