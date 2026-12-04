import { ConflictException } from '@nestjs/common';
import { isDeepStrictEqual as same } from 'node:util';
import type { WorkspaceDocument } from './offer-validator';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const own = (value: object, key: string) => Object.hasOwn(value, key);
const put = (value: object, key: string, item: unknown) =>
  Object.defineProperty(value, key, { value: item, enumerable: true, configurable: true, writable: true });
const manual = (offer: any) => !String(offer?.source || '').startsWith('CAZADOR');
const titleKey = (offer: any) => String(offer?.title || '').normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const norm = (value: unknown) => String(value || '').normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ')
  .replace(/\s+/g, ' ').trim();
const route = (offer: any) => String(offer?.origin || '').trim().toUpperCase()
  + '|' + norm(offer?.destName || offer?.dest);
const conflict = (subject: string): never => {
  throw new ConflictException(
    `Otro integrante modificó ${subject}. Tu guardado no se aplicó. Conserva tu borrador y revisa los cambios del equipo.`,
  );
};

function prioritySignature(payload: WorkspaceDocument, offer: any) {
  const keys = new Set([route(offer), String(offer.origin || '').trim().toUpperCase() + '|' + norm(offer.dest)]);
  return {
    ids: payload.offers.filter(o => o.defaultForDestination &&
      ((o.origin === offer.origin && o.dest === offer.dest) || route(o) === route(offer)))
      .map(o => o.id).sort(),
    preferences: Object.entries(payload.productoDefaults || {}).filter(([key]) => keys.has(key))
      .sort(([a], [b]) => a.localeCompare(b)),
  };
}

/** Merge only the client's delta against a server-owned historical snapshot.
 * Offers are atomic: edits to two different fields of one offer still conflict.
 * Never use an incoming payload as the historical baseline.
 */
export function mergeWorkspaceChanges(
  base: WorkspaceDocument,
  incoming: WorkspaceDocument,
  current: WorkspaceDocument,
): WorkspaceDocument {
  const result = clone(current);
  const old = new Map(base.offers.map(o => [o.id, o]));
  const next = new Map(incoming.offers.map(o => [o.id, o]));
  const latest = new Map(current.offers.map(o => [o.id, o]));
  const changes = [...new Set([...old.keys(), ...next.keys()])]
    .filter(id => !same(old.get(id), next.get(id)));

  // Validate every intent before building the merged result. Rejected writes are atomic.
  for (const id of changes) {
    const before = old.get(id), edit = next.get(id), saved = latest.get(id);
    if (!same(saved, before) && !same(saved, edit)) conflict(`la oferta «${edit?.title || before?.title || id}»`);
    if (!edit || !manual(edit)) continue;
    const key = titleKey(edit);
    if (key) {
      // The normalizer may consolidate a manual record by title. Protect its other target too.
      const targets = new Set([...base.offers, ...current.offers]
        .filter(o => o.id !== id && manual(o) && titleKey(o) === key).map(o => o.id));
      for (const otherId of targets)
        if (!same(old.get(otherId), latest.get(otherId))) conflict(`otra oferta con el nombre «${edit.title}»`);
    }
    if (edit.defaultForDestination &&
      (!before?.defaultForDestination || route(before) !== route(edit) ||
        before.origin !== edit.origin || before.dest !== edit.dest) &&
      !same(prioritySignature(base, edit), prioritySignature(current, edit)))
      conflict('la oferta principal de ese destino y origen');
  }

  const changed = new Set(changes);
  result.offers = current.offers.flatMap(o => {
    if (!changed.has(o.id)) return [clone(o)];
    const edit = next.get(o.id);
    return edit ? [clone(edit)] : [];
  });
  for (const id of changes)
    if (!latest.has(id) && next.has(id)) result.offers.push(clone(next.get(id)!));

  // Server-owned import metadata must never be rolled back by an old browser.
  for (const key of Object.keys(incoming)) {
    if (key === 'offers' || key === 'version' || key === 'workbookImports' || /Report$/.test(key)) continue;
    const original = base[key], edit = incoming[key], saved = current[key];
    if (same(original, edit)) continue;
    if (key === 'productoDefaults') {
      const a = original || {}, b = edit || {}, c = saved || {};
      const merged = { ...clone(c) };
      for (const entry of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (same(a[entry], b[entry]) && own(a, entry) === own(b, entry)) continue;
        if ((!same(c[entry], a[entry]) || own(c, entry) !== own(a, entry)) &&
          (!same(c[entry], b[entry]) || own(c, entry) !== own(b, entry))) conflict('la prioridad compartida de ese destino');
        if (own(b, entry)) put(merged, entry, clone(b[entry])); else delete merged[entry];
      }
      result[key] = merged;
    } else if (key === 'removedPilotIds') {
      const a = new Set<string>(original || []), b = new Set<string>(edit || []), c = new Set<string>(saved || []);
      for (const id of new Set([...a, ...b])) {
        if (a.has(id) === b.has(id)) continue;
        if (b.has(id)) c.add(id); else c.delete(id);
      }
      result[key] = [...c];
    } else {
      if (!same(saved, original) && !same(saved, edit)) conflict(`el campo compartido «${key}»`);
      put(result, key, clone(edit));
    }
  }
  return result;
}
