/** precio_vuelo already includes this fixed charge. Only the fare receives TA. */
export function flightFixedCharge(row: any): number {
  const value = row.cargo_fijo_vuelo ?? 0;
  return typeof value === 'number' && Number.isSafeInteger(value) &&
    [0, 125000, 250000].includes(value) &&
    Number.isFinite(Number(row.precio_vuelo)) && Number(row.precio_vuelo) > value
    ? value : NaN;
}
export function flightTaxBase(row: any): number {
  return Number(row.precio_vuelo) - flightFixedCharge(row);
}
