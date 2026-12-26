import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import * as core from './domain/query-engine';

@Injectable()
export class OffersApiGuard implements CanActivate {
  private bucket = { minute: 0, count: 0 };
  private pilotBucket = { minute: 0, count: 0 };

  private isPilot(header: string | undefined): boolean {
    const digest = process.env.OFFERS_CLAUDE_TOKEN_SHA256;
    const until = process.env.OFFERS_CLAUDE_EXPIRES_AT;
    if (!digest || !/^[a-f0-9]{64}$/.test(digest) ||
        !until || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(until) ||
        !(Date.parse(until) > Date.now()) ||
        digest === process.env.OFFERS_BOT_TOKEN_SHA256 ||
        digest === process.env.OFFERS_BOT_SECONDARY_TOKEN_SHA256) return false;
    try {
      core.authenticate(header, digest);
      return true;
    } catch (error) {
      if (error instanceof core.QueryError && error.status === 401) return false;
      throw error;
    }
  }

  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    if (process.env.OFFERS_BOT_API_ENABLED !== 'true') throw new core.QueryError(503, 'api_desactivada', 'La API comercial está deshabilitada.');
    let pilot = false;
    try {
      core.authenticate(req.headers.authorization, process.env.OFFERS_BOT_TOKEN_SHA256, process.env.OFFERS_BOT_SECONDARY_TOKEN_SHA256);
    } catch (error) {
      if (!(error instanceof core.QueryError) || error.status !== 401 ||
          !this.isPilot(req.headers.authorization)) throw error;
      pilot = true;
    }
    const minute = Math.floor(Date.now() / 60000);
    const bucket = pilot ? this.pilotBucket : this.bucket;
    if (minute !== bucket.minute) {
      bucket.minute = minute;
      bucket.count = 0;
    }
    if (++bucket.count > (pilot ? 30 : 120)) throw new core.QueryError(429, 'limite_consultas', 'Espera un minuto antes de repetir la consulta.');
    return true;
  }
}
