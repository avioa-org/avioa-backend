import {
  ForbiddenException,
  Injectable,
  ConflictException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from 'src/infrastructure/prisma/prisma.service';
import type { ICurrentUser } from 'src/common/decorator/current-user.decorator';
import { OffersPolicyService } from '../authorization/offers-policy.service';
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
@Injectable()
export class OffersBackupService {
  private readonly policy = new OffersPolicyService();
  constructor(private readonly prisma: PrismaService) {}
  async *exportFull(user: ICurrentUser): AsyncGenerator<string> {
    this.policy.assertRead(user);
    if (!this.policy.isApprover(user))
      throw new ForbiddenException('Se requiere el responsable de aprobación.');
    const head = await this.prisma.$transaction(
      async (tx) => {
        const state = await tx.offersWorkspaceState.findUnique({
          where: { id: 1 },
        });
        if (!state)
          throw new ConflictException('El espacio no está inicializado.');
        const roles = await tx.offersLegacyRole.findMany({
          orderBy: { userId: 'asc' },
        });
        const count = await tx.offersAuditHistory.count({
          where: { revision: { lte: state.revision } },
        });
        return { state, roles, count };
      },
      { isolationLevel: 'RepeatableRead', timeout: 30000 },
    );
    const cut = head.state.revision,
      hashes: string[] = [];
    const line = (record: any) => JSON.stringify(record) + '\n';
    const record = (kind: string, row: any) => {
      const digest = hash(JSON.stringify(row));
      hashes.push(digest);
      return line({ kind, row, sha256: digest });
    };
    yield line({
      kind: 'manifest',
      format: 'avioa-offers-migration-v1',
      projectId: 'appgprj_6af3930fbe6481919226e5d7e811f4cd',
      exportedAt: new Date().toISOString(),
      revision: cut,
      expectedHistory: head.count,
      expectedRoles: head.roles.length,
    });
    yield record('state', {
      id: 1,
      revision: cut,
      payload: head.state.payload,
      updated_at: head.state.updatedAt,
    });
    for (const role of head.roles)
      yield record('role', { user_id: role.userId, role: role.role });
    let cursor = 0,
      count = 0;
    for (;;) {
      const row = await this.prisma.offersAuditHistory.findFirst({
        where: { revision: { gt: cursor, lte: cut } },
        orderBy: { revision: 'asc' },
      });
      if (!row) break;
      yield record('history', {
        revision: row.revision,
        actor: row.actor,
        actor_id: row.actorId,
        action: row.action,
        created_at: row.createdAt,
        payload: row.payload,
        summary: row.summary,
      });
      count++;
      cursor = row.revision;
    }
    if (count !== head.count)
      throw new ConflictException(
        'El historial cambió durante la exportación; descarta la descarga incompleta.',
      );
    yield line({
      kind: 'complete',
      revision: cut,
      history: count,
      roles: head.roles.length,
      sha256: hash(hashes.join('\n')),
    });
  }
}
