import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as nodeModule from 'node:module';
import test from 'node:test';

const root = path.resolve(process.argv[2] || process.cwd());
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const serviceSource = read('src/modules/flight-blockings/flight-blockings.service.ts');
const driveSource = read('src/modules/flight-blockings/domain/flight-blocking-drive.ts');
const engineSource = read('src/modules/flight-blockings/domain/flight-blockings.ts');
const requireFromProject = nodeModule.createRequire(path.join(root, 'package.json'));
const strip = nodeModule.stripTypeScriptTypes
  ? (s) => nodeModule.stripTypeScriptTypes(s, { mode: 'strip' })
  : (s) => {
      const ts = requireFromProject('typescript');
      return ts.transpileModule(s, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
    };
const asUrl = (s) => `data:text/javascript;base64,${Buffer.from(s).toString('base64')}`;
const driveUrl = asUrl(strip(driveSource));
const drive = await import(driveUrl);
const engine = await import(asUrl(strip(engineSource).replace(/(['"])\.\/flight-blocking-drive\1/g, JSON.stringify(driveUrl))));

function restoreBranch(source) {
  const start = source.indexOf('          if (duplicate && duplicate.id !== id) {');
  const end = source.indexOf('          const existingRecord = id', start);
  assert.ok(start >= 0 && end > start, 'No se reconoce la rama de restauración; revisa los cambios del proyecto.');
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  return new AsyncFunction('tx', 'rows', 'duplicate', 'id', 'by', 'json', 'ConflictException', 'preserveRemainingDrive', `for (const row of rows) { ${source.slice(start, end)} }`);
}
const branch = restoreBranch(serviceSource);

async function restore({ capacity = 5, incoming = { at: '2026-12-18T15:16:33.669Z', price: 480000, prior: {}, available: null }, mode = 'total', paidAt = null, code = 'S739VS', storedDrive = {} } = {}) {
  const deleted = { id: 'block-existing', code, capacity, drive: { at: '2026-11-27T19:48:00.368Z', available: 8, price: 480000, prior: {}, inventoryMode: mode, ...storedDrive }, deletedAt: '2026-12-18T15:15:39.469Z', paidAt, paidBy: paidAt ? 'payment-user' : null, namesAt: null, namesBy: null, namesSignature: null, revision: 4 };
  let saved = structuredClone(deleted);
  const duplicate = structuredClone(deleted);
  const row = { code, title: 'SAN ANDRES', departDate: '2027-03-25', returnDate: '2027-03-28', capacity, ...(incoming === undefined ? {} : { drive: incoming }) };
  const events = [];
  const links = [{ serviceId: 'service-1', blockId: saved.id, seats: 3 }];
  const initialLinks = structuredClone(links);
  const calls = [];
  const tx = { flightBlocking: { update: async ({ where, data }) => {
    assert.equal(where.id, saved.id);
    calls.push(structuredClone(data));
    saved = { ...saved, ...data, revision: saved.revision + data.revision.increment };
    return structuredClone(saved);
  } } };
  await branch.call({ event: async (...args) => events.push(args.slice(1)) }, tx, [row], duplicate, undefined, 'restorer', (x) => JSON.parse(JSON.stringify(x)), Error, drive.preserveRemainingDrive);
  assert.deepEqual(links, initialLinks);
  return { saved, deleted, events, calls };
}

test('S739VS: restaurar con saldo nulo conserva ID y normaliza cupo total 5', async () => {
  const { saved, deleted } = await restore();
  assert.equal(saved.id, deleted.id);
  assert.equal(saved.deletedAt, null);
  assert.equal(saved.drive.inventoryMode, 'total');
  assert.equal(saved.drive.available, 5);
  assert.equal(saved.revision, 5);
});
test('PGPEUE: restaurar una silla no devuelve disponibilidad cero', async () => {
  const { saved } = await restore({ capacity: 1 });
  const summary = engine.summarizeBlocks([asBlock(saved)], [], [], '2026-12-18');
  assert.equal(summary.blocks[0].available, 1);
});
test('restauración conserva importe recibido', async () => {
  const { saved } = await restore({ incoming: { price: 600000, available: null, at: '2026-12-18T14:25:44.637Z', prior: {} } });
  assert.equal(saved.drive.price, 600000);
});
for (const [code, capacity, paidAt] of [['L6K6KS', 1, '2026-12-17T16:03:17.240Z'], ['U54ZHY', 3, '2026-12-10T16:42:24.362Z']]) {
  test(`${code}: restauración conserva fecha y responsable de pago`, async () => {
    const { saved, deleted, calls } = await restore({ capacity, paidAt });
    assert.equal(saved.paidAt, deleted.paidAt);
    assert.equal(saved.paidBy, deleted.paidBy);
    assert.equal(Object.hasOwn(calls[0], 'paidAt'), false);
    assert.equal(Object.hasOwn(calls[0], 'paidBy'), false);
  });
}
test('evento guarda el inventario persistido y la entrada original por separado', async () => {
  const { events, saved } = await restore();
  assert.equal(events[0][0], 'restore_block');
  assert.equal(events[0][1].data.drive.available, null);
  assert.deepEqual(events[0][1].after.drive, saved.drive);
  assert.equal(events[0][1].paymentReopened, false);
});
test('restauración admite drive nulo usando el inventario guardado', async () => {
  const { saved } = await restore({ incoming: null });
  assert.equal(saved.drive.inventoryMode, 'total');
  assert.equal(saved.drive.price, 480000);
  assert.equal(saved.drive.available, 5);
});

function asBlock(value) {
  return { id: 'b', revision: 1, code: 'BLOCK1', title: 'Cartagena', departDate: '2027-01-19', returnDate: '2027-01-21', departTime: '', returnTime: '', origin: '', destination: '', flight: '', notes: '', aliases: [], capacity: 10, paidAt: null, paidBy: null, namesAt: null, namesBy: null, namesSignature: null, ...value };
}
function service(avi, seats) {
  return { id: `s-${avi}`, avi, reference: 'BLOCK1', references: ['BLOCK1'], operator: 'Registro manual', passenger: 'Prueba', advisor: 'Prueba', date: '2027-01-19', returnDate: '2027-01-21', origin: '', destination: '', flight: '', time: '', seats, status: 'BOOKED', sourceAt: '2026-12-11T23:05:11.082Z', createdAt: '2026-12-11T23:05:11.082Z' };
}
for (const [name, quantity, expected] of [['ME5SHK', 4, 6], ['JD84TN', 10, 0]]) {
  test(`${name}: modo total descuenta reservas anteriores al corte`, () => {
    const s = service('AVI-TEST', quantity);
    const b = asBlock({ drive: { available: 10, inventoryMode: 'total', at: '2026-12-12T17:35:28.652Z', prior: {} } });
    const result = engine.summarizeBlocks([b], [s], [{ blockId: 'b', serviceId: s.id, seats: quantity, signature: engine.flightSignature(s) }], '2026-12-18').blocks[0];
    assert.equal(result.available, expected);
    assert.equal(result.sold, quantity);
  });
}
test('inventario restaurado descuenta reservas conservadas sin cambiar los vínculos', async () => {
  const { saved } = await restore();
  const s = service('AVI-LINKED', 3);
  const b = asBlock(saved);
  const links = [{ blockId: b.id, serviceId: s.id, seats: 3, signature: engine.flightSignature(s) }];
  const before = structuredClone(links);
  const result = engine.summarizeBlocks([b], [s], links, '2026-12-18').blocks[0];
  assert.equal(result.available, 2);
  assert.equal(result.sold, 3);
  assert.deepEqual(links, before);
});
for (const [name, quantity] of [['sin ventas', 0], ['DCW24K', 10], ['QEB7KK', 12], ['U54ZHY', 3]]) {
  test(`saldo nulo ${name}: exige conciliación en vez de mostrar cero o un negativo`, () => {
    const groups = quantity ? [{ avi: 'AVI-TEST', seats: quantity, services: [service('AVI-TEST', quantity)] }] : [];
    const result = drive.driveMovement({ available: null, at: '2026-12-01T00:00:00Z', prior: {} }, groups);
    assert.equal(result.available, null);
    assert.ok(result.pending > 0);
    assert.ok(result.issues.some((x) => x.reason.includes('Saldo inicial')));
  });
}
test('saldo restante cero válido mantiene cero', () => {
  const result = drive.driveMovement({ available: 0, at: '2026-12-01T00:00:00Z', prior: {} }, []);
  assert.equal(result.available, 0);
  assert.equal(result.pending, 0);
});
test('saldo restante válido conserva la regla de reservas anteriores al corte', () => {
  const result = drive.driveMovement({ available: 6, at: '2026-12-12T17:35:28.652Z', prior: {} }, [{ avi: 'AVI-TEST', seats: 4, services: [service('AVI-TEST', 4)] }]);
  assert.equal(result.available, 6);
  assert.equal(result.net, 0);
});
test('saldo restante válido descuenta ventas posteriores al corte', () => {
  const result = drive.driveMovement({ available: 6, at: '2026-12-01T00:00:00Z', prior: {} }, [{ avi: 'AVI-TEST', seats: 4, services: [service('AVI-TEST', 4)] }]);
  assert.equal(result.available, 2);
});
test('una sobreventa real con saldo restante numérico sigue mostrando negativo', () => {
  const result = drive.driveMovement({ available: 2, at: '2026-12-01T00:00:00Z', prior: {} }, [{ avi: 'AVI-TEST', seats: 4, services: [service('AVI-TEST', 4)] }]);
  assert.equal(result.available, -2);
});

const remainingZero = () => ({
  at: '2026-12-16T16:02:00.249Z', available: 0, prior: {}, price: 1400000,
  inventoryMode: 'remaining', adjustedAt: '2026-12-18T20:40:00Z',
  adjustedBy: 'maintenance', adjustmentReason: 'Comercial confirma saldo cero.',
});

test('JDDK8K: restaurar cuatro contratadas conserva saldo comercial cero', async () => {
  const { saved, deleted } = await restore({ code: 'JDDK8K', capacity: 4, mode: 'remaining', storedDrive: remainingZero() });
  assert.equal(saved.capacity, 4);
  assert.equal(saved.drive.inventoryMode, 'remaining');
  assert.equal(saved.drive.available, 0);
  assert.equal(saved.drive.at, deleted.drive.at);
  const summary = engine.summarizeBlocks([asBlock(saved)], [], [], '2026-12-18').blocks[0];
  assert.equal(summary.available, 0);
  assert.equal(summary.sold, 0);
});
test('restaurar saldo restante permite cambiar precio sin reemplazar el corte ni la conciliación', async () => {
  const { saved, deleted } = await restore({ capacity: 4, mode: 'remaining', storedDrive: remainingZero(), incoming: { available: null, at: '2026-12-18T21:00:00Z', prior: {}, price: 1500000 } });
  assert.deepEqual(saved.drive, { ...deleted.drive, price: 1500000 });
});
test('restaurar saldo restante con drive omitido conserva el saldo y su precio', async () => {
  const { saved, deleted } = await restore({ capacity: 4, mode: 'remaining', storedDrive: remainingZero(), incoming: null });
  assert.deepEqual(saved.drive, deleted.drive);
});
test('un saldo restante numérico positivo tampoco se convierte en cupo total al restaurar', async () => {
  const { saved } = await restore({ capacity: 10, mode: 'remaining', storedDrive: { ...remainingZero(), available: 3 } });
  assert.equal(saved.capacity, 10);
  assert.equal(engine.summarizeBlocks([asBlock(saved)], [], [], '2026-12-18').blocks[0].available, 3);
});
test('saldo restante nulo permanece por conciliar al restaurar', async () => {
  const { saved } = await restore({ capacity: 4, mode: 'remaining', storedDrive: { ...remainingZero(), available: null } });
  assert.equal(saved.drive.inventoryMode, 'remaining');
  const result = engine.summarizeBlocks([asBlock(saved)], [], [], '2026-12-18').blocks[0];
  assert.equal(result.available, null);
  assert.ok(result.inventoryUnresolved > 0);
});
test('el formulario no puede convertir un saldo conciliado a total mediante saveBlock', async () => {
  const { saved } = await restore({ capacity: 4, mode: 'remaining', storedDrive: remainingZero(), incoming: { available: 4, inventoryMode: 'total', prior: {}, at: '2026-12-18T21:00:00Z', price: 1450000 } });
  assert.equal(saved.drive.inventoryMode, 'remaining');
  assert.equal(saved.drive.available, 0);
  assert.equal(saved.drive.price, 1450000);
});

function editBranch(source) {
  const start = source.indexOf('          if (existingRecord) {');
  const end = source.indexOf('          } else {\n            const created =', start);
  assert.ok(start >= 0 && end > start, 'No se reconoce la rama de edición.');
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  return new AsyncFunction('tx', 'row', 'existingRecord', 'by', 'json', 'preserveRemainingDrive', source.slice(start, end) + '\n}');
}
const edit = editBranch(serviceSource);
async function editRemaining({ capacity = 4, incoming = { at: '2026-12-18T21:00:00Z', available: null, prior: {}, price: 1500000 } } = {}) {
  const existing = asBlock({ id: 'block-edit', code: 'JDDK8K', source: 'manual', capacity: 4, departDate: '2027-11-12', returnDate: '2027-11-14', drive: remainingZero(), paidAt: '2026-12-17T16:00:00Z', paidBy: 'payer', namesAt: '2026-12-17T17:00:00Z', namesBy: 'names-user', namesSignature: '[]' });
  let saved = structuredClone(existing);
  const { id, revision, paidAt, paidBy, namesAt, namesBy, namesSignature, ...fields } = existing;
  const row = { ...fields, capacity, drive: incoming };
  const events = [];
  const tx = { flightBlocking: { update: async ({ where, data }) => {
    assert.equal(where.id, existing.id);
    saved = { ...saved, ...data, revision: existing.revision + data.revision.increment };
    return structuredClone(saved);
  } } };
  await edit.call({ event: async (...args) => events.push(args.slice(1)) }, tx, row, existing, 'editor', x => JSON.parse(JSON.stringify(x)), drive.preserveRemainingDrive);
  return { saved, existing, events };
}
test('editar precio conserva saldo cero, fecha de pago y entrega de nombres', async () => {
  const { saved, existing } = await editRemaining();
  assert.deepEqual(saved.drive, { ...existing.drive, price: 1500000 });
  for (const field of ['paidAt', 'paidBy', 'namesAt', 'namesBy', 'namesSignature']) assert.equal(saved[field], existing[field]);
  const result = engine.summarizeBlocks([saved], [], [], '2026-12-18').blocks[0];
  assert.equal(result.available, 0);
  assert.equal(result.namesComplete, true);
});
test('editar capacidad no descarta un saldo restante confirmado ni habilita cupos automáticamente', async () => {
  const { saved } = await editRemaining({ capacity: 5 });
  assert.equal(saved.capacity, 5);
  assert.equal(saved.drive.inventoryMode, 'remaining');
  assert.equal(engine.summarizeBlocks([saved], [], [], '2026-12-18').blocks[0].available, 0);
});
test('editar con drive omitido conserva el inventario restante', async () => {
  const { saved, existing } = await editRemaining({ incoming: null });
  assert.deepEqual(saved.drive, existing.drive);
});
test('se conserva la base de reservas y el corte de un saldo conciliado', () => {
  const previous = { ...remainingZero(), prior: { 'AVI-BASE': 2 } };
  const copy = structuredClone(previous);
  const result = drive.preserveRemainingDrive(previous, { at: '2026-12-18T21:00:00Z', prior: {}, available: 10, price: 1500000 });
  assert.deepEqual(result, { ...previous, price: 1500000 });
  assert.deepEqual(previous, copy);
});
test('el ajuste administrativo explícito puede cambiar el saldo restante', () => {
  const b = asBlock({ drive: remainingZero(), capacity: 4 });
  const result = drive.adjustDriveInventory(b, { mode: 'remaining', quantity: 1, reason: 'Comercial confirma un nuevo cupo libre.' }, 'admin', '2026-12-18T21:00:00Z');
  assert.equal(engine.summarizeBlocks([result], [], [], '2026-12-18').blocks[0].available, 1);
});
test('el ajuste administrativo explícito puede cambiar de restante a total', () => {
  const b = asBlock({ drive: remainingZero(), capacity: 4 });
  const result = drive.adjustDriveInventory(b, { mode: 'total', quantity: 4, reason: 'Comercial confirma cuatro cupos totales libres.' }, 'admin', '2026-12-18T21:00:00Z');
  assert.equal(engine.summarizeBlocks([result], [], [], '2026-12-18').blocks[0].available, 4);
});
test('la preservación no cambia registros de modo total o sin modo explícito', () => {
  assert.equal(drive.preserveRemainingDrive({ ...remainingZero(), inventoryMode: 'total' }, {}), null);
  assert.equal(drive.preserveRemainingDrive({ available: 0 }, {}), null);
  assert.equal(drive.preserveRemainingDrive(null, {}), null);
});
