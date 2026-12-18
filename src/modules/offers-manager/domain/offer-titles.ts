/** Existing offers retain their current public name until Producto edits it.
 * An explicitly cleared commercial title falls back to the destination, never
 * to an internal title which Producto has already separated. No state is written. */
export function commercialOfferTitle(offer: Record<string, any>): string {
  const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
  const destination = text(offer.destName) || text(offer.dest);
  return typeof offer.commercialTitle === 'string'
    ? text(offer.commercialTitle) || destination
    : text(offer.title) || destination;
}
