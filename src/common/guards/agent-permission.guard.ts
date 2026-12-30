import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import {
  AGENT_MODULE_KEY,
  AGENT_OPERATION_KEY,
} from '../decorator/agent-permission.decorator';
import { ExternalAccessService } from 'src/modules/external-access/external-access.service';
import { externalDuration, externalIp } from '../http/external-request';

@Injectable()
export class AgentPermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly externalAccessService: ExternalAccessService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredModule = this.reflector.getAllAndOverride<string>(
      AGENT_MODULE_KEY,
      [context.getHandler(), context.getClass()],
    );
    const requiredOperation = this.reflector.getAllAndOverride<string>(
      AGENT_OPERATION_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredModule) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const agent = request.externalAgent;

    if (!agent) {
      throw new ForbiddenException('Contexto de agente externo no encontrado.');
    }

    const moduleOps = agent.permissions[requiredModule] ?? [];
    const allowed =
      moduleOps.includes('*') ||
      (requiredOperation
        ? moduleOps.includes(requiredOperation)
        : moduleOps.length > 0);

    if (!allowed) {
      this.externalAccessService.logAccess({
        agentId: agent.agentId,
        apiKeyId: agent.apiKeyId,
        keyPrefix: agent.keyPrefix,
        module: requiredModule,
        operation: requiredOperation,
        method: request.method,
        path: request.originalUrl || request.url,
        statusCode: 403,
        durationMs: externalDuration(request),
        ipAddress: externalIp(request),
        userAgent: request.headers['user-agent'],
        requestId: request.requestId,
        errorMessage: `Permiso denegado para ${requiredModule}:${requiredOperation ?? '*'}`,
      });
      throw new ForbiddenException(
        `El agente "${agent.agentName}" no tiene permiso para ${requiredModule}:${requiredOperation ?? '*'}.`,
      );
    }

    return true;
  }
}
