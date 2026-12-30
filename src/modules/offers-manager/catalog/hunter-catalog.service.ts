import { Interval } from '@nestjs/schedule';
import {
  reportAlert,
  requestCheck,
  activity,
  enabled,
  remember,
  listAlerts,
  setStatus,
} from './alert-store';
import { ExtraordinaryFeed } from './extraordinary-feed';
import { hunterOccupancyMessageIssue } from './hunter-occupancy';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'src/infrastructure/prisma/prisma.service';
import type { ICurrentUser } from 'src/common/decorator/current-user.decorator';
import { OffersDataProvider } from '../config/offers-data.provider';
import { HunterSyncService } from './hunter-sync.service';
import { withinWindow } from './hunter-sync-core';
import { selectRows, norm } from './hunter-selection';
import {
  hunterServiceRate,
  hunterCustomerMessage,
  czRouteIssue,
  hunterHotelKey,
} from './hunter-pricing';
import { buildDerivedOffer } from './hunter-derived-offer';
import { OffersManagerNativeService } from '../offers-manager.native.service';

export interface CatalogFilters {
  search?: string;
  destino?: string;
  origen?: string;
  regimen?: string;
  captura?: string;
  orden?: string;
}
export function compareTariffs(
  a: any,
  b: any,
  order = 'actualizacion',
): number {
  const price =
    Number(a.precio_paquete_persona) - Number(b.precio_paquete_persona);
  const capture = String(a.fecha_consulta || '').localeCompare(
    String(b.fecha_consulta || ''),
  );
  if (order === 'salida' || order === 'salida_desc') {
    const day = (r: any) =>
      /^\d{4}-\d{2}-\d{2}$/.test(String(r.ida || '')) &&
      Number.isFinite(Date.parse(r.ida)) &&
      new Date(r.ida).toISOString().slice(0, 10) === r.ida
        ? r.ida
        : null;
    const da = day(a),
      db = day(b);
    if (!da || !db)
      return (
        Number(!da) - Number(!db) ||
        String(a.id ?? '').localeCompare(String(b.id ?? ''))
      );
    return (
      (order === 'salida' ? da.localeCompare(db) : db.localeCompare(da)) ||
      -capture ||
      price ||
      String(a.id ?? '').localeCompare(String(b.id ?? ''))
    );
  }
  if (order === 'precio')
    return price || -capture || a.ida.localeCompare(b.ida);
  if (order === 'precio_desc')
    return -price || -capture || a.ida.localeCompare(b.ida);
  if (order === 'regimen')
    return (
      String(a.regimen || '').localeCompare(String(b.regimen || ''), 'es') ||
      -capture ||
      price
    );
  if (order === 'actualizacion_asc')
    return capture || price || a.ida.localeCompare(b.ida);
  return (
    -capture ||
    a.ida.localeCompare(b.ida) ||
    String(a.regimen || '').localeCompare(String(b.regimen || ''), 'es') ||
    price
  );
}
@Injectable()
export class HunterCatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly data: OffersDataProvider,
    private readonly sync: HunterSyncService,
    private readonly offers: OffersManagerNativeService,
  ) {}
  private feed?: ExtraordinaryFeed;
  @Interval(300000)
  async captureAlerts() {
    if (!enabled()) return;
    const hhmm = Number(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: 'America/Bogota',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      })
        .format(new Date())
        .replace(':', ''),
    );
    if (hhmm < 730 || hhmm >= 2100) return;
    this.feed ??= new ExtraordinaryFeed(this.prisma, this.data);
    await remember(this.prisma, await this.feed.get());
  }
  verify(user: ICurrentUser, body: Record<string, unknown>) {
    this.offers.policy.assertRead(user);
    return requestCheck(this.prisma, body, String(user.userId));
  }
  activity(user: ICurrentUser, body: Record<string, unknown>) {
    this.offers.policy.assertRead(user);
    return activity(this.prisma, body, String(user.userId));
  }
  report(user: ICurrentUser, body: Record<string, unknown>) {
    this.offers.policy.assertRead(user);
    return reportAlert(this.prisma, body, String(user.userId));
  }
  changeAlert(user: ICurrentUser, body: Record<string, unknown>) {
    this.offers.policy.assertAction(user, 'update');
    return setStatus(this.prisma, body, user.email || String(user.userId));
  }
  async extraordinary(user: ICurrentUser, history = false, badge = false) {
    this.offers.policy.assertRead(user);
    this.feed ??= new ExtraordinaryFeed(this.prisma, this.data);
    return listAlerts(
      this.prisma,
      await this.feed.get(),
      history,
      badge,
      this.offers.policy.session(user).canUpdate,
      user.role === 'ADMIN' ||
        (user.isLeader && this.offers.policy.isApprover(user)),
    );
  }
  async snapshot(user: ICurrentUser, filters: CatalogFilters = {}) {
    this.offers.policy.assertRead(user);
    const now = Date.now();
    return this.prisma.$transaction(
      async (tx) => {
        const captures = await tx.offersHunterCapture.findMany({
          select: { captureDate: true, rates: true },
          orderBy: { captureDate: 'asc' },
        });
        const days = captures
          .filter((c) => withinWindow(c.captureDate, now))
          .map((c) => c.captureDate);
        const current = captures.length
          ? await tx.offersHunterCapture.findMany({
              where: { captureDate: { in: days } },
              select: { payload: true },
            })
          : [];
        const raw = captures.length
          ? current.flatMap((c) => JSON.parse(c.payload))
          : this.data.seed;
        const ranked = selectRows(raw, { now });
        const rows = raw;
        const metadata = captures.length
          ? {
              ...this.data.metadata,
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
            }
          : this.data.metadata;
        const hotels = this.hotelRows(rows, now);
        const visibleHotels = this.filterHotels(hotels, filters);
        return {
          serverEpoch: now,
          hotels,
          visibleHotels,
          rows,
          metadata,
          status: await this.sync.status(tx),
        };
      },
      { isolationLevel: 'RepeatableRead', timeout: 30000 },
    );
  }
  private hotelRows(rows: readonly any[], now: number): any[] {
    const hotels = this.data.hotels.map((h) => ({
      ...h,
      hotel_id: hunterHotelKey(h.hotel_id),
    }));
    for (const row of rows)
      if (!hotels.some((h) => h.hotel_id === hunterHotelKey(row.hotel_code)))
        hotels.push({
          hotel_id: hunterHotelKey(row.hotel_code),
          nombre: row.hotel_name || row.hotel_code,
          destino: row.destino_hotel || row.destino_vuelo,
          ficha_pendiente: true,
        } as any);
    return hotels.map((h) => {
      const grouped = rows.filter(
        (r) => hunterHotelKey(r.hotel_code) === h.hotel_id,
      );
      const withPrices = selectRows(grouped, { now }).all.map((r: any) =>
        hunterServiceRate(h, r),
      );
      return {
        ...h,
        v2Paquetes: grouped,
        historicos: grouped.length,
        catalogRows: withPrices,
      };
    });
  }
  /** Native data equivalent of ecFilterHotels + effective scoped/date ordering; no DOM. */
  filterHotels(hotels: any[], filters: CatalogFilters): any[] {
    const s = filters,
      search = norm(s.search ?? '')
        .split(' ')
        .filter(Boolean);
    const active = (h: any) => this.scoped(h, s);
    const out = hotels.filter((h) => {
      if (!active(h).length) return false;
      if (s.destino && s.destino !== 'TODOS' && h.destino !== s.destino)
        return false;
      if (
        s.origen &&
        s.origen !== 'TODOS' &&
        !h.v2Paquetes.some((p: any) => p.origen === s.origen)
      )
        return false;
      const words = norm([h.nombre, h.destino, h.hotel_id].join(' ')).split(
        ' ',
      );
      if (
        !search.every((q) => words.some((word: string) => word.startsWith(q)))
      )
        return false;
      if (
        ((s.regimen && s.regimen !== 'TODOS') ||
          (s.captura && s.captura !== 'TODAS')) &&
        !active(h).length
      )
        return false;
      return true;
    });
    const min = (h: any) =>
      Math.min(
        ...active(h).map((r: any) => Number(r.precio_paquete_persona)),
        Infinity,
      );
    const name = (a: any, b: any) =>
      String(a.nombre).localeCompare(String(b.nombre), 'es');
    const date = (h: any) =>
      active(h)
        .map((r: any) => r.ida)
        .filter(Boolean)
        .sort();
    if (s.orden === 'precio') out.sort((a, b) => min(a) - min(b));
    else if (s.orden === 'precio_desc')
      out.sort(
        (a, b) =>
          Number(!Number.isFinite(min(a))) - Number(!Number.isFinite(min(b))) ||
          (Number.isFinite(min(a)) && Number.isFinite(min(b))
            ? min(b) - min(a)
            : 0),
      );
    else if (s.orden === 'actualizacion' || s.orden === 'actualizacion_asc')
      out.sort((a, b) => {
        const aa =
            active(a)
              .map((p: any) => p.fecha_consulta)
              .sort()
              .at(-1) || '',
          bb =
            active(b)
              .map((p: any) => p.fecha_consulta)
              .sort()
              .at(-1) || '';
        return (
          Number(!aa) - Number(!bb) ||
          (s.orden === 'actualizacion'
            ? bb.localeCompare(aa)
            : aa.localeCompare(bb)) ||
          name(a, b)
        );
      });
    else if (s.orden === 'regimen')
      out.sort(
        (a, b) =>
          (
            active(a)
              .map((p: any) => p.regimen)
              .sort()[0] || 'ZZZ'
          ).localeCompare(
            active(b)
              .map((p: any) => p.regimen)
              .sort()[0] || 'ZZZ',
            'es',
          ) || min(a) - min(b),
      );
    else if (s.orden === 'cantidad')
      out.sort((a, b) => b.historicos - a.historicos);
    else out.sort(name);
    if (s.orden === 'salida' || s.orden === 'salida_desc')
      out.sort((a, b) => {
        const aa = date(a),
          bb = date(b),
          da = s.orden === 'salida' ? aa[0] : aa.at(-1),
          db = s.orden === 'salida' ? bb[0] : bb.at(-1);
        return (
          (!da || !db
            ? Number(!da) - Number(!db)
            : s.orden === 'salida'
              ? da.localeCompare(db)
              : db.localeCompare(da)) ||
          name(a, b) ||
          String(a.hotel_id).localeCompare(String(b.hotel_id))
        );
      });
    return out;
  }
  scoped(h: any, s: CatalogFilters) {
    return h.catalogRows
      .filter(
        (r: any) =>
          (s.captura && s.captura !== 'TODAS'
            ? r._avioa_selection.capture === s.captura
            : r._avioa_selection.current) &&
          (!s.origen || s.origen === 'TODOS' || r.origen === s.origen) &&
          (!s.regimen ||
            s.regimen === 'TODOS' ||
            norm(r.regimen) === norm(s.regimen)),
      )
      .filter((r: any) => r._avioa_selection.recommended)
      .sort((a: any, b: any) => compareTariffs(a, b, s.orden));
  }
  async selection(user: ICurrentUser, input: any) {
    this.offers.policy.assertRead(user);
    if (
      typeof input?.hotelId !== 'string' ||
      !Number.isSafeInteger(input.packageId) ||
      input.packageId < 1
    )
      throw new BadRequestException('Indica hotelId y packageId válidos.');
    const snapshot = await this.snapshot(user);
    const hotel = snapshot.hotels.find(
      (h) => String(h.hotel_id) === hunterHotelKey(input.hotelId),
    );
    const row =
      hotel &&
      selectRows(hotel.v2Paquetes, { now: snapshot.serverEpoch }).all.find(
        (r: any) => r.id === input.packageId,
      );
    if (!hotel || !row)
      throw new NotFoundException(
        'Ese paquete no está entre las tarifas comparables de este hotel dentro de las últimas 72 horas.',
      );
    const issue = czRouteIssue(hotel, [row]);
    return {
      hotel,
      raw: row,
      row: hunterServiceRate(hotel, row),
      issue,
      serverEpoch: snapshot.serverEpoch,
    };
  }
  async message(user: ICurrentUser, input: any) {
    const s = await this.selection(user, input);
    const candidates = s.hotel.catalogRows.filter(
      (r: any) =>
        r._avioa_selection.recommended &&
        r._avioa_selection.capture === s.raw._avioa_selection.capture,
    );
    const occupancyIssue = hunterOccupancyMessageIssue(s.row);
    return {
      text: hunterCustomerMessage(s.hotel, s.row, candidates, s.serverEpoch),
      eligible: !s.issue,
      issues: s.issue ? [s.issue] : occupancyIssue ? [occupancyIssue] : [],
    };
  }
  async derivedOffer(user: ICurrentUser, input: any) {
    this.offers.policy.assertRead(user);
    if (
      !Number.isInteger(input?.expectedRevision) ||
      input.expectedRevision < 1
    )
      throw new BadRequestException(
        'expectedRevision debe ser un entero válido.',
      );
    const s = await this.selection(user, input);
    if (s.issue) throw new BadRequestException(s.issue);
    const id = 'CAZ-V2-' + input.packageId,
      current = await this.offers.getSnapshot(user);
    if (current.payload.offers.some((o) => o.id === id))
      return { existing: true, offerId: id, snapshot: current };
    if (current.revision !== input.expectedRevision)
      throw new ConflictException(
        'El estado cambió desde la última lectura. Recarga antes de guardar.',
      );
    const offer = buildDerivedOffer(s.hotel, s.row);
    const saved = await this.offers.saveSnapshot(
      user,
      {
        expectedRevision: input.expectedRevision,
        payload: {
          ...current.payload,
          offers: [offer, ...current.payload.offers],
        },
      },
      'GUARDADO',
    );
    return { existing: false, offerId: id, snapshot: saved };
  }
}
