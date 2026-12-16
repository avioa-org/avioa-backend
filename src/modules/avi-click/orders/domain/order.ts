import {
  normalizeDocumentLabels,
  birthDateSource,
  birthLabelSource,
  normalizeBirthDate,
  birthDateIssue,
} from '../../shared/passenger-input';
import { orderTemplate } from './order-template';
import { presentOrder } from './order-presentation';

export const fields = {
  agencia: ['agencia'],
  asesor: ['asesor', 'asesora', 'nombre del asesor', 'nombre de la asesora'],
  sucursal: ['sucursal', 'oficina'],
  tipo: ['tipo de reserva'],
  moneda: ['moneda'],
  compartido: ['compartido con (asesor)', 'compartido con'],
  asistido: ['asistido por (asistente)', 'asistido por'],
  canal: ['canal de venta', 'canal venga'],
  codigo: [
    'código itraffic',
    'codigo itraffic',
    'cídgo itraffic',
    'cidgo itraffic',
    'código itrafic',
    'codigo itrafic',
  ],
  ingreso: ['ingreso', 'abono'],
  pago: ['medio de pago', 'forma de pago'],
  fecha: ['fecha de viaje', 'fechas de viaje'],
  maxima: ['fecha máxima de pago', 'fecha maxima de pago'],
  adulto: ['valor por adulto', 'valor adulto'],
  nino: ['valor por niño', 'valor niño'],
  venta: ['valor venta', 'valor de venta', 'total'],
  operador: ['mayorista/operador', 'mayorista', 'operador'],
  hotel: ['hotel'],
  aerolinea: ['aerolínea', 'aerolinea', 'areolínea', 'areolinea'],
  tiquete: ['valor tiquete'],
  salida: ['ciudad de salida', 'ciudad saluda', 'ciudad salida', 'origen'],
  destino: ['destino'],
  itinerario: [
    'itinerario de vuelos directos',
    'itinerario de viaje',
    'itinerario',
    'vuelos',
  ],
  medica: ['asistencia médica', 'asistencia medica'],
  traslados: ['traslados'],
  equipaje: ['equipaje adicional'],
  asientos: ['selección de asientos', 'seleccion de asientos'],
  titular: ['titular'],
  telefono: ['teléfono', 'telefono', 'celular'],
  correo: ['correo electrónico', 'correo electronico', 'correo', 'email'],
  direccion: ['dirección', 'direccion'],
} as const;

export type Key = keyof typeof fields;

export const optionalRequestFields: readonly Key[] = ['asesor', 'sucursal'];
export type Passenger = {
  name: string;
  doc: string;
  birth: string;
  passport?: string;
  group?: string;
  raw: string;
};
export type OrderOverrides = {
  values?: Partial<Record<Key, string>>;
  groups?: Record<string, string>;
};
export const passengerId = (p: Passenger) =>
  p.name + '|' + p.doc + '|' + p.birth;
export const fieldLabels: Record<Key, string> = {
  agencia: 'Agencia',
  asesor: 'Asesor',
  sucursal: 'Sucursal',
  tipo: 'Tipo de reserva',
  moneda: 'Moneda',
  compartido: 'Compartido con (asesor)',
  asistido: 'Asistido por (asistente)',
  canal: 'Canal de venta',
  codigo: 'Código iTraffic',
  ingreso: 'Ingreso',
  pago: 'Medio de pago',
  fecha: 'Fecha de viaje (incluye año)',
  maxima: 'Fecha máxima de pago',
  adulto: 'Valor por adulto',
  nino: 'Valor por niño',
  venta: 'Valor Venta',
  operador: 'Mayorista/Operador',
  hotel: 'Hotel',
  aerolinea: 'Aerolínea',
  tiquete: 'Valor tiquete',
  salida: 'Ciudad de Salida',
  destino: 'Destino',
  itinerario: 'Itinerario de Vuelos Directos',
  medica: 'Asistencia médica',
  traslados: 'Traslados',
  equipaje: 'Equipaje adicional',
  asientos: 'Selección de asientos',
  titular: 'Titular',
  telefono: 'Teléfono',
  correo: 'Correo electrónico',
  direccion: 'Dirección',
};
const months: Record<string, number> = {
  enero: 1,
  febrero: 2,
  marzo: 3,
  abril: 4,
  mayo: 5,
  junio: 6,
  julio: 7,
  agosto: 8,
  septiembre: 9,
  setiembre: 9,
  octubre: 10,
  noviembre: 11,
  diciembre: 12,
};
const monthNames = Object.keys(months).join('|');
function dateParts(s: string) {
  const n = s.match(/\b(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})\b/);
  if (n) return [+n[3], +n[2], +n[1]];
  const w = s.match(
    new RegExp(
      `(\\d{1,2})\\s+(?:de\\s+)?(${monthNames})\\s+(?:de\\s+)?(\\d{4})`,
      'i',
    ),
  );
  return w ? [+w[3], months[w[2].toLowerCase()], +w[1]] : null;
}
function validDate(p: number[]) {
  const [y, m, d] = p;
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}
export function formatOrder(input: string, overrides: OrderOverrides = {}) {
  input = normalizeDocumentLabels(input);
  const values: Partial<Record<Key, string>> = {};
  const issues: string[] = [];
  const assigned = new Uint8Array(input.length);
  const passengers: Passenger[] = [];
  const additional: string[] = [];
  const unclassifiedPassengers: string[] = [];
  const hotelContexts: [number, string][] = [];
  const routeContexts: number[] = [];
  function cover(start: number, length: number) {
    assigned.fill(1, start, start + length);
  }
  function append(key: Key, v: string) {
    v = v.trim();
    if (!v) return;
    const current = values[key] || '';
    if (!current.split('\n').includes(v))
      values[key] = current ? current + '\n' + v : v;
  }
  function set(key: Key, v: string) {
    v = v
      .trim()
      .replace(/^\*\*\s*/, '')
      .replace(/\*\*$/, '')
      .trim();
    if (!v) return;
    if (values[key] && values[key] !== v) {
      issues.push(
        `${fields[key][0]}: valores contradictorios «${values[key]}» / «${v}».`,
      );
      values[key] = '';
      blocked.add(key);
    } else if (!blocked.has(key)) values[key] = v;
  }
  const blocked = new Set<Key>();

  const labels = Object.entries(fields)
    .flatMap(([k, aliases]) => aliases.map((a) => ({ k: k as Key, a })))
    .sort((a, b) => b.a.length - a.a.length);

  for (const match of input.matchAll(
    /^\s*(?:[-*]\s*)?(?:\*\*)?([^:\n]{1,65}):(?:\*\*)?[ \t]*([^\n]*)/gm,
  )) {
    const label = match[1].replace(/\*/g, '').trim().toLowerCase();
    const entry = labels.find((e) => e.a === label);
    if (entry) {
      if (entry.k === 'hotel' && match[2].trim())
        hotelContexts.push([match.index, match[2].replace(/\*+/g, '').trim()]);
      if (['hotel', 'itinerario', 'fecha'].includes(entry.k))
        append(entry.k, match[2]);
      else set(entry.k, match[2]);
      cover(match.index, match[0].length);
    }
  }
  // Accept explicit fields typed without a colon, including common label typos.
  for (const m of input.matchAll(/^[ \t]*([^\n]+)$/gm)) {
    if (assigned.slice(m.index, m.index + m[0].length).some(Boolean)) continue;
    const clean = m[1].replace(/\*+/g, '').trim();
    const entry = labels.find((e) => clean.toLowerCase().startsWith(e.a + ' '));
    if (entry) {
      const value = clean.slice(entry.a.length).trim();
      if (value) {
        if (entry.k === 'hotel') hotelContexts.push([m.index, value]);
        if (['hotel', 'itinerario', 'fecha'].includes(entry.k))
          append(entry.k, value);
        else set(entry.k, value);
        cover(m.index, m[0].length);
      }
    }
  }
  // Explicit passenger field blocks, such as Nombre: ... / Documento: ... / FN: ...
  for (const m of input.matchAll(
    /(?:Nombre(?: completo)?|Pasajero)\s*:\s*([^\n]+)\n\s*(?:Cédula|Cedula|Documento|CC|TI|RC|CE)\s*:\s*([^\n]+)(?:\n\s*(?:Fecha de nacimiento|FN)\s*:\s*([^\n]+))?/gi,
  )) {
    if (assigned.slice(m.index, m.index + m[0].length).some(Boolean)) continue;
    passengers.push({
      name: m[1].trim(),
      doc: m[2].trim(),
      birth: m[3]?.trim() || '',
      raw: m[0],
    });
    cover(m.index, m[0].length);
  }
  // Support comma-separated, CC/FN, passport, and natural-language passenger data.
  const birthPattern = `(?:${birthDateSource}|\\d{8}(?!\\d))`;
  const patterns = [
    new RegExp(
      `([\\p{L}][\\p{L} .'-]*?)(?:[ \\t]*,[ \\t]*|[ \\t]+)(?:cc|cédula|cedula|documento|ti|rc|ce)[ \\t]*[:#]?[ \\t]*([\\w.-]+)(?:[ \\t]+(?:pasaporte)[ \\t]*[:#]?[ \\t]*([\\w.-]+))?(?:\\s*[,;—-]?\\s*(?:${birthLabelSource}\\s*:?\\s*)?(${birthPattern}))?`,
      'giu',
    ),
    new RegExp(
      `([\\p{L}][\\p{L} .'-]*?)\\s+(\\d{5,})\\s*[,;—-]?\\s*(?:${birthLabelSource})\\s*:?\\s*(${birthPattern})`,
      'giu',
    ),
    new RegExp(
      `([\\p{L}][\\p{L} .'-]*?),\\s*(?:(?:cc|cédula|cedula|documento|ti|rc|ce)\\s*[:#]?\\s*)?([\\w.-]*\\d[\\w.-]*),\\s*(?:${birthLabelSource}\\s*:?[ ]*)?(${birthPattern})`,
      'giu',
    ),
  ];
  for (let pi = 0; pi < patterns.length; pi++)
    for (const m of input.matchAll(patterns[pi])) {
      if (assigned.slice(m.index, m.index + m[0].length).some(Boolean))
        continue;
      const name = m[1].trim().replace(/^y\s+/i, '');
      const prefix = input.slice(0, m.index);
      const headings = [
        ...prefix.matchAll(
          /(?:^|\n|\b)(Adultos|Niños|Ninos)\s*:?[ \t]*(?:\n|$)/gi,
        ),
      ];
      const nearest = headings.at(-1);
      const lastSection = prefix.lastIndexOf('## ');
      const group =
        nearest && nearest.index >= lastSection
          ? /^adult/i.test(nearest[1])
            ? 'adultos'
            : 'ninos'
          : undefined;
      passengers.push({
        name,
        doc: m[2],
        birth: (pi === 0 ? m[4] : m[3]) || '',
        passport: pi === 0 ? m[3] : undefined,
        group,
        raw: m[0],
      });
      cover(m.index, m[0].length);
    }
  // Consume only known headings, not passenger data that failed to parse.
  for (const m of input.matchAll(
    /^(?:\*\*)?(?:INFORMACIÓN PASAJEROS(?:\s*\([^\n]*?\))?|INFORMACION PASAJEROS|Pasajeros|Adultos|Niños|Ninos)(?:\*\*)?\s*:?\s*(?:\*\*)?[ \t]*$/gim,
  ))
    cover(m.index, m[0].length);
  for (const passenger of passengers) {
    if (passenger.birth) {
      const normalized = normalizeBirthDate(passenger.birth);
      if (normalized) passenger.birth = normalized;
      else issues.push(birthDateIssue(passenger.birth));
    }
  }
  // Merge repeated passenger information across replies without duplicating the person.
  for (let i = passengers.length - 1; i >= 0; i--) {
    for (let j = 0; j < i; j++) {
      const a = passengers[j],
        b = passengers[i];
      if (a.doc === b.doc && a.name === b.name) {
        if (a.birth && b.birth && a.birth !== b.birth) {
          issues.push(
            `Fechas de nacimiento contradictorias para ${a.name}: ${a.birth} / ${b.birth}.`,
          );
          continue;
        }
        if (a.passport && b.passport && a.passport !== b.passport) {
          issues.push(
            `Pasaportes contradictorios para ${a.name}: ${a.passport} / ${b.passport}.`,
          );
          continue;
        }
        a.birth = a.birth || b.birth;
        a.passport = a.passport || b.passport;
        a.group = a.group || b.group;
        passengers.splice(i, 1);
        break;
      }
    }
  }
  // Natural-language patterns consume only anchored, explicit relationships.
  const rules: [Key, RegExp][] = [
    [
      'fecha',
      new RegExp(
        `\\b(?:viajan|viaje|viajar|viajamos)\\s+(?:del?\\s+)?(\\d{1,2}\\s+al\\s+\\d{1,2}\\s+(?:de\\s+)?(?:${monthNames})(?:\\s+(?:de\\s+)?\\d{4})?)`,
        'gi',
      ),
    ],
    [
      'destino',
      /\b(?:viajan|viaje|viajar|viajamos)\s+[^,;\n]*?\s+a\s+([\p{L}][\p{L} '-]*?)(?=\s+desde\b|[,;\n]|$)/giu,
    ],
    [
      'salida',
      /\bdesde\s+([\p{L}][\p{L} '-]*?)(?=\s+(?:hotel|operador|asesor|pagan|total)\b|[,;\n]|$)/giu,
    ],
    [
      'hotel',
      /\bhotel\s+(?!:)([\p{L}\d][\p{L}\d .'-]*?)(?=\s+(?:operador|mayorista|asesor|pagan|total|ingreso|abono)\b|[,;\n]|$)/giu,
    ],
    [
      'operador',
      /\b(?:operador|mayorista)\s+(?!:)([\p{L}\d][\p{L}\d .'-]*?)(?=\s+(?:hotel|asesor|pagan|total|ingreso|abono)\b|[,;\n]|$)/giu,
    ],
    [
      'asesor',
      /\basesor(?:a)?\s+(?!:)([\p{L}][\p{L} .'-]*?)(?=\s+(?:pagan|pago|total|hotel|operador|ingreso|abono)\b|[,;\n]|$)/giu,
    ],
    [
      'pago',
      /\b(?:pagan|medio de pago|pago por|pagan por|forma de pago)\s+(?!:)(transferencia|pse|efectivo|tarjeta(?:\s+de\s+(?:crédito|debito|débito|credito))?)/giu,
    ],
    [
      'venta',
      /\b(?:total|valor(?:\s+de)?\s+venta)\s+(?!:)(\$?\s*\d[\d.,'’]*(?:\s*(?:COP|USD|EUR))?)/gi,
    ],
    [
      'ingreso',
      /\b(?:ingreso|abono)\s+(?:de\s+)?(?!:)(\$?\s*\d[\d.,'’]*(?:\s*(?:COP|USD|EUR))?)/gi,
    ],
  ];
  for (const [key, regex] of rules)
    for (const m of input.matchAll(regex)) {
      // Destination may overlap date phrase, its value itself may not overlap another field.
      const valueStart = m.index + m[0].lastIndexOf(m[1]);
      if (assigned.slice(valueStart, valueStart + m[1].length).some(Boolean))
        continue;
      if (key === 'ingreso' || key === 'venta')
        set(key, m[1].replace(/[,.]+$/, ''));
      else set(key, m[1]);
      if (key === 'destino') {
        cover(valueStart, m[1].length);
        const a = m[0].lastIndexOf(' a ');
        if (a >= 0) cover(m.index + a, 3);
      } else cover(m.index, m[0].length);
    }
  // Preserve every explicitly dated route as an itinerary segment.
  const segments: string[] = [];
  const routeRegex = new RegExp(
    `^[ \t]*(\\d{1,2}\\s+(?:de\\s+)?(?:${monthNames})(?:\\s+(?:de\\s+)?\\d{4})?)[ \t]+([^\\n]+?[ \t]+[-–—][ \t]+[^\\n]+)[ \t]*$`,
    'gmi',
  );
  for (const m of input.matchAll(routeRegex)) {
    segments.push(m[0].trim());
    routeContexts.push(m.index);
    append('fecha', m[1]);
    append('itinerario', m[0].trim());
    cover(m.index, m[0].length);
  }
  // Named accommodation blocks and locator lines retain their source order.
  const hotelLines: [number, string][] = [];
  const locatorLines: [number, string][] = [];
  for (const m of input.matchAll(
    /^[ \t]*(?:\*\*)?(?:Hotel|Alojamiento)?[ \t]*:?([ \t]*(?:IBEROSTAR|RIU|DREAMS|SECRETS|HYATT|HILTON|MARRIOTT|IBIS|DECAMERON|BAHIA PRINCIPE)\b[^\n]*)(?:\*\*)?[ \t]*$/gim,
  )) {
    if (assigned.slice(m.index, m.index + m[0].length).some(Boolean)) continue;
    hotelLines.push([m.index, m[1].replace(/\*+/g, '').trim()]);
    cover(m.index, m[0].length);
  }
  for (const m of input.matchAll(
    /(?:Localizador|Código de reserva|Codigo de reserva|Reserva #)[ \t]*:[ \t]*(?:\n[ \t]*)?([\w-]+)/gi,
  )) {
    if (assigned.slice(m.index, m.index + m[0].length).some(Boolean)) continue;
    locatorLines.push([m.index, 'Localizador: ' + m[1]]);
    cover(m.index, m[0].length);
  }
  const events = [
    ...hotelLines.map(([pos, value]) => ({ pos, value, kind: 'hotel' })),
    ...hotelContexts.map(([pos, value]) => ({
      pos,
      value,
      kind: 'hotelContext',
    })),
    ...routeContexts.map((pos) => ({ pos, value: '', kind: 'route' })),
    ...locatorLines.map(([pos, value]) => ({ pos, value, kind: 'locator' })),
  ].sort((a, b) => a.pos - b.pos);
  let context = '';
  for (const event of events) {
    if (event.kind === 'hotel') {
      context = 'hotel';
      append('hotel', event.value);
    } else if (event.kind === 'hotelContext') context = 'hotel';
    else if (event.kind === 'route') context = 'itinerario';
    else if (context === 'hotel') append('hotel', event.value);
    else if (context === 'itinerario') append('itinerario', event.value);
    else additional.push(event.value);
  }
  // Conventional greetings and the reservation request are template wording, not missing data.
  for (const m of input.matchAll(
    /\b(?:Cordial saludo|Muchas gracias|Feliz día|Solicito amablemente|(?:y\s+)?reserva del siguiente plan)\b[.!,:]?/gi,
  ))
    cover(m.index, m[0].length);
  for (const m of input.matchAll(
    /\bSolicito(?:\s+amablemente)?[ \t]+ingreso(?:[ \t]+de)?[ \t]+/gi,
  ))
    cover(m.index, m[0].length);

  for (const [key, value] of Object.entries(overrides.values || {})) {
    values[key as Key] = value;
    blocked.delete(key as Key);
  }

  const adult: string[] = [];
  const child: string[] = [];

  for (const p of passengers) {
    const line = `${p.name}, ${p.doc}${p.passport ? ' / PASAPORTE ' + p.passport : ''}, ${p.birth}`;
    const birth = dateParts(p.birth);
    const group = overrides.groups?.[passengerId(p)] || p.group;
    if (birth && !validDate(birth))
      issues.push(`Fecha de nacimiento inválida: ${line}.`);
    p.group = group;
    if (group === 'adultos') adult.push(line);
    else if (group === 'ninos') child.push(line);
    else unclassifiedPassengers.push(line);
  }

  for (const k of ['fecha', 'maxima'] as Key[]) {
    for (const m of (values[k] || '').matchAll(
      /\b\d{1,2}[/-]\d{1,2}[/-]\d{4}\b/g,
    )) {
      const p = dateParts(m[0]);
      if (p && !validDate(p))
        issues.push(`${fields[k][0]}: fecha inválida «${m[0]}».`);
    }
  }

  const consolidator =
    /\b(?:servicios(?: adicionales)?\s+(?:tomados|reservados|comprados)\s+(?:por|en)|(?:se tomaron|se reservaron)\s+por)\s+(?:el\s+)?consolidador\b/i.test(
      input,
    );
  const serviceKeys: readonly Key[] = [
    'medica',
    'traslados',
    'equipaje',
    'asientos',
  ];
  const templateLabels: Record<string, Key> = {
    AGENCIA: 'agencia',
    ASESOR: 'asesor',
    SUCURSAL: 'sucursal',
    'TIPO DE RESERVA': 'tipo',
    MONEDA: 'moneda',
    'COMPARTIDO CON (ASESOR)': 'compartido',
    'ASISTIDO POR (ASISTENTE)': 'asistido',
    'Canal de venta': 'canal',
    'Código iTraffic': 'codigo',
    Ingreso: 'ingreso',
    'Medio de pago': 'pago',
    'Fecha de viaje': 'fecha',
    'Fecha máxima de pago': 'maxima',
    'Valor por adulto': 'adulto',
    'Valor por niño': 'nino',
    'Valor Venta': 'venta',
    'Mayorista/Operador': 'operador',
    Hotel: 'hotel',
    Aerolínea: 'aerolinea',
    'Valor tiquete': 'tiquete',
    'Ciudad de Salida': 'salida',
    Destino: 'destino',
    'Asistencia médica': 'medica',
    Traslados: 'traslados',
    'Equipaje adicional': 'equipaje',
    'Selección de asientos': 'asientos',
    Titular: 'titular',
    Teléfono: 'telefono',
    'Correo electrónico': 'correo',
    Dirección: 'direccion',
  };
  const text = orderTemplate
    .split('\n')
    .map((templateLine) => {
      const field = templateLine.match(/^(.*?\*\*([^*]+):\*\*)(?:[^]*?)(\\?)$/);
      const key = field ? templateLabels[field[2]] : undefined;
      if (field && key) {
        const value =
          consolidator && serviceKeys.includes(key) ? '' : values[key] || '';
        return field[1] + (value ? ' ' + value : '') + field[3];
      }
      if (templateLine === '-   **Itinerario de Vuelos Directos**')
        return (
          templateLine + (values.itinerario ? '\n' + values.itinerario : '')
        );
      if (
        templateLine ===
        '**Formato separado por comas:** Nombre, cédula, fecha de nacimiento'
      )
        return (
          templateLine +
          (unclassifiedPassengers.length
            ? '\n' + unclassifiedPassengers.join('\n')
            : '')
        );
      if (templateLine === '### Adultos')
        return templateLine + (adult.length ? '\n' + adult.join('\n') : '');
      if (templateLine === '### Niños')
        return templateLine + (child.length ? '\n' + child.join('\n') : '');
      return templateLine;
    })
    .join('\n');
  const defaults = new Set<Key>([
    'agencia',
    'medica',
    'traslados',
    'equipaje',
    'asientos',
  ]);
  const missing = (Object.keys(fields) as Key[]).filter(
    (k) =>
      !defaults.has(k) &&
      !optionalRequestFields.includes(k) &&
      !values[k] &&
      !(k in (overrides.values || {})),
  );

  const displayValues = Object.fromEntries(
    Object.entries(templateLabels).map(([label, key]) => [
      label,
      consolidator && serviceKeys.includes(key) ? '' : values[key] || '',
    ]),
  );
  const presentation = presentOrder(orderTemplate, displayValues, {
    '-   **Itinerario de Vuelos Directos**': values.itinerario
      ? [values.itinerario]
      : [],
    '**Formato separado por comas:** Nombre, cédula, fecha de nacimiento':
      unclassifiedPassengers,
    '### Adultos': adult,
    '### Niños': child,
  });
  return { text, warnings: issues, values, passengers, missing, presentation };
}
