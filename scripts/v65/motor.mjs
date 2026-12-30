import {
  group,
  since,
} from '../../src/modules/offers-manager/catalog/extraordinary.ts';
const norm = (x) =>
  String(x ?? '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[-_\s]+/g, ' ');
const aliases = [
  [
    'SOLO HABITACION',
    'SOLO ALOJAMIENTO',
    'SIN ALIMENTACION',
    'ROOM ONLY',
    'RO',
  ],
  [
    'DESAYUNO',
    'DESAYUNOS',
    'CON DESAYUNO',
    'DESAYUNO INCLUIDO',
    'ALOJAMIENTO Y DESAYUNO',
    'BED AND BREAKFAST',
    'BB',
  ],
  ['MEDIA PENSION', 'HALF BOARD', 'HB'],
  ['PENSION COMPLETA', 'FULL BOARD', 'FB'],
  ['TODO INCLUIDO', 'ALL INCLUSIVE', 'AI'],
];
export function meal(x) {
  const k = norm(x);
  return aliases.findIndex((a) => a.includes(k));
}
const split = (map, k, v) => {
  if (!map.has(k)) map.set(k, []);
  map.get(k).push(v);
};
const sort = (a) => [...a].sort((x, y) => x - y);
function stats(a) {
  const b = sort(a),
    n = b.length;
  return {
    n,
    min: b[0] ?? null,
    median: n ? (b[(n - 1) >> 1] + b[n >> 1]) / 2 : null,
    p05: b[Math.ceil(n * 0.05) - 1] ?? null,
  };
}
const pct = (p, m) => (m ? Math.round((1 - p / m) * 10000) / 100 : null);
function quality(r) {
  // Explicit room tier is used ONLY to break an exact price tie.
  const room = norm(r.habitacion);
  if (/\b(SUPERIOR|UPGRADE)\b/.test(room)) return 2;
  if (/\b(ESTANDAR|STANDARD|BASICA|ECONOMY)\b/.test(room)) return 0;
  return 1;
}
function cheaper(a, b) {
  return (
    a.price - b.price ||
    Number(b.transfer === 'with') - Number(a.transfer === 'with') ||
    quality(b) - quality(a) ||
    a.ida.localeCompare(b.ida) ||
    a.id - b.id
  );
}
export function classify(p, h, d) {
  if (h.n < 3 || d.days < 3) return 'Histórico insuficiente';
  if (p < h.min && 100 * p <= 90 * h.median) return 'Récord histórico';
  if (100 * p <= 105 * h.min && 100 * p <= 85 * h.median)
    return 'Extraordinaria';
  if (p <= d.p05 && 100 * p <= 85 * d.median)
    return 'Extraordinaria del destino';
  return 'Fuera de umbrales';
}
export function pick(day, rows) {
  const best = new Map(),
    months = new Map(),
    rejected = new Map(),
    valid = new Map();
  for (const r of rows) {
    const rank = meal(r.regimen);
    if (
      !group(r) ||
      r.fecha_consulta.slice(0, 10) !== day ||
      r.ida <= day ||
      !Number.isSafeInteger(r.price) ||
      r.price <= 0 ||
      !['with', 'without'].includes(r.transfer) ||
      !Number.isSafeInteger(r.cost) ||
      r.cost < 0 ||
      r.cost >= r.price ||
      (r.transfer === 'without' && r.cost !== 0)
    ) {
      rejected.set(r.id, 'Datos incompletos');
      continue;
    }
    if (rank < 0) {
      rejected.set(r.id, 'Régimen sin homologar');
      continue;
    }
    const route = [norm(r.origen), norm(r.destino_vuelo), r.noches].join('|');
    const hotel = String(r.hotel_code).trim().toUpperCase(),
      board = aliases[rank][0];
    const dst = route + '|' + board,
      key = dst + '|' + hotel,
      family = route + '|' + hotel;
    const x = {
      ...r,
      key,
      dst,
      family,
      board,
      rank,
      hotel,
      net: r.price - r.cost,
      month: r.ida.slice(5, 7),
    };
    valid.set(x.id, x);
    for (const [m, k] of [
      [best, key],
      [months, key + '|' + x.month],
    ])
      if (!m.has(k) || cheaper(x, m.get(k)) < 0) m.set(k, x);
  }
  return { best, months, rejected, valid };
}
export class Market {
  days = new Map();
  evaluate(day, rows) {
    const start = since(day);
    const { best, months, valid, rejected } = pick(day, rows);
    const history = new Map(),
      byMonth = new Map(),
      dest = new Map(),
      peers = new Map(),
      families = new Map(),
      recent = new Map();
    for (const [d, past] of this.days) {
      if (d < start) {
        this.days.delete(d);
        continue;
      }
      if (d >= day) throw Error('Día repetido o desordenado');
      for (const x of past.best) {
        split(history, x.key, x);
        split(dest, x.dst, x);
        if (Date.parse(day) - Date.parse(d) <= 7 * 86400000)
          split(recent, x.family, x);
      }
      for (const [k, value] of past.months) split(byMonth, k, value);
    }
    for (const x of best.values()) {
      split(peers, x.dst, x);
      split(families, x.family, x);
    }
    const metrics = new Map(),
      decisions = new Map(),
      selected = [];
    for (const [key, x] of best) {
      const past = history.get(key) || [],
        all = dest.get(x.dst) || [];
      const h = stats(past.map((v) => v.net + x.cost));
      const d = stats(all.map((v) => v.net + x.cost));
      d.days = new Set(all.map((v) => v.day)).size;
      const comp = (peers.get(x.dst) || []).filter((v) => v.hotel !== x.hotel);
      const historicPeers = new Set(
        all.filter((v) => v.hotel !== x.hotel).map((v) => v.hotel),
      );
      const ceiling =
        comp.length >= 3
          ? stats(comp.map((v) => v.price)).median
          : historicPeers.size >= 3
            ? stats(
                all
                  .filter((v) => v.hotel !== x.hotel)
                  .map((v) => v.net + x.cost),
              ).median
            : null;
      const better = (families.get(x.family) || [])
        .filter(
          (v) =>
            v.rank > x.rank &&
            v.price <= x.price &&
            (x.transfer !== 'with' || v.transfer === 'with'),
        )
        .sort(cheaper)[0];
      const prior = (recent.get(x.family) || [])
        .filter(
          (v) =>
            v.rank > x.rank &&
            v.price <= x.price &&
            (x.transfer !== 'with' || v.transfer === 'with'),
        )
        .sort((a, b) => a.price - b.price)[0];
      const seasonal = stats(
        (byMonth.get(key + '|' + x.month) || []).map((n) => n + x.cost),
      );
      const opportunity = classify(x.price, h, d);
      let reason = opportunity;
      if (better) reason = 'Régimen superior igual o más barato en el corte';
      else if (ceiling !== null && x.price > ceiling)
        reason = 'Supera techo de competencia';
      else if (
        opportunity === 'Extraordinaria del destino' &&
        historicPeers.size < 2
      )
        reason = 'Destino sin suficientes hoteles';
      const accepted = [
        'Récord histórico',
        'Extraordinaria',
        'Extraordinaria del destino',
      ].includes(reason);
      const warnings = [];
      if (opportunity === 'Extraordinaria del destino' && x.price >= h.median)
        warnings.push('Económica para el destino pero habitual en el hotel');
      if (h.n < 7) warnings.push('Menos de siete días comparables');
      if (!ceiling) warnings.push('Sin tres competidores');
      if (x.transfer === 'without') warnings.push('No incluye traslados');
      if (prior)
        warnings.push(
          'Revisar régimen superior observado en los últimos 7 días',
        );
      if (x.rank < 4 && /ALL INCLUSIVE|TODO INCLUIDO/.test(norm(x.hotel_name)))
        warnings.push('Verificar régimen registrado');
      const summary = {
        day,
        key,
        id: x.id,
        origin: x.origen,
        destination: x.destino_vuelo,
        hotel: x.hotel_name,
        code: x.hotel,
        nights: x.noches,
        board: x.board,
        room: x.habitacion,
        departure: x.ida,
        returnDate: x.regreso,
        price: x.price,
        transfers: x.transfer === 'with' ? 'Incluidos' : 'No incluye traslados',
        transferCost: x.cost,
        days: h.n,
        minimum: h.min,
        median: h.median,
        discount: pct(x.price, h.median),
        destinationDays: d.days,
        destinationMin: d.min,
        destinationMedian: d.median,
        p05: d.p05,
        destinationDiscount: pct(x.price, d.median),
        competitors: comp.length,
        ceiling,
        ceilingSource:
          comp.length >= 3 ? 'Corte' : ceiling ? 'Histórico' : 'Sin referencia',
        month: x.month,
        monthDays: seasonal.n,
        monthMedian: seasonal.median,
        betterBoard: better?.board,
        betterPrice: better?.price,
        priorBetterDay: prior?.day,
        priorBetterPrice: prior?.price,
        opportunity,
        reason,
        accepted,
        warnings: warnings.join(' · '),
      };
      metrics.set(key, summary);
      decisions.set(x.id, summary);
      if (accepted) selected.push(summary);
    }
    for (const [id, x] of valid)
      if (!decisions.has(id)) {
        const win = metrics.get(x.key);
        decisions.set(id, {
          ...win,
          id,
          accepted: false,
          reason:
            win.price < x.price
              ? 'Hay una habitación o fecha más económica'
              : 'Empate resuelto por condiciones o fecha',
          winner: win.id,
        });
      }
    for (const [id, reason] of rejected)
      decisions.set(id, { id, reason, accepted: false });
    // Keep only compact daily minima, never the full history of raw fares.
    this.days.set(day, {
      best: Array.from(best.values(), (x) => ({
        day,
        key: x.key,
        dst: x.dst,
        hotel: x.hotel,
        net: x.net,
        family: x.family,
        rank: x.rank,
        price: x.price,
        transfer: x.transfer,
      })),
      months: Array.from(months, ([k, x]) => [k, x.net]),
    });
    selected.sort((a, b) => a.price - b.price || b.discount - a.discount);
    return { selected, decisions, metrics, rejected };
  }
}
