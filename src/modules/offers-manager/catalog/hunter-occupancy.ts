/** Authorized F7-BE-01/02 correction. Cohort ranking is intentionally unchanged.
 * Source evidence: hunter-selection.distribution() and occupied() in offers-query
 * recognize the URL distribution N-0 as N adults, no children. All17,869 recovered
 * seed rows use2-0. No child-age or multi-room grammar is documented there.
 */
export type HunterOccupancy = {
  status: 'known' | 'unknown' | 'invalid' | 'unsupported';
  distribution: string | null;
  adults: number | null;
  children: 0 | null;
};
export type OfferOccupancy = 'INDIVIDUAL' | 'DOBLE' | 'TRIPLE' | 'CUADRUPLE';
const labels: Record<number, OfferOccupancy> = {
  1: 'INDIVIDUAL',
  2: 'DOBLE',
  3: 'TRIPLE',
  4: 'CUADRUPLE',
};
export function readHunterOccupancy(row: {
  deeplink_hotel?: unknown;
}): HunterOccupancy {
  const empty = (
    status: HunterOccupancy['status'],
    distribution: string | null = null,
  ): HunterOccupancy => ({
    status,
    distribution,
    adults: null,
    children: null,
  });
  if (row.deeplink_hotel == null || row.deeplink_hotel === '')
    return empty('unknown');
  let values: string[];
  try {
    values = new URL(String(row.deeplink_hotel)).searchParams.getAll(
      'distribution',
    );
  } catch {
    return empty('invalid');
  }
  if (!values.length) return empty('unknown');
  if (values.length !== 1) return empty('invalid', values[0] ?? null);
  const distribution = values[0];
  // Exact canonical values, as in the existing raw cohort key; no equivalence
  // between different opaque encodings, child ages or passenger totals.
  if (!/^[1-9]\d*-0$/.test(distribution))
    return empty(
      /^\d+-[1-9]\d*(?:-.*)?$/.test(distribution) ? 'unsupported' : 'invalid',
      distribution,
    );
  const adults = Number(distribution.slice(0, -2));
  if (!Number.isSafeInteger(adults)) return empty('invalid', distribution);
  return { status: 'known', distribution, adults, children: 0 };
}
export function sameHunterOccupancy(
  a: { deeplink_hotel?: unknown },
  b: { deeplink_hotel?: unknown },
): boolean {
  const x = readHunterOccupancy(a),
    y = readHunterOccupancy(b);
  return (
    x.status === 'known' &&
    y.status === 'known' &&
    x.distribution === y.distribution
  );
}
export function hunterOfferOccupancy(
  value: HunterOccupancy,
): OfferOccupancy | null {
  return value.status === 'known' ? (labels[value.adults!] ?? null) : null;
}
/** Existing editor keys; SENCILLA remains a backwards-compatible legacy alias. */
export function offerOccupancyBase(value: unknown): number | null {
  return (
    (
      {
        INDIVIDUAL: 1,
        SENCILLA: 1,
        DOBLE: 2,
        TRIPLE: 3,
        CUADRUPLE: 4,
      } as Record<string, number>
    )[
      String(value ?? '')
        .trim()
        .toUpperCase()
    ] ?? null
  );
}
export function hunterOccupancyMessageIssue(row: {
  deeplink_hotel?: unknown;
}): string | null {
  return readHunterOccupancy(row).status === 'known'
    ? null
    : 'La distribución de ocupación no está comprobada; se conserva la opción seleccionada y no se añaden otras fechas como equivalentes.';
}
