import { z } from 'zod';

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const time = Date.parse(value);
    return (
      Number.isFinite(time) &&
      new Date(time).toISOString().slice(0, 10) === value
    );
  });
const days = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.number().int().min(1).max(3660));
const optionalText = z.string().trim().min(1).max(200).optional();

export const blockQuery = z
  .object({
    code: optionalText,
    origin: optionalText,
    destination: optionalText,
    departDate: day.optional(),
    from: day.optional(),
    to: day.optional(),
    durationDays: days.optional(),
    minDuration: days.optional(),
    maxDuration: days.optional(),
    onlyAvailable: z.enum(['true', 'false']).optional(),
  })
  .refine(
    (q) => !q.from || !q.to || q.from <= q.to,
    'El rango de fechas es inválido.',
  )
  .refine(
    (q) => !q.minDuration || !q.maxDuration || q.minDuration <= q.maxDuration,
    'El rango de duración es inválido.',
  );

type Query = z.infer<typeof blockQuery>;
type QueryBlock = {
  code: string;
  origin: string;
  destination: string;
  departDate: string;
  returnDate: string;
  departTime: string;
  returnTime: string;
  flight: string;
  available: number | null;
  drive?: { price: number } | null;
};

export function durationInDays(
  block: Pick<QueryBlock, 'departDate' | 'returnDate'>,
) {
  const start = Date.parse(block.departDate);
  const end = Date.parse(block.returnDate);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start)
    return null;
  return Math.round((end - start) / 86400000) + 1;
}

export function filterBlocks<T extends QueryBlock>(blocks: T[], q: Query) {
  const contains = (value: string, search?: string) =>
    !search || value.toUpperCase().includes(search.toUpperCase());
  return blocks.filter((b) => {
    const duration = durationInDays(b);
    return (
      contains(b.code, q.code) &&
      contains(b.origin, q.origin) &&
      contains(b.destination, q.destination) &&
      (!q.departDate || b.departDate === q.departDate) &&
      (!q.from || b.departDate >= q.from) &&
      (!q.to || b.departDate <= q.to) &&
      (!q.durationDays || duration === q.durationDays) &&
      (!q.minDuration || (duration !== null && duration >= q.minDuration)) &&
      (!q.maxDuration || (duration !== null && duration <= q.maxDuration)) &&
      (q.onlyAvailable !== 'true' || (b.available !== null && b.available > 0))
    );
  });
}

// Construct the response explicitly so new internal fields cannot enter it.
export function commercialBlock(b: QueryBlock) {
  return {
    origin: b.origin,
    destination: b.destination,
    departDate: b.departDate,
    returnDate: b.returnDate,
    departTime: b.departTime,
    returnTime: b.returnTime,
    flight: b.flight,
    durationDays: durationInDays(b),
    price: b.drive?.price ?? null,
    available: b.available,
  };
}
