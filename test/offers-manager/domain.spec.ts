import { OffersManagerNativeService } from '../../src/modules/offers-manager/offers-manager.native.service';
import { cleanProductPreferences, offerRoute } from '../../src/modules/offers-manager/domain/product-preferences';
import { originalData } from '../../src/modules/offers-manager/config/offers-data-files';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { OffersPolicyService } from '../../src/modules/offers-manager/authorization/offers-policy.service';
import { normalizeState, summarize } from '../../src/modules/offers-manager/domain/offer-normalizer';
import { validateWorkspace, diagnostics } from '../../src/modules/offers-manager/domain/offer-validator';
import { formatOfferMessage, money } from '../../src/modules/offers-manager/domain/offer-message';
import { piPrepare, piAdopt } from '../../src/modules/offers-manager/imports/product-parser';
import { selectRows, comparablePrice, captureTime } from '../../src/modules/offers-manager/catalog/hunter-selection';
import { hunterServiceRate, hunterCustomerMessage, czRouteIssue } from '../../src/modules/offers-manager/catalog/hunter-pricing';
import { validateRow, mergeRows, downloadCapture, parseConfig } from '../../src/modules/offers-manager/catalog/hunter-sync-core';
import { admin, editor, offer, workspace, rate, now } from './fixtures';
const hotel: any = { hotel_id: '73440', nombre: 'Divi Dutch Village Beach Resort', destino: 'Aruba', condiciones: [] };
describe('Native original domain rules', () => {
  const policy = new OffersPolicyService();
  it('T-012/013 read requires AND, ACTIVE remains corporate guard responsibility', () => {
    expect(() => policy.assertRead(admin)).not.toThrow();
    const user = editor(); expect(() => policy.assertRead(user)).not.toThrow();
    for (const key of ['OFFERS', 'OFFERS_INTERNAL']) expect(() => policy.assertRead({ ...user, modulePermissions: user.modulePermissions.filter((p: any) => p.module !== key) })).toThrow(ForbiddenException);
    expect(() => policy.assertRead({ ...user, modulePermissions: user.modulePermissions.map((p: any) => ({ ...p, canAccess: false })) })).toThrow(ForbiddenException);
  });
  it('T-014/015/016 empty actions do not authorize any mutation; leader is no bypass', () => {
    for (const action of ['create', 'update', 'delete'] as const) expect(() => policy.assertAction({ ...editor(), isLeader: true }, action)).toThrow(ForbiddenException);
    expect(() => policy.assertAction(editor(['update']), 'update')).not.toThrow();
    expect(policy.session(editor()).canApprove).toBe(false);
  });
  it('T-015 metadata deltas require update, and mixed deltas require all actions', () => {
    const a = workspace(), b = { ...a, removedPilotIds: ['old'] };
    expect(() => policy.assertDelta(editor(['create']), a, b)).toThrow(ForbiddenException);
    expect(() => policy.assertDelta(editor(['create','delete']), a, workspace([offer('NEW')]))).not.toThrow();
  });
  it('O-012/049 structural shape is enforced but commercial incompleteness is saveable', () => {
    expect(() => validateWorkspace(workspace([offer('DRAFT', { title: '', dest: '', periods: [], variants: [], status: 'BORRADOR', priceConfirmed: false, availabilityConfirmed: false })]))).not.toThrow();
    expect(diagnostics(offer('DRAFT', { title: '', periods: [], variants: [], priceConfirmed: false, availabilityConfirmed: false })).blockers.length).toBeGreaterThan(0);
    expect(() => validateWorkspace(workspace([offer('X'),offer('X')]))).toThrow(BadRequestException);
    expect(() => validateWorkspace(workspace([offer('X',{ periods: 'invalid' })]))).toThrow(BadRequestException);
    expect(() => validateWorkspace(workspace([offer('X',{ status: 'INVENTED' })]))).toThrow(BadRequestException);
    expect(() => validateWorkspace(workspace(Array.from({length:5001},(_,i)=>offer(String(i)))))).toThrow();
  });
  it('O-013/014 name replacement preserves target identity, opaque metadata and internal content', () => {
    const old = offer('OLD', { title: 'Arúba   Plan', opaque: { preserved: true }, workbookKey: 'source-key', internalPaymentPlan: 'privado', defaultForDestination: true });
    const next = offer('NEW', { title: ' aruba plan ', internalPaymentPlan: '' });
    const after = normalizeState(workspace([old]), workspace([old,next]), '2026-11-27T12:00:00.000Z');
    expect(after.offers).toHaveLength(1); expect(after.offers[0]).toMatchObject({ id: 'OLD', opaque: {preserved:true},workbookKey:'source-key',internalPaymentPlan:'privado',defaultForDestination:true });
    expect(after.offers[0].variants[0].id).toBe('OLD-v');
  });
  it('O-015/016 principal reconciles route and all effective availability flags normalize', () => {
    const a=offer('A',{defaultForDestination:true}), b=offer('B',{title:'Otra oferta',defaultForDestination:false});
    const after=normalizeState(workspace([a,b]),workspace([a,{...b,defaultForDestination:true,status:'BORRADOR',priceConfirmed:false,availabilityConfirmed:false}]));
    expect(after.offers.find(o=>o.id==='A')!.defaultForDestination).toBe(false);
    expect(after.offers.every(o=>o.status==='PUBLICADA_DEMO'&&o.priceConfirmed&&o.availabilityConfirmed)).toBe(true);
  });
  it('T-021 preserves opaque properties and server metadata against stale UI input', () => {
    const original=offer('A',{opaque:123});original.variants[0].opaqueVariant='retained';
    const before=workspace([original]);
    const changed={...offer('A'),title:'Editada'};
    const after=normalizeState({...before,opaqueRoot:{x:1}},{offers:[changed],workbookImports:['forged'],workbookImportReport:{forged:true}} as any);
    expect(after.offers[0].opaque).toBe(123);expect(after.offers[0].variants[0].opaqueVariant).toBe('retained');expect(after.opaqueRoot).toEqual({x:1});expect(after.workbookImports).toEqual(['fixture-marker']);expect(after.workbookImportReport).toEqual({retained:true});
  });
  it('T-011 summary includes priority changes',()=>{const p=workspace();expect(summarize(p,{...p,productoDefaults:{route:1}})).toContain('prioridades actualizadas');});
  it('I-018/019/021/022 deterministic parsing retains unknown year and raw fallback',()=>{
    const out=piPrepare({records:[{title:'Aruba fixture',text:'Hotel prueba sin precio',dates:'01/02 al 04/02'}]},workspace([]),[]);
    expect(out[0].offer.sourceText).toBe('Hotel prueba sin precio');expect(out[0].offer.messageMode).toBe('ORIGINAL_EXCEL');
    expect(()=>piPrepare({records:Array(201).fill({text:'x'})},workspace([]),[])).toThrow();
    expect(()=>piPrepare({records:[{text:'x'.repeat(100001)}]},workspace([]),[])).toThrow();
    expect(()=>piPrepare({records:[{text:'texto',origin:'UNKNOWN'}]},workspace([]),[])).toThrow();
  });
  it('I-020 structures require exact text/date signature, not just title',()=>{
    const known=offer('OLD',{sourceText:'texto exacto',sourceDatesText:'fechas exactas',messageMode:'ESTRUCTURADO'});
    const a=piPrepare({records:[{title:'Otro título',text:'texto exacto',dates:'fechas exactas'}]},workspace([]),[known]);
    const b=piPrepare({records:[{title:known.title,text:'texto modificado',dates:'fechas exactas'}]},workspace([]),[known]);
    expect(a[0].offer.variants.length).toBe(1);expect(b[0].offer.variants.length).toBe(0);
  });
  it('O-043/044/046/047 exact structured text excludes internal fields and old simulation warnings',()=>{
    const o=offer('MSG',{internalPaymentPlan:'NO PUBLICAR PAGO',internalAssembly:'NO PUBLICAR ARMADO'});
    const text=formatOfferMessage(o);expect(text).toContain('Hotel fixture');expect(text).toContain('1.000.000 COP');
    expect(text).not.toMatch(/NO PUBLICAR|SIMULACIÓN INTERNA|pendiente de aprobación comercial/);
    expect(formatOfferMessage(o,'missing')).toBe('Agrega una duración y una tarifa para generar la vista previa.');
    expect(formatOfferMessage(offer('EMPTY',{periods:[],variants:[]}),null,'selectedVariant')).toBe('Agrega una duración y una tarifa para generar la vista previa.');
    expect(formatOfferMessage(offer('RAW',{messageMode:'ORIGINAL_EXCEL',commercialMessage:'Texto original íntegro'}))).toBe('Texto original íntegro\n\n🧪 VISTA INTERNA: oferta aprobada para este entorno privado.');
  });
  it('T-020 currency formats do not perform FX',()=>{expect(money(1000,'COP')).toBe('1.000 COP');expect(money(1000,'USD')).toBe('1.000 USD');});
  it('C-002/050 strict72h and conservative naive timestamp handling',()=>{
    expect(captureTime('2026-11-26 19:30:00')).toBe(Date.parse('2026-11-26T05:00:00Z'));
    const at=Date.parse('2026-11-26T05:00:00Z');
    expect(selectRows([rate(1,{fecha_consulta:'2026-11-23'})],{now:at}).all).toHaveLength(0);
    expect(selectRows([rate(1,{fecha_consulta:'2026-11-23'})],{now:at-1}).all).toHaveLength(1);
    expect(selectRows([rate(1,{fecha_consulta:'2026-11-27'})],{now}).all).toHaveLength(0);
  });
  it('C-020/021 cohorts keep occupancy and currency separate; equivalent latest timestamp wins',()=>{
    const r=rate();const newer=rate(2,{fecha_consulta:'2026-11-26T16:00:00Z',precio_paquete_persona:1100000});
    const other=rate(3,{deeplink_hotel:r.deeplink_hotel.replace('2-0','3-0')});
    const out=selectRows([r,newer,other],{now});expect(out.all.map((x:any)=>x.id).sort()).toEqual([2,3]);
    expect(selectRows([rate(4,{moneda:'USD'})],{now}).all).toHaveLength(0);
  });
  it('C-022/023 >30 days chooses free cancellation then comparable price, not final services',()=>{
    const free=rate(1,{precio_paquete_persona:1300000}), nonref=rate(2,{cancelacion_gratuita:0,precio_paquete_persona:900000});
    expect(selectRows([free,nonref],{now}).current.find((x:any)=>x._avioa_selection.recommended).id).toBe(1);
    expect(comparablePrice(rate())).toBe(1090000);
    const near=[free,nonref].map(x=>({...x,ida:'2026-12-26',regreso:'2026-12-29',cancelacion_gratis_hasta:'2026-12-25'}));
    expect(selectRows(near,{now}).current.find((x:any)=>x._avioa_selection.recommended).id).toBe(2);
  });
  it('C-026/029 latest capture and history are distinct; delta is null without known adult occupancy',()=>{
    const a=rate(1,{fecha_consulta:'2026-11-25'}),b=rate(2);
    const s=selectRows([a,b],{now});expect(s.history[0].id).toBe(1);expect(s.current[0].id).toBe(2);
    const d=selectRows([rate(3,{habitacion:'Otra',deeplink_hotel:'https://viajes.avioa.co/'}),rate(4,{habitacion:'Otra2',deeplink_hotel:'https://viajes.avioa.co/'})],{now});
    expect(d.all.every((r:any)=>r._avioa_selection.difference===null)).toBe(true);
  });
  it('C-031/032/033 original TA, assistance, transfer and date-based travel days',()=>{
    const p=hunterServiceRate(hotel,rate(1,{regreso:'2027-02-05'}));
    expect(p.serviceBreakdown).toMatchObject({days:5,flightTA:90000,medicalDaily:11800,transferBase:95000,transferAmount:112100});
    expect(p.precio_paquete_persona).toBe(1261100);
    const dom=hunterServiceRate({...hotel,destino:'San Andrés'},rate());expect(dom.serviceBreakdown).toMatchObject({medicalDaily:1888,transferStatus:'NO_APLICA'});
    const pending=hunterServiceRate({...hotel,hotel_id:'UNKNOWN'},rate());expect(pending.serviceBreakdown.transferStatus).toBe('PENDIENTE');expect(pending.serviceBreakdown.transferAmount).toBeNull();
  });
  it('C-034/035/037 selected tariff message and Miami rule exclude internal cancellation details',()=>{
    const s=rate();const text=hunterCustomerMessage(hotel,s,[rate(2,{ida:'2027-02-08',regreso:'2027-02-11'})],now);
    expect(text).toContain('Opción 1');expect(text).toContain('Opción 2');expect(text).not.toContain('Política sintética');expect(text).not.toContain('https://');
    expect(czRouteIssue({hotel_id:'48491',nombre:'Miami'},[rate(1,{destino_vuelo:'MCO'})])).toContain('Miami');
  });
  it('C-045/046 incoming row validates hotel/date/prices and paginated watermark',async()=>{
    const good=rate(),allowed=new Set(['73440']);expect(()=>validateRow(good,'2026-11-26',allowed)).not.toThrow();
    for(const patch of [{moneda:'USD'},{precio_vuelo:0},{hotel_code:'UNKNOWN'},{noches:8}])expect(()=>validateRow({...good,...patch},'2026-11-26',allowed)).toThrow();
    const req=jest.fn().mockResolvedValue({tipo:'avioa_cazador_sqlite_readonly',snapshot_until_id:10,after_id:0,ofertas:[good],count:1,has_more:false,next_after_id:1});
    expect(await downloadCapture({request:req,capture:'2026-11-26',watermark:10,ids:allowed})).toEqual([good]);
    req.mockResolvedValue({tipo:'bad',snapshot_until_id:10,after_id:0,ofertas:[],count:0,has_more:true,next_after_id:0});
    await expect(downloadCapture({request:req,capture:'2026-11-26',watermark:10,ids:allowed})).rejects.toThrow();
  });
  it('C-047 absent rows are retained even in full; config defaults disabled',()=>{
    expect(mergeRows([rate(1),rate(2)],[rate(1,{habitacion:'Nueva'})]).map((x:any)=>x.id)).toEqual([1,2]);expect(parseConfig({})).toEqual({enabled:false});
    expect(()=>parseConfig({CAZADOR_SYNC_ENABLED:'true'})).toThrow();
  });
  it('O-015 exact campaign preference normalization and principal route reconciliation',()=>{
    const p=originalData<any[]>('product-campaigns').find(p=>p.origen==='MDE'&&p.destino==='Aruba');expect(p).toBeDefined();
    const chosen=offer('PREF',{destName:p.destino,origin:p.origen}),key=offerRoute(chosen);
    expect(cleanProductPreferences({[key]:String(p.fila),invalid:999})).toEqual({[key]:p.fila});
    const before={...workspace([chosen]),productoDefaults:{[key]:p.fila}};
    const after=normalizeState(before,{...before,offers:[{...chosen,defaultForDestination:true}]});expect(after.productoDefaults[key]).toBeUndefined();
  });
  it('O-050/051 original date and secondary diagnostics remain informative',()=>{
    const o=offer();o.periods[0].extraDates=[{id:'EX1',start:'2027-02-01',end:'2027-02-04'},{id:'EX2',start:'2027-02-01',end:'2027-02-05'}];
    o.charges=[{id:'C1',name:'Cargo',mandatory:true,included:false,amount:null}];
    const result=diagnostics(o);expect(result.blockers.join(' ')).toContain('duplicadas');expect(result.blockers.join(' ')).toContain('noches');expect(result.warnings.join(' ')).toContain('cargos obligatorios');
  });
  it('I-018 exact200records are accepted, beyond the original bound is rejected',()=>{
    const records=Array.from({length:200},(_,i)=>({title:'Fila '+i,text:'Referencia sin precio '+i}));expect(piPrepare({records},workspace([]),[])).toHaveLength(200);
    expect(piPrepare({records:[{text:'x'.repeat(100000)}]},workspace([]),[])).toHaveLength(1);
  });

  it('O-018/T-016 tombstone addition for a deleted pilot needs delete without invented update permission',()=>{
    const before=workspace([offer('PILOT',{source:'CAZADOR_PILOTO'})]),after={...before,offers:[],removedPilotIds:['PILOT']};
    expect(()=>policy.assertDelta(editor(['delete']),before,after)).not.toThrow();
    expect(()=>policy.assertDelta(editor(['delete']),before,{...after,removedPilotIds:['OTHER']})).toThrow(ForbiddenException);
  });

  it('O-044 malformed variant preview is a400 without inventing fields or mutating the draft',()=>{
    const service=new OffersManagerNativeService({} as any),o=offer('BROKEN');delete o.variants[0].occupancy;
    expect(()=>service.message(admin,{offer:o,variantId:o.variants[0].id})).toThrow(BadRequestException);
    expect(o.variants[0].occupancy).toBeUndefined();
  });

  it('O-048/049 malformed diagnostics return400 and preserve the input',()=>{
    const o=offer();o.variants='invalid';
    expect(()=>diagnostics(o)).toThrow(BadRequestException);
    expect(o.variants).toBe('invalid');
  });

});
