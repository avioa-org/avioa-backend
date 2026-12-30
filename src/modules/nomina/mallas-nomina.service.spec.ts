import { BadRequestException } from '@nestjs/common';
import { MallasNominaService } from './mallas-nomina.service';

describe('MallasNominaService', () => {
  it('separa horas programadas y confirmadas y no duplica horas cuando domingo es festivo', async () => {
    const user = {
      userId: 'u1',
      name: 'Ana',
      documentNumber: '123',
      area: 'Servicio',
      legalEntity: 'Empresa',
    };
    const prisma = {
      workScheduleEntry: {
        findMany: jest.fn().mockResolvedValue([
          {
            entryId: 'e1',
            userId: 'u1',
            user,
            schedule: { status: 'PUBLISHED' },
            date: new Date('2026-12-20Z'),
            isOff: false,
            netHours: 7,
            actualMinutes: 360,
            isSunday: true,
            isHoliday: true,
            liquidado: false,
            periodoLiquidado: null,
          },
          {
            entryId: 'e2',
            userId: 'u1',
            user,
            schedule: { status: 'DRAFT' },
            date: new Date('2026-12-21Z'),
            isOff: false,
            netHours: 7,
            actualMinutes: null,
            isSunday: false,
            isHoliday: false,
            liquidado: false,
            periodoLiquidado: null,
          },
        ]),
      },
      leaveRequest: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new MallasNominaService(
      prisma as never,
      { consolidar: jest.fn().mockResolvedValue([]) } as never,
    );
    const [row] = await service.resumen({
      desde: '2026-12-01',
      hasta: '2026-12-31',
    });
    expect(row.horasProgramadas).toBe(14);
    expect(row.horasTrabajadas).toBe(6);
    expect(row.horasDominicalesFestivas).toBe(6);
    expect(row.cantidadDominicales).toBe(1);
    expect(row.cantidadFestivos).toBe(1);
    expect(row.turnos).toHaveLength(2);
    expect(row.turnos[0]).toMatchObject({ confirmado: true, estadoMalla: 'PUBLISHED' });
    expect(row.turnos[1]).toMatchObject({ confirmado: false, estadoMalla: 'DRAFT', horasProgramadas: 7 });
  });

  it('rechaza periodos inválidos antes de consultar', async () => {
    const service = new MallasNominaService({} as never, {} as never);
    await expect(
      service.resumen({ desde: '2026-02-30', hasta: '2026-03-01' }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.resumen({ desde: '2026-03-02', hasta: '2026-03-01' }),
    ).rejects.toThrow(BadRequestException);
  });
});
