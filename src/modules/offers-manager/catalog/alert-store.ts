import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { PrismaService } from 'src/infrastructure/prisma/prisma.service';
import type { Feed } from './extraordinary-feed';
export const enabled = () => process.env.AVIOA_V62 === '1';
const states = [
  'Nueva',
  'En revisión',
  'Tarifa verificada',
  'Oferta comercial creada',
  'Descartada',
  'Precio actualizado',
];
const idFor = (key: string) => createHash('sha256').update(key).digest('hex');

export async function remember(db: PrismaService, feed: Feed) {
  if (!enabled() || !feed.items.length) return;
  const records = feed.items.map((card) => ({ id: idFor(card.key), card }));
  await db.$executeRaw`
 WITH added AS (
   INSERT INTO avioa_v62_alert(id,day,card)
   SELECT id,${feed.day}::date,card FROM jsonb_to_recordset(${JSON.stringify(records)}::jsonb) AS t(id text,card jsonb)
   ON CONFLICT DO NOTHING RETURNING id,card,created
 )
 INSERT INTO avioa_v62_job(alert,hours,due)
 SELECT id,h,created+h*interval '1 hour' FROM added CROSS JOIN unnest(array[2,6,24,48]) AS slots(h)
 WHERE (card->>'priority')::boolean
 AND (card->>'departure')::date > ((created+h*interval '1 hour') AT TIME ZONE 'America/Bogota')::date
 ON CONFLICT DO NOTHING`;
}
export async function listAlerts(
  db: PrismaService,
  feed: Feed,
  history: boolean,
  badge: boolean,
  canUpdate: boolean,
) {
  const live = feed.items.map((x) => ({ ...x, alertId: idFor(x.key) }));
  if (!enabled())
    return {
      ...feed,
      items: history
        ? []
        : badge
          ? live
              .filter((x) => x.priority)
              .map((x) => ({ key: x.key, attention: x.attention }))
          : live,
      managed: false,
      canUpdate: false,
    };
  await remember(db, feed);
  const ids = JSON.stringify(live.map((x) => x.alertId));
  const rows = await db.$queryRaw<any[]>`
 SELECT a.id AS "alertId",a.day::text AS "detectedDay",a.card,a.state,a.actor,a.version,a.events,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('hours',j.hours,'due',j.due,'result',j.result) ORDER BY j.hours)
 FROM avioa_v62_job j WHERE j.alert=a.id),'[]'::jsonb) AS checks
 FROM avioa_v62_alert a
 WHERE CASE WHEN ${history}::boolean THEN a.day BETWEEN ${feed.day}::date-29 AND ${feed.day}::date
 ELSE a.id IN (SELECT jsonb_array_elements_text(${ids}::jsonb)) END
 ORDER BY a.created DESC,a.id`;
  const byId = new Map(
    rows.map(({ card, ...details }) => [
      details.alertId,
      { ...card, ...details },
    ]),
  );
  const items = history
    ? [...byId.values()]
    : live.map((c) => byId.get(c.alertId)).filter(Boolean);
  return {
    ...feed,
    managed: true,
    canUpdate,
    items: badge
      ? items
          .filter(
            (x) =>
              x.priority &&
              !['Descartada', 'Oferta comercial creada'].includes(x.state),
          )
          .map((x) => ({ key: x.key, attention: x.attention }))
      : items,
  };
}

export async function setStatus(
  db: PrismaService,
  body: Record<string, unknown>,
  actor: string,
) {
  const { alertId, state, version } = body ?? {};
  if (
    !enabled() ||
    typeof alertId !== 'string' ||
    !/^[0-9a-f]{64}$/.test(alertId) ||
    typeof state !== 'string' ||
    !states.includes(state) ||
    !Number.isSafeInteger(version)
  )
    throw new BadRequestException('Cambio de estado inválido');
  const count = await db.$executeRaw`
 UPDATE avioa_v62_alert SET state=${state}, actor=${actor},version=version+1,
 events=events||jsonb_build_array(jsonb_build_object('state',${state}::text,'actor',${actor}::text,'at',now()))
 WHERE id=${alertId} AND version=${version}::int AND state<>${state}`;
  if (count !== 1)
    throw new ConflictException(
      'La alerta cambió. Actualiza antes de continuar.',
    );
  return { ok: true };
}
