import {
  birthDateIssue,
  birthDateSource,
  birthLabelSource,
  normalizeBirthDate,
  normalizeDocumentLabels,
} from '../../shared/passenger-input';

export type Advisor = {
  id: string;
  name: string;
  label: string;
  emails: string[];
  phone: string;
};

export type ClientChoices = Record<string, string>;

export type ClientChoice = { key: string; value: string; label: string };

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const proper = (s: string) =>
  s
    .toLocaleLowerCase('es')
    .replace(/(^|[\s'-])\p{L}/gu, (c) => c.toLocaleUpperCase('es'));
const datePattern = new RegExp(`\\b${birthDateSource}\\b`, 'gi');
const given = new Set(
  'maria maría marcela camila carlos juan jose josé jesus jesús andres andrés felipe santiago david luis miguel angel ángel antonio manuel alberto eduardo alejandro fernando enrique javier ricardo sebastian sebastián daniel francisco pablo pedro julian julián esteban guillermo roberto claudia carolina alejandra paola liliana adriana beatriz ana laura patricia sofia sofía elena isabel teresa natalia luisa valentina veronica verónica diana monica mónica sandra gabriela cristina andrea viviana catalina cecilia lucia lucía'.split(
    ' ',
  ),
);
function splitName(full: string) {
  const tokens = full.trim().split(/\s+/);
  const units: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (/^(de|del)$/i.test(tokens[i]) && i + 1 < tokens.length) {
      let part = tokens[i++];
      if (/^(la|los|las)$/i.test(tokens[i]) && i + 1 < tokens.length)
        part += ' ' + tokens[i++];
      part += ' ' + tokens[i];
      units.push(part);
    } else units.push(tokens[i]);
  }
  if (units.length === 1) return { name: proper(units[0]), surname: '' };
  let n = 1;
  if (units.length === 2) n = 1;
  else if (units.length === 3)
    n =
      given.has(units[1].toLowerCase()) ||
      /^(de jes[uú]s|del carmen)$/i.test(units[1])
        ? 2
        : 1;
  else {
    n = units.length - 2;
    if (
      units
        .slice(0, -1)
        .every(
          (x, i) =>
            i === 0 ||
            given.has(x.toLowerCase()) ||
            /^(de jes[uú]s|del carmen)$/i.test(x),
        )
    )
      n = units.length - 1;
  }
  return {
    name: proper(units.slice(0, n).join(' ')),
    surname: proper(units.slice(n).join(' ')),
  };
}
const typeRegex =
  /\b(?:tarjeta\s+de\s+identidad|registro\s+civil|pasaporte|passport|cédula|cedula|c\.?\s*c\.?|t\.?\s*i\.?|r\.?\s*c\.?|nie)\b\.?/gi;
function docType(raw: string) {
  const key = normalize(raw).replace(/ /g, '');
  if (['ti', 'tarjetadeidentidad'].includes(key)) return 'TI';
  if (['rc', 'registrocivil'].includes(key)) return 'RC';
  if (['passport', 'pasaporte'].includes(key)) return 'PASSPORT';
  if (key === 'nie') return 'NIE';
  return 'CC';
}
export function formatClients(
  input: string,
  choices: ClientChoices = {},
  advisors: readonly Advisor[] = [],
) {
  input = normalizeDocumentLabels(input);
  const answer = (clarification: string, options: ClientChoice[] = []) => ({
    text: readable(clarification),
    warnings: [] as string[],
    clarification: true,
    options,
  });
  const refs: { start: number; end: number; query: string }[] = [];
  for (const m of input.matchAll(/\basesor(?:a)?\s*:?\s*/gi)) {
    const start = m.index;
    const tail = input.slice(start + m[0].length);
    const raw = tail
      .split(/[\n,;|/]/)[0]
      .replace(/\s+(?:CC|FN|Documento|Fecha|Pasajero)\b.*$/i, '')
      .trim();
    const tokens = raw.split(/\s+/);
    let count = 0;
    for (let n = 1; n <= tokens.length; n++) {
      const q = normalize(tokens.slice(0, n).join(' '));
      if (
        advisors.some(
          (a) =>
            q &&
            q.split(' ').every((t) => normalize(a.name).split(' ').includes(t)),
        )
      )
        count = n;
    }
    const query = count ? tokens.slice(0, count).join(' ') : raw;
    const end = start + m[0].length + query.length;
    refs.push({ start, end, query });
  }
  // Replace dates before treating slashes and hyphens as record separators.
  let clean = input;
  for (let i = refs.length - 1; i >= 0; i--) {
    const r = refs[i];
    clean =
      clean.slice(0, r.start) +
      ' ADVISOR_TOKEN_' +
      i +
      ' ' +
      clean.slice(r.end);
  }
  const dateTokens: Record<string, { raw: string; normalized: string }> = {};
  let serial = 0;
  const maskDate = (raw: string) => {
    const key = `DATE_TOKEN_${serial++}`;
    dateTokens[key] = { raw, normalized: normalizeBirthDate(raw) };
    return key;
  };
  clean = clean.replace(
    new RegExp(`(\\b${birthLabelSource}\\s*:?\\s*)(\\d{8})(?!\\d)`, 'gi'),
    (_, label: string, raw: string) => label + maskDate(raw),
  );
  clean = clean.replace(datePattern, maskDate);
  const readable = (text: string) =>
    text
      .replace(/DATE_TOKEN_\d+/g, (key) => dateTokens[key]?.raw || '')
      .replace(
        /ADVISOR_TOKEN_(\d+)/g,
        (_, i) => 'asesor ' + (refs[+i]?.query || ''),
      );
  // Advisor references are positioned by source line to associate multiple advisers safely.
  const sourceLines = input.split('\n');
  const refLine = (ref: (typeof refs)[number]) =>
    input.slice(0, ref.start).split('\n').length - 1;
  const resolved = new Map<number, { email: string; phone: string }>();
  for (let i = 0; i < refs.length; i++) {
    const ref = refs[i],
      q = normalize(ref.query);
    let matches = advisors.filter(
      (a) =>
        q &&
        q.split(' ').every((t) => normalize(a.name).split(' ').includes(t)),
    );
    const exact = matches.filter((a) => normalize(a.name) === q);
    if (exact.length) matches = exact;
    const key = 'advisor:' + q;
    if (choices[key]) matches = matches.filter((a) => a.id === choices[key]);
    if (!matches.length)
      return answer(
        `No encontré al asesor ${ref.query} en la base de conocimiento. Verifica el nombre del asesor.`,
      );
    if (matches.length > 1)
      return answer(
        `¿A cuál asesor te refieres con «${ref.query}»?`,
        matches.map((a) => ({
          key,
          value: a.id,
          label: proper(a.name) + ' · ' + a.label.split('-')[0].trim(),
        })),
      );
    const a = matches[0];
    const emailKey = 'email:' + a.id;
    const email =
      choices[emailKey] && a.emails.includes(choices[emailKey])
        ? choices[emailKey]
        : a.emails.length === 1
          ? a.emails[0]
          : '';
    if (!email)
      return answer(
        `La base contiene dos correos distintos para ${proper(a.name)}. ¿Cuál debo usar?`,
        a.emails.map((email) => ({
          key: emailKey,
          value: email,
          label: email,
        })),
      );
    resolved.set(i, { email, phone: a.phone });
  }
  type Passenger = {
    name: string;
    surname: string;
    type: string;
    doc: string;
    birth: string;
    line: number;
    raw: string;
    advisorIndex?: number;
  };
  const passengers: Passenger[] = [];
  // Explicit Nombre / Apellidos field blocks are preserved rather than re-split.
  const blocks: { raw: string; start: number }[] = [];
  const blockRegex =
    /(?:Nombre(?: completo)?|Nombres?)\s*:\s*[^\n]+(?:\n\s*(?:Apellidos?|Documento(?:\s*\(tipo\))?|Número de documento|Numero de documento|CC|TI|RC|Pasaporte|FN|Fecha de nacimiento)\s*:\s*[^\n]*)*/gi;
  for (const m of clean.matchAll(blockRegex))
    blocks.push({ raw: m[0], start: m.index });
  const used = new Set<string>();
  let pendingOptions: ClientChoice[] = [];
  function parse(
    raw: string,
    line: number,
    explicit?: { name: string; surname: string },
  ) {
    let part = raw.trim();
    if (!part) return;
    const advisorMarkers = [...part.matchAll(/ADVISOR_TOKEN_(\d+)/g)];
    if (advisorMarkers.length > 1)
      return `Confirma el asesor correspondiente a «${raw}».`;
    const advisorIndex = advisorMarkers.length
      ? +advisorMarkers[0][1]
      : undefined;
    part = part.replace(/ADVISOR_TOKEN_\d+/g, ' ').trim();
    if (!part) return;
    part = part.replace(/^(?:urgente|reserva|cotizaci[oó]n)\s*[:,;-]?\s*/i, '');
    const dates = [...part.matchAll(/DATE_TOKEN_\d+/g)];
    if (dates.length > 1)
      return `Hay varias fechas para «${raw}». Confirma la fecha de nacimiento.`;
    const date = dates.length ? dateTokens[dates[0][0]] : undefined;
    if (date && !date.normalized) return birthDateIssue(date.raw);

    const birth = date?.normalized || '';

    part = part
      .replace(/DATE_TOKEN_\d+/g, ' ')
      .replace(new RegExp(`\\b${birthLabelSource}\\s*:?`, 'gi'), ' ');

    let types = [...part.matchAll(typeRegex)];
    let selectedDocument: { type: string; doc: string } | undefined;

    if (types.length > 1) {
      const prefix = part
        .slice(0, types[0].index)
        .replace(/[,;:]/g, ' ')
        .trim();
      const candidates = types.map((t, i) => {
        const tail = part.slice(
          t.index + t[0].length,
          types[i + 1]?.index ?? part.length,
        );

        const number =
          tail
            .match(/^\s*[:#,/-]?\s*([A-Z0-9][\w.-]*(?:[ ]+\d[\w.-]*)*)/i)?.[1]
            ?.replace(/[.\s_/-]/g, '') || '';
        return { type: docType(t[0]), doc: number };
      });

      const key = 'document:' + normalize(raw);
      const passports = candidates.filter((d) => d.type === 'PASSPORT');
      const uniquePassports = [
        ...new Map(passports.map((d) => [d.doc, d])).values(),
      ];
      const selected =
        uniquePassports.length === 1
          ? uniquePassports[0]
          : candidates.find((d) => choices[key] === d.type + ':' + d.doc);

      if (!selected) {
        pendingOptions = candidates.map((d) => ({
          key,
          value: d.type + ':' + d.doc,
          label: (d.type === 'PASSPORT' ? 'Pasaporte' : d.type) + ' ' + d.doc,
        }));
        return `Para ${proper(prefix)} recibí ${pendingOptions.map((o) => o.label).join(' y ')}. ¿Cuál documento quieres usar en el registro?`;
      }
      selectedDocument = selected;
      part = prefix;
      types = [];
    }
    const type =
      selectedDocument?.type || (types.length ? docType(types[0][0]) : 'CC');
    let doc = selectedDocument?.doc || '';

    if (types.length) {
      const after = part.slice(types[0].index + types[0][0].length);
      const m = after.match(
        /^\s*[:#,/-]?\s*([A-Z0-9][\w.-]*(?:[ ]+\d[\w.-]*)*)/i,
      );

      if (m) {
        doc = m[1].trim().replace(/[.\s_/-]/g, '');
        part =
          part.slice(0, types[0].index) +
          part.slice(types[0].index + types[0][0].length + m[0].length);
      } else part = part.replace(types[0][0], ' ');
    } else if (!selectedDocument) {
      const m = part.match(/\b\d[\d. -]*\d\b|\b\d\b/);
      if (m) {
        doc = m[0].replace(/[.\s/-]/g, '');
        part = part.replace(m[0], ' ');
      }
    }

    part = part
      .replace(
        /\b(?:número de documento|numero de documento|documento|nombre completo|nombre|nombres|apellidos|pasajeros?)\b\s*:?/gi,
        ' ',
      )
      .replace(/[,:;|/—–-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!part && !explicit) return;
    if (
      !explicit &&
      (/\d|@/.test(part) ||
        /\b(?:reserva|cotizaci[oó]n|urgente|vuelo|viaje|viajan|destino|cartagena|panam[aá]|itinerario|salida|hotel|observaciones)\b/i.test(
          part,
        ))
    )
      return `No puedo distinguir con seguridad los datos del pasajero en «${raw}». Confirma su nombre, documento y fecha de nacimiento.`;
    const names = explicit || splitName(part);
    if (!names.name) return;
    const key = [names.name, names.surname, doc, birth].join('|');
    if (!used.has(key)) {
      passengers.push({ ...names, type, doc, birth, line, raw, advisorIndex });
      used.add(key);
    }
  }
  for (const b of blocks) {
    const entries = Object.fromEntries(
      [...b.raw.matchAll(/^\s*([^:\n]+):\s*([^\n]*)/gm)].map((m) => [
        normalize(m[1]),
        m[2].trim(),
      ]),
    );
    const full =
      entries['nombre completo'] ||
      entries['nombre'] ||
      entries['nombres'] ||
      '';
    const explicit = entries['apellidos']
      ? { name: proper(full), surname: proper(entries['apellidos']) }
      : splitName(full);
    const type = entries['documento tipo'] || entries.documento || '';
    const doc =
      entries['numero de documento'] ||
      entries.cc ||
      entries.ti ||
      entries.rc ||
      entries.pasaporte ||
      '';
    const born = entries.fn || entries['fecha de nacimiento'] || '';
    const passport = entries.pasaporte || entries.passport || '';
    const raw = `${full} ${type || (entries.ti ? 'TI' : entries.rc ? 'RC' : entries.pasaporte && !entries.cc && !entries['numero de documento'] ? 'PASSPORT' : 'CC')} ${doc}${passport && doc !== passport ? ' PASSPORT ' + passport : ''} ${born}`;
    const problem = parse(
      raw,
      clean.slice(0, b.start).split('\n').length - 1,
      explicit,
    );
    if (problem) return answer(problem, pendingOptions);
    clean = clean.replace(b.raw, '\n'.repeat(b.raw.split('\n').length - 1));
  }
  for (const [lineNo, rawLine] of clean.split('\n').entries()) {
    const line = rawLine.replace(/\*+/g, '').replace(/\\+$/, '').trim();
    if (
      /^(?:informaci[oó]n\s+pasajeros(?:\s*\([^)]*\))?|pasajeros|datos de pasajeros)\s*:?$/i.test(
        line,
      )
    )
      continue;
    if (!line.trim()) continue;
    if (
      /^(?:ruta|fecha de viaje|itinerario|observaciones|viaje)\s*:/i.test(
        line,
      ) &&
      !/\b(?:CC|TI|RC|FN|PASSPORT|pasaporte)\b/i.test(line)
    )
      continue;
    // Multiple passengers on one line are separated at completed birth dates.
    const spans = line.match(
      /[^]*?DATE_TOKEN_\d+(?:\s*[,;]?\s*ADVISOR_TOKEN_\d+)?(?=\s*(?:[,;/|—–-]|[\p{L}]|$))|[^]+$/gu,
    ) || [line];
    for (const span of spans) {
      const parts = span
        .split(/[,;|/]|\s[—–-]\s/)
        .map((x) => x.trim())
        .filter(Boolean);
      // Separators within one passenger remain connected when a document/date fragment is present.
      const containsOnlyFragment = (x: string) =>
        /^(?:DATE_TOKEN_\d+|ADVISOR_TOKEN_\d+|(?:FN|CC|C\.C|TI|RC|PASSPORT|pasaporte|Documento|nació|nacio)\b|\d)/i.test(
          x,
        );
      let combined = '';
      for (const part of parts) {
        if (
          !combined ||
          containsOnlyFragment(part) ||
          (!/DATE_TOKEN_|\d|\b(?:CC|TI|RC|PASSPORT)\b/i.test(combined) &&
            combined.trim().split(/\s+/).length < 2)
        )
          combined += (combined ? ' ' : '') + part;
        else {
          const problem = parse(combined, lineNo);
          if (problem) return answer(problem, pendingOptions);
          combined = part;
        }
      }
      const problem = parse(combined.replace(/^[,\s]+|[,\s]+$/g, ''), lineNo);
      if (problem) return answer(problem, pendingOptions);
    }
  }
  if (!passengers.length)
    return answer(
      'No pude identificar los pasajeros. Confirma sus nombres y los datos disponibles.',
    );
  const output: string[] = [];
  for (const p of passengers) {
    let contact = { email: 'gerenciaviajes@avioa.co', phone: '3114264291' };
    if (refs.length === 1) contact = resolved.get(0)!;
    else if (p.advisorIndex !== undefined)
      contact = resolved.get(p.advisorIndex)!;
    else if (refs.length > 1) {
      let candidates = refs
        .map((r, i) => ({ r, i, line: refLine(r) }))
        .filter((x) => x.line === p.line);
      if (!candidates.length)
        candidates = refs
          .map((r, i) => ({ r, i, line: refLine(r) }))
          .filter(
            (x) => x.line === p.line + 1 && sourceLines[x.line - 1]?.trim(),
          );
      if (candidates.length !== 1)
        return answer(
          `Hay varios asesores. Confirma qué asesor corresponde a ${p.name} ${p.surname}; escribe el asesor junto a los datos de cada pasajero.`,
        );
      contact = resolved.get(candidates[0].i)!;
    }
    const identity = [
      `Nombre: ${p.name}`,
      `Apellidos: ${p.surname}`,
      `Documento (tipo): ${p.type}`,
      `Número de documento: ${p.doc}`,
      'País de residencia: Colombia',
      `Fecha de nacimiento: ${p.birth}`,
    ].join('\n');
    const contactBlock = [
      `Correo electrónico: ${contact.email}`,
      `Teléfono: ${contact.phone}`,
      '--------------------',
    ].join('\n');
    output.push(identity + '\n' + contactBlock);
  }
  return {
    text: output.join('\n\n'),
    warnings: [] as string[],
    clarification: false,
    options: [] as ClientChoice[],
  };
}
