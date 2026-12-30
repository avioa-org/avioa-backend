import {
  blockQuery,
  commercialBlock,
  durationInDays,
  filterBlocks,
} from './block-query';
import { routeIssues } from './block-route';
import { blockInput } from '../contracts';

const block = {
  code: 'ABC123',
  origin: 'BOG',
  destination: 'CTG',
  departDate: '2026-12-30',
  returnDate: '2027-01-02',
  departTime: '08:00',
  returnTime: '17:00',
  flight: 'AV123',
  available: 8,
  drive: { price: 450000, adjustmentReason: 'interno' },
  members: [{ passenger: 'Privado' }],
  paidBy: 'Privado',
};

describe('consultas de bloqueos', () => {
  it('filtra por fechas inclusivas y duración en días calendario', () => {
    expect(durationInDays(block)).toBe(4);
    const query = blockQuery.parse({
      from: '2026-12-30',
      to: '2026-12-30',
      minDuration: '4',
      maxDuration: '4',
    });
    expect(filterBlocks([block], query)).toEqual([block]);
    expect(
      filterBlocks([block], blockQuery.parse({ durationDays: '3' })),
    ).toEqual([]);
    expect(blockQuery.safeParse({ from: '2026-02-30' }).success).toBe(false);
    expect(
      blockQuery.safeParse({ minDuration: '5', maxDuration: '2' }).success,
    ).toBe(false);
    expect(
      durationInDays({ departDate: '2026-01-01', returnDate: '' }),
    ).toBeNull();
  });

  it('solo expone campos comerciales aunque el bloqueo tenga datos internos', () => {
    expect(commercialBlock(block)).toEqual({
      origin: 'BOG',
      destination: 'CTG',
      departDate: '2026-12-30',
      returnDate: '2027-01-02',
      departTime: '08:00',
      returnTime: '17:00',
      flight: 'AV123',
      durationDays: 4,
      price: 450000,
      available: 8,
    });
    expect(commercialBlock({ ...block, drive: null }).price).toBeNull();
  });

  it('rechaza rutas vacías o iguales al guardar e importar JSON', () => {
    const data = {
      ...block,
      title: 'Vuelo',
      capacity: 20,
      notes: '',
      aliases: [],
    };
    expect(blockInput.safeParse(data).success).toBe(true);
    expect(blockInput.safeParse({ ...data, origin: '  ' }).success).toBe(false);
    expect(blockInput.safeParse({ ...data, destination: 'bog' }).success).toBe(
      false,
    );
    expect(
      routeIssues({ origin: ' San Andrés ', destination: 'SAN ANDRES' }),
    ).toHaveLength(1);
  });
});
