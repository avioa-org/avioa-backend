import { HunterCatalogService, compareTariffs } from '../../src/modules/offers-manager/catalog/hunter-catalog.service';
import { OffersManagerNativeService } from '../../src/modules/offers-manager/offers-manager.native.service';
import { admin, workspace, rate, now } from './fixtures';
const master={hotel_id:'73440',nombre:'Divi Dutch Village Beach Resort',destino:'Aruba',descripcion:'Ficha fixture',condiciones:[],fotos:[]};
describe('Native catalogue snapshot, selection and copy isolation',()=>{
 let catalog:HunterCatalogService,db:any,offers:OffersManagerNativeService,head:any,history:any[];
 beforeEach(()=>{
  jest.spyOn(Date,'now').mockReturnValue(now);history=[];
  const captures=[{captureDate:'2026-11-26',rates:3,payload:JSON.stringify([rate(1),rate(2,{habitacion:'Otra',precio_paquete_persona:1100000}),rate(3,{habitacion:'Otra2',precio_paquete_persona:1200000})])},
   {captureDate:'2026-11-25',rates:1,payload:JSON.stringify([rate(4,{fecha_consulta:'2026-11-25'})])}];
  head={id:1,revision:1,payload:JSON.stringify(workspace([])),updatedAt:'2026-11-26T17:00:00.000Z'};
  db={offersHunterCapture:{findMany:jest.fn(async(q:any)=>q.where?captures.filter(c=>q.where.captureDate.in.includes(c.captureDate)):captures)},
    offersWorkspaceState:{findUnique:async()=>structuredClone(head),updateMany:async({where,data}:any)=>{if(head.revision!==where.revision)return {count:0};head={...head,...data};return {count:1};}},
    offersAuditHistory:{create:async({data}:any)=>{history.push(data);return data;}},$executeRawUnsafe:async()=>1};
  db.$transaction=jest.fn(async(f:any)=>f(db));offers=new OffersManagerNativeService(db);
  const data:any={hotels:[master,{hotel_id:'NO-TARIFFS',nombre:'Sin tarifas',destino:'Aruba',historicos:0,paquetes:[]}],seed:[],metadata:{file:'fixture',rates:4},hotelIds:['73440','NO-TARIFFS']};
  const sync:any={status:async()=>({enabled:false,running:false,totalRates:4,captures:[]})};catalog=new HunterCatalogService(db,data,sync,offers);
 });
 afterEach(()=>jest.restoreAllMocks());
 it('C-001/011/019/049 masters retain no-offer hotel while effective visible list excludes it',async()=>{
  const s=await catalog.snapshot(admin);expect(s.hotels).toHaveLength(2);expect(s.visibleHotels).toHaveLength(1);expect(s.rows).toHaveLength(4);
  expect(s.visibleHotels[0].historicos).toBe(4);expect(s.serverEpoch).toBe(now);expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function),expect.objectContaining({isolationLevel:'RepeatableRead'}));
 });
 it('C-003/004/005/006 filtering combines prefix/accent/destination/origin/meal',async()=>{
  expect((await catalog.snapshot(admin,{search:'div dut',destino:'Aruba',origen:'MDE',regimen:'DESAYUNO'})).visibleHotels).toHaveLength(1);
  expect((await catalog.snapshot(admin,{origen:'BOG'})).visibleHotels).toHaveLength(0);
  expect((await catalog.snapshot(admin,{regimen:'TODO INCLUIDO'})).visibleHotels).toHaveLength(0);
 });
 it('C-007/020–028 any eligible alternative is selectable and history preserves explicit source',async()=>{
  const selection=await catalog.selection(admin,{hotelId:'73440',packageId:3});expect(selection.row.id).toBe(3);expect(selection.row._avioa_selection.recommended).toBe(false);
  const historical=await catalog.selection(admin,{hotelId:'73440',packageId:4});expect(historical.row._avioa_selection.current).toBe(false);
  await expect(catalog.selection(admin,{hotelId:'NO-TARIFFS',packageId:1})).rejects.toMatchObject({status:404});
  await expect(catalog.selection(admin,{hotelId:'73440',packageId:999})).rejects.toMatchObject({status:404});
 });
 it('C-008/009 sorting cannot modify recommendation; unknown travel dates sort last',()=>{
  const a={...rate(),_avioa_selection:{recommended:true}},b={...rate(2,{ida:'2027-03-01'}),_avioa_selection:{recommended:false}};
  expect([a,b].sort((x,y)=>compareTariffs(x,y,'salida_desc'))[0].id).toBe(2);expect(a._avioa_selection.recommended).toBe(true);
  expect(compareTariffs(a,{...b,ida:''},'salida')).toBeLessThan(0);
 });
 it('C-034/035 message follows explicit non-recommended option without internal URLs',async()=>{
  const out=await catalog.message(admin,{hotelId:'73440',packageId:3});expect(out.eligible).toBe(true);expect(out.text).toContain('Otra2');expect(out.text).not.toContain('https://');
 });
 it('C-038/039 derived ID is idempotent and never writes captures or source data',async()=>{
  const before=await catalog.snapshot(admin);const a=await catalog.derivedOffer(admin,{expectedRevision:1,hotelId:'73440',packageId:3,price:1});
  expect(a).toMatchObject({existing:false,offerId:'CAZ-V2-3'});expect(a.snapshot.payload.offers[0]).toMatchObject({source:'CAZADOR_DIRECTO_V2',directReference:{idPaquete:3,hotelId:'73440'}});
  expect(Number((a.snapshot.payload.offers[0] as any).variants[0].price)).toBeGreaterThan(1);
  const b=await catalog.derivedOffer(admin,{expectedRevision:2,hotelId:'73440',packageId:3});expect(b.existing).toBe(true);expect(history).toHaveLength(1);
  expect((await catalog.snapshot(admin)).rows).toEqual(before.rows);expect(db.offersHunterCapture.update).toBeUndefined();
 });
});
