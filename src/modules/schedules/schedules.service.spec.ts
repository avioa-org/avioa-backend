import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Role, WorkScheduleStatus } from 'generated/prisma/enums';
import { SchedulesService } from './schedules.service';

describe('SchedulesService', () => {
  const service = new SchedulesService({} as never);

  it('confirma al guardar las horas netas y deja los descansos sin asistencia', async () => {
    const schedule = { scheduleId: 'malla', leaderId: 'lider', status: WorkScheduleStatus.DRAFT, year: 2027, month: 1 };
    const upsert = jest.fn().mockResolvedValue({});
    const tx = {
      $queryRaw: jest.fn(),
      workSchedule: { findUnique: jest.fn().mockResolvedValue(schedule) },
      workScheduleEntry: { findMany: jest.fn().mockResolvedValue([]), upsert },
    };
    const prisma = {
      workSchedule: { findUnique: jest.fn().mockResolvedValue(schedule) },
      workScheduleMember: { findMany: jest.fn().mockResolvedValue([{ userId: 'u1' }]) },
      leaveRequest: { findMany: jest.fn().mockResolvedValue([]) },
      workScheduleEntry: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: (fn: (client: typeof tx) => unknown) => fn(tx),
    };
    const schedules = new SchedulesService(prisma as never);
    await schedules.upsertEntries('malla', { entries: [
      { userId: 'u1', date: '2027-01-04', startTime: '07:00', endTime: '15:00', breakMinutes: 60 },
      { userId: 'u1', date: '2027-01-05', isOff: true },
    ] }, { userId: 'lider', role: Role.LEADER } as never);
    expect(upsert.mock.calls[0][0].create).toMatchObject({
      actualMinutes: 420, confirmedBy: 'lider', confirmedAt: expect.any(Date),
    });
    expect(upsert.mock.calls[1][0].create).toMatchObject({
      isOff: true, actualMinutes: null, confirmedBy: null, confirmedAt: null,
    });
    expect(upsert.mock.calls[0][0].update).toMatchObject({ actualMinutes: 420, confirmedBy: 'lider' });
  });

  it('descuenta el almuerzo y conserva los turnos cortos', () => {
    expect(service['calcularHorasNetas']('07:00', '15:00', 60)).toBe(7);
    expect(service['calcularHorasNetas']('08:30', '17:30', 60)).toBe(8);
    expect(service['calcularHorasNetas']('09:00', '13:00', 0)).toBe(4);
    expect(() => service['calcularHorasNetas']('09:00', '10:00', 90)).toThrow(
      BadRequestException,
    );
  });

  it('identifica domingos y festivos colombianos', () => {
    const cache = new Map<number, Set<string>>();
    expect(
      service['getDayFlags'](new Date('2026-12-25T00:00:00Z'), cache),
    ).toEqual({ isSunday: false, isHoliday: true });
    expect(
      service['getDayFlags'](new Date('2027-01-03T00:00:00Z'), cache),
    ).toEqual({ isSunday: true, isHoliday: false });
  });

  it('rechaza fechas inexistentes', () => {
    expect(() => service['parseDateUtc']('2026-02-30')).toThrow(
      BadRequestException,
    );
  });

  it('agrega empleados activos de cualquier área al borrador del responsable', async () => {
    const createMany = jest.fn().mockResolvedValue({ count: 1 });
    const findEmployees = jest
      .fn()
      .mockResolvedValue([{ userId: 'otra-area' }]);
    const tx = {
      $queryRaw: jest.fn(),
      workSchedule: {
        findUnique: jest.fn().mockResolvedValue({
          scheduleId: 'malla',
          leaderId: 'responsable',
          status: WorkScheduleStatus.DRAFT,
        }),
      },
      user: { findMany: findEmployees },
      workScheduleMember: { createMany },
    };
    const prisma = {
      $transaction: (fn: (client: typeof tx) => unknown) => fn(tx),
    };
    const schedules = new SchedulesService(prisma as never);
    await schedules.addMembers('malla', ['otra-area'], {
      userId: 'responsable',
      role: Role.LEADER,
    } as never);
    expect(findEmployees.mock.calls[0][0].where).not.toHaveProperty('leaderId');
    expect(createMany).toHaveBeenCalledWith({
      data: [{ scheduleId: 'malla', userId: 'otra-area' }],
      skipDuplicates: true,
    });
  });

  it('restringe a empleados con permiso a agregarse únicamente a sí mismos', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const schedules = new SchedulesService({
      user: { findMany },
    } as never);
    const employee = { userId: 'yo', role: Role.EMPLOYEE, isLeader: false } as never;
    await schedules.searchEmployees('', employee);
    expect(findMany.mock.calls[0][0].where).toMatchObject({ userId: 'yo' });
    await expect(schedules.addMembers('malla', ['yo', 'otro'], employee))
      .rejects.toThrow(ForbiddenException);
  });

  it.each([
    { role: Role.ADMIN, isLeader: false },
    { role: Role.LEADER, isLeader: false },
    { role: Role.EMPLOYEE, isLeader: true },
  ])('permite buscar otros empleados a administradores y líderes %s', async (roleInfo) => {
    const findMany = jest.fn().mockResolvedValue([]);
    const schedules = new SchedulesService({ user: { findMany } } as never);
    await schedules.searchEmployees('', { userId: 'yo', ...roleInfo } as never);
    expect(findMany.mock.calls[0][0].where).not.toHaveProperty('userId');
  });

  it('impide modificar la malla de otro responsable', async () => {
    const tx = {
      $queryRaw: jest.fn(),
      workSchedule: {
        findUnique: jest.fn().mockResolvedValue({
          scheduleId: 'malla',
          leaderId: 'otro',
          status: WorkScheduleStatus.DRAFT,
        }),
      },
    };
    const prisma = {
      $transaction: (fn: (client: typeof tx) => unknown) => fn(tx),
    };
    const schedules = new SchedulesService(prisma as never);
    await expect(
      schedules.addMembers('malla', ['empleado'], {
        userId: 'responsable',
        role: Role.LEADER,
      } as never),
    ).rejects.toThrow(ForbiddenException);
  });

  it('confirma solo pendientes y omite ausencias aprobadas de jornada completa', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const tx = {
      $queryRaw: jest.fn(),
      workSchedule: {
        findUnique: jest.fn().mockResolvedValue({
          scheduleId: 'malla',
          leaderId: 'responsable',
          status: WorkScheduleStatus.PUBLISHED,
          year: 2027,
          month: 1,
        }),
      },
      workScheduleEntry: {
        findMany: jest.fn().mockResolvedValue([
          {
            entryId: 'e1',
            userId: 'u1',
            date: new Date('2027-01-04T00:00:00Z'),
            netHours: 7.33,
          },
          {
            entryId: 'e2',
            userId: 'u2',
            date: new Date('2027-01-05T00:00:00Z'),
            netHours: 7,
          },
        ]),
        updateMany,
      },
      leaveRequest: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            {
              userId: 'u2',
              startDate: new Date('2027-01-05T00:00:00Z'),
              endDate: new Date('2027-01-05T00:00:00Z'),
            },
          ]),
      },
    };
    const prisma = {
      $transaction: (fn: (client: typeof tx) => unknown) => fn(tx),
    };
    const schedules = new SchedulesService(prisma as never);
    const result = await schedules.confirmAllAttendance('malla', {
      userId: 'responsable',
      role: Role.EMPLOYEE,
    } as never);
    expect(result).toEqual({ success: true, confirmed: 1, skippedAbsences: 1 });
    expect(tx.workScheduleEntry.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { scheduleId: 'malla', isOff: false, actualMinutes: null },
      }),
    );
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          scheduleId: 'malla',
          entryId: { in: ['e1'] },
          actualMinutes: null,
        },
        data: expect.objectContaining({
          actualMinutes: 440,
          confirmedBy: 'responsable',
        }),
      }),
    );
  });

  it('rechaza la confirmación masiva de mallas sin publicar', async () => {
    const tx = {
      $queryRaw: jest.fn(),
      workSchedule: {
        findUnique: jest.fn().mockResolvedValue({
          leaderId: 'responsable',
          status: WorkScheduleStatus.DRAFT,
        }),
      },
    };
    const prisma = {
      $transaction: (fn: (client: typeof tx) => unknown) => fn(tx),
    };
    const schedules = new SchedulesService(prisma as never);
    await expect(
      schedules.confirmAllAttendance('malla', {
        userId: 'responsable',
        role: Role.EMPLOYEE,
      } as never),
    ).rejects.toThrow(BadRequestException);
  });
});
