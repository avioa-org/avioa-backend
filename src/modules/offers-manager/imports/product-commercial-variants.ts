/** Explicit commercial choices only. Never turn optional tour/cancellation charges into fares. */
const clean = (s: string) => s.replace(/^[\s*•:;\-–—\u200b\u200d\ufe0f\p{Extended_Pictographic}]+/gu, '').trim();
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function commercialChoices(text: string, context: {
  money: (s: string) => any; hotel: string; meal: string; basis: string; nights: number;
}): any[] {
  const lines = text.split('\n');
  const occupancyLines = lines.map(clean).filter(line => /^(?:acomodacion\s+|valor en acomodacion\s+)?(?:cuadruple|triple|doble)\b/i.test(norm(line)));
  const currencies = [...new Set(occupancyLines.map(context.money).filter(Boolean).map(a => a.currency))];
  let year = '';
  const choices: any[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = clean(lines[i]).replace(/^opci[oó]n\s+\d+\s*:\s*/i, ''), n = norm(line);
    if (/^20\d{2}$/.test(n)) { year = n; continue; }
    const mode = n.match(/^(sin tours|con tours(?: y traslados)?|sin vuelos|con vuelos|solo ciudad|solo playa)\b/);
    const occupancy = n.match(/^(?:acomodacion\s+|valor en acomodacion\s+)?(cuadruple|triple|doble)\b/);
    const duration = n.match(/^(\d+)\s*dias?[^\d]*(\d+)\s*noches?\b/);
    if (!mode && !occupancy && !duration) continue;
    let money = context.money(line);
    let priceLine = i, separateNights = 0, separateDays = 0;
    if (mode && !money) {
      for (let j = i + 1; j < Math.min(lines.length, i + 9); j++) {
        const next = clean(lines[j]), normalized = norm(next);
        if (!next) continue;
        const stay = normalized.match(/^(\d+)\s*dias?[^\d]*(\d+)\s*noches?\b/);
        if (stay && !context.money(next)) { separateDays = +stay[1]; separateNights = +stay[2]; continue; }
        if (/^(?:desde\b|precio\b|valor\b|USD\b|COP\b|US\$|\$)/i.test(next)) {
          money = context.money(next);
          if (money) priceLine = j;
        }
        // Never borrow a price across another option, an exclusion, or unrelated prose.
        break;
      }
    }
    if (!money && occupancy) {
      // In a list USD on one row applies to the same list; no currency anywhere stays unknown.
      const amount = n.slice(occupancy[0].length).trim().match(/^(?:desde\s+)?([\d’'´.,]+)\s*$/);
      if (amount) {
        const currency = currencies.length === 1 ? currencies[0] : 'POR_CONFIRMAR';
        const parsed = context.money((currency === 'POR_CONFIRMAR' ? 'USD' : currency) + ' ' + amount[1]);
        if (parsed) money = { ...parsed, currency };
      }
    }
    if (!money) continue;
    const label = mode ? line.match(/^(?:sin tours|con tours(?: y traslados)?|sin vuelos|con vuelos|solo ciudad|solo playa)/i)?.[0] : occupancy ? `Acomodación ${occupancy[1]}` : `${duration![1]} días / ${duration![2]} noches`;
    const nights = duration ? +duration[2] : separateNights || Number(n.match(/(\d+)\s*noches?/)?.[1]) || context.nights;
    const notes: string[] = [];
    if (mode?.[1] === 'sin tours') notes.push('No incluye tours.');
    if (mode?.[1] === 'sin vuelos') notes.push('No incluye vuelos.');
    if (mode?.[1] === 'con vuelos') notes.push('Incluye vuelos.');
    if (mode?.[1].startsWith('con tours')) {
      for (let j = priceLine + 1; j < lines.length && lines[j].trim(); j++) {
        if (/^(?:no incluye|importante|valor|sin tours|con tours)/.test(norm(clean(lines[j])))) break;
        notes.push(clean(lines[j]));
      }
    }
    choices.push({ tag: year, nights, days: duration ? +duration[1] : separateDays || Number(n.match(/(\d+)\s*dias?/)?.[1]) || 0,
      variants: [{ name: label, hotel: context.hotel, price: money.price, currency: money.currency,
        basis: context.basis, occupancy: occupancy ? occupancy[1].toUpperCase() : 'DOBLE', meal: context.meal,
        kind: 'HOTEL', room: '', notes: notes.join('\n'), availability: 'POR_CONFIRMAR' }], dates: [] });
  }
  // Equal year/duration shares dates; distinct stay lengths remain separate periods.
  const groups = new Map<string, any>();
  const hasExplicitChoice = choices.some(c => !/^\d+ días/.test(c.variants[0].name));
  for (const c of choices.filter(c => !hasExplicitChoice || !/^\d+ días/.test(c.variants[0].name))) {
    const key = JSON.stringify([c.tag, c.nights, c.days]);
    if (!groups.has(key)) groups.set(key, { ...c, variants: [] });
    groups.get(key).variants.push(...c.variants);
  }
  return [...groups.values()];
}

/** Dates belong to the exact following tariff/duration block, not every date in that month. */
export function commercialDateBlocks(text: string, parseDates: (s: string) => any[], money: (s: string) => any): any[] {
  const blocks: any[] = [];
  let current: any = null;
  for (const raw of text.split('\n')) {
    const line = clean(raw), n = norm(line);
    const duration = n.match(/^(\d+)\s*dias?[^\d]*(\d+)\s*noches?\b/);
    const tariff = /^tarifa\b/.test(n) ? money(line) : null;
    if (tariff || duration) {
      current = { amount: tariff, nights: duration ? +duration[2] : null, days: duration ? +duration[1] : null, lines: [] };
      blocks.push(current);
    } else if (current) current.lines.push(raw);
  }
  return blocks.map(b => ({ ...b, dates: parseDates(b.lines.join('\n')) })).filter(b => b.dates.length);
}
