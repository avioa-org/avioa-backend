import {
  group,
  withFloors,
  cards,
  addDay,
  detect,
  since,
  type History,
} from './extraordinary';
import { selectRows, todayAt } from './hunter-selection';
import {
  hunterServiceRate,
  hunterHotelKey,
  czRouteIssue,
} from './hunter-pricing';
import type { PrismaService } from 'src/infrastructure/prisma/prisma.service';
import type { OffersDataProvider } from '../config/offers-data.provider';

export type Item = ReturnType<typeof cards>[number];
export type Feed = {
  day: string;
  latest: string | null;
  samples: number;
  items: Item[];
  observations?: Map<string, Record<string, any>>;
  checkedAt: number;
};
export class ExtraordinaryFeed {
  private pending?: Promise<Feed>;
  private cache?: Feed;
  private signature = '';
  private history: History = new Map();
  constructor(
    private readonly db: PrismaService,
    private readonly data: OffersDataProvider,
  ) {}

  async get(): Promise<Feed> {
    const now = Date.now(),
      day = String(todayAt(now));
    if (
      this.cache &&
      this.cache.day === day &&
      now - this.cache.checkedAt < 90000
    )
      return this.cache;
    if (!this.pending)
      this.pending = this.read(day, now).finally(() => {
        this.pending = undefined;
      });
    return this.pending;
  }

  private async read(day: string, now: number) {
    const captures = this.db.offersHunterCapture;
    const meta = await captures.findMany({
      where: { captureDate: { gte: since(day), lte: day } },
      select: {
        captureDate: true,
        updatedAt: true,
        rates: true,
        snapshotUntilId: true,
      },
      orderBy: { captureDate: 'asc' },
    });
    const latest = meta.at(-1)?.captureDate ?? null;
    const past = meta.filter((x) => x.captureDate < day);
    const result: Feed = {
      day,
      latest,
      samples: past.length,
      items: [],
      checkedAt: now,
    };
    if (latest === day) {
      const hotels = new Map(
        this.data.hotels.map((h) => [hunterHotelKey(h.hotel_id), h] as const),
      );
      const prepare = (rows: Record<string, any>[]) =>
        rows
          .map((r) => {
            const h = hotels.get(hunterHotelKey(r.hotel_code));
            if (!h || czRouteIssue(h, [r])) return null;
            try {
              const priced = hunterServiceRate(h, r);
              const s = priced.serviceBreakdown;
              return {
                ...r,
                transfer: s.transferStatus === 'INCLUIDO' ? 'with' : 'without',
                fixedServices: s.medicalTotal + (s.transferAmount ?? 0),
                taxPercent: s.flightTAPercent,
                commercial: priced.precio_paquete_persona,
              };
            } catch {
              return null;
            }
          })
          .filter(Boolean) as Record<string, any>[];
      const price = (r: Record<string, any>) => r.commercial;
      const signature = JSON.stringify(past);
      if (signature !== this.signature) {
        const next: History = new Map();
        for (const d of past) {
          // Read one day at a time. Don't hold a transaction during scoring.
          const row = await captures.findUniqueOrThrow({
            where: { captureDate: d.captureDate },
            select: { payload: true, updatedAt: true },
          });
          if (+row.updatedAt !== +d.updatedAt)
            throw Error('Captura en actualización');
          addDay(next, d.captureDate, prepare(JSON.parse(row.payload)), price);
          await new Promise<void>((resolve) => setImmediate(resolve));
        }
        this.history = next;
        this.signature = signature;
      }
      const current = await captures.findUniqueOrThrow({
        where: { captureDate: day },
        select: { payload: true },
      });
      const rows = prepare(
        selectRows(JSON.parse(current.payload), { now }).current,
      );
      result.observations = new Map();
      for (const row of rows) {
        const k = group(row);
        if (!k || String(row.fecha_consulta).slice(0, 10) !== day) continue;
        const id = JSON.stringify([k, row.ida, row.regreso]);
        if ((result.observations.get(id)?.id ?? 0) < row.id)
          result.observations.set(id, row);
      }
      result.items = withFloors(
        cards(detect(this.history, day, rows, price, 15)),
        this.history,
        day,
      );
    }
    this.cache = result;
    return result;
  }
}
