import { isProductBulletin, productBulletinMessage } from './product-bulletin';
// Port of recovered pure source. Types added at the JSON boundary; no DOM/runtime execution.
// Original EXT-00082 readImportDate
function readImportDate(value: any): any {
  const s: any = String(value || '').trim();
  let y: any, m: any, d: any;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    [y, m, d] = s.split('-').map(Number);
  } else if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s)) {
    [d, m, y] = s.split('/').map(Number);
  } else return null;
  const x: any = new Date(Date.UTC(y, m - 1, d)) as any;
  if (
    x.getUTCFullYear() !== y ||
    x.getUTCMonth() !== m - 1 ||
    x.getUTCDate() !== d
  )
    return null;
  return [y, String(m).padStart(2, '0'), String(d).padStart(2, '0')].join('-');
}
// Original EXT-00100 validate
let validate: any = function (o: any): any {
  if (isProductBulletin(o)) {
    const blockers: string[] = [];
    if (!o.title || o.title === 'Nueva oferta sin título') blockers.push('Falta el título del boletín.');
    if (!productBulletinMessage(o)) blockers.push('Agrega el texto comercial del boletín.');
    if (!o.priceConfirmed) blockers.push('Producto no ha reconfirmado las tarifas para publicación.');
    if (!o.availabilityConfirmed) blockers.push('Producto no ha confirmado cupos / disponibilidad.');
    return { blockers, warnings: ['Boletín de varios destinos: se comparte completo; sus precios no sustituyen las tarifas individuales.'] };
  }
  let blockers: any = [],
    warnings: any = [];
  if (!o.title || o.title === 'Nueva oferta sin título')
    blockers.push('Falta el título de la oferta.');
  if (!o.origin) blockers.push('Falta el origen.');
  if (!o.dest || !o.destName) blockers.push('Falta el destino y su código.');
  if (!o.periods.length)
    blockers.push('Agrega al menos una duración / salida.');
  if (!o.variants.length)
    blockers.push('Agrega al menos una variante con precio.');
  if (
    o.variants.some(
      (v: any) => !['COP', 'USD', 'MXN'].includes(v.currency || 'COP'),
    )
  )
    blockers.push('Confirma la moneda de todas las tarifas.');
  if (o.variants.some((v: any) => !(Number(v.price) > 0)))
    blockers.push('Hay variantes sin precio numérico válido.');
  if (
    o.variants.some(
      (v: any) => !o.periods.some((p: any) => p.id === v.periodId),
    )
  )
    blockers.push('Hay variantes sin plan relacionado.');
  for (const p of o.periods) {
    if (p.departureDateIssue)
      blockers.push(p.label + ': ' + p.departureDateIssue);
    if (!p.flexible && (!p.start || !p.end))
      blockers.push(`La salida «${p.label}» necesita fechas completas.`);
    if (!p.flexible && p.start && p.end && p.end <= p.start)
      blockers.push(`La salida «${p.label}» tiene fechas invertidas.`);
    if (!p.flexible && p.start && p.end) {
      const calculated: any =
        ((new Date(p.end + 'T12:00:00') as any) -
          (new Date(p.start + 'T12:00:00') as any)) /
        86400000;
      if (Number(p.nights) !== calculated)
        blockers.push(
          `La salida «${p.label}» tiene ${calculated} noches según fechas, distintas de las ${p.nights} indicadas.`,
        );
    }
    if (p.flexible)
      warnings.push(
        `«${p.label}» no tiene fechas exactas; mostrar únicamente como opción por cotizar.`,
      );
  }
  if (!o.priceConfirmed)
    blockers.push('Producto no ha reconfirmado las tarifas para publicación.');
  if (!o.availabilityConfirmed)
    blockers.push('Producto no ha confirmado cupos / disponibilidad.');
  if (o.variants.some((v: any) => v.name.toLowerCase().includes(' o ')))
    blockers.push('Una opción contiene hoteles alternativos sin separar.');
  if (
    o.variants.some(
      (v: any) =>
        v.kind === 'COMBINADO' && v.notes?.includes('Falta especificar'),
    )
  )
    blockers.push('Existe un plan combinado sin contenido definido.');
  for (const p of o.promos) {
    if (
      p.kind === 'ALOJAMIENTO_GRATIS' &&
      (p.minAdults === null || p.minAdults === '')
    )
      blockers.push(`Falta condición de adultos de promoción «${p.title}».`);
    if (!p.variantIds.length)
      warnings.push(
        `La promoción «${p.title}» no está vinculada a ninguna variante.`,
      );
  }
  if (
    o.charges.some((x: any) => x.mandatory && !x.included && x.amount === null)
  )
    warnings.push(
      'Existen cargos obligatorios no incluidos cuyo monto debe informarse como pendiente.',
    );
  if (o.kind === 'CIRCUITO' && !o.itinerary.length)
    warnings.push('Un circuito debería relacionar sus destinos visitados.');
  return { blockers: [...new Set(blockers)], warnings: [...new Set(warnings)] };
};
// Original EXT-00152 v14PreviousValidate
const v14PreviousValidate: any = validate;
// Original EXT-00153 validate
validate = function (o: any) {
  const result: any = v14PreviousValidate(o),
    extra: any = [];
  for (const p of o.periods || []) {
    const seen: any = new Set();
    const dates: any = [
      { start: p.start || '', end: p.end || '', base: true },
      ...(Array.isArray(p.extraDates) ? p.extraDates : []),
    ];
    for (const d of dates) {
      if (d.base && !d.start && !d.end) continue;
      if (!d.start || !d.end) {
        extra.push(`«${p.label}»: hay una fecha adicional sin completar.`);
        continue;
      }
      const x: any = readImportDate(d.start),
        y: any = readImportDate(d.end);
      if (!x || !y) {
        extra.push(`«${p.label}»: hay una fecha inválida.`);
        continue;
      }
      const n: any =
        (Date.parse(y + 'T00:00:00Z') - Date.parse(x + 'T00:00:00Z')) /
        86400000;
      if (n <= 0) {
        extra.push(
          `«${p.label}»: el regreso debe ser posterior a la salida (${d.start} → ${d.end}).`,
        );
        continue;
      }
      if (n !== Number(p.nights))
        extra.push(
          `«${p.label}»: ${d.start} al ${d.end} tiene ${n} noches, no ${p.nights}.`,
        );
      const key: any = x + '|' + y;
      if (seen.has(key))
        extra.push(
          `«${p.label}»: las fechas ${d.start} al ${d.end} están duplicadas.`,
        );
      seen.add(key);
    }
    if (p.flexible && (p.extraDates || []).length)
      extra.push(
        `«${p.label}»: no se pueden combinar fechas abiertas y adicionales.`,
      );
  }
  result.blockers = [...new Set([...result.blockers, ...extra])];
  return result;
};
export { validate as diagnoseOffer, readImportDate };
