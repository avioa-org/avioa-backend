import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ModulePermissionGuard } from '../../common/guards/module-permission.guard';
import { DirectorioController } from './directorio.controller';

describe('DIRECTORY authorization', () => {
  const prisma = { modulePermission: { findMany: jest.fn() } } as any;
  let guard: ModulePermissionGuard;

  const canAccess = async (
    handler: Function,
    user: any,
  ): Promise<boolean> => {
    const context = {
      getHandler: () => handler,
      getClass: () => DirectorioController,
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    } as any;
    try {
      return await guard.canActivate(context);
    } catch (error) {
      if (error instanceof ForbiddenException) return false;
      throw error;
    }
  };

  beforeEach(() => {
    guard = new ModulePermissionGuard(new Reflector(), prisma);
    prisma.modulePermission.findMany.mockReset();
  });

  it('allows authenticated general reads without a DIRECTORY permission', async () => {
    const reader = { userId: 'reader', role: 'EMPLOYEE', modulePermissions: [] };
    expect(await canAccess(DirectorioController.prototype.findAll, reader)).toBe(true);
    expect(await canAccess(DirectorioController.prototype.listAttachments, reader)).toBe(true);
  });

  it.each([
    ['create', 'create', DirectorioController.prototype.create],
    ['update', 'update', DirectorioController.prototype.update],
    ['update', 'update', DirectorioController.prototype.addActivity],
    ['update', 'update', DirectorioController.prototype.updateCredentials],
    ['update', 'update', DirectorioController.prototype.uploadAttachment],
    ['delete', 'delete', DirectorioController.prototype.remove],
    ['delete', 'delete', DirectorioController.prototype.removeAttachment],
    ['password', 'password', DirectorioController.prototype.getCredentials],
  ])('allows %s action only with its explicit DIRECTORY grant', async (_label, action, handler) => {
    const user = {
      userId: 'writer',
      role: 'EMPLOYEE',
      modulePermissions: [{ module: 'DIRECTORY', canAccess: true, actions: [action] }],
    };
    expect(await canAccess(handler as Function, user)).toBe(true);
  });

  it.each([
    ['create', DirectorioController.prototype.create],
    ['update', DirectorioController.prototype.update],
    ['delete', DirectorioController.prototype.remove],
    ['password', DirectorioController.prototype.getCredentials],
  ])('denies %s when the DIRECTORY action is missing', async (_action, handler) => {
    const user = {
      userId: 'reader',
      role: 'EMPLOYEE',
      modulePermissions: [{ module: 'DIRECTORY', canAccess: true, actions: [] }],
    };
    expect(await canAccess(handler as Function, user)).toBe(false);
  });

  it('preserves administrator access', async () => {
    expect(await canAccess(DirectorioController.prototype.create, {
      userId: 'admin', role: 'ADMIN', modulePermissions: [],
    })).toBe(true);
  });
});
