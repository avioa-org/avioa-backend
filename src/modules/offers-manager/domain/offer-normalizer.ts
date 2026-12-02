import { BadRequestException } from '@nestjs/common';
import {
  piAvailable,
  piMergeNamed,
  piTitleKey,
} from '../imports/product-parser';
import {
  cleanProductPreferences,
  clearRoutePreference,
} from './product-preferences';
import { type WorkspaceDocument, validateWorkspace } from './offer-validator';
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
export const isManualOffer = (o: Record<string, any>) =>
  !String(o.source || '').startsWith('CAZADOR');
export function preserveEditableFields(before: any, after: any): any {
  if (Array.isArray(after)) {
    if (!Array.isArray(before)) return clone(after);
    const byId = new Map(
      before
        .filter(
          (v: any) => v && typeof v === 'object' && typeof v.id === 'string',
        )
        .map((v: any) => [v.id, v]),
    );
    return after.map((v: any) =>
      v && typeof v === 'object' && typeof v.id === 'string' && byId.has(v.id)
        ? preserveEditableFields(byId.get(v.id), v)
        : clone(v),
    );
  }
  if (
    after &&
    typeof after === 'object' &&
    before &&
    typeof before === 'object' &&
    !Array.isArray(before)
  ) {
    return {
      ...clone(before),
      ...Object.fromEntries(
        Object.entries(after).map(([k, v]) => [
          k,
          preserveEditableFields(before[k], v),
        ]),
      ),
    };
  }
  return after === undefined ? before : clone(after);
}
function hasChanged(a: unknown, b: unknown) {
  return JSON.stringify(a) !== JSON.stringify(b);
}
/** piMergeNamed and piAdopt remain the recovered server versions. */
export function normalizeState(
  previous: WorkspaceDocument,
  incoming: WorkspaceDocument,
  now = new Date().toISOString(),
): WorkspaceDocument {
  const result = {
    ...clone(previous),
    ...clone(incoming),
  } as WorkspaceDocument;
  // Existing metadata is server owned. A stale client cannot roll back import reports/markers.
  for (const key of Object.keys(previous))
    if (key === 'workbookImports' || /Report$/.test(key))
      result[key] = clone(previous[key]);
  for (const key of Object.keys(result))
    if (
      (key === 'workbookImports' || /Report$/.test(key)) &&
      !(key in previous)
    )
      delete result[key];
  result.version = 2;
  result.removedPilotIds ??= [];
  result.productoDefaults = cleanProductPreferences(result.productoDefaults);
  const oldById = new Map(previous.offers.map((o) => [o.id, o]));
  // A narrow edit must keep properties unknown to its UI.
  result.offers = result.offers.map((o) =>
    oldById.has(o.id) ? preserveEditableFields(oldById.get(o.id)!, o) : o,
  );
  const changed = result.offers.filter(
    (o) => !oldById.has(o.id) || hasChanged(oldById.get(o.id), o),
  );
  try {
    piMergeNamed(result, previous);
  } catch (e) {
    throw new BadRequestException((e as Error).message);
  }
  result.offers = result.offers.map((o) =>
    oldById.has(o.id) ? preserveEditableFields(oldById.get(o.id)!, o) : o,
  );
  for (const edit of changed) {
    const saved =
      result.offers.find((o) => o.id === edit.id) ??
      (isManualOffer(edit) &&
        result.offers.find(
          (o) => isManualOffer(o) && piTitleKey(o) === piTitleKey(edit),
        ));
    if (!saved) continue;
    saved.updatedAt = now;
    if (!saved.defaultForDestination) continue;
    // saveDraft's effective route comparison is exact origin+dest, not a new geocoder.
    for (const other of result.offers)
      if (
        other.id !== saved.id &&
        other.origin === saved.origin &&
        other.dest === saved.dest
      )
        other.defaultForDestination = false;
    const prefs = result.productoDefaults ?? {};
    clearRoutePreference(prefs, saved);
    result.productoDefaults = prefs;
  }
  result.offers.forEach(piAvailable);
  return validateWorkspace(result);
}
export function summarize(
  before: WorkspaceDocument,
  after: WorkspaceDocument,
): string {
  const old = new Map(before.offers.map((o) => [o.id, JSON.stringify(o)]));
  const next = new Map(after.offers.map((o) => [o.id, JSON.stringify(o)]));
  let added = 0,
    edited = 0,
    removed = 0;
  for (const [id, text] of next)
    if (!old.has(id)) added++;
    else if (old.get(id) !== text) edited++;
  for (const id of old.keys()) if (!next.has(id)) removed++;
  return `${added} nuevas · ${edited} modificadas · ${removed} eliminadas${JSON.stringify(before.productoDefaults) !== JSON.stringify(after.productoDefaults) ? ' · prioridades actualizadas' : ''}`;
}
