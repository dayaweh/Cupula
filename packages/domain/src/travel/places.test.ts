import { describe, expect, it } from 'vitest';
import type { TravelPlace } from '@cupula/contracts';
import { ValidationError } from '../errors.ts';
import { counts, geodesicArc, timeline, visitedCountries } from './places.ts';

function makePlace(patch: Partial<TravelPlace> = {}): TravelPlace {
  return {
    id: 'place-1',
    name: 'Torre de Belém',
    city: 'Lisboa',
    country: 'Portugal',
    countryCode: 'PT',
    lat: null,
    lon: null,
    note: null,
    kind: 'visited',
    tripId: null,
    itineraryItemId: null,
    visitedDay: '2026-03-04',
    revision: 1,
    ...patch,
  };
}

describe('lugares: visitedCountries', () => {
  it('junta os países visitados, sem repetir e em ordem', () => {
    expect(
      visitedCountries([
        { kind: 'visited', countryCode: 'PT' },
        { kind: 'visited', countryCode: 'ES' },
        { kind: 'visited', countryCode: 'PT' },
        { kind: 'wish', countryCode: 'FR' },
        { kind: 'visited', countryCode: null },
      ]),
    ).toEqual(['ES', 'PT']);
  });
});

describe('lugares: counts', () => {
  it('conta países e cidades visitadas, sem repetir', () => {
    const places = [
      makePlace({ id: 'p1' }),
      makePlace({ id: 'p2', name: 'Pastéis de Belém' }),
      makePlace({ id: 'p3', name: 'Ribeira', city: 'Porto' }),
      makePlace({
        id: 'p4',
        name: 'Sagrada Família',
        city: 'Barcelona',
        country: 'Espanha',
        countryCode: 'ES',
      }),
      makePlace({
        id: 'p5',
        kind: 'wish',
        city: 'Paris',
        country: 'França',
        countryCode: 'FR',
        visitedDay: null,
      }),
    ];
    expect(counts(places)).toEqual({ countryCount: 2, cityCount: 3 });
  });
});

describe('lugares: timeline', () => {
  it('agrupa por ano, do mais recente ao mais antigo', () => {
    const places = [
      makePlace({ id: 'p1', visitedDay: '2024-05-01' }),
      makePlace({ id: 'p2', city: 'Porto', visitedDay: '2026-03-04' }),
      makePlace({ id: 'p3', name: 'Alfama', visitedDay: '2026-02-01' }),
      makePlace({
        id: 'p4',
        city: 'Barcelona',
        country: 'Espanha',
        countryCode: 'ES',
        visitedDay: '2026-12-01',
      }),
      makePlace({ id: 'p5', kind: 'wish', countryCode: 'FR', visitedDay: null }),
    ];
    const years = timeline(places);
    expect(years.map((entry) => entry.year)).toEqual([2026, 2024]);
    expect(years[0]?.places.map((place) => place.id)).toEqual(['p3', 'p2', 'p4']);
    expect(years[0]?.countries).toEqual(['ES', 'PT']);
    expect(years[1]?.places.map((place) => place.id)).toEqual(['p1']);
  });
});

describe('lugares: geodesicArc', () => {
  it('passa pelo meio do caminho entre dois pontos', () => {
    const arc = geodesicArc({ lat: 0, lon: 0 }, { lat: 0, lon: 90 }, 3);
    expect(arc).toHaveLength(3);
    expect(arc[0]?.lat).toBeCloseTo(0, 6);
    expect(arc[0]?.lon).toBeCloseTo(0, 6);
    expect(arc[1]?.lat).toBeCloseTo(0, 6);
    expect(arc[1]?.lon).toBeCloseTo(45, 6);
    expect(arc[2]?.lat).toBeCloseTo(0, 6);
    expect(arc[2]?.lon).toBeCloseTo(90, 6);
  });

  it('ponto igual devolve pontos iguais', () => {
    const arc = geodesicArc({ lat: -23.5, lon: -46.6 }, { lat: -23.5, lon: -46.6 }, 4);
    expect(arc).toHaveLength(4);
    expect(arc.every((point) => Math.abs(point.lat + 23.5) < 1e-9)).toBe(true);
    expect(arc.every((point) => Math.abs(point.lon + 46.6) < 1e-9)).toBe(true);
  });

  it('recusa coordenada fora da faixa', () => {
    expect(() => geodesicArc({ lat: 91, lon: 0 }, { lat: 0, lon: 0 })).toThrow(ValidationError);
  });
});
