import { HttpException, UnauthorizedException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ExternalAccessService } from './external-access.service';

jest.mock('../../infrastructure/prisma/prisma.service', () => ({
  PrismaService: class {},
}));
jest.mock('../../infrastructure/queue/redis.connection', () => ({
  RedisConnection: class {},
}));

function setup(limit = 2) {
  const raw = 'avk_live_example';
  const record = {
    apiKeyId: 'key',
    keyHash: createHash('sha256').update(raw).digest('hex'),
    keyPrefix: 'avk_live_example',
    isActive: true,
    expiresAt: null as Date | null,
    revokedAt: null as Date | null,
    agent: {
      agentId: 'agent',
      name: 'Agente',
      isActive: true,
      rateLimitPerMin: limit,
      allowedIps: [] as string[],
      permissions: [{ module: 'FLIGHT_BLOCKINGS', operations: ['read'] }],
    },
  };
  const cache = new Map<string, string>();
  const counts = new Map<string, number>();
  const redis = {
    get: jest.fn(async (key: string) => cache.get(key) ?? null),
    set: jest.fn(async (key: string, value: string) => {
      cache.set(key, value);
    }),
    del: jest.fn(async (...keys: string[]) => {
      keys.forEach((key) => cache.delete(key));
    }),
    incr: jest.fn(async (key: string) => {
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      return count;
    }),
    expire: jest.fn(async () => 1),
  };
  const prisma = {
    apiKey: {
      findUnique: jest.fn(async () => record),
      update: jest.fn(
        async ({
          data,
        }: {
          data: { isActive?: boolean; revokedAt?: Date };
        }) => {
          if (data.isActive === false) {
            record.isActive = false;
            record.revokedAt = data.revokedAt ?? new Date();
          }
          return record;
        },
      ),
    },
  };
  const service = new ExternalAccessService(
    prisma as never,
    { getClient: () => redis } as never,
  );
  return { service, raw, record, redis, cache, prisma };
}

describe('acceso externo', () => {
  it('revoca una credencial ya almacenada en caché', async () => {
    const { service, raw, cache } = setup();
    await service.authenticateKey(raw, '127.0.0.1');
    expect(
      cache.has('ext:key:' + createHash('sha256').update(raw).digest('hex')),
    ).toBe(true);
    await service.revokeApiKey('key');
    await expect(
      service.authenticateKey(raw, '127.0.0.1'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rechaza solicitudes al superar el límite por agente', async () => {
    const { service, raw } = setup(2);
    await service.authenticateKey(raw);
    await service.authenticateKey(raw);
    await expect(service.authenticateKey(raw)).rejects.toMatchObject({
      status: 429,
    });
  });

  it('rechaza una IP ausente o no autorizada cuando hay lista permitida', async () => {
    const { service, raw, record } = setup(10);
    record.agent.allowedIps = ['10.0.0.1'];
    await expect(service.authenticateKey(raw)).rejects.toBeInstanceOf(
      HttpException,
    );
    await expect(
      service.authenticateKey(raw, '10.0.0.2'),
    ).rejects.toBeInstanceOf(HttpException);
    await expect(
      service.authenticateKey(raw, '10.0.0.1'),
    ).resolves.toMatchObject({ agentId: 'agent' });
  });

  it('aplica el límite local si Redis falla', async () => {
    const { service, raw, redis } = setup(1);
    redis.incr.mockRejectedValue(new Error('Redis unavailable'));
    await service.authenticateKey(raw);
    await expect(service.authenticateKey(raw)).rejects.toMatchObject({
      status: 429,
    });
  });
});
