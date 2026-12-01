import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../../src/infrastructure/prisma/prisma.service';
import { HunterSyncModule } from '../../src/infrastructure/hunter-sync/hunter-sync.module';
import { HunterSyncService as LegacySync } from '../../src/infrastructure/hunter-sync/hunter-sync.service';
import { OffersHunterNativeSyncModule } from '../../src/modules/offers-manager/catalog/hunter-sync.module';
import { HunterSyncService as NativeSync } from '../../src/modules/offers-manager/catalog/hunter-sync.service';
import { HunterCatalogController } from '../../src/modules/offers-manager/catalog/hunter-catalog.controller';
import { OffersManagerNativeService } from '../../src/modules/offers-manager/offers-manager.native.service';
import { OffersManagerService } from '../../src/modules/offers-manager/offers-manager.service';
import { admin, editor } from './fixtures';

describe('Reconciliation with dev', () => {
  it('legacy and native synchronization share one instance and preserve full refresh', async () => {
    const ref = await Test.createTestingModule({ imports: [HunterSyncModule, OffersHunterNativeSyncModule] })
      .overrideProvider(PrismaService).useValue({}).compile();
    try {
      const native = ref.get(NativeSync), legacy = ref.get(LegacySync);
      const trigger = jest.spyOn(native, 'trigger').mockReturnValue({ accepted: true, running: true });
      const status = jest.spyOn(native, 'status').mockResolvedValue({ running: true });
      expect(legacy.trigger(true)).toEqual({ accepted: true, running: true });
      expect(trigger).toHaveBeenCalledWith(true);
      expect(await legacy.status()).toEqual({ running: true });
      expect(status).toHaveBeenCalledTimes(1);
      expect(Reflect.getMetadata('SCHEDULE_INTERVAL_OPTIONS', NativeSync.prototype.scheduledSync)).toBeDefined();
      expect('scheduledSync' in LegacySync.prototype).toBe(false);
      expect('onApplicationBootstrap' in LegacySync.prototype).toBe(false);
      const controller = new HunterCatalogController({} as any, native, new OffersManagerNativeService({} as any));
      expect(() => controller.trigger(editor([]), { full: true })).toThrow();
      controller.trigger(admin, { full: true }); expect(trigger).toHaveBeenLastCalledWith(true);
    } finally { await ref.close(); }
  });
  it('legacy simulation endpoint is protected and uses the native commercial query, not the worker', async () => {
    const queries = { search: jest.fn(async () => ({ items: [] })) };
    const runtime = { dispatch: jest.fn() };
    const service = new OffersManagerService({} as any, runtime as any, {} as any, queries as any);
    await expect(service.dispatch({...editor(), modulePermissions: []} as any, 'simulation/query', 'POST', '', {})).rejects.toThrow();
    expect(queries.search).not.toHaveBeenCalled();
    const result = await service.dispatch(admin, 'simulation/query', 'POST', '', { destino: 'AUA' });
    expect(JSON.parse(result.body)).toEqual({ items: [] });
    expect(queries.search).toHaveBeenCalledWith({ destino: 'AUA' });
    expect(runtime.dispatch).not.toHaveBeenCalled();
  });
});
