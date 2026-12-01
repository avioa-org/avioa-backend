import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { ValidationPipe, UnauthorizedException } from '@nestjs/common';
import request from 'supertest';
import { ProductGalleryController } from '../../src/modules/offers-manager/gallery/product-gallery.controller';
import { OffersManagerNativeService } from '../../src/modules/offers-manager/offers-manager.native.service';
import { JwtAuthGuard } from '../../src/common/guards/jwt-auth.guard';
import { PrismaService } from '../../src/infrastructure/prisma/prisma.service';
import { admin, editor, offer, workspace, now } from './fixtures';

describe('Product gallery portal HTTP contract',()=>{
  let app:any, head:any, db:any;
  const path='/offers-manager/native/gallery';
  const original=offer('GALLERY-FIXTURE',{internalPaymentPlan:'\nPLAN SEPARA EXACTO\n',internalAssembly:'PRIVATE_ASSEMBLY',notes:'PRIVATE_NOTES'});
  const id='p_'+Buffer.from(original.id).toString('base64url');
  const users:Record<string,any>={admin,reader:editor([]),nointernal:{...editor(),modulePermissions:[{module:'OFFERS',canAccess:true,actions:[]}]},nooffers:{...editor(),modulePermissions:[{module:'OFFERS_INTERNAL',canAccess:true,actions:[]}]},denied:{...editor(),modulePermissions:[]}};
  beforeAll(async()=>{
    jest.spyOn(Date,'now').mockReturnValue(now);
    db={offersWorkspaceState:{findUnique:jest.fn(async()=>structuredClone(head))},offersHunterCapture:{findMany:jest.fn(async()=>{throw Error('Hunter must never be read by gallery');})},offersHunterSyncState:{findUnique:jest.fn(async()=>{throw Error('Hunter sync must never be read by gallery');})}};
    const module=await Test.createTestingModule({controllers:[ProductGalleryController],providers:[OffersManagerNativeService,{provide:PrismaService,useValue:db}]}).overrideGuard(JwtAuthGuard).useValue({canActivate(ctx:any){const req=ctx.switchToHttp().getRequest();const actor=users[String(req.headers.authorization||'').replace(/^Bearer /,'')];if(!actor)throw new UnauthorizedException();req.user=actor;return true;}}).compile();
    app=module.createNestApplication();app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();
  });
  beforeEach(()=>{head={id:1,revision:1,payload:JSON.stringify(workspace([original,offer('AUTO',{source:'CAZADOR_V2'}),offer('DRAFT',{status:'BORRADOR'})])),updatedAt:'2026-11-26T17:00:00.000Z'};jest.clearAllMocks();});
  afterAll(async()=>{await app?.close();jest.restoreAllMocks();});
  const get=(url:string,actor='reader')=>request(app.getHttpServer()).get(url).set('Authorization','Bearer '+actor);
  it('allows read-only employees with both permissions and administrators; no history or Hunter payload',async()=>{
    for(const actor of ['reader','admin']){
      const res=await get(path,actor).expect(200);expect(res.headers['cache-control']).toBe('no-store');expect(res.body.total).toBe(1);expect(res.body.items[0].id).toBe(id);expect(JSON.stringify(res.body)).not.toMatch(/PRIVATE_ASSEMBLY|PRIVATE_NOTES|PLAN SEPARA EXACTO/);
    }
    const r=await get(path+'/'+id).expect(200);expect(r.body.paymentPlan).toBe(original.internalPaymentPlan);expect(r.body.assembly).toBe(original.internalAssembly);expect(r.body.message).not.toMatch(/PRIVATE_ASSEMBLY|PRIVATE_NOTES|PLAN SEPARA EXACTO/);
    expect(db.offersHunterCapture.findMany).not.toHaveBeenCalled();expect(db.offersHunterSyncState.findUnique).not.toHaveBeenCalled();
  });
  it('rejects missing authentication and every incomplete permission set before accessing DB',async()=>{
    await request(app.getHttpServer()).get(path).expect(401);await get(path+'/'+id,'invalid-token').expect(401);
    for(const actor of ['nointernal','nooffers','denied']){await get(path,actor).expect(403);await get(path+'/'+id,actor).expect(403);}
    expect(db.offersWorkspaceState.findUnique).not.toHaveBeenCalled();
  });
  it('uses only two GET endpoints; refuses arbitrary filters and writes',async()=>{
    await get(path+'?limit=500').expect(400);await get(path+'?fuente=cazador').expect(400);await get(path+'/'+id+'?opcion=invalid').expect(400);
    await request(app.getHttpServer()).post(path).set('Authorization','Bearer admin').send({}).expect(404);
    await request(app.getHttpServer()).put(path+'/'+id).set('Authorization','Bearer admin').send({}).expect(404);
    await request(app.getHttpServer()).delete(path+'/'+id).set('Authorization','Bearer admin').expect(404);
  });
  it('withdrawn and edited records reflect the latest committed state on subsequent reads',async()=>{
    head={...head,revision:2,payload:JSON.stringify(workspace([{...original,title:'Nueva versión',internalPaymentPlan:'Nuevo abono'}]))};
    const r=await get(path+'/'+id).expect(200);expect(r.body).toMatchObject({revision:2,title:'Nueva versión',paymentPlan:'Nuevo abono'});
    head={...head,revision:3,payload:JSON.stringify(workspace([]))};await get(path+'/'+id).expect(404);await get(path).expect(200).expect(r=>expect(r.body.total).toBe(0));
  });
});
