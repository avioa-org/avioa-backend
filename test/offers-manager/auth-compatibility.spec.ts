import 'reflect-metadata';
import { Reflector } from '@nestjs/core';
import { sign } from 'jsonwebtoken';
import { JwtAuthGuard } from '../../src/common/guards/jwt-auth.guard';
import { OffersManagerService } from '../../src/modules/offers-manager/offers-manager.service';
import { OffersManagerNativeService } from '../../src/modules/offers-manager/offers-manager.native.service';
import { admin, editor } from './fixtures';
describe('Corporate auth and transitional contracts',()=>{
 it('T-012 JWT signature/ACTIVE and database permissions are authoritative',async()=>{
  const old=process.env.JWT_SECRET;process.env.JWT_SECRET='synthetic_fixture_secret_not_for_deployment';
  try{
   let row:any={...admin,status:'ACTIVE',modulePermissions:[{module:'OFFERS',canAccess:true,actions:['update']} ]};
   const prisma:any={user:{findUnique:jest.fn(async()=>row)}},guard=new JwtAuthGuard(prisma,new Reflector());
   const token=sign({userId:admin.userId,modulePermissions:['untrusted-permission']},process.env.JWT_SECRET!,{expiresIn:'1h'});
   const req:any={method:'GET',url:'/offers-manager/native/state',headers:{authorization:'Bearer '+token}};
   const ctx:any={getHandler:()=>function handler(){},getClass:()=>class Controller{},switchToHttp:()=>({getRequest:()=>req})};
   expect(await guard.canActivate(ctx)).toBe(true);expect(req.user.modulePermissions).toEqual(row.modulePermissions);
   row={...row,status:'INACTIVE'};await expect(guard.canActivate(ctx)).rejects.toThrow('not active');
   row=null;await expect(guard.canActivate(ctx)).rejects.toThrow('no longer exists');
   req.headers.authorization='Bearer invalid';await expect(guard.canActivate(ctx)).rejects.toThrow('Invalid token');
   delete req.headers.authorization;await expect(guard.canActivate(ctx)).rejects.toThrow('Token not found');
  }finally{if(old===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=old;}
 });
 it('T-002/R-001/R-004/R-006 approve410/initialize409/workbook-sync interception do not execute runtime',async()=>{
  const current={revision:7,payload:JSON.stringify({offers:[]}),updatedAt:'fixture'},prisma:any={offersWorkspaceState:{findUnique:async()=>current}};
  const runtime:any={dispatch:jest.fn(),getHtml:jest.fn(async()=>'<legacy reference>'),normalizePayload:(p:any)=>p},native:any={};
  const service=new OffersManagerService(prisma,runtime,native,{} as any);
  expect(await service.dispatch(admin,'approve','POST','',{revision:7,id:'x'})).toMatchObject({status:410,body:JSON.stringify({error:'El flujo de estados se retiró. Guarda la oferta para actualizarla.'})});
  expect((await service.dispatch(admin,'initialize','POST','',{})).status).toBe(409);
  expect(JSON.parse((await service.dispatch(admin,'workbook-sync','POST','',{})).body)).toEqual({revision:7,payload:{offers:[]},updatedAt:'fixture'});
  expect(runtime.dispatch).not.toHaveBeenCalled();
 });
 it('T-013 runtime access is temporarily protected with strict read policy',async()=>{
  const runtime:any={getHtml:jest.fn(async()=>'<legacy reference>')},service=new OffersManagerService({} as any,runtime,{} as any,{} as any);
  expect(()=>service.getRuntimeHtml({...editor(),modulePermissions:[]} as any)).toThrow();expect(await service.getRuntimeHtml(admin)).toContain('legacy');
 });
 it('T-004 old state wire uses revision/statuses and delegates to shared native writer',async()=>{
  const native:any={saveSnapshot:jest.fn(async()=>({revision:8,payload:{offers:[{id:'X',status:'PUBLICADA_DEMO'}]}}))};
  const runtime:any={dispatch:jest.fn()},service=new OffersManagerService({} as any,runtime,native,{} as any);
  const response=await service.dispatch(admin,'state','PUT','',{revision:7,payload:{offers:[]}});
  expect(JSON.parse(response.body)).toEqual({revision:8,statuses:[['X','PUBLICADA_DEMO']]});expect(native.saveSnapshot).toHaveBeenCalledWith(admin,{expectedRevision:7,payload:{offers:[]}},'GUARDADO');expect(runtime.dispatch).not.toHaveBeenCalled();
 });
 it('T-005 legacy error envelope remains error:string for iframe RPC consumers',async()=>{
   const {ConflictException}=require('@nestjs/common');
   const native:any={saveSnapshot:async()=>{throw new ConflictException('Conflicto fixture');}};
   const service=new OffersManagerService({} as any,{} as any,native,{} as any);
   expect(await service.dispatch(admin,'state','PUT','',{revision:1,payload:{offers:[]}})).toMatchObject({status:409,body:JSON.stringify({error:'Conflicto fixture'})});
 });

});
