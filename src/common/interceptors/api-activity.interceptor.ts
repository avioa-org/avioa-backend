import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { Observable, catchError, tap, throwError } from 'rxjs';
import {
  AGENT_MODULE_KEY,
  AGENT_OPERATION_KEY,
} from '../decorator/agent-permission.decorator';
import { ExternalAccessService } from 'src/modules/external-access/external-access.service';

@Injectable()
export class ApiActivityInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly externalAccessService: ExternalAccessService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();
    const startedAt = Date.now();

    const moduleName = this.reflector.getAllAndOverride<string>(
      AGENT_MODULE_KEY,
      [context.getHandler(), context.getClass()],
    );
    const operation = this.reflector.getAllAndOverride<string>(
      AGENT_OPERATION_KEY,
      [context.getHandler(), context.getClass()],
    );

    const record = (statusCode: number, errorMessage?: string) => {
      const agent = request.externalAgent;
      this.externalAccessService.logAccess({
        agentId: agent?.agentId,
        apiKeyId: agent?.apiKeyId,
        keyPrefix: agent?.keyPrefix,
        module: moduleName,
        operation,
        method: request.method,
        path: request.originalUrl || request.url,
        statusCode,
        durationMs: Date.now() - startedAt,
        ipAddress:
          (typeof request.headers['x-forwarded-for'] === 'string'
            ? request.headers['x-forwarded-for'].split(',')[0].trim()
            : undefined) || request.ip,
        userAgent: request.headers['user-agent'],
        requestId: request.requestId,
        errorMessage,
      });
    };

    return next.handle().pipe(
      tap(() => {
        record(response.statusCode || 200);
      }),
      catchError((err: unknown) => {
        const statusCode =
          err instanceof HttpException ? err.getStatus() : 500;
        const message =
          err instanceof Error ? err.message : 'Error interno en la petición';
        record(statusCode, message);
        return throwError(() => err);
      }),
    );
  }
}
