import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { RequestContext } from '../context/request-context.store';
import {
  AGENT_MODULE_KEY,
  AGENT_OPERATION_KEY,
} from '../decorator/agent-permission.decorator';
import { ExternalAccessService } from 'src/modules/external-access/external-access.service';

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    private readonly externalAccessService: ExternalAccessService,
    private readonly reflector: Reflector,
  ) {}

  private extractApiKey(request: Request): string | null {
    const headerKey = request.headers['x-api-key'];
    if (typeof headerKey === 'string' && headerKey.trim()) {
      return headerKey.trim();
    }

    const authHeader = request.headers['authorization'];
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      if (token) return token;
    }

    return null;
  }

  private getClientIp(request: Request): string | undefined {
    const forwarded = request.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
      return forwarded.split(',')[0].trim();
    }
    return request.ip || undefined;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const startedAt = Date.now();
    const rawKey = this.extractApiKey(request);
    const clientIp = this.getClientIp(request);
    const moduleName = this.reflector.getAllAndOverride<string>(
      AGENT_MODULE_KEY,
      [context.getHandler(), context.getClass()],
    );
    const operation = this.reflector.getAllAndOverride<string>(
      AGENT_OPERATION_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!rawKey) {
      this.externalAccessService.logAccess({
        module: moduleName,
        operation,
        method: request.method,
        path: request.originalUrl || request.url,
        statusCode: 401,
        durationMs: Date.now() - startedAt,
        ipAddress: clientIp,
        userAgent: request.headers['user-agent'],
        requestId: request.requestId,
        errorMessage: 'API Key no proporcionada',
      });
      throw new UnauthorizedException(
        'API Key requerida (header X-API-Key o Authorization: Bearer).',
      );
    }

    try {
      const agent = await this.externalAccessService.authenticateKey(
        rawKey,
        clientIp,
      );
      request.externalAgent = agent;
      RequestContext.set('userId', `agent:${agent.agentId}`);
      RequestContext.set('userEmail', `agent:${agent.agentName}`);
      return true;
    } catch (err) {
      const statusCode =
        err instanceof HttpException ? err.getStatus() : 401;
      this.externalAccessService.logAccess({
        keyPrefix: rawKey.slice(0, 16),
        module: moduleName,
        operation,
        method: request.method,
        path: request.originalUrl || request.url,
        statusCode,
        durationMs: Date.now() - startedAt,
        ipAddress: clientIp,
        userAgent: request.headers['user-agent'],
        requestId: request.requestId,
        errorMessage: (err as Error).message,
      });
      throw err;
    }
  }
}
