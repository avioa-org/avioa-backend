import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from 'src/infrastructure/prisma/prisma.service';
import { OffersDataProvider } from '../offers-manager/config/offers-data.provider';
import * as core from './domain/query-engine';
import { readHotelPolicies } from './domain/hotel-policies';
import { ModelEntry, modelVersion, modelDeadline } from './offers-model-cache';

@Injectable()
export class OffersQueryService {
  private readonly logger = new Logger('OffersQueryPerformance');
  private cached: ModelEntry | null = null;
  private inFlight: Promise<any> | null = null;

  constructor(private readonly prisma: PrismaService, private readonly data: OffersDataProvider) {}

  async model() {
    // Concurrent search/detail/message requests share one version check or rebuild.
    if (this.inFlight) return this.inFlight;
    const pending = this.readModel();
    this.inFlight = pending;
    try {
      return await pending;
    } finally {
      if (this.inFlight === pending) this.inFlight = null;
    }
  }

  private async readModel(): Promise<any> {
    const started = Date.now();
    let phase = 'settings';
    let metadataMs = 0;
    let payloadMs = 0;
    let transactionStartMs = 0;
    try {
      const config = this.data.commercialSettings();
      const since = new Date(started - 72 * 3_600_000).toISOString().slice(0, 10);
      phase = 'transaction_start';
      const transactionRequested = Date.now();
      const source = await this.prisma.$transaction(async tx => {
        transactionStartMs = Date.now() - transactionRequested;
        phase = 'metadata';
        const metadataStarted = Date.now();
        const workspace = await tx.offersWorkspaceState.findUnique({
          where: { id: 1 }, select: { revision: true, updatedAt: true },
        });
        if (!workspace) throw new ServiceUnavailableException('Importa primero las ofertas del portal.');
        const captures = await tx.offersHunterCapture.findMany({
          where: { captureDate: { gte: since } }, orderBy: { captureDate: 'asc' },
          select: { captureDate: true, updatedAt: true, rates: true, sourceCount: true, snapshotUntilId: true },
        });
        const sync = await tx.offersHunterSyncState.findUnique({
          where: { id: 1 }, select: { lastSuccessAt: true, lastFullAt: true, lastWatermark: true, totalRates: true },
        });
        const key = modelVersion(workspace, captures, sync, config);
        metadataMs = Date.now() - metadataStarted;
        const existing = this.cached;
        if (existing && existing.key === key && Date.now() < existing.expiresAt) {
          return { existing };
        }
        // Metadata and payloads share one snapshot. Build work runs after commit.
        phase = 'payload';
        const payloadStarted = Date.now();
        const saved = await tx.offersWorkspaceState.findUnique({
          where: { id: 1 }, select: { payload: true },
        });
        const rawCaptures = await tx.offersHunterCapture.findMany({
          where: { captureDate: { gte: since } }, orderBy: { captureDate: 'asc' },
          select: { payload: true },
        });
        payloadMs = Date.now() - payloadStarted;
        if (!saved) throw new ServiceUnavailableException('Importa primero las ofertas del portal.');
        return { raw: { key, revision: workspace.revision, saved, captures: rawCaptures, sync } };
      }, { isolationLevel: 'RepeatableRead', maxWait: 5000, timeout: 15000 });

      if (source.existing) {
        // Commit may have crossed a freshness boundary; do not expose stale tariffs.
        if (Date.now() >= source.existing.expiresAt) return this.readModel();
        const now = Date.now();
        if (now - started > 1000) this.measure({ outcome: 'hit', total_ms: now - started,
          transaction_start_ms: transactionStartMs, metadata_ms: metadataMs });
        return { ...source.existing.model, now };
      }
      const raw = source.raw!;
      phase = 'parse';
      const parseStarted = Date.now();
      const payload = JSON.parse(raw.saved.payload);
      const rows = raw.captures.flatMap(c => JSON.parse(c.payload));
      const parseMs = Date.now() - parseStarted;
      phase = 'build';
      const buildStarted = Date.now();
      let builtAt = buildStarted;
      let model = core.build({ payload, rows, config, revision: raw.revision, sync: { lastSuccessAt: raw.sync?.lastSuccessAt ?? null }, now: builtAt });
      let expiresAt = modelDeadline(model, builtAt, rows);
      if (Date.now() >= expiresAt) {
        // A cold build can cross an expiry; reuse its source snapshot at the new time.
        builtAt = Date.now();
        model = core.build({ payload, rows, config, revision: raw.revision, sync: { lastSuccessAt: raw.sync?.lastSuccessAt ?? null }, now: builtAt });
        expiresAt = modelDeadline(model, builtAt, rows);
      }
      if (Date.now() >= expiresAt) throw new ServiceUnavailableException('No se pudo actualizar el catálogo a tiempo. Intenta de nuevo.');
      this.cached = { key: raw.key, model, builtAt, expiresAt };
      this.measure({ outcome: 'miss', total_ms: Date.now() - started, metadata_ms: metadataMs,
        transaction_start_ms: transactionStartMs, payload_ms: payloadMs, parse_ms: parseMs, build_ms: Date.now() - buildStarted,
        rates: rows.length, groups: model.groups.length });
      return { ...model, now: Date.now() };
    } catch (error) {
      const code = typeof (error as any)?.code === 'string' && /^(P\d{4}|ETIMEDOUT|ECONNRESET|ECONNREFUSED)$/.test((error as any).code)
        ? (error as any).code : 'unclassified';
      // Log technical fields only; never source payloads, queries or raw error messages.
      this.logger.warn(JSON.stringify({ event: 'offers-query-performance', outcome: 'error', phase, error_code: code, total_ms: Date.now() - started }));
      throw error;
    }
  }

  private measure(fields: Record<string, string | number>) {
    this.logger.log(JSON.stringify({ event: 'offers-query-performance', ...fields }));
  }

  hotelPolicies(id: string, query: Record<string, unknown>) { return readHotelPolicies({ id, query, hotels: this.data.commercialSettings().hotels }); }
  async search(query: Record<string, unknown>) { core.validate(query); return core.query(await this.model(), query); }
  async detail(id: string, query: Record<string, unknown>, section = 'detalle') { core.validate(query); return core.detail(await this.model(), id, query, section); }
  async context(query: Record<string, unknown>, kind = 'contexto') { core.validate(query); return core.context(await this.model(), query, kind); }
}
