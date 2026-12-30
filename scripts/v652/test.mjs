import assert from 'node:assert/strict';
import { rule, History, select } from './motor.mjs';
import { Queue } from './queue.mjs';
const r = (price, minimum = 10000, median = 10000) => ({
  price,
  minimum,
  median,
  days: 7,
  key: 'MDE|AUA|3|TODO INCLUIDO|73440',
  transfers: 'Incluidos',
});
assert.equal(rule(r(3379429, 3547964, 3850687)), 'B');
assert.equal(rule(r(2184479, 2966212, 3639067)), 'A+B');
assert.equal(rule(r(652530, 652533, 750000)), '');
assert.equal(rule(r(9500)), 'A');
assert.equal(rule(r(9501)), '');
assert.equal(rule(r(9600, 10000, 10667)), 'B');
assert.equal(rule(r(9601, 10000, 12000)), '');
assert.equal(rule(r(9600, 10000, 10666)), '');
assert.equal(rule({ ...r(1000), days: 2 }), '');
const divi = select([r(3379429, 3547964, 3850687)])
  .values()
  .next().value;
assert.equal(divi.pair, 942516);
assert.equal(divi.review, true);
const h = new History();
let d = 0;
function step(p) {
  const x = r(p);
  return h.step(
    ++d,
    p ? new Map([[x.key, x]]) : new Map(),
    new Map(p === null ? [] : [[x.key, x]]),
  )[0]?.event;
}
assert.equal(step(1000), 'Nueva');
step(0);
assert.equal(step(990), 'Continúa');
step(0);
assert.equal(step(980), 'Mejora ≥2%');
step(0);
step(null);
assert.equal(step(980), 'Continúa');
step(0);
step(0);
assert.equal(step(980), 'Reaparece');
const q = new Queue(),
  now = Date.parse('2026-12-30T07:30:00-05:00');
q.request('b', 'initial');
q.request('a');
q.request('a', 'report');
assert.equal(q.visible('b', now), false);
assert.equal(await q.next(now - 1, true, () => true), false);
assert.equal(await q.next(now, false, () => true), false);
await q.next(now, true, async (k, reason) => {
  assert.equal(k, 'a');
  assert.equal(reason, 'report');
  assert.equal(await q.next(now, true, () => true), false);
  return true;
});
assert(q.visible('a', now));
q.request('a', 'report');
assert(!q.visible('a', now));
await q.next(now, true, () => false);
await q.next(now, true, () => true);
assert(q.visible('b', now));
assert(!q.visible('b', now + 43200000));
await q.next(now + 43200000, true, (_, reason) => reason === 'periodic');
assert(q.visible('b', now + 43200000));
for (let i = 0; i < 160; i++) {
  q.request(String(i));
  await q.next(now + 43200000, true, () => true);
}
assert.equal(q.used, 600);
assert(!q.visible('b', now + 86400000));
await q.next(now + 86400000, true, () => true);
assert.equal(q.used, 4);
console.log(
  'OK V6.5.2 · Divi, Sirenis, Cartagena Plaza, límites exactos, ahorro pareja, reaparición, reportes, 12 h y 600 HTTP simuladas',
);
