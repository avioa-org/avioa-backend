/** A saved multi-destination bulletin is commercial text, never a synthetic tariff. */
const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
const norm = (value: unknown) => text(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export function isProductBulletin(offer: any): boolean {
  return offer?.generalPromotion === true;
}
export function productBulletinMessage(offer: any): string {
  // Only fields intended for customers. Never read notes, costs, assembly or source cells.
  return [offer.commercialMessage, offer.importedCommercialMessage, offer.workbookSourceText, offer.sourceText].map(text).find(Boolean) || '';
}
export function publishedProductBulletin(offer: any): boolean {
  const source = text(offer.source).toUpperCase();
  return isProductBulletin(offer) && !!productBulletinMessage(offer) &&
    offer.status === 'PUBLICADA_DEMO' && offer.archived !== true &&
    offer.priceConfirmed === true && offer.availabilityConfirmed === true &&
    !source.startsWith('CAZADOR') && (!offer.pilotReference || offer.pilotEdited === true);
}
export function dailyBulletinSearch(value: unknown): boolean {
  const q = norm(value);
  return /\bofertas?\b/.test(q) && /\b(hoy|dia)\b/.test(q) &&
    q.split(' ').every(word => ['oferta', 'ofertas', 'de', 'del', 'el', 'la', 'las', 'hoy', 'dia', 'que', 'cuales', 'son', 'tienen', 'tienes', 'me', 'muestrame', 'enviame', 'dame', 'ver', 'para', 'por', 'favor'].includes(word));
}
export function dailyBulletinTitle(value: unknown): boolean {
  return ['ofertas del dia', 'ofertas de hoy', 'ofertas dia'].includes(norm(value));
}
