import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from 'generated/prisma/client';
import { PrismaService } from 'src/infrastructure/prisma/prisma.service';
import {
  LeaveStatus,
  Role,
  UserStatus,
  WorkScheduleStatus,
} from 'generated/prisma/enums';
import { ICurrentUser } from 'src/common/decorator/current-user.decorator';
import { colombianHolidays } from '../leaves/helpers/business-days.helper';
import { CreateShiftTemplateDto } from './dto/create-shift-template.dto';
import { UpdateShiftTemplateDto } from './dto/update-shift-template.dto';
import { CreateScheduleDto } from './dto/create-schedule.dto';
import { UpsertScheduleEntriesDto } from './dto/upsert-schedule-entries.dto';
import { CloneWeekDto } from './dto/clone-week.dto';
import { Modules } from 'src/common/enum/modules.enum';

const TEAM_USER_SELECT = {
  userId: true,
  name: true,
  documentNumber: true,
  position: true,
  area: true,
  department: true,
  legalEntity: true,
  office: true,
} as const;

const MAX_WEEKLY_ORDINARY_HOURS = 42;

@Injectable()
export class SchedulesService {
  constructor(private readonly prisma: PrismaService) {}

  private canAddOtherEmployees(user: ICurrentUser): boolean {
    return (
      user.role === Role.ADMIN ||
      user.role === Role.LEADER ||
      user.isLeader === true
    );
  }

  async searchEmployees(search: string, user: ICurrentUser) {
    const term = search.trim().slice(0, 100);
    return this.prisma.user.findMany({
      where: {
        status: UserStatus.ACTIVE,
        isUserTest: false,
        ...(!this.canAddOtherEmployees(user) && { userId: user.userId }),
        ...(term && {
          OR: [
            { name: { contains: term, mode: 'insensitive' } },
            { documentNumber: { contains: term, mode: 'insensitive' } },
            { area: { contains: term, mode: 'insensitive' } },
          ],
        }),
      },
      select: {
        userId: true,
        name: true,
        area: true,
        position: true,
        documentNumber: true,
      },
      orderBy: { name: 'asc' },
      take: 50,
    });
  }

  async listOwners() {
    return this.prisma.user.findMany({
      where: {
        status: UserStatus.ACTIVE,
        isUserTest: false,
        OR: [
          { role: Role.ADMIN },
          {
            modulePermissions: {
              some: { module: Modules.WORK_SCHEDULES, canAccess: true },
            },
          },
        ],
      },
      select: { userId: true, name: true, area: true },
      orderBy: { name: 'asc' },
    });
  }

  private parseTimeToMinutes(time: string): number {
    const [hours, minutes] = time.split(':').map(Number);
    return hours * 60 + minutes;
  }

  private calcularHorasNetas(
    startTime: string,
    endTime: string,
    breakMinutes: number,
  ): number {
    const start = this.parseTimeToMinutes(startTime);
    const end = this.parseTimeToMinutes(endTime);
    if (end <= start) {
      throw new BadRequestException(
        `La hora de fin (${endTime}) debe ser posterior a la hora de inicio (${startTime}).`,
      );
    }
    const workedMinutes = end - start - breakMinutes;
    if (workedMinutes < 0) {
      throw new BadRequestException(
        'El tiempo de descanso/almuerzo no puede superar la duración total del turno.',
      );
    }
    return Math.round((workedMinutes / 60) * 100) / 100;
  }

  private toDateKey(date: Date): string {
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  private parseDateUtc(dateStr: string): Date {
    const key = dateStr;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) {
      throw new BadRequestException(`Fecha inválida: ${dateStr}`);
    }
    const date = new Date(`${key}T00:00:00.000Z`);
    if (!Number.isFinite(date.getTime()) || this.toDateKey(date) !== key) {
      throw new BadRequestException(`Fecha inválida: ${dateStr}`);
    }
    return date;
  }

  private getDayFlags(
    dateUtc: Date,
    holidayCache: Map<number, Set<string>>,
  ): { isSunday: boolean; isHoliday: boolean } {
    const year = dateUtc.getUTCFullYear();
    if (!holidayCache.has(year)) {
      holidayCache.set(year, colombianHolidays(year));
    }
    const key = this.toDateKey(dateUtc);
    const isSunday = dateUtc.getUTCDay() === 0;
    const isHoliday = holidayCache.get(year)!.has(key);
    return { isSunday, isHoliday };
  }

  private getIsoWeekKey(dateUtc: Date): string {
    const tmp = new Date(
      Date.UTC(
        dateUtc.getUTCFullYear(),
        dateUtc.getUTCMonth(),
        dateUtc.getUTCDate(),
      ),
    );
    const day = tmp.getUTCDay() || 7;
    tmp.setUTCDate(tmp.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil(
      ((tmp.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7,
    );
    return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  }

  private assertScheduleAccess(
    schedule: { leaderId: string },
    user: ICurrentUser,
  ) {
    if (user.role === Role.ADMIN) return;
    if (schedule.leaderId !== user.userId) {
      throw new ForbiddenException(
        'No tienes permisos para administrar esta malla de turnos.',
      );
    }
  }

  // ===================== SHIFT TEMPLATES =====================

  async listTemplates(user: ICurrentUser) {
    const where =
      user.role === Role.ADMIN
        ? { isActive: true }
        : {
            isActive: true,
            OR: [{ leaderId: null }, { leaderId: user.userId }],
          };

    return this.prisma.shiftTemplate.findMany({
      where,
      orderBy: [{ leaderId: 'asc' }, { startTime: 'asc' }, { name: 'asc' }],
    });
  }

  async createTemplate(dto: CreateShiftTemplateDto, user: ICurrentUser) {
    const duration =
      this.parseTimeToMinutes(dto.endTime) -
      this.parseTimeToMinutes(dto.startTime);
    const breakMinutes = dto.breakMinutes ?? (duration <= 240 ? 0 : 60);
    const netHours = this.calcularHorasNetas(
      dto.startTime,
      dto.endTime,
      breakMinutes,
    );

    const leaderId =
      dto.isGlobal && user.role === Role.ADMIN ? null : user.userId;

    return this.prisma.shiftTemplate.create({
      data: {
        name: dto.name.trim(),
        startTime: dto.startTime,
        endTime: dto.endTime,
        breakMinutes,
        netHours,
        color: dto.color ?? null,
        leaderId,
      },
    });
  }

  async updateTemplate(
    id: string,
    dto: UpdateShiftTemplateDto,
    user: ICurrentUser,
  ) {
    const existing = await this.prisma.shiftTemplate.findUnique({
      where: { shiftTemplateId: id },
    });
    if (!existing) {
      throw new NotFoundException('Plantilla de turno no encontrada.');
    }

    if (user.role !== Role.ADMIN && existing.leaderId !== user.userId) {
      throw new ForbiddenException(
        'No puedes editar una plantilla que no creaste.',
      );
    }

    const startTime = dto.startTime ?? existing.startTime;
    const endTime = dto.endTime ?? existing.endTime;
    const breakMinutes = dto.breakMinutes ?? existing.breakMinutes;
    const netHours = this.calcularHorasNetas(startTime, endTime, breakMinutes);

    return this.prisma.shiftTemplate.update({
      where: { shiftTemplateId: id },
      data: {
        name: dto.name !== undefined ? dto.name.trim() : undefined,
        startTime,
        endTime,
        breakMinutes,
        netHours,
        color: dto.color,
        isActive: dto.isActive,
      },
    });
  }

  async deleteTemplate(id: string, user: ICurrentUser) {
    const existing = await this.prisma.shiftTemplate.findUnique({
      where: { shiftTemplateId: id },
    });
    if (!existing) {
      throw new NotFoundException('Plantilla de turno no encontrada.');
    }

    if (user.role !== Role.ADMIN && existing.leaderId !== user.userId) {
      throw new ForbiddenException(
        'No puedes eliminar una plantilla que no creaste.',
      );
    }

    return this.prisma.shiftTemplate.update({
      where: { shiftTemplateId: id },
      data: { isActive: false },
    });
  }

  // ===================== WORK SCHEDULES =====================

  async listSchedules(
    user: ICurrentUser,
    filters?: { year?: number; month?: number; leaderId?: string },
  ) {
    const where: Record<string, unknown> = {};
    if (filters?.year) where.year = filters.year;
    if (filters?.month) where.month = filters.month;

    if (user.role === Role.ADMIN) {
      if (filters?.leaderId) where.leaderId = filters.leaderId;
    } else {
      where.leaderId = user.userId;
    }

    return this.prisma.workSchedule.findMany({
      where,
      orderBy: [{ year: 'desc' }, { month: 'desc' }, { createdAt: 'desc' }],
      include: {
        leader: {
          select: { userId: true, name: true, area: true },
        },
        _count: {
          select: { entries: true },
        },
      },
    });
  }

  async createSchedule(dto: CreateScheduleDto, user: ICurrentUser) {
    const targetLeaderId =
      user.role === Role.ADMIN && dto.leaderId ? dto.leaderId : user.userId;

    const leader = await this.prisma.user.findUnique({
      where: { userId: targetLeaderId },
      select: {
        userId: true,
        area: true,
        role: true,
        status: true,
        isUserTest: true,
      },
    });

    if (!leader) {
      throw new NotFoundException('El líder indicado no existe.');
    }
    if (leader.status !== UserStatus.ACTIVE || leader.isUserTest) {
      throw new BadRequestException(
        'El responsable debe ser un empleado activo.',
      );
    }

    if (targetLeaderId !== user.userId && leader.role !== Role.ADMIN) {
      const permission = await this.prisma.modulePermission.findFirst({
        where: {
          userId: targetLeaderId,
          module: Modules.WORK_SCHEDULES,
          canAccess: true,
        },
      });
      if (!permission)
        throw new ForbiddenException(
          'El responsable no tiene permiso para crear mallas.',
        );
    }

    return this.prisma.workSchedule.create({
      data: {
        leaderId: targetLeaderId,
        title: dto.title.trim(),
        area: dto.area?.trim() ?? leader.area ?? null,
        year: dto.year,
        month: dto.month,
      },
      include: {
        leader: {
          select: { userId: true, name: true, area: true },
        },
      },
    });
  }

  async getScheduleDetail(scheduleId: string, user: ICurrentUser) {
    const schedule = await this.prisma.workSchedule.findUnique({
      where: { scheduleId },
      include: {
        leader: {
          select: { userId: true, name: true, area: true },
        },
        entries: {
          orderBy: [{ date: 'asc' }, { userId: 'asc' }],
          include: {
            user: { select: TEAM_USER_SELECT },
            shiftTemplate: {
              select: {
                shiftTemplateId: true,
                name: true,
                color: true,
              },
            },
          },
        },
      },
    });

    if (!schedule) {
      throw new NotFoundException('Malla de turnos no encontrada.');
    }

    this.assertScheduleAccess(schedule, user);

    const monthStart = new Date(
      Date.UTC(schedule.year, schedule.month - 1, 1, 0, 0, 0, 0),
    );
    const monthEnd = new Date(
      Date.UTC(schedule.year, schedule.month, 0, 23, 59, 59, 999),
    );

    const directTeam = (
      await this.prisma.workScheduleMember.findMany({
        where: { scheduleId },
        select: { user: { select: TEAM_USER_SELECT } },
      })
    ).map((member) => member.user);

    const teamMap = new Map(directTeam.map((m) => [m.userId, m]));
    for (const entry of schedule.entries) {
      if (!teamMap.has(entry.user.userId)) {
        teamMap.set(entry.user.userId, entry.user);
      }
    }
    const collaborators = Array.from(teamMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    const collaboratorIds = collaborators.map((c) => c.userId);

    const approvedLeaves =
      collaboratorIds.length > 0
        ? await this.prisma.leaveRequest.findMany({
            where: {
              userId: { in: collaboratorIds },
              status: LeaveStatus.APPROVED,
              notTakenAt: null,
              esCompensada: false,
              startDate: { lte: monthEnd },
              endDate: { gte: monthStart },
            },
            select: {
              leaveRequestId: true,
              userId: true,
              type: true,
              startDate: true,
              endDate: true,
              startTime: true,
              endTime: true,
              esCompensada: true,
            },
            orderBy: { startDate: 'asc' },
          })
        : [];

    const summaryByUser = new Map<
      string,
      {
        userId: string;
        totalHours: number;
        sundaysWorked: number;
        holidaysWorked: number;
        sundayHolidayHours: number;
        weeklyHours: Record<string, number>;
        exceedsWeeklyLimit: boolean;
      }
    >();

    for (const c of collaborators) {
      summaryByUser.set(c.userId, {
        userId: c.userId,
        totalHours: 0,
        sundaysWorked: 0,
        holidaysWorked: 0,
        sundayHolidayHours: 0,
        weeklyHours: {},
        exceedsWeeklyLimit: false,
      });
    }

    for (const entry of schedule.entries) {
      const summary = summaryByUser.get(entry.userId);
      if (!summary || entry.isOff || entry.netHours <= 0) continue;

      summary.totalHours =
        Math.round((summary.totalHours + entry.netHours) * 100) / 100;

      const weekKey = this.getIsoWeekKey(entry.date);
      summary.weeklyHours[weekKey] =
        Math.round(
          ((summary.weeklyHours[weekKey] ?? 0) + entry.netHours) * 100,
        ) / 100;
      if (summary.weeklyHours[weekKey] > MAX_WEEKLY_ORDINARY_HOURS) {
        summary.exceedsWeeklyLimit = true;
      }

      if (entry.isSunday) summary.sundaysWorked += 1;
      if (entry.isHoliday) summary.holidaysWorked += 1;
      if (entry.isSunday || entry.isHoliday) {
        summary.sundayHolidayHours =
          Math.round((summary.sundayHolidayHours + entry.netHours) * 100) / 100;
      }
    }

    const holidayCache = new Map<number, Set<string>>();
    const days = new Date(
      Date.UTC(schedule.year, schedule.month, 0),
    ).getUTCDate();
    const calendarDays = Array.from({ length: days }, (_, index) => {
      const date = new Date(
        Date.UTC(schedule.year, schedule.month - 1, index + 1),
      );
      return {
        date: this.toDateKey(date),
        ...this.getDayFlags(date, holidayCache),
      };
    });
    return {
      ...schedule,
      collaborators,
      approvedLeaves,
      calendarDays,
      summaryByUser: Array.from(summaryByUser.values()),
      maxWeeklyOrdinaryHours: MAX_WEEKLY_ORDINARY_HOURS,
    };
  }

  private async lockSchedule(tx: Prisma.TransactionClient, scheduleId: string) {
    await tx.$queryRaw`SELECT schedule_id FROM work_schedules WHERE schedule_id = ${scheduleId} FOR UPDATE`;
    const schedule = await tx.workSchedule.findUnique({
      where: { scheduleId },
    });
    if (!schedule)
      throw new NotFoundException('Malla de turnos no encontrada.');
    return schedule;
  }

  private assertEditable(status: WorkScheduleStatus) {
    if (status === WorkScheduleStatus.CLOSED) {
      throw new BadRequestException(
        'La malla está cerrada y no se puede editar.',
      );
    }
  }

  async addMembers(scheduleId: string, userIds: string[], user: ICurrentUser) {
    if (
      !this.canAddOtherEmployees(user) &&
      userIds.some((id) => id !== user.userId)
    ) {
      throw new ForbiddenException(
        'Solo puedes agregarte a ti mismo a la malla.',
      );
    }
    return this.prisma.$transaction(async (tx) => {
      const schedule = await this.lockSchedule(tx, scheduleId);
      this.assertScheduleAccess(schedule, user);
      this.assertEditable(schedule.status);
      const employees = await tx.user.findMany({
        where: {
          userId: { in: userIds },
          status: UserStatus.ACTIVE,
          isUserTest: false,
        },
        select: { userId: true },
      });
      if (employees.length !== new Set(userIds).size)
        throw new BadRequestException(
          'Hay empleados inexistentes o inactivos.',
        );
      await tx.workScheduleMember.createMany({
        data: employees.map(({ userId }) => ({ scheduleId, userId })),
        skipDuplicates: true,
      });
      return { success: true };
    });
  }

  async removeMember(scheduleId: string, userId: string, user: ICurrentUser) {
    return this.prisma.$transaction(async (tx) => {
      const schedule = await this.lockSchedule(tx, scheduleId);
      this.assertScheduleAccess(schedule, user);
      this.assertEditable(schedule.status);
      const entries = await tx.workScheduleEntry.count({
        where: { scheduleId, userId },
      });
      if (entries)
        throw new BadRequestException(
          'Elimina primero las asignaciones del empleado.',
        );
      await tx.workScheduleMember.deleteMany({ where: { scheduleId, userId } });
      return { success: true };
    });
  }

  async upsertEntries(
    scheduleId: string,
    dto: UpsertScheduleEntriesDto,
    user: ICurrentUser,
  ) {
    const schedule = await this.prisma.workSchedule.findUnique({
      where: { scheduleId },
    });
    if (!schedule) {
      throw new NotFoundException('Malla de turnos no encontrada.');
    }
    this.assertScheduleAccess(schedule, user);

    this.assertEditable(schedule.status);

    const keys = dto.entries.map((e) => `${e.userId}_${e.date}`);
    if (new Set(keys).size !== keys.length) {
      throw new BadRequestException('Hay turnos duplicados en la solicitud.');
    }
    const userIds = [...new Set(dto.entries.map((e) => e.userId))];
    const members = await this.prisma.workScheduleMember.findMany({
      where: { scheduleId, userId: { in: userIds } },
      select: { userId: true },
    });
    if (members.length !== userIds.length) {
      throw new ForbiddenException(
        'Agrega primero los empleados a esta malla.',
      );
    }

    const templateIds = [
      ...new Set(
        dto.entries
          .map((e) => e.shiftTemplateId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];

    const templates = templateIds.length
      ? await this.prisma.shiftTemplate.findMany({
          where: {
            shiftTemplateId: { in: templateIds },
            isActive: true,
            OR: [{ leaderId: null }, { leaderId: schedule.leaderId }],
          },
        })
      : [];
    const templateMap = new Map(templates.map((t) => [t.shiftTemplateId, t]));

    const holidayCache = new Map<number, Set<string>>();

    const prepared = dto.entries.map((item) => {
      const dateUtc = this.parseDateUtc(item.date);
      if (
        dateUtc.getUTCFullYear() !== schedule.year ||
        dateUtc.getUTCMonth() + 1 !== schedule.month
      ) {
        throw new BadRequestException(
          `La fecha ${item.date} no corresponde al mes ${schedule.month}/${schedule.year} de esta malla.`,
        );
      }

      const { isSunday, isHoliday } = this.getDayFlags(dateUtc, holidayCache);
      const isOff = Boolean(item.isOff);

      if (isOff) {
        return {
          userId: item.userId,
          date: dateUtc,
          shiftTemplateId: null,
          isOff: true,
          startTime: null,
          endTime: null,
          breakMinutes: 0,
          netHours: 0,
          isSunday,
          isHoliday,
          notes: item.notes?.trim() ?? null,
        };
      }

      let startTime = item.startTime ?? null;
      let endTime = item.endTime ?? null;
      let breakMinutes = item.breakMinutes ?? 0;
      let netHours = 0;

      if (item.shiftTemplateId) {
        const tpl = templateMap.get(item.shiftTemplateId);
        if (!tpl) {
          throw new BadRequestException(
            `Plantilla de turno no encontrada o inactiva: ${item.shiftTemplateId}`,
          );
        }
        startTime = tpl.startTime;
        endTime = tpl.endTime;
        breakMinutes = item.breakMinutes ?? tpl.breakMinutes;
        netHours = this.calcularHorasNetas(startTime, endTime, breakMinutes);
      } else {
        if (!startTime || !endTime) {
          throw new BadRequestException(
            'Cada turno laboral requiere una plantilla o startTime y endTime.',
          );
        }
        if (item.breakMinutes === undefined) {
          breakMinutes =
            this.parseTimeToMinutes(endTime) -
              this.parseTimeToMinutes(startTime) <=
            240
              ? 0
              : 60;
        }
        netHours = this.calcularHorasNetas(startTime, endTime, breakMinutes);
      }

      return {
        userId: item.userId,
        date: dateUtc,
        shiftTemplateId: item.shiftTemplateId ?? null,
        isOff: false,
        startTime,
        endTime,
        breakMinutes,
        netHours,
        isSunday,
        isHoliday,
        notes: item.notes?.trim() ?? null,
      };
    });

    const leaves = await this.prisma.leaveRequest.findMany({
      where: {
        userId: { in: userIds },
        status: LeaveStatus.APPROVED,
        notTakenAt: null,
        esCompensada: false,
        startDate: {
          lte: new Date(
            Date.UTC(schedule.year, schedule.month, 0, 23, 59, 59, 999),
          ),
        },
        endDate: {
          gte: new Date(Date.UTC(schedule.year, schedule.month - 1, 1)),
        },
      },
      select: {
        userId: true,
        startDate: true,
        endDate: true,
        startTime: true,
        endTime: true,
      },
    });
    for (const entry of prepared) {
      if (
        !entry.isOff &&
        leaves.some(
          (leave) =>
            leave.userId === entry.userId &&
            !leave.startTime &&
            !leave.endTime &&
            this.toDateKey(leave.startDate) <= this.toDateKey(entry.date) &&
            this.toDateKey(leave.endDate) >= this.toDateKey(entry.date),
        )
      ) {
        throw new BadRequestException(
          `El turno del ${this.toDateKey(entry.date)} coincide con una ausencia aprobada.`,
        );
      }
    }

    const existingEntries = await this.prisma.workScheduleEntry.findMany({
      where: {
        scheduleId,
        OR: prepared.map((p) => ({ userId: p.userId, date: p.date })),
      },
      select: { userId: true, date: true, liquidado: true },
    });

    const liquidatedKeys = new Set(
      existingEntries
        .filter((e) => e.liquidado)
        .map((e) => `${e.userId}_${this.toDateKey(e.date)}`),
    );

    for (const p of prepared) {
      const key = `${p.userId}_${this.toDateKey(p.date)}`;
      if (liquidatedKeys.has(key)) {
        throw new BadRequestException(
          `El turno del ${this.toDateKey(p.date)} ya fue liquidado en nómina y no puede modificarse.`,
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      const locked = await this.lockSchedule(tx, scheduleId);
      this.assertEditable(locked.status);
      const paid = await tx.workScheduleEntry.findMany({
        where: {
          scheduleId,
          liquidado: true,
          OR: prepared.map((p) => ({ userId: p.userId, date: p.date })),
        },
        select: { entryId: true },
      });
      if (paid.length)
        throw new BadRequestException(
          'Un turno ya fue liquidado y no puede modificarse.',
        );
      const confirmedAt = new Date();
      for (const p of prepared) {
        const attendance = {
          actualMinutes: p.isOff ? null : Math.round(p.netHours * 60),
          confirmedAt: p.isOff ? null : confirmedAt,
          confirmedBy: p.isOff ? null : user.userId,
        };
        await tx.workScheduleEntry.upsert({
          where: {
            scheduleId_userId_date: {
              scheduleId,
              userId: p.userId,
              date: p.date,
            },
          },
          create: { scheduleId, ...p, ...attendance },
          update: { ...p, ...attendance },
        });
      }
    });

    return {
      success: true,
      updated: prepared.length,
    };
  }

  async deleteEntry(scheduleId: string, entryId: string, user: ICurrentUser) {
    const schedule = await this.prisma.workSchedule.findUnique({
      where: { scheduleId },
    });
    if (!schedule) {
      throw new NotFoundException('Malla de turnos no encontrada.');
    }
    this.assertScheduleAccess(schedule, user);

    this.assertEditable(schedule.status);

    const entry = await this.prisma.workScheduleEntry.findFirst({
      where: { entryId, scheduleId },
    });
    if (!entry) {
      throw new NotFoundException('Registro de turno no encontrado.');
    }
    if (entry.liquidado) {
      throw new BadRequestException(
        'Este turno ya fue liquidado en nómina y no puede eliminarse.',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      const locked = await this.lockSchedule(tx, scheduleId);
      this.assertEditable(locked.status);
      const current = await tx.workScheduleEntry.findFirst({
        where: { entryId, scheduleId },
      });
      if (!current || current.liquidado)
        throw new BadRequestException('El turno no existe o ya fue liquidado.');
      await tx.workScheduleEntry.delete({ where: { entryId } });
    });

    return { success: true };
  }

  async cloneWeek(scheduleId: string, dto: CloneWeekDto, user: ICurrentUser) {
    const schedule = await this.prisma.workSchedule.findUnique({
      where: { scheduleId },
    });
    if (!schedule) {
      throw new NotFoundException('Malla de turnos no encontrada.');
    }
    this.assertScheduleAccess(schedule, user);

    this.assertEditable(schedule.status);

    const sourceStart = this.parseDateUtc(dto.sourceStartDate);
    const targetStart = this.parseDateUtc(dto.targetStartDate);
    const sourceEnd = new Date(sourceStart.getTime() + 6 * 86_400_000);
    const sourceEntries = await this.prisma.workScheduleEntry.findMany({
      where: {
        scheduleId,
        date: { gte: sourceStart, lte: sourceEnd },
        ...(dto.userIds?.length ? { userId: { in: dto.userIds } } : {}),
      },
    });
    const rotation = dto.rotationSteps ?? 0;
    if (
      rotation &&
      (!dto.userIds ||
        dto.userIds.length < 2 ||
        new Set(dto.userIds).size !== dto.userIds.length)
    ) {
      throw new BadRequestException(
        'Para rotar indica al menos dos colaboradores distintos en el orden deseado.',
      );
    }
    const entries = sourceEntries
      .map((src) => ({
        ...src,
        userId:
          rotation && dto.userIds
            ? dto.userIds[
                (dto.userIds.indexOf(src.userId) + rotation) %
                  dto.userIds.length
              ]
            : src.userId,
        date: this.toDateKey(
          new Date(
            src.date.getTime() + targetStart.getTime() - sourceStart.getTime(),
          ),
        ),
      }))
      .filter((src) => {
        const date = this.parseDateUtc(src.date);
        return (
          date.getUTCFullYear() === schedule.year &&
          date.getUTCMonth() + 1 === schedule.month
        );
      })
      .map((src) => ({
        userId: src.userId,
        date: src.date,
        isOff: src.isOff,
        shiftTemplateId: src.shiftTemplateId ?? undefined,
        startTime: src.startTime ?? undefined,
        endTime: src.endTime ?? undefined,
        breakMinutes: src.breakMinutes,
        notes: src.notes ?? undefined,
      }));
    if (!entries.length)
      throw new BadRequestException(
        'No hay turnos para copiar al mes destino.',
      );
    const result = await this.upsertEntries(scheduleId, { entries }, user);
    return { success: true, clonedCount: result.updated };
  }

  async confirmAllAttendance(scheduleId: string, user: ICurrentUser) {
    return this.prisma.$transaction(async (tx) => {
      const schedule = await this.lockSchedule(tx, scheduleId);
      this.assertScheduleAccess(schedule, user);
      if (schedule.status !== WorkScheduleStatus.PUBLISHED) {
        throw new BadRequestException(
          'La asistencia se confirma en una malla publicada.',
        );
      }
      const pending = await tx.workScheduleEntry.findMany({
        where: { scheduleId, isOff: false, actualMinutes: null },
        select: { entryId: true, userId: true, date: true, netHours: true },
      });
      if (!pending.length)
        return { success: true, confirmed: 0, skippedAbsences: 0 };
      const absences = await tx.leaveRequest.findMany({
        where: {
          userId: { in: [...new Set(pending.map((e) => e.userId))] },
          status: LeaveStatus.APPROVED,
          notTakenAt: null,
          esCompensada: false,
          startTime: null,
          endTime: null,
          startDate: {
            lte: new Date(
              Date.UTC(schedule.year, schedule.month, 0, 23, 59, 59, 999),
            ),
          },
          endDate: {
            gte: new Date(Date.UTC(schedule.year, schedule.month - 1, 1)),
          },
        },
        select: { userId: true, startDate: true, endDate: true },
      });
      const groups = new Map<number, string[]>();
      let skippedAbsences = 0;
      for (const entry of pending) {
        const day = this.toDateKey(entry.date);
        if (
          absences.some(
            (a) =>
              a.userId === entry.userId &&
              this.toDateKey(a.startDate) <= day &&
              this.toDateKey(a.endDate) >= day,
          )
        ) {
          skippedAbsences++;
          continue;
        }
        const minutes = Math.round(entry.netHours * 60);
        const ids = groups.get(minutes) ?? [];
        ids.push(entry.entryId);
        groups.set(minutes, ids);
      }
      const confirmedAt = new Date();
      let confirmed = 0;
      for (const [actualMinutes, entryIds] of groups) {
        const result = await tx.workScheduleEntry.updateMany({
          where: { scheduleId, entryId: { in: entryIds }, actualMinutes: null },
          data: { actualMinutes, confirmedAt, confirmedBy: user.userId },
        });
        confirmed += result.count;
      }
      return { success: true, confirmed, skippedAbsences };
    });
  }

  async confirmAttendance(
    scheduleId: string,
    entryId: string,
    actualMinutes: number,
    user: ICurrentUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const schedule = await this.lockSchedule(tx, scheduleId);
      this.assertScheduleAccess(schedule, user);
      if (schedule.status !== WorkScheduleStatus.PUBLISHED) {
        throw new BadRequestException(
          'La asistencia se confirma en una malla publicada.',
        );
      }
      const entry = await tx.workScheduleEntry.findFirst({
        where: { scheduleId, entryId, isOff: false },
      });
      if (!entry) throw new NotFoundException('Turno laboral no encontrado.');
      if (entry.liquidado)
        throw new BadRequestException(
          'El turno ya fue liquidado y no puede modificarse.',
        );
      return tx.workScheduleEntry.update({
        where: { entryId },
        data: {
          actualMinutes,
          confirmedAt: new Date(),
          confirmedBy: user.userId,
        },
      });
    });
  }

  async updateStatus(
    scheduleId: string,
    status: WorkScheduleStatus,
    user: ICurrentUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const schedule = await this.lockSchedule(tx, scheduleId);
      this.assertScheduleAccess(schedule, user);
      if (schedule.status === status) return schedule;
      const next: Record<WorkScheduleStatus, WorkScheduleStatus[]> = {
        DRAFT: [WorkScheduleStatus.PUBLISHED],
        PUBLISHED: [WorkScheduleStatus.CLOSED],
        CLOSED: [],
      };
      const reopen =
        user.role === Role.ADMIN && status === WorkScheduleStatus.DRAFT;
      if (!next[schedule.status].includes(status) && !reopen) {
        throw new BadRequestException('Transición de estado no permitida.');
      }
      if (reopen) {
        const paid = await tx.workScheduleEntry.count({
          where: { scheduleId, liquidado: true },
        });
        if (paid)
          throw new BadRequestException(
            'La malla tiene turnos liquidados y no puede reabrirse.',
          );
      }
      if (status === WorkScheduleStatus.CLOSED) {
        const unconfirmed = await tx.workScheduleEntry.count({
          where: { scheduleId, isOff: false, actualMinutes: null },
        });
        if (unconfirmed)
          throw new BadRequestException(
            'Confirma la asistencia de todos los turnos antes de cerrar.',
          );
      }
      const now = new Date();
      return tx.workSchedule.update({
        where: { scheduleId },
        data: {
          status,
          publishedAt:
            status === WorkScheduleStatus.DRAFT
              ? null
              : status === WorkScheduleStatus.PUBLISHED
                ? now
                : schedule.publishedAt,
          closedAt: status === WorkScheduleStatus.CLOSED ? now : null,
        },
      });
    });
  }
}
