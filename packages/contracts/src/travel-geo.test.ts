import { describe, expect, it } from 'vitest';
import {
  TRAVEL_COUNTRY_CODES,
  travelGeocodeQuerySchema,
  travelLatSchema,
  travelLonSchema,
  travelMapDataSchema,
  travelPlaceSearchSchema,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';

describe('países e coordenadas (2.11, 6.2)', () => {
  it('a lista de países é ISO 3166-1 alfa-2 fechada', () => {
    expect(TRAVEL_COUNTRY_CODES.length).toBeGreaterThanOrEqual(249);
    expect(new Set(TRAVEL_COUNTRY_CODES).size).toBe(TRAVEL_COUNTRY_CODES.length);
    for (const code of ['BR', 'PT', 'US', 'JP']) {
      expect(TRAVEL_COUNTRY_CODES).toContain(code);
    }
    for (const code of TRAVEL_COUNTRY_CODES) {
      expect(code).toMatch(/^[A-Z]{2}$/);
    }
  });

  it('a coordenada é decimal na faixa e finita', () => {
    expect(travelLatSchema.safeParse(38.7223).success).toBe(true);
    expect(travelLatSchema.safeParse(-90).success).toBe(true);
    expect(travelLatSchema.safeParse(90).success).toBe(true);
    expect(travelLatSchema.safeParse(90.0001).success).toBe(false);
    expect(travelLatSchema.safeParse(Number.POSITIVE_INFINITY).success).toBe(false);
    expect(travelLonSchema.safeParse(-9.1393).success).toBe(true);
    expect(travelLonSchema.safeParse(-180).success).toBe(true);
    expect(travelLonSchema.safeParse(180).success).toBe(true);
    expect(travelLonSchema.safeParse(180.0001).success).toBe(false);
  });
});

describe('globo e busca (5.6, 5.7)', () => {
  it('a busca de lugar devolve até 5 resultados fechados', () => {
    const item = {
      displayName: 'Sintra, Lisboa, Portugal',
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
      countryCode: 'PT',
      lat: 38.8029,
      lon: -9.3817,
    };
    expect(travelPlaceSearchSchema.safeParse({ items: [item] }).success).toBe(true);
    expect(
      travelPlaceSearchSchema.safeParse({ items: Array.from({ length: 6 }, () => item) }).success,
    ).toBe(false);
    expect(
      travelPlaceSearchSchema.safeParse({ items: [{ ...item, countryCode: 'XX' }] }).success,
    ).toBe(false);
    expect(travelPlaceSearchSchema.safeParse({ items: [{ ...item, lat: 91 }] }).success).toBe(
      false,
    );
  });

  it('a busca por Enter exige termo e não aceita parâmetro extra', () => {
    expect(travelGeocodeQuerySchema.safeParse({ q: 'Sintra' }).success).toBe(true);
    expect(travelGeocodeQuerySchema.safeParse({ q: '' }).success).toBe(false);
    expect(travelGeocodeQuerySchema.safeParse({ q: 'a'.repeat(121) }).success).toBe(false);
    expect(travelGeocodeQuerySchema.safeParse({ q: 'Sintra', limit: 5 }).success).toBe(false);
  });

  it('o mapa da viagem leva paradas, reservas, lugares e países visitados', () => {
    const item = {
      id: ID,
      tripId: ID,
      city: 'Lisboa',
      country: 'Portugal',
      countryCode: 'PT',
      startDay: '2027-03-03',
      endDay: '2027-03-06',
      timeZone: null,
      lat: 38.7223,
      lon: -9.1393,
      position: 0,
      revision: 1,
    };
    expect(
      travelMapDataSchema.safeParse({
        stops: [item],
        reservations: [],
        places: [],
        visitedCountryCodes: ['PT'],
      }).success,
    ).toBe(true);
    expect(
      travelMapDataSchema.safeParse({
        stops: [],
        reservations: [],
        places: [],
        visitedCountryCodes: ['XX'],
      }).success,
    ).toBe(false);
  });
});
