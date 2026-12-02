import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PrismaService } from 'src/infrastructure/prisma/prisma.service';
import { OffersDataProvider } from '../config/offers-data.provider';
import { parseConfig, synchronize } from './hunter-sync-core';
@Injectable()
export class HunterSyncService implements OnApplicationBootstrap {
  private readonly logger = new Logger(HunterSyncService.name);
  private running = false;
  private readonly config: any;
  private readonly configurationError: string | null;
  constructor(
    private readonly prisma: PrismaService,
    private readonly data: OffersDataProvider,
  ) {
    try {
      this.config = parseConfig(process.env);
      this.configurationError = null;
    } catch {
      this.config = { enabled: false };
      this.configurationError =
        'Configuración del conector incompleta o inválida.';
    }
  }
  onApplicationBootstrap() {
    if (this.config.enabled) this.trigger(true);
  }
  @Interval(15 * 60 * 1000)
  scheduledSync() {
    if (this.config.enabled) this.trigger(false);
  }
  trigger(full = false) {
    if (!this.config.enabled)
      return {
        accepted: false,
        disabled: true,
        error: this.configurationError,
      };
    if (this.running) return { accepted: false, running: true };
    this.running = true;
    void synchronize({
      prisma: this.prisma,
      config: this.config,
      seed: this.data.seed,
      ids: this.data.hotelIds,
      full,
    })
      .then((r: any) => {
        if (!r.busy)
          this.logger.log(
            `Sincronización del cazador completada: ${r.totalRates} tarifas conservadas.`,
          );
      })
      .catch(() =>
        this.logger.warn(
          'No se completó la sincronización del cazador; se conservó el catálogo anterior.',
        ),
      )
      .finally(() => {
        this.running = false;
      });
    return { accepted: true, running: true };
  }
  async status(
    client?: Pick<
      PrismaService,
      'offersHunterSyncState' | 'offersHunterCapture'
    >,
  ): Promise<any> {
    if (!client)
      return this.prisma.$transaction((tx) => this.status(tx), {
        isolationLevel: 'RepeatableRead',
        timeout: 30000,
      });
    const state = await client.offersHunterSyncState.findUnique({
      where: { id: 1 },
    });
    const captures = await client.offersHunterCapture.findMany({
      select: { captureDate: true, rates: true, updatedAt: true },
      orderBy: { captureDate: 'desc' },
    });
    return {
      enabled: !!this.config.enabled,
      running: this.running,
      configurationError: this.configurationError,
      lastSuccessAt: state?.lastSuccessAt ?? null,
      lastError: state?.lastError ?? null,
      totalRates: state?.totalRates ?? 0,
      captures: captures.map((c) => ({
        date: c.captureDate,
        rates: c.rates,
        updatedAt: c.updatedAt,
      })),
    };
  }
}
