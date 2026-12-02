import { BadRequestException } from '@nestjs/common';
import { readHunterOccupancy, hunterOfferOccupancy } from './hunter-occupancy';
import { hunterServicesText } from './hunter-pricing';
import { money as ecCurrency } from '../domain/offer-message';
const clone = (v: any) => JSON.parse(JSON.stringify(v));
function newOffer(): any {
  const stamp = Date.now().toString(36).toUpperCase();
  return {
    id: 'PRD-' + stamp,
    title: 'Nueva oferta sin título',
    origin: 'MDE',
    dest: '',
    destName: '',
    kind: 'VUELO_HOTEL',
    status: 'BORRADOR',
    source: 'PORTAL_DEMO',
    sourceRow: null,
    sourceFile: 'Formulario del portal',
    periods: [],
    variants: [],
    includes: [],
    excludes: [],
    conditions: [],
    charges: [],
    promos: [],
    itinerary: [],
    description: '',
    commercialMessage: '',
    sourceText: '',
    notes: '',
    internalPaymentPlan: '',
    internalAssembly: '',
    defaultForDestination: false,
    priceConfirmed: false,
    availabilityConfirmed: false,
    publicNote: 'Tarifa sujeta a reconfirmación antes de reservar.',
    updatedAt: new Date().toISOString().slice(0, 10),
  };
}
export function buildDerivedOffer(h: any, p: any) {
  const sourceOccupancy = readHunterOccupancy(p),
    occupancy = hunterOfferOccupancy(sourceOccupancy);
  if (!occupancy)
    throw new BadRequestException({
      message:
        'No se puede crear una oferta derivada para esta distribución de ocupación (' +
        (sourceOccupancy.distribution ?? 'no informada') +
        '). No hay una equivalencia segura en el editor. Se conserva la captura original y no se ha creado ni modificado una oferta.',
      code: 'OFFERS_OCCUPANCY_UNREPRESENTABLE',
      occupancy: sourceOccupancy,
    });
  const o = newOffer(),
    pid = 'v2-plan-' + p.id;
  o.id = 'CAZ-V2-' + String(p.id);
  const meal =
    {
      'TODO INCLUIDO': 'TODO_INCLUIDO',
      'SOLO HABITACION': 'SOLO_HABITACION',
      DESAYUNO: 'DESAYUNO',
      'MEDIA PENSION': 'MEDIA_PENSION',
    }[p.regimen] || 'POR_CONFIRMAR';
  o.id = 'CAZ-V2-' + String(p.id);
  o.title = `${h.nombre} · ${p.origen} → ${p.destino_vuelo} · ${p.ida}`;
  o.origin = p.origen;
  o.dest = p.destino_vuelo;
  o.destName = h.destino;
  o.kind = 'VUELO_HOTEL';
  o.status = 'BORRADOR';
  o.source = 'CAZADOR_DIRECTO_V2';
  o.sourceFile = 'Captura ' + p.fecha_consulta + ' · paquete #' + p.id;
  o.periods = [
    {
      id: pid,
      label: p.noches + ' noches · ' + p.ida + ' a ' + p.regreso,
      nights: p.noches,
      start: p.ida,
      end: p.regreso,
      flexible: false,
      recommended: false,
    },
  ];
  o.variants = [
    {
      id: 'v2-var-' + p.id,
      periodId: pid,
      name: h.nombre,
      hotel: h.nombre,
      room: p.habitacion || '',
      price: p.precio_paquete_persona,
      currency: p.moneda || 'COP',
      basis: 'POR_PERSONA',
      occupancy,
      sourceOccupancy: {
        schema: 'hunter-adults-only-v1',
        distribution: sourceOccupancy.distribution,
        adults: sourceOccupancy.adults,
        children: sourceOccupancy.children,
      },
      meal,
      kind: 'HOTEL',
      notes:
        'Paquete de referencia V2; precio y disponibilidad sujetos a recotización.',
      availability: 'POR_CONFIRMAR',
    },
  ];
  o.includes = [
    'Vuelo de referencia desde ' + p.origen + ' (sujeto a recotización)',
    'Alojamiento en ' + h.nombre + ' (por confirmar)',
  ];
  o.excludes = ['Otros servicios y tasas por confirmar'];
  o.conditions = [
    {
      type: 'CANCELACION',
      text:
        (p.cancelacion_gratuita === 1
          ? 'Cancelación gratuita hasta ' +
            (p.cancelacion_gratis_hasta || 'fecha sin indicar')
          : p.cancelacion_gratuita === 0
            ? 'No reembolsable'
            : 'Cancelación no verificada') +
        '. ' +
        (p.politica_cancelacion || ''),
    },
    ...(p.penalidad_cancelacion
      ? [{ type: 'PENALIDAD', text: p.penalidad_cancelacion }]
      : []),
  ];
  const services = p.serviceBreakdown;
  if (services) {
    o.includes.push(
      `Asistencia médica: ${services.days} días × ${ecCurrency(services.medicalDaily, 'COP')} por persona/día (${ecCurrency(services.medicalTotal, 'COP')})`,
    );
    if (services.transferStatus === 'INCLUIDO')
      o.includes.push(
        `Traslado: ${ecCurrency(services.transferAmount, 'COP')} por persona; trayectos por confirmar`,
      );
    else
      o.excludes.push(
        services.transferStatus === 'NO_APLICA'
          ? 'Traslados: no aplica para nacionales'
          : 'Traslado pendiente de cotizar; no incluido en el total parcial',
      );
    o.variants[0].notes += '\n' + hunterServicesText(p);
    o.serviceBreakdown = clone(services);
  }
  o.description = h.descripcion || '';
  o.notes =
    'CAZADOR V2: ' +
    p.id +
    ' · hotel ' +
    p.hotel_code +
    ' · vuelo ' +
    p.id_vuelo +
    ' · vuelo de referencia ' +
    p.link_vuelo +
    ' · hotel ' +
    p.deeplink_hotel +
    ' · criterio ' +
    p.criterio_seleccion +
    ' · política original ' +
    (p.politica_cancelacion || 'No informada') +
    ' · penalidad ' +
    (p.penalidad_cancelacion || 'No informada');
  o.publicNote =
    'Tarifa histórica de referencia. Reconfirmar precio, cupos, impuestos y cancelación antes de publicar.';
  o.priceConfirmed = false;
  o.availabilityConfirmed = false;
  o.defaultForDestination = false;
  o.directReference = {
    idPaquete: p.id,
    hotelId: p.hotel_code,
    vueloId: p.id_vuelo,
    fechaConsulta: p.fecha_consulta,
    precioOriginal:
      p.precio_base_vuelo_hotel_original ??
      p.precio_base_vuelo_hotel ??
      p.precio_paquete_persona,
    precioConServicios: p.precio_paquete_persona,
  };

  return o;
}
