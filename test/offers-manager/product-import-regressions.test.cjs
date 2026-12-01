const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const Module = require('node:module');
const root = path.resolve(__dirname, '../..');
const cache = new Map();
function load(relative, stubs = {}) {
  const filename = path.resolve(root, relative);
  if (cache.has(filename)) return cache.get(filename);
  const source = fs.readFileSync(filename, 'utf8');
  const output = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, experimentalDecorators: true, emitDecoratorMetadata: true } }).outputText;
  const module = { exports: {} };
  const nativeRequire = Module.createRequire(filename);
  const requireHere = name => {
    if (Object.hasOwn(stubs, name)) return stubs[name];
    if (name.startsWith('.')) return load(path.relative(root, path.resolve(path.dirname(filename), name + '.ts')), stubs);
    return nativeRequire(name);
  };
  new Function('require', 'module', 'exports', '__filename', '__dirname', output)(requireHere, module, module.exports, filename, path.dirname(filename));
  cache.set(filename, module.exports); return module.exports;
}
const parserPath='src/modules/offers-manager/imports/product-parser.ts';
const {piParse,piPrepare,piAdopt}=load(parserPath);
const records=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/product-import-20261201.json'),'utf8'));
const record=row=>records.find(r=>r.row===row);
const offer=row=>piParse(record(row),'TEST-'+row,[]);

test('Río conserva modalidades, precios, hotel y tours únicamente en la variante correcta',()=>{
 const o=offer(74); assert.equal(o.variants.length,2);
 assert.deepEqual(o.variants.map(v=>v.price),[2999000,3599000]);
 assert.deepEqual(o.variants.map(v=>v.hotel),['Savoy Othon Lite','Savoy Othon Lite']);
 assert.equal(o.variants[0].name,'Sin tours');assert.equal(o.variants[0].notes,'No incluye tours.');
 assert.match(o.variants[1].notes,/catedral/i);assert.match(o.variants[1].notes,/Full Day/);
 assert.equal(o.periods[0].nights,4);assert.equal(o.periods[0].start,'2027-05-07');
});
test('Panamá Riu separa ciudad y playa de tres noches, sin combinado',()=>{
 const o=offer(47);assert.deepEqual(o.variants.map(v=>[v.name,v.price]),[['Solo ciudad',1599000],['Solo playa',2199000]]);
 assert.equal(o.periods.length,1);assert.equal(o.periods[0].nights,3);assert.equal(o.periods[0].extraDates.length,3);
 assert.ok(!JSON.stringify(o.variants).toLowerCase().includes('combinado'));
});
test('Cartagena conserva 2028 y precio por persona para cada acomodación',()=>{
 const o=offer(85);assert.deepEqual(o.variants.map(v=>[v.occupancy,v.price,v.currency]),[['CUADRUPLE',2899000,'COP'],['TRIPLE',3629000,'COP'],['DOBLE',3699000,'COP']]);
 assert.ok(o.variants.every(v=>v.basis==='POR_PERSONA'));assert.equal(o.periods[0].start,'2028-02-20');assert.equal(o.periods[0].end,'2028-02-27');
});
test('La Romana lee listas USD incluso cuando la última fila omite moneda',()=>{
 const o=offer(86);assert.deepEqual(o.variants.map(v=>[v.price,v.currency]),[[1169,'USD'],[1209,'USD'],[1299,'USD']]);assert.equal(o.periods[0].nights,9);
});
test('Islas Griegas conserva importes y deja moneda sin confirmar',()=>{
 const r={...record(95),text:record(95).text.replace(/USD\s*/g,'')};const o=piParse(r,'UNKNOWN',[]);assert.deepEqual(o.variants.map(v=>v.price),[549,669,779]);assert.ok(o.variants.every(v=>v.currency==='POR_CONFIRMAR'));
});
test('Guatemala conserva duraciones y precios distintos, sin tratar gastos como tarifas',()=>{
 const o=offer(82);assert.deepEqual(o.periods.map(p=>p.nights),[3,4,5]);assert.deepEqual(o.variants.map(v=>v.price),[1499000,1799000,1999000]);
});
test('Los nueve planes confirmados mantienen estadía y días de viaje',()=>{
 for(const row of [24,65,66,67,68,70,71,72,81]){
  const o=offer(row);assert.equal(o.durationConfirmation.travelIncludesFlightNights,true);
  assert.ok(!o.sourceIssues.some(s=>s.includes('estas fechas abarcan')),'fila '+row);
 }
 const changed={...record(72),dates:'07/11/2027 al 23/11/2027'};
 const o=piParse(changed,'CHANGED',[]);assert.equal(o.durationConfirmation,undefined);assert.ok(o.sourceIssues.some(s=>s.includes('estas fechas abarcan')));
 assert.equal(offer(72).periods[0].nights,14);assert.match(offer(72).periods[0].label,/16 días/);
});
test('No se infiere año y una fecha invertida sigue avisando',()=>{
 const r={title:'Cartagena',text:'Cartagena 4 días 3 noches desde $999.000',dates:'23/01 al 26/01'};
 const o=piParse(r,'UNDATED');assert.equal(o.periods[0].start,'');assert.equal(o.periods[0].partialStart,'23/01');
 const inverted=piParse({...r,dates:'26/01/2027 al 23/01/2027'},'REVERSED');assert.ok(inverted.sourceIssues.some(s=>s.includes('estas fechas abarcan')));
});
test('Cada fecha extra tiene ID único y cada opción referencia su periodo',()=>{
 for(const r of records){const o=piParse(r,'TEST-'+r.row,[]);const ids=new Set();
  for(const p of o.periods)for(const d of p.extraDates){assert.ok(d.id);assert.ok(!ids.has(d.id));ids.add(d.id);}
  assert.ok(o.variants.every(v=>o.periods.some(p=>p.id===v.periodId)), 'fila '+r.row);
 }
});
test('Destinos reconocidos y Punta Cana conserva origen, precio por pareja y principal',()=>{
 for(const row of [35,37,50,51,56,64,71,72,73,76,77,78,79,80,81,82,83,87,88,93,94,95,96])assert.ok(offer(row).dest,'fila '+row);
 assert.equal(offer(21).origin,'MDE');assert.equal(offer(99).origin,'BOG');assert.equal(offer(21).defaultForDestination,true);assert.equal(offer(99).defaultForDestination,false);
 for(const row of [21,99])assert.ok(offer(row).variants.every(v=>v.basis==='POR_PAREJA'&&v.price===4899000));
});
test('Renombrar Navidad actualiza ID existente y no afecta versiones con otro origen',()=>{
 const old={...offer(6),id:'EXISTENTE',title:'NAVIDAD EN SAN ANDRES Grand Sirenis',origin:'MDE',opaque:'preservar'};
 const row=piPrepare({records:[record(6)]},{offers:[old]},[])[0];assert.equal(row.replaceId,'EXISTENTE');
 const saved=piAdopt(row.offer,old);assert.equal(saved.id,old.id);assert.equal(saved.title,'NAVIDAD EN SAN ANDRÉS');
 assert.equal(piPrepare({records:[record(6)]},{offers:[{...old,origin:'BOG'}]},[])[0].replaceId,null);
});
test('Un cambio de texto/precio no reutiliza tarifas revisadas antiguas',()=>{
 const old={...offer(74),id:'OLD'};old.variants[0].price=1;
 const r={...record(74),text:record(74).text.replaceAll("$2'999.000","$3'099.000")};
 assert.equal(piParse(r,'NEW',[old]).variants[0].price,3099000);
});
test('Servicios excluidos con importes no se convierten en opciones de hotel',()=>{
 const r={title:'Aruba',text:'Aruba 4 días 3 noches desde $2.000.000\nNo incluye:\nTours $90.000\nPropinas USD 100',dates:'01/05/2027 al 04/05/2027'};
 assert.deepEqual(piParse(r,'EXTRA').variants.map(v=>v.price),[2000000]);
});

// Real service/validator methods; only IO, authorization and infrastructure are stubbed.
const nest=require('@nestjs/common');
const commonStubs={
 './domain/product-preferences':{clearRoutePreference:(prefs,o)=>{delete prefs[o.origin+'|'+o.destName.toLowerCase()];}},
 './domain/offer-message':{formatOfferMessage:()=>''},
 './domain/offer-diagnostics':{diagnoseOffer:()=>({})},
 './offer-diagnostics':{diagnoseOffer:()=>({})},
 './domain/offer-normalizer':{preserveEditableFields:(old,incoming)=>({...old,...incoming}),normalizeState:()=>{throw Error('not used');}},
 './authorization/offers-policy.service':{OffersPolicyService:class{assertRead(){}assertAction(){}assertDelta(){}}},
 './persistence/offers-workspace.repository':{OffersWorkspaceRepository:class{}},
 'src/infrastructure/prisma/prisma.service':{PrismaService:class{}},
 './config/offers-data-files':{originalData:()=>({offers:[]})}
};
const {validateWorkspace}=load('src/modules/offers-manager/domain/offer-validator.ts',commonStubs);
test('Lote completo satisface el validador real de persistencia',()=>{
 const selected=piPrepare({records},{offers:[]},[]).filter(r=>!r.duplicateId);
 assert.doesNotThrow(()=>validateWorkspace({offers:selected.map(r=>r.offer)}));
});
const {OffersManagerNativeService}=load('src/modules/offers-manager/offers-manager.native.service.ts',commonStubs);
test('Confirmar una importación no publica ni modifica ofertas ajenas a la selección',async()=>{
 const untouched={...offer(74),id:'DRAFT',status:'BORRADOR',priceConfirmed:false,availabilityConfirmed:false,opaque:{keep:true}};
 const current={offers:[untouched]};const original=structuredClone(current);let persisted;
 const service=new OffersManagerNativeService({});
 service.repository.commit=async(user,revision,transform)=>{persisted=transform(current);return {revision:revision+1,payload:persisted};};
 const result=await service.commitImport({}, {revision:1,records:[record(6),record(85)],selected:[0]});
 assert.deepEqual(persisted.offers.find(o=>o.id==='DRAFT'),original.offers[0]);assert.equal(result.created.length,1);assert.equal(persisted.offers.length,2);
 assert.ok(persisted.offers.some(o=>o.title==='NAVIDAD EN SAN ANDRÉS'&&o.status==='PUBLICADA_DEMO'));
 assert.ok(!persisted.offers.some(o=>o.title.includes('Crucero')));
});

test('Guatemala vincula cada calendario a su duración, no a todas las tarifas',()=>{
 const o=offer(82);for(const p of o.periods)for(const d of [p,...p.extraDates])assert.equal((Date.parse(d.end)-Date.parse(d.start))/86400000,p.nights);
 assert.deepEqual(o.periods.map(p=>p.extraDates.length+1),[10,7,9]);
});
test('Europa conserva tarifa exacta por bloque aunque haya varias tarifas en el mismo mes',()=>{
 const o=offer(65);const priceOn=date=>o.variants.filter(v=>{const p=o.periods.find(p=>p.id===v.periodId);return [p,...p.extraDates].some(d=>d.start===date);}).map(v=>v.price);
 assert.deepEqual(priceOn('2027-01-09'),[13899000]);assert.deepEqual(priceOn('2027-01-23'),[10599000]);assert.deepEqual(priceOn('2027-02-13'),[9199000]);
});
test('Importar Medellín principal no cambia la prioridad de Bogotá',async()=>{
 const priorMde={...offer(21),id:'MDE-OLD',title:'Otra campaña MDE',defaultForDestination:true};
 const priorBog={...offer(99),id:'BOG-OLD',title:'Otra campaña BOG',defaultForDestination:true};
 const current={offers:[priorMde,priorBog],productoDefaults:{'MDE|punta cana':21,'BOG|punta cana':20}};let saved;
 const service=new OffersManagerNativeService({});service.repository.commit=async(u,r,transform)=>{saved=transform(current);return {revision:r+1,payload:saved};};
 await service.commitImport({}, {revision:1,records:[record(21)],selected:[0]});
 assert.equal(saved.offers.find(o=>o.id==='MDE-OLD').defaultForDestination,false);assert.equal(saved.offers.find(o=>o.id==='BOG-OLD').defaultForDestination,true);
 assert.equal(saved.productoDefaults['MDE|punta cana'],undefined);assert.equal(saved.productoDefaults['BOG|punta cana'],20);
 assert.equal(saved.offers.filter(o=>o.origin==='MDE'&&o.dest==='PUJ'&&o.defaultForDestination).length,1);
});
if(process.env.AVIOA_IMPORT_AUDIT_OUTPUT){
 fs.writeFileSync(process.env.AVIOA_IMPORT_AUDIT_OUTPUT,JSON.stringify(piPrepare({records},{offers:[]},[]),null,2));
}

test('El duplicado de La Guajira se omite también si la oferta ya existe',()=>{
 const records2=[record(29),record(39)];const current={offers:[{...offer(29),id:'GUAJIRA'}]};
 const rows=piPrepare({records:records2},current,[]);assert.equal(rows[0].replaceId,'GUAJIRA');assert.ok(rows[1].duplicateId);
});
test('Santa Marta separa diciembre 2026 de las tarifas de 2027',()=>{
 const o=offer(54);assert.equal(o.periods.length,2);
 const rows=o.variants.filter(v=>v.price===699000);assert.equal(rows.length,1);
 const p=o.periods.find(p=>p.id===rows[0].periodId);assert.ok([p,...p.extraDates].every(d=>d.start.startsWith('2026-12')));
 assert.equal(o.variants.filter(v=>v.price===899000).length,1);assert.ok(!o.sourceIssues.some(s=>s.includes('vincular')));
});

test('Río + São Paulo no se convierte en Lima por un impuesto en exclusiones',()=>{
 const o=offer(75);assert.equal(o.dest,'RIO');assert.equal(o.origin,'MDE');assert.equal(o.variants[0].price,3999000);
});
test('La introducción comercial decide el destino cuando el título es genérico',()=>{
 const o=piParse({title:'Circuito especial',text:'Río de Janeiro & São Paulo 6 días 5 noches desde $3.999.000\nNo incluye:\nImpuesto aeroportuario de Lima USD 12'},'ROUTE',[]);
 assert.equal(o.dest,'RIO');
 const unrelated=piParse({title:'Plan de playa',text:'Hotel de prueba 4 días 3 noches desde $999.000\nNo incluye:\nImpuesto aeroportuario de Lima USD 12'},'UNKNOWN',[]);
 assert.equal(unrelated.dest,'');
});
test('Destinos se reconocen como palabras completas: clima no es Lima',()=>{
 assert.equal(piParse({title:'Escapada',text:'Disfruta el clima tropical 4 días 3 noches desde $999.000'},'CLIMA',[]).dest,'');
 assert.equal(piParse({title:'Lima e Ica',text:'5 días 4 noches desde $999.000'},'LIMA',[]).dest,'LIM');
});
test('Perú lee cada modalidad con su precio en líneas separadas y conserva sus tours',()=>{
 const o=offer(48);assert.equal(o.variants.length,2);
 assert.deepEqual(o.variants.map(v=>[v.name,v.price]),[['Sin Tours',1899000],['Con Tours y Traslados',3999000]]);
 assert.equal(o.variants[0].notes,'No incluye tours.');assert.match(o.variants[1].notes,/Machu Picchu/);assert.match(o.variants[1].notes,/Tours incluidos/);
 assert.equal(o.periods[0].nights,5);assert.equal(o.dest,'LIM');
});
test('Una modalidad sin precio no toma el precio de la siguiente opción ni de exclusiones',()=>{
 const r={title:'Perú',text:'Perú 6 días 5 noches\nOpción 1: Sin Tours\n6 días / 5 noches\nOpción 2: Con Tours y Traslados\n6 días / 5 noches\nDesde $3.999.000\nNo incluye:\nPropinas USD 100',dates:'10/03/2027 al 15/03/2027'};
 const o=piParse(r,'MISSING',[]);assert.equal(o.variants.length,1);assert.equal(o.variants[0].name,'Con Tours y Traslados');assert.equal(o.variants[0].price,3999000);
});
test('Islas Griegas usa USD confirmado y sus tres acomodaciones',()=>{
 const o=offer(95);assert.deepEqual(o.variants.map(v=>[v.occupancy,v.price,v.currency]),[['CUADRUPLE',549,'USD'],['TRIPLE',669,'USD'],['DOBLE',779,'USD']]);
 assert.ok(!o.sourceIssues.some(s=>s.includes('Moneda por confirmar')));
});
test('Panamá combinado no conserva fechas de noviembre o diciembre retiradas por Producto',()=>{
 const r=record(45);assert.ok(!/Noviembre|Diciembre/.test(r.dates));const o=offer(45);
 assert.ok(!o.sourceIssues.some(s=>s.includes('vincular')));
 for(const p of o.periods)for(const d of [p,...p.extraDates])assert.ok(!/-(11|12)-/.test(d.start));
});

test('Las inclusiones positivas conservan el destino de TRS y Argentina & Uruguay',()=>{
 assert.equal(offer(16).dest,'PUJ');assert.equal(offer(27).dest,'BUE');
});
