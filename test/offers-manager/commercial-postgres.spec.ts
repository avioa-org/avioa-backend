import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaClient } from '../../generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { OffersApiController } from '../../src/modules/offers-query/offers-api.controller';
import { OffersApiGuard } from '../../src/modules/offers-query/offers-api.guard';
import { OffersQueryService } from '../../src/modules/offers-query/offers-query.service';
import { OffersDataProvider } from '../../src/modules/offers-manager/config/offers-data.provider';
import { PrismaService } from '../../src/infrastructure/prisma/prisma.service';
import { OffersManagerNativeService } from '../../src/modules/offers-manager/offers-manager.native.service';
import { admin, workspace, offer, rate, now } from './fixtures';
const url=process.env.OFFERS_TEST_DATABASE_URL,suite=url?describe:describe.skip;
suite('Phase8 commercial HTTP contracts backed by actual disposable PostgreSQL',()=>{
 let db:PrismaClient,app:any,external:jest.SpyInstance;
 const token='synthetic_phase8_contract_token_not_a_real_credential';
 const saved={enabled:process.env.OFFERS_BOT_API_ENABLED,hash:process.env.OFFERS_BOT_TOKEN_SHA256,secondary:process.env.OFFERS_BOT_SECONDARY_TOKEN_SHA256,base:process.env.CAZADOR_API_URL,source:process.env.CAZADOR_API_TOKEN};
 beforeAll(async()=>{
  const u=new URL(url!);if(!['127.0.0.1','localhost','[::1]'].includes(u.hostname)||u.pathname!=='/offers_phase5_test')throw Error('Disposable loopback DB required');
  db=new PrismaClient({adapter:new PrismaPg({connectionString:url!})});await db.$connect();
  const{Client}=require('pg'),c=new Client({connectionString:url!});await c.connect();for(const name of['20261119152118_add_offers_workspace','20261121_hunter_sync'])await c.query(readFileSync(resolve('prisma/migrations',name,'migration.sql'),'utf8').replace(/CREATE TABLE /g,'CREATE TABLE IF NOT EXISTS '));await c.end();
  process.env.OFFERS_BOT_API_ENABLED='true';process.env.OFFERS_BOT_TOKEN_SHA256=createHash('sha256').update(token).digest('hex');delete process.env.OFFERS_BOT_SECONDARY_TOKEN_SHA256;process.env.CAZADOR_API_URL='https://fixture.invalid';process.env.CAZADOR_API_TOKEN='synthetic_private_source_token_for_fixture_only';
  const module=await Test.createTestingModule({controllers:[OffersApiController],providers:[OffersQueryService,OffersDataProvider,OffersApiGuard,{provide:PrismaService,useValue:db}]}).compile();app=module.createNestApplication({logger:false});await app.init();
 });
 beforeEach(async()=>{
  jest.spyOn(Date,'now').mockReturnValue(now);
  external=jest.spyOn(globalThis,'fetch').mockImplementation(async input=>{if(!String(input).startsWith('https://fixture.invalid/v1/hoteles/73440/politicas'))throw Error('External transport forbidden in local contract test');return new Response(JSON.stringify({hotel:{id:'73440',nombre:'Fixture',destino:'Aruba'},politicas:{ninos:null},estado:'sin_informacion_ninos',actualizado_en:null}));});
  await db.$transaction([db.offersAuditHistory.deleteMany(),db.offersWorkspaceState.deleteMany(),db.offersHunterCapture.deleteMany(),db.offersHunterSyncState.deleteMany()]);
  const payload=JSON.stringify(workspace([offer('MANUAL-A'),offer('MANUAL-B',{title:'Otra oferta'})]));
  await db.offersWorkspaceState.create({data:{id:1,revision:1,payload,updatedAt:new Date(now).toISOString()}});
  await db.offersAuditHistory.create({data:{revision:1,payload,actor:'fixture',actorId:'fixture',action:'fixture',summary:'initial',createdAt:new Date(now).toISOString()}});
  await db.offersHunterCapture.create({data:{captureDate:'2026-11-26',payload:JSON.stringify([rate()]),rates:1,updatedAt:new Date(now)}});
 });
 afterEach(()=>jest.restoreAllMocks());
 afterAll(async()=>{await app?.close();await db?.$disconnect();for(const[k,v]of Object.entries({OFFERS_BOT_API_ENABLED:saved.enabled,OFFERS_BOT_TOKEN_SHA256:saved.hash,OFFERS_BOT_SECONDARY_TOKEN_SHA256:saved.secondary,CAZADOR_API_URL:saved.base,CAZADOR_API_TOKEN:saved.source})){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
 const get=(path:string)=>request(app.getHttpServer()).get('/ofertas-api'+path).set('Authorization','Bearer '+token);
 it.each(['/health','/openapi.json','/ofertas','/destinos','/origenes','/hoteles','/contexto','/ofertas/:id','/ofertas/:id/fechas','/ofertas/:id/mensaje','/hoteles/73440/politicas'])('commercial realDB GET %s',async route=>{
  const list=await get('/ofertas').expect(200);const id=encodeURIComponent(list.body.items[0].id);const response=await get(route.replace(':id',id)).expect(200);
  expect(response.headers['cache-control']).toBe('no-store');expect(response.body).toBeDefined();
  if(route==='/openapi.json')expect(Object.keys(response.body.paths)).toHaveLength(11);
  if(route==='/ofertas')expect(response.body.items.length).toBeGreaterThan(0);
  if(route.endsWith('/mensaje'))expect(typeof response.body.mensaje_whatsapp).toBe('string');
 });
 it('T-004 real persisted revision invalidates an old commercial cursor409',async()=>{
  const page=await get('/ofertas?limit=1').expect(200);expect(page.body.next_cursor).toBeTruthy();
  const native=new OffersManagerNativeService(db as any),before=await native.getSnapshot(admin);before.payload.offers[0].notes='new committed version';await native.saveSnapshot(admin,{expectedRevision:1,payload:before.payload});
  await get('/ofertas?limit=1&cursor='+encodeURIComponent(page.body.next_cursor)).expect(409);
 });
 it('technical auth and query validation are enforced over real persisted data',async()=>{
  await request(app.getHttpServer()).get('/ofertas-api/ofertas').expect(401);await request(app.getHttpServer()).get('/ofertas-api/ofertas').set('Authorization','Bearer incorrect').expect(401);
  await get('/ofertas?invented=yes').expect(400);await get('/ofertas/unknown').expect(404);
 });
 it('C-038 new existing editor occupancy labels retain commercial bases1 and4',async()=>{
  const payload=workspace([offer('SINGLE'),offer('QUAD',{title:'Cuádruple'})]);payload.offers[0].variants[0].occupancy='INDIVIDUAL';payload.offers[1].variants[0].occupancy='CUADRUPLE';await db.offersWorkspaceState.update({where:{id:1},data:{payload:JSON.stringify(payload)}});
  const response=await get('/ofertas?fuente=producto').expect(200);const bases=response.body.items.flatMap((o:any)=>o.opciones.map((v:any)=>v.precio.ocupacion_base));expect(bases).toEqual(expect.arrayContaining([1,4]));
 });
});
