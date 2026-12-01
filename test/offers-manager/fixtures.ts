export const admin: any = { userId: 'fixture-user', email: 'fixture@example.invalid', role: 'ADMIN', modulePermissions: [] };
export function editor(actions: string[] = []) { return { ...admin, role: 'EMPLOYEE', modulePermissions: [{ module: 'OFFERS', canAccess: true, actions }, { module: 'OFFERS_INTERNAL', canAccess: true, actions: [] }] }; }
export function offer(id = 'PRD-FIXTURE', patch: any = {}): any {
  return { id, title: 'Plan de prueba sintético', origin: 'MDE', dest: 'AUA', destName: 'Aruba', kind: 'VUELO_HOTEL', status: 'PUBLICADA_DEMO', source: 'PORTAL_DEMO',
    periods: [{ id: id + '-p', label: '4 días / 3 noches', nights: 3, start: '2027-02-01', end: '2027-02-04', flexible: false, recommended: false, extraDates: [] }],
    variants: [{ id: id + '-v', periodId: id + '-p', name: 'Hotel fixture', hotel: 'Hotel fixture', room: 'Doble fixture', price: 1000000, currency: 'COP', basis: 'POR_PERSONA', occupancy: 'DOBLE', meal: 'DESAYUNO', kind: 'HOTEL', notes: '', availability: 'POR_CONFIRMAR' }],
    includes: [], excludes: [], conditions: [], charges: [], promos: [], itinerary: [], description: '', commercialMessage: '', sourceText: '', notes: '', internalPaymentPlan: '', internalAssembly: '', defaultForDestination: false, priceConfirmed: true, availabilityConfirmed: true,
    publicNote: 'Tarifa sujeta a reconfirmación antes de reservar.', updatedAt: '2026-11-26T12:00:00.000Z', ...patch };
}
export function workspace(offers: any[] = [offer()]): any { return { version: 2, offers, removedPilotIds: [], productoDefaults: {}, workbookImports: ['fixture-marker'], workbookImportReport: { retained: true } }; }
export const now = Date.parse('2026-11-26T17:00:00.000Z');
export function rate(id = 1, patch: any = {}): any {
  return { id, hotel_code: '73440', hotel_name: 'Divi Dutch Village Beach Resort', origen: 'MDE', destino_vuelo: 'AUA', destino_hotel: 'AUA', ida: '2027-02-01', regreso: '2027-02-04', noches: 3,
    fecha_consulta: '2026-11-26', moneda: 'COP', precio_vuelo: 500000, precio_hotel_total: 1000000, precio_paquete_persona: 1000000, regimen: 'DESAYUNO', habitacion: 'Doble fixture', proveedor_hotel: 'Proveedor fixture',
    cancelacion_gratuita: 1, cancelacion_gratis_hasta: '2027-01-31', politica_cancelacion: 'Política sintética', penalidad_cancelacion: '',
    deeplink_hotel: 'https://viajes.avioa.co/home?distribution=2-0&departureDate=01%2F02%2F2027&arrivalDate=04%2F02%2F2027',
    link_vuelo: 'https://www.google.com/travel/flights', ...patch };
}
