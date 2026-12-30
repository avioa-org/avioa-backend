import { categories as C, classify } from '../v651/motor.mjs';

export function rule(x) {
  if (x.days < 3 || !x.minimum || !x.median || x.betterBoard) return '';
  const a = 100 * x.price <= 95 * x.minimum;
  const b = 100 * x.price <= 96 * x.minimum && 100 * x.price <= 90 * x.median;
  return a && b ? 'A+B' : a ? 'A' : b ? 'B' : '';
}

export function select(metrics) {
  const result = new Map(),
    positions = new Map();
  const sorted = [...metrics.values()].sort(
    (a, b) =>
      a.price - b.price ||
      Number(a.transfers !== 'Incluidos') -
        Number(b.transfers !== 'Incluidos') ||
      a.key.localeCompare(b.key),
  );
  for (const x of sorted) {
    const group = x.key.slice(0, x.key.lastIndexOf('|'));
    let position = null;
    if (x.days >= 3 && !x.betterBoard && 100 * x.price <= 103 * x.minimum) {
      position = (positions.get(group) || 0) + 1;
      positions.set(group, position);
    }
    const criterion = rule(x);
    const category = criterion ? C[0] : classify(x, position);
    if (!category) continue;
    result.set(x.key, {
      ...x,
      position,
      criterion,
      category,
      pair: Math.round(2 * (x.median - x.price)),
      floorDiscount: Math.round(10000 * (1 - x.price / x.minimum)) / 100,
      review: !!criterion || x.days < 7 || !!x.warnings,
      status: criterion
        ? 'Oculta hasta revalidar'
        : x.days < 7 || x.warnings
          ? 'Revisión pendiente'
          : 'Captura histórica',
    });
  }
  return result;
}

// Two consecutive observed misses are the daily proxy for 48 hours.
// Missing snapshots do not establish that a hotel fell out of range.
export class History {
  memory = new Map();
  step(day, cards, observed) {
    const result = [];
    for (const [key, s] of this.memory) {
      if (cards.has(key)) continue;
      if (observed.has(key)) s.misses++;
      else if (s.misses < 2) s.misses = 0;
    }
    for (const x of cards.values()) {
      const old = this.memory.get(x.key);
      const improved = old && 100 * x.price <= 98 * old.anchor;
      const event = !old
        ? 'Nueva'
        : improved
          ? 'Mejora ≥2%'
          : old.misses >= 2
            ? 'Reaparece'
            : 'Continúa';
      const anchor = event === 'Continúa' ? old.anchor : x.price;
      result.push({
        ...x,
        event,
        anchor,
        lastSeen: old?.day ?? '',
        misses: old?.misses ?? 0,
      });
      this.memory.set(x.key, { day, anchor, misses: 0 });
    }
    return result;
  }
}
