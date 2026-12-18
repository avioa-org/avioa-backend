import { createHash } from 'node:crypto';
import { captureTime } from './domain/query-engine';

export const MODEL_MAX_AGE_MS = 30_000;
export type ModelEntry = { key: string; model: any; builtAt: number; expiresAt: number };

/** Fingerprint source versions and settings, never full payloads. */
export function modelVersion(workspace: any, captures: any[], sync: any, config: any): string {
  return createHash('sha256').update(JSON.stringify([
    workspace?.revision, workspace?.updatedAt,
    captures.map(c => [c.captureDate, c.updatedAt, c.rates, c.sourceCount, c.snapshotUntilId]),
    sync?.lastSuccessAt, sync?.lastFullAt, sync?.lastWatermark, sync?.totalRates,
    config,
  ])).digest('hex');
}

/** Bound reuse by 72h expiry, future captures and midnight in Bogotá. */
export function modelDeadline(model: any, builtAt: number, rows: any[]): number {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(builtAt);
  let deadline = Math.min(builtAt + MODEL_MAX_AGE_MS, Date.parse(today + 'T00:00:00-05:00') + 86_400_000);
  for (const group of model.groups) for (const option of group.options) {
    const expiry = Date.parse(option.vigente_hasta);
    if (Number.isFinite(expiry) && expiry > builtAt) deadline = Math.min(deadline, expiry);
  }
  for (const row of rows) {
    const capture = captureTime(row.fecha_consulta);
    if (Number.isFinite(capture) && capture > builtAt) deadline = Math.min(deadline, capture);
  }
  return deadline;
}
