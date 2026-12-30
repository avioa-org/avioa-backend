import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import {
  AGENT_MODULE_KEY,
  AGENT_OPERATION_KEY,
} from '../decorator/agent-permission.decorator';
import { startExternalRequest } from '../http/external-request';
import { AgentPermissionGuard } from './agent-permission.guard';
import { ExternalQueryOnlyGuard } from './external-query-only.guard';

jest.mock('src/modules/external-access/external-access.service', () => ({
  ExternalAccessService: class {},
}));

function setup(method: string, operation: string, operations: string[]) {
  const request = {
    method,
    url: '/external/flight-blockings/blocks',
    ip: '203.0.113.10',
    headers: { 'x-forwarded-for': '198.51.100.1' },
    externalAgent: {
      agentId: 'a',
      apiKeyId: 'k',
      keyPrefix: 'p',
      agentName: 'Agente',
      permissions: { FLIGHT_BLOCKINGS: operations },
    },
  };
  const reflector = {
    getAllAndOverride: (key: string) =>
      key === AGENT_MODULE_KEY
        ? 'FLIGHT_BLOCKINGS'
        : key === AGENT_OPERATION_KEY
          ? operation
          : undefined,
  };
  const access = {
    logAccess: jest.fn((_entry: { durationMs: number }) => undefined),
  };
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => function handler() {},
    getClass: () => class Controller {},
  } as unknown as ExecutionContext;
  startExternalRequest(request as never);
  return {
    context,
    request,
    access,
    permission: new AgentPermissionGuard(reflector as never, access as never),
    queryOnly: new ExternalQueryOnlyGuard(reflector as never, access as never),
  };
}

describe('permisos de consultas externas', () => {
  it('separa la consulta comercial del permiso completo', () => {
    const commercial = setup('GET', 'read_comercial', ['read_comercial']);
    expect(commercial.permission.canActivate(commercial.context)).toBe(true);
    expect(commercial.queryOnly.canActivate(commercial.context)).toBe(true);
    const full = setup('GET', 'read', ['read_comercial']);
    expect(() => full.permission.canActivate(full.context)).toThrow(
      ForbiddenException,
    );
    expect(full.access.logAccess).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 403,
        ipAddress: '203.0.113.10',
        durationMs: expect.any(Number),
      }),
    );
    expect(
      full.access.logAccess.mock.calls[0][0].durationMs,
    ).toBeGreaterThanOrEqual(1);
  });

  it('bloquea escrituras incluso con permiso total', () => {
    const write = setup('POST', 'save_block', ['*']);
    expect(write.permission.canActivate(write.context)).toBe(true);
    expect(() => write.queryOnly.canActivate(write.context)).toThrow(
      ForbiddenException,
    );
    expect(write.access.logAccess).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 403 }),
    );
  });
});
