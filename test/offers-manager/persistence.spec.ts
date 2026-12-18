import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaClient } from '../../generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { OffersManagerNativeService } from '../../src/modules/offers-manager/offers-manager.native.service';
import { OffersBackupService } from '../../src/modules/offers-manager/exports/offers-backup.service';
import { normalizeState } from '../../src/modules/offers-manager/domain/offer-normalizer';
import { admin, editor, workspace, offer } from './fixtures';
const { PostgresAdapter } = require('../../src/infrastructure/offers-runtime/postgres-adapter.cjs');
const url = process.env.OFFERS_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
function assertIsolated() {
  const u = new URL(url!);
  if (!['127.0.0.1','localhost','[::1]'].includes(u.hostname) || u.pathname !== '/offers_phase5_test') throw new Error('Refusing any database except isolated loopback offers_phase5_test.');
}
suite('Real isolated PostgreSQL CAS/history integration', () => {
  let prisma: PrismaClient, native: OffersManagerNativeService;
  beforeAll(async () => {
    assertIsolated(); prisma = new PrismaClient({adapter:new PrismaPg({connectionString:url!})});
    await prisma.$connect();
    // Fixture schema only; never uses DATABASE_URL or any .env. Migration files are verified here on an empty test DB.
    const { Client } = require('pg'); const c = new Client({connectionString:url!});await c.connect();
    const present=await c.query("SELECT to_regclass('public.offers_workspace_state') AS table_name");
    if(!present.rows[0].table_name)for(const file of ['20261119152118_add_offers_workspace','20261121_hunter_sync'])await c.query(readFileSync(resolve('prisma/migrations',file,'migration.sql'),'utf8'));
    await c.end(); native = new OffersManagerNativeService(prisma as any);
  });
  afterAll(async()=>prisma?.$disconnect());
  beforeEach(async()=>{
    await prisma.$transaction([prisma.offersAuditHistory.deleteMany(),prisma.offersWorkspaceState.deleteMany(),prisma.offersLegacyRole.deleteMany(),prisma.offersHunterCapture.deleteMany(),prisma.offersHunterSyncState.deleteMany()]);
    const payload=JSON.stringify(workspace());
    await prisma.offersWorkspaceState.create({data:{id:1,revision:1,payload,updatedAt:'2026-11-26T00:00:00.000Z'}});
    await prisma.offersAuditHistory.create({data:{revision:1,payload,actor:'fixture',actorId:'fixture-user',action:'fixture-initial',createdAt:'2026-11-26T00:00:00.000Z',summary:'Fixture'}});
  });
  async function legacy(expected:number,payload:any) {
    const db=new PostgresAdapter(prisma,'approver'),now=new Date().toISOString(),value=JSON.stringify(payload);
    const result=await db.batch([
      db.prepare('INSERT INTO audit_history (revision,actor,actor_id,action,created_at,payload,summary) SELECT ?,?,?,?,?,?,? FROM workspace_state WHERE id=1 AND revision=?').bind(expected+1,admin.email,admin.userId,'legacy-test',now,value,'Fixture legacy',expected),
      db.prepare('UPDATE workspace_state SET revision=?,payload=?,updated_at=? WHERE id=1 AND revision=?').bind(expected+1,value,now,expected),
    ]);
    if(!result[1].meta.changes)throw new Error('legacy-409');return result;
  }
  it('I-017 preview needs read but not create/update, checks revision and never persists',async()=>{
    const before=await native.getSnapshot(admin),records=[{title:'Preview fixture',text:'Texto original sin tarifa'}];
    const out=await native.previewImport(editor([]),{revision:1,records});
    expect(out.rows).toHaveLength(1);
    await expect(native.previewImport(editor([]),{revision:2,records})).rejects.toMatchObject({status:409});
    expect(await native.getSnapshot(admin)).toEqual(before);expect(await prisma.offersAuditHistory.count()).toBe(1);
  });
  it('I-028 failed import leaves recoverable original state and a later valid import succeeds',async()=>{
    const before=await native.getSnapshot(admin),records=[{title:'Recovery fixture',text:'Texto sin tarifa para fixture'}];
    await expect(native.commitImport(admin,{revision:1,records,selected:[99]})).rejects.toMatchObject({status:400});
    expect(await native.getSnapshot(admin)).toEqual(before);
    const saved=await native.commitImport(admin,{revision:1,records,selected:[0]});
    expect(saved.revision).toBe(2);expect(saved.created).toHaveLength(1);expect(await prisma.offersAuditHistory.count()).toBe(2);
  });
  it('T-004 two native writers: exactly one revision and history commit',async()=>{
    const a=workspace([offer('PRD-FIXTURE',{notes:'A'})]),b=workspace([offer('PRD-FIXTURE',{notes:'B'})]);
    const out=await Promise.allSettled([native.saveSnapshot(admin,{expectedRevision:1,payload:a}),native.saveSnapshot(admin,{expectedRevision:1,payload:b})]);
    expect(out.filter(x=>x.status==='fulfilled')).toHaveLength(1);expect((out.find(x=>x.status==='rejected') as PromiseRejectedResult).reason.getStatus()).toBe(409);
    expect((await prisma.offersWorkspaceState.findUniqueOrThrow({where:{id:1}})).revision).toBe(2);expect(await prisma.offersAuditHistory.count()).toBe(2);
  });
  it.each(['native-first','legacy-first'])('T-004 actual adapter coexistence %s uses lock894612 and CAS',async order=>{
    const a=workspace([offer('PRD-FIXTURE',{notes:'native'})]),b=workspace([offer('PRD-FIXTURE',{notes:'legacy'})]);
    const nativeCall=()=>native.saveSnapshot(admin,{expectedRevision:1,payload:a}),legacyCall=()=>legacy(1,b);
    const out=await Promise.allSettled(order==='native-first'?[nativeCall(),legacyCall()]:[legacyCall(),nativeCall()]);
    expect(out.filter(x=>x.status==='fulfilled')).toHaveLength(1);expect(out.filter(x=>x.status==='rejected')).toHaveLength(1);
    expect(await prisma.offersAuditHistory.count()).toBe(2);expect((await prisma.offersWorkspaceState.findUniqueOrThrow({where:{id:1}})).revision).toBe(2);
  });
  it.each(['import-first','native-first'])('I-026/T-004 import versus edit preserves committed work: %s',async order=>{
    const before=await native.getSnapshot(admin);
    const importing=()=>native.commitImport(admin,{revision:1,records:[{title:'Otra oferta fixture',text:'Hotel fixture desde $1.200.000'}],selected:[0]});
    const editing=()=>native.saveSnapshot(admin,{expectedRevision:1,payload:{...before.payload,offers:before.payload.offers.map(o=>({...o,notes:'concurrent edit'}))}});
    if(order==='import-first'){
      const imported=await importing(),saved=await editing();
      expect(saved.revision).toBe(3);expect(await prisma.offersAuditHistory.count()).toBe(3);
      expect(saved.payload.offers.some(o=>o.id===imported.created[0])).toBe(true);
      expect(saved.payload.offers.find(o=>o.id==='PRD-FIXTURE')!.notes).toBe('concurrent edit');
    }else{
      await editing();await expect(importing()).rejects.toMatchObject({status:409});
      expect(await prisma.offersAuditHistory.count()).toBe(2);
    }
  });
  it('T-004 rollback on history failure leaves state and sequence unchanged',async()=>{
    await prisma.$executeRawUnsafe("CREATE OR REPLACE FUNCTION reject_offers_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic history failure'; END $$");
    await prisma.$executeRawUnsafe('CREATE TRIGGER reject_offers_fixture BEFORE INSERT ON offers_audit_history FOR EACH ROW EXECUTE FUNCTION reject_offers_fixture()');
    const before=await prisma.offersWorkspaceState.findUniqueOrThrow({where:{id:1}});
    try {await expect(native.saveSnapshot(admin,{expectedRevision:1,payload:workspace([offer('PRD-FIXTURE',{notes:'must rollback'})])})).rejects.toThrow();}
    finally {await prisma.$executeRawUnsafe('DROP TRIGGER reject_offers_fixture ON offers_audit_history');await prisma.$executeRawUnsafe('DROP FUNCTION reject_offers_fixture()');}
    expect(await prisma.offersWorkspaceState.findUnique({where:{id:1}})).toEqual(before);expect(await prisma.offersAuditHistory.count()).toBe(1);
    await native.saveSnapshot(admin,{expectedRevision:1,payload:workspace()});expect((await native.getSnapshot(admin)).revision).toBe(2);
  });
  it('T-009/010 paginated25+hasMore leaves legacy native array contract intact',async()=>{
    await prisma.offersAuditHistory.createMany({data:Array.from({length:50},(_,i)=>({revision:i+2,actor:'fixture',actorId:'fixture',action:'test',createdAt:'2026-11-26T00:00:00.000Z',payload:JSON.stringify(workspace()),summary:'Fixture'}))});
    const page=await native.getHistoryPage(admin,0);expect(page.items).toHaveLength(25);expect(page.hasMore).toBe(true);expect((page.items[0] as any).payload).toBeUndefined();
    expect(await native.getHistory(admin)).toHaveLength(50);expect((await native.getHistoryPage(admin,50)).items).toHaveLength(1);expect((await native.getHistoryPage(admin,50)).hasMore).toBe(false);
    expect((await native.getHistoryRevision(admin,51)).payload.offers[0].id).toBe('PRD-FIXTURE');
  });
  it('I-026/027 import preserves automatic offers and metadata; replacement requires update rather than unconditional create',async()=>{
    const automatic=offer('CAZ-V2-8',{source:'CAZADOR_DIRECTO_V2',title:'Automática'}),manual=offer('MANUAL',{title:'Mi plan',opaque:{x:1},internalAssembly:'privado'});
    const p=workspace([automatic,manual]);await prisma.offersWorkspaceState.update({where:{id:1},data:{payload:JSON.stringify(p)}});
    const input={revision:1,records:[{title:'mi plán',text:'Hotel fixture desde $1.200.000'}],selected:[0]};
    const out=await native.commitImport(editor(['update']) as any,input);
    expect(out.updated).toEqual(['MANUAL']);expect(out.created).toEqual([]);
    expect(out.payload.offers.find(o=>o.id==='CAZ-V2-8')).toEqual(automatic);expect(out.payload.offers.find(o=>o.id==='MANUAL')).toMatchObject({opaque:{x:1},internalAssembly:'privado'});
  });
  it('I-032 technical NDJSON export hashes/footer match importer contract',async()=>{
    await prisma.offersLegacyRole.create({data:{userId:'source-user',role:'editor'}});
    const exporter=new OffersBackupService(prisma as any),lines:string[]=[];for await(const line of exporter.exportFull(admin))lines.push(line);
    const records=lines.map(x=>JSON.parse(x));expect(records[0]).toMatchObject({kind:'manifest',revision:1,expectedHistory:1,expectedRoles:1});expect(records.at(-1)).toMatchObject({kind:'complete',history:1,roles:1});
    const {createHash}=require('node:crypto');const digest=(v:string)=>createHash('sha256').update(v).digest('hex');
    for(const r of records.slice(1,-1))expect(r.sha256).toBe(digest(JSON.stringify(r.row)));
    expect(records.at(-1).sha256).toBe(digest(records.slice(1,-1).map(r=>r.sha256).join('\n')));
    await expect(exporter.exportFull(editor() as any).next()).rejects.toThrow();
  });
  it('T-004 real PostgreSQL conflict is HTTP409 through the native controller',async()=>{
    const {Test}=require('@nestjs/testing'),{ValidationPipe}=require('@nestjs/common'),request=require('supertest');
    const {OffersManagerNativeController}=require('../../src/modules/offers-manager/offers-manager.native.controller');
    const {JwtAuthGuard}=require('../../src/common/guards/jwt-auth.guard');
    const module=await Test.createTestingModule({controllers:[OffersManagerNativeController],providers:[{provide:OffersManagerNativeService,useValue:native}]}).overrideGuard(JwtAuthGuard).useValue({canActivate(ctx:any){ctx.switchToHttp().getRequest().user=admin;return true;}}).compile();
    const app=module.createNestApplication();app.useGlobalPipes(new ValidationPipe({transform:true,whitelist:true}));await app.init();
    try{const results=await Promise.all([request(app.getHttpServer()).put('/offers-manager/native/state').send({expectedRevision:1,payload:workspace([offer('PRD-FIXTURE',{notes:'http-a'})])}),request(app.getHttpServer()).put('/offers-manager/native/state').send({expectedRevision:1,payload:workspace([offer('PRD-FIXTURE',{notes:'http-b'})])})]);expect(results.map((r:any)=>r.status).sort()).toEqual([200,409]);expect(await prisma.offersAuditHistory.count()).toBe(2);}finally{await app.close();}
  });
  it('I-033 original initial NDJSON importer roundtrips exact hashes and rejects nonempty/corrupt input',async()=>{
    const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
    const before=await prisma.offersWorkspaceState.findUniqueOrThrow({where:{id:1}}),exporter=new OffersBackupService(prisma as any);let text='';for await(const line of exporter.exportFull(admin))text+=line;
    const folder=fs.mkdtempSync(path.join(os.tmpdir(),'offers-import-fixture-')),file=path.join(folder,'backup.ndjson');fs.writeFileSync(file,text);
    await prisma.$transaction([prisma.offersAuditHistory.deleteMany(),prisma.offersWorkspaceState.deleteMany(),prisma.offersLegacyRole.deleteMany()]);
    const run=()=>spawnSync(process.execPath,['--import','tsx','src/infrastructure/scripts/import-offers-backup.ts',file],{encoding:'utf8',env:{...process.env,SKIP_ENV_VALIDATION:'true',DATABASE_URL:url!,DOTENV_CONFIG_PATH:path.join(folder,'nonexistent.env')}});
    try{
      const result=run();expect({status:result.status,error:result.stderr}).toMatchObject({status:0});
      expect(await prisma.offersWorkspaceState.findUnique({where:{id:1}})).toEqual(before);expect(await prisma.offersAuditHistory.count()).toBe(1);
      expect(run().status).toBe(1);
      const records=text.trim().split('\n').map((v:string)=>JSON.parse(v));records.at(-1).sha256='0'.repeat(64);fs.writeFileSync(file,records.map((r:any)=>JSON.stringify(r)).join('\n')+'\n');expect(run().status).toBe(1);
      expect(await prisma.offersWorkspaceState.findUnique({where:{id:1}})).toEqual(before);
    }finally{fs.rmSync(folder,{recursive:true,force:true});}
  });

  it('O-017/T-016 deletion requires delete and leaves captures untouched',async()=>{
    const payload=workspace([]);
    await expect(native.saveSnapshot(editor(['update']) as any,{expectedRevision:1,payload})).rejects.toMatchObject({status:403});
    expect((await native.getSnapshot(admin)).revision).toBe(1);
    const saved=await native.saveSnapshot(editor(['delete']) as any,{expectedRevision:1,payload});expect(saved.payload.offers).toHaveLength(0);expect(saved.revision).toBe(2);expect(await prisma.offersHunterCapture.count()).toBe(0);
  });
  it('O-012 incompleteness does not become a new save gate',async()=>{
    const before=await native.getSnapshot(admin),draft=offer('NEW',{title:'',dest:'',periods:[],variants:[],status:'BORRADOR',priceConfirmed:false,availabilityConfirmed:false});
    const saved=await native.saveSnapshot(editor(['create']) as any,{expectedRevision:1,payload:{...before.payload,offers:[...before.payload.offers,draft]}});
    expect(saved.payload.offers.find(o=>o.id==='NEW')).toMatchObject({status:'PUBLICADA_DEMO',priceConfirmed:true,availabilityConfirmed:true,title:''});
  });
  it('I-026/T-004 two simultaneous imports commit only one expected revision',async()=>{
    const input=(title:string)=>({revision:1,records:[{title,text:'Hotel fixture desde $1.200.000'}],selected:[0]});
    const outcomes=await Promise.allSettled([native.commitImport(admin,input('Import A')),native.commitImport(admin,input('Import B'))]);
    expect(outcomes.filter(x=>x.status==='fulfilled')).toHaveLength(1);
    expect((outcomes.find(x=>x.status==='rejected') as PromiseRejectedResult).reason.getStatus()).toBe(409);
    expect((await native.getSnapshot(admin)).revision).toBe(2);expect(await prisma.offersAuditHistory.count()).toBe(2);
  });
  it('T-021 a new service instance reads exactly the committed document after reconnect',async()=>{
    const payload=workspace([offer('PRD-FIXTURE',{opaqueRestart:{nested:[1,null,'kept']}})]);
    const saved=await native.saveSnapshot(admin,{expectedRevision:1,payload});
    const secondClient=new PrismaClient({adapter:new PrismaPg({connectionString:url!})});
    try{await secondClient.$connect();const restarted=new OffersManagerNativeService(secondClient as any);expect(await restarted.getSnapshot(admin)).toEqual(saved);expect(await restarted.getHistoryRevision(admin,2)).toMatchObject({payload:saved.payload});}
    finally{await secondClient.$disconnect();}
  });
  it('I-025/026 duplicate selected indices deduplicate, bad indices rollback, quota returns422',async()=>{
    const input={revision:1,records:[{title:'Nueva importada',text:'Hotel fixture desde $1.200.000'}],selected:[0,0]};
    await expect(native.commitImport(admin,{...input,selected:[-1]})).rejects.toMatchObject({status:400});expect((await native.getSnapshot(admin)).revision).toBe(1);
    const saved=await native.commitImport(admin,input);expect(saved.created).toHaveLength(1);expect(await prisma.offersAuditHistory.count()).toBe(2);
    const full=workspace(Array.from({length:5000},(_,i)=>({id:'X'+i,title:'Fixture '+i,status:'PUBLICADA_DEMO',source:'PORTAL_DEMO',periods:[],variants:[]})));
    await prisma.offersWorkspaceState.update({where:{id:1},data:{payload:JSON.stringify(full)}});
    await expect(native.commitImport(admin,{...input,revision:2,selected:[0]})).rejects.toMatchObject({status:422});expect((await native.getSnapshot(admin)).revision).toBe(2);
  });

});
