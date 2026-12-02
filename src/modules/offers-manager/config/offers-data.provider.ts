import { Injectable } from '@nestjs/common';
import { originalData } from './offers-data-files';
const hotels = originalData<any[]>('hunter-hotels');
const seed = originalData<any[]>('hunter-seed');
const metadata = originalData('hunter-metadata');
const services = originalData('hunter-services');
const conditions = originalData('hunter-conditions');
@Injectable()
export class OffersDataProvider {
  readonly hotels: readonly Record<string, any>[] = hotels;
  readonly seed: readonly Record<string, any>[] = seed;
  readonly metadata: Record<string, any> = metadata;
  readonly services = services;
  readonly conditions = conditions;
  readonly hotelIds = hotels.map((h) =>
    String(h.hotel_id).trim().toUpperCase(),
  );
  commercialSettings() {
    const services = this.services;
    // Keep the commercial configuration checks from dev, now against versioned JSON.
    if (
      !Array.isArray(this.hotels) ||
      !Array.isArray(services.transferGroups) ||
      services.flightTAPercent !== 18 ||
      services.serviceTAPercent !== 18
    )
      throw Error('Configuración comercial incompatible');
    if (
      !['medicalInternationalPerDay', 'medicalDomesticPerDay'].every(
        (k) => Number.isFinite(services[k]) && services[k] > 0,
      ) ||
      !Array.isArray(services.domesticDestinations) ||
      services.transferGroups.some(
        (g) =>
          !Array.isArray(g.hotelIds) ||
          !Number.isFinite(g.amount) ||
          g.amount < 0,
      )
    )
      throw Error('Servicios comerciales inválidos');
    const clean = (value: unknown) =>
      String(value ?? '')
        .replace(/\s*\(Respuesta principal para este destino\)/gi, '')
        .trim();
    return {
      hotels: this.hotels.map((h) => ({
        id: String(h.hotel_id).trim().toUpperCase(),
        name: clean(h.nombre),
        destination: clean(h.destino),
      })),
      services,
    };
  }
}
