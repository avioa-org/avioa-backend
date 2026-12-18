// Real service and query engine; only the DB/provider boundary is simulated.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), Module = require('node:module'), ts = require('typescript');
require('reflect-metadata');
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
    experimentalDecorators: true, emitDecoratorMetadata: true, esModuleInterop: true },
}).outputText, f);
const load = Module._load;
Module._load = function(name, parent, ...args) {
  if (name === 'src/infrastructure/prisma/prisma.service') return { PrismaService: class {} };
  if (name === '../offers-manager/config/offers-data.provider' && parent?.filename.endsWith('offers-query.service.ts')) return { OffersDataProvider: class {} };
  return load.call(this, name, parent, ...args);
};
const core = require('../../src/modules/offers-query/domain/query-engine.ts');
const { OffersQueryService } = require('../../src/modules/offers-query/offers-query.service.ts');
const { modelDeadline } = require('../../src/modules/offers-query/offers-model-cache.ts');
const R = require('../../tests/offers-query/fixtures/unified-data.cjs');
const copy = value => structuredClone(value);
const id = name => 'p_' + Buffer.from(name).toString('base64url');
const product = (name = 'PRODUCT', patch = {}) => ({
  id: name, title: 'Control interno ' + name, commercialTitle: 'Punta Cana ' + name,
  origin: 'MDE', dest: 'PUJ', destName: 'Punta Cana', kind: 'VUELO_HOTEL',
  periods: [{ id: 'period', nights: 3, start: '2027-02-01', end: '2027-02-04' }],
  variants: [{ id: 'variant', periodId: 'period', hotel: 'Hotel fixture', price: 2000000,
    currency: 'COP', basis: 'POR_PERSONA', occupancy: 'DOBLE', meal: 'DESAYUNO' }],
  notes: 'PRIVATE_NOTES', internalAssembly: 'PRIVATE_ASSEMBLY', ...patch,
});

async function clock(fn, initial = R.now) {
  const original = Date.now;
  const time = { value: initial };
  Date.now = () => time.value;
  try { return await fn(time); } finally { Date.now = original; }
}
function harness(offers = [product()], rows = R.rows()) {
  const state = {
    workspace: { revision: 1, updatedAt: 'v1', payload: JSON.stringify({ offers }) },
    captures: [{ captureDate: '2026-11-24', updatedAt: new Date(R.now), rates: rows.length,
      sourceCount: rows.length, snapshotUntilId: 10, payload: JSON.stringify(rows) }],
    sync: { lastSuccessAt: new Date(R.now), lastFullAt: new Date(R.now), lastWatermark: 10, totalRates: rows.length },
    settings: copy(R.config),
  };
  const stats = { transactions: 0, payloadReads: 0, logs: [], failure: null, onCommit: null };
  const select = (value, fields) => value == null ? value : Object.fromEntries(Object.keys(fields).map(k => [k, value[k]]));
  const db = { async $transaction(fn, options) {
    stats.transactions++;
    assert.deepEqual(options, { isolationLevel: 'RepeatableRead', maxWait: 5000, timeout: 15000 });
    if (stats.failure) { const e = stats.failure; stats.failure = null; throw e; }
    const snapshot = copy(state);
    const result = await fn({
      offersWorkspaceState: { async findUnique(q) { if (q.select.payload) stats.payloadReads++; return select(snapshot.workspace, q.select); } },
      offersHunterCapture: { async findMany(q) {
        if (q.select.payload) stats.payloadReads++;
        return snapshot.captures.filter(c => c.captureDate >= q.where.captureDate.gte).map(c => select(c, q.select));
      } },
      offersHunterSyncState: { async findUnique(q) { return select(snapshot.sync, q.select); } },
    });
    if (stats.onCommit) stats.onCommit();
    return result;
  } };
  const service = new OffersQueryService(db, { commercialSettings: () => copy(state.settings) });
  service.logger = { log: s => stats.logs.push(JSON.parse(s)), warn: s => stats.logs.push(JSON.parse(s)) };
  return { service, state, stats };
}

test('cold, warm and concurrent reads retain exact real-engine search/detail/date/message output', () => clock(async () => {
  const h = harness(), expected = core.build({ payload: JSON.parse(h.state.workspace.payload), rows: R.rows(), config: h.state.settings, revision: 1, sync: { lastSuccessAt: h.state.sync.lastSuccessAt }, now: Date.now() });
  assert.deepEqual(await h.service.search({}), core.query(expected, {}));
  for (const section of ['detalle', 'fechas', 'mensaje']) assert.deepEqual(await h.service.detail(id('PRODUCT'), {}, section), core.detail(expected, id('PRODUCT'), {}, section));
  assert.equal(h.stats.payloadReads, 2, 'warm queries must not reload large payloads');
  const before = JSON.stringify(h.service.cached.model);
  await h.service.context({});
  await h.service.search({ origen: 'BOG' });
  assert.equal(JSON.stringify(h.service.cached.model), before, 'filters must not modify the shared model');
}));
test('32 simultaneous cold calls share one DB snapshot and one model', () => clock(async () => {
  const h = harness();
  const models = await Promise.all(Array.from({ length: 32 }, () => h.service.model()));
  assert.equal(h.stats.transactions, 1); assert.equal(h.stats.payloadReads, 2);
  assert.ok(models.every(m => m.groups === models[0].groups));
  assert.equal(h.stats.logs.filter(l => l.outcome === 'miss').length, 1);
}));
test('metadata detects product revisions, edits and removals immediately', () => clock(async () => {
  const h = harness(); await h.service.model();
  h.state.workspace = { revision: 2, updatedAt: 'v2', payload: JSON.stringify({ offers: [] }) };
  assert.equal((await h.service.search({ destino: 'PUJ', fuente: 'producto' })).total, 0);
  assert.equal(h.stats.payloadReads, 4);
}));
test('capture update, deletion, sync watermark and settings independently invalidate reuse', () => clock(async () => {
  const changes = [
    h => { h.state.captures[0].updatedAt = new Date(R.now + 1); h.state.captures[0].payload = '[]'; },
    h => { h.state.captures = []; },
    h => { h.state.sync.lastWatermark++; },
    h => { h.state.settings.services.medicalInternationalPerDay++; },
  ];
  for (const change of changes) {
    const h = harness(); await h.service.model(); change(h); await h.service.model();
    assert.equal(h.stats.payloadReads, 4);
  }
}));
test('age is limited to 30 seconds and consultado_en is refreshed on a warm read', () => clock(async time => {
  const h = harness(); await h.service.model(); time.value += 29999;
  assert.equal((await h.service.search({})).metadatos.consultado_en, new Date(time.value).toISOString());
  assert.equal(h.stats.payloadReads, 2); time.value++;
  await h.service.model(); assert.equal(h.stats.payloadReads, 4);
}));
test('72-hour capture expiry is honored at the exact boundary', () => clock(async time => {
  const row = R.row({ fecha_consulta: new Date(time.value - 72 * 3600000 + 1500).toISOString() });
  const h = harness([], [row]); assert.equal((await h.service.model()).groups.length, 1);
  time.value += 1500;
  assert.equal((await h.service.model()).groups.length, 0); assert.equal(h.stats.payloadReads, 4);
}));
test('future captures become eligible at their timestamp without waiting for the maximum age', () => clock(async time => {
  const h = harness([], [R.row({ fecha_consulta: new Date(time.value + 1000).toISOString() })]);
  assert.equal((await h.service.model()).groups.length, 0); time.value += 1000;
  assert.equal((await h.service.model()).groups.length, 1);
}));
test('Bogotá midnight removes products whose departure has passed', () => clock(async time => {
  const h = harness([product('TODAY', { periods: [{ id: 'period', nights: 1, start: '2026-11-24', end: '2026-11-25' }] })], []);
  assert.equal((await h.service.model()).groups.length, 1); time.value += 500;
  assert.equal((await h.service.model()).groups.length, 0);
}, Date.parse('2026-11-25T04:59:59.500Z')));
test('an expiry crossed during commit triggers a fresh build instead of returning expired options', () => clock(async time => {
  const h = harness([], [R.row({ fecha_consulta: new Date(time.value - 72 * 3600000 + 1000).toISOString() })]);
  await h.service.model(); time.value += 999;
  h.stats.onCommit = () => { time.value += 2; h.stats.onCommit = null; };
  assert.equal((await h.service.model()).groups.length, 0);
}));
test('metadata failure is propagated, never answered with stale cache, and the next call recovers', () => clock(async () => {
  const h = harness(); await h.service.model();
  h.stats.failure = Object.assign(new Error('SECRET database connection payload'), { code: 'P2028' });
  const results = await Promise.allSettled(Array.from({ length: 8 }, () => h.service.model()));
  assert.ok(results.every(x => x.status === 'rejected'));
  assert.equal(h.stats.logs.at(-1).error_code, 'P2028');
  assert.equal(h.stats.logs.at(-1).phase, 'transaction_start');
  assert.doesNotMatch(JSON.stringify(h.stats.logs), /SECRET|PRIVATE_/);
  await h.service.model(); assert.equal(h.stats.payloadReads, 2);
}));
test('failed rebuild is not installed, and fixed source data can be retried', () => clock(async () => {
  const h = harness(); await h.service.model();
  h.state.workspace.revision++; h.state.workspace.payload = 'invalid JSON';
  await assert.rejects(h.service.model()); assert.equal(h.stats.logs.at(-1).phase, 'parse');
  h.state.workspace.payload = JSON.stringify({ offers: [] });
  assert.equal((await h.service.model()).revision, 2);
}));
test('invalid filters fail before DB reads and per-process service instances do not share state', () => clock(async () => {
  const h = harness(); await assert.rejects(h.service.search({ bad_filter: 'PRIVATE_SEARCH' }));
  assert.equal(h.stats.transactions, 0);
  const a = harness(), b = harness([]); await a.service.model(); await b.service.model();
  assert.notEqual(a.service.cached.model.groups.length, b.service.cached.model.groups.length);
}));
test('pagination survives reuse and source changes still invalidate old cursors', () => clock(async () => {
  const h = harness([product('A'), product('B')], []);
  const first = await h.service.search({ limit: '1' }); assert.ok(first.next_cursor);
  const second = await h.service.search({ limit: '1', cursor: first.next_cursor });
  assert.notEqual(first.items[0].id, second.items[0].id);
  h.state.workspace.revision++;
  await assert.rejects(h.service.search({ limit: '1', cursor: first.next_cursor }), e => e.status === 409);
}));
test('Ofertas del día stays literal in warm searches and does not expose its internal title', () => clock(async () => {
  const text = 'Hola 🤗\nNACIONALES Santa Marta $699.000\nINTERNACIONALES Panamá $1.499.000';
  const h = harness([product('DAY', { title: 'PRIVATE_INTERNAL_TITLE', commercialTitle: 'Ofertas del día', generalPromotion: true,
    status: 'PUBLICADA_DEMO', priceConfirmed: true, availabilityConfirmed: true, commercialMessage: text, periods: [], variants: [] })], []);
  await h.service.model(); const result = await h.service.search({ q: 'ofertas del día' });
  assert.equal(result.mensaje_whatsapp, text); assert.doesNotMatch(JSON.stringify(result), /PRIVATE_/);
}));
test('model deadline chooses the earliest expiry rather than the maximum age', () => {
  const now = R.now;
  assert.equal(modelDeadline({ groups: [{ options: [{ vigente_hasta: new Date(now + 200).toISOString() }] }] }, now, []), now + 200);
});
