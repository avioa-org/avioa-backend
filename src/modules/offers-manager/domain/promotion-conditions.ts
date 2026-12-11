/** Child eligibility belongs only to child accommodation benefits.
 * Missing kind is supported for historical child promotions.
 * Explicit generic kinds never inherit stale child values.
 */
export function promotionUsesChildFields(p: { kind?: unknown; title?: unknown }): boolean {
  const kind = typeof p.kind === 'string' ? p.kind.trim().toUpperCase() : '';
  if (kind) return kind === 'ALOJAMIENTO_GRATIS';
  const title = typeof p.title === 'string'
    ? p.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    : '';
  return /\b(?:ninos?|ninas?|infantil|infantiles|menores?|children|kids?)\b/.test(title);
}
