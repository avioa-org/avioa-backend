import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import * as XLSX from 'xlsx';
import { isDeepStrictEqual } from 'node:util';
import { Prisma } from '../../../generated/prisma/client';
import { Role } from '../../../generated/prisma/enums';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { actionInput, Actor, Upload } from './contracts';
import {
  extractFlights,
  TravelCompositorClient,
} from './travel-compositor.client';
import { GoogleSheetClient } from './google-sheet.client';
import { parseOffersCsv } from './domain/csv';
import {
  adjustDriveInventory,
  afterCutover,
  driveInventorySignature,
  parseDriveBlocks,
  preserveRemainingDrive,
} from './domain/flight-blocking-drive';
import {
  Block,
  BlockData,
  FlightSource,
  flightSignature,
  summarizeBlocks,
} from './domain/flight-blockings';
import {
  attachSplits,
  splitContext,
  splitKey,
  validateSplits,
} from './domain/flight-splits';
import { attachFlightReviews } from './domain/flight-reviews';
import { attachFlightArrival } from './domain/flight-inbox';
import { routeIssues } from './domain/block-route';

type Tx = Prisma.TransactionClient;
const SHEET = '1NEyuaFSPM0gymMETM_fxMHI8VWDIVoRmvPT73tdOpWU';
const iso = (date: Date | null) => date?.toISOString() ?? null;
const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(
    new Date(),
  );
const json = (data: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(data)) as Prisma.InputJsonValue;

@Injectable()
export class FlightBlockingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tc: TravelCompositorClient,
    private readonly google: GoogleSheetClient,
  ) {}

  private async transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(170113, 8041);`;
        return fn(tx);
      },
      { maxWait: 15000, timeout: 120000 },
    );
  }

  private async sheet() {
    const checkedAt = new Date().toISOString();
    const url = new URL(
      `https://docs.google.com/spreadsheets/d/${SHEET}/export`,
    );
    url.searchParams.set('format', 'csv');
    url.searchParams.set('gid', '985693555');
    url.searchParams.set('range', 'A1:V981');
    let response: Response;
    try {
      response = await fetch(url, {
        cache: 'no-store',
        signal: AbortSignal.timeout(25000),
      });
    } catch {
      throw new ServiceUnavailableException(
        'No se pudo descargar el Sheet de bloqueos.',
      );
    }
    if (response.status === 401 || response.status === 403) {
      return {
        checkedAt,
        blocks: parseDriveBlocks(
          await this.google.readAuthenticated(985693555, 'A1:V981'),
          checkedAt,
        ),
      };
    }
    if (!response.ok)
      throw new ServiceUnavailableException(
        `Google Sheets respondió HTTP ${response.status}.`,
      );
    const reader = response.body?.getReader();
    if (!reader)
      throw new ServiceUnavailableException('Google no devolvió contenido.');
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > 2_000_000)
          throw new ServiceUnavailableException('El CSV excede 2 MB.');
        chunks.push(part.value);
      }
    } finally {
      await reader.cancel();
    }
    const text = Buffer.concat(chunks).toString('utf8');
    if (/^\s*</.test(text))
      return {
        checkedAt,
        blocks: parseDriveBlocks(
          await this.google.readAuthenticated(985693555, 'A1:V981'),
          checkedAt,
        ),
      };
    try {
      return {
        checkedAt,
        blocks: parseDriveBlocks(parseOffersCsv(text), checkedAt),
      };
    } catch {
      throw new ServiceUnavailableException(
        'No se pudo interpretar BLOQUEOS JET SMART. Comprueba permisos y estructura del Sheet.',
      );
    }
  }

  private async event(
    tx: Tx,
    action: string,
    data: unknown,
    by: string,
    blockId: string | null = null,
    serviceId: string | null = null,
  ) {
    return tx.flightBlockingEvent.create({
      data: { action, data: json(data), by, blockId, serviceId },
    });
  }

  private async snapshot(tx: Tx) {
    const [saved, sourceRows, links, splitRows, reviews, files, events, sync] =
      await Promise.all([
        tx.flightBlocking.findMany({ orderBy: { id: 'asc' } }),
        tx.flightBlockingService.findMany({ orderBy: { id: 'asc' } }),
        tx.flightBlockingLink.findMany(),
        tx.flightBlockingSplit.findMany({ orderBy: { key: 'asc' } }),
        tx.flightBlockingReview.findMany({ orderBy: { key: 'asc' } }),
        tx.flightBlockingAttachment.findMany({
          select: {
            id: true,
            blockId: true,
            kind: true,
            name: true,
            by: true,
            at: true,
          },
          orderBy: { at: 'desc' },
        }),
        tx.flightBlockingEvent.findMany({
          orderBy: [{ at: 'desc' }, { id: 'desc' }],
          take: 250,
        }),
        tx.flightBlockingSync.findUnique({ where: { id: 1 } }),
      ]);
    const blocks: Block[] = saved
      .filter((b) => !b.deletedAt)
      .map((b) => ({
        id: b.id,
        code: b.code,
        title: b.title,
        departDate: b.departDate,
        returnDate: b.returnDate,
        departTime: b.departTime,
        returnTime: b.returnTime,
        origin: b.origin,
        destination: b.destination,
        flight: b.flight,
        capacity: b.capacity,
        notes: b.notes,
        aliases: b.aliases,
        revision: b.revision,
        ...(b.source === 'manual' ? { source: 'manual' as const } : {}),
        ...(b.drive
          ? { drive: b.drive as unknown as NonNullable<BlockData['drive']> }
          : {}),
        paidAt: iso(b.paidAt),
        paidBy: b.paidBy,
        namesAt: iso(b.namesAt),
        namesBy: b.namesBy,
        namesSignature: b.namesSignature,
      }));
    const sources = sourceRows.map((row) => ({
      ...(row.data as unknown as FlightSource),
      ...(row.deletedAt ? { deletedAt: row.deletedAt.toISOString() } : {}),
    }));
    const summary = summarizeBlocks(blocks, sources, links, today());
    const dbg = summary.blocks.find((b) => b.code === 'E873VM');
    if (dbg) {
      console.log(
        '[DBG E873VM]',
        JSON.stringify(
          {
            code: dbg.code,
            capacity: dbg.capacity,
            sold: dbg.sold,
            netSold: dbg.netSold,
            available: dbg.available,
            unresolved: dbg.unresolved,
            inventoryUnresolved: dbg.inventoryUnresolved,
            members: dbg.members?.map((m: any) => ({
              id: m.id,
              avi: m.avi,
              blockId: m.blockId,
              seats: m.seats,
              reason: m.reason,
              confirmed: m.confirmed,
              cancelled: m.cancelled,
              deletedAt: m.deletedAt,
              status: m.status,
              sourceSignature: m.sourceSignature,
            })),
          },
          null,
          2,
        ),
      );
    }
    const splitServices = attachSplits(
      summary.services,
      splitRows.map((row) => ({
        serviceId: row.key,
        data: JSON.stringify({
          splits: row.splits,
          signature: row.signature,
          revision: row.revision,
        }),
        by: row.by,
        at: row.at.toISOString(),
      })),
    );
    for (const block of summary.blocks) {
      const parts = splitServices.filter(
        (s) => s.blockId === block.id && s.splitRevision && !s.cancelled,
      );
      if (parts.length) {
        block.signature = JSON.stringify([
          block.signature,
          parts.map((s) => [s.id, s.splitRevision, s.splitStale]),
        ]);
        block.namesComplete =
          !!block.namesAt &&
          block.namesSignature === block.signature &&
          block.unresolved === 0 &&
          !parts.some((s) => s.splitStale);
        block.namesAlert = !block.namesComplete && block.namesDue <= today();
      }
    }
    summary.alerts = summary.blocks.flatMap((b) => [
      ...(b.paymentAlert
        ? [{ blockId: b.id, kind: 'payment', due: b.paymentDue }]
        : []),
      ...(b.namesAlert
        ? [{ blockId: b.id, kind: 'names', due: b.namesDue }]
        : []),
    ]);
    const integrationAt =
      sync?.integrationAt.toISOString() ?? new Date().toISOString();
    const services = attachFlightArrival(
      attachFlightReviews(
        splitServices,
        reviews.map((row) => ({
          serviceId: row.key,
          data: JSON.stringify({ signature: row.signature }),
          by: row.by,
          at: row.at.toISOString(),
        })),
      ),
      integrationAt,
    );
    return {
      ...summary,
      services,
      integrationAt,
      today: today(),
      references: [],
      edit: true,
      admin: true,
      drive: {
        source: 'BLOQUEOS JET SMART',
        checkedAt: iso(sync?.sheetCheckedAt ?? null) ?? '',
        error: sync?.error ?? null,
      },
      files: files.map((f) => ({ ...f, at: f.at.toISOString() })),
      events: await Promise.all(
        events.map(async (e) => {
          const user = await tx.user.findUnique({
            where: { userId: e.by },
            select: { name: true },
          });

          return {
            ...e,
            by: user?.name || e.by,
            data: JSON.stringify(e.data),
            at: e.at.toISOString(),
          };
        }),
      ),
      sync: {
        configured: !!(
          process.env.TC_API_USERNAME &&
          process.env.TC_API_PASSWORD &&
          process.env.TC_API_MICROSITE
        ),
        lastSuccess: iso(sync?.lastSuccess ?? null),
        pending: false,
        error: sync?.error ?? null,
      },
    };
  }

  private async persistAlerts(tx: Tx) {
    const board = await this.snapshot(tx);
    const old = await tx.flightBlockingAlert.findMany();
    const live = new Set(board.blocks.map((b) => b.id));
    for (const row of old)
      if (!live.has(row.blockId) && row.active)
        await tx.flightBlockingAlert.update({
          where: { id: row.id },
          data: { active: false, resolvedAt: new Date() },
        });
    for (const block of board.blocks)
      for (const kind of ['payment', 'names'] as const) {
        const active =
          kind === 'payment' ? block.paymentAlert : block.namesAlert;
        const due = kind === 'payment' ? block.paymentDue : block.namesDue;
        const previous = old.find(
          (row) => row.blockId === block.id && row.kind === kind,
        );
        const resolvedAt = active ? null : (previous?.resolvedAt ?? new Date());
        await tx.flightBlockingAlert.upsert({
          where: { blockId_kind: { blockId: block.id, kind } },
          create: { blockId: block.id, kind, due, active, resolvedAt },
          update: { due, active, resolvedAt },
        });
      }
    return board;
  }

  async getBoard(actor: Actor) {
    try {
      const board = await this.prisma.$transaction(async (tx) => {
        return this.snapshot(tx);
      });

      console.log(
        `[DIAGNÓSTICO] Servicios (reservas) en BD: ${board.services.length}`,
      );
      console.log(`[DIAGNÓSTICO] Bloqueos en BD: ${board.blocks.length}`);
      console.log(`[DIAGNÓSTICO] Alertas generadas: ${board.alerts.length}`);

      const canViewZeroAvailability =
        actor.permissions.includes('flight-blockings:view-zero') ||
        (actor.userId
          ? await this.canViewZeroAvailability(actor.userId)
          : false);
      const visibleBoard = {
        ...board,
        blocks: board.blocks.filter(
          (block) => canViewZeroAvailability || block.available !== 0,
        ),
      };

      return actor.permissions.includes('flight-blockings:admin')
        ? visibleBoard
        : this.publicBoard(visibleBoard);
    } catch (error: any) {
      console.error('Error obteniendo el tablero:', error);
      throw new ServiceUnavailableException(
        'Error al cargar los datos del tablero.',
      );
    }
  }

  private async canViewZeroAvailability(userId: string) {
    const [user, permission] = await Promise.all([
      this.prisma.user.findUnique({
        where: { userId },
        select: { role: true },
      }),
      this.prisma.modulePermission.findFirst({
        where: {
          userId,
          module: 'FLIGHT_BLOCKING_NOTES',
          canAccess: true,
        },
        select: { actions: true },
      }),
    ]);
    return (
      user?.role === Role.ADMIN ||
      (!!permission &&
        (permission.actions.length === 0 ||
          permission.actions.includes('update')))
    );
  }

  private publicBoard(
    board: Awaited<ReturnType<FlightBlockingsService['snapshot']>>,
  ) {
    return {
      today: board.today,
      edit: false,
      admin: false,
      services: [],
      unmatched: [],
      references: [],
      alerts: [],
      files: [],
      events: [],
      drive: {
        source: 'Inventario de bloqueos',
        checkedAt: board.drive.checkedAt,
        error: null,
      },
      sync: board.sync,
      blocks: board.blocks.map((b) => ({
        id: b.id,
        code: b.code,
        title: b.title,
        departDate: b.departDate,
        returnDate: b.returnDate,
        departTime: b.departTime,
        returnTime: b.returnTime,
        origin: b.origin,
        destination: b.destination,
        flight: b.flight,
        capacity: b.capacity,
        sold: b.sold,
        netSold: b.netSold,
        available: b.available,
        oversold: b.oversold,
        ...(b.drive
          ? {
              drive: {
                available: b.drive.available,
                price: b.drive.price,
                inventoryMode: b.drive.inventoryMode,
              },
            }
          : {}),
        notes: '',
        aliases: [],
        inventoryUnresolved: b.available === null ? 1 : 0,
      })),
    };
  }

  async handleAction(input: unknown, actor: Actor) {
    const parsed = actionInput.safeParse(input);
    if (!parsed.success)
      throw new BadRequestException({
        error: 'Acción inválida.',
        details: parsed.error.flatten(),
      });
    const p = parsed.data,
      by = actor.email;
    return this.transaction(async (tx) => {
      const board = await this.snapshot(tx);
      const requireBlock = (id: string, revision?: number) => {
        const b = board.blocks.find((b) => b.id === id);
        if (!b || (revision !== undefined && b.revision !== revision))
          throw new ConflictException(
            'El bloqueo cambió o no existe. Actualiza antes de guardar.',
          );
        return b;
      };
      if (p.action === 'updateBlockNotes') {
        const block = requireBlock(p.blockId);
        await tx.flightBlocking.update({
          where: { id: block.id },
          data: { notes: p.notes.trim(), updatedBy: by },
        });
        await this.event(
          tx,
          'update_block_notes',
          { notes: p.notes.trim() },
          by,
          block.id,
        );
      } else if (p.action === 'saveBlock' || p.action === 'importBlocks') {
        const rows = p.action === 'saveBlock' ? [p.data] : p.rows;
        const seen = new Set<string>();
        for (const row of rows) {
          const key = row.code + '|' + row.departDate;
          if (seen.has(key))
            throw new ConflictException('Bloqueo duplicado en el archivo.');
          seen.add(key);
        }
        for (const row of rows) {
          const id = p.action === 'saveBlock' ? p.id : undefined;

          if (p.action === 'saveBlock' && id) {
            if (p.revision === undefined) {
              throw new ConflictException(
                'Actualiza el bloqueo antes de guardar.',
              );
            }
            requireBlock(id, p.revision);
          }

          const duplicate = await tx.flightBlocking.findUnique({
            where: {
              code_departDate: { code: row.code, departDate: row.departDate },
            },
          });

          if (duplicate && duplicate.id !== id) {
            if (duplicate.deletedAt) {
              if (id) {
                await tx.flightBlocking.update({
                  where: { id },
                  data: { deletedAt: new Date(), updatedBy: by },
                });
              }
              const incomingDrive = row.drive ?? duplicate.drive;
              const restoredDrive =
                preserveRemainingDrive(duplicate.drive, incomingDrive) ??
                (incomingDrive &&
                typeof incomingDrive === 'object' &&
                !Array.isArray(incomingDrive)
                  ? {
                      ...incomingDrive,
                      available: row.capacity,
                      inventoryMode: 'total',
                    }
                  : undefined);
              const restored = await tx.flightBlocking.update({
                where: { id: duplicate.id },
                data: {
                  ...row,
                  ...(restoredDrive ? { drive: json(restoredDrive) } : {}),
                  deletedAt: null,
                  updatedBy: by,
                  revision: { increment: 1 },
                },
              });
              await this.event(
                tx,
                'restore_block',
                {
                  data: row,
                  before: {
                    capacity: duplicate.capacity,
                    drive: duplicate.drive,
                  },
                  after: {
                    capacity: restored.capacity,
                    drive: restored.drive,
                  },
                  paymentReopened: false,
                  namesReopened: false,
                },
                by,
                duplicate.id,
              );
              continue;
            } else {
              throw new ConflictException(
                `Ya existe un bloqueo activo con código "${row.code}" en la fecha ${row.departDate}.`,
              );
            }
          }

          const existingRecord = id
            ? await tx.flightBlocking.findUnique({ where: { id } })
            : null;

          if (existingRecord) {
            const departureChanged =
              existingRecord?.departDate !== row.departDate;
            const capacityChanged = existingRecord?.capacity !== row.capacity;
            const reopenPayment = departureChanged;
            const reopenNames = departureChanged || capacityChanged;

            const existingDrive = existingRecord.drive;
            const incomingDrive = row.drive ?? existingDrive;

            const updatedDrive =
              preserveRemainingDrive(existingDrive, incomingDrive) ??
              ((capacityChanged || !existingDrive) &&
              row.capacity !== null &&
              row.capacity !== undefined &&
              incomingDrive &&
              typeof incomingDrive === 'object' &&
              !Array.isArray(incomingDrive)
                ? {
                    ...incomingDrive,
                    inventoryMode: 'total',
                  }
                : existingDrive &&
                    typeof existingDrive === 'object' &&
                    !Array.isArray(existingDrive) &&
                    existingDrive.inventoryMode === 'total' &&
                    incomingDrive &&
                    typeof incomingDrive === 'object' &&
                    !Array.isArray(incomingDrive)
                  ? {
                      ...incomingDrive,
                      inventoryMode: 'total',
                    }
                  : incomingDrive);

            await tx.flightBlocking.update({
              where: { id: existingRecord.id },
              data: {
                ...row,
                source: 'manual',
                drive: updatedDrive ? json(updatedDrive) : undefined,
                updatedBy: by,
                deletedAt: null,
                revision: { increment: 1 },

                ...(reopenPayment
                  ? {
                      paidAt: null,
                      paidBy: null,
                      // namesAt: null,
                      // namesBy: null,
                      // namesSignature: null,
                    }
                  : {}),
                ...(reopenNames
                  ? {
                      namesAt: null,
                      namesBy: null,
                      namesSignature: null,
                    }
                  : {}),
              },
            });
            await this.event(
              tx,
              'edit_block',
              {
                data: row,
                reopened: existingRecord.departDate !== row.departDate,
                paymentReopened: reopenPayment,
                namesReopened: reopenNames,
              },
              by,
              existingRecord.id,
            );
          } else {
            const created = await tx.flightBlocking.create({
              data: {
                ...(id ? { id } : {}),
                ...row,
                source: 'manual',
                ...(row.drive &&
                typeof row.drive === 'object' &&
                !Array.isArray(row.drive)
                  ? {
                      drive: json({
                        ...row.drive,
                        available: row.capacity,
                        inventoryMode: 'total',
                      }),
                    }
                  : {}),
                updatedBy: by,
              },
            });
            await this.event(tx, 'create_block', { data: row }, by, created.id);
          }
        }
      } else if (p.action === 'adjustDriveInventory') {
        const block = requireBlock(p.blockId);
        if (
          !block.drive ||
          p.inventorySignature !== driveInventorySignature(block)
        )
          throw new ConflictException(
            'Los cupos o fechas cambiaron. Actualiza antes del ajuste.',
          );
        let data: BlockData;
        try {
          data = adjustDriveInventory(block, p, by, new Date().toISOString());
        } catch (error) {
          throw new BadRequestException(
            error instanceof Error ? error.message : 'Ajuste inválido.',
          );
        }
        await tx.flightBlocking.update({
          where: { id: block.id },
          data: {
            capacity: data.capacity,
            drive: json(data.drive),
            revision: { increment: 1 },
            updatedBy: by,
            // paidAt: null,
            // paidBy: null,
            namesAt: null,
            namesBy: null,
            namesSignature: null,
          },
        });
        await this.event(
          tx,
          'adjust_inventory',
          {
            before: block,
            after: data,
            reason: p.reason,
            reopened: true,
            paymentReopened: false,
            namesReopened: true,
          },
          by,
          block.id,
        );
      } else if (p.action === 'link') {
        const block = requireBlock(p.blockId),
          service = board.services.find((s) => s.id === p.serviceId);
        if (
          !service ||
          service.cancelled ||
          service.deletedAt ||
          p.signature !== service.sourceSignature
        )
          throw new ConflictException('La reserva cambió o no está activa.');
        const source = (
          await tx.flightBlockingService.findUniqueOrThrow({
            where: { id: service.id },
          })
        ).data as unknown as FlightSource;
        const signature = flightSignature(source);
        await tx.flightBlockingLink.upsert({
          where: { serviceId: service.id },
          create: {
            serviceId: service.id,
            blockId: block.id,
            seats: p.seats,
            signature,
            by,
          },
          update: {
            blockId: block.id,
            seats: p.seats,
            signature,
            by,
            at: new Date(),
          },
        });
        await this.event(
          tx,
          'link',
          { avi: service.avi, seats: p.seats },
          by,
          block.id,
          service.id,
        );
      } else if (p.action === 'splitReservation') {
        const service = board.services.find((s) => s.id === p.serviceId);
        if (!service || service.cancelled || service.deletedAt)
          throw new ConflictException('Reserva no activa.');
        const context = splitContext(board.services, service);
        if (
          !context.ready ||
          context.total === null ||
          !service.blockId ||
          p.signature !== context.signature ||
          p.revision !== service.splitRevision
        )
          throw new ConflictException(
            'Confirma los cupos o actualiza la reserva antes de dividir.',
          );
        let splits;
        try {
          splits = validateSplits(p.splits, context.total);
        } catch (error) {
          throw new BadRequestException(
            error instanceof Error ? error.message : 'División inválida.',
          );
        }
        if (
          splits.some((part) =>
            board.services.some(
              (other) =>
                !other.cancelled &&
                other.avi !== service.avi &&
                other.blockId === service.blockId &&
                (other.avi.toUpperCase() === part.code ||
                  other.splits.some((s) => s.code === part.code)),
            ),
          )
        )
          throw new ConflictException(
            'Un código ya pertenece a otra reserva del bloqueo.',
          );
        const key = splitKey(service),
          revision = randomUUID();
        const data = {
          avi: service.avi,
          blockId: service.blockId,
          splits: json(splits),
          signature: context.signature,
          revision,
          by,
          at: new Date(),
        };
        await tx.flightBlockingSplit.upsert({
          where: { key },
          create: { key, ...data },
          update: data,
        });
        await this.event(
          tx,
          'split_reservation',
          { splits, signature: context.signature, revision },
          by,
          service.blockId,
          service.id,
        );
      } else if (p.action === 'reviewReservation') {
        const service = board.services.find((s) => s.reviewKey === p.reviewKey);
        if (
          !service ||
          service.reviewSignature !== p.signature ||
          service.reviewBlocked
        )
          throw new ConflictException(
            'Revisa la vinculación, los cupos y las divisiones antes de marcar revisada.',
          );
        await tx.flightBlockingReview.upsert({
          where: { key: p.reviewKey },
          create: { key: p.reviewKey, signature: p.signature, by },
          update: { signature: p.signature, by, at: new Date() },
        });
        await this.event(
          tx,
          'review_reservation',
          { signature: p.signature, avi: service.avi },
          by,
          service.blockId,
          service.id,
        );
      } else if (p.action === 'addManualReservation') {
        const block = requireBlock(p.blockId);
        const reference = p.reference.trim().toUpperCase();
        if (reference && !/^[A-Z0-9][A-Z0-9 _./-]{0,99}$/.test(reference))
          throw new BadRequestException('Referencia inválida.');
        const id = 'MANUAL-' + p.requestId,
          at = new Date().toISOString();
        const source: FlightSource = {
          id,
          source: 'manual',
          avi: reference || 'MAN-' + p.requestId.toUpperCase(),
          reference: block.code,
          references: [block.code],
          operator: 'Registro manual',
          passenger: p.passenger,
          advisor: p.advisor.trim(),
          date: block.departDate,
          returnDate: block.returnDate,
          origin: block.origin,
          destination: block.destination,
          flight: block.flight,
          time: block.departTime,
          seats: p.seats,
          status: 'BOOKED',
          sourceAt: at,
          createdAt: at,
        };
        const old = await tx.flightBlockingService.findUnique({
          where: { id },
        });
        if (old) {
          const previous = old.data as unknown as FlightSource;
          if (
            old.source !== 'manual' ||
            old.deletedAt ||
            ['avi', 'reference', 'date', 'seats', 'passenger', 'advisor'].some(
              (key) =>
                previous[key as keyof FlightSource] !==
                source[key as keyof FlightSource],
            )
          )
            throw new ConflictException(
              'Identificador manual usado con otros datos.',
            );
          return { ok: true };
        }
        if (
          block.departDate < today() ||
          block.available === null ||
          p.seats > block.available
        )
          throw new ConflictException(
            'No hay cupos confirmados suficientes o la salida ya pasó.',
          );
        if (
          board.services.some(
            (s) =>
              !s.cancelled &&
              s.blockId === block.id &&
              (s.avi.toUpperCase() === source.avi ||
                s.splits.some((part) => part.code === source.avi)),
          )
        )
          throw new ConflictException('Referencia ya registrada.');
        await tx.flightBlockingService.create({
          data: {
            id,
            avi: source.avi,
            source: 'manual',
            data: json(source),
            sourceAt: new Date(at),
          },
        });
        await tx.flightBlockingLink.create({
          data: {
            serviceId: id,
            blockId: block.id,
            seats: p.seats,
            signature: flightSignature(source),
            by,
          },
        });
        await this.event(tx, 'manual_reservation', source, by, block.id, id);
      } else if (p.action === 'deleteBlock') {
        const block = requireBlock(p.blockId, p.revision);
        const links = await tx.flightBlockingLink.findMany({
          where: { blockId: block.id },
        });
        if (
          board.services.some(
            (s) =>
              !s.cancelled &&
              !s.deletedAt &&
              (s.blockId === block.id ||
                links.some((link) => link.serviceId === s.id)),
          )
        )
          throw new ConflictException(
            'El bloqueo tiene reservas o vínculos activos. Revísalos antes de eliminar.',
          );
        await tx.flightBlocking.update({
          where: { id: block.id },
          data: {
            deletedAt: new Date(),
            revision: { increment: 1 },
            updatedBy: by,
          },
        });

        await this.event(
          tx,
          'delete_block',
          { code: block.code },
          by,
          block.id,
        );
      } else if (p.action === 'deleteReservations') {
        // 👇 LÓGICA PARA ELIMINAR (CANCELAR) RESERVAS SELECCIONADAS
        const servicesToDelete = await tx.flightBlockingService.findMany({
          where: { id: { in: p.serviceIds } },
        });

        for (const service of servicesToDelete) {
          const source = service.data as unknown as FlightSource;

          await tx.flightBlockingService.update({
            where: { id: service.id },
            data: {
              deletedAt: new Date(),
              data: json({ ...source, status: 'CANCELLED' }),
            },
          });

          await this.event(
            tx,
            'delete_reservation',
            { avi: service.avi },
            by,
            null,
            service.id,
          );
        }
      } else if (p.action === 'complete' || p.action === 'reopen') {
        const block = requireBlock(p.blockId, p.revision),
          done = p.action === 'complete';
        if (
          done &&
          p.kind === 'names' &&
          (block.unresolved ||
            block.signature !== p.signature ||
            board.services.some(
              (s) => s.blockId === block.id && !s.cancelled && s.splitStale,
            ))
        )
          throw new ConflictException(
            'Revisa cupos, firmas y divisiones antes de confirmar datos.',
          );
        const support = await tx.flightBlockingAttachment.count({
          where: { blockId: block.id, kind: p.kind },
        });
        if (
          done &&
          !support &&
          !(p.kind === 'payment'
            ? p.previousPaymentConfirmed
            : p.previousDataDeliveryConfirmed)
        )
          throw new BadRequestException(
            'Adjunta soporte o confirma expresamente la gestión anterior.',
          );
        await tx.flightBlocking.update({
          where: { id: block.id },
          data: {
            revision: { increment: 1 },
            updatedBy: by,
            ...(p.kind === 'payment'
              ? { paidAt: done ? new Date() : null, paidBy: done ? by : null }
              : {
                  namesAt: done ? new Date() : null,
                  namesBy: done ? by : null,
                  namesSignature: done ? block.signature : null,
                }),
          },
        });
        await this.event(
          tx,
          p.action + '_' + p.kind,
          {
            previousPaymentConfirmed: p.previousPaymentConfirmed,
            previousDataDeliveryConfirmed: p.previousDataDeliveryConfirmed,
          },
          by,
          block.id,
        );
      }
      await this.persistAlerts(tx);
      return {
        ok: true,
        ...(p.action === 'importBlocks' ? { imported: p.rows.length } : {}),
      };
    });
  }

  async uploadFile(
    file: Upload | undefined,
    blockId: string,
    kind: string,
    actor: Actor,
  ) {
    if (
      !file ||
      !file.buffer.length ||
      file.buffer.length > 10 * 1024 * 1024 ||
      !['payment', 'names'].includes(kind) ||
      typeof blockId !== 'string' ||
      !blockId ||
      blockId.length > 200
    )
      throw new BadRequestException(
        'Adjunta un PDF o imagen de máximo 10 MB y una gestión válida.',
      );
    const bytes = file.buffer;
    const mime =
      bytes.subarray(0, 5).toString() === '%PDF-'
        ? 'application/pdf'
        : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
          ? 'image/jpeg'
          : bytes
                .subarray(0, 8)
                .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
            ? 'image/png'
            : bytes.subarray(0, 4).toString() === 'RIFF' &&
                bytes.subarray(8, 12).toString() === 'WEBP'
              ? 'image/webp'
              : null;
    if (!mime || mime !== file.mimetype)
      throw new BadRequestException(
        'Firma o formato no admitido. Usa PDF, JPG, PNG o WebP.',
      );
    return this.transaction(async (tx) => {
      const block = await tx.flightBlocking.findUnique({
        where: { id: blockId },
      });
      if (!block || block.deletedAt)
        throw new NotFoundException('Bloqueo no encontrado.');
      const saved = await tx.flightBlockingAttachment.create({
        data: {
          blockId,
          kind,
          name: file.originalname.replace(/[\r\n]/g, '').slice(0, 200),
          mime,
          bytes: new Uint8Array(bytes),
          size: bytes.length,
          by: actor.email,
        },
      });
      await this.event(
        tx,
        'attachment',
        { id: saved.id, kind, name: saved.name },
        actor.email,
        blockId,
      );
      return { ok: true, id: saved.id };
    });
  }

  async downloadFile(id: string) {
    if (typeof id !== 'string' || !id || id.length > 200)
      throw new BadRequestException('Archivo inválido.');
    const file = await this.prisma.flightBlockingAttachment.findUnique({
      where: { id },
    });
    if (!file) throw new NotFoundException('Archivo no encontrado.');
    return file;
  }

  async importFromExcel(fileBuffer: Buffer, userId: string) {
    try {
      const workbook = XLSX.read(fileBuffer, { type: 'buffer' });
      const sheetName = workbook.SheetNames[0];
      const sheet = workbook.Sheets[sheetName];

      const rows = XLSX.utils.sheet_to_json<string[]>(sheet, {
        header: 1,
        raw: false,
        defval: '',
      });

      if (rows.length === 0) throw new Error('El archivo está vacío.');

      const headerRowIdx = rows.findIndex((r) =>
        r.some((c) => String(c).toUpperCase().trim() === 'CODIGO'),
      );

      if (headerRowIdx === -1) {
        throw new Error(
          "No se encontró la palabra 'CODIGO' en ninguna celda del Excel. Revisa que la tabla tenga los encabezados.",
        );
      }

      const codeColIdx = rows[headerRowIdx].findIndex(
        (c) => String(c).toUpperCase().trim() === 'CODIGO',
      );
      const routeHeader = (name: string) =>
        rows[headerRowIdx].findIndex(
          (c) =>
            String(c)
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .trim()
              .toUpperCase() === name,
        );
      const originCol = routeHeader('ORIGEN');
      const destinationCol = routeHeader('DESTINO');
      if (originCol < 0 || destinationCol < 0) {
        throw new Error(
          'Agrega las columnas ORIGEN y DESTINO al encabezado antes de importar.',
        );
      }

      let year = new Date().getFullYear();
      for (let i = 0; i < headerRowIdx; i++) {
        const text = rows[i].join(' ');
        const yearMatch = text.match(/\b(20\d{2})\b/);
        if (yearMatch) {
          year = parseInt(yearMatch[1]);
          break;
        }
      }

      const title = String(
        rows[headerRowIdx - 1]?.find((c) => String(c).trim().length > 3) ||
          'Sin título',
      ).trim();

      const dataStart = headerRowIdx + 1;
      const blocksToInsert: any[] = [];

      const parseDate = (str: string) => {
        if (!str) return '';
        const clean = str.trim();

        const slashMatch = clean.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
        if (slashMatch) {
          const month = slashMatch[1].padStart(2, '0');
          const day = slashMatch[2].padStart(2, '0');
          const year = slashMatch[3];
          return `${year}-${month}-${day}`;
        }

        const dashMatch = clean.match(/(\d{1,2})-(\d{1,2})-(\d{4})/);
        if (dashMatch) {
          const month = dashMatch[1].padStart(2, '0');
          const day = dashMatch[2].padStart(2, '0');
          const year = dashMatch[3];
          return `${year}-${month}-${day}`;
        }

        const parsed = Date.parse(clean);
        if (!isNaN(parsed)) {
          return new Date(parsed).toISOString().slice(0, 10);
        }

        return '';
      };

      const parseTime = (str: string) => {
        if (!str) return '';
        const clean = str.trim().replace(/\s+/, ':');
        const match = clean.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
        if (match) {
          let hour = parseInt(match[1]);
          const min = match[2];
          const ampm = match[3]?.toUpperCase();
          if (ampm === 'PM' && hour < 12) hour += 12;
          if (ampm === 'AM' && hour === 12) hour = 0;
          return `${String(hour).padStart(2, '0')}:${min}`;
        }
        return '';
      };

      for (let i = dataStart; i < rows.length; i++) {
        const r = rows[i];
        if (!r || !r.some((c) => c && String(c).trim())) continue;

        const code = String(r[codeColIdx] || '')
          .trim()
          .toUpperCase();

        if (!code || code.length < 3 || code.includes('CODIGO')) continue;

        const departDateRaw = String(r[codeColIdx + 1] || '').trim();
        const departTimeRaw = String(r[codeColIdx + 2] || '').trim();
        const returnDateRaw = String(r[codeColIdx + 3] || '').trim();
        const returnTimeRaw = String(r[codeColIdx + 4] || '').trim();
        const capacityRaw = String(r[codeColIdx + 5] || '').trim();
        const priceRaw = String(r[codeColIdx + 6] || '').trim();

        const capacity = parseInt(capacityRaw.replace(/[^\d]/g, '')) || null;
        const price = Number(priceRaw.replace(/[^\d]/g, '')) || 0;
        const origin = String(r[originCol] || '')
          .trim()
          .toUpperCase();
        const destination = String(r[destinationCol] || '')
          .trim()
          .toUpperCase();
        const issues = routeIssues({ origin, destination });
        if (issues.length) {
          throw new Error(`Fila ${i + 1}, código ${code}: ${issues.join(' ')}`);
        }

        blocksToInsert.push({
          code,
          title: title || 'Sin título',
          departDate: parseDate(departDateRaw),
          departTime: parseTime(departTimeRaw),
          returnDate: parseDate(returnDateRaw),
          returnTime: parseTime(returnTimeRaw),
          capacity,
          origin,
          destination,
          flight: '',
          notes: '',
          aliases: [],
          source: 'excel',
          updatedBy: userId,
          drive: {
            price,
            available: capacity || 0,
            prior: {},
            at: new Date().toISOString(),
          },
        });
      }

      if (blocksToInsert.length === 0) {
        throw new Error(
          "No se encontraron filas válidas debajo del encabezado 'CODIGO'.",
        );
      }

      const imported = await this.transaction(async (tx) => {
        let count = 0;
        for (const block of blocksToInsert) {
          const exists = await tx.flightBlocking.findUnique({
            where: {
              code_departDate: {
                code: block.code,
                departDate: block.departDate,
              },
            },
          });

          if (exists) {
            if (exists.deletedAt) {
              await tx.flightBlocking.update({
                where: { id: exists.id },
                data: {
                  deletedAt: null,
                  title: block.title,
                  origin: block.origin,
                  destination: block.destination,
                },
              });
              count++;
            }
            continue;
          }

          await tx.flightBlocking.create({ data: block });
          count++;
        }

        await tx.flightBlockingEvent.create({
          data: {
            action: 'import_excel',
            data: { imported: count },
            by: userId,
          },
        });
        return count;
      });

      return { success: true, imported };
    } catch (error: any) {
      console.error('Error importando bloqueos:', error);
      throw new BadRequestException(
        `Error al importar bloqueos: ${error.message}`,
      );
    }
  }

  async syncFromWebhook(trips: any[]) {
    console.log(`Recibidas ${trips.length} reservas desde Webhook de TC`);

    const sources = extractFlights(trips);

    if (sources.length === 0) {
      console.log('El webhook no contenía vuelos (transportservice vacío).');
      return;
    }

    await this.transaction(async (tx) => {
      for (const source of sources) {
        if (source.status === 'OUT_OF_SCOPE') continue;

        await tx.flightBlockingService.upsert({
          where: { id: source.id },
          create: {
            id: source.id,
            avi: source.avi,
            source: 'tc',
            data: json(source),
            sourceAt: new Date(source.sourceAt),
          },
          update: {
            avi: source.avi,
            data: json(source),
            sourceAt: new Date(source.sourceAt),
            deletedAt: null, // para darle vida a las reservas eliminadas y tal
          },
        });
      }
    });

    console.log(`Reservas de vuelo sincronizadas correctamente desde Webhook.`);
  }
}
