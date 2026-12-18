import { confirmedTravelDuration } from './product-duration-confirmations';
import {
  commercialChoices,
  commercialDateBlocks,
} from './product-commercial-variants';
// Port of recovered pure source. Types added at the JSON boundary; no DOM/runtime execution.
// Original EXT-00302 piNorm
// Named Product import with history-preserving replacement. No source text is executed or sent to an external service.
const piNorm: any = (s: any) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
// Original EXT-00303 piClean
const piClean: any = (s: any) =>
  String(s ?? '')
    .replace(
      /^[\s*•:;\-–—\u200b\ufe0f\p{Extended_Pictographic}]+|[\s*]+$/gu,
      '',
    )
    .trim();
// Original EXT-00304 PI_MONTHS
const PI_MONTHS: any = {
  enero: 1,
  ene: 1,
  febrero: 2,
  feb: 2,
  marzo: 3,
  mar: 3,
  abril: 4,
  abr: 4,
  mayo: 5,
  may: 5,
  junio: 6,
  jun: 6,
  julio: 7,
  jul: 7,
  agosto: 8,
  ago: 8,
  septiembre: 9,
  setiembre: 9,
  sept: 9,
  sep: 9,
  octubre: 10,
  oct: 10,
  noviembre: 11,
  nov: 11,
  diciembre: 12,
  dic: 12,
};
// Original EXT-00305 PI_MON
const PI_MON: any = Object.keys(PI_MONTHS)
  .sort((a: any, b: any) => b.length - a.length)
  .join('|');
// Original EXT-00306 piMonths
function piMonths(s: any): any {
  return [
    ...new Set(
      [...piNorm(s).matchAll(new RegExp('\\b(' + PI_MON + ')\\b', 'g'))].map(
        (m: any) => PI_MONTHS[m[1]],
      ),
    ),
  ];
}
// Original EXT-00307 piMoney
function piMoney(s: any): any {
  const m: any = String(s).match(
    /(?:USD|US\$|COP|MXN|\$)\s*(\d[\d’'´., ]*)|(\d[\d’'´.,]*)\s*(USD|COP|MXN)\b/i,
  );
  if (!m) return null;
  let raw: any = (m[1] || m[2]).trim(),
    currency: any = /USD|US\$/i.test(m[0])
      ? 'USD'
      : /MXN/i.test(m[0])
        ? 'MXN'
        : 'COP';
  let value: any;
  if (currency !== 'COP' && /[.,]\d{1,2}$/.test(raw)) {
    const decimal: any = raw.match(/[.,](\d{1,2})$/)[1];
    value =
      Number(raw.slice(0, -decimal.length - 1).replace(/\D/g, '')) +
      Number(decimal) / 10 ** decimal.length;
  } else value = Number(raw.replace(/\D/g, ''));
  return value > 0
    ? { price: value, currency, index: m.index, end: m.index + m[0].length }
    : null;
}
// Original EXT-00308 piDates
function piDates(text: any): any {
  const found: any = [];
  let month: any = null,
    year: any = null;
  const add: any = (
    d: any,
    sm: any,
    e: any,
    em: any,
    sy: any,
    ey: any,
    source: any,
  ) => {
    if (!sm || !em) return;
    const a: any = new Date(Date.UTC(sy || 2000, sm - 1, d)) as any,
      b: any = new Date(Date.UTC(ey || sy || 2000, em - 1, e)) as any;
    if (
      a.getUTCDate() !== d ||
      a.getUTCMonth() + 1 !== sm ||
      b.getUTCDate() !== e ||
      b.getUTCMonth() + 1 !== em
    ) {
      found.push({
        sourceText: source,
        departureDateIssue:
          'Fecha inválida en la fuente; corregir antes de aprobar.',
      });
      return;
    }
    found.push({
      start: sy ? a.toISOString().slice(0, 10) : '',
      end: ey ? b.toISOString().slice(0, 10) : '',
      partialStart: sy
        ? ''
        : String(d).padStart(2, '0') + '/' + String(sm).padStart(2, '0'),
      partialEnd: ey
        ? ''
        : String(e).padStart(2, '0') + '/' + String(em).padStart(2, '0'),
      sourceText: source,
      month: sm,
      year: sy || null,
      departureDateIssue: '',
    });
  };
  for (const raw of String(text).split('\n')) {
    const line: any = piNorm(raw),
      ms: any = piMonths(line),
      header: any = line.match(new RegExp('^\\s*(' + PI_MON + ')\\b'));
    if (header) month = PI_MONTHS[header[1]];
    else if (ms.length === 1 && !/\d/.test(line)) month = ms[0];
    const yr: any = line.match(/\b(20\d{2})\b/g);
    if (yr?.length === 1) year = Number(yr[0]);
    const numeric: any = [
      ...line.matchAll(
        /\b(\d{1,2})\/(\d{1,2})(?:\/(20\d{2}))?\s*(?:al|a|[-–])\s*(\d{1,2})\/(\d{1,2})(?:\/(20\d{2}))?\b/g,
      ),
    ];
    if (numeric.length) {
      for (const m of numeric) {
        const sy: any = Number(m[3]) || Number(m[6]) || year,
          em: any = Number(m[5]),
          sm: any = Number(m[2]);
        add(
          +m[1],
          sm,
          +m[4],
          em,
          sy,
          Number(m[6]) || (sy ? sy + (em < sm) : null),
          m[0],
        );
      }
      continue;
    }
    const rx: any = new RegExp(
      '\\b(\\d{1,2})\\s*(?:de\\s+)?(' +
        PI_MON +
        ')?\\s*(20\\d{2})?\\s*(?:al|a|[-–])\\s*(\\d{1,2})\\s*(?:de\\s+)?(' +
        PI_MON +
        ')?\\s*(?:de\\s+)?(20\\d{2})?\\b',
      'g',
    );
    for (const m of line.matchAll(rx)) {
      const sm: any = m[2]
          ? PI_MONTHS[m[2]]
          : month || (m[5] ? PI_MONTHS[m[5]] : null),
        em: any = m[5] ? PI_MONTHS[m[5]] : sm,
        sy: any = Number(m[3]) || Number(m[6]) || year;
      add(
        +m[1],
        sm,
        +m[4],
        em,
        sy,
        Number(m[6]) || (sy ? sy + (em < sm) : null),
        m[0],
      );
    }
  }
  return [
    ...new Map(
      found.map((d: any) => [
        JSON.stringify([
          d.start,
          d.end,
          d.partialStart,
          d.partialEnd,
          d.sourceText,
        ]),
        d,
      ]),
    ).values(),
  ];
}
// Original EXT-00309 PI_ROUTES
const PI_ROUTES: any = [
  ['san andres', 'ADZ', 'San Andrés'],
  ['cartagena', 'CTG', 'Cartagena'],
  ['santa marta', 'SMR', 'Santa Marta'],
  ['punta cana', 'PUJ', 'Punta Cana'],
  ['aruba', 'AUA', 'Aruba'],
  ['cancun', 'CUN', 'Cancún'],
  ['playa del carmen', 'CUN', 'Playa del Carmen'],
  ['curazao', 'CUR', 'Curazao'],
  ['buenos aires', 'BUE', 'Buenos Aires'],
  ['los cabos', 'SJD', 'Los Cabos'],
  ['jamaica', 'MBJ', 'Jamaica'],
  ['ciudad de mexico', 'MEX', 'Ciudad de México'],
  ['panama', 'PTY', 'Panamá'],
  ['peru', 'LIM', 'Perú'],
  ['madrid', 'MAD', 'Madrid'],
  ['miami', 'MIA', 'Miami'],
  ['orlando', 'MCO', 'Orlando'],
  ['amazonas', 'LET', 'Amazonas'],
  ['guajira', 'RCH', 'La Guajira'],
  ['rio de janeiro', 'RIO', 'Río de Janeiro'],
  ['europa', 'EUROPA', 'Europa'],
];
// Prefer the earliest destination mention, using the longest phrase at that position.
// This avoids selecting transit cities and fees later in the source text.
const PI_ADDITIONAL_ROUTES: any = [
  ['rio + sao paulo', 'RIO', 'Río de Janeiro'],
  ['rio & sao paulo', 'RIO', 'Río de Janeiro'],
  ['rio e sao paulo', 'RIO', 'Río de Janeiro'],
  ['eje cafetero', 'PEI', 'Eje Cafetero'],
  ['dreams karibana', 'CTG', 'Cartagena'],
  ['naio', 'SMR', 'Palomino'],
  ['palomino', 'SMR', 'Palomino'],
  ['lima', 'LIM', 'Lima'],
  ['cuzco', 'CUZ', 'Cuzco'],
  ['cusco', 'CUZ', 'Cusco'],
  ['tailandia', 'BKK', 'Tailandia'],
  ['turquia', 'IST', 'Turquía'],
  ['new york', 'NYC', 'New York'],
  ['santiago de chile', 'SCL', 'Santiago de Chile'],
  ['chile', 'SCL', 'Chile'],
  ['japon', 'TYO', 'Japón'],
  ['guatemala', 'GUA', 'Guatemala'],
  ['bahamas', 'BAHAMAS', 'Bahamas'],
  ['santo domingo', 'SDQ', 'Santo Domingo'],
  ['la romana', 'LRM', 'La Romana'],
  ['islas griegas', 'ISLAS_GRIEGAS', 'Islas Griegas'],
  ['chicago', 'CHI', 'Chicago'],
  ['belice', 'BZE', 'Belice'],
  ['isla margarita', 'PMV', 'Isla Margarita'],
];
PI_ROUTES.unshift(...PI_ADDITIONAL_ROUTES);
// Original EXT-00310 piSignature
function piSignature(o: any): any {
  return (
    piNorm(o.workbookSourceText || o.sourceText || '')
      .replace(/\s+/g, ' ')
      .trim() +
    '|' +
    piNorm(o.sourceDatesText || '')
      .replace(/\s+/g, ' ')
      .trim()
  );
}
// Original EXT-00311 piParse
function piParse(record: any, id: any, known: any = []): any {
  const text: any = record.text,
    datesText: any = record.dates || '',
    title: any =
      record.title ||
      piClean(
        text.split('\n').find((x: any) => piClean(x)) || 'Oferta de Producto',
      );
  const n: any = piNorm(title + '\n' + text),
    origin: any =
      record.origin ||
      { medellin: 'MDE', bogota: 'BOG', cali: 'CLO', cartagena: 'CTG' }[
        (n.match(
          /\b(?:desde|saliendo de)\s+(medellin|bogota|cali|cartagena)\b/,
        ) || [])[1]
      ] ||
      '';
  const routeIn = (value: string): any => {
    const normalized = piNorm(value)
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    const matches = PI_ROUTES.map((r: any) => {
      const phrase = piNorm(r[0])
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
      const index = (' ' + normalized + ' ').indexOf(' ' + phrase + ' ');
      return { route: r, index, length: phrase.length };
    })
      .filter((m: any) => m.index >= 0)
      .sort((a: any, b: any) => a.index - b.index || b.length - a.length);
    return matches[0]?.route;
  };
  const introduction = text.split(
    /(?:no incluy|el (?:plan|paquete) incluye|^incluye\s*:)/im,
  )[0];
  const commercial = text.split(/no incluy/im)[0];
  const route: any =
    routeIn(title) || routeIn(introduction) || routeIn(commercial);
  const o: any = {
    id,
    title,
    origin,
    dest: route?.[1] || '',
    destName: route?.[2] || '',
    kind: n.includes('crucero') ? 'CRUCERO' : 'VUELO_HOTEL',
    status: 'BORRADOR',
    source: 'PRODUCTO_IMPORTADO',
    sourceFile: record.file || 'Texto de Producto',
    sourceRow: record.row || null,
    workbookSourceText: text,
    sourceText: text,
    sourceDatesText: datesText,
    internalPaymentPlan: record.payment || '',
    internalAssembly: record.assembly || '',
    periods: [],
    variants: [],
    promos: [],
    charges: [],
    conditions: [],
    includes: [],
    excludes: [],
    itinerary: [],
    description: '',
    commercialMessage: '',
    messageMode: 'ESTRUCTURADO',
    defaultForDestination: false,
    priceConfirmed: false,
    availabilityConfirmed: false,
    publicNote:
      'Precios sujetos a cambios por disponibilidad. Confirmar antes de reservar.',
    updatedAt: (new Date() as any).toISOString(),
    sourceIssues: [],
  };
  o.defaultForDestination = /respuesta principal para este destino/.test(
    piNorm(title),
  );
  if (
    /^ofertas\b/.test(piNorm(title)) &&
    /internacionales|nacionales|varios destinos/i.test(text)
  ) {
    o.dest = '';
    o.destName = 'Varios destinos';
    o.generalPromotion = true;
    o.messageMode = 'ORIGINAL_EXCEL';
    o.commercialMessage = text;
    o.importedCommercialMessage = text;
    return piFinalize(o);
  }
  // Reuse reviewed structures only for an exact commercial source match, never by row or hotel alone.
  const reviewed: any = known.find(
    (k: any) => piSignature(k) === piSignature(o),
  );
  if (reviewed) {
    if (!record.title) o.title = reviewed.title;
    const old: any = reviewed.id;
    for (const k of [
      'periods',
      'variants',
      'promos',
      'charges',
      'conditions',
      'includes',
      'excludes',
      'itinerary',
      'sourceIssues',
    ])
      o[k] = JSON.parse(
        JSON.stringify(reviewed[k] || [])
          .split(old)
          .join(id),
      );
    if (!record.origin) o.origin = reviewed.origin;
    o.dest = reviewed.dest;
    o.destName = reviewed.destName;
    o.kind = reviewed.kind;
    if (reviewed.messageMode === 'ORIGINAL_EXCEL') {
      o.messageMode = 'ORIGINAL_EXCEL';
      o.commercialMessage = text + (datesText ? '\n\n' + datesText : '');
      o.importedCommercialMessage = o.commercialMessage;
    }
    return piFinalize(o);
  }
  let section: any = '';
  for (const raw of text.split('\n')) {
    let line: any = piClean(raw),
      norm: any = piNorm(line);
    if (!line) {
      section = '';
      continue;
    }
    const ex: any = norm.match(/^(?:el plan )?no incluy(?:e|en)\s*:?/),
      inc: any = norm.match(/^(?:el (?:plan|paquete) )?incluye\s*:?/);
    if (ex) {
      section = 'excludes';
      line = line.slice(ex[0].length);
    } else if (inc) {
      section = 'includes';
      line = line.slice(inc[0].length);
    } else if (
      /^(?:importante|ten en cuenta|valor|fecha|viaja)|\$|^\d+\s*(?:dias|noches)/.test(
        norm,
      ) ||
      piMonths(line).length ||
      /^[🏨⭐]/u.test(raw.trim())
    )
      section = '';
    if (section)
      for (const part of line
        .split(/\s*•\s*|(?=[\p{Extended_Pictographic}])/u)
        .map(piClean)
        .filter(Boolean))
        o[section].push(part);
  }
  for (const para of text.split(/\n\s*\n/)) {
    const p: any = piNorm(para);
    const type: any = /vacuna|pasaporte|visa/.test(p)
      ? 'REQUISITOS'
      : /cancelaci|ajuste en el vuelo/.test(p)
        ? 'CANCELACION'
        : /equipaje|bolso pequeno|bajo costo/.test(p)
          ? 'EQUIPAJE'
          : /valor(?:es)? por|acomodacion/.test(p)
            ? 'OCUPACION'
            : null;
    if (type && !/🏨|\$/.test(para))
      o.conditions.push({ type, text: piClean(para) });
  }
  const basis: any = /por pareja|por 2 personas|dos personas/.test(n)
    ? 'POR_PAREJA'
    : 'POR_PERSONA';
  const meal: any = /todo incluido/.test(n)
    ? 'TODO_INCLUIDO'
    : /snacks/.test(n) && /bar abierto/.test(n)
      ? 'ALIMENTACION_COMPLETA_SNACKS_BAR'
      : /alimentacion completa/.test(n)
        ? 'ALIMENTACION_COMPLETA'
        : /desayuno/.test(n)
          ? 'DESAYUNO'
          : 'POR_CONFIRMAR';
  const globalNights: any =
    Number(n.match(/(\d+)\s*noches?/)?.[1] || 0) ||
    Math.max(0, Number(n.match(/(\d+)\s*dias?/)?.[1] || 0) - 1);
  const travelDurationConfirmed = confirmedTravelDuration(piSignature(o));
  if (travelDurationConfirmed)
    o.durationConfirmation = {
      lodgingNights: globalNights,
      travelIncludesFlightNights: true,
      confirmedAt: '2026-12-01',
    };
  const ds: any = piDates(
    datesText ||
      text.slice(
        Math.max(
          0,
          text.search(
            /(?:fechas disponibles|fechas de viaje|salidas disponibles)/i,
          ),
        ),
      ),
  );
  let tag: any = '',
    nights: any = globalNights,
    current: any = null;
  const groups: any = [];
  for (const raw of text.split('\n')) {
    const line: any = piClean(raw),
      norm: any = piNorm(line);
    const nm: any = norm.match(/(\d+)\s*noches?/);
    if (nm && !piMoney(line) && !/\balojamiento\b/.test(norm)) {
      nights = +nm[1];
      current = null;
    }
    if (
      piMonths(line).length &&
      !piMoney(line) &&
      !/[0-9]\s*(?:[-–]|al)\s*[0-9]/.test(norm) &&
      line.length < 90
    ) {
      tag = line;
      current = null;
    }
    const money: any = piMoney(raw);
    if (!money || !(/^[\s*]*[🏨⭐]/u.test(raw) || /^hotel\s/i.test(line)))
      continue;
    let name: any = piClean(raw.slice(0, money.index))
      .replace(/^hotel\s+/i, '')
      .replace(/\s+desde\s*$/i, '')
      .trim();
    if (!name) continue;
    if (!current) {
      current = { tag, nights, variants: [], dates: [] };
      groups.push(current);
    }
    const tail: any = piClean(raw.slice(money.end));
    current.variants.push({
      name,
      hotel: name,
      price: money.price,
      currency: money.currency,
      basis,
      occupancy: 'DOBLE',
      meal,
      kind: 'HOTEL',
      room: '',
      notes: tail,
      availability: 'POR_CONFIRMAR',
    });
  }
  if (!groups.length) {
    const amount: any = piMoney(
      text.split(/(?:no incluye|importante|fechas disponibles)/i)[0],
    );
    const hotelItem: any = o.includes.find((x: any) =>
      /alojamiento en/i.test(x),
    );
    const hotel: any = hotelItem
      ? piClean(
          hotelItem.replace(
            /^.*?alojamiento\s+en\s+(?:el\s+)?(?:hotel\s+)?/i,
            '',
          ),
        )
      : '';
    if (amount)
      groups.push({
        tag: '',
        nights: globalNights,
        variants: [
          {
            name: hotel || title,
            hotel,
            price: amount.price,
            currency: amount.currency,
            basis,
            occupancy: 'DOBLE',
            meal,
            kind: 'HOTEL',
            room: '',
            notes: '',
            availability: 'POR_CONFIRMAR',
          },
        ],
      });
  }
  const hotelItem = o.includes.find((x: any) => /alojamiento en/i.test(x));
  const hotel = hotelItem
    ? piClean(
        hotelItem.replace(
          /^.*?alojamiento\s+en\s+(?:el\s+)?(?:hotel\s+)?/i,
          '',
        ),
      )
    : '';
  const choices = commercialChoices(text, {
    money: piMoney,
    hotel,
    meal,
    basis,
    nights: globalNights,
  });
  if (choices.length) groups.splice(0, groups.length, ...choices);
  const dateBlocks = commercialDateBlocks(datesText, piDates, piMoney);
  const tariffBlocks = dateBlocks.filter((b: any) => b.amount);
  if (
    tariffBlocks.length &&
    groups.length === 1 &&
    groups[0].variants.length === 1
  ) {
    const template = groups[0];
    groups.splice(
      0,
      groups.length,
      ...tariffBlocks.map((b: any) => ({
        ...template,
        tag: '',
        exactDates: b.dates,
        variants: template.variants.map((v: any) => ({
          ...v,
          price: b.amount.price,
          currency: b.amount.currency,
        })),
      })),
    );
  } else if (dateBlocks.some((b: any) => b.nights)) {
    for (const g of groups) {
      const matching = dateBlocks.filter((b: any) => b.nights === g.nights);
      if (matching.length) g.exactDates = matching.flatMap((b: any) => b.dates);
    }
  }
  const used: any = new Set();
  for (const g of groups) {
    const gm: any = piMonths(g.tag),
      gy: any = Number(g.tag.match(/\b20\d{2}\b/)?.[0]);
    const dates: any = (g.exactDates || ds).filter(
      (d: any) =>
        (!gm.length || gm.includes(d.month)) &&
        (!gy || !d.year || gy === d.year),
    );
    dates.forEach((d: any) => {
      const index = ds.findIndex(
        (item: any) =>
          JSON.stringify([
            item.start,
            item.end,
            item.partialStart,
            item.partialEnd,
          ]) === JSON.stringify([d.start, d.end, d.partialStart, d.partialEnd]),
      );
      if (index >= 0) used.add(index);
    });
    const pid: any = id + '-P' + (o.periods.length + 1);
    const valid: any = dates.filter((d: any) => d.start || d.partialStart);
    const first: any = valid[0] || {
      start: '',
      end: '',
      partialStart: '',
      partialEnd: '',
    };
    for (const d of valid) {
      const a: any =
          d.start ||
          '2000-' + d.partialStart.slice(3) + '-' + d.partialStart.slice(0, 2),
        b: any =
          d.end ||
          (d.partialEnd.slice(3) < d.partialStart.slice(3)
            ? '2001-'
            : '2000-') +
            d.partialEnd.slice(3) +
            '-' +
            d.partialEnd.slice(0, 2);
      const delta: any = (Date.parse(b) - Date.parse(a)) / 86400000;
      if (g.nights && delta !== g.nights && !travelDurationConfirmed) {
        d.departureDateIssue = `La fuente indica ${g.nights} noches y estas fechas abarcan ${delta}; revisar.`;
        o.sourceIssues.push(d.departureDateIssue + ' ' + d.sourceText);
      }
    }
    o.periods.push({
      id: pid,
      label:
        (g.nights
          ? `${g.nights + 1} días / ${g.nights} noches`
          : 'Duración por confirmar') + (g.tag ? ' · ' + g.tag : ''),
      nights: g.nights || 0,
      flexible: !valid.length,
      recommended: false,
      ...first,
      extraDates: valid.slice(1),
      sourceDates: [],
    });
    for (const v of g.variants) {
      v.id = id + '-V' + (o.variants.length + 1);
      v.periodId = pid;
      o.variants.push(v);
      if (v.notes && /gratis|niños|ninos|promoc/i.test(v.notes))
        o.promos.push({
          id: v.id + '-PROMO',
          title: v.notes,
          kind: 'ALOJAMIENTO_GRATIS',
          maxChildren: null,
          maxAge: null,
          minAdults: null,
          childFlightFrom: null,
          variantIds: [v.id],
          notes: 'Confirmar condiciones de la promoción antes de aprobar.',
        });
    }
  }
  if (ds.some((d: any, i: any) => !used.has(i)))
    o.sourceIssues.push(
      'Hay fechas que no se pudieron vincular a una tarifa; consulta el texto original y complétalas en el editor.',
    );
  for (const item of o.excludes) {
    if (/tasa|cargo|sostenibilidad|deposito|impuesto/i.test(piNorm(item))) {
      const a: any = piMoney(item);
      o.charges.push({
        id: id + '-C' + (o.charges.length + 1),
        name: item,
        amount: a?.price ?? null,
        currency: a?.currency || 'COP',
        unit: 'NO_ESPECIFICADA',
        mandatory: !/deposito/i.test(item),
        included: false,
        note: 'Confirmar aplicación y unidad. Fuente: ' + item,
      });
    }
  }
  if (!o.variants.length) {
    o.messageMode = 'ORIGINAL_EXCEL';
    o.commercialMessage = text + (datesText ? '\n\n' + datesText : '');
    o.importedCommercialMessage = o.commercialMessage;
    o.sourceIssues.push(
      'No se detectó una tarifa estructurada. Se conserva el texto completo para completar en el editor.',
    );
  }
  return piFinalize(o);
}
// Original EXT-00312 piFinalize
function piFinalize(o: any): any {
  if (!o.origin) o.sourceIssues.push('Origen por confirmar.');
  if (!o.dest && !o.generalPromotion) o.sourceIssues.push('Destino por confirmar.');
  if (o.periods.some((p: any) => !p.nights))
    o.sourceIssues.push('Duración por confirmar.');
  if (
    o.periods.some((p: any) =>
      [p, ...p.extraDates].some((d: any) => d.partialStart),
    )
  )
    o.sourceIssues.push(
      'La fuente contiene fechas sin año; no se ha supuesto ninguno.',
    );
  if (o.periods.some((p: any) => p.flexible))
    o.sourceIssues.push(
      'Hay planes sin fechas vinculadas; confirmar en el editor.',
    );
  o.sourceIssues = [...new Set(o.sourceIssues)];
  o.notes =
    'Creada desde información de Producto.\n' + o.sourceIssues.join('\n');
  return o;
}
// Original EXT-00313 piPrepare
function piPrepare(input: any, current: any, known: any = []): any {
  if (
    !Array.isArray(input.records) ||
    !input.records.length ||
    input.records.length > 200
  )
    throw Error(
      'Formato de importación inválido: usa entre 1 y 200 ofertas por lote.',
    );
  const titles: any = new Map();
  for (const o of current.offers.filter(piManual)) {
    if (piTitleKey(o) && !titles.has(piTitleKey(o)))
      titles.set(piTitleKey(o), o.id);
  }
  const batch: any = new Set();
  return input.records.map((r: any, index: any) => {
    if (
      !r ||
      typeof r.text !== 'string' ||
      !r.text.trim() ||
      r.text.length > 100000 ||
      ['title', 'dates', 'payment', 'assembly', 'origin', 'file'].some(
        (k: any) =>
          r[k] != null && (typeof r[k] !== 'string' || r[k].length > 100000),
      ) ||
      (r.origin && !['MDE', 'BOG', 'CLO', 'CTG'].includes(r.origin))
    )
      throw Error(
        'Formato de importación inválido en el registro ' + (index + 1),
      );
    const offer: any = piParse(r, 'IMPORT-' + (index + 1), known),
      key: any = piTitleKey(offer),
      replaceId: any = titles.get(key) || null,
      duplicateId: any = batch.has(key) ? 'LOTE-' + (index + 1) : null;
    batch.add(key);
    return { index, offer, replaceId, duplicateId };
  });
}
// Original EXT-00314 piTitleKey
// Product identity is its normalized commercial name, separate from automatic hunter offers.
const piTitleKey: any = (o: any) => piNorm(o.title).replace(/\s+/g, ' ').trim();
// Original EXT-00315 piManual
const piManual: any = (o: any) => !String(o.source || '').startsWith('CAZADOR');
// Original EXT-00316 piAvailable
function piAvailable(o: any): any {
  o.status = 'PUBLICADA_DEMO';
  o.priceConfirmed = true;
  o.availabilityConfirmed = true;
  return o;
}
// Original EXT-00317 piAdopt
function piAdopt(incoming: any, existing: any): any {
  const oldId: any = incoming.id,
    newId: any = existing?.id || oldId;
  const remap: any = (value: any) =>
    Array.isArray(value)
      ? value.map(remap)
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.entries(value).map(([k, v]: any) => [k, remap(v)]),
          )
        : typeof value === 'string' &&
            (value === oldId || value.startsWith(oldId + '-'))
          ? newId + value.slice(oldId.length)
          : value;
  const o: any = remap(incoming);
  o.id = newId;
  if (existing) {
    o.defaultForDestination =
      !!incoming.defaultForDestination || !!existing.defaultForDestination;
    if (existing.workbookKey) o.workbookKey = existing.workbookKey;
    for (const k of ['internalPaymentPlan', 'internalAssembly'])
      if (!o[k]) o[k] = existing[k] || '';
  }
  o.updatedAt = (new Date() as any).toISOString();
  return piAvailable(o);
}
// Original EXT-00318 piMergeNamed
function piMergeNamed(payload: any, previous: any): any {
  const baseline: any = new Map(previous.offers.map((o: any) => [o.id, o]));
  const candidates: any = payload.offers.filter(
    (o: any) =>
      piManual(o) &&
      piTitleKey(o) &&
      piTitleKey(o) !== 'nueva oferta sin titulo' &&
      (!baseline.has(o.id) ||
        JSON.stringify(o) !== JSON.stringify(baseline.get(o.id))),
  );
  const claimed: any = new Set();
  for (const incoming of candidates) {
    const key: any = piTitleKey(incoming);
    if (claimed.has(key))
      throw Error(
        'Formato: hay varias ofertas modificadas con el mismo nombre. Guarda una a la vez.',
      );
    claimed.add(key);
    const matching: any = payload.offers.filter(
      (o: any) => piManual(o) && piTitleKey(o) === key,
    );
    if (matching.length < 2) continue;
    const existing: any =
      previous.offers.find(
        (o: any) =>
          piManual(o) && piTitleKey(o) === key && o.id !== incoming.id,
      ) || previous.offers.find((o: any) => o.id === incoming.id);
    const adopted: any = piAdopt(incoming, existing);
    payload.offers = payload.offers.filter(
      (o: any) => !matching.some((m: any) => m.id === o.id),
    );
    payload.offers.unshift(adopted);
  }
  payload.offers.forEach(piAvailable);
  return payload;
}
export {
  piParse,
  piPrepare,
  piTitleKey,
  piManual,
  piAvailable,
  piAdopt,
  piMergeNamed,
  piSignature,
};
