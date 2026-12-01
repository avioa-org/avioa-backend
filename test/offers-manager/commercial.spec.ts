import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createHash } from 'node:crypto';
import { OffersApiController } from '../../src/modules/offers-query/offers-api.controller';
import { OffersQueryService } from '../../src/modules/offers-query/offers-query.service';
import { OffersApiGuard } from '../../src/modules/offers-query/offers-api.guard';
import { OffersDataProvider } from '../../src/modules/offers-manager/config/offers-data.provider';
import { PrismaService } from '../../src/infrastructure/prisma/prisma.service';
import { build, query, detail, validate, authenticate, QueryError } from '../../src/modules/offers-query/domain/query-engine';
import { readHotelPolicies } from '../../src/modules/offers-query/domain/hotel-policies';
import { workspace, offer, rate, now } from './fixtures';
const token='synthetic_fixture_token_for_contract_tests_only_12345';
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
const policySource={hotel:{id:'73440',nombre:'Divi Dutch Village Beach Resort',destino:'Aruba',private_field:'not public'},politicas:{ninos:null,raw_secret:'not public'},estado:'sin_informacion_ninos',actualizado_en:null};
const data=new OffersDataProvider();
const model=()=>build({payload:workspace([offer()]),rows:[rate()],config:data.commercialSettings(),revision:1,now});
describe('Recovered commercial API contracts',()=>{
  const savedEnv={...process.env};let app:any;let fetchMock:jest.SpyInstance;
  beforeAll(async()=>{
    jest.useFakeTimers({doNotFake:['nextTick','setImmediate','setTimeout','clearTimeout','setInterval','clearInterval']});jest.setSystemTime(now);
    process.env.OFFERS_BOT_API_ENABLED='true';process.env.OFFERS_BOT_TOKEN_SHA256=digest(token);delete process.env.OFFERS_BOT_SECONDARY_TOKEN_SHA256;
    process.env.CAZADOR_API_URL='https://fixture.invalid';process.env.CAZADOR_API_TOKEN='x'.repeat(43);
    fetchMock=jest.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify(policySource),{status:200}));
    const db:any={offersWorkspaceState:{findUnique:async()=>({id:1,revision:1,payload:JSON.stringify(workspace()),updatedAt:'2026-11-26T00:00:00Z'})},
      offersHunterCapture:{findMany:async()=>[{payload:JSON.stringify([rate()])}]},offersHunterSyncState:{findUnique:async()=>null}};db.$transaction=async(f:any)=>f(db);
    const module=await Test.createTestingModule({controllers:[OffersApiController],providers:[OffersQueryService,OffersDataProvider,OffersApiGuard,{provide:PrismaService,useValue:db}]}).compile();app=module.createNestApplication();await app.init();
  });
  afterAll(async()=>{fetchMock?.mockRestore();jest.useRealTimers();for(const key of ['OFFERS_BOT_API_ENABLED','OFFERS_BOT_TOKEN_SHA256','OFFERS_BOT_SECONDARY_TOKEN_SHA256','CAZADOR_API_URL','CAZADOR_API_TOKEN']){if(savedEnv[key]===undefined)delete process.env[key];else process.env[key]=savedEnv[key];}await app?.close();});
  const get=(path:string)=>request(app.getHttpServer()).get('/ofertas-api'+path).set('Authorization','Bearer '+token);
  it('health and OpenAPI preserve reference read-only contract',async()=>{
    await get('/health').expect(200).expect(r=>expect(r.body).toEqual({ok:true,version:'1.0.0',mode:'read_only'}));
    const r=await get('/openapi.json').expect(200);expect(Object.keys(r.body.paths)).toHaveLength(11);expect(r.headers['cache-control']).toBe('no-store');
  });
  it.each(['/ofertas','/destinos','/origenes','/hoteles','/contexto'])('route %s returns compatible JSON',async path=>{const r=await get(path).expect(200);expect(r.body.snapshot).toBeDefined();});
  it('detail, dates and message are the three remaining offer contracts',async()=>{
    const list=await get('/ofertas').expect(200),id=list.body.items[0].id;
    const a=await get('/ofertas/'+id).expect(200);expect(a.body.id).toBe(id);
    await get('/ofertas/'+id+'/fechas').expect(200).expect(r=>expect(Array.isArray(r.body.items)).toBe(true));
    await get('/ofertas/'+id+'/mensaje').expect(200).expect(r=>expect(typeof r.body.mensaje_whatsapp).toBe('string'));
  });
  it('hotel policies contract uses readonly mocked source and strict public allowlist',async()=>{
    const r=await get('/hoteles/73440/politicas').expect(200);expect(r.body).toEqual({hotel:{id:'73440',nombre:'Divi Dutch Village Beach Resort',destino:'Aruba'},politicas:{ninos:null},actualizado_en:null,fuente:'ficha_alojamiento',estado:'sin_informacion_ninos'});
    expect(fetchMock.mock.calls[0][0]).toContain('/v1/hoteles/73440/politicas');
  });
  it('wrong token401, disabled503, invalid query400, missing404 use original error envelope',async()=>{
    await request(app.getHttpServer()).get('/ofertas-api/health').set('Authorization','Bearer wrong').expect(401).expect(r=>expect(r.body.error.code).toBe('no_autorizado'));
    await get('/ofertas?invented_filter=yes').expect(400).expect(r=>expect(r.body.error.code).toBe('consulta_invalida'));
    await get('/ofertas/unknown').expect(404);
    process.env.OFFERS_BOT_API_ENABLED='false';await get('/health').expect(503);process.env.OFFERS_BOT_API_ENABLED='true';
  });
  it('accepts both configured commercial tokens and fails closed for malformed secondary hash',async()=>{
    const second='synthetic_secondary_commercial_token_only_fixture_67890';
    process.env.OFFERS_BOT_SECONDARY_TOKEN_SHA256=digest(second);
    try { await get('/health').expect(200); await request(app.getHttpServer()).get('/ofertas-api/health').set('Authorization','Bearer '+second).expect(200);
      process.env.OFFERS_BOT_SECONDARY_TOKEN_SHA256='bad';await get('/health').expect(503);
    } finally { delete process.env.OFFERS_BOT_SECONDARY_TOKEN_SHA256; }
  });
  it('technical rate limit is120/minute/instance with original429',()=>{
    const guard=new OffersApiGuard(),ctx:any={switchToHttp:()=>({getRequest:()=>({headers:{authorization:'Bearer '+token}})})};
    for(let i=0;i<120;i++)expect(guard.canActivate(ctx)).toBe(true);
    expect(()=>guard.canActivate(ctx)).toThrow(QueryError);
  });
  it('query validation preserves currency/unit limits and opaque cursor mismatch409',()=>{
    expect(()=>validate({precio_max:'100'})).toThrow(QueryError);expect(()=>validate({limit:'51'})).toThrow(QueryError);expect(()=>validate({fecha_desde:'2027-02-31'})).toThrow(QueryError);
    const m=model();const many=build({payload:workspace([offer('A'),offer('B')]),rows:[],config:data.commercialSettings(),revision:1,now});
    const p=query(many,{limit:'1'});expect(p.next_cursor).toBeTruthy();expect(()=>query({...many,snapshot:'changed'},{limit:'1',cursor:p.next_cursor})).toThrow(QueryError);
    const search=query(m,{fuente:'cazador'});expect(search.items[0].opciones[0].referencia_fuente.registro_id).toBe(1);
  });
  it('internal payment/assembly never leak in public messages',()=>{
    const m=build({payload:workspace([offer('A',{internalPaymentPlan:'PRIVATE_PAYMENT',internalAssembly:'PRIVATE_ASSEMBLY'})]),rows:[],config:data.commercialSettings(),revision:1,now});
    expect(JSON.stringify(query(m))).not.toMatch(/PRIVATE_PAYMENT|PRIVATE_ASSEMBLY/);
  });
});
