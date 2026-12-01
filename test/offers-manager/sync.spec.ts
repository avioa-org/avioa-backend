import 'reflect-metadata';
import { PrismaClient } from '../../generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { synchronize, downloadCapture, validateRow } from '../../src/modules/offers-manager/catalog/hunter-sync-core';
import { HunterSyncService } from '../../src/modules/offers-manager/catalog/hunter-sync.service';
import { OffersDataProvider } from '../../src/modules/offers-manager/config/offers-data.provider';
import { workspace, rate, now } from './fixtures';
const url=process.env.OFFERS_TEST_DATABASE_URL;
const isolated=url?describe:describe.skip;
const token='synthetic_sync_token_for_tests_1234567890';
const config={enabled:true,base:'https://fixture.invalid',token};
function transport(rows:any[],count=rows.length) {
  return jest.fn(async(input:string)=>{
    const u=new URL(input);
    if(u.pathname==='/v1/capturas')return new Response(JSON.stringify({capturas:[{fecha:'2026-11-26',tarifas:count}]}));
    if(u.pathname==='/v1/paquetes'&&u.searchParams.get('limit')==='1')return new Response(JSON.stringify({snapshot_until_id:100}));
    if(u.pathname==='/v1/paquetes')return new Response(JSON.stringify({tipo:'avioa_cazador_sqlite_readonly',snapshot_until_id:100,after_id:0,next_after_id:rows.at(-1)?.id??0,ofertas:rows,count:rows.length,has_more:false}));
    throw new Error('Unexpected outbound path in fixture');
  });
}
isolated('C-044–049 real PostgreSQL readonly synchronization with HTTP mocks',()=>{
 let prisma:PrismaClient;
 beforeAll(async()=>{
  const u=new URL(url!);if(!['localhost','127.0.0.1','[::1]'].includes(u.hostname)||u.pathname!=='/offers_phase5_test')throw Error('Refusing non-isolated DB');
  prisma=new PrismaClient({adapter:new PrismaPg({connectionString:url!})});await prisma.$connect();
  const {Client}=require('pg'),c=new Client({connectionString:url!});await c.connect();
  for(const n of ['20261119152118_add_offers_workspace','20261121_hunter_sync'])await c.query(readFileSync(resolve('prisma/migrations',n,'migration.sql'),'utf8').replace(/CREATE TABLE /g,'CREATE TABLE IF NOT EXISTS '));await c.end();
 });
 afterAll(async()=>prisma?.$disconnect());
 afterEach(()=>jest.restoreAllMocks());
 beforeEach(async()=>{
  await prisma.$transaction([prisma.offersHunterCapture.deleteMany(),prisma.offersHunterSyncState.deleteMany()]);
  const payload=JSON.stringify(workspace());await prisma.offersWorkspaceState.upsert({where:{id:1},create:{id:1,revision:1,payload,updatedAt:'2026-11-26T17:00:00.000Z'},update:{payload}});
 });
 it('C-040 status reads a consistent summary without starting synchronization or exposing source credentials',async()=>{
  await prisma.offersHunterCapture.create({data:{captureDate:'2026-11-26',rates:1,payload:JSON.stringify([rate()]),updatedAt:new Date(now)}});
  await prisma.offersHunterSyncState.create({data:{id:1,totalRates:1,lastSuccessAt:new Date(now),lastError:null}});
  const service=new HunterSyncService(prisma as any,new OffersDataProvider()),spy=jest.spyOn(service,'trigger');
  const status=await service.status();expect(status).toMatchObject({enabled:false,running:false,totalRates:1,lastError:null});
  expect(status.captures[0]).toMatchObject({date:'2026-11-26',rates:1});expect(spy).not.toHaveBeenCalled();expect(JSON.stringify(status)).not.toContain(token);
 });
 it('C-044 full bootstrap, incremental after15min, full after24h and no manual mutations',async()=>{
  const before=await prisma.offersWorkspaceState.findUnique({where:{id:1}}),fetchImpl=transport([rate()]);
  await synchronize({prisma,config,seed:[],ids:['73440'],full:true,fetchImpl,now});
  const first=await prisma.offersHunterSyncState.findUniqueOrThrow({where:{id:1}});expect(first.lastFullAt!.getTime()).toBe(now);
  await synchronize({prisma,config,seed:[],ids:['73440'],fetchImpl,now:now+15*60000});
  const incremental=await prisma.offersHunterSyncState.findUniqueOrThrow({where:{id:1}});expect(incremental.lastFullAt).toEqual(first.lastFullAt);expect(incremental.lastSuccessAt!.getTime()).toBe(now+15*60000);
  await synchronize({prisma,config,seed:[],ids:['73440'],fetchImpl,now:now+24*3600000});
  expect((await prisma.offersHunterSyncState.findUniqueOrThrow({where:{id:1}})).lastFullAt!.getTime()).toBe(now+24*3600000);
  expect(await prisma.offersWorkspaceState.findUnique({where:{id:1}})).toEqual(before);
  expect(fetchImpl.mock.calls.every(([uri])=>['/v1/capturas','/v1/paquetes'].includes(new URL(uri).pathname))).toBe(true);
 });
 it('C-047 full upsert retains absent IDs; duplicates update in place',async()=>{
  await synchronize({prisma,config,seed:[],ids:['73440'],full:true,fetchImpl:transport([rate(1),rate(2)]),now});
  await synchronize({prisma,config,seed:[],ids:['73440'],full:true,fetchImpl:transport([rate(1,{habitacion:'Actualizada'})]),now:now+1000});
  const rows=JSON.parse((await prisma.offersHunterCapture.findUniqueOrThrow({where:{captureDate:'2026-11-26'}})).payload);
  expect(rows).toHaveLength(2);expect(rows.find((r:any)=>r.id===1).habitacion).toBe('Actualizada');
 });
 it('C-048 incomplete capture rolls back partial writes and records sanitized error',async()=>{
  await synchronize({prisma,config,seed:[],ids:['73440'],full:true,fetchImpl:transport([rate(1)]),now});
  const before=await prisma.offersHunterCapture.findMany();
  await expect(synchronize({prisma,config,seed:[rate(3,{fecha_consulta:'2026-11-25'})],ids:['73440'],full:true,fetchImpl:transport([],2),now:now+1000})).rejects.toThrow('Captura incompleta');
  expect(await prisma.offersHunterCapture.findMany()).toEqual(before);
  const state=await prisma.offersHunterSyncState.findUniqueOrThrow({where:{id:1}});expect(state.lastSuccessAt!.getTime()).toBe(now);expect(state.lastError).not.toContain(token);expect(state.lastError!.length).toBeLessThanOrEqual(400);
 });
 it('C-048 HTTP failure hides token and retains last valid data',async()=>{
  const failure=jest.fn(async()=>{throw Error('network error '+token)});
  await expect(synchronize({prisma,config,seed:[],ids:['73440'],fetchImpl:failure,now})).rejects.toThrow('No se pudo conectar');
  expect((await prisma.offersHunterSyncState.findUniqueOrThrow({where:{id:1}})).lastError).not.toContain(token);expect(await prisma.offersHunterCapture.count()).toBe(0);
 });
 it('C-044 advisory lock excludes second instance without modifying status',async()=>{
  let release!:()=>void,acquired!:()=>void;const wait=new Promise<void>(r=>release=r),ready=new Promise<void>(r=>acquired=r);
  const holding=prisma.$transaction(async tx=>{await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(894613)');acquired();await wait;},{timeout:30000});
  await ready;try{const out=await synchronize({prisma,config,seed:[],ids:['73440'],fetchImpl:transport([]),now});expect(out).toEqual({busy:true});}finally{release();await holding;}
 });
 it('C-049 RepeatableRead prevents mixed metadata/rows/status during a concurrent refresh',async()=>{
  // This snapshot uses fixed capture fixtures. Its age must not depend on the host clock.
  jest.spyOn(Date,'now').mockReturnValue(now);
  const {HunterCatalogService}=require('../../src/modules/offers-manager/catalog/hunter-catalog.service');
  const {OffersManagerNativeService}=require('../../src/modules/offers-manager/offers-manager.native.service');
  const {admin}=require('./fixtures'),data=new OffersDataProvider();
  await prisma.offersHunterCapture.create({data:{captureDate:'2026-11-26',payload:JSON.stringify([rate(1)]),rates:1,updatedAt:new Date(now)}});
  await prisma.offersHunterSyncState.create({data:{id:1,totalRates:1,lastSuccessAt:new Date(now)}});
  let release!:()=>void,signal!:()=>void;const wait=new Promise<void>(r=>release=r),ready=new Promise<void>(r=>signal=r);let first=true;
  const wrapped:any={$transaction:(fn:any,opts:any)=>prisma.$transaction(async tx=>fn(new Proxy(tx,{get(target,key){if(key!=='offersHunterCapture')return (target as any)[key];return new Proxy(tx.offersHunterCapture,{get(delegate,k){if(k!=='findMany')return (delegate as any)[k];return async(args:any)=>{const rows=await tx.offersHunterCapture.findMany(args);if(first){first=false;signal();await wait;}return rows;};}});}})),opts)};
  const sync=new HunterSyncService(prisma as any,data),native=new OffersManagerNativeService(prisma as any),catalog=new HunterCatalogService(wrapped,data,sync,native);
  const reading=catalog.snapshot(admin);await ready;
  try{await prisma.$transaction([prisma.offersHunterCapture.update({where:{captureDate:'2026-11-26'},data:{payload:JSON.stringify([rate(2),rate(3)]),rates:2}}),prisma.offersHunterSyncState.update({where:{id:1},data:{totalRates:2,lastSuccessAt:new Date(now+1000)}})]);}finally{release();}
  const snapshot=await reading;expect(snapshot.metadata.rates).toBe(1);expect(snapshot.status.totalRates).toBe(1);expect(snapshot.rows.map((r:any)=>r.id)).toEqual([1]);
 });

});
describe('Synchronization isolated boundaries',()=>{
 it('C-041 manual trigger requires update and reports disabled without outbound work',()=>{
  const {HunterCatalogController}=require('../../src/modules/offers-manager/catalog/hunter-catalog.controller');
  const {OffersManagerNativeService}=require('../../src/modules/offers-manager/offers-manager.native.service');
  const {editor}=require('./fixtures'),service=new HunterSyncService({} as any,new OffersDataProvider()),native=new OffersManagerNativeService({} as any);
  const trigger=jest.spyOn(service,'trigger'),controller=new HunterCatalogController({} as any,service,native);
  expect(()=>controller.trigger(editor([]))).toThrow();expect(trigger).not.toHaveBeenCalled();
  expect(controller.trigger(editor(['update']))).toEqual({accepted:false,disabled:true,error:null});expect(trigger).toHaveBeenCalledTimes(1);
 });
 it('C-044 service does not auto-start when disabled, interval is15minutes',()=>{
  const old=process.env.CAZADOR_SYNC_ENABLED;process.env.CAZADOR_SYNC_ENABLED='false';
  try{const service=new HunterSyncService({} as any,new OffersDataProvider()),spy=jest.spyOn(service,'trigger');service.onApplicationBootstrap();service.scheduledSync();expect(spy).not.toHaveBeenCalled();expect(service.trigger()).toMatchObject({accepted:false,disabled:true});}
  finally{if(old===undefined)delete process.env.CAZADOR_SYNC_ENABLED;else process.env.CAZADOR_SYNC_ENABLED=old;}
  expect(Reflect.getMetadata('SCHEDULE_INTERVAL_OPTIONS',HunterSyncService.prototype.scheduledSync)).toEqual(expect.objectContaining({timeout:900000}));
 });
 it('C-045 fails after1000pages and never uses a real transport',async()=>{
  let calls=0;const req=async(url:string)=>{calls++;const after=Number(new URL('https://fixture.invalid'+url).searchParams.get('after_id'));return {tipo:'avioa_cazador_sqlite_readonly',snapshot_until_id:999999,after_id:after,next_after_id:after+1,ofertas:[rate(after+1)],count:1,has_more:true};};
  await expect(downloadCapture({request:req,capture:'2026-11-26',watermark:999999,ids:new Set(['73440'])})).rejects.toThrow('límite de paginación');expect(calls).toBe(1000);
 });
 it('C-046 all17869 recovered seed rows validate without renewing dates or network',()=>{
  const data=new OffersDataProvider(),ids=new Set(data.hotelIds);
  expect(data.seed).toHaveLength(17869);
  for(const row of data.seed)validateRow(row,String(row.fecha_consulta).slice(0,10),ids);
 });
});
