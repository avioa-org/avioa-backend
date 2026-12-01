import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from 'src/infrastructure/prisma/prisma.service';
import { OffersDataProvider } from '../offers-manager/config/offers-data.provider';
import * as core from './domain/query-engine';
import { readHotelPolicies } from './domain/hotel-policies';
@Injectable()
export class OffersQueryService {
  constructor(private readonly prisma: PrismaService, private readonly data: OffersDataProvider) {}
  async model() {
    const now = Date.now(), since = new Date(now - 72 * 3600000).toISOString().slice(0, 10);
    const data = await this.prisma.$transaction(async tx => {
      const workspace = await tx.offersWorkspaceState.findUnique({ where: { id: 1 } });
      const captures = await tx.offersHunterCapture.findMany({ where: { captureDate: { gte: since } }, orderBy: { captureDate: 'asc' } });
      const sync = await tx.offersHunterSyncState.findUnique({ where: { id: 1 }, select: { lastSuccessAt: true } });
      return { workspace, captures, sync };
    }, { isolationLevel: 'RepeatableRead', maxWait: 5000, timeout: 15000 });
    if (!data.workspace) throw new ServiceUnavailableException('Importa primero las ofertas del portal.');
    return core.build({ payload: JSON.parse(data.workspace.payload), rows: data.captures.flatMap(c => JSON.parse(c.payload)), config: this.data.commercialSettings(), revision: data.workspace.revision, sync: data.sync, now: Date.now() });
  }
  hotelPolicies(id: string, query: Record<string, unknown>) { return readHotelPolicies({ id, query, hotels: this.data.commercialSettings().hotels }); }
  async search(query: Record<string, unknown>) { core.validate(query); return core.query(await this.model(), query); }
  async detail(id: string, query: Record<string, unknown>, section = 'detalle') { core.validate(query); return core.detail(await this.model(), id, query, section); }
  async context(query: Record<string, unknown>, kind = 'contexto') { core.validate(query); return core.context(await this.model(), query, kind); }
}
