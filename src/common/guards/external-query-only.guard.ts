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
import { externalDuration, externalIp } from '../http/external-request';
import { ExternalAccessService } from 'src/modules/external-access/external-access.service';

@Injectable()
export class ExternalQueryOnlyGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly access: ExternalAccessService,
  ) {}

  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    if (['GET', 'HEAD'].includes(request.method)) return true;
    const agent = request.externalAgent;
    const targets = [context.getHandler(), context.getClass()];
    this.access.logAccess({
      agentId: agent?.agentId,
      apiKeyId: agent?.apiKeyId,
      keyPrefix: agent?.keyPrefix,
      module: this.reflector.getAllAndOverride<string>(
        AGENT_MODULE_KEY,
        targets,
      ),
      operation: this.reflector.getAllAndOverride<string>(
        AGENT_OPERATION_KEY,
        targets,
      ),
      method: request.method,
      path: request.originalUrl || request.url,
      statusCode: 403,
      durationMs: externalDuration(request),
      ipAddress: externalIp(request),
      userAgent: request.headers['user-agent'],
      requestId: request.requestId,
      errorMessage: 'Las escrituras externas están deshabilitadas.',
    });
    throw new ForbiddenException(
      'Las escrituras externas están deshabilitadas.',
    );
  }
}
