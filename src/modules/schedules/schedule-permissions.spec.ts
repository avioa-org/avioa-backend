import { ModulePermissionGuard } from 'src/common/guards/module-permission.guard';
import { Modules } from 'src/common/enum/modules.enum';
import { MODULES_KEY } from 'src/common/decorator/modules-permission.decorator';
import { Role } from 'generated/prisma/enums';

describe('Permiso de mallas', () => {
  const reflector = {
    getAllAndOverride: (key: string) =>
      key === MODULES_KEY ? [Modules.WORK_SCHEDULES] : undefined,
  };
  const guard = new ModulePermissionGuard(reflector as never, {} as never);
  function context(role: Role, granted: boolean) {
    const user = {
      userId: 'user',
      role,
      isLeader: role === Role.LEADER,
      modulePermissions: granted
        ? [{ module: Modules.WORK_SCHEDULES, canAccess: true }]
        : [],
    };
    return {
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    } as never;
  }

  it('no concede acceso automáticamente por ser líder', async () => {
    expect(await guard.canActivate(context(Role.LEADER, false))).toBe(false);
  });

  it('permite líderes y empleados con permiso explícito', async () => {
    expect(await guard.canActivate(context(Role.LEADER, true))).toBe(true);
    expect(await guard.canActivate(context(Role.EMPLOYEE, true))).toBe(true);
    expect(await guard.canActivate(context(Role.EMPLOYEE, false))).toBe(false);
  });
});
