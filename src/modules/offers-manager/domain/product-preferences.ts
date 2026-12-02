import { originalData } from '../config/offers-data-files';
const PRODUCTO_BOT = originalData<any[]>('product-campaigns');
// EXT-00102/00116/00155/00156/00161: same normalization and route identity as the effective client.
export function productNorm(v: unknown): string {
  return String(v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function campaignRoute(p: any): string | null {
  if (!p) return null;
  const origin = String(p.origen || '')
      .trim()
      .toUpperCase(),
    dest = String(p.destino || '').trim();
  if (!['MDE', 'BOG', 'CLO', 'CTG'].includes(origin) || !dest) return null;
  const d = productNorm(dest);
  if (
    !d ||
    /^(varios|multiple|multiples|todos|sin definir)/.test(d) ||
    d.length < 3
  )
    return null;
  return origin + '|' + d;
}
export function cleanProductPreferences(val: unknown): Record<string, number> {
  const clean: Record<string, number> = {};
  if (!val || typeof val !== 'object' || Array.isArray(val)) return clean;
  for (const [key, raw] of Object.entries(val)) {
    const n = Number(raw),
      p = PRODUCTO_BOT.find((x) => x.fila === n);
    if (p && campaignRoute(p) === key) clean[key] = n;
  }
  return clean;
}
export function offerRoute(o: any): string {
  if (!o) return '';
  const origin = String(o.origin || '')
      .trim()
      .toUpperCase(),
    dest = productNorm(o.destName || o.dest || '');
  return origin && dest ? origin + '|' + dest : '';
}
export function clearRoutePreference(
  preferences: Record<string, number>,
  offer: any,
) {
  for (const [key, row] of Object.entries(preferences)) {
    const p = PRODUCTO_BOT.find((x) => x.fila === row);
    if (
      p &&
      p.origen === offer.origin &&
      productNorm(p.destino) === productNorm(offer.destName || offer.dest)
    )
      delete preferences[key];
  }
  const key = offerRoute(offer);
  if (key && Object.hasOwn(preferences, key)) delete preferences[key];
}
