'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const http = require('node:http');
const {execFile} = require('node:child_process');
const runFile = require('node:util').promisify(execFile);
const legacySelector = require('../../src/infrastructure/hunter-sync/hunter-selection.cjs');
const legacyEngine = require('../../src/modules/offers-query/engine.cjs');
const legacySync = require('../../src/infrastructure/hunter-sync/hunter-sync.cjs');
const services = require('../../src/modules/offers-manager/config/data/hunter-services.json');
const now = Date.parse('2026-12-14T20:00:00Z');
const hotel = {id:'MASTER-4700919',name:'Fixture Cancun',destination:'Cancún'};
const row = (patch={}) => ({id:1,id_vuelo:1,hotel_code:hotel.id,origen:'BOG',destino_vuelo:'CUN',
  ida:'2027-02-01',regreso:'2027-02-04',noches:3,regimen:'DESAYUNO',habitacion:'Doble',
  fecha_consulta:'2026-12-14',moneda:'COP',precio_vuelo:850000,cargo_fijo_vuelo:250000,
  precio_hotel_total:2000000,precio_paquete_persona:1850000,
  deeplink_hotel:'https://example.test/?distribution=2-0',...patch});
const engines = [['CJS',legacyEngine,legacySelector,legacySync]];
let nativePricing;
if (process.env.AVIOA_NATIVE_BUILD) {
  const root = path.resolve(process.env.AVIOA_NATIVE_BUILD);
  engines.push(['TS', require(path.join(root,'src/modules/offers-query/domain/query-engine.js')),
    require(path.join(root,'src/modules/offers-manager/catalog/hunter-selection.js')),
    require(path.join(root,'src/modules/offers-manager/catalog/hunter-sync-core.js'))]);
  nativePricing = require(path.join(root,'src/modules/offers-manager/catalog/hunter-pricing.js'));
}
for (const [name, engine, selector, sync] of engines) {
  test(`${name}: API total charges the fixed fee exactly once without TA`,()=>{
    for (const charge of [0,125000,250000]) {
      const r=row({precio_vuelo:600000+charge,cargo_fijo_vuelo:charge,precio_paquete_persona:1600000+charge});
      const model=engine.build({rows:[r],payload:{offers:[]},config:{hotels:[hotel],services},now});
      assert.equal(model.groups[0].options[0].precio.valor,1814200+charge);
      assert.equal(selector.comparablePrice(r),1708000+charge);
    }
  });
  test(`${name}: legacy rows retain their existing price`,()=>{
    const r=row();delete r.cargo_fijo_vuelo;
    assert.equal(selector.comparablePrice(r),2003000);
    assert.doesNotThrow(()=>sync.validateRow(r,'2026-12-14',new Set([hotel.id])));
  });
  test(`${name}: invalid fixed charge rejected by import and excluded from catalog`,()=>{
    for(const bad of [-1,999,'125000',NaN,true,900000]) {
      const r=row({cargo_fijo_vuelo:bad});
      assert.throws(()=>sync.validateRow(r,'2026-12-14',new Set([hotel.id])),/Cargo fijo/);
      assert.equal(selector.selectRows([r],{now}).current.length,0);
    }
  });
  test(`${name}: ranking accounts for TA exemption`,()=>{
    const viva=row({id:1,precio_vuelo:725000,cargo_fijo_vuelo:125000,precio_paquete_persona:1725000});
    const other=row({id:2,precio_vuelo:710000,cargo_fijo_vuelo:0,precio_paquete_persona:1710000,habitacion:'Otra doble'});
    const selected=selector.selectRows([viva,other],{now}).current;
    assert.equal(selected.find(r=>r._avioa_selection.recommended).id,1);
  });
}
if (nativePricing) {
  test('Native catalog breakdown and repeated formatting keep the fee fixed',()=>{
    const r=row(),h={hotel_id:hotel.id,destino:'Cancún'};
    const p=nativePricing.hunterServiceRate(h,r);
    assert.equal(p.serviceBreakdown.flightBase,600000);
    assert.equal(p.serviceBreakdown.flightFixedCharge,250000);
    assert.equal(p.serviceBreakdown.flightTA,108000);
    assert.equal(p.serviceBreakdown.flightTotal,958000);
    assert.equal(p.precio_paquete_persona,2064200);
    assert.equal(nativePricing.hunterServiceRate(h,p).precio_paquete_persona,p.precio_paquete_persona);
    assert.match(nativePricing.hunterServicesText(p),/Cargo fijo Viva México \(sin TA\)/);
  });
}
for (const [title,patch,ok] of [
  ['metadata present',{cargo_fijo_vuelo:0},true],
  ['metadata omitted',{},false],
  ['invalid string',{cargo_fijo_vuelo:'125000'},false],
]) {
  test(`Live-contract checker: ${title}`,async()=>{
    let auth=false;
    const server=http.createServer((req,res)=>{
      auth=req.headers.authorization==='Bearer offline-fixture';
      res.setHeader('content-type','application/json');
      res.end(JSON.stringify({tipo:'avioa_cazador_sqlite_readonly',ofertas:[{precio_vuelo:600000,...patch}]}));
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    try {
      const task=runFile(process.execPath,['scripts/check-hunter-fixed-charge.cjs'],{cwd:path.resolve(__dirname,'../..'),
        env:{...process.env,CAZADOR_API_URL:`http://127.0.0.1:${server.address().port}`,CAZADOR_API_TOKEN:'offline-fixture'}});
      if(ok)assert.match((await task).stdout,/CONTRATO VERIFICADO/);
      else await assert.rejects(task);
      assert.equal(auth,true);
    } finally {await new Promise(resolve=>server.close(resolve));}
  });
}
