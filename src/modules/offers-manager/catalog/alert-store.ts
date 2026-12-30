import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import type { PrismaService } from 'src/infrastructure/prisma/prisma.service';
import type { Feed } from './extraordinary-feed';
export const enabled = () => process.env.AVIOA_V64 === '1';
const reasons = [
  'Vuelo no disponible',
  'Hotel no disponible',
  'Precio mayor',
  'Cambió la alimentación o habitación',
  'Enlace roto',
  'Otro motivo',
];
export async function remember(db: PrismaService, feed: Feed) {
  if (!enabled()) return;
  const records = feed.items
    .filter((x) => x.priority && x.price * 100 <= x.previous * 85)
    .map((card) => ({
      id: createHash('sha256')
        .update(
          JSON.stringify([
            card.origin,
            card.airport,
            card.code,
            card.departure,
            card.returnDate,
            card.nights,
            card.board
              .normalize('NFC')
              .trim()
              .toUpperCase()
              .replace(/\s+/g, ' '),
            card.transfer,
          ]),
        )
        .digest('hex'),
      card,
    }));
  // A later capture may be missing from the rolling winners because it set yesterday's low.
  if (feed.observations?.size) {
    const active = await db.$queryRaw<
      { id: string; candidate: Record<string, any> }[]
    >`
    SELECT id,candidate FROM avioa_v64 WHERE phase='Disponible' AND NOT manual AND NOT reported
    AND lease IS NULL AND (candidate->>'departure')::date>${feed.day}::date`;
    for (const { id, candidate: c } of active) {
      const row = feed.observations.get(
        JSON.stringify([c.comparable, c.departure, c.returnDate]),
      );
      if (!row || row.id <= c.id || row.commercial <= 0) continue;
      const patch = {
        id: row.id,
        price: Math.round(row.commercial),
        flightUrl: row.link_vuelo,
        hotelUrl: row.deeplink_hotel,
        fixedServices: row.fixedServices,
        taxPercent: row.taxPercent,
      };
      await db.$executeRaw`UPDATE avioa_v64 SET candidate=candidate||${JSON.stringify(patch)}::jsonb,due=now(),
       expires=CASE WHEN ${patch.price}::numeric*100>(candidate->>'previous')::numeric*85 THEN now() ELSE expires END
       WHERE id=${id} AND phase='Disponible' AND NOT manual AND NOT reported AND lease IS NULL
       AND (candidate->>'id')::bigint<${row.id}::bigint`;
    }
  }
  if (!records.length) return;
  await db.$executeRaw`
 INSERT INTO avioa_v64(id,day,candidate)
 SELECT id,${feed.day}::date,card FROM jsonb_to_recordset(${JSON.stringify(records)}::jsonb) AS t(id text,card jsonb)
 WHERE (card->>'departure')::date>(now() AT TIME ZONE 'America/Bogota')::date
 ON CONFLICT DO NOTHING`;
}
export async function requestCheck(
  db: PrismaService,
  body: Record<string, unknown>,
  actor: string,
) {
  const { alertId, version } = validate(body);
  const [r] = await db.$queryRaw<
    { ok: boolean }[]
  >`SELECT avioa64_request(${alertId},${version}::int,${actor}) AS ok`;
  if (!r.ok) throw new ConflictException('Oferta vencida o modificada');
  return { ok: true };
}
export async function activity(
  db: PrismaService,
  body: Record<string, unknown>,
  actor: string,
) {
  const { alertId, version } = validate(body);
  const label =
    body.action === 'copy'
      ? 'Copió la oferta'
      : body.action === 'view'
        ? 'Consultó la tarjeta'
        : '';
  if (!label) throw new BadRequestException('Actividad inválida');
  await db.$executeRaw`UPDATE avioa_v64 SET events=events||jsonb_build_array(jsonb_build_object(
 'state',${label}::text,'actor',${actor}::text,'at',now(),'revision',version))
 WHERE id=${alertId} AND version=${version}::int AND phase='Disponible' AND expires>now()
 AND NOT EXISTS (SELECT FROM jsonb_array_elements(events) e WHERE e->>'state'=${label}
 AND e->>'actor'=${actor} AND e->>'revision'=version::text)`;
  return { ok: true };
}
export async function listAlerts(
  db: PrismaService,
  feed: Feed,
  history: boolean,
  badge: boolean,
  canUpdate: boolean,
  canHistory = false,
) {
  const info = {
    day: feed.day,
    latest: feed.latest,
    samples: feed.samples,
    checkedAt: feed.checkedAt,
    protocol: 64,
    items: [],
    managed: enabled(),
    canUpdate,
    canHistory,
  };
  if (!enabled() || badge) return info;
  if (history && !canHistory)
    throw new ForbiddenException('Histórico restringido');
  const rows = history
    ? await db.$queryRaw<any[]>`
 SELECT id,day::text AS day,coalesce(verified,candidate) AS card,state,version,checked,expires,
 CASE WHEN (candidate->>'departure')::date<=(now() AT TIME ZONE 'America/Bogota')::date THEN 'Archivada'
 WHEN phase='Disponible' AND expires<=now() THEN 'Vencida' ELSE phase END AS phase,
 events
 FROM avioa_v64 WHERE phase<>'Archivada' OR day>=${feed.day}::date-29 OR checked>now()-interval '30 days' ORDER BY created DESC`
    : await db.$queryRaw<any[]>`
 SELECT id,day::text AS day,verified AS card,manual,state,version,checked,expires,phase
 FROM avioa_v64_live ORDER BY (verified->>'drop')::numeric DESC`;
  const items = rows.map((r) => {
    delete r.card.floors;
    delete r.card.retryFlight;
    if (r.card.alternatives)
      r.card.alternatives = r.card.alternatives.filter(
        (x: any) => x.price > 0 && x.price * 100 <= x.previous * 85,
      );
    const key = feed.day + '|' + r.id + '|' + r.card.price;
    if (badge) return { key, attention: r.card.attention, expires: r.expires };
    return {
      ...r.card,
      key,
      alertId: r.id,
      pending: !!r.manual,
      detectedDay: r.day,
      version: r.version,
      state: r.state,
      checked: r.checked,
      expires: r.expires,
      phase: r.phase,
      events: r.events,
    };
  });
  return { ...info, items };
}
function validate(body: Record<string, unknown>) {
  const { alertId, version } = body ?? {};
  if (
    !enabled() ||
    typeof alertId !== 'string' ||
    !/^[a-f0-9]{64}$/.test(alertId) ||
    !Number.isSafeInteger(version) ||
    Number(version) < 0 ||
    Number(version) > 2147483647
  )
    throw new BadRequestException('Alerta inválida');
  return { alertId, version: Number(version) };
}
export async function reportAlert(
  db: PrismaService,
  body: Record<string, unknown>,
  actor: string,
) {
  const { alertId, version } = validate(body);
  const reason = body.reason;
  if (typeof reason !== 'string' || !reasons.includes(reason))
    throw new BadRequestException('Motivo inválido');
  const [r] = await db.$queryRaw<
    { ok: boolean }[]
  >`SELECT avioa64_report(${alertId},${version}::int,${actor},${reason}) AS ok`;
  if (!r.ok) throw new ConflictException('La oferta cambió o venció');
  return { ok: true };
}
export async function setStatus(
  db: PrismaService,
  body: Record<string, unknown>,
  actor: string,
) {
  const { alertId, version } = validate(body);
  const state = body.state;
  if (
    typeof state !== 'string' ||
    !['Nueva', 'En revisión', 'Oferta comercial creada', 'Descartada'].includes(
      state,
    )
  )
    throw new BadRequestException('Estado inválido');
  const count = await db.$executeRaw`
 UPDATE avioa_v64 SET state=${state},version=version+1,
 phase=CASE WHEN ${state}::text IN ('Descartada','Oferta comercial creada') THEN 'Archivada' ELSE phase END,
 events=events||jsonb_build_array(jsonb_build_object('state',${state}::text,'actor',${actor}::text,'at',now()))
 WHERE id=${alertId} AND version=${version}::int AND phase='Disponible' AND expires>now() AND state<>${state}`;
  if (count !== 1) throw new ConflictException('Actualiza la oferta');
  return { ok: true };
}
