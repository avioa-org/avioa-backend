export function normalizeDocumentLabels(input: string) {
  return input.replace(
    /\b(c\s*[,\.]?\s*c|t\s*[,\.]?\s*i|r\s*[,\.]?\s*c|c\s*[,\.]?\s*e)\.?\s*(?=[:#]?\s*\d)/gi,
    (raw) => raw.replace(/[^a-z]/gi, '').toUpperCase() + ' ',
  );
}

const monthGroups = [
  ['ene', 'enero', 'jan', 'january'],
  ['feb', 'febrero', 'february'],
  ['mar', 'marzo', 'march'],
  ['abr', 'abril', 'apr', 'april'],
  ['may', 'mayo'],
  ['jun', 'junio', 'june'],
  ['jul', 'julio', 'july'],
  ['ago', 'agosto', 'aug', 'august'],
  ['sep', 'sept', 'set', 'septiembre', 'setiembre', 'september'],
  ['oct', 'octubre', 'october'],
  ['nov', 'noviembre', 'november'],
  ['dic', 'diciembre', 'dec', 'december'],
];

const months = Object.fromEntries(
  monthGroups.flatMap((names, i) => names.map((name) => [name, i + 1])),
);

const monthNames = Object.keys(months)
  .sort((a, b) => b.length - a.length)
  .join('|');

const gap = '[ \\t]*(?:[./,–—-][ \\t]*|[ \\t]+)(?:de[ \\t]+)?';
const month = `(?:${monthNames})[.]?`;

export const birthDateSource = `(?:\\d{4}[ \\t]*[-/.–—][ \\t]*\\d{1,2}[ \\t]*[-/.–—][ \\t]*\\d{1,2}|\\d{1,2}[ \\t]*(?:[-/.–—][ \\t]*|[ \\t]+)\\d{1,2}[ \\t]*(?:[-/.–—][ \\t]*|[ \\t]+)(?:\\d{4}|\\d{2})|\\d{1,2}${gap}${month}${gap}(?:\\d{4}|\\d{2})|${month}${gap}\\d{1,2}${gap}(?:\\d{4}|\\d{2}))(?!\\d)`;
export const birthLabelSource =
  '(?:f[.]?[ \\t]*n[.]?|fecha[ \\t]+de[ \\t]+nacimiento|fecha[ \\t]+nacimiento|naci[oó]|nacid[oa]|nacimiento|dob)';

function valid(y: number, m: number, d: number) {
  const value = new Date(Date.UTC(y, m - 1, d));
  return (
    y >= 1000 &&
    value.getUTCFullYear() === y &&
    value.getUTCMonth() === m - 1 &&
    value.getUTCDate() === d
  );
}

export function normalizeBirthDate(raw: string) {
  const value = raw.trim().toLowerCase().replace(/[–—]/g, '-');
  let y, m, d;
  if (/^\d{8}$/.test(value)) {
    const candidates: [number, number, number][] = [
      [+value.slice(4), +value.slice(2, 4), +value.slice(0, 2)],
      [+value.slice(0, 4), +value.slice(4, 6), +value.slice(6)],
    ];
    const matches = candidates.filter((p) => valid(...p));
    if (matches.length !== 1) return '';
    [y, m, d] = matches[0];
  } else {
    const parts = value
      .replace(/\bde\b/g, ' ')
      .split(/[\s./,–—-]+/)
      .filter(Boolean);
    if (parts.length !== 3) return '';
    if (/^\d{4}$/.test(parts[0])) [y, m, d] = parts.map(Number);
    else if (months[parts[0]]) {
      m = months[parts[0]];
      d = +parts[1];
      if (!/^\d{4}$/.test(parts[2])) return '';
      y = +parts[2];
    } else {
      d = +parts[0];
      m = months[parts[1]] || +parts[1];
      if (!/^\d{4}$/.test(parts[2])) return '';
      y = +parts[2];
    }
  }
  return valid(y, m, d)
    ? `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`
    : '';
}

export function birthDateIssue(raw: string) {
  return /(?:^|[\s./,-])\d{2}$/.test(raw.trim()) &&
    !/^\d{4}[./-]/.test(raw.trim())
    ? `Confirma el año de nacimiento con cuatro dígitos para «${raw}».`
    : `La fecha de nacimiento «${raw}» no es válida o es ambigua. Verifícala.`;
}
