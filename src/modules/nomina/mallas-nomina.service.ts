import { BadRequestException, Injectable } from '@nestjs/common';
import { LeaveStatus, WorkScheduleStatus } from 'generated/prisma/enums';
import { Prisma } from 'generated/prisma/client';
import { PrismaService } from 'src/infrastructure/prisma/prisma.service';
import { NominaService } from './nomina.service';
import {
  FiltrosMallasNominaDto,
  LiquidarMallasDto,
} from './dto/mallas-nomina.dto';

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function periodDates(desde: string, hasta: string) {
  const start = new Date(`${desde}T00:00:00.000Z`);
  const end = new Date(`${hasta}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(desde) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(hasta) ||
    !Number.isFinite(start.getTime()) ||
    !Number.isFinite(end.getTime()) ||
    dateKey(start) !== desde ||
    dateKey(end) !== hasta ||
    start > end
  )
    throw new BadRequestException('El periodo de nómina no es válido.');
  return { start, end, endOfDay: new Date(end.getTime() + 86_400_000 - 1) };
}

@Injectable()
export class MallasNominaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly nomina: NominaService,
  ) {}

  async resumen(filtros: FiltrosMallasNominaDto) {
    const { start, end, endOfDay } = periodDates(filtros.desde, filtros.hasta);
    const entries = await this.prisma.workScheduleEntry.findMany({
      where: {
        date: { gte: start, lte: end },
        schedule: {
          ...(filtros.leaderId && { leaderId: filtros.leaderId }),
        },
        ...(filtros.userId && { userId: filtros.userId }),
        user: {
          isUserTest: false,
          ...(filtros.area && { area: filtros.area }),
          ...(filtros.legalEntity && { legalEntity: filtros.legalEntity }),
        },
      },
      include: {
        schedule: { select: { status: true } },
        user: {
          select: {
            userId: true,
            name: true,
            documentNumber: true,
            area: true,
            legalEntity: true,
          },
        },
      },
      orderBy: [{ date: 'asc' }, { userId: 'asc' }],
    });
    const userIds = [...new Set(entries.map((e) => e.userId))];
    const [leaves, novedades] = userIds.length
      ? await Promise.all([
          this.prisma.leaveRequest.findMany({
            where: {
              userId: { in: userIds },
              status: LeaveStatus.APPROVED,
              notTakenAt: null,
              esCompensada: false,
              startDate: { lte: endOfDay },
              endDate: { gte: start },
            },
            select: {
              leaveRequestId: true,
              userId: true,
              type: true,
              startDate: true,
              endDate: true,
              startTime: true,
              endTime: true,
            },
          }),
          this.nomina.consolidar({
            desde: filtros.desde,
            hasta: filtros.hasta,
            userId: filtros.userId,
            area: filtros.area,
            legalEntity: filtros.legalEntity,
          }),
        ])
      : [[], []];
    const ids = new Set(userIds);
    const byUser = new Map<
      string,
      {
        user: (typeof entries)[number]['user'];
        horasProgramadas: number;
        horasTrabajadas: number;
        domingos: string[];
        festivos: string[];
        horasDominicalesFestivas: number;
        turnos: {
          entryId: string;
          date: string;
          horas: number;
          horasProgramadas: number;
          confirmado: boolean;
          estadoMalla: WorkScheduleStatus;
          inicio: string | null;
          fin: string | null;
          isSunday: boolean;
          isHoliday: boolean;
          liquidado: boolean;
          periodoLiquidado: string | null;
          conflictos: string[];
          bloqueadoPorAusencia: boolean;
        }[];
        novedades: {
          id: string;
          tipo: string;
          inicio: string;
          fin: string;
          cantidad: number;
          unidad: string;
          liquidado?: boolean;
        }[];
      }
    >();
    for (const e of entries) {
      if (!byUser.has(e.userId))
        byUser.set(e.userId, {
          user: e.user,
          horasProgramadas: 0,
          horasTrabajadas: 0,
          domingos: [],
          festivos: [],
          horasDominicalesFestivas: 0,
          turnos: [],
          novedades: [],
        });
      const row = byUser.get(e.userId)!;
      if (e.isOff) continue;
      row.horasProgramadas += e.netHours;
      const workedHours = (e.actualMinutes ?? 0) / 60;
      row.horasTrabajadas += workedHours;
      const date = dateKey(e.date);
      const ausencias = leaves.filter(
        (l) =>
          l.userId === e.userId &&
          dateKey(l.startDate) <= date &&
          dateKey(l.endDate) >= date,
      );
      const conflictos = ausencias.map((l) => l.leaveRequestId);
      if (workedHours > 0 && e.isSunday) row.domingos.push(date);
      if (workedHours > 0 && e.isHoliday) row.festivos.push(date);
      if (e.isSunday || e.isHoliday)
        row.horasDominicalesFestivas += workedHours;
      row.turnos.push({
        entryId: e.entryId,
        date,
        horas: Math.round(workedHours * 100) / 100,
        horasProgramadas: e.netHours,
        confirmado: e.actualMinutes !== null,
        estadoMalla: e.schedule.status,
        inicio: e.startTime,
        fin: e.endTime,
        isSunday: e.isSunday,
        isHoliday: e.isHoliday,
        liquidado: e.liquidado,
        periodoLiquidado: e.periodoLiquidado,
        conflictos,
        bloqueadoPorAusencia: ausencias.some((l) => !l.startTime && !l.endTime),
      });
    }
    for (const n of novedades) {
      if (!ids.has(n.userId)) continue;
      byUser.get(n.userId)?.novedades.push({
        id: n.id,
        tipo: n.tipo,
        inicio: n.fechaInicioEnPeriodo,
        fin: n.fechaFinEnPeriodo,
        cantidad: n.cantidadEnPeriodo,
        unidad: n.unidad,
        liquidado: n.liquidado,
      });
    }
    return Array.from(byUser.values()).map((row) => ({
      ...row,
      horasProgramadas: Math.round(row.horasProgramadas * 100) / 100,
      horasTrabajadas: Math.round(row.horasTrabajadas * 100) / 100,
      horasDominicalesFestivas:
        Math.round(row.horasDominicalesFestivas * 100) / 100,
      cantidadDominicales: row.domingos.length,
      cantidadFestivos: row.festivos.length,
    }));
  }

  async liquidar(dto: LiquidarMallasDto) {
    const { start, end, endOfDay } = periodDates(dto.desde, dto.hasta);
    const ids = [...new Set(dto.ids)];
    return this.prisma.$transaction(async (tx) => {
      const initial = await tx.workScheduleEntry.findMany({
        where: { entryId: { in: ids } },
        select: { scheduleId: true },
      });
      const scheduleIds = [...new Set(initial.map((e) => e.scheduleId))].sort();
      if (!scheduleIds.length)
        throw new BadRequestException('No hay turnos seleccionados.');
      await tx.$queryRaw(
        Prisma.sql`SELECT schedule_id FROM work_schedules WHERE schedule_id IN (${Prisma.join(scheduleIds)}) ORDER BY schedule_id FOR UPDATE`,
      );
      const entries = await tx.workScheduleEntry.findMany({
        where: {
          entryId: { in: ids },
          date: { gte: start, lte: end },
          isOff: false,
          actualMinutes: { gt: 0 },
          liquidado: false,
          OR: [{ isSunday: true }, { isHoliday: true }],
        },
      });
      if (entries.length !== ids.length) {
        throw new BadRequestException(
          'Hay turnos inexistentes, abiertos, fuera del periodo, sin recargo o ya liquidados.',
        );
      }
      const leaves = await tx.leaveRequest.findMany({
        where: {
          userId: { in: [...new Set(entries.map((e) => e.userId))] },
          status: LeaveStatus.APPROVED,
          notTakenAt: null,
          esCompensada: false,
          startDate: { lte: endOfDay },
          endDate: { gte: start },
        },
        select: {
          userId: true,
          startDate: true,
          endDate: true,
          startTime: true,
          endTime: true,
        },
      });
      if (
        entries.some((e) =>
          leaves.some(
            (l) =>
              !l.startTime &&
              !l.endTime &&
              l.userId === e.userId &&
              dateKey(l.startDate) <= dateKey(e.date) &&
              dateKey(l.endDate) >= dateKey(e.date),
          ),
        )
      ) {
        throw new BadRequestException(
          'Hay turnos que coinciden con ausencias aprobadas. Revisa la malla antes de liquidar.',
        );
      }
      const fechaLiquidacion = new Date();
      const periodoLiquidado = `${dto.desde}_${dto.hasta}`;
      const result = await tx.workScheduleEntry.updateMany({
        where: { entryId: { in: ids }, liquidado: false },
        data: { liquidado: true, fechaLiquidacion, periodoLiquidado },
      });
      if (result.count !== ids.length)
        throw new BadRequestException('Uno o más turnos ya fueron liquidados.');
      return {
        success: true,
        cantidad: result.count,
        fechaLiquidacion,
        periodoLiquidado,
      };
    });
  }
}
