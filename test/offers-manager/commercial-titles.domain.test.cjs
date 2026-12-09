// Pure domain regression: real validation/normalization, no server or database.
const {test}=require('node:test'),assert=require('node:assert/strict');
const ts=require('typescript'),fs=require('node:fs');
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,file);
const {offer,workspace,now}=require('./fixtures.ts');
const {formatAdvisorPreview}=require('../../src/modules/offers-manager/domain/advisor-message.ts');
const {build,detail}=require('../../src/modules/offers-query/domain/query-engine.ts');
const {listProductGallery,readProductGallery}=require('../../src/modules/offers-manager/gallery/product-gallery.ts');
const {normalizeState,preserveEditableFields}=require('../../src/modules/offers-manager/domain/offer-normalizer.ts');
const {validateWorkspace,parseWorkspace}=require('../../src/modules/offers-manager/domain/offer-validator.ts');
const {piAdopt}=require('../../src/modules/offers-manager/imports/product-parser.ts');
const {commercialOfferTitle}=require('../../src/modules/offers-manager/domain/offer-titles.ts');
const settings={hotels:[],services:{transferGroups:[],domesticDestinations:[]}};
const model=o=>build({payload:workspace([o]),rows:[],config:settings,now});
const snapshot=o=>({id:1,revision:1,payload:workspace([o]),updatedAt:'2026-12-09T17:00:00.000Z'});

test('historical offers retain identical messages when the new commercial name initially duplicates their title',()=>{
  for(const title of ['Bloqueos Santa Marta desde Medellín','TRAVEL SALE 2X1 PUNTA CANA','EUROPA 17 días 15 noches visitando 4 países']){
    const o=offer('LEGACY',{title}),before=JSON.stringify(o);
    assert.equal(formatAdvisorPreview({...o,commercialTitle:title}),formatAdvisorPreview(o));
    const m=model(o),n=model({...o,commercialTitle:title});
    assert.deepEqual(n.groups,m.groups);assert.equal(JSON.stringify(o),before);
  }
});
test('commercial edit reaches advisor copy, Product cards and bot messages without changing option prices, dates or IDs',()=>{
  const o=offer('SMR',{title:'Bloqueos Santa Marta desde Medellín',dest:'SMR',destName:'Santa Marta'});
  const old=model(o),edited={...o,commercialTitle:'Santa Marta desde Medellín'},m=model(edited),id=m.groups[0].id;
  assert.deepEqual(m.groups[0].options,old.groups[0].options);
  const s=snapshot(edited),page=listProductGallery(s,{},[],now),card=readProductGallery(s,id,{},now);
  assert.equal(page.items[0].title,'Santa Marta desde Medellín');
  assert.match(card.message,/^Santa Marta /);assert.doesNotMatch(card.message,/Bloqueos/);
  const bot=detail(m,id,{},'mensaje');
  assert.equal(detail(m,id).titulo,'Santa Marta desde Medellín');assert.doesNotMatch(JSON.stringify(bot),/Bloqueos/);
  assert.doesNotMatch(formatAdvisorPreview(edited),/Bloqueos/);
  assert.doesNotMatch(formatAdvisorPreview(edited,edited.variants[0].id,'selectedVariant'),/Bloqueos/);
  assert.equal(o.title,'Bloqueos Santa Marta desde Medellín');assert.equal(o.commercialTitle,undefined);
});
test('independent titles persist through validation, normalization, JSON reload and a later save from an older client',()=>{
  const o=offer('SMR',{title:'Bloqueos Santa Marta',commercialTitle:'Santa Marta'}),unrelated=offer('OTHER',{title:'Otra oferta'});
  const before=workspace([o,unrelated]),input=structuredClone(before);
  input.offers[0].commercialTitle='Santa Marta Travel Sale';
  const saved=normalizeState(before,validateWorkspace(input));
  const loaded=parseWorkspace(JSON.stringify(saved));
  assert.equal(loaded.offers[0].title,o.title);assert.equal(loaded.offers[0].commercialTitle,'Santa Marta Travel Sale');
  assert.deepEqual(loaded.offers[0].periods,o.periods);assert.deepEqual(loaded.offers[0].variants,o.variants);
  assert.deepEqual(loaded.offers[1],unrelated);
  const stale=structuredClone(loaded);delete stale.offers[0].commercialTitle;stale.offers[0].notes='Cambio interno';
  assert.equal(normalizeState(loaded,stale).offers[0].commercialTitle,'Santa Marta Travel Sale');
});
test('reimport without the new field preserves the existing public title through the import adoption path',()=>{
  const old=offer('OLD',{title:'Bloqueos Santa Marta',commercialTitle:'Santa Marta Travel Sale'});
  const incoming=offer('NEW',{title:old.title});
  const adopted=preserveEditableFields(old,piAdopt(incoming,old));
  assert.equal(adopted.id,old.id);assert.equal(adopted.commercialTitle,old.commercialTitle);
});
test('clearing a public name never exposes the separated internal title and invalid field types are rejected',()=>{
  const o=offer('EMPTY',{title:'INTERNAL_CONTROL',commercialTitle:'  ',destName:'Santa Marta',dest:'SMR'});
  assert.equal(commercialOfferTitle(o),'Santa Marta');assert.doesNotMatch(formatAdvisorPreview(o),/INTERNAL_CONTROL/);
  for(const value of [null,42,{},[]])assert.throws(()=>validateWorkspace(workspace([{...o,commercialTitle:value}])));
});
test('literal original-text mode keeps its chosen commercial wording',()=>{
  const o=offer('RAW',{title:'CONTROL INTERNO',commercialTitle:'Título público',messageMode:'ORIGINAL_EXCEL',commercialMessage:'Texto original seleccionado por Producto'});
  assert.equal(formatAdvisorPreview(o),formatAdvisorPreview({...o,commercialTitle:'Otro título público'}));
  assert.match(formatAdvisorPreview(o),/Texto original seleccionado por Producto/);
});
