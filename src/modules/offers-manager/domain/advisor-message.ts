import { isProductBulletin, productBulletinMessage } from './product-bulletin';
import { createHash } from 'node:crypto';
import { build } from '../../offers-query/domain/query-engine';
import { formatOfferMessage, mealName, productCleanMessage } from './offer-message';
import { commercialOfferTitle } from './offer-titles';
import { promotionUsesChildFields } from './promotion-conditions';

/** Customer copy for the employee portal. Public API messages and saved offers stay unchanged. */
type Row = {
  id: string;
  fecha_salida?: string | null;
  fecha_regreso?: string | null;
  fecha_parcial?: { salida: string; regreso: string; anio?: number | null; anio_regreso?: number | null } | null;
  texto_fecha?: string | null;
  dias: number | null;
  noches: number | null;
  hotel: { nombre: string | null };
  habitacion?: string | null;
  regimen?: string | null;
  variante?: { nombre: string | null; detalle: string | null };
  precio: { valor: number; moneda: string; unidad: string; ocupacion_base: number | null };
  promociones?: { titulo: string; detalle: string | null }[];
  promotionRecords?: any[];
};
const text = (v: unknown): string => typeof v === 'string' ? v.trim() : '';
const norm = (v: unknown) => text(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const unique = (xs: string[]) => [...new Set(xs.filter(Boolean))];
const months = ['', 'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const shortMonths = ['', 'ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
const originName = (o: any) => ({ MDE: 'Medellín', BOG: 'Bogotá', CLO: 'Cali' })[o.origin] || text(o.origin);
const unit = (r: Row) => ({ por_persona: 'por persona', por_pareja: 'por pareja', por_paquete: 'por paquete' })[r.precio.unidad] || r.precio.unidad;
const priceKey = (r: Row) => JSON.stringify([r.precio.moneda, r.precio.unidad, r.precio.ocupacion_base]);
function money(value: number, currency = 'COP') {
  const amount = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 }).format(value);
  return currency === 'COP' ? '$' + amount.replace(/\.(?=\d{3}\.\d{3})/, "'") + ' COP' : amount + ' ' + currency;
}
function strip(value: string) {
  return value.replace(/^[\s*•:;\-–—\u200b\ufe0f\p{Extended_Pictographic}]+|[\s*]+$/gu, '').trim();
}
function cleanPublic(value: string) {
  return productCleanMessage(value).split('\n').filter((line: string) => !/confirmar condiciones de la promoci[oó]n antes de aprobar|vista interna|simulaci[oó]n interna/i.test(line)).join('\n').replace(/\*/g, '').trim();
}
function dateParts(r: Row) {
  if (r.fecha_salida && r.fecha_regreso) {
    const a = r.fecha_salida.split('-').map(Number), b = r.fecha_regreso.split('-').map(Number);
    return { d: a[2], m: a[1], y: a[0], ed: b[2], em: b[1], ey: b[0] };
  }
  if (r.fecha_parcial) {
    const a = r.fecha_parcial.salida.split('/').map(Number), b = r.fecha_parcial.regreso.split('/').map(Number);
    if (a[0] && a[1] && b[0] && b[1]) return { d: a[0], m: a[1], y: r.fecha_parcial.anio || 0, ed: b[0], em: b[1], ey: r.fecha_parcial.anio_regreso || r.fecha_parcial.anio || 0 };
  }
  return null;
}
function range(r: Row) {
  const p = dateParts(r);
  if (!p) return text(r.texto_fecha) || 'Fechas por confirmar';
  return `${p.d}-${p.ed}${p.m !== p.em || p.y !== p.ey ? ' ' + shortMonths[p.em] : ''}${p.y !== p.ey && p.ey ? ' ' + p.ey : ''}`;
}
function monthLines(rows: readonly Row[]) {
  const sorted = [...rows].sort((a, b) => String(a.fecha_salida || a.texto_fecha).localeCompare(String(b.fecha_salida || b.texto_fecha)));
  const groups = new Map<string, string[]>();
  for (const r of sorted) {
    const p = dateParts(r), key = p ? months[p.m] + (p.y ? ' ' + p.y : ' (año por confirmar)') : 'Fechas por confirmar';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(range(r));
  }
  return [...groups].map(([m, dates]) => m + ' ' + unique(dates).join(' • '));
}
function duration(r: Row, o?: any) {
  // Advertised travel days can include nights in flight; do not force nights + 1.
  const headings = o ? [text(o.title).split('\n')[0], ...publicSources(o).map(s => s.split('\n')[0])] : [];
  const declared = headings.map(s => norm(s).match(/(\d+)\s*dias?\D+(\d+)\s*noches?/)).find(m => m && Number(m[2]) === r.noches);
  const days = declared ? Number(declared[1]) : r.dias;
  return [days ? `${days} días ☀️` : '', r.noches ? `${r.noches} noches 🌙` : ''].filter(Boolean).join(' ');
}
function sameRate(r: Row) {
  // Never group a cheaper tariff with another room, promotion, meal, basis or duration.
  return JSON.stringify([r.dias, r.noches, r.hotel, r.habitacion, r.regimen, r.variante, r.precio, r.promociones, r.promotionRecords]);
}
function baseTitle(o: any) {
  return commercialOfferTitle(o).replace(/\s*\(Respuesta principal para este destino\)/gi, '').split('\n')[0]
    .replace(/\s+\d+\s*d[ií]as?\b[\s\S]*$/i, '').replace(/\s+desde\s+(?:Medell[ií]n|Bogot[aá]|Cali)\s*$/i, '').trim();
}
function publicSources(o: any): string[] {
  // Only commercial fields, never payment instructions, assembly costs, private notes or source cells.
  return unique([o.workbookSourceText, o.sourceText, o.importedCommercialMessage, o.commercialMessage].map(text));
}
function routeInformation(o: any) {
  const result: string[] = [];
  const direct = (x: any) => Array.isArray(x) ? x.map(text).filter(Boolean).join(' • ') : text(x);
  let countries = direct(o.countries), cities = direct(o.cities);
  const itineraries = Array.isArray(o.itinerary) ? o.itinerary.map(text).filter(Boolean) : [];
  for (const source of publicSources(o)) {
    const lines = source.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = strip(lines[i]);
      const country = line.match(/^Pa[ií]ses(?:\s+que\s+visita)?\s*:\s*(.*)$/i);
      const city = line.match(/^(?:Ciudades(?:\s+que\s+visita)?|Visita)\s*:\s*(.*)$/i);
      if (!countries && country) countries = country[1];
      if (!cities && city) {
        cities = city[1];
        for (let j = i + 1; !cities && j < lines.length; j++) {
          const next = strip(lines[j]);
          if (!next) continue;
          if (!/^(?:El plan incluye|No incluye|Tarifa|Fechas|Importante)/i.test(next)) cities = next;
          break;
        }
      }
    }
  }
  if (countries) result.push('🌍 Países: ' + countries);
  if (cities) result.push('Ciudades que visita:\n' + cities);
  else if (itineraries.filter(x => !/https?:\/\//.test(x)).length) result.push('Recorrido:\n' + itineraries.filter(x => !/https?:\/\//.test(x)).join('\n'));
  return result;
}
function itineraryLinks(o: any) {
  const candidates = [...(Array.isArray(o.itinerary) ? o.itinerary.map(text) : []), ...publicSources(o).flatMap(s => s.split('\n').filter(l => /documento|itinerario|d[ií]a a d[ií]a/i.test(l)))];
  const urls = unique(candidates.flatMap(line => line.match(/https?:\/\/[^\s<>"\])]+/g) || []).map(url => url.replace(/[*.。,;]+$/, '')));
  return urls.map(url => '📄 Itinerario del viaje: ' + url);
}
function serviceIcon(value: string) {
  const n = norm(value);
  if (/tiquete|vuelo|pasaje/.test(n)) return '✈️';
  if (/alojamiento|hotel/.test(n) && !/seguro/.test(n)) return '🏨';
  if (/snack/.test(n)) return '🌭';
  if (/bar abierto|bebida/.test(n)) return '🍻';
  if (/alimentacion|desayun|pension|comida/.test(n)) return '🍽️';
  if (/traslado/.test(n)) return '🚐';
  if (/asistencia|medic/.test(n)) return '🩺';
  if (/equipaje|maleta/.test(n)) return '💼';
  if (/audioguia/.test(n)) return '🎧';
  if (/guia/.test(n)) return '🗣️';
  if (/e sim|esim/.test(n)) return '📶';
  return '✅';
}
function services(o: any) {
  const lines: string[] = [];
  const includes = (o.includes || []).map((s: any) => cleanPublic(typeof s === 'string' ? s : text(s?.text))).filter(Boolean);
  if (includes.length) lines.push('El plan incluye:\n' + unique(includes).map((s: string) => serviceIcon(s) + ' ' + s).join(' '));
  const excludes = (o.excludes || []).map((s: any) => cleanPublic(typeof s === 'string' ? s : text(s?.text))).filter(Boolean);
  if (excludes.length) lines.push('No incluye:\n' + unique(excludes).join(' • '));
  const charges = (o.charges || []).filter((c: any) => !c.included).map((c: any) => {
    const name = cleanPublic(text(c.name));
    if (!name) return '';
    const amount = c.amount == null ? 'valor por confirmar' : money(Number(c.amount), c.currency || 'COP');
    const units = { POR_NOCHE: ' por noche', PERSONA_NOCHE: ' por persona/noche', POR_PERSONA: ' por persona', POR_PAREJA: ' por pareja', POR_PAQUETE: ' por paquete' };
    const note = cleanPublic(text(c.note)).replace(/(?:Confirmar aplicaci[oó]n y unidad\.\s*)?Fuente:[\s\S]*$/i, '').trim();
    if (!note && !units[c.unit] && c.amount != null && excludes.some((e: string) => norm(e) === norm(name)) && norm(name).includes(String(c.amount)) && norm(name).includes(norm(c.currency))) return '';
    return `${name}: ${amount}${units[c.unit] || ''}${note ? ' — ' + note : ''}`;
  }).filter(Boolean);
  if (charges.length) lines.push('Cargos adicionales no incluidos:\n' + unique(charges).join(' • '));
  return lines;
}
function promotionText(o: any, r: Row) {
  const applicable = r.promotionRecords ? r.promotionRecords.map(q => ({ titulo: q.title, detalle: q.notes, original: q })) : (r.promociones || []).map(q => ({ ...q, original: null }));
  return unique(applicable.map(p => {
    const title = cleanPublic(p.titulo), parts = [title];
    const original = p.original;
    if (typeof original?.minAdults === 'number' && Number.isFinite(original.minAdults) && original.minAdults > 0) parts.push(`Requiere mínimo ${original.minAdults} adultos`);
    if (original && promotionUsesChildFields(original)) {
      if (typeof original.maxChildren === 'number' && Number.isFinite(original.maxChildren) && original.maxChildren > 0 && !/\b\d+\s+ni[nñ]os?/i.test(title)) parts.push(`Hasta ${original.maxChildren} niños`);
      if (typeof original.maxAge === 'number' && Number.isFinite(original.maxAge) && original.maxAge > 0 && !/\b\d+\s+a[nñ]os?/i.test(title)) parts.push(`Hasta ${original.maxAge} años`);
      if (typeof original.childFlightFrom === 'number' && Number.isFinite(original.childFlightFrom) && original.childFlightFrom >= 0) parts.push('Vuelo de niño desde ' + (original.childFlightCurrency ? money(original.childFlightFrom, original.childFlightCurrency) : new Intl.NumberFormat('es-CO').format(original.childFlightFrom) + ' (moneda por confirmar)'));
    }
    const note = cleanPublic(text(p.detalle));
    if (note && norm(note) !== norm(title)) parts.push(note);
    return unique(parts.filter(Boolean)).join(' — ');
  }));
}
function rateLines(o: any, r: Row) {
  const hotel = text(r.hotel.nombre) || 'Alojamiento según el plan', name = text(r.variante?.nombre), notes = cleanPublic(text(r.variante?.detalle));
  const promotion = promotionText(o, r);
  const alias = (o.variants || []).some((v: any) => norm(v.name) === norm(name) && norm(v.hotel) === norm(name));
  const mode = name && norm(name) !== norm(hotel) && !alias ? ' · ' + name : '';
  const line = `🏨 ${hotel}${mode} desde ${money(r.precio.valor, r.precio.moneda)} ${unit(r)}`;
  const details: string[] = [];
  const occ = r.precio.ocupacion_base;
  if (occ != null && occ !== 2) details.push(`Acomodación para ${occ} personas`);
  if (r.habitacion) details.push('Habitación: ' + r.habitacion);
  const declared = norm((o.includes || []).map((x: any) => typeof x === 'string' ? x : text(x?.text)).join(' '));
  const mealDeclared = ({
    ALIMENTACION_COMPLETA_SNACKS_BAR: /alimentacion completa/.test(declared) && /snacks?/.test(declared) && /bar abierto/.test(declared),
    ALIMENTACION_COMPLETA: /alimentacion completa/.test(declared),
    DESAYUNO: /desayuno/.test(declared),
    TODO_INCLUIDO: /todo incluido/.test(declared),
  })[r.regimen || ''];
  if (!mealDeclared && r.regimen && !['SEGUN_PLAN', 'POR_CONFIRMAR', 'NO_INDICADO'].includes(r.regimen)) details.push('🍽️ ' + mealName(r.regimen));
  if (notes && !promotion.some(p => norm(p).includes(norm(notes)))) details.push(notes);
  details.push(...promotion.map(p => '🎁 ' + p));
  return [line, ...details.map(s => '   ' + s)];
}
function footer(o: any, rows: readonly Row[]) {
  const lines: string[] = [];
  const bases = unique(rows.map(r => priceKey(r)));
  const explicitBasis = (o.conditions || []).some((c: any) => /valor(?:es)? por persona.*acomodaci[oó]n doble/i.test(typeof c === 'string' ? c : text(c.text)));
  if (bases.length === 1 && explicitBasis && rows[0].precio.unidad === 'por_persona' && rows[0].precio.ocupacion_base === 2) { /* Existing commercial condition below is authoritative. */ }
  else if (bases.length === 1) {
    lines.push(`*Valores ${unit(rows[0])}${rows[0].precio.ocupacion_base === 2 ? ' en acomodación doble' : rows[0].precio.ocupacion_base ? ' para ocupación de ' + rows[0].precio.ocupacion_base + ' personas' : ''}, sujetos a cambios por disponibilidad.`);
  } else lines.push('*Cada tarifa conserva su moneda, unidad y ocupación indicadas. Sujeta a disponibilidad.');
  for (const c of o.conditions || []) {
    const s = cleanPublic(typeof c === 'string' ? c : text(c.text));
    if (s && !lines.some(l => norm(l) === norm(s))) lines.push(s);
  }
  const note = cleanPublic(text(o.publicNote));
  if (note && !lines.some(l => norm(l) === norm(note))) lines.push(note);
  for (const source of publicSources(o)) {
    const extra = source.split('\n').find(l => /Si prefieres vuelos con m[aá]s servicios/i.test(l));
    if (extra) { lines.push(extra.replace(/^\s*\*/, '').trim()); break; }
  }
  return unique([...lines, ...itineraryLinks(o)]);
}
function monthlyRates(o: any, rows: readonly Row[]) {
  const byDate = new Map<string, { sample: Row; rates: Map<string, Row> }>();
  for (const r of rows) {
    const key = JSON.stringify([r.fecha_salida, r.fecha_regreso, r.fecha_parcial, r.texto_fecha, r.dias, r.noches]);
    if (!byDate.has(key)) byDate.set(key, { sample: r, rates: new Map() });
    byDate.get(key)!.rates.set(sameRate(r), r);
  }
  const blocks = new Map<string, { dates: Row[]; rates: Row[] }>();
  for (const { sample, rates } of byDate.values()) {
    const matrix = [...rates.keys()].sort().join('|'), p = dateParts(sample);
    // Year always belongs to the group. December and January never inherit each other's year.
    const key = JSON.stringify([sample.dias, sample.noches, p?.y, matrix]);
    if (!blocks.has(key)) blocks.set(key, { dates: [], rates: [...rates.values()] });
    blocks.get(key)!.dates.push(sample);
  }
  const monthUse = new Map<string, number>();
  for (const b of blocks.values()) for (const m of unique(b.dates.map(r => { const p = dateParts(r); return p ? p.y + '-' + p.m : r.texto_fecha || '?'; }))) monthUse.set(m, (monthUse.get(m) || 0) + 1);
  return [...blocks.values()].sort((a, b) => String(a.dates[0].fecha_salida || '').localeCompare(String(b.dates[0].fecha_salida || ''))).flatMap(b => {
    const monthKeys = unique(b.dates.map(r => { const p = dateParts(r); return p ? p.y + '-' + p.m : r.texto_fecha || '?'; }));
    const dated = b.dates.map(dateParts).filter((p): p is NonNullable<ReturnType<typeof dateParts>> => !!p);
    const sorted = [...new Map(dated.map(p => [p.y + '-' + p.m, p])).values()].sort((a,b) => a.y-b.y || a.m-b.m);
    const header = sorted.length ? sorted.map(p => months[p.m]).join(' y ') + (sorted[0].y ? ' ' + sorted[0].y : ' (año por confirmar)') : unique(b.dates.map(r => text(r.texto_fecha))).join(' • ') || 'Fechas por confirmar';
    const conflictingMonths = monthKeys.some(m => (monthUse.get(m) || 0) > 1);
    return [header + ' · salidas seleccionadas', ...(conflictingMonths ? monthLines(b.dates) : []), ...b.rates.flatMap(r => rateLines(o, r)), ''];
  });
}
function circuitRates(o: any, rows: readonly Row[]) {
  const groups = new Map<string, { row: Row; dates: Row[] }>();
  for (const r of rows) {
    const key = sameRate(r);
    if (!groups.has(key)) groups.set(key, { row: r, dates: [] });
    groups.get(key)!.dates.push(r);
  }
  return [...groups.values()].sort((a,b) => priceKey(a.row).localeCompare(priceKey(b.row)) || a.row.precio.valor-b.row.precio.valor || String(a.row.fecha_salida).localeCompare(String(b.row.fecha_salida))).flatMap(b => {
    const dates = [...b.dates].sort((a,b) => String(a.fecha_salida || '').localeCompare(String(b.fecha_salida || '')));
    const label = unique(dates.map(r => { const p = dateParts(r); return p ? months[p.m].toLowerCase() + (p.y ? ' ' + p.y : ' (año por confirmar)') : ''; })).join(', ');
    return [`Tarifa ${money(b.row.precio.valor, b.row.precio.moneda)} ${unit(b.row)}${label ? ' · aplica ' + label : ''}:`, ...monthLines(dates), ...(unique(rows.map(r => JSON.stringify([r.hotel, r.habitacion, r.regimen, r.variante, r.promociones, r.promotionRecords, priceKey(r)]))).length > 1 ? rateLines(o, b.row).map(s => '   ' + s) : unique(rows.map(r => duration(r, o))).length > 1 ? [duration(b.row, o)] : []), ''];
  });
}
export function formatAdvisorMessage(o: any, options: readonly Row[]): string {
  if (isProductBulletin(o)) return productBulletinMessage(o);
  const rows = options.filter(r => Number.isFinite(r.precio.valor) && r.precio.valor > 0).map(r => {
    // Resolve the exact variant by its existing commercial ID. Matching by hotel/name alone
    // would copy a promotion to another month or to an identically named hotel option.
    const date = { fecha_salida: r.fecha_salida, fecha_regreso: r.fecha_regreso, fecha_parcial: r.fecha_parcial ?? null, texto_fecha: r.texto_fecha ?? null };
    for (const v of o.variants || []) {
      const id = 'popt_' + createHash('sha256').update(JSON.stringify([o.id, v.periodId, v.id, date])).digest('hex').slice(0, 28);
      if (id === r.id) return { ...r, promotionRecords: (o.promos || []).filter((p: any) => (p.variantIds || []).includes(v.id)) };
    }
    return { ...r };
  });
  if (!rows.length) return 'No hay planes y tarifas que correspondan a estos filtros.';
  const circuit = o.kind === 'CIRCUITO' || /\b(europa|turquia|turkey)\b/.test(norm(o.destName) + ' ' + norm(o.title));
  const dates = unique(rows.map(r => JSON.stringify([r.fecha_salida, r.fecha_regreso, r.fecha_parcial, r.texto_fecha])));
  const single = dates.length === 1 && !!dateParts(rows[0]);
  const comparable = unique(rows.map(priceKey)).length === 1;
  const durations = new Map<string, Row[]>();
  for (const r of rows) {
    const k = duration(r, o);
    if (!durations.has(k)) durations.set(k, []);
    durations.get(k)!.push(r);
  }
  const header = baseTitle(o) + (durations.size === 1 ? ' ' + [...durations.keys()][0] : '');
  const min = [...rows].sort((a,b) => a.precio.valor-b.precio.valor)[0];
  const parts = [header + ((circuit || single) && comparable ? ` desde ${money(min.precio.valor, min.precio.moneda)} ${unit(min)}` : ''), ...(originName(o) ? ['✈️ Desde ' + originName(o)] : []), ...routeInformation(o)];
  if (single) {
    const p = dateParts(rows[0])!;
    parts.push(p.y ? `Fecha de viaje: Del ${p.d}${p.m !== p.em || p.y !== p.ey ? ' de ' + months[p.m].toLowerCase() + (p.y !== p.ey ? ' de ' + p.y : '') : ''} al ${p.ed} de ${months[p.em].toLowerCase()} ${p.ey}` : 'Fecha de viaje: ' + monthLines([rows[0]])[0]);
  }
  parts.push(...services(o));
  if (single) parts.push(unique(rows.map(r => sameRate(r))).flatMap(key => rateLines(o, rows.find(r => sameRate(r) === key)!)).join('\n'));
  else {
    if (circuit) {
      if (unique(rows.map(r => JSON.stringify([r.hotel, r.habitacion, r.regimen, r.variante, r.promociones, r.promotionRecords, priceKey(r)]))).length === 1) parts.push(rateLines(o, rows[0]).slice(1).join('\n'));
      parts.push('🗓️ Fechas disponibles', circuitRates(o, rows).join('\n').trim());
    }
    else for (const [label, group] of durations) parts.push((durations.size > 1 ? label + '\n\n' : '') + monthlyRates(o, group).join('\n').trim());
  }
  parts.push(...footer(o, rows));
  return parts.filter(Boolean).join('\n\n').trim();
}

/** Preview uses the same commercial option projection; it never fetches inventory or writes state. */
export function formatAdvisorPreview(o: any, variantId: string | null = null, scope: 'all' | 'selectedVariant' = variantId ? 'selectedVariant' : 'all') {
  if (isProductBulletin(o)) return productBulletinMessage(o);
  // Preserve explicit original-text mode and the established malformed-draft validation.
  const legacy = formatOfferMessage(o, variantId, scope);
  if (o.messageMode === 'ORIGINAL_EXCEL' || !o.variants?.length) return legacy;
  const copy = JSON.parse(JSON.stringify(o));
  if (scope === 'selectedVariant') copy.variants = copy.variants.filter((v: any) => v.id === variantId);
  const model = build({ payload: { offers: [{ ...copy, archived: false, pilotReference: null }] }, rows: [], config: { hotels: [], services: { transferGroups: [], domesticDestinations: [] } }, now: Date.parse('1970-01-02T00:00:00Z') });
  return model.groups[0]?.options.length ? formatAdvisorMessage(o, model.groups[0].options) : legacy;
}
