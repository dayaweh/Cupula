import type { TravelCountryCode, TravelPlace } from '@cupula/contracts';
import { ValidationError } from '../errors.ts';

export interface PlaceVisitSource {
  readonly kind: 'wish' | 'visited';
  readonly countryCode: TravelCountryCode | null;
}

export function visitedCountries(places: readonly PlaceVisitSource[]): TravelCountryCode[] {
  const codes: TravelCountryCode[] = [];
  for (const place of places) {
    if (place.kind !== 'visited' || place.countryCode === null) {
      continue;
    }
    if (!codes.includes(place.countryCode)) {
      codes.push(place.countryCode);
    }
  }
  return codes.sort();
}

export interface GeoPoint {
  readonly lat: number;
  readonly lon: number;
}

export function geodesicArc(from: GeoPoint, to: GeoPoint, steps = 32): GeoPoint[] {
  assertPoint(from);
  assertPoint(to);
  if (!Number.isInteger(steps) || steps < 2 || steps > 1_000) {
    throw new ValidationError('Passos do arco inválidos.');
  }
  const fromLat = toRadians(from.lat);
  const fromLon = toRadians(from.lon);
  const toLat = toRadians(to.lat);
  const toLon = toRadians(to.lon);
  const cosine = Math.min(
    1,
    Math.max(
      -1,
      Math.sin(fromLat) * Math.sin(toLat) +
        Math.cos(fromLat) * Math.cos(toLat) * Math.cos(toLon - fromLon),
    ),
  );
  const angle = Math.acos(cosine);
  const points: GeoPoint[] = [];
  for (let index = 0; index < steps; index += 1) {
    const fraction = index / (steps - 1);
    if (angle < 1e-9) {
      points.push({
        lat: from.lat + (to.lat - from.lat) * fraction,
        lon: from.lon + (to.lon - from.lon) * fraction,
      });
      continue;
    }
    const a = Math.sin((1 - fraction) * angle) / Math.sin(angle);
    const b = Math.sin(fraction * angle) / Math.sin(angle);
    const x = a * Math.cos(fromLat) * Math.cos(fromLon) + b * Math.cos(toLat) * Math.cos(toLon);
    const y = a * Math.cos(fromLat) * Math.sin(fromLon) + b * Math.cos(toLat) * Math.sin(toLon);
    const z = a * Math.sin(fromLat) + b * Math.sin(toLat);
    points.push({
      lat: toDegrees(Math.atan2(z, Math.sqrt(x * x + y * y))),
      lon: toDegrees(Math.atan2(y, x)),
    });
  }
  return points;
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function toDegrees(radians: number): number {
  return (radians * 180) / Math.PI;
}

function assertPoint(point: GeoPoint): void {
  if (
    !Number.isFinite(point.lat) ||
    !Number.isFinite(point.lon) ||
    point.lat < -90 ||
    point.lat > 90 ||
    point.lon < -180 ||
    point.lon > 180
  ) {
    throw new ValidationError('Coordenada fora da faixa.');
  }
}

export interface PlaceTimelineYear {
  readonly year: number;
  readonly countries: readonly TravelCountryCode[];
  readonly places: readonly TravelPlace[];
}

export interface PlaceCounts {
  readonly countryCount: number;
  readonly cityCount: number;
}

function visitedWithDay(places: readonly TravelPlace[]): TravelPlace[] {
  return places.filter((place) => place.kind === 'visited' && place.visitedDay !== null);
}

function cityKey(place: TravelPlace): string {
  return `${place.country.trim().toLowerCase()}|${place.city.trim().toLowerCase()}`;
}

export function counts(places: readonly TravelPlace[]): PlaceCounts {
  const cities = new Set<string>();
  for (const place of places) {
    if (place.kind !== 'visited') {
      continue;
    }
    cities.add(cityKey(place));
  }
  return {
    countryCount: visitedCountries(places).length,
    cityCount: cities.size,
  };
}

export function timeline(places: readonly TravelPlace[]): readonly PlaceTimelineYear[] {
  const buckets = new Map<number, TravelPlace[]>();
  for (const place of visitedWithDay(places)) {
    const visitedDay = place.visitedDay;
    if (visitedDay === null) {
      continue;
    }
    const year = Number(visitedDay.slice(0, 4));
    const bucket = buckets.get(year);
    if (bucket === undefined) {
      buckets.set(year, [place]);
    } else {
      bucket.push(place);
    }
  }
  return [...buckets.entries()]
    .sort((left, right) => right[0] - left[0])
    .map(([year, bucket]) => {
      const sorted = [...bucket].sort((left, right) => {
        const leftDay = left.visitedDay ?? '';
        const rightDay = right.visitedDay ?? '';
        if (leftDay !== rightDay) {
          return leftDay < rightDay ? -1 : 1;
        }
        return left.name < right.name ? -1 : left.name > right.name ? 1 : 0;
      });
      return {
        year,
        countries: visitedCountries(sorted),
        places: sorted,
      };
    });
}
