// Internal signals only. A historical comparison is never a live quote.
export const DAYS = 60;
export const MIN_DAYS = 3;
export const DROP = 15;
type Row = Record<string, any>;
type Floor = {
  count: number;
  last: string;
  price: number;
  capture: string;
  departure: string;
};
export type History = Map<string, Floor>;
const clean = (x: unknown) =>
  String(x ?? '')
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ');
const norm = (x: unknown) => clean(x).toUpperCase();
const date = (x: string) =>
  /^\d{4}-\d\d-\d\d$/.test(x) &&
  Number.isFinite(Date.parse(x)) &&
  new Date(x).toISOString().slice(0, 10) === x;

export function since(day: string) {
  if (!date(day)) throw Error('Fecha de corte inválida');
  return new Date(Date.parse(day) - DAYS * 86400000).toISOString().slice(0, 10);
}

export function group(r: Row) {
  const parts = [
    r.origen,
    r.destino_vuelo,
    r.hotel_code,
    r.regimen,
    r.habitacion,
  ].map(norm);
  const cap = String(r.fecha_consulta).slice(0, 10);
  if (
    parts.some((x) => !x || /^(N\/A|SIN INFORMACION|DESCONOCIDO|-)$/.test(x)) ||
    r.moneda !== 'COP' ||
    !date(cap) ||
    !date(r.ida) ||
    !date(r.regreso) ||
    r.ida < cap ||
    !Number.isInteger(r.noches) ||
    r.noches < 1 ||
    Date.parse(r.regreso) - Date.parse(r.ida) < r.noches * 86400000 ||
    !Number.isSafeInteger(r.id) ||
    r.id <= 0
  )
    return '';
  try {
    const u = new URL(r.deeplink_hotel);
    if (
      u.protocol !== 'https:' ||
      u.hostname !== 'viajes.avioa.co' ||
      u.username ||
      u.password ||
      u.port ||
      u.searchParams.get('distribution') !== '2-0' ||
      norm(u.searchParams.get('hotelDestination')) !== 'HOTEL::' + parts[2]
    )
      return '';
  } catch {
    return '';
  }
  return JSON.stringify([...parts, r.noches, r.transfer ?? 'unknown']);
}

// Feed one capture day at a time in ascending order. Repeated fares never add days.
export function addDay(
  history: History,
  day: string,
  rows: Row[],
  price: (r: Row) => number,
) {
  for (const r of rows) {
    if (String(r.fecha_consulta).slice(0, 10) !== day) continue;
    const key = group(r);
    if (!key) continue;
    const p = Math.round(price(r));
    if (!Number.isSafeInteger(p) || p <= 0) continue;
    const old = history.get(key);
    if (old && old.last > day) throw Error('Histórico desordenado');
    if (!old)
      history.set(key, {
        count: 1,
        last: day,
        price: p,
        capture: day,
        departure: r.ida,
      });
    else {
      if (old.last !== day) {
        old.count++;
        old.last = day;
      }
      if (p < old.price) {
        old.price = p;
        old.capture = day;
        old.departure = r.ida;
      }
    }
  }
}

export function detect(
  history: History,
  day: string,
  rows: Row[],
  price: (r: Row) => number,
  threshold = DROP,
) {
  const first = since(day);
  const winners = new Map<string, { r: Row; p: number; floor: Floor }>();
  for (const r of rows) {
    if (String(r.fecha_consulta).slice(0, 10) !== day || r.ida <= day) continue;
    const key = group(r),
      floor = history.get(key);
    if (
      !floor ||
      floor.count < MIN_DAYS ||
      floor.last >= day ||
      floor.capture < first
    )
      continue;
    const p = Math.round(price(r));
    if (
      !Number.isSafeInteger(p) ||
      p <= 0 ||
      p * 100 > floor.price * (100 - threshold)
    )
      continue;
    const prev = winners.get(key);
    if (!prev || p < prev.p || (p === prev.p && r.id > prev.r.id))
      winners.set(key, { r, p, floor });
  }
  return [...winners.values()]
    .map(({ r, p, floor }) => ({
      id: r.id,
      code: norm(r.hotel_code),
      comparable: group(r),
      transfer: String(r.transfer ?? 'unknown'),
      fixedServices: r.fixedServices ?? null,
      taxPercent: r.taxPercent ?? null,
      key: [
        day,
        r.hotel_code,
        r.transfer,
        r.noches,
        r.origen,
        r.destino_vuelo,
        r.ida,
        r.regreso,
        r.regimen,
        r.habitacion,
        p,
      ].join('|'),
      hotel: clean(r.hotel_name) || String(r.hotel_code),
      origin: clean(r.origen),
      destination: clean(r.destino_hotel) || clean(r.destino_vuelo),
      airport: clean(r.destino_vuelo),
      room: clean(r.habitacion),
      board: clean(r.regimen),
      nights: r.noches,
      departure: r.ida,
      returnDate: r.regreso,
      price: p,
      previous: floor.price,
      savings: floor.price - p,
      drop: Math.round((10000 * (floor.price - p)) / floor.price) / 100,
      samples: floor.count,
      referenceDay: floor.capture,
      referenceDeparture: floor.departure,
      hotelUrl: r.deeplink_hotel,
      flightUrl: typeof r.link_vuelo === 'string' ? r.link_vuelo : '',
    }))
    .sort((a, b) => b.drop - a.drop || b.savings - a.savings || a.id - b.id);
}

type Signal = ReturnType<typeof detect>[number];
export function meets(x: Signal, threshold: number) {
  return x.savings * 100 >= threshold * x.previous;
}
export function inclusive(s: string) {
  return /^(TODO INCLUIDO|ALL INCLUSIVE|AI)(\b|$)/.test(
    norm(s).replace(/-/g, ' '),
  );
}
function qualify(x: Signal) {
  const confidence =
    x.samples >= 20 ? 'Alta' : x.samples >= 7 ? 'Media' : 'Baja';
  const level = meets(x, 25)
    ? 'Excepcional'
    : meets(x, 15)
      ? 'Extraordinaria'
      : 'Oportunidad';
  const warnings: string[] = [];
  if (confidence === 'Baja') warnings.push('Menos de 7 días comparables');
  if (
    /\b(ALL[ -]INCLUSIVE|TODO INCLUIDO)\b/i.test(x.hotel) &&
    !inclusive(x.board)
  )
    warnings.push(
      'El nombre sugiere todo incluido. Confirmar el régimen registrado',
    );
  return { ...x, confidence, level, warnings };
}
export function cards(signals: Signal[]) {
  const groups = new Map<string, ReturnType<typeof qualify>[]>();
  for (const x of signals) {
    const k = JSON.stringify([
      norm(x.origin),
      norm(x.airport),
      x.code,
      x.departure,
      x.returnDate,
      x.nights,
      norm(x.board),
      x.transfer,
    ]);
    const list = groups.get(k) ?? [];
    list.push(qualify(x));
    groups.set(k, list);
  }
  return [...groups.values()]
    .map((list) => {
      list.sort(
        (a, b) =>
          Number(!!a.warnings.length) - Number(!!b.warnings.length) ||
          b.savings / b.previous - a.savings / a.previous ||
          a.price - b.price ||
          a.key.localeCompare(b.key),
      );
      const [main, ...alternatives] = list;
      return {
        ...main,
        alternatives,
        priority: list.some((v) => meets(v, 15)),
        attention: list.some((v) => v.warnings.length > 0),
        key:
          main.key.slice(0, 11) + JSON.stringify(list.map((r) => r.key).sort()),
      };
    })
    .sort(
      (a, b) =>
        Number(!!a.warnings.length) - Number(!!b.warnings.length) ||
        b.drop - a.drop ||
        b.savings - a.savings,
    );
}
export function rolling(days: Map<string, History>, day: string) {
  const start = since(day),
    history: History = new Map();
  for (const [d, groups] of days) {
    if (d < start) {
      days.delete(d);
      continue;
    }
    if (d >= day) continue;
    for (const [k, v] of groups) {
      const old = history.get(k);
      if (!old) history.set(k, { ...v });
      else {
        old.count++;
        if (old.last < d) old.last = d;
        if (old.price > v.price) {
          old.price = v.price;
          old.capture = d;
          old.departure = v.departure;
        }
      }
    }
  }
  return history;
}

// Only the minimum for each exact product, never the prices for a different board.
export function withFloors(
  items: ReturnType<typeof cards>,
  history: History,
  day: string,
) {
  const from = since(day);
  const index = new Map<
    string,
    Array<{
      room: string;
      board: string;
      previous: number;
      samples: number;
      referenceDay: string;
      referenceDeparture: string;
    }>
  >();
  for (const [key, f] of history) {
    if (
      f.count < MIN_DAYS ||
      f.last >= day ||
      f.capture < from ||
      f.capture > f.last
    )
      continue;
    const [o, d, h, board, room, nights, transfer] = JSON.parse(key);
    const scope = JSON.stringify([o, d, h, nights, transfer]);
    const list = index.get(scope) ?? [];
    list.push({
      room,
      board,
      previous: f.price,
      samples: f.count,
      referenceDay: f.capture,
      referenceDeparture: f.departure,
    });
    index.set(scope, list);
  }
  return items.map((c) => ({
    ...c,
    floors:
      index.get(
        JSON.stringify([
          norm(c.origin),
          norm(c.airport),
          c.code,
          c.nights,
          c.transfer,
        ]),
      ) ?? [],
  }));
}
