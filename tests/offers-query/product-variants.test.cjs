'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../../src/modules/offers-query/engine.cjs');
const config = { hotels: [], services: { domesticDestinations: [], transferGroups: [], medicalInternationalPerDay: 10000, medicalDomesticPerDay: 1600 } };
const notes = 'Incluye Full Day: Cristo Redentor, visita panorámica al Sambódromo, Catedral y Maracaná, Escaleras de Selarón y Pan de Azúcar.';
const offer = () => ({ id: 'XLS-TI-058', title: 'Río de Janeiro desde Medellín\n(Respuesta principal para este destino)', origin: 'MDE', dest: 'RIO', destName: 'Río de Janeiro', kind: 'VUELO_HOTEL', defaultForDestination: true,
  periods: [{ id: 'p1', nights: 4, start: '2027-05-02', end: '2027-05-06' }],
  variants: [
    { id: 'v1', periodId: 'p1', hotel: "Augusto's Rio Copa Hotel", name: 'Sin tours', notes: 'No incluye tours.', price: 2899000, currency: 'COP', basis: 'POR_PERSONA', occupancy: 'DOBLE', meal: 'DESAYUNO' },
    { id: 'v2', periodId: 'p1', hotel: "Augusto's Rio Copa Hotel", name: 'Con tours', notes, price: 3399000, currency: 'COP', basis: 'POR_PERSONA', occupancy: 'DOBLE', meal: 'DESAYUNO' },
  ], includes: ['Vuelo ida y regreso', 'Traslados', 'Asistencia médica', 'Impuestos'], excludes: ['Propinas'], conditions: ['Valor por persona en acomodación doble.'], updatedAt: '2026-11-30' });
const build = offers => C.build({ payload: { offers }, config, rows: [], revision: 29, now: Date.parse('2026-12-01T14:00:00Z') });
const query = model => C.query(model, { destino: 'Río de Janeiro', origen: 'MDE' });
test('Río conserva modalidades y notas, sin cambiar hotel ni precios', () => {
  const input = offer(), before = JSON.stringify(input), result = query(build([input]));
  const [a, b] = result.items[0].opciones;
  assert.equal(a.hotel.nombre, "Augusto's Rio Copa Hotel");
  assert.deepEqual(a.variante, { nombre: 'Sin tours', detalle: 'No incluye tours.' });
  assert.deepEqual(b.variante, { nombre: 'Con tours', detalle: notes });
  assert.deepEqual([a.precio.valor, b.precio.valor], [2899000, 3399000]);
  assert.equal(JSON.stringify(input), before);
});
test('Búsqueda, detalle y fechas exponen la variante de la misma opción', () => {
  const model = build([offer()]), result = query(model), group = result.items[0];
  const detail = C.detail(model, group.id, {}), dates = C.detail(model, group.id, {}, 'fechas');
  for (let i = 0; i < group.opciones.length; i++) {
    assert.deepEqual(group.opciones[i].variante, detail.opciones[i].variante);
    assert.deepEqual(group.opciones[i].variante, dates.items[i].variante);
    assert.equal(dates.items[i].id, group.opciones[i].id);
  }
});
test('Mensaje principal contiene ambas modalidades, sus precios y servicios generales', () => {
  const result = query(build([offer()]));
  assert.match(result.mensaje_whatsapp, /Modalidad: Sin tours/);
  assert.match(result.mensaje_whatsapp, /No incluye tours\./);
  assert.match(result.mensaje_whatsapp, /Modalidad: Con tours/);
  assert.ok(result.mensaje_whatsapp.includes(notes));
  for (const label of ['2.899.000', '3.399.000', 'Traslados', 'Asistencia médica', 'Impuestos']) assert.ok(result.mensaje_whatsapp.includes(label));
});
test('Mensaje filtrado no atribuye el Full Day a la opción sin tours ni mezcla modalidades', () => {
  const model = build([offer()]), group = query(model).items[0];
  const a = C.detail(model, group.id, { opcion: group.opciones[0].id }, 'mensaje').mensaje_whatsapp;
  const b = C.detail(model, group.id, { opcion: group.opciones[1].id }, 'mensaje').mensaje_whatsapp;
  assert.doesNotMatch(a, /Full Day|3\.399\.000/);
  assert.doesNotMatch(b, /No incluye tours\.|2\.899\.000/);
  assert.ok(b.includes(notes));
});
test('Cambiar etiquetas y notas conserva IDs y precios, pero invalida el snapshot', () => {
  const a = offer(), b = offer(); b.variants[1].notes = 'Incluye otro detalle confirmado.'; b.variants[1].name = 'Modalidad completa';
  const ma = build([a]), mb = build([b]), qa = query(ma), qb = query(mb);
  const shape = g => g.opciones.map(o => [o.id, o.hotel, o.precio, o.fecha_salida, o.fecha_regreso]);
  assert.deepEqual(shape(qa.items[0]), shape(qb.items[0]));
  assert.notEqual(ma.snapshot, mb.snapshot);
});
test('Modalidades al mismo precio no desaparecen al agrupar mensajes', () => {
  const o = offer(); o.variants[1].price = o.variants[0].price;
  const message = query(build([o])).mensaje_whatsapp;
  assert.match(message, /Modalidad: Sin tours/); assert.match(message, /Modalidad: Con tours/);
});
test('Nombre igual al hotel no se repite como modalidad; notas ausentes no se inventan', () => {
  const o = offer(); o.variants = [o.variants[0]]; o.variants[0].name = o.variants[0].hotel; delete o.variants[0].notes;
  const q = query(build([o])); assert.doesNotMatch(q.mensaje_whatsapp, /Modalidad:/);
  assert.equal(q.items[0].opciones[0].variante.detalle, null);
});
test('La prioridad de Producto se conserva frente a una oferta más barata y los filtros siguen aplicándose', () => {
  const principal = offer(), other = offer(); other.id = 'otra'; other.title = 'Otra oferta'; other.defaultForDestination = false; other.variants[0].price = 1000000;
  const m = build([other, principal]), q = query(m);
  assert.equal(q.items[0].id, 'p_' + Buffer.from(principal.id).toString('base64url'));
  assert.equal(C.query(m, { origen: 'BOG' }).total, 0);
  assert.equal(C.query(m, { fecha_desde: '2027-05-03' }).total, 0);
});
test('OpenAPI añade variante opcional sin cambiar rutas, versión ni campos obligatorios', () => {
  const api = require('../../src/modules/offers-query/openapi.json');
  assert.equal(api.info.version, '1.0.0'); assert.equal(Object.keys(api.paths).length, 11);
  assert.ok(api.components.schemas.Opcion.properties.variante);
  assert.ok(!api.components.schemas.Opcion.required.includes('variante'));
  assert.deepEqual(api.components.schemas.VarianteProducto.required, ['nombre', 'detalle']);
});
