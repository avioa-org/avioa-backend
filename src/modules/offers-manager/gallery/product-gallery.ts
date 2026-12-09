import { productBulletinMessage, dailyBulletinSearch, dailyBulletinTitle } from '../domain/product-bulletin';
import { build } from '../../offers-query/domain/query-engine';
import { formatAdvisorMessage } from '../domain/advisor-message';
import type { OffersWorkspaceSnapshot } from '../types/offers-manager.native.types';

/** Read-only view over saved Product offers. The commercial engine owns eligibility of
 * dates, prices and options. Advisor copy has its own formatter; no Hunter capture is loaded. */
export class ProductGalleryError extends Error {
  constructor(
    readonly status: 400 | 404,
    message: string,
  ) {
    super(message);
  }
}
const bad = (message: string): never => {
  throw new ProductGalleryError(400, message);
};
const missing = (): never => {
  throw new ProductGalleryError(
    404,
    'La oferta ya no está disponible en la vitrina.',
  );
};
const str = (value: unknown): string =>
  typeof value === 'string' ? value : '';
const norm = (value: unknown) =>
  str(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const unique = (values: (string | null)[]) =>
  [
    ...new Set(
      values.filter((s): s is string => typeof s === 'string' && !!s.trim()),
    ),
  ].sort((a, b) => a.localeCompare(b, 'es'));
const short = (value: string, length: number) =>
  value.length > length ? value.slice(0, length).trimEnd() + '…' : value;
const safeId = /^p_[A-Za-z0-9_-]{1,2046}$/;
const types = ['vuelo_hotel', 'crucero', 'circuito', 'otro'] as const;
const orders = [
  'actualizacion',
  'nombre',
  'precio',
  'precio_desc',
  'salida',
  'relevancia',
  'actualizacion_asc',
] as const;
type OfferType = (typeof types)[number];
type Order = (typeof orders)[number];
const categories = [
  'Nacionales',
  'Punta Cana',
  'Caribe',
  'Panamá',
  'Suramérica',
  'Estados Unidos',
  'Europa',
  'Otros',
] as const;
type Category = (typeof categories)[number];
export function galleryCategory(city: City): Category {
  const code = str(city.codigo).toUpperCase();
  const name = norm(city.nombre);
  const rules: [Category, string[], RegExp][] = [
    [
      'Nacionales',
      [
        'ADZ',
        'SMR',
        'CTG',
        'MDE',
        'BOG',
        'CLO',
        'LET',
        'AXM',
        'PEI',
        'BAQ',
        'BGA',
        'RCH',
        'MTR',
        'PSO',
      ],
      /\b(san andres|santa marta|cartagena|medellin|bogota|cali|amazonas|guajira|colombia|eje cafetero|providencia)\b/,
    ],
    ['Punta Cana', ['PUJ'], /\bpunta cana\b/],
    ['Panamá', ['PTY', 'BLB', 'PAC'], /\bpanama\b/],
    [
      'Caribe',
      [
        'AUA',
        'CUR',
        'CUN',
        'MBJ',
        'SDQ',
        'SJU',
        'HAV',
        'SXM',
        'NAS',
        'PUJ',
        'POP',
        'LRM',
        'TQO',
        'CZM',
      ],
      /\b(aruba|curazao|curacao|cancun|jamaica|santo domingo|playa del carmen|riviera maya|caribe|republica dominicana|cuba|bahamas|habana|tulum|puerto rico)\b/,
    ],
    [
      'Suramérica',
      [
        'EZE',
        'AEP',
        'GIG',
        'GRU',
        'LIM',
        'SCL',
        'UIO',
        'GYE',
        'MVD',
        'LPB',
        'VVI',
        'ASU',
        'CUZ',
        'IGU',
        'FLN',
      ],
      /\b(buenos aires|rio de janeiro|lima|santiago de chile|argentina|brasil|peru|chile|ecuador|uruguay|bolivia|paraguay|cusco|quito)\b/,
    ],
    [
      'Estados Unidos',
      [
        'MIA',
        'MCO',
        'ORL',
        'SFB',
        'FLL',
        'JFK',
        'EWR',
        'LGA',
        'LAX',
        'LAS',
        'SFO',
        'ORD',
        'BOS',
        'ATL',
        'DFW',
        'IAH',
        'IAD',
        'DCA',
      ],
      /\b(miami|orlando|nueva york|new york|las vegas|los angeles|estados unidos|san francisco)\b/,
    ],
    [
      'Europa',
      [
        'MAD',
        'BCN',
        'CDG',
        'ORY',
        'LHR',
        'LGW',
        'FCO',
        'MXP',
        'LIS',
        'AMS',
        'FRA',
        'MUC',
        'ATH',
        'IST',
        'VCE',
        'ZRH',
      ],
      /\b(madrid|barcelona|paris|londres|roma|europa|espana|italia|francia|portugal|alemania|grecia|lisboa)\b/,
    ],
  ];
  return (
    rules.find(([, codes]) => codes.includes(code))?.[0] ||
    rules.find(([, , pattern]) => pattern.test(name))?.[0] ||
    'Otros'
  );
}
function texts(value: unknown): string {
  return Array.isArray(value)
    ? value.map((x) => (typeof x === 'string' ? x : '')).join(' ')
    : str(value);
}
function monthText(date: string | null) {
  return date && /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? new Intl.DateTimeFormat('es-CO', {
        month: 'long',
        timeZone: 'UTC',
      }).format(new Date(date + 'T00:00:00Z'))
    : '';
}
function galleryDates(options: Option[]) {
  const dates = new Map<
    string,
    { departure: string | null; returnDate: string | null; text: string | null }
  >();
  for (const o of options) {
    const d = {
      departure: o.fecha_salida,
      returnDate: o.fecha_regreso,
      text: o.texto_fecha,
    };
    dates.set(JSON.stringify(d), d);
  }
  return [...dates.values()].sort(
    (a, b) =>
      (a.departure || '9999').localeCompare(b.departure || '9999') ||
      (a.returnDate || '').localeCompare(b.returnDate || '') ||
      (a.text || '').localeCompare(b.text || ''),
  );
}
type Price = {
  valor: number;
  moneda: string;
  unidad: string;
  ocupacion_base: number | null;
};
type City = { codigo: string | null; nombre: string | null };
type Option = {
  id: string;
  hotel: { id: string | null; nombre: string | null };
  habitacion: string | null;
  regimen: string | null;
  dias: number | null;
  noches: number | null;
  fecha_salida: string | null;
  fecha_regreso: string | null;
  texto_fecha: string | null;
  precio: Price;
};
type Group = {
  prioridad?: number;
  formato?: 'boletin';
  id: string;
  fuente: 'producto';
  titulo: string;
  origen: City;
  destino: City;
  tipo: OfferType;
  options: Option[];
};
type RecordOffer = OffersWorkspaceSnapshot['payload']['offers'][number];
type HotelPhoto = {
  nombre?: unknown;
  destino?: unknown;
  destino_hotel?: unknown;
  aprobado?: unknown;
  fotos_autorizadas?: unknown;
  fotos?: unknown;
};
export type GalleryFilters = {
  categoria?: Category;
  grupo?: string;
  search: string;
  destino: string;
  origen: string;
  regimen: string;
  tipo: '' | OfferType;
  orden: Order;
  page: number;
  limit: 12 | 24 | 48;
};
export type GalleryDetailFilters = { opcion: string; page: number };

function readQuery(
  input: unknown,
  allowed: readonly string[],
): Record<string, string> {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    bad('Consulta inválida.');
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (
      !allowed.includes(key) ||
      typeof value !== 'string' ||
      value.length > 240
    )
      bad('Filtro inválido: ' + key);
    out[key] = (value as string).trim();
  }
  return out;
}
function positiveInt(value: string | undefined, fallback: number, max: number) {
  if (!value) return fallback;
  if (
    !/^\d+$/.test(value) ||
    !Number.isSafeInteger(Number(value)) ||
    Number(value) < 1 ||
    Number(value) > max
  )
    bad('Paginación inválida.');
  return Number(value);
}
export function parseGalleryFilters(input: unknown = {}): GalleryFilters {
  const q = readQuery(input, [
    'search',
    'destino',
    'origen',
    'regimen',
    'tipo',
    'orden',
    'page',
    'limit',
    'categoria',
    'grupo',
  ]);
  const limit = positiveInt(q.limit, 12, 48);
  if (![12, 24, 48].includes(limit))
    bad('Elige 12, 24 o 48 ofertas por página.');
  if (q.tipo && !(types as readonly string[]).includes(q.tipo))
    bad('Tipo de plan inválido.');
  if (q.categoria && !(categories as readonly string[]).includes(q.categoria))
    bad('Categoría inválida.');
  if (q.orden && !(orders as readonly string[]).includes(q.orden))
    bad('Orden inválido.');
  return {
    ...(q.categoria ? { categoria: q.categoria as Category } : {}),
    ...(q.grupo ? { grupo: q.grupo } : {}),
    search: q.search || '',
    destino: q.destino || '',
    origen: q.origen || '',
    regimen: q.regimen || '',
    tipo: (q.tipo || '') as GalleryFilters['tipo'],
    orden: (q.orden || 'actualizacion') as Order,
    page: positiveInt(q.page, 1, 100000),
    limit: limit as GalleryFilters['limit'],
  };
}
export function parseGalleryDetailFilters(
  input: unknown = {},
): GalleryDetailFilters {
  const q = readQuery(input, ['opcion', 'page']);
  if (q.opcion && !/^popt_[a-f0-9]{28}$/.test(q.opcion))
    bad('Opción inválida.');
  return { opcion: q.opcion || '', page: positiveInt(q.page, 1, 100000) };
}

export function isGalleryOffer(o: RecordOffer) {
  const source = str(o.source).toUpperCase();
  // An explicitly saved, published derivative is an offer in the manager, not a live catalogue row.
  // Pilots and automatic/imported Hunter rows do not belong to the Product showcase.
  return (
    o.status === 'PUBLICADA_DEMO' &&
    o.archived !== true &&
    o.priceConfirmed === true &&
    o.availabilityConfirmed === true &&
    (!source.startsWith('CAZADOR') || source === 'CAZADOR_DIRECTO_V2') &&
    (!o.pilotReference || o.pilotEdited === true)
  );
}
function modelFor(snapshot: OffersWorkspaceSnapshot, now: number) {
  const offers = snapshot.payload.offers.filter(isGalleryOffer);
  const byId = new Map(
    offers.map((o) => ['p_' + Buffer.from(o.id).toString('base64url'), o]),
  );
  // Empty Hunter input and neutral Hunter-only config. Exactly the same Product option/message
  // code as /ofertas-api, but never a Hunter DB read, API call or historical rate serialization.
  const model = build({
    payload: { ...snapshot.payload, offers },
    rows: [],
    config: { hotels: [], services: { transferGroups: [] } },
    revision: snapshot.revision,
    now,
  });
  const groups = model.groups as Group[];
  // The existing commercial engine uses IATA as the fallback display name for Cali.
  // Only decorate the gallery projection, never mutate the model used for messages.
  return {
    model,
    byId,
    groups: groups.map((g) =>
      g.origen.codigo === 'CLO' && g.origen.nombre === 'CLO'
        ? { ...g, origen: { ...g.origen, nombre: 'Cali' } }
        : g,
    ),
  };
}
function priceKey(p: Price) {
  return [p.moneda, p.unidad, p.ocupacion_base ?? 'desconocida'].join('|');
}
function publicPrice(p: Price): Price {
  return {
    valor: p.valor,
    moneda: p.moneda,
    unidad: p.unidad,
    ocupacion_base: p.ocupacion_base ?? null,
  };
}
function pricesFor(options: Option[]): Price[] {
  const byBasis = new Map<string, Price>();
  for (const option of options) {
    const p = option.precio,
      key = priceKey(p),
      old = byBasis.get(key);
    if (!old || old.valor > p.valor) byBasis.set(key, publicPrice(p));
  }
  return [...byBasis.values()].sort((a, b) =>
    priceKey(a).localeCompare(priceKey(b)),
  );
}
function approvedPhoto(g: Group, hotels: readonly HotelPhoto[]) {
  const names = unique(g.options.map((o) => o.hotel.nombre));
  // Never imply that a multi-hotel offer is tied to just one hotel photograph.
  if (names.length !== 1 || g.options.some((o) => !o.hotel.nombre)) return null;
  const name = norm(names[0]);
  const matches = hotels.filter(
    (h) =>
      norm(h.nombre) === name &&
      name &&
      ((!!norm(g.destino.codigo) &&
        norm(h.destino_hotel) === norm(g.destino.codigo)) ||
        (!!norm(g.destino.nombre) &&
          norm(h.destino) === norm(g.destino.nombre))),
  );
  if (
    matches.length !== 1 ||
    matches[0].aprobado !== true ||
    matches[0].fotos_autorizadas !== true ||
    !Array.isArray(matches[0].fotos)
  )
    return null;
  for (const value of matches[0].fotos) {
    try {
      const url = new URL(str(value));
      if (
        url.protocol === 'https:' &&
        url.hostname === 'cdn.travelconline.com' &&
        !url.port &&
        !url.username &&
        !url.password
      )
        return url.href;
    } catch {
      /* Invalid URL: keep looking for an authorized asset. */
    }
  }
  return null;
}
const cityMatches = (c: City, value: string) =>
  !value || norm(c.codigo) === norm(value) || norm(c.nombre) === norm(value);

/** Display buckets only: no destination, option, price or commercial message is rewritten. */
function destinationBucket(g: Group, option: Option): string {
  const label = str(g.destino.nombre).trim() || str(g.destino.codigo).trim();
  if (galleryCategory(g.destino) === 'Punta Cana') {
    if (/\briu\b/i.test(str(option.hotel.nombre)) ||
      (!option.hotel.nombre && /\briu\b/i.test(g.titulo))) return 'RIU Punta Cana';
    return option.dias ? `Punta Cana ${option.dias} días` : 'Punta Cana';
  }
  if (galleryCategory(g.destino) === 'Suramérica') {
    const countries: [string, string[], RegExp][] = [
      ['Argentina', ['BUE', 'EZE', 'AEP', 'BRC'], /^(argentina|buenos aires|bariloche)$/],
      ['Brasil', ['RIO', 'GIG', 'SDU', 'GRU', 'SAO', 'FLN', 'IGU', 'SSA', 'REC', 'FOR', 'NAT', 'MCZ'], /^(brasil|rio de janeiro|sao paulo|salvador|florianopolis)$/],
      ['Bolivia', ['LPB', 'VVI'], /^(bolivia|la paz|santa cruz)$/],
      ['Chile', ['SCL'], /^(chile|santiago de chile)$/],
      ['Ecuador', ['UIO', 'GYE'], /^(ecuador|quito|guayaquil)$/],
      ['Perú', ['LIM', 'CUZ'], /^(peru|lima|cusco|cuzco)$/],
      ['Uruguay', ['MVD', 'PDP'], /^(uruguay|montevideo|punta del este)$/],
      ['Paraguay', ['ASU'], /^(paraguay|asuncion)$/],
    ];
    return countries.find(([, codes]) => codes.includes(str(g.destino.codigo).toUpperCase()))?.[0] ||
      countries.find(([, , pattern]) => pattern.test(norm(label)))?.[0] || label;
  }
  return label;
}

function filterOptions(g: Group, o: RecordOffer, q: GalleryFilters, includeGroup = true) {
  if (q.categoria && galleryCategory(g.destino) !== q.categoria) return [];
  if (
    !cityMatches(g.origen, q.origen) ||
    !cityMatches(g.destino, q.destino) ||
    (q.tipo && q.tipo !== g.tipo)
  )
    return [];
  const words = norm(q.search).split(' ').filter(Boolean);
  const common = [
    o.id,
    o.title,
    g.titulo,
    g.destino.nombre,
    g.destino.codigo,
    g.origen.nombre,
    g.origen.codigo,
    o.description,
    o.workbookSourceText,
    o.sourceText,
    o.sourceDatesText,
    texts(o.includes),
    texts(o.excludes),
    texts(o.itinerary),
  ]
    .map(str)
    .join(' ');
  return g.options.filter(
    (option) =>
      (!includeGroup || !q.grupo || norm(destinationBucket(g, option)) === norm(q.grupo)) &&
      (!q.regimen || norm(q.regimen) === norm(option.regimen)) &&
      words.every((word) =>
        norm(
          common +
            ' ' +
            str(option.hotel.nombre) +
            ' ' +
            [
              option.hotel.id,
              option.habitacion,
              option.regimen,
              option.fecha_salida,
              option.fecha_regreso,
              option.texto_fecha,
              monthText(option.fecha_salida),
              monthText(option.fecha_regreso),
              String(option.precio.valor),
              new Intl.NumberFormat('es-CO').format(option.precio.valor),
              option.precio.moneda,
            ]
              .map(str)
              .join(' '),
        ).includes(word),
      ),
  );
}

function bulletinMatchesGallery(g: Group, o: RecordOffer, q: GalleryFilters) {
  return g.formato === 'boletin' && (!q.categoria || q.categoria === 'Otros') &&
    cityMatches(g.origen, q.origen) && cityMatches(g.destino, q.destino) &&
    (!q.tipo || q.tipo === 'otro') && !q.grupo && !q.regimen &&
    (!q.search || (dailyBulletinSearch(q.search) && dailyBulletinTitle(g.titulo)) ||
      norm(q.search).split(' ').every(word => norm(str(o.title) + ' ' + g.titulo + ' ' + productBulletinMessage(o)).includes(word)));
}

function destinationSummaries(entries: { group: Group; options: Option[] }[]) {
  const buckets = new Map<string, { label: string; offers: Set<string>; options: Option[] }>();
  for (const { group, options } of entries) for (const option of options) {
    const label = destinationBucket(group, option);
    if (!label) continue;
    const key = norm(label);
    if (!buckets.has(key)) buckets.set(key, { label, offers: new Set(), options: [] });
    const bucket = buckets.get(key)!;
    bucket.offers.add(group.id);
    bucket.options.push(option);
  }
  return [...buckets.values()].sort((a, b) => a.label.localeCompare(b.label, 'es', { numeric: true })).map((bucket) => ({
    value: bucket.label,
    label: bucket.label,
    offerCount: bucket.offers.size,
    prices: pricesFor(bucket.options),
  }));
}
function cityChoices(groups: Group[], key: 'origen' | 'destino') {
  const choices = new Map<string, string>();
  for (const g of groups) {
    const city = g[key],
      label = str(city.nombre) || str(city.codigo);
    if (label) choices.set(label, label);
  }
  return [...choices.values()].sort((a, b) => a.localeCompare(b, 'es'));
}
function summary(
  g: Group,
  o: RecordOffer,
  options: Option[],
  hotels: readonly HotelPhoto[],
) {
  const names = unique(options.map((x) => x.hotel.nombre));
  const duration = unique(
    options.map((x) =>
      x.dias && x.noches
        ? `${x.dias} días / ${x.noches} noches`
        : x.noches
          ? `${x.noches} noches`
          : null,
    ),
  );
  const regimes = unique(options.map((x) => x.regimen));
  return {
    id: g.id,
    code: o.id,
    // This gallery is for employees; customer messages keep the commercial title.
    title: str(o.title).trim() || g.titulo,
    ...(g.formato === 'boletin' ? { format: 'boletin' as const } : {}),
    description: short(g.formato === 'boletin' ? productBulletinMessage(o) : str(o.description).trim(), 480),
    category: galleryCategory(g.destino),
    highlighted: (g.prioridad || 0) > 0,
    priority: g.prioridad || 0,
    includesPreview: short(
      [
        texts(o.includes) ? 'El plan incluye: ' + texts(o.includes) : '',
        texts(o.excludes) ? 'No incluye: ' + texts(o.excludes) : '',
      ]
        .filter(Boolean)
        .join('\n')
        .trim(),
      480,
    ),
    origin: g.origen,
    destination: g.destino,
    type: g.tipo,
    photoUrl: approvedPhoto(g, hotels),
    hotels: names.slice(0, 3),
    hotelCount: names.length,
    durations: duration.slice(0, 3),
    regimes: regimes.slice(0, 6),
    prices: pricesFor(options),
    optionCount: options.length,
    totalOptions: g.options.length,
    nextDeparture:
      options
        .map((x) => x.fecha_salida)
        .filter((x): x is string => !!x)
        .sort()[0] || null,
    updatedAt: str(o.updatedAt) || null,
    hasPaymentPlan: !!str(o.internalPaymentPlan).trim(),
    hasAssembly: !!str(o.internalAssembly).trim(),
  };
}
function compareSummary(
  a: ReturnType<typeof summary>,
  b: ReturnType<typeof summary>,
  order: Order,
  dailyBulletins: ReadonlySet<string>,
) {
  const byTitle = () =>
    a.title.localeCompare(b.title, 'es') || a.id.localeCompare(b.id);
  if (order === 'relevancia') return Number(dailyBulletins.has(b.id)) - Number(dailyBulletins.has(a.id)) || b.priority - a.priority || byTitle();
  if (order === 'nombre') return byTitle();
  if (order === 'salida')
    return (
      Number(!a.nextDeparture) - Number(!b.nextDeparture) ||
      (a.nextDeparture || '').localeCompare(b.nextDeparture || '') ||
      byTitle()
    );
  if (order === 'precio' || order === 'precio_desc') {
    // Numeric comparisons only within a comparable currency/unit/occupancy group.
    const ap = a.prices[0],
      bp = b.prices[0];
    if (ap && bp)
      return (
        priceKey(ap).localeCompare(priceKey(bp)) ||
        (order === 'precio' ? ap.valor - bp.valor : bp.valor - ap.valor) ||
        byTitle()
      );
    return Number(!ap) - Number(!bp) || byTitle();
  }
  const stamp = (x: string | null) => {
    const t = x ? Date.parse(x) : NaN;
    return Number.isFinite(t) ? t : 0;
  };
  return (
    (order === 'actualizacion_asc'
      ? stamp(a.updatedAt) - stamp(b.updatedAt)
      : stamp(b.updatedAt) - stamp(a.updatedAt)) || byTitle()
  );
}
export function listProductGallery(
  snapshot: OffersWorkspaceSnapshot,
  input: unknown = {},
  hotels: readonly HotelPhoto[] = [],
  now = Date.now(),
) {
  const q = parseGalleryFilters(input),
    { groups, byId } = modelFor(snapshot, now);
  // Renaming an internal label must not change the daily bulletin's relevance.
  const dailyBulletins = new Set(groups.filter(g => g.formato === 'boletin' && dailyBulletinTitle(g.titulo)).map(g => g.id));
  const facets = {
    destinations: cityChoices(groups, 'destino'),
    origins: cityChoices(groups, 'origen'),
    regimes: unique(groups.flatMap((g) => g.options.map((o) => o.regimen))),
    types: unique(groups.map((g) => g.tipo)),
  };
  // The complete filtered dataset, independent of page and the selected bucket.
  const destinations = destinationSummaries(groups.map((g) => ({
    group: g, options: filterOptions(g, byId.get(g.id)!, q, false),
  })));
  const rows = groups
    .flatMap((g) => {
      const o = byId.get(g.id)!;
      const options = filterOptions(g, o, q);
      return options.length || bulletinMatchesGallery(g, o, q) ? [summary(g, o, options, hotels)] : [];
    })
    .sort((a, b) => compareSummary(a, b, q.orden, dailyBulletins));
  const pageCount = Math.ceil(rows.length / q.limit),
    page = Math.min(q.page, Math.max(1, pageCount));
  return {
    revision: snapshot.revision,
    total: rows.length,
    page,
    limit: q.limit,
    pageCount,
    facets,
    destinationSummaries: destinations,
    items: rows.slice((page - 1) * q.limit, page * q.limit),
  };
}
function optionSummary(o: Option) {
  return {
    id: o.id,
    hotel: o.hotel.nombre,
    room: o.habitacion,
    regime: o.regimen,
    days: o.dias,
    nights: o.noches,
    departure: o.fecha_salida,
    returnDate: o.fecha_regreso,
    dateText: o.texto_fecha,
    price: publicPrice(o.precio),
  };
}
export function readProductGallery(
  snapshot: OffersWorkspaceSnapshot,
  id: string,
  input: unknown = {},
  now = Date.now(),
) {
  if (typeof id !== 'string' || !safeId.test(id))
    bad('Identificador de oferta inválido.');
  const q = parseGalleryDetailFilters(input),
    { groups, byId } = modelFor(snapshot, now);
  const g = groups.find((x) => x.id === id),
    o = byId.get(id);
  if (!g || !o) return missing();
  const selected = q.opcion ? g.options.find((x) => x.id === q.opcion) : null;
  if (q.opcion && !selected) return missing();
  const pageSize = 50,
    optionsPageCount = Math.ceil(g.options.length / pageSize),
    page = Math.min(q.page, Math.max(1, optionsPageCount));
  // Reuse eligible commercial options, but format the employee copy separately from the bot API.
  // Use all options for the complete message, regardless of the summaries pagination.
  const message = formatAdvisorMessage(o, selected ? [selected] : g.options);
  return {
    id: g.id,
    code: o.id,
    title: str(o.title).trim() || g.titulo,
    ...(g.formato === 'boletin' ? { format: 'boletin' as const } : {}),
    description: g.formato === 'boletin' ? '' : str(o.description),
    revision: snapshot.revision,
    dates: galleryDates(g.options),
    message,
    paymentPlan: str(o.internalPaymentPlan),
    assembly: str(o.internalAssembly),
    selectedOption: selected ? optionSummary(selected) : null,
    options: g.options
      .slice((page - 1) * pageSize, page * pageSize)
      .map(optionSummary),
    totalOptions: g.options.length,
    optionsPage: page,
    optionsPageCount,
  };
}
