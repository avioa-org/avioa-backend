// Pure, isolated tests: no Nest startup, PostgreSQL, credentials or HTTP calls.
const ts=require('typescript'), fs=require('node:fs');
const {test}=require('node:test'), assert=require('node:assert/strict');
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,file);
const {listProductGallery:list,readProductGallery:read,parseGalleryFilters,parseGalleryDetailFilters}=require('../../src/modules/offers-manager/gallery/product-gallery.ts');
const core=require('../../src/modules/offers-query/domain/query-engine.ts');
const {offer,workspace,rate,now}=require('./fixtures.ts');
const snapshot=(offers,revision=1)=>({id:1,revision,payload:workspace(offers),updatedAt:'2026-11-26T17:00:00.000Z'});
const id=o=>'p_'+Buffer.from(o.id).toString('base64url');
const listAt=(s,q={},h=[])=>list(s,q,h,now);
const readAt=(s,o,q={})=>read(s,id(o),q,now);
const valid=offer('PRD-VALID',{title:'Vacaciones en Cancún',dest:'CUN',destName:'Cancún',description:'Descripción registrada',internalPaymentPlan:'  Plan Separa\n$400.000\n',internalAssembly:'COSTOS INTERNOS\nNo compartir',notes:'PRIVATE_NOTES',sourceCells:{secret:'PRIVATE_SOURCE'}});
const status=(e,n)=>e instanceof Error&&e.status===n;

test('G-01 only eligible saved offers, never pilots, automatic rates, drafts, archived or expired',()=>{
  const invalid=[offer('DRAFT',{status:'BORRADOR'}),offer('REVIEW',{status:'EN_REVISION'}),offer('ARCHIVED',{archived:true}),offer('PILOT',{source:'CAZADOR_PILOTO',pilotEdited:true}),offer('AUTO',{source:'CAZADOR_V2'}),offer('PILOT-REF',{pilotReference:true,pilotEdited:false}),offer('UNCONFIRMED',{priceConfirmed:false}),offer('UNAVAILABLE',{availabilityConfirmed:false})];
  const past=offer('PAST');past.periods[0].start='2026-01-01';past.periods[0].end='2026-01-04';invalid.push(past);
  const zero=offer('ZERO');zero.variants[0].price=0;invalid.push(zero);
  const sold=offer('SOLD');sold.variants[0].availability='AGOTADA';invalid.push(sold);
  const derived=offer('ADOPTED',{source:'CAZADOR_DIRECTO_V2'});
  const s=snapshot([valid,...invalid,derived]);const result=listAt(s);
  assert.deepEqual(new Set(result.items.map(x=>x.code)),new Set(['PRD-VALID','ADOPTED']));
  for(const o of invalid)assert.throws(()=>readAt(s,o),e=>status(e,404));
  assert.throws(()=>read(s,'h_a',{},now),e=>status(e,400));
});
test('G-02 advisor copy preserves eligible API prices and selected option without changing public bot messages',()=>{
  const s=snapshot([valid,offer('OTHER')]);
  const realSettings={hotels:[{id:'73440',name:'Divi Dutch Village Beach Resort',destination:'Aruba'}],services:{transferGroups:[],domesticDestinations:[],medicalInternationalPerDay:5000,medicalDomesticPerDay:3000}};
  const full=core.build({payload:s.payload,rows:[rate()],config:realSettings,revision:s.revision,now});
  const d=readAt(s,valid);
  const apiMessage=core.detail(full,id(valid),{fuente:'producto'},'mensaje').mensaje_whatsapp;
  assert.notEqual(d.message,apiMessage);assert(apiMessage.includes('Fechas disponibles:'));
  const chosen=readAt(s,valid,{opcion:d.options[0].id});
  for(const message of [d.message,chosen.message]){assert(message.includes('Hotel fixture'));assert(message.includes("$1'000.000 COP"));assert(message.includes('Del 1 al 4 de febrero 2027'));}
  assert.equal(chosen.selectedOption.id,d.options[0].id);
  assert(!d.message.includes('Otras ofertas:'));assert(!d.message.includes('COSTOS INTERNOS'));assert(!d.message.includes('Plan Separa'));
});
test('G-03 exact internal fields only in individual authenticated detail projection',()=>{
  const s=snapshot([valid]);const d=readAt(s,valid), page=listAt(s);
  assert.equal(d.paymentPlan,valid.internalPaymentPlan);assert.equal(d.assembly,valid.internalAssembly);
  assert.equal(page.items[0].hasPaymentPlan,true);assert.equal(page.items[0].hasAssembly,true);
  assert(!JSON.stringify(page).includes('COSTOS INTERNOS'));assert(!JSON.stringify(page).includes('$400.000'));
  for(const r of [page,d]) assert(!/PRIVATE_NOTES|PRIVATE_SOURCE/.test(JSON.stringify(r)));
  assert.deepEqual(Object.keys(d).sort(),['id','code','title','description','revision','dates','message','paymentPlan','assembly','selectedOption','options','totalOptions','optionsPage','optionsPageCount'].sort());
});
test('G-04 pagination is bounded, stable, clamps after removal and does not serialize all offers',()=>{
  const s=snapshot(Array.from({length:31},(_,i)=>offer('ID-'+String(i).padStart(2,'0'),{title:'Oferta '+String(i).padStart(2,'0')})));
  const p=listAt(s,{orden:'nombre'}),p2=listAt(s,{orden:'nombre',page:'2'}),p3=listAt(s,{orden:'nombre',page:'999'});
  assert.equal(p.total,31);assert.equal(p.items.length,12);assert.equal(p.pageCount,3);assert.equal(p2.items.length,12);assert.equal(p3.page,3);assert.equal(p3.items.length,7);
  assert.equal(new Set([...p.items,...p2.items,...p3.items].map(o=>o.id)).size,31);
  assert.equal(listAt(s,{limit:'24'}).items.length,24);assert.equal(listAt(s,{limit:'48'}).items.length,31);
  assert(!('options' in p.items[0]));assert(!('payload' in p));assert(!('message' in p.items[0]));
  assert.deepEqual(listAt(snapshot([]),{page:'99'}),{revision:1,total:0,page:1,limit:12,pageCount:0,facets:{destinations:[],origins:[],regimes:[],types:[]},destinationSummaries:[],items:[]});
});
test('G-05 accent-insensitive text and combined origin, destination, regime, type filters',()=>{
  const other=offer('OTHER',{origin:'BOG',dest:'CUN',destName:'Cancún',title:'Bogotá plan'});other.variants[0].meal='TODO_INCLUIDO';
  const s=snapshot([valid,other,offer('ARUBA')]);
  assert.equal(listAt(s,{search:'canc med',destino:'cancun',origen:'MDE',regimen:'desayuno',tipo:'vuelo_hotel'}).items[0].code,valid.id);
  assert.equal(listAt(s,{search:'prd-valid'}).total,1);assert.equal(listAt(s,{regimen:'todo incluido'}).items[0].code,other.id);
  assert.equal(listAt(s,{destino:'Cancún',origen:'BOG',regimen:'DESAYUNO'}).total,0);
  assert(listAt(s).facets.destinations.includes('Cancún'));assert(listAt(s).facets.origins.includes('Bogotá'));
});
test('G-06 price summaries preserve currency, unit and occupancy; price sorting does not mix bases',()=>{
  const a=offer('A'),b=offer('B'),c=offer('C'),d=offer('D');a.variants[0].price=900000;b.variants[0].price=1500000;c.variants[0].price=400;c.variants[0].currency='USD';d.variants[0].basis='POR_PAREJA';d.variants[0].price=600000;
  const alt={...a.variants[0],id:'usd',currency:'USD',price:500},alt2={...a.variants[0],id:'triple',occupancy:'TRIPLE',price:800000};a.variants.push(alt,alt2);
  const result=listAt(snapshot([a,b,c,d]),{orden:'precio'});const prices=result.items.find(x=>x.code==='A').prices;
  assert.equal(prices.length,3);assert(prices.some(x=>x.moneda==='USD'&&x.valor===500));assert(prices.some(x=>x.ocupacion_base===3&&x.valor===800000));
  assert(result.items.findIndex(x=>x.code==='A')<result.items.findIndex(x=>x.code==='B'));
  assert(result.items.findIndex(x=>x.code==='C')>result.items.findIndex(x=>x.code==='B'));
  assert.equal(result.items.find(x=>x.code==='D').prices[0].unidad,'por_pareja');
  const desc=listAt(snapshot([a,b,c,d]),{orden:'precio_desc'});assert(desc.items.findIndex(x=>x.code==='B')<desc.items.findIndex(x=>x.code==='A'));
});
test('G-07 details paginate 50 option summaries and preserve full message independent of options page',()=>{
  const o=offer('MANY');o.variants=Array.from({length:65},(_,i)=>({...o.variants[0],id:'v'+i,price:1000000+i*1000,room:'Room '+i}));
  const s=snapshot([o]);const first=readAt(s,o),second=readAt(s,o,{page:'2'});
  assert.equal(first.options.length,50);assert.equal(second.options.length,15);assert.equal(first.totalOptions,65);assert.equal(first.message,second.message);
  const selected=readAt(s,o,{page:'2',opcion:second.options[0].id});assert.equal(selected.selectedOption.id,second.options[0].id);assert(selected.message.includes(second.options[0].room));
  assert.throws(()=>readAt(s,o,{opcion:'popt_'+'0'.repeat(28)}),e=>status(e,404));
});
test('G-08 query parameter validation rejects array, unexpected source, excessive page and nonnumeric inputs',()=>{
  for(const q of [{limit:'999'},{page:'0'},{page:'2.5'},{page:['1','2']},{search:'x'.repeat(241)},{fuente:'cazador'},{tipo:'x'},{orden:'x'},{__proto__:null,constructor:'x'}])assert.throws(()=>parseGalleryFilters(q),e=>status(e,400));
  for(const q of [{opcion:'hopt_1'},{page:'-1'},{source:'cazador'},{opcion:['popt_x']}])assert.throws(()=>parseGalleryDetailFilters(q),e=>status(e,400));
});
test('G-09 image only from exact approved, authorized single-hotel metadata and allowlisted HTTPS host',()=>{
  const o=offer('PHOTO'),s=snapshot([o]);const h={nombre:'Hotel fixture',destino:'Aruba',destino_hotel:'AUA',aprobado:true,fotos_autorizadas:true,fotos:['https://evil.invalid/image','https://cdn.travelconline.com/img.jpg']};
  assert.equal(listAt(s,{},[h]).items[0].photoUrl,h.fotos[1]);
  for(const changed of [{aprobado:false},{fotos_autorizadas:false},{nombre:'Hotel fixture 2'},{destino:'Cancún',destino_hotel:'CUN'},{fotos:['http://cdn.travelconline.com/img.jpg']},{fotos:['https://cdn.travelconline.com.evil.invalid/img.jpg']}])assert.equal(listAt(s,{},[{...h,...changed}]).items[0].photoUrl,null);
  assert.equal(listAt(s,{},[h,h]).items[0].photoUrl,null);
  o.variants.push({...o.variants[0],id:'v2',hotel:'Another hotel'});assert.equal(listAt(snapshot([o]),{},[h]).items[0].photoUrl,null);
});
test('G-10 fresh revision and removed offers are reflected; functions do not mutate workspace',()=>{
  const s=snapshot([valid]);const original=JSON.stringify(s);readAt(s,valid);listAt(s);assert.equal(JSON.stringify(s),original);
  const changed=structuredClone(valid);changed.title='Actualizada';changed.internalPaymentPlan='Nuevos abonos';const next=snapshot([changed],2);
  assert.equal(listAt(next).items[0].title,'Actualizada');assert.equal(readAt(next,changed).paymentPlan,'Nuevos abonos');assert.equal(readAt(next,changed).revision,2);
  assert.throws(()=>readAt(snapshot([],3),valid),e=>status(e,404));
});
test('G-11 existing production-like reviewed offers build without schema changes and only authorized fields are returned',()=>{
  const source=require('../../src/modules/offers-manager/config/data/reviewed-product-structures.json').offers;
  const promoted=source.map(x=>({...x,status:'PUBLICADA_DEMO',priceConfirmed:true,availabilityConfirmed:true}));
  const s=snapshot(promoted);const result=listAt(s);assert(result.total>0);assert(result.items.length<=12);assert(Buffer.byteLength(JSON.stringify(result))<100000);
  for(const x of result.items){const d=read(s,x.id,{},now);assert(typeof d.message==='string'&&d.message.length>0);assert(!('sourceCells' in d));assert(!('notes' in d));}
});

test('G-R01 geographic filter applies before pagination; code takes precedence; no unknown category accepted',()=>{
 const national=Array.from({length:15},(_,i)=>offer('N'+i,{dest:'ADZ',destName:'San Andrés'}));
 const other=[offer('P',{dest:'PUJ',destName:'Punta Cana'}),offer('CAR',{dest:'CUN',destName:'Cancún'}),offer('PAN',{dest:'BLB',destName:'Panamá Playa'}),offer('SA',{dest:'EZE',destName:'Buenos Aires'}),offer('USA',{dest:'MCO',destName:'Orlando'}),offer('EU',{dest:'MAD',destName:'Madrid'}),offer('O',{dest:'MEX',destName:'Ciudad de México'})];
 const s=snapshot([...other,...national]);const p=listAt(s,{categoria:'Nacionales'});assert.equal(p.total,15);assert.equal(p.items.length,12);assert.equal(listAt(s,{categoria:'Nacionales',page:'2'}).items.length,3);
 for(const [category,code] of [['Punta Cana','P'],['Caribe','CAR'],['Panamá','PAN'],['Suramérica','SA'],['Estados Unidos','USA'],['Europa','EU'],['Otros','O']])assert.equal(listAt(s,{categoria:category}).items[0].code,code);
 assert.throws(()=>listAt(s,{categoria:'arbitraria'}),e=>status(e,400));
});
test('G-R02 search covers actual dates, includes, original commercial source, price and combined origin',()=>{
 const a=offer('A',{origin:'CLO',includes:['Equipaje de mano'],sourceText:'Vuelos LATAM',internalAssembly:'PRIVATE_ASSEMBLY_TEST'});a.periods[0].start='2027-09-01';a.periods[0].end='2027-09-04';
 const s=snapshot([a,offer('B')]);assert.equal(listAt(s,{search:'septiembre equipaje LATAM',origen:'Cali'}).items[0].code,'A');assert.equal(listAt(s,{search:'1000000',origen:'CLO'}).total,1);assert.equal(listAt(s,{search:'PRIVATE_ASSEMBLY_TEST'}).total,0);assert(listAt(s).facets.origins.includes('Cali'));
});
test('G-R03 dates are unique, complete across pages, and retain cross-month dates; older and relevance orders work',()=>{
 const a=offer('A',{updatedAt:'2026-11-25T12:00:00Z'}),b=offer('B',{updatedAt:'2026-11-26T12:00:00Z',defaultForDestination:true});a.periods[0].extraDates=[{start:'2027-03-30',end:'2027-04-02'}];a.variants=Array.from({length:60},(_,i)=>({...a.variants[0],id:'v'+i}));
 const s=snapshot([a,b]);assert.equal(listAt(s,{orden:'actualizacion_asc'}).items[0].code,'A');assert.equal(listAt(s,{orden:'relevancia'}).items[0].code,'B');assert.equal(listAt(s,{orden:'relevancia'}).items[0].highlighted,true);const d=readAt(s,a);assert.equal(d.dates.length,2);assert.equal(d.dates[1].returnDate,'2027-04-02');assert.deepEqual(d.dates,readAt(s,a,{page:'2'}).dates);assert.equal(d.options.length,50);
});

test('G-D01 destination minima cover all pages and react to origin and search without leaking internal data',()=>{
 const offers=Array.from({length:20},(_,i)=>{const o=offer('MIN-'+String(i).padStart(2,'0'),{title:'Oferta '+String(i).padStart(2,'0'),internalAssembly:'PRIVATE_ASSEMBLY_MIN'});o.variants[0].price=2000000-i*10000;return o;});
 const cheapest=offer('LAST',{title:'ZZ oferta económica',origin:'BOG'});cheapest.variants[0].price=800000;offers.push(cheapest);
 const s=snapshot(offers),before=JSON.stringify(s),a=listAt(s,{orden:'nombre'}),b=listAt(s,{orden:'nombre',page:'2'});
 assert.equal(a.items.length,12);assert(!a.items.some(o=>o.code==='LAST'));
 assert.deepEqual(a.destinationSummaries,b.destinationSummaries);assert.equal(a.destinationSummaries[0].offerCount,21);assert.equal(a.destinationSummaries[0].prices[0].valor,800000);
 const med=listAt(s,{origen:'MDE'});assert.equal(med.destinationSummaries[0].offerCount,20);assert.equal(med.destinationSummaries[0].prices[0].valor,1810000);
 assert.equal(listAt(s,{search:'ZZ'}).destinationSummaries[0].prices[0].valor,800000);
 assert.equal(listAt(s,{search:'sin coincidencias'}).destinationSummaries.length,0);
 assert(!JSON.stringify(a).includes('PRIVATE_ASSEMBLY_MIN'));assert.equal(JSON.stringify(s),before);
});
test('G-D02 Punta Cana splits actual options by duration and RIU and filtering preserves sibling choices',()=>{
 const a=offer('PUJ4',{dest:'PUJ',destName:'Punta Cana'}),b=offer('PUJ5',{dest:'PUJ',destName:'Punta Cana'}),riu=offer('RIU',{dest:'PUJ',destName:'Punta Cana'});
 a.variants[0].price=1899000;b.periods[0].end='2027-02-05';b.periods[0].nights=4;b.variants[0].price=2199000;riu.variants[0].hotel='Hotel RIU Bambu';riu.variants[0].price=2399000;
 const outside=offer('ARUBA');outside.variants[0].price=1;const s=snapshot([a,b,riu,outside]);
 const all=listAt(s,{categoria:'Punta Cana'}),labels=all.destinationSummaries.map(d=>d.label);
 assert.deepEqual(labels,['Punta Cana 4 días','Punta Cana 5 días','RIU Punta Cana']);
 const four=listAt(s,{categoria:'Punta Cana',grupo:'punta cana 4 dias',page:'999'});
 assert.equal(four.total,1);assert.equal(four.page,1);assert.equal(four.items[0].code,'PUJ4');assert.equal(four.items[0].prices[0].valor,1899000);
 assert.deepEqual(four.destinationSummaries,all.destinationSummaries);
 assert.equal(listAt(s,{grupo:'RIU Punta Cana'}).items[0].code,'RIU');
 assert.equal(listAt(s,{grupo:'no existe'}).total,0);
 assert.throws(()=>parseGalleryFilters({grupo:['Aruba','Cancún']}),e=>status(e,400));
});
test('G-D03 minima retain currency, pricing unit and occupancy independently and ignore withdrawn offers',()=>{
 const a=offer('COP'),b=offer('USD'),c=offer('PAIR'),d=offer('TRIPLE'),draft=offer('DRAFT',{status:'BORRADOR'});
 a.variants[0].price=1500000;b.variants[0].price=400;b.variants[0].currency='USD';c.variants[0].price=1200000;c.variants[0].basis='POR_PAREJA';d.variants[0].price=1000000;d.variants[0].occupancy='TRIPLE';draft.variants[0].price=1;
 const summary=listAt(snapshot([a,b,c,d,draft])).destinationSummaries[0];assert.equal(summary.offerCount,4);assert.equal(summary.prices.length,4);
 assert(summary.prices.some(p=>p.moneda==='USD'&&p.valor===400));assert(summary.prices.some(p=>p.unidad==='por_pareja'&&p.valor===1200000));assert(summary.prices.some(p=>p.ocupacion_base===3&&p.valor===1000000));assert(summary.prices.some(p=>p.moneda==='COP'&&p.unidad==='por_persona'&&p.ocupacion_base===2&&p.valor===1500000));
});
test('G-D04 country buckets group South American destinations while Orlando and Miami remain distinct',()=>{
 const s=snapshot([offer('EZE',{dest:'EZE',destName:'Buenos Aires'}),offer('BUE',{dest:'BUE',destName:'Argentina'}),offer('GIG',{dest:'GIG',destName:'Río de Janeiro'}),offer('MCO',{dest:'MCO',destName:'Orlando'}),offer('MIA',{dest:'MIA',destName:'Miami'})]);
 const south=listAt(s,{categoria:'Suramérica'});assert.deepEqual(south.destinationSummaries.map(d=>d.label),['Argentina','Brasil']);assert.equal(listAt(s,{categoria:'Suramérica',grupo:'Argentina'}).total,2);
 assert.deepEqual(listAt(s,{categoria:'Estados Unidos'}).destinationSummaries.map(d=>d.label),['Miami','Orlando']);assert.equal(listAt(s,{grupo:'Orlando'}).items[0].code,'MCO');
});
