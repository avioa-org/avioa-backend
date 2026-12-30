import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { PrismaService } from 'src/infrastructure/prisma/prisma.service';
import type { Feed } from './extraordinary-feed';
export const enabled = () => process.env.AVIOA_V63 === '1';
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
    .filter((x) => x.priority)
    .map((card) => ({
      id: createHash('sha256')
        .update(
          JSON.stringify([
            feed.day,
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
  if (!records.length) return;
  await db.$executeRaw`
 WITH incoming AS (SELECT id,card FROM jsonb_to_recordset(${JSON.stringify(records)}::jsonb) AS t(id text,card jsonb)),
 retired AS (
 UPDATE avioa_v63 a SET phase='Archivada',lease=NULL
 FROM incoming i WHERE a.day<${feed.day}::date AND a.phase<>'Archivada'
 AND a.created>now()-interval '24 hours'
 AND a.candidate->>'origin'=i.card->>'origin' AND a.candidate->>'airport'=i.card->>'airport'
 AND a.candidate->>'departure'=i.card->>'departure' AND a.candidate->>'returnDate'=i.card->>'returnDate'
 AND a.candidate->>'code'=i.card->>'code' AND a.candidate->>'board'=i.card->>'board'
 AND a.candidate->>'nights'=i.card->>'nights' AND a.candidate->>'transfer'=i.card->>'transfer')
 INSERT INTO avioa_v63(id,day,candidate)
 SELECT id,${feed.day}::date,card FROM incoming
 WHERE (card->>'departure')::date>(now() AT TIME ZONE 'America/Bogota')::date
 ON CONFLICT DO NOTHING`;
}
export async function listAlerts(
  db: PrismaService,
  feed: Feed,
  history: boolean,
  badge: boolean,
  canUpdate: boolean,
) {
  const info = {
    ...feed,
    protocol: 63,
    items: [],
    managed: enabled(),
    canUpdate,
  };
  if (!enabled()) return info;
  const rows = history
    ? await db.$queryRaw<any[]>`
 SELECT id,day::text AS day,coalesce(verified,candidate) AS card,state,version,checked,expires,
 CASE WHEN created<=now()-interval '24 hours' OR (candidate->>'departure')::date<=(now() AT TIME ZONE 'America/Bogota')::date THEN 'Archivada'
 WHEN phase='Disponible' AND expires<=now() THEN 'Vencida' ELSE phase END AS phase,
 CASE WHEN ${canUpdate} THEN events ELSE '[]'::jsonb END AS events
 FROM avioa_v63 WHERE day>=${feed.day}::date-29 AND (${canUpdate} OR verified IS NOT NULL) ORDER BY created DESC`
    : await db.$queryRaw<any[]>`
 SELECT id,day::text AS day,verified AS card,state,version,checked,expires,phase
 FROM avioa_v63_live ORDER BY (verified->>'drop')::numeric DESC`;
  const items = rows.map((r) => {
    delete r.card.floors;
    const key = feed.day + '|' + r.id + '|' + r.card.price;
    if (badge) return { key, attention: r.card.attention, expires: r.expires };
    return {
      ...r.card,
      key,
      alertId: r.id,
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
  >`SELECT avioa63_report(${alertId},${version}::int,${actor},${reason}) AS ok`;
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
 UPDATE avioa_v63 SET state=${state},version=version+1,
 phase=CASE WHEN ${state}::text IN ('Descartada','Oferta comercial creada') THEN 'Archivada' ELSE phase END,
 events=events||jsonb_build_array(jsonb_build_object('state',${state}::text,'actor',${actor}::text,'at',now()))
 WHERE id=${alertId} AND version=${version}::int AND phase='Disponible' AND expires>now() AND state<>${state}`;
  if (count !== 1) throw new ConflictException('Actualiza la oferta');
  return { ok: true };
}
