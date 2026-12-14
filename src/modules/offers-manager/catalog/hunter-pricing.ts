import { sameHunterOccupancy } from './hunter-occupancy';
import { flightFixedCharge, flightTaxBase } from './hunter-flight-charges';
// Port of recovered pure source. Types added at the JSON boundary; no DOM/runtime execution.
import { originalData } from '../config/offers-data-files';
const services = originalData('hunter-services');
const conditions = originalData('hunter-conditions');
import { datePretty, money } from '../domain/offer-message';
const HUNTER_SERVICES: any = services;
const HUNTER_MESSAGE_CONDITIONS: any = conditions;
// Original EXT-00008 ecFriendlyDate
function ecFriendlyDate(d: any): any {
  return datePretty(d) || d || 'Fecha por definir';
}
// Original EXT-00009 ecCurrency
function ecCurrency(v: any, c: any): any {
  return money(v, c || 'COP');
}
// Original EXT-00102 czNorm
function czNorm(v: any): any {
  return String(v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
// Original EXT-00104 czRouteIssue
function czRouteIssue(h: any, ps: any): any {
  if (!h) return '';
  const miami: any =
    /miami/i.test((h.nombre || '') + ' ' + (h.destino || '')) ||
    String(h.hotel_id) === '48491';
  if (
    miami &&
    (ps || h.paquetes || []).some((p: any) =>
      ['MCO', 'ORL', 'SFB'].includes(p.destino_aereo || p.destino_vuelo),
    )
  ) {
    return 'El hotel está en Miami, pero el vuelo llega a Orlando. Son ciudades distintas. Revisar y corregir el aeropuerto, el trayecto y el precio antes de utilizar la propuesta.';
  }
  return '';
}
// Original EXT-00107 czPlaceName
function czPlaceName(code: any): any {
  return (
    {
      MDE: 'Medellín',
      BOG: 'Bogotá',
      CLO: 'Cali',
      CTG: 'Cartagena',
      ADZ: 'San Andrés',
      PUJ: 'Punta Cana',
      MCO: 'Orlando',
      AUA: 'Aruba',
      CUN: 'Cancún',
      CUR: 'Curazao',
      MAD: 'Madrid',
      MBJ: 'Jamaica',
    }[code] || code
  );
}
// Original EXT-00108 czPrettyDestination
function czPrettyDestination(dest: any): any {
  const x: any = String(dest || '').trim();
  const k: any = czNorm(x);
  const names: any = {
    'punta cana': 'Punta Cana',
    cancun: 'Cancún',
    curazao: 'Curazao',
    'santa marta': 'Santa Marta',
    'ciudad de mexico': 'Ciudad de México',
    'los cabos': 'Los Cabos',
    'san andres': 'San Andrés',
    orlando: 'Orlando',
    madrid: 'Madrid',
    aruba: 'Aruba',
    jamaica: 'Jamaica',
  };
  return names[k] || x;
}
// Original EXT-00170 hunterHotelKey
const hunterHotelKey: any = (id: any) => String(id).trim().toUpperCase();
// Original EXT-00176 HUNTER_TRANSFER_AMOUNTS
const HUNTER_TRANSFER_AMOUNTS: any = new Map(
  HUNTER_SERVICES.transferGroups.flatMap((g: any) =>
    g.hotelIds.map((id: any) => [id, g.amount]),
  ),
);
// Original EXT-00177 hunterServiceRate
function hunterServiceRate(h: any, p: any): any {
  const round: any = (n: any) => Math.round(n * 100) / 100;
  const originalBase: any = Number(
    p.precio_base_vuelo_hotel_original ??
      p.precio_base_vuelo_hotel ??
      p.precio_paquete_persona,
  );
  const flightFixed: any = flightFixedCharge(p),
    flightBase: any = flightTaxBase(p);
  if (!Number.isFinite(flightBase)) throw Error('Cargo fijo del vuelo inválido.');
  const flightTA: any = round((flightBase * HUNTER_SERVICES.flightTAPercent) / 100);
  const flightTotal: any = round(flightBase + flightTA + flightFixed),
    base: any = round(originalBase + flightTA);
  const domestic: any = HUNTER_SERVICES.domesticDestinations.includes(
    h.destino,
  );
  const dateDays: any =
    (Date.parse(p.regreso) - Date.parse(p.ida)) / 86400000 + 1;
  const days: any =
      Number.isInteger(dateDays) && dateDays > 0
        ? dateDays
        : Number(p.noches) + 1,
    serviceTAPercent: any = HUNTER_SERVICES.serviceTAPercent;
  const medicalDailyBase: any = domestic
    ? HUNTER_SERVICES.medicalDomesticPerDay
    : HUNTER_SERVICES.medicalInternationalPerDay;
  const medicalDailyTA: any = round(
      (medicalDailyBase * serviceTAPercent) / 100,
    ),
    medicalDaily: any = round(medicalDailyBase + medicalDailyTA);
  const transfer: any = HUNTER_TRANSFER_AMOUNTS.get(hunterHotelKey(h.hotel_id));
  const transferBase: any = domestic ? 0 : (transfer ?? null);
  const transferTA: any =
    transferBase === null
      ? null
      : round((transferBase * serviceTAPercent) / 100);
  const services: any = {
    flightTAPercent: HUNTER_SERVICES.flightTAPercent,
    flightBase,
    flightFixedCharge: flightFixed,
    flightTA,
    flightTotal,
    hotelTAAlreadyIncluded: true,
    ruleId: HUNTER_SERVICES.id,
    currency: 'COP',
    basis: 'POR_PERSONA',
    days,
    serviceTAPercent,
    medicalDailyBase,
    medicalDailyTA,
    medicalDaily,
    medicalBase: round(days * medicalDailyBase),
    medicalTA: round(days * medicalDailyTA),
    medicalTotal: round(days * medicalDaily),
    transferStatus: domestic
      ? 'NO_APLICA'
      : transfer === undefined
        ? 'PENDIENTE'
        : 'INCLUIDO',
    transferBase,
    transferTA,
    transferAmount:
      transferBase === null ? null : round(transferBase + transferTA),
  };
  const total: any = round(
    base + services.medicalTotal + (services.transferAmount ?? 0),
  );
  return {
    ...p,
    precio_base_vuelo_hotel_original: originalBase,
    precio_vuelo_con_ta: flightTotal,
    precio_base_vuelo_hotel: base,
    precio_paquete_persona: total,
    serviceBreakdown: services,
  };
}
// Original EXT-00180 hunterWithinThreeDays
// END HUNTER SERVICES
// BEGIN HUNTER HISTORY
// Commercial hunter visibility: strictly less than 72 hours since capture.
// Date-only captures start at midnight in Colombia; raw history is never removed.
function hunterWithinThreeDays(p: any, now: any = Date.now()): any {
  const raw: any = String(p?.fecha_consulta || p?.fecha_captura || '').trim();
  const dateOnly: any = /^\d{4}-\d{2}-\d{2}$/.test(raw);
  if (
    !dateOnly &&
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:?\d{2})$/.test(raw)
  )
    return false;
  const captured: any = Date.parse(dateOnly ? raw + 'T00:00:00-05:00' : raw),
    age: any = now - captured;
  return Number.isFinite(captured) && age >= 0 && age < 72 * 3600000;
}
// Original EXT-00198 hunterMessagePackage
function hunterMessagePackage(h: any, p: any): any {
  const mapped: any = {
    ...p,
    ida: p.ida || p.salida,
    regreso: p.regreso,
    regimen: p.regimen || p.regimen_fuente,
    habitacion: p.habitacion || p.habitacion_fuente,
    destino_vuelo: p.destino_vuelo || p.destino_aereo,
    precio_paquete_persona:
      p.precio_paquete_persona ?? p.precio_paquete_persona_referencia,
  };
  return mapped.serviceBreakdown ? mapped : hunterServiceRate(h, mapped);
}
// Original EXT-00199 hunterMessageChoice
function hunterMessageChoice(p: any, index: any): any {
  return [
    `🌞 *Opción ${index + 1} · ${p.serviceBreakdown?.days ?? Number(p.noches) + 1} días / ${p.noches} noches*`,
    `🗓️ ${ecFriendlyDate(p.ida)} al ${ecFriendlyDate(p.regreso)}`,
    `🛏️ ${p.habitacion || 'Habitación por confirmar'}`,
    `🍽️ Alimentación: ${p.regimen || 'Por confirmar'}`,
    `💰 ${ecCurrency(p.precio_paquete_persona, p.moneda)} por persona${p.serviceBreakdown?.transferStatus === 'PENDIENTE' ? ' · sin traslado' : ''}`,
  ].join('\n');
}
// Original EXT-00200 hunterHotelChargeLines
function hunterHotelChargeLines(h: any): any {
  const charges: any = [
    ...(h.condiciones || []),
    ...(HUNTER_MESSAGE_CONDITIONS.hotels[hunterHotelKey(h.hotel_id)] || []),
  ];
  const seen: any = new Set(),
    out: any = [];
  for (const c of charges) {
    const text: any = String(c.texto_original || '').trim();
    if (!text || /(mascota|perro|gato)/i.test(text)) continue;
    const kind: any = c.categoria_fuente_no_validada,
      label: any =
        kind === 'garantia'
          ? 'Depósito o garantía'
          : kind === 'cargo'
            ? 'Cargo hotelero'
            : 'Servicio opcional';
    const key: any = label + '|' + czNorm(text);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(`• ${label}: ${text}`);
  }
  return out;
}
// Original EXT-00202 hunterCustomerMessage
function hunterCustomerMessage(
  h: any,
  selected: any,
  candidates: any = [],
  now: any = Date.now(),
): any {
  if (!selected) return '';
  if (!hunterWithinThreeDays(selected, now))
    return 'No hay tarifas vigentes de este hotel en los últimos 3 días.';
  const p: any = hunterMessagePackage(h, selected);
  const issue: any = czRouteIssue(h, [p]);
  if (issue)
    return `⚠️ *PROPUESTA BLOQUEADA · RUTA POR REVISAR*\n\n${issue}\n\nNo utilizar esta propuesta hasta confirmar el aeropuerto de llegada y corregir el paquete.`;
  const alternatives: any = candidates
    .filter((x: any) => hunterWithinThreeDays(x, now))
    .map((x: any) => hunterMessagePackage(h, x))
    .filter(
      (x: any) =>
        String(x.id ?? x.id_paquete) !== String(p.id ?? p.id_paquete) &&
        x.origen === p.origen &&
        x.destino_vuelo === p.destino_vuelo &&
        x.regimen === p.regimen &&
        x.ida !== p.ida &&
        hunterHotelKey(x.hotel_code || h.hotel_id) ===
          hunterHotelKey(p.hotel_code || h.hotel_id) &&
        typeof p.moneda === 'string' &&
        !!p.moneda &&
        x.moneda === p.moneda &&
        sameHunterOccupancy(p, x),
    )
    .sort(
      (a: any, b: any) =>
        a.precio_paquete_persona - b.precio_paquete_persona ||
        a.ida.localeCompare(b.ida),
    );
  const seen: any = new Set(),
    others: any = alternatives
      .filter((x: any) => {
        const key: any = x.ida + '|' + x.regreso;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 3);
  const hotel: any = /^hotel\b/i.test(h.nombre)
    ? h.nombre
    : 'Hotel ' + h.nombre;
  const lines: any = [
    `🌴 *${czPrettyDestination(h.destino)} · Plan seleccionado*`,
    `✈️ Desde ${czPlaceName(p.origen)} hacia ${czPlaceName(p.destino_vuelo)}`,
    `🏨 *${hotel}*`,
  ];
  lines.push(
    '',
    '⭐ *Fecha y habitación elegidas:*',
    hunterMessageChoice(p, 0),
  );
  if (others.length) {
    lines.push('', '🗓️ *Otras fechas de viaje (mismo régimen):*');
    others.forEach((x: any, i: any) =>
      lines.push('', hunterMessageChoice(x, i + 1)),
    );
  }
  lines.push(
    '',
    '✅ *El plan incluye:*',
    `• Vuelo ida y regreso ${czPlaceName(p.origen)} ↔ ${czPlaceName(p.destino_vuelo)}.`,
    '• Horarios de vuelos: pendientes de confirmar.',
    `• Alojamiento: ${h.nombre}, ${p.noches} noches.`,
    `• Habitación: ${p.habitacion || 'Por confirmar'}.`,
    `• Alimentación según la opción: ${p.regimen || 'Por confirmar'}.`,
  );
  const service: any = p.serviceBreakdown;
  if (service?.transferStatus === 'INCLUIDO') lines.push('• Traslados.');
  if (service) lines.push(`• Asistencia médica durante ${service.days} días.`);
  lines.push(
    '',
    '🚫 *No incluye / servicios a consultar:*',
    '• Equipaje adicional, tours y entradas: consultar inclusiones.',
  );
  if (service?.transferStatus === 'PENDIENTE')
    lines.push(
      '• Traslados pendientes de cotizar; no incluidos en el precio mostrado.',
    );
  if (service?.transferStatus === 'NO_APLICA')
    lines.push('• Traslados: no aplica en planes nacionales.');
  lines.push(
    '',
    '📋 *Condiciones importantes:*',
    '• Valores por persona. La ocupación, las edades y las condiciones de la tarifa se confirman al cotizar.',
    '• Los beneficios del hotel dependen del régimen y de la habitación reservada.',
    '• El hotel puede cobrar tasas adicionales; los depósitos se manejan por separado y no son un gasto definitivo.',
  );
  const charges: any = hunterHotelChargeLines(h);
  if (charges.length)
    lines.push(
      '',
      '🏨 *Cargos y condiciones informados por el hotel:*',
      ...charges,
    );
  lines.push(
    '',
    '📌 Precios y disponibilidad sujetos a confirmación antes de reservar.',
  );
  return lines.join('\n');
}
export {
  hunterServiceRate,
  hunterCustomerMessage,
  hunterHotelChargeLines,
  czRouteIssue,
  hunterWithinThreeDays,
  hunterHotelKey,
};

function hunterServicesText(p) {
  const s = p.serviceBreakdown;
  if (!s) return '';
  const transfer =
    s.transferStatus === 'INCLUIDO'
      ? `Traslado original: ${ecCurrency(s.transferBase, 'COP')} por persona\nTA del traslado (${s.serviceTAPercent}%): ${ecCurrency(s.transferTA, 'COP')}\nTraslado con TA: ${ecCurrency(s.transferAmount, 'COP')} por persona`
      : s.transferStatus === 'NO_APLICA'
        ? 'Traslados: no aplica para nacionales'
        : 'Traslado pendiente de cotizar; no incluido en el total parcial';
  return `Vuelo original: ${ecCurrency(s.flightBase, 'COP')}${s.flightFixedCharge ? `\nCargo fijo Viva México (sin TA): ${ecCurrency(s.flightFixedCharge, 'COP')}` : ''}\nTA del vuelo (${s.flightTAPercent}%): ${ecCurrency(s.flightTA, 'COP')}\nVuelo con TA: ${ecCurrency(s.flightTotal, 'COP')}\nHotel: TA del 18% ya incluida en el valor de origen\nVuelo + hotel con TA: ${ecCurrency(p.precio_base_vuelo_hotel, 'COP')}\n${transfer}\nAsistencia médica original: ${s.days} días × ${ecCurrency(s.medicalDailyBase, 'COP')} = ${ecCurrency(s.medicalBase, 'COP')}\nTA de la asistencia médica (${s.serviceTAPercent}%): ${ecCurrency(s.medicalTA, 'COP')}\nAsistencia médica con TA: ${s.days} días × ${ecCurrency(s.medicalDaily, 'COP')} = ${ecCurrency(s.medicalTotal, 'COP')} por persona\n${s.transferStatus === 'PENDIENTE' ? 'Total parcial' : 'Total del plan'}: ${ecCurrency(p.precio_paquete_persona, 'COP')} por persona`;
}
export { hunterServicesText };
