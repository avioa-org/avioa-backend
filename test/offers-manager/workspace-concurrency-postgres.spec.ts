import 'reflect-metadata';
import { PrismaClient } from '../../generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { OffersManagerNativeService } from '../../src/modules/offers-manager/offers-manager.native.service';
import { OffersWorkspaceRepository } from '../../src/modules/offers-manager/persistence/offers-workspace.repository';
import { admin, offer, workspace } from './fixtures';

jest.mock('src/infrastructure/prisma/prisma.service', () => ({ PrismaService: class {} }), {virtual: true});
const url = process.env.OFFERS_CONCURRENCY_DATABASE_URL;
const suite = url ? describe : describe.skip;
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const original = () => workspace(['A','B','C'].map(id => offer(id, {title: 'Oferta '+id, description: ''})));

suite('Concurrent saves on a real isolated PostgreSQL database', () => {
  let db: PrismaClient, service: OffersManagerNativeService;
  beforeAll(async () => {
    const target = new URL(url!);
    if (!['localhost','127.0.0.1','[::1]'].includes(target.hostname) || target.pathname !== '/offers_concurrency_test')
      throw Error('Solo se permite una BD local dedicada offers_concurrency_test.');
    db = new PrismaClient({adapter: new PrismaPg({connectionString: url!})});
    await db.$connect();
    // Fixture schema matches the current Prisma model. Never creates/migrates production tables.
    await db.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS offers_workspace_state (id INTEGER PRIMARY KEY, revision INTEGER NOT NULL, payload TEXT NOT NULL, updated_at TEXT NOT NULL)');
    await db.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS offers_audit_history (revision INTEGER PRIMARY KEY, actor TEXT NOT NULL, actor_id TEXT NOT NULL, action TEXT NOT NULL, created_at TEXT NOT NULL, payload TEXT NOT NULL, summary TEXT NOT NULL)');
    service = new OffersManagerNativeService(db as any);
  });
  beforeEach(async () => {
    const payload=JSON.stringify(original()),now=new Date().toISOString();
    await db.$transaction(async tx => {
      await tx.offersAuditHistory.deleteMany();await tx.offersWorkspaceState.deleteMany();
      await tx.offersWorkspaceState.create({data:{id:1,revision:1,payload,updatedAt:now}});
      await tx.offersAuditHistory.create({data:{revision:1,payload,actor:'fixture',actorId:'fixture',action:'fixture',createdAt:now,summary:'initial'}});
    });
  });
  afterAll(async()=>{await db?.$disconnect();});

  it('three simultaneous saves of distinct offers all persist with consecutive history',async()=>{
    const reads=await Promise.all([0,1,2].map(()=>service.getSnapshot(admin)));
    const results=await Promise.all(reads.map((snapshot,i)=>{
      snapshot.payload.offers[i].description='editor '+i;
      return service.saveSnapshot({...admin,userId:'editor-'+i,email:`editor-${i}@example.invalid`},{expectedRevision:snapshot.revision,payload:snapshot.payload});
    }));
    expect(results.map(r=>r.revision).sort()).toEqual([2,3,4]);
    const saved=await service.getSnapshot(admin);
    expect(saved.payload.offers.map(o=>o.description)).toEqual(['editor 0','editor 1','editor 2']);
    const history=await db.offersAuditHistory.findMany({orderBy:{revision:'asc'}});
    expect(history.map(h=>h.revision)).toEqual([1,2,3,4]);
    expect(new Set(history.slice(1).map(h=>h.actorId))).toEqual(new Set(['editor-0','editor-1','editor-2']));
  });
  it('simultaneous changes to the same offer accept exactly one and return409 for the other',async()=>{
    const reads=await Promise.all([0,1].map(()=>service.getSnapshot(admin)));
    const results=await Promise.allSettled(reads.map((snapshot,i)=>{
      snapshot.payload.offers[0].description='editor '+i;
      return service.saveSnapshot(admin,{expectedRevision:1,payload:snapshot.payload});
    }));
    expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    const failure=results.find(r=>r.status==='rejected') as PromiseRejectedResult;
    expect(failure.reason.status).toBe(409);
    expect((await service.getSnapshot(admin)).revision).toBe(2);
    expect(await db.offersAuditHistory.count()).toBe(2);
  });
  it('delete A and edit B coexist without resurrecting A',async()=>{
    const base=await service.getSnapshot(admin),deletion=copy(base.payload),edit=copy(base.payload);
    deletion.offers=deletion.offers.filter(o=>o.id!=='A');edit.offers[1].description='keep B';
    await service.saveSnapshot(admin,{expectedRevision:1,payload:deletion});
    const saved=await service.saveSnapshot(admin,{expectedRevision:1,payload:edit});
    expect(saved.payload.offers.map(o=>o.id)).toEqual(['B','C']);expect(saved.payload.offers[0].description).toBe('keep B');
  });
  it('history insertion failure rolls back the rebased snapshot and revision',async()=>{
    const a=original(),b=original();a.offers[0].description='first';b.offers[1].description='second';
    await service.saveSnapshot(admin,{expectedRevision:1,payload:a});
    const before=await service.getSnapshot(admin);
    await db.$executeRawUnsafe("CREATE OR REPLACE FUNCTION concurrency_reject_history() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'synthetic concurrency history failure'; END; $$ LANGUAGE plpgsql");
    await db.$executeRawUnsafe('CREATE TRIGGER concurrency_history_fail BEFORE INSERT ON offers_audit_history FOR EACH ROW EXECUTE FUNCTION concurrency_reject_history()');
    try {
      await expect(service.saveSnapshot(admin,{expectedRevision:1,payload:b})).rejects.toThrow();
      expect(await service.getSnapshot(admin)).toEqual(before);expect(await db.offersAuditHistory.count()).toBe(2);
    } finally {
      await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS concurrency_history_fail ON offers_audit_history');
      await db.$executeRawUnsafe('DROP FUNCTION IF EXISTS concurrency_reject_history()');
    }
  });
  it('strict legacy/import commits still reject a stale global revision',async()=>{
    const repo=new OffersWorkspaceRepository(db as any);
    await repo.commit(admin,1,before=>before,'IMPORTACIÓN PRODUCTO');
    await expect(repo.commit(admin,1,before=>before)).rejects.toMatchObject({status:409});
    expect(await db.offersAuditHistory.count()).toBe(2);
  });
  it('a new imported offer survives a stale edit to a different existing offer',async()=>{
    const payload=original();payload.offers[1].description='edit after import';
    const imported=await service.commitImport(admin,{revision:1,records:[{title:'Oferta nueva importada',text:'Información de Producto sin precio para completar en editor.'}],selected:[0]});
    const saved=await service.saveSnapshot(admin,{expectedRevision:1,payload});
    expect(saved.payload.offers.find(o=>o.id==='B')!.description).toBe('edit after import');
    expect(saved.payload.offers.some(o=>o.id===imported.created[0])).toBe(true);
    expect(saved.revision).toBe(3);expect(await db.offersAuditHistory.count()).toBe(3);
  });
});
