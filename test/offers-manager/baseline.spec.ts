import { OffersBackupService } from '../../src/modules/offers-manager/exports/offers-backup.service';
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { RequestMethod, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { METHOD_METADATA } from '@nestjs/common/constants';
import { OffersManagerNativeController } from '../../src/modules/offers-manager/offers-manager.native.controller';
import { OffersManagerNativeService } from '../../src/modules/offers-manager/offers-manager.native.service';
import { OffersManagerController } from '../../src/modules/offers-manager/offers-manager.controller';
import { OffersManagerService } from '../../src/modules/offers-manager/offers-manager.service';
import { JwtAuthGuard } from '../../src/common/guards/jwt-auth.guard';
import { PrismaService } from '../../src/infrastructure/prisma/prisma.service';

// Contract characterization. In-memory Prisma is ONLY a test double, never a server provider.
const actor: any = { userId: 'fixture-user', email: 'fixture@example.invalid', role: 'ADMIN', modulePermissions: [] };
const payload = { version: 2, offers: [], removedPilotIds: [], productoDefaults: {}, unknownMetadata: { retained: true } };
function memoryPrisma() {
  let row: any = { id: 1, revision: 1, payload: JSON.stringify(payload), updatedAt: '2026-11-26T00:00:00.000Z' };
  const history: any[] = [];
  const client: any = {
    offersWorkspaceState: {
      findUnique: async () => structuredClone(row),
      updateMany: async ({ where, data }: any) => {
        if (row.revision !== where.revision) return { count: 0 };
        row = { ...row, ...data }; return { count: 1 };
      },
    },
    offersAuditHistory: {
      create: async ({ data }: any) => { history.push(data); return data; },
      findMany: async () => [...history].reverse(),
      findUnique: async ({ where }: any) => history.find(x => x.revision === where.revision) ?? null,
    },
    $executeRawUnsafe: async () => 1,
  };
  client.$transaction = async (f: any) => f(client);
  return client;
}

describe('Five native contracts and legacy route registration', () => {
  let app: any;
  beforeAll(async () => {
    const db = memoryPrisma();
    const module = await Test.createTestingModule({
      controllers: [OffersManagerNativeController, OffersManagerController],
      providers: [{ provide: OffersBackupService, useValue: {} }, OffersManagerNativeService, { provide: PrismaService, useValue: db },
        { provide: OffersManagerService, useValue: { dispatch: async () => ({ status: 200, contentType: 'application/json', body: '{}' }), getRuntimeHtml: () => '' } }],
    }).overrideGuard(JwtAuthGuard).useValue({ canActivate(ctx: any) { ctx.switchToHttp().getRequest().user = actor; return true; } }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });
  afterAll(async () => app?.close());
  it('session is an unwrapped corporate capabilities object', async () => {
    const r = await request(app.getHttpServer()).get('/offers-manager/native/session').expect(200);
    expect(r.body).toMatchObject({ userId: actor.userId, canRead: true, canCreate: true, canUpdate: true, canDelete: true, canApprove: true });
    expect(r.body.data).toBeUndefined();expect(r.headers['cache-control']).toBe('no-store');
  });
  it('state preserves id=1, revision and unknown JSON', async () => {
    const r = await request(app.getHttpServer()).get('/offers-manager/native/state').expect(200);
    expect(r.body).toMatchObject({ id: 1, revision: 1, payload });
  });
  it('PUT uses expectedRevision and returns full snapshot', async () => {
    const r = await request(app.getHttpServer()).put('/offers-manager/native/state').send({ expectedRevision: 1, payload }).expect(200);
    expect(r.body).toMatchObject({ id: 1, revision: 2 });
    expect(r.body.payload.unknownMetadata).toEqual({ retained: true });
  });
  it('conflict is HTTP409', async () => {
    await request(app.getHttpServer()).put('/offers-manager/native/state').send({ expectedRevision: 1, payload }).expect(409);
  });
  it('history stays an array and snapshot detail stays unwrapped', async () => {
    const r = await request(app.getHttpServer()).get('/offers-manager/native/history').expect(200);
    expect(Array.isArray(r.body)).toBe(true);
    await request(app.getHttpServer()).get('/offers-manager/native/history/2').expect(200).expect(r => expect(r.body.payload).toBeDefined());
    await request(app.getHttpServer()).get('/offers-manager/native/history/not-a-number').expect(400);
  });
  it('double-decorated legacy state registers PUT, not a simultaneous POST alias', async () => {
    expect(Reflect.getMetadata(METHOD_METADATA, OffersManagerController.prototype.updateState)).toBe(RequestMethod.PUT);
    await request(app.getHttpServer()).put('/offers-manager/state').send({}).expect(200);
    await request(app.getHttpServer()).post('/offers-manager/state').send({}).expect(404);
  });
});
