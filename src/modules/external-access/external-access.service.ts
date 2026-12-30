import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { RedisConnection } from '../../infrastructure/queue/redis.connection';
import {
  API_KEY_CACHE_TTL_SECONDS,
  API_KEY_PREFIX,
  EXTERNAL_OPERATIONS_CATALOG,
  ExternalAgentContext,
} from './external-access.constants';
import {
  CreateApiKeyDto,
  CreateExternalAgentDto,
  QueryApiAccessLogsDto,
  SetAgentPermissionsDto,
  UpdateExternalAgentDto,
} from './dto/external-access.dto';

interface CachedKeyRecord {
  apiKeyId: string;
  keyPrefix: string;
  isActive: boolean;
  expiresAt: string | null;
  revokedAt: string | null;
  agent: {
    agentId: string;
    name: string;
    isActive: boolean;
    rateLimitPerMin: number;
    allowedIps: string[];
    permissions: Record<string, string[]>;
  };
}

export interface ApiAccessLogEntry {
  agentId?: string | null;
  apiKeyId?: string | null;
  keyPrefix?: string | null;
  module?: string | null;
  operation?: string | null;
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
  errorMessage?: string | null;
  metadata?: Prisma.InputJsonValue;
}

@Injectable()
export class ExternalAccessService {
  private readonly logger = new Logger(ExternalAccessService.name);
  private readonly fallbackRateLimits = new Map<
    string,
    { minute: number; count: number }
  >();
  private readonly fallbackLastUsed = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly redisConnection: RedisConnection,
  ) {}

  getCatalog() {
    return EXTERNAL_OPERATIONS_CATALOG;
  }

  private hashKey(rawKey: string): string {
    return createHash('sha256').update(rawKey).digest('hex');
  }

  private keyCacheKey(keyHash: string): string {
    return `ext:key:${keyHash}`;
  }

  private async invalidateAgentKeysCache(agentId: string): Promise<void> {
    try {
      const keys = await this.prisma.apiKey.findMany({
        where: { agentId },
        select: { keyHash: true },
      });
      if (keys.length === 0) return;
      const redis = this.redisConnection.getClient();
      await redis.del(...keys.map((k) => this.keyCacheKey(k.keyHash)));
    } catch (err) {
      this.logger.warn(
        `No se pudo invalidar cache de API keys en Redis: ${(err as Error).message}`,
      );
    }
  }

  async createAgent(dto: CreateExternalAgentDto, createdBy?: string) {
    const existing = await this.prisma.externalAgent.findUnique({
      where: { name: dto.name.trim() },
      select: { agentId: true },
    });
    if (existing) {
      throw new ConflictException(
        `Ya existe un agente con el nombre "${dto.name}".`,
      );
    }

    return this.prisma.externalAgent.create({
      data: {
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        rateLimitPerMin: dto.rateLimitPerMin ?? 120,
        allowedIps: dto.allowedIps ?? [],
        createdBy: createdBy ?? null,
      },
      include: {
        permissions: true,
        _count: { select: { apiKeys: true, accessLogs: true } },
      },
    });
  }

  async listAgents() {
    return this.prisma.externalAgent.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        permissions: {
          select: {
            agentPermissionId: true,
            module: true,
            operations: true,
            updatedAt: true,
          },
        },
        apiKeys: {
          orderBy: { createdAt: 'desc' },
          select: {
            apiKeyId: true,
            name: true,
            keyPrefix: true,
            isActive: true,
            expiresAt: true,
            revokedAt: true,
            lastUsedAt: true,
            createdAt: true,
          },
        },
        _count: { select: { accessLogs: true } },
      },
    });
  }

  async getAgent(agentId: string) {
    const agent = await this.prisma.externalAgent.findUnique({
      where: { agentId },
      include: {
        permissions: true,
        apiKeys: {
          orderBy: { createdAt: 'desc' },
          select: {
            apiKeyId: true,
            name: true,
            keyPrefix: true,
            isActive: true,
            expiresAt: true,
            revokedAt: true,
            lastUsedAt: true,
            createdBy: true,
            createdAt: true,
          },
        },
        _count: { select: { accessLogs: true } },
      },
    });
    if (!agent) {
      throw new NotFoundException('Agente externo no encontrado.');
    }
    return agent;
  }

  async updateAgent(agentId: string, dto: UpdateExternalAgentDto) {
    await this.getAgent(agentId);

    if (dto.name) {
      const duplicate = await this.prisma.externalAgent.findUnique({
        where: { name: dto.name.trim() },
        select: { agentId: true },
      });
      if (duplicate && duplicate.agentId !== agentId) {
        throw new ConflictException(
          `Ya existe otro agente con el nombre "${dto.name}".`,
        );
      }
    }

    const updated = await this.prisma.externalAgent.update({
      where: { agentId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description?.trim() || null }
          : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.rateLimitPerMin !== undefined
          ? { rateLimitPerMin: dto.rateLimitPerMin }
          : {}),
        ...(dto.allowedIps !== undefined ? { allowedIps: dto.allowedIps } : {}),
      },
      include: { permissions: true },
    });

    await this.invalidateAgentKeysCache(agentId);
    return updated;
  }

  async deleteAgent(agentId: string) {
    await this.getAgent(agentId);
    const keys = await this.prisma.apiKey.findMany({
      where: { agentId },
      select: { keyHash: true },
    });
    await this.prisma.externalAgent.delete({ where: { agentId } });
    if (keys.length) {
      try {
        await this.redisConnection
          .getClient()
          .del(...keys.map((key) => this.keyCacheKey(key.keyHash)));
      } catch (err) {
        this.logger.warn(
          `No se pudo invalidar la caché del agente eliminado: ${(err as Error).message}`,
        );
      }
    }
    return { deleted: true, agentId };
  }

  async createApiKey(
    agentId: string,
    dto: CreateApiKeyDto,
    createdBy?: string,
  ) {
    await this.getAgent(agentId);

    const rawSecret = randomBytes(32).toString('base64url');
    const rawKey = `${API_KEY_PREFIX}${rawSecret}`;
    const keyPrefix = rawKey.slice(0, 16);
    const keyHash = this.hashKey(rawKey);

    const apiKey = await this.prisma.apiKey.create({
      data: {
        agentId,
        name: dto.name.trim(),
        keyPrefix,
        keyHash,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        createdBy: createdBy ?? null,
      },
      select: {
        apiKeyId: true,
        agentId: true,
        name: true,
        keyPrefix: true,
        isActive: true,
        expiresAt: true,
        createdAt: true,
      },
    });

    return {
      apiKey,
      rawKey,
      warning:
        'Guarda esta API Key ahora. Por seguridad no se podrá volver a mostrar.',
    };
  }

  async revokeApiKey(apiKeyId: string) {
    const existing = await this.prisma.apiKey.findUnique({
      where: { apiKeyId },
      select: { apiKeyId: true, keyHash: true, revokedAt: true },
    });
    if (!existing) {
      throw new NotFoundException('API Key no encontrada.');
    }

    const updated = await this.prisma.apiKey.update({
      where: { apiKeyId },
      data: {
        isActive: false,
        revokedAt: existing.revokedAt ?? new Date(),
      },
      select: {
        apiKeyId: true,
        agentId: true,
        name: true,
        keyPrefix: true,
        isActive: true,
        revokedAt: true,
      },
    });

    try {
      await this.redisConnection
        .getClient()
        .del(this.keyCacheKey(existing.keyHash));
    } catch {
      // Ignore cache invalidation failure
    }

    return updated;
  }

  async setAgentPermissions(agentId: string, dto: SetAgentPermissionsDto) {
    await this.getAgent(agentId);

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.agentPermission.deleteMany({ where: { agentId } });

      if (dto.permissions.length > 0) {
        await tx.agentPermission.createMany({
          data: dto.permissions.map((perm) => ({
            agentId,
            module: perm.module.trim().toUpperCase(),
            operations: Array.from(
              new Set(perm.operations.map((op) => op.trim())),
            ),
          })),
        });
      }

      return tx.agentPermission.findMany({
        where: { agentId },
        orderBy: { module: 'asc' },
      });
    });

    await this.invalidateAgentKeysCache(agentId);
    return result;
  }

  async queryLogs(query: QueryApiAccessLogsDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const skip = (page - 1) * limit;

    const where: Prisma.ApiAccessLogWhereInput = {
      ...(query.agentId ? { agentId: query.agentId } : {}),
      ...(query.apiKeyId ? { apiKeyId: query.apiKeyId } : {}),
      ...(query.module ? { module: query.module } : {}),
      ...(query.operation ? { operation: query.operation } : {}),
      ...(query.statusCode !== undefined
        ? { statusCode: query.statusCode }
        : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.apiAccessLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          agent: { select: { agentId: true, name: true } },
          apiKey: { select: { apiKeyId: true, name: true, keyPrefix: true } },
        },
      }),
      this.prisma.apiAccessLog.count({ where }),
    ]);

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async authenticateKey(
    rawKey: string,
    ipAddress?: string,
  ): Promise<ExternalAgentContext> {
    if (!rawKey.startsWith(API_KEY_PREFIX)) {
      throw new UnauthorizedException('Formato de API Key inválido.');
    }

    const keyHash = this.hashKey(rawKey);
    const cached = await this.getCachedOrLoadKey(keyHash);

    if (!cached) {
      throw new UnauthorizedException('API Key inválida.');
    }

    if (!cached.isActive || cached.revokedAt) {
      throw new UnauthorizedException('API Key revocada o inactiva.');
    }

    if (cached.expiresAt && new Date(cached.expiresAt) <= new Date()) {
      throw new UnauthorizedException('API Key expirada.');
    }

    if (!cached.agent.isActive) {
      throw new ForbiddenException('El agente externo está desactivado.');
    }

    if (
      cached.agent.allowedIps.length > 0 &&
      (!ipAddress || !cached.agent.allowedIps.includes(ipAddress))
    ) {
      throw new ForbiddenException(
        'La IP de origen no está autorizada para este agente.',
      );
    }

    await this.enforceRateLimit(
      cached.agent.agentId,
      cached.agent.rateLimitPerMin,
    );

    this.touchLastUsed(cached.apiKeyId);

    return {
      agentId: cached.agent.agentId,
      agentName: cached.agent.name,
      apiKeyId: cached.apiKeyId,
      keyPrefix: cached.keyPrefix,
      rateLimitPerMin: cached.agent.rateLimitPerMin,
      permissions: cached.agent.permissions,
    };
  }

  private async getCachedOrLoadKey(
    keyHash: string,
  ): Promise<CachedKeyRecord | null> {
    const cacheKey = this.keyCacheKey(keyHash);
    try {
      const raw = await this.redisConnection.getClient().get(cacheKey);
      if (raw) {
        return JSON.parse(raw) as CachedKeyRecord;
      }
    } catch {
      // Fallback to DB if Redis is unavailable
    }

    const record = await this.prisma.apiKey.findUnique({
      where: { keyHash },
      select: {
        apiKeyId: true,
        keyPrefix: true,
        isActive: true,
        expiresAt: true,
        revokedAt: true,
        agent: {
          select: {
            agentId: true,
            name: true,
            isActive: true,
            rateLimitPerMin: true,
            allowedIps: true,
            permissions: {
              select: { module: true, operations: true },
            },
          },
        },
      },
    });

    if (!record) return null;

    const permissionsMap: Record<string, string[]> = {};
    for (const perm of record.agent.permissions) {
      permissionsMap[perm.module] = perm.operations;
    }

    const formatted: CachedKeyRecord = {
      apiKeyId: record.apiKeyId,
      keyPrefix: record.keyPrefix,
      isActive: record.isActive,
      expiresAt: record.expiresAt?.toISOString() ?? null,
      revokedAt: record.revokedAt?.toISOString() ?? null,
      agent: {
        agentId: record.agent.agentId,
        name: record.agent.name,
        isActive: record.agent.isActive,
        rateLimitPerMin: record.agent.rateLimitPerMin,
        allowedIps: record.agent.allowedIps,
        permissions: permissionsMap,
      },
    };

    try {
      await this.redisConnection
        .getClient()
        .set(
          cacheKey,
          JSON.stringify(formatted),
          'EX',
          API_KEY_CACHE_TTL_SECONDS,
        );
    } catch {
      // Ignore cache write error
    }

    return formatted;
  }

  private async enforceRateLimit(
    agentId: string,
    limitPerMin: number,
  ): Promise<void> {
    const minuteBucket = Math.floor(Date.now() / 60000);
    const redisKey = `ext:rl:${agentId}:${minuteBucket}`;

    try {
      const redis = this.redisConnection.getClient();
      const count = await redis.incr(redisKey);
      if (count === 1) {
        await redis.expire(redisKey, 65);
      }
      if (count > limitPerMin) {
        throw new HttpException(
          'Límite de peticiones por minuto excedido para este agente.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      return;
    } catch (err) {
      if (err instanceof HttpException) throw err;
      const current = this.fallbackRateLimits.get(agentId);
      if (!current || current.minute !== minuteBucket) {
        this.fallbackRateLimits.set(agentId, {
          minute: minuteBucket,
          count: 1,
        });
        return;
      }
      current.count += 1;
      if (current.count > limitPerMin) {
        throw new HttpException(
          'Límite de peticiones por minuto excedido para este agente.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }
  }

  private touchLastUsed(apiKeyId: string): void {
    const now = Date.now();
    const last = this.fallbackLastUsed.get(apiKeyId) ?? 0;
    if (now - last < 60_000) return;
    this.fallbackLastUsed.set(apiKeyId, now);

    this.prisma.apiKey
      .update({
        where: { apiKeyId },
        data: { lastUsedAt: new Date() },
      })
      .catch((err) => {
        this.logger.warn(
          `Error actualizando lastUsedAt de API key ${apiKeyId}: ${(err as Error).message}`,
        );
      });
  }

  logAccess(entry: ApiAccessLogEntry): void {
    this.prisma.apiAccessLog
      .create({
        data: {
          agentId: entry.agentId ?? null,
          apiKeyId: entry.apiKeyId ?? null,
          keyPrefix: entry.keyPrefix ?? null,
          module: entry.module ?? null,
          operation: entry.operation ?? null,
          method: entry.method,
          path: entry.path,
          statusCode: entry.statusCode,
          durationMs: entry.durationMs,
          ipAddress: entry.ipAddress ?? null,
          userAgent: entry.userAgent ?? null,
          requestId: entry.requestId ?? null,
          errorMessage: entry.errorMessage ?? null,
          ...(entry.metadata !== undefined ? { metadata: entry.metadata } : {}),
        },
      })
      .catch((err) => {
        this.logger.error(
          `No se pudo guardar ApiAccessLog: ${(err as Error).message}`,
        );
      });
  }
}
