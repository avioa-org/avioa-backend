import 'reflect-metadata';
import { mergeWorkspaceChanges } from '../../src/modules/offers-manager/domain/workspace-concurrency';
import { OffersManagerNativeService } from '../../src/modules/offers-manager/offers-manager.native.service';
import { OffersWorkspaceRepository } from '../../src/modules/offers-manager/persistence/offers-workspace.repository';
import { admin, editor, offer, workspace } from './fixtures';

jest.mock('src/infrastructure/prisma/prisma.service', () => ({ PrismaService: class {} }), {virtual: true});
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const state = () => workspace([
  offer('A', {title: 'San Andrés A', dest: 'ADZ', destName: 'San Andrés'}),
  offer('B', {title: 'Cartagena B', dest: 'CTG', destName: 'Cartagena'}),
]);
const third = () => offer('C', {title: 'Santa Marta C', dest: 'SMR', destName: 'Santa Marta'});

/** Transactional in-memory port: exercises real service/repository/normalizer,
 * serialized commits, CAS, history and rollback. Does not claim to test PostgreSQL itself.
 */
class MemoryPrisma {
  row: any;
  history = new Map<number, any>();
  failHistory = false;
  casFailure = false;
  locks = 0;
  tail: Promise<any> = Promise.resolve();
  constructor(payload = state()) {
    this.row = {id: 1, revision: 1, payload: JSON.stringify(payload), updatedAt: '2026-12-04T12:00:00.000Z'};
    this.history.set(1, copy(this.row));
  }
  offersWorkspaceState = {findUnique: async () => copy(this.row)};
  async $transaction(fn: (tx: any) => Promise<any>) {
    const task = this.tail.then(async () => {
      let row = copy(this.row);
      const history = new Map([...this.history].map(([k, v]) => [k, copy(v)]));
      const result = await fn({
        $executeRawUnsafe: async (sql: string) => {expect(sql).toBe('SELECT pg_advisory_xact_lock(894612)'); this.locks++;},
        offersWorkspaceState: {
          findUnique: async () => copy(row),
          updateMany: async ({where, data}: any) => {
            if (this.casFailure || where.id !== 1 || where.revision !== row.revision) return {count: 0};
            row = {...row, ...copy(data)}; return {count: 1};
          },
        },
        offersAuditHistory: {
          findUnique: async ({where}: any) => history.get(where.revision) || null,
          create: async ({data}: any) => {if (this.failHistory) throw Error('synthetic history failure'); history.set(data.revision, copy(data));},
        },
      });
      this.row = row; this.history = history;
      return result;
    });
    this.tail = task.catch(() => {});
    return task;
  }
}

describe('Per-offer merge against server history', () => {
  it('merges distinct offers without mutating any input', () => {
    const base = state(), mine = copy(base), current = copy(base), originals = copy([base]);
    mine.offers[0].variants[0].price = 123;
    current.offers[1].variants[0].price = 456;
    const snapshots = copy([base, mine, current]);
    const merged = mergeWorkspaceChanges(base, mine, current);
    expect(merged.offers.map((o: any) => o.variants[0].price)).toEqual([123,456]);
    expect([base,mine,current]).toEqual(snapshots);
    expect(base).toEqual(originals[0]);
  });
  it.each(['same field', 'different fields'])('conflicts within one offer: %s', which => {
    const base=state(), mine=copy(base), current=copy(base);
    mine.offers[0].variants[0].price=123;
    if (which==='same field') current.offers[0].variants[0].price=456;
    else current.offers[0].includes.push('New inclusion');
    expect(()=>mergeWorkspaceChanges(base,mine,current)).toThrow(/oferta/);
  });
  it('preserves a concurrent creation and combines a separate creation', () => {
    const base=state(), mine=copy(base), current=copy(base);
    current.offers.push(third()); mine.offers.push(offer('D',{title:'Leticia D'}));
    expect(mergeWorkspaceChanges(base,mine,current).offers.map((o:any)=>o.id)).toEqual(['A','B','C','D']);
  });
  it('does not resurrect a concurrent deletion untouched by this browser', () => {
    const base=state(), mine=copy(base), current=copy(base);
    current.offers=current.offers.filter((o:any)=>o.id!=='A'); mine.offers[1].title+=' edit';
    expect(mergeWorkspaceChanges(base,mine,current).offers.map((o:any)=>o.id)).toEqual(['B']);
  });
  it.each(['edit deleted','delete edited','same ID created twice'])('rejects incompatible intent: %s', mode => {
    const base=state(), mine=copy(base), current=copy(base);
    if(mode==='edit deleted'){mine.offers[0].title+=' edit';current.offers.shift();}
    if(mode==='delete edited'){mine.offers.shift();current.offers[0].title+=' edit';}
    if(mode==='same ID created twice'){mine.offers.push(third());current.offers.push({...third(),title:'Different C'});}
    expect(()=>mergeWorkspaceChanges(base,mine,current)).toThrow();
  });
  it('an identical concurrent result is safe to retain',()=>{
    const base=state(),mine=copy(base);mine.offers[0].includes=['same'];
    expect(mergeWorkspaceChanges(base,mine,copy(mine))).toEqual(mine);
  });
  it('compares JSON objects independent of property insertion order',()=>{
    const base=state(),mine=copy(base),current=copy(base);
    current.offers[0]=Object.fromEntries(Object.entries(current.offers[0]).reverse());
    mine.offers[0].includes=['edit'];
    expect(mergeWorkspaceChanges(base,mine,current).offers[0].includes).toEqual(['edit']);
  });
  it('keeps opaque data of untouched offers and concurrent import metadata',()=>{
    const base=state(),mine=copy(base),current=copy(base);
    mine.offers[0].title+=' edit'; current.offers[1].opaque={private:'retained'};
    current.workbookImports=['new-marker']; current.workbookImportReport={fresh:true};
    const merged=mergeWorkspaceChanges(base,mine,current);
    expect(merged.offers[1].opaque).toEqual({private:'retained'});
    expect(merged.workbookImports).toEqual(['new-marker']); expect(merged.workbookImportReport).toEqual({fresh:true});
  });
  it('rejects a concurrently created same-title manual offer, avoiding silent consolidation',()=>{
    const base=state(),mine=copy(base),current=copy(base);
    mine.offers.push(third());current.offers.push({...third(),id:'OTHER',variants:[]});
    expect(()=>mergeWorkspaceChanges(base,mine,current)).toThrow(/nombre/);
  });
  it('rejects a new-title collision with a concurrently edited existing target',()=>{
    const base=state(),mine=copy(base),current=copy(base);
    mine.offers[0].title=mine.offers[1].title;current.offers[1].variants[0].price=456;
    expect(()=>mergeWorkspaceChanges(base,mine,current)).toThrow(/nombre/);
  });
  it('does not consolidate manual names against automatic hunter records',()=>{
    const base=state(),mine=copy(base),current=copy(base);
    mine.offers.push(third());current.offers.push({...third(),id:'HUNTER',source:'CAZADOR_PILOTO'});
    expect(mergeWorkspaceChanges(base,mine,current).offers).toHaveLength(4);
  });
  it('merges distinct shared preference keys and tombstones',()=>{
    const base=state(),mine=copy(base),current=copy(base);
    mine.productoDefaults={'MDE|aruba':1};current.productoDefaults={'MDE|cartagena':2};
    mine.removedPilotIds=['P1'];current.removedPilotIds=['P2'];
    const merged=mergeWorkspaceChanges(base,mine,current);
    expect(merged.productoDefaults).toEqual({'MDE|aruba':1,'MDE|cartagena':2});
    expect(new Set(merged.removedPilotIds)).toEqual(new Set(['P1','P2']));
  });
  it('rejects conflicting values of the same shared preference key',()=>{
    const base=state(),mine=copy(base),current=copy(base);
    mine.productoDefaults={'MDE|aruba':1};current.productoDefaults={'MDE|aruba':2};
    expect(()=>mergeWorkspaceChanges(base,mine,current)).toThrow(/prioridad/);
  });
  it('rejects two different offers becoming principal on the same route',()=>{
    const base=state();base.offers[1].dest='ADZ';base.offers[1].destName='San Andrés';
    const mine=copy(base),current=copy(base);
    mine.offers[0].defaultForDestination=true;current.offers[1].defaultForDestination=true;
    expect(()=>mergeWorkspaceChanges(base,mine,current)).toThrow(/principal/);
  });
  it('allows principal selections on different routes',()=>{
    const base=state(),mine=copy(base),current=copy(base);
    mine.offers[0].defaultForDestination=true;current.offers[1].defaultForDestination=true;
    expect(mergeWorkspaceChanges(base,mine,current).offers.every((o:any)=>o.defaultForDestination)).toBe(true);
  });
  it('keeps current workspace order when an old client did not intentionally reorder',()=>{
    const base=state(),mine=copy(base),current=copy(base);
    mine.offers[0].title+=' edit';current.offers.reverse();
    expect(mergeWorkspaceChanges(base,mine,current).offers.map((o:any)=>o.id)).toEqual(['B','A']);
  });
});

describe('Real saveSnapshot path with transactional repository port',()=>{
  it('two concurrent users save different offers, both changes and both history entries survive',async()=>{
    const db=new MemoryPrisma(),a=new OffersManagerNativeService(db as any),b=new OffersManagerNativeService(db as any);
    const pa=state(),pb=state();pa.offers[0].variants[0].price=123;pb.offers[1].variants[0].price=456;
    const results=await Promise.all([
      a.saveSnapshot({...admin,userId:'A',email:'a@example.invalid'},{expectedRevision:1,payload:pa}),
      b.saveSnapshot({...admin,userId:'B',email:'b@example.invalid'},{expectedRevision:1,payload:pb}),
    ]);
    expect(results.map(r=>r.revision)).toEqual([2,3]);
    expect(JSON.parse(db.row.payload).offers.map((o:any)=>o.variants[0].price)).toEqual([123,456]);
    expect(db.history.get(2).actorId).toBe('A');expect(db.history.get(3).actorId).toBe('B');
    expect(db.history.get(3).summary).toContain('1 modificadas');expect(db.locks).toBe(2);
  });
  it('three editors of three different offers can save from the same base',async()=>{
    const original=state();original.offers.push(third());
    const db=new MemoryPrisma(original),s=new OffersManagerNativeService(db as any);
    await Promise.all(original.offers.map((_o:any,i:number)=>{
      const payload=copy(original);payload.offers[i].description='editor '+i;
      return s.saveSnapshot(admin,{expectedRevision:1,payload});
    }));
    expect(JSON.parse(db.row.payload).offers.map((o:any)=>o.description)).toEqual(['editor 0','editor 1','editor 2']);
    expect(db.row.revision).toBe(4);expect(db.history.size).toBe(4);
  });
  it('same-offer conflict leaves the winning snapshot and history unchanged',async()=>{
    const db=new MemoryPrisma(),s=new OffersManagerNativeService(db as any),pa=state(),pb=state();
    pa.offers[0].title+=' first';pb.offers[0].title+=' second';
    await s.saveSnapshot(admin,{expectedRevision:1,payload:pa});
    const before=copy(db.row);
    await expect(s.saveSnapshot(admin,{expectedRevision:1,payload:pb})).rejects.toMatchObject({status:409});
    expect(db.row).toEqual(before);expect(db.history.size).toBe(2);
  });
  it('unknown properties on a changed offer still survive normalizer preservation',async()=>{
    const original=state();original.offers[0].opaque={retained:true};
    const db=new MemoryPrisma(original),s=new OffersManagerNativeService(db as any),pa=copy(original),pb=copy(original);
    pa.offers[1].title+=' edit';await s.saveSnapshot(admin,{expectedRevision:1,payload:pa});
    delete pb.offers[0].opaque;pb.offers[0].title+=' own';
    const result=await s.saveSnapshot(admin,{expectedRevision:1,payload:pb});
    expect(result.payload.offers.find(o=>o.id==='A')!.opaque).toEqual({retained:true});
  });
  it('unavailable base history fails closed rather than guessing the delta',async()=>{
    const db=new MemoryPrisma(),s=new OffersManagerNativeService(db as any),pa=state();
    pa.offers[0].title+=' first';await s.saveSnapshot(admin,{expectedRevision:1,payload:pa});db.history.delete(1);
    await expect(s.saveSnapshot(admin,{expectedRevision:1,payload:state()})).rejects.toMatchObject({status:409});
    expect(db.row.revision).toBe(2);
  });
  it('future revisions are rejected',async()=>{
    const db=new MemoryPrisma(),s=new OffersManagerNativeService(db as any);
    await expect(s.saveSnapshot(admin,{expectedRevision:100,payload:state()})).rejects.toMatchObject({status:409});
    expect(db.history.size).toBe(1);
  });
  it('the final CAS still protects against an unexpected state write',async()=>{
    const db=new MemoryPrisma(),s=new OffersManagerNativeService(db as any);db.casFailure=true;
    await expect(s.saveSnapshot(admin,{expectedRevision:1,payload:state()})).rejects.toMatchObject({status:409});
    expect(db.row.revision).toBe(1);expect(db.history.size).toBe(1);
  });
  it('history failure rolls back the merged state and revision',async()=>{
    const db=new MemoryPrisma(),s=new OffersManagerNativeService(db as any),pa=state(),pb=state();
    pa.offers[0].title+=' first';await s.saveSnapshot(admin,{expectedRevision:1,payload:pa});
    const before=copy(db.row);db.failHistory=true;pb.offers[1].title+=' second';
    await expect(s.saveSnapshot(admin,{expectedRevision:1,payload:pb})).rejects.toThrow('synthetic history failure');
    expect(db.row).toEqual(before);expect(db.history.size).toBe(2);
  });
  it('checks permissions on the merged delta, not on unrelated teammate additions',async()=>{
    const db=new MemoryPrisma(),s=new OffersManagerNativeService(db as any),pa=state(),pb=state();
    pa.offers.push(third());await s.saveSnapshot(admin,{expectedRevision:1,payload:pa});
    pb.offers[1].title+=' edit';const saved=await s.saveSnapshot(editor(['update']),{expectedRevision:1,payload:pb});
    expect(saved.payload.offers.map(o=>o.id)).toEqual(['A','B','C']);
  });
  it('does not permit deletion or modification without permission during rebase',async()=>{
    const db=new MemoryPrisma(),s=new OffersManagerNativeService(db as any),pa=state(),pb=state();
    pa.offers[0].title+=' edit';await s.saveSnapshot(admin,{expectedRevision:1,payload:pa});pb.offers.pop();
    await expect(s.saveSnapshot(editor(['update']),{expectedRevision:1,payload:pb})).rejects.toMatchObject({status:403});
    pb.offers=state().offers;pb.offers[1].title+=' edit';
    await expect(s.saveSnapshot(editor([]),{expectedRevision:1,payload:pb})).rejects.toMatchObject({status:403});
    expect(db.row.revision).toBe(2);
  });
  it('import and legacy repository callers stay strict unless explicitly opted in',async()=>{
    const db=new MemoryPrisma(),repo=new OffersWorkspaceRepository(db as any);
    await repo.commit(admin,1,before=>before,'IMPORTACIÓN PRODUCTO');
    let called=false;
    await expect(repo.commit(admin,1,before=>{called=true;return before;})).rejects.toMatchObject({status:409});
    expect(called).toBe(false);expect(db.row.revision).toBe(2);
  });
  it('the legacy GUARDADO action retains its strict global-version contract',async()=>{
    const db=new MemoryPrisma(),s=new OffersManagerNativeService(db as any),pa=state(),pb=state();
    pa.offers[0].title+=' first';pb.offers[1].title+=' second';
    await s.saveSnapshot(admin,{expectedRevision:1,payload:pa});
    await expect(s.saveSnapshot(admin,{expectedRevision:1,payload:pb},'GUARDADO')).rejects.toMatchObject({status:409});
    expect(db.row.revision).toBe(2);
  });
});
