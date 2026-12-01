import { Injectable } from '@nestjs/common';
import { join } from 'node:path';
import { PrismaService } from 'src/infrastructure/prisma/prisma.service';
import { HunterSyncService as NativeHunterSyncService } from '../../modules/offers-manager/catalog/hunter-sync.service';
const core = require(join(__dirname, 'hunter-sync.cjs'));
const runtime = require(join(__dirname, '..', 'offers-runtime', 'runtime.cjs'));

/** Compatibility rendering only. No timer, bootstrap trigger or independent running state. */
@Injectable()
export class HunterSyncService {
  constructor(private readonly prisma: PrismaService, private readonly native: NativeHunterSyncService) {}
  trigger(full = false) { return this.native.trigger(full); }
  status(client?: Pick<PrismaService, 'offersHunterSyncState' | 'offersHunterCapture'>) { return this.native.status(client); }
  async html(html: string) {
    return this.prisma.$transaction(
      async (client) => {
        const meta = runtime.hunterSeedMetadata;
        const captures = await client.offersHunterCapture.findMany({
          select: { captureDate: true, rates: true },
          orderBy: { captureDate: 'asc' },
        });
        if (!captures.length)
          return core.renderHtml(
            html,
            runtime.getHunterSeed(),
            meta,
            await this.status(client),
          );
        const dates = captures
          .filter((c) => core.withinWindow(c.captureDate))
          .map((c) => c.captureDate);
        const current = await client.offersHunterCapture.findMany({
          where: { captureDate: { in: dates } },
          select: { payload: true },
        });
        const rows = current.flatMap((c) => JSON.parse(c.payload));
        const metadata = {
          ...meta,
          id: 'cazador-api-postgres',
          file: 'API privada del cazador',
          firstCaptureDate: captures[0].captureDate,
          captureDate: captures.at(-1)!.captureDate,
          rates: captures.reduce((n, c) => n + c.rates, 0),
          snapshots: captures.map((c) => ({
            captureDate: c.captureDate,
            rates: c.rates,
            file: 'API privada',
            dataFile: '',
          })),
        };
        return core.renderHtml(html, rows, metadata, await this.status(client));
      },
      { isolationLevel: 'RepeatableRead', timeout: 30000 },
    );
  }
}
