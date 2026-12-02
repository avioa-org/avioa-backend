import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const cache = new Map<string, unknown>();
/** Versioned original JSON assets, never HTML, JavaScript execution or environment secrets. */
export function originalData<T = Record<string, any>>(name: string): T {
  if (!/^[a-z-]+$/.test(name))
    throw new Error('Nombre de dato de Ofertas inválido.');
  if (!cache.has(name)) {
    const candidates = [
      join(__dirname, 'data', name + '.json'),
      join(
        __dirname,
        '../../../../modules/offers-manager/config/data',
        name + '.json',
      ),
    ];
    const file = candidates.find((p) => existsSync(p));
    if (!file) throw new Error('Falta el asset nativo de Ofertas: ' + name);
    cache.set(name, JSON.parse(readFileSync(file, 'utf8')));
  }
  return cache.get(name) as T;
}
