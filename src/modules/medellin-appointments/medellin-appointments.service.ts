import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from 'generated/prisma/client';
import { PrismaService } from 'src/infrastructure/prisma/prisma.service';
import { CreateAppointmentDto } from './dto/create-appointment.dto';
import { UpdateAppointmentDto } from './dto/update-appointment.dto';
import { UpdateStatusDto } from './dto/update-status.dto';
import { EmailService } from 'src/infrastructure/email/email.infra';
import { GoogleCalendarService } from '../google-calendar/google-calendar.service';

type Actor = {
  userId: string;
  email: string;
  name: string;
  isManager: boolean;
};

const DEFAULT_HOURS = [
  { start: 0, end: 0 }, // Dom
  { start: 10, end: 19 }, // Lun
  { start: 10, end: 19 }, // Mar
  { start: 10, end: 19 }, // Mié
  { start: 10, end: 19 }, // Jue
  { start: 10, end: 19 }, // Vie
  { start: 10, end: 14 }, // Sáb
];

@Injectable()
export class MedellinAppointmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
    private readonly googleCalendar: GoogleCalendarService,
  ) {}

  private todayBogota(): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Bogota',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  }

  private validDate(v: string): boolean {
    return (
      /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v + 'T12:00:00Z'))
    );
  }

  private slotsFor(date: string, hours: any[], closed: string[]): string[] {
    if (closed.includes(date)) return [];
    const day = new Date(date + 'T12:00:00Z').getUTCDay();
    const h = hours[day];
    if (!h || (h.start === 0 && h.end === 0)) return [];
    return Array.from(
      { length: h.end - h.start },
      (_, i) => String(h.start + i).padStart(2, '0') + ':00',
    );
  }

  private futureSlot(date: string, time: string): boolean {
    const start = new Date(date + 'T' + time + ':00-05:00').getTime();
    return start > Date.now();
  }
  private async getSettings() {
    let settings = await this.prisma.medellinAppointmentSettings.findUnique({
      where: { id: 1 },
    });

    if (!settings) {
      settings = await this.prisma.medellinAppointmentSettings.create({
        data: {
          id: 1,
          hours: [
            { start: 0, end: 0 },
            { start: 10, end: 19 },
            { start: 10, end: 19 },
            { start: 10, end: 19 },
            { start: 10, end: 19 },
            { start: 10, end: 19 },
            { start: 10, end: 14 },
          ],
          closedDates: [],
        },
      });
    }

    const hours = settings.hours as any[];

    if (hours.length > 0 && typeof hours[0] === 'number') {
      return {
        ...settings,
        hours: [
          { start: 0, end: 0 },
          { start: 10, end: 19 },
          { start: 10, end: 19 },
          { start: 10, end: 19 },
          { start: 10, end: 19 },
          { start: 10, end: 19 },
          { start: 10, end: 14 },
        ],
        closedDates: [],
      };
    }

    return settings;
  }

  async getBoard(actor: Actor, date?: string, history?: string) {
    const d = date && this.validDate(date) ? date : this.todayBogota();
    const settings = await this.getSettings();
    const hours = settings.hours as any[];
    const closed = settings.closedDates;

    const where = actor.isManager
      ? { date: d }
      : { date: d, advisorId: actor.userId };

    const [rows, busy, upcoming] = await Promise.all([
      this.prisma.medellinAppointment.findMany({
        where,
        orderBy: [{ time: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.medellinAppointment.findMany({
        where: { date: d, status: { not: 'Cancelada' } },
        select: { time: true },
      }),
      this.prisma.medellinAppointment.findMany({
        where: {
          advisorId: actor.userId,
          date: { gte: this.todayBogota() },
          status: { notIn: ['Atendida', 'No asistió', 'Cancelada'] },
        },
        orderBy: [{ date: 'asc' }, { time: 'asc' }],
        take: 100,
      }),
    ]);

    let historyLogs: any[] = [];
    if (history) {
      const row = await this.prisma.medellinAppointment.findUnique({
        where: { id: history },
      });
      if (!row || (!actor.isManager && row.advisorId !== actor.userId)) {
        throw new NotFoundException('Cita no encontrada.');
      }
      const logs = await this.prisma.auditLog.findMany({
        where: { entityType: 'MedellinAppointment', entityId: history },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: { user: { select: { name: true } } },
      });
      historyLogs = logs.map((l) => ({
        id: l.auditLogId,
        action: l.action,
        by: l.user?.name ?? 'Sistema',
        at: l.createdAt.toISOString(),
        changes: l.changes,
      }));
    }

    return {
      date: d,
      settings: { hours, closedDates: closed },
      slots: this.slotsFor(d, hours, closed),
      busy: busy.map((b) => b.time),
      rows,
      upcoming,
      manager: actor.isManager,
      name: actor.name,
      history: historyLogs,
    };
  }

  async create(actor: Actor, dto: CreateAppointmentDto) {
    const settings = await this.getSettings();
    const slots = this.slotsFor(
      dto.date,
      settings.hours as any[],
      settings.closedDates,
    );

    if (!slots.includes(dto.time) || !this.futureSlot(dto.date, dto.time)) {
      throw new BadRequestException('Hora no disponible.');
    }

    const existing = await this.prisma.medellinAppointment.findFirst({
      where: { date: dto.date, time: dto.time, status: { not: 'Cancelada' } },
    });
    if (existing) throw new ConflictException('Esa hora ya está ocupada.');

    let finalMeetUrl = dto.meetUrl;

    if (dto.modality === 'Virtual' && !finalMeetUrl) {
      try {
        finalMeetUrl = await this.googleCalendar.createMeetEvent(
          dto.date,
          dto.time,
          dto.client,
        );
      } catch (error) {
        console.error('Error al crear Meet, se guardará sin link:', error);
      }
    }

    const row = await this.prisma.medellinAppointment.create({
      data: {
        ...dto,
        meetUrl: finalMeetUrl,
        phone: dto.phone ?? '',
        notes: dto.notes ?? '',
        quotation: dto.quotation ?? '',
        advisorId: actor.userId,
        advisorName: actor.name,
        updatedById: actor.userId,
      },
    });

    // DISPARO DEL CORREO
    if (row.modality === 'Virtual' && row.meetUrl) {
      this.sendMeetEmail(row, actor.email).catch(console.error);
    }

    return { ok: true, id: row.id, meetUrl: row.meetUrl };
  }

  private async sendMeetEmail(appointment: any, advisorEmail: string) {
    try {
      const html = `
        <h2>Nueva Cita Virtual Agendada</h2>
        <p><strong>Cliente:</strong> ${appointment.client}</p>
        <p><strong>Asesor:</strong> ${appointment.advisorName}</p>
        <p><strong>Fecha:</strong> ${appointment.date}</p>
        <p><strong>Hora:</strong> ${appointment.time}</p>
        <p><strong>Enlace de la reunión:</strong> <a href="${appointment.meetUrl}">${appointment.meetUrl}</a></p>
        <p><strong>Notas:</strong> ${appointment.notes}</p>
        <br/>
        <p><em>Este enlace fue generado automáticamente por el portal. Por favor, únelo a la reunión a la hora indicada.</em></p>
      `;

      await this.emailService.send(
        [advisorEmail, 'lidercomercialavioa@gmail.com'],
        `Cita Virtual: ${appointment.client} - ${appointment.date}`,
        html,
      );
    } catch (error) {
      console.error('Error enviando correo de Meet:', error);
    }
  }

  async update(actor: Actor, id: string, dto: UpdateAppointmentDto) {
    const row = await this.prisma.medellinAppointment.findUnique({
      where: { id },
    });
    if (!row || (!actor.isManager && row.advisorId !== actor.userId)) {
      throw new NotFoundException('Cita no encontrada.');
    }
    if (row.revision !== dto.revision)
      throw new ConflictException('La cita cambió, actualiza.');
    if (row.status !== 'Confirmada')
      throw new BadRequestException('Solo se editan confirmadas.');

    const updated = await this.prisma.medellinAppointment.update({
      where: { id },
      data: { ...dto, revision: { increment: 1 }, updatedById: actor.userId },
    });
    return { ok: true, id };
  }

  async updateStatus(actor: Actor, id: string, dto: UpdateStatusDto) {
    const row = await this.prisma.medellinAppointment.findUnique({
      where: { id },
    });
    if (!row || (!actor.isManager && row.advisorId !== actor.userId)) {
      throw new NotFoundException('Cita no encontrada.');
    }
    if (row.revision !== dto.revision)
      throw new ConflictException('La cita cambió, actualiza.');

    if (!actor.isManager) {
      if (
        dto.status !== 'Cancelada' ||
        row.status !== 'Confirmada' ||
        !this.futureSlot(row.date, row.time)
      ) {
        throw new ForbiddenException(
          'Solo puedes cancelar tus citas confirmadas futuras.',
        );
      }
    }

    const updated = await this.prisma.medellinAppointment.update({
      where: { id },
      data: {
        status: dto.status,
        receptionNote: actor.isManager
          ? (dto.receptionNote ?? row.receptionNote)
          : row.receptionNote,
        revision: { increment: 1 },
        updatedById: actor.userId,
      },
    });
    return { ok: true, id };
  }

  async updateSettings(dto: any) {
    const updated = await this.prisma.medellinAppointmentSettings.upsert({
      where: { id: 1 },
      create: {
        id: 1,
        hours: dto.hours as unknown as Prisma.InputJsonValue,
        closedDates: dto.closedDates ?? [],
      },
      update: {
        hours: dto.hours as unknown as Prisma.InputJsonValue,
        closedDates: dto.closedDates ?? [],
      },
    });

    console.log('GUARDADO EN DB:', updated);
    return { ok: true };
  }
}
