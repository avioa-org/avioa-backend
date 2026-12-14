import { flightTaxBase } from './hunter-flight-charges';
// Port of recovered pure source. Types added at the JSON boundary; no DOM/runtime execution.
const norm: any = (x: any) =>
  String(x ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const code: any = (x: any) =>
  String(x ?? '')
    .trim()
    .toUpperCase();
const day: any = (x: any) =>
  typeof x === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(x) &&
  Number.isFinite(Date.parse(x)) &&
  (new Date(x) as any).toISOString().slice(0, 10) === x;
const round: any = (x: any) => Math.round(x * 100) / 100;
function captureTime(raw: any): any {
  const s: any = String(raw ?? '').trim();
  if (day(s)) return Date.parse(s + 'T00:00:00-05:00');
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:?\d{2})$/.test(s))
    return Date.parse(s);
  return /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(s) &&
    day(s.slice(0, 10))
    ? Date.parse(s.slice(0, 10) + 'T00:00:00-05:00')
    : NaN;
}
function todayAt(now: any): any {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}
function distribution(r: any): any {
  try {
    return new URL(r.deeplink_hotel).searchParams.get('distribution');
  } catch {
    return null;
  }
}
function cohortKey(r: any): any {
  return JSON.stringify([
    code(r.hotel_code),
    code(r.origen),
    code(r.destino_vuelo),
    r.ida,
    r.regreso,
    Number(r.noches),
    norm(r.regimen),
    distribution(r),
    r.moneda,
  ]);
}
function cancelKey(r: any): any {
  return JSON.stringify([
    r.cancelacion_gratuita ?? null,
    r.cancelacion_gratis_hasta ?? null,
    norm(r.politica_cancelacion),
    norm(r.penalidad_cancelacion),
  ]);
}
function equivalentKey(r: any): any {
  return JSON.stringify([
    cohortKey(r),
    norm(r.habitacion),
    cancelKey(r),
    norm(r.proveedor_hotel),
  ]);
}
function comparablePrice(r: any): any {
  return round(
    Number(r.precio_paquete_persona) + round(flightTaxBase(r) * 0.18),
  );
}
function compare(a: any, b: any): any {
  return comparablePrice(a) - comparablePrice(b) || Number(b.id) - Number(a.id);
}
function freeNow(r: any, today: any): any {
  return (
    (r.cancelacion_gratuita === 1 || r.cancelacion_gratuita === true) &&
    day(r.cancelacion_gratis_hasta) &&
    r.cancelacion_gratis_hasta >= today
  );
}
function selectRows(
  rows: any,
  { now = Date.now(), includeHistory = true }: any = {},
): any {
  const today: any = todayAt(now),
    captures: any = new Map();
  for (const raw of rows) {
    const t: any = captureTime(raw.fecha_consulta),
      capture: any = String(raw.fecha_consulta).slice(0, 10);
    if (
      !(now >= t && now - t < 72 * 3600000) ||
      !day(capture) ||
      !day(raw.ida) ||
      !day(raw.regreso) ||
      raw.ida < today ||
      raw.regreso <= raw.ida ||
      !Number.isInteger(raw.noches) ||
      raw.noches < 1 ||
      raw.moneda !== 'COP' ||
      !Number.isSafeInteger(raw.id) ||
      raw.id < 1 ||
      !Number.isFinite(Number(raw.precio_paquete_persona)) ||
      Number(raw.precio_paquete_persona) <= 0 ||
      !Number.isFinite(Number(raw.precio_vuelo)) ||
      Number(raw.precio_vuelo) <= 0 ||
      !Number.isFinite(flightTaxBase(raw))
    )
      continue;
    if ((Date.parse(raw.regreso) - Date.parse(raw.ida)) / 86400000 < raw.noches)
      continue;
    const cohort: any = cohortKey(raw),
      key: any = JSON.stringify([cohort, capture]);
    if (!captures.has(key))
      captures.set(key, { cohort, capture, rates: new Map() });
    const rates: any = captures.get(key).rates,
      eq: any = equivalentKey(raw),
      old: any = rates.get(eq);
    if (!old || t > old.t || (t === old.t && compare(raw, old.raw) < 0))
      rates.set(eq, { raw, t });
  }
  const latest: any = new Map();
  for (const g of captures.values())
    if (!latest.has(g.cohort) || g.capture > latest.get(g.cohort))
      latest.set(g.cohort, g.capture);
  const all: any = [];
  for (const g of captures.values()) {
    const current: any = g.capture === latest.get(g.cohort);
    if (!includeHistory && !current) continue;
    const rates: any = [...g.rates.values()].map((x: any) => x.raw),
      far: any = (Date.parse(rates[0].ida) - Date.parse(today)) / 86400000 > 30;
    const free: any = rates.filter((r: any) => freeNow(r, today));
    const preferred: any = far && free.length ? free : rates;
    const winner: any = preferred.slice().sort(compare)[0];
    const criterion: any = far
      ? free.length
        ? 'prioriza_cancelacion_gratuita'
        : 'fallback_menor_precio'
      : 'menor_precio_hasta_30_dias';
    for (const r of rates) {
      const knownOccupancy: any = /^\d+-0$/.test(distribution(r) || '');
      all.push({
        ...r,
        _avioa_selection: {
          current,
          recommended: r === winner,
          criterion,
          capture: g.capture,
          recommended_source_id: winner.id,
          difference:
            r === winner || !knownOccupancy
              ? null
              : {
                  valor: round(comparablePrice(r) - comparablePrice(winner)),
                  moneda: 'COP',
                  unidad: 'por_persona',
                  cancelacion_equivalente: cancelKey(r) === cancelKey(winner),
                  registro_recomendado: winner.id,
                },
        },
      });
    }
  }
  all.sort(
    (a: any, b: any) =>
      Number(b._avioa_selection.current) - Number(a._avioa_selection.current) ||
      Number(b._avioa_selection.recommended) -
        Number(a._avioa_selection.recommended) ||
      compare(a, b),
  );
  return {
    all,
    current: all.filter((r: any) => r._avioa_selection.current),
    history: all.filter((r: any) => !r._avioa_selection.current),
  };
}
export { selectRows, captureTime, cohortKey, comparablePrice, todayAt, norm };
