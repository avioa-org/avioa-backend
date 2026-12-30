import type { Request } from 'express';
import { performance } from 'node:perf_hooks';

const starts = new WeakMap<Request, number>();

export function startExternalRequest(request: Request) {
  if (!starts.has(request)) starts.set(request, performance.now());
}

export function externalDuration(request: Request) {
  const start = starts.get(request);
  return start === undefined
    ? 0
    : Math.max(1, Math.ceil(performance.now() - start));
}

// Express resolves this using its configured trust proxy setting.
export function externalIp(request: Request) {
  return request.ip || undefined;
}
