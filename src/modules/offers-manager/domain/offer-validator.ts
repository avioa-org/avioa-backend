import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { diagnoseOffer } from './offer-diagnostics';
export type OfferDocument = Record<string, any>;
export type WorkspaceDocument = Record<string, any> & {
  offers: OfferDocument[];
};
const object = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const invalid = (message: string): never => {
  throw new BadRequestException(message);
};
function entities(value: unknown, path: string) {
  if (!Array.isArray(value)) invalid(`${path} debe ser un arreglo.`);
  const ids = new Set<string>();
  for (const row of value as any[]) {
    if (
      !object(row) ||
      typeof row.id !== 'string' ||
      !row.id.trim() ||
      ids.has(row.id)
    )
      invalid(`${path}: identificador inválido o duplicado.`);
    ids.add(row.id);
  }
}
/** Structural integrity is distinct from the original non-blocking commercial diagnostics. */
export function validateWorkspace(
  input: unknown,
  enforceSize = true,
): WorkspaceDocument {
  if (!object(input) || !Array.isArray(input.offers))
    invalid('Formato de ofertas inválido');
  const p = input as WorkspaceDocument;
  if (
    p.offers.length > 5000 ||
    (p.removedPilotIds != null &&
      (!Array.isArray(p.removedPilotIds) ||
        p.removedPilotIds.some((v: any) => typeof v !== 'string')))
  )
    invalid('Formato de ofertas inválido');
  if (p.productoDefaults != null && !object(p.productoDefaults))
    invalid('Preferencias de Producto inválidas.');
  entities(p.offers, 'offers');
  for (const o of p.offers) {
    if (o.commercialTitle !== undefined && typeof o.commercialTitle !== 'string')
      invalid(`${o.id}.commercialTitle debe ser un texto.`);
    if (
      o.status !== undefined &&
      !['BORRADOR', 'EN_REVISION', 'PUBLICADA_DEMO'].includes(o.status)
    )
      invalid('Oferta inválida: estado no admitido.');
    entities(o.periods, `${o.id}.periods`);
    entities(o.variants, `${o.id}.variants`);
    for (const key of ['promos', 'charges'])
      if (o[key] !== undefined) entities(o[key], `${o.id}.${key}`);
    for (const key of ['includes', 'excludes', 'itinerary'])
      if (
        o[key] !== undefined &&
        (!Array.isArray(o[key]) ||
          o[key].some((v: any) => typeof v !== 'string'))
      )
        invalid(`${o.id}.${key}: arreglo de textos inválido.`);
    if (
      o.conditions !== undefined &&
      (!Array.isArray(o.conditions) ||
        o.conditions.some(
          (v: any) =>
            !object(v) ||
            typeof v.type !== 'string' ||
            typeof v.text !== 'string',
        ))
    )
      invalid(`${o.id}.conditions inválidas.`);
    for (const period of o.periods)
      if (period.extraDates !== undefined)
        entities(period.extraDates, `${period.id}.extraDates`);
    // Unknown currencies and missing relationships remain commercial diagnostics, as in validate().
    // Reject only non-JSON numeric values; incomplete/null/zero prices remain saveable.
    for (const v of o.variants)
      if (typeof v.price === 'number' && !Number.isFinite(v.price))
        invalid('Precio estructural inválido.');
    for (const promo of o.promos ?? [])
      if (
        !Array.isArray(promo.variantIds) ||
        promo.variantIds.some((v: any) => typeof v !== 'string')
      )
        invalid('Referencias de promoción inválidas.');
  }
  if (enforceSize && Buffer.byteLength(JSON.stringify(p), 'utf8') > 8_000_000)
    throw new PayloadTooLargeException('Carga demasiado grande.');
  return p;
}
export function parseWorkspace(raw: string): WorkspaceDocument {
  try {
    return validateWorkspace(JSON.parse(raw), false);
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    throw new BadRequestException(
      'El payload almacenado de Ofertas no es JSON válido.',
    );
  }
}
export function diagnostics(offer: unknown) {
  if (!object(offer)) invalid('offer debe ser un objeto.');
  const o = JSON.parse(JSON.stringify(offer));
  // Missing optional arrays are safe defaults for diagnostics, not persisted projections.
  try {
    for (const key of [
      'periods',
      'variants',
      'promos',
      'charges',
      'itinerary',
      'includes',
      'excludes',
      'conditions',
    ]) {
      o[key] ??= [];
      if (!Array.isArray(o[key]))
        invalid(`La estructura ${key} debe ser un arreglo.`);
    }
    for (const v of o.variants) v.name ??= '';
    for (const p of o.promos) p.variantIds ??= [];
    return diagnoseOffer(o);
  } catch {
    invalid('La estructura de la oferta no permite revisar sus datos.');
  }
}
