import { ConflictException, NotFoundException } from '@nestjs/common';
import type { ICurrentUser } from 'src/common/decorator/current-user.decorator';
import { PrismaService } from 'src/infrastructure/prisma/prisma.service';
import {
  parseWorkspace,
  type WorkspaceDocument,
} from '../domain/offer-validator';
import { summarize } from '../domain/offer-normalizer';
export class OffersWorkspaceRepository {
  constructor(private readonly prisma: PrismaService) {}
  async read() {
    const row = await this.prisma.offersWorkspaceState.findUnique({
      where: { id: 1 },
    });
    if (!row)
      throw new NotFoundException('No existe un estado importado de Ofertas.');
    return {
      id: 1 as const,
      revision: row.revision,
      payload: parseWorkspace(row.payload),
      updatedAt: new Date(row.updatedAt).toISOString(),
    };
  }
  async commit(
    user: ICurrentUser,
    expectedRevision: number,
    update: (
      old: WorkspaceDocument,
      base?: WorkspaceDocument,
    ) => WorkspaceDocument | Promise<WorkspaceDocument>,
    action = 'native-save',
    note?:
      | string
      | ((before: WorkspaceDocument, after: WorkspaceDocument) => string),
    allowHistoricalBase = false,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        // Coordinate with the legacy adapter/importer. The CAS condition is still mandatory.
        await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(894612)');
        const row = await tx.offersWorkspaceState.findUnique({
          where: { id: 1 },
        });
        if (!row)
          throw new NotFoundException(
            'No existe un estado importado de Ofertas.',
          );
        let base: WorkspaceDocument | undefined;
        if (row.revision !== expectedRevision) {
          if (!allowHistoricalBase || expectedRevision >= row.revision)
            throw new ConflictException(
              'El estado cambió desde la última lectura. Recarga antes de guardar.',
            );
          const history = await tx.offersAuditHistory.findUnique({ where: { revision: expectedRevision } });
          if (!history)
            throw new ConflictException(
              'La versión de origen ya no está disponible. Conserva tu borrador y recarga antes de guardar.',
            );
          base = parseWorkspace(history.payload);
        }
        const before = parseWorkspace(row.payload),
          payload = await update(before, base),
          value = JSON.stringify(payload),
          now = new Date().toISOString();
        const revision = row.revision + 1;
        const result = await tx.offersWorkspaceState.updateMany({
          where: { id: 1, revision: row.revision },
          data: { revision, payload: value, updatedAt: now },
        });
        if (result.count !== 1)
          throw new ConflictException(
            'El estado cambió durante el guardado. Recarga e intenta de nuevo.',
          );
        await tx.offersAuditHistory.create({
          data: {
            revision,
            actor: user.email,
            actorId: user.userId,
            action,
            createdAt: now,
            payload: value,
            summary:
              typeof note === 'function'
                ? note(before, payload)
                : (note ?? summarize(before, payload)),
          },
        });
        return { id: 1 as const, revision, payload, updatedAt: now };
      },
      { maxWait: 5000, timeout: 30000 },
    );
  }
}
