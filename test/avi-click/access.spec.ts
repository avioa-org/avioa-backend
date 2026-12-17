import 'reflect-metadata';
import { Controller, Get, INestApplication, UseGuards, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { sign } from 'jsonwebtoken';
import request from 'supertest';

jest.mock('src/config/env.config', () => ({
  envs: { JWT_SECRET: 'avi-click-access-test-only' },
}));
jest.mock('src/infrastructure/prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));
jest.mock('src/modules/avi-click/clients/clients.service', () => ({
  ClientsService: class ClientsService {},
}));
jest.mock('src/modules/avi-click/orders/orders.service', () => ({
  OrdersService: class OrdersService {},
}));
jest.mock('src/modules/avi-click/redactor/redactor.service', () => ({
  RedactorService: class RedactorService {},
}));

import { PrismaService } from '../../src/infrastructure/prisma/prisma.service';
import { JwtAuthGuard } from '../../src/common/guards/jwt-auth.guard';
import { ModulePermissionGuard } from '../../src/common/guards/module-permission.guard';
import { RequireModule } from '../../src/common/decorator/modules-permission.decorator';
import { Modules } from '../../src/common/enum/modules.enum';
import { ClientsController } from '../../src/modules/avi-click/clients/clients.controller';
import { OrdersController } from '../../src/modules/avi-click/orders/orders.controller';
import { RedactorController } from '../../src/modules/avi-click/redactor/redactor.controller';
import { ClientsService } from '../../src/modules/avi-click/clients/clients.service';
import { OrdersService } from '../../src/modules/avi-click/orders/orders.service';
import { RedactorService } from '../../src/modules/avi-click/redactor/redactor.service';

@Controller('restricted-fixture')
@UseGuards(JwtAuthGuard, ModulePermissionGuard)
@RequireModule(Modules.PASSWORD_VAULT)
class RestrictedFixtureController {
  @Get()
  read() { return { ok: true }; }
}

describe('AVI-Click: acceso para cuentas activas del portal', () => {
  let app: INestApplication;
  const secret = 'avi-click-access-test-only';
  const profile = {
    userId: 'active-user', email: 'active@example.test', name: 'Prueba',
    role: 'EMPLOYEE', status: 'ACTIVE', isLeader: false, isSupport: false,
    modulePermissions: [],
  };
  const users: Record<string, any> = {
    'active-user': { ...profile },
    'inactive-user': { ...profile, userId: 'inactive-user', status: 'INACTIVE' },
  };
  const prisma = {
    user: { findUnique: jest.fn(async ({ where }) => users[where.userId] ?? null) },
    modulePermission: { findMany: jest.fn(async () => []) },
  };
  const clients = {
    format: jest.fn(async () => ({ text: 'Datos ficticios', warnings: [], options: [], clarification: false })),
  };
  const orders = {
    format: jest.fn(() => ({ presentation: { plainText: 'Orden ficticia', html: '<p>Orden ficticia</p>' }, warnings: [] })),
  };
  const redactor = {
    status: jest.fn(() => ({ configured: true })),
    options: jest.fn(() => ({ recipients: [], purposes: [] })),
    draft: jest.fn(async () => ({ subject: 'Prueba', body: 'Contenido ficticio', question: '' })),
  };
  const routes: Array<{ name: string; method: 'get' | 'post'; path: string; body?: object }> = [
    { name: 'organizar clientes', method: 'post', path: '/avi-click/clients',
      body: { input: 'ANA EJEMPLO CC 000000001 FN 19 abril 1971' } },
    { name: 'organizar orden', method: 'post', path: '/avi-click/orders',
      body: { input: 'Solicitud ficticia para prueba de acceso' } },
    { name: 'estado del redactor', method: 'get', path: '/avi-click/redactor' },
    { name: 'opciones del redactor', method: 'get', path: '/avi-click/redactor/options' },
    { name: 'redactar', method: 'post', path: '/avi-click/redactor',
      body: { recipients: 'Asesor comercial', purpose: 'Otro mensaje',
              idea: 'Mensaje ficticio de prueba', action: 'create' } },
  ];
  const token = (userId: string, extra: object = {}) =>
    sign({ userId, ...extra }, secret, { expiresIn: '5m' });

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ClientsController, OrdersController, RedactorController, RestrictedFixtureController],
      providers: [
        Reflector, JwtAuthGuard, ModulePermissionGuard,
        { provide: PrismaService, useValue: prisma },
        { provide: ClientsService, useValue: clients },
        { provide: OrdersService, useValue: orders },
        { provide: RedactorService, useValue: redactor },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });
  afterAll(async () => { await app?.close(); });

  function call(route: typeof routes[number], authorization?: string) {
    const req = request(app.getHttpServer())[route.method](route.path);
    if (authorization) req.set('Authorization', 'Bearer ' + authorization);
    return route.body ? req.send(route.body) : req;
  }

  it.each(routes)('permite $name a empleado activo sin permisos AVI_CLICK', async route => {
    await call(route, token('active-user')).expect(200);
  });
  it.each(routes)('rechaza $name sin sesión', async route => {
    await call(route).expect(401);
  });
  it.each(routes)('rechaza $name para cuenta inactiva', async route => {
    await call(route, token('inactive-user')).expect(401);
  });
  it('rechaza un usuario eliminado aunque su token siga vigente', async () => {
    await call(routes[0], token('deleted-user')).expect(401);
  });
  it('rechaza un token con firma incorrecta', async () => {
    const forged = sign({ userId: 'active-user' }, 'incorrect-test-signature');
    await call(routes[0], forged).expect(401);
  });
  it('mantiene protegido otro módulo para el mismo empleado', async () => {
    await request(app.getHttpServer()).get('/restricted-fixture')
      .set('Authorization', 'Bearer ' + token('active-user')).expect(403);
  });
  it('no acepta permisos administrativos declarados dentro del token', async () => {
    await request(app.getHttpServer()).get('/restricted-fixture')
      .set('Authorization', 'Bearer ' + token('active-user', {
        role: 'ADMIN', modulePermissions: [{ module: 'PASSWORD_VAULT', canAccess: true }],
      })).expect(403);
  });
});
