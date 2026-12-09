const ts = require('typescript'), fs = require('node:fs');
const { test } = require('node:test'), assert = require('node:assert/strict');
require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText, file);
const core = require('../../src/modules/offers-query/domain/query-engine.ts');
const gallery = require('../../src/modules/offers-manager/gallery/product-gallery.ts');
const { piParse, piPrepare, piAdopt, piAvailable } = require('../../src/modules/offers-manager/imports/product-parser.ts');
const { formatAdvisorPreview } = require('../../src/modules/offers-manager/domain/advisor-message.ts');
const { diagnoseOffer } = require('../../src/modules/offers-manager/domain/offer-diagnostics.ts');
const { offer, workspace, now } = require('./fixtures.ts');
const text = `Hola, viajer@ 🤗 Tenemos planes incomparables para viajar al destino que deseas ✈️

incluyen: ✈️Vuelos desde Medellín 🏨Alojamiento 🍽️Alimentación (Varía según el plan) 🩺Asistencia médica

NACIONALES
🌴 Santa Marta $699.000* (3 días 2 noches)
🌅Cartagena $899.000* (3 días 2 noches)
🏝️ San Andrés $1'599.000
🍃 Eje Cafetero $659.000 (terrestre)
☀️ La Guajira $1'599.000
🌳 Amazonas desde $1'599.000

INTERNACIONALES
🏛️Guatemala desde $1'499.000 (4 días 3 noches)
🇵🇦 Panamá ciudad $1'499.000
🌞Punta Cana $2'099.000 (4 días 3 noches)
🇲🇽 Ciudad de México & Cancún $4'899.000 (7 días 6 noches)
🏔️ Europa $8'799.000 (17 días 15 noches )
🌴 Curazao $3'699.000 (5 días 4 noches)
🕌 Turquía $6'799.000 (11 días 9 noches)

* Valores por persona en acomodación doble. Aplica en fechas seleccionadas.

🔥 Te comparto nuestras ofertas exclusivas, tanto nacionales como internacionales 🔥
Son promociones por tiempo limitado ⏳ con precios realmente increíbles ✈️🌎.

👉 Cuéntame, ¿en cuál destino quieres que te envíe toda la información para asegurar la tarifa antes que se agote?`;
const bulletin = () => piAvailable(piParse({ title: 'Ofertas del día', text, origin: 'MDE' }, 'DAY-BULLETIN', []));
const id = o => 'p_' + Buffer.from(o.id).toString('base64url');
const snapshot = offers => ({ id: 1, revision: 4, payload: workspace(offers), updatedAt: new Date(now).toISOString() });
const build = offers => core.build({ payload: workspace(offers), rows: [], config: { hotels: [], services: { transferGroups: [] } }, revision: 4, now });

test('el importador reconoce el boletín sin crear tarifas ni avisar de destino inexistente', () => {
  const o = bulletin();
  assert.equal(o.generalPromotion, true);
  assert.equal(o.destName, 'Varios destinos');
  assert.deepEqual(o.periods, []);
  assert.deepEqual(o.variants, []);
  assert.equal(o.commercialMessage, text);
  assert.ok(!o.sourceIssues.includes('Destino por confirmar.'));
  assert.deepEqual(diagnoseOffer(o).blockers, []);
});
test('el registro ya guardado aparece como tarjeta sin precio único ni mínimos de destinos', () => {
  const o = bulletin(), before = JSON.stringify(o);
  const page = gallery.listProductGallery(snapshot([o]), {}, [], now);
  assert.equal(page.total, 1);
  assert.equal(page.items[0].format, 'boletin');
  assert.equal(page.items[0].title, 'Ofertas del día');
  assert.deepEqual(page.items[0].prices, []);
  assert.equal(page.items[0].optionCount, 0);
  assert.deepEqual(page.destinationSummaries, []);
  assert.equal(JSON.stringify(o), before);
});
test('WhatsApp del editor, tarjeta y bot conservan el texto completo literalmente', () => {
  const o = bulletin(), s = snapshot([o]), model = build([o]);
  const detail = gallery.readProductGallery(s, id(o), {}, now);
  assert.equal(detail.message, text);
  assert.deepEqual(detail.options, []);
  assert.deepEqual(detail.dates, []);
  assert.equal(formatAdvisorPreview(o), text);
  assert.equal(core.detail(model, id(o), {}, 'mensaje').mensaje_whatsapp, text);
  assert.equal(core.detail(model, id(o)).comercial.mensaje_whatsapp, text);
  assert.deepEqual(core.detail(model, id(o), {}, 'fechas').items, []);
});
for (const q of ['Ofertas del día', 'ofertas del dia', 'ofertas de hoy', '¿Qué ofertas tienen hoy?', 'Muéstrame las ofertas del día']) {
  test(`el bot recupera el boletín completo para «${q}»`, () => {
    const o = bulletin(), result = core.query(build([o, offer('REGULAR')]), { q });
    assert.equal(result.total, 1);
    assert.equal(result.seleccionada, id(o));
    assert.equal(result.mensaje_whatsapp, text);
    assert.equal(result.items[0].comercial.mensaje_whatsapp, text);
    assert.equal(result.items[0].precio_desde, null);
    assert.deepEqual(result.items[0].opciones, []);
  });
}
test('borradores, archivados, pilotos y boletines no confirmados o vacíos no se publican', () => {
  for (const patch of [{ status: 'BORRADOR' }, { status: 'EN_REVISION' }, { archived: true }, { priceConfirmed: false }, { availabilityConfirmed: false }, { pilotReference: true }, { source: 'CAZADOR_PILOTO' }, { commercialMessage: '', importedCommercialMessage: '', workbookSourceText: '', sourceText: '' }]) {
    const o = { ...bulletin(), ...patch };
    assert.equal(gallery.listProductGallery(snapshot([o]), {}, [], now).total, 0);
    assert.equal(core.query(build([o]), { q: 'ofertas del día' }).total, 0);
    assert.throws(() => core.detail(build([o]), id(o)), e => e.status === 404);
  }
});
test('los filtros numéricos y de fechas no afirman una tarifa o salida del boletín', () => {
  const o = bulletin(), model = build([o]);
  for (const input of [{ origen: 'BOG' }, { destino: 'SMR' }, { hotel: 'Santa Marta' }, { fecha_desde: '2027-01-01' }, { adultos: '2' }, { noches: '3' }, { regimen: 'DESAYUNO' }, { precio_max: '999999', moneda: 'COP', unidad: 'por_persona' }]) assert.equal(core.query(model, input).total, 0);
  assert.equal(gallery.listProductGallery(snapshot([o]), { categoria: 'Nacionales' }, [], now).total, 0);
  assert.equal(gallery.listProductGallery(snapshot([o]), { search: 'ofertas de hoy' }, [], now).total, 1);
  assert.equal(gallery.listProductGallery(snapshot([o]), { categoria: 'Otros' }, [], now).total, 1);
});
test('el boletín no sustituye las tarifas ni la respuesta normal de otros planes', () => {
  const o = bulletin(), regular = offer('REGULAR'), before = JSON.stringify(regular);
  const alone = core.query(build([regular]), { destino: 'AUA' });
  assert.deepEqual(core.query(build([o, regular]), { destino: 'AUA' }).items, alone.items);
  assert.equal(core.query(build([o, regular]), {}).seleccionada, id(regular));
  assert.ok(!core.query(build([o, regular]), {}).mensaje_whatsapp.includes('Hola, viajer@'));
  assert.equal(JSON.stringify(regular), before);
});
test('dos boletines se paginan sin inventar precios y sus cambios invalidan el cursor', () => {
  const o = bulletin(), other = { ...bulletin(), id: 'SECOND', title: 'Ofertas especiales' };
  const model = build([o, other]);
  const first = core.query(model, { limit: '1' });
  assert.equal(first.total, 2);
  assert.ok(first.next_cursor);
  const second = core.query(model, { limit: '1', cursor: first.next_cursor });
  assert.notEqual(first.items[0].id, second.items[0].id);
  assert.throws(() => core.query(build([{ ...o, commercialMessage: text + '\nNuevo texto' }, other]), { limit: '1', cursor: first.next_cursor }), e => e.status === 409);
});
test('actualizar por título mantiene el ID y usa el texto nuevo sin tocar otras ofertas', () => {
  const o = bulletin(), next = text.replace('$699.000', '$799.000');
  const prepared = piPrepare({ records: [{ title: 'Ofertas del día', text: next, origin: 'MDE' }] }, workspace([o, offer('OTHER')]), [])[0];
  assert.equal(prepared.replaceId, o.id);
  const updated = piAvailable(piAdopt(prepared.offer, o));
  assert.equal(updated.id, o.id);
  assert.equal(core.query(build([updated]), { q: 'ofertas de hoy' }).mensaje_whatsapp, next);
});
test('ninguna proyección comercial incorpora notas, costos o texto interno', () => {
  const o = { ...bulletin(), notes: 'SECRET_NOTES', sourceCells: { value: 'SECRET_CELLS' }, internalAssembly: 'SECRET_ASSEMBLY', internalPaymentPlan: 'SECRET_PAYMENT', title: 'SECRET_INTERNAL_TITLE', commercialTitle: 'Ofertas del día' };
  const model = build([o]);
  assert.doesNotMatch(JSON.stringify(core.query(model, {})), /SECRET_/);
  assert.doesNotMatch(JSON.stringify(core.detail(model, id(o))), /SECRET_/);
  const page = gallery.listProductGallery(snapshot([o]), {}, [], now);
  assert.equal(page.items[0].title, o.title);
  assert.doesNotMatch(JSON.stringify(page), /SECRET_(NOTES|CELLS|ASSEMBLY|PAYMENT)/);
  assert.equal(gallery.readProductGallery(snapshot([o]), id(o), {}, now).title, o.title);
  assert.equal(gallery.listProductGallery(snapshot([o]), { search: 'secret internal title' }, [], now).total, 1);
  assert.equal(formatAdvisorPreview(o), text);
});

test('Ofertas del día se ve en la primera página del orden predeterminado del tarifario', () => {
  const o = { ...bulletin(), title: 'Z Control diario Producto', commercialTitle: 'Ofertas del día' };
  const s = snapshot([...Array.from({ length: 40 }, (_, i) => offer('PLAN-' + i)), o]);
  const page = gallery.listProductGallery(s, { orden: 'relevancia' }, [], now);
  assert.equal(page.total, 41);
  assert.equal(page.items[0].code, o.id);
  assert.equal(page.items[0].title, o.title);
  assert.equal(gallery.listProductGallery(s, { search: 'ofertas de hoy' }, [], now).items[0].title, o.title);
});
test('un boletín pegado en una sola línea conserva exactamente ese texto', () => {
  const single = text.replace(/\n/g, ' ');
  const o = piAvailable(piParse({ title: 'Ofertas del día', text: single }, 'SINGLE-LINE', []));
  assert.equal(core.query(build([o]), { q: 'ofertas de hoy' }).mensaje_whatsapp, single);
  assert.equal(gallery.readProductGallery(snapshot([o]), id(o), {}, now).message, single);
});
