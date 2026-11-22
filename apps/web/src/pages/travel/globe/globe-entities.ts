import type { TravelPlace, TravelStop } from '@cupula/contracts';
import type { GlobeArc, GlobeMarker } from './globe-adapter.ts';
import { geodesicArcPoints, type GlobePoint } from './globe-style.ts';

export function stopMarkers(stops: readonly TravelStop[]): GlobeMarker[] {
  return stops.flatMap((stop) =>
    stop.lat === null || stop.lon === null
      ? []
      : [
          {
            id: `stop:${stop.id}`,
            kind: 'stop' as const,
            label: `${stop.city}, ${stop.country}`,
            lat: stop.lat,
            lon: stop.lon,
          },
        ],
  );
}

export function placeMarkers(
  places: readonly TravelPlace[],
  kind: 'wish' | 'visited' | 'place',
): GlobeMarker[] {
  return places.flatMap((place) =>
    place.lat === null || place.lon === null
      ? []
      : [
          {
            id: `place:${place.id}`,
            kind,
            label: place.name,
            lat: place.lat,
            lon: place.lon,
          },
        ],
  );
}

export function stopArcs(stops: readonly TravelStop[]): GlobeArc[] {
  const located = stops
    .filter((stop) => stop.lat !== null && stop.lon !== null)
    .sort((left, right) => left.position - right.position || left.id.localeCompare(right.id));
  const arcs: GlobeArc[] = [];
  for (let index = 1; index < located.length; index += 1) {
    const from = located[index - 1];
    const to = located[index];
    if (from === undefined || to === undefined || from.lat === null || from.lon === null) continue;
    if (to.lat === null || to.lon === null) continue;
    arcs.push({
      id: `${from.id}->${to.id}`,
      from: { lat: from.lat, lon: from.lon },
      to: { lat: to.lat, lon: to.lon },
    });
  }
  return arcs;
}

export function visitedCountryCodes(places: readonly TravelPlace[]): string[] {
  const codes: string[] = [];
  for (const place of places) {
    if (place.kind !== 'visited' || place.countryCode === null) continue;
    if (!codes.includes(place.countryCode)) codes.push(place.countryCode);
  }
  return codes.sort();
}

export function markerFeatureCollection(markers: readonly GlobeMarker[]): {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    properties: { id: string; kind: string; label: string };
    geometry: { type: 'Point'; coordinates: [number, number] };
  }[];
} {
  return {
    type: 'FeatureCollection',
    features: markers.map((marker) => ({
      type: 'Feature',
      properties: { id: marker.id, kind: marker.kind, label: marker.label },
      geometry: { type: 'Point', coordinates: [marker.lon, marker.lat] },
    })),
  };
}

export function arcFeatureCollection(arcs: readonly GlobeArc[]): {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    properties: { id: string };
    geometry: { type: 'LineString'; coordinates: [number, number][] };
  }[];
} {
  return {
    type: 'FeatureCollection',
    features: arcs.map((arc) => ({
      type: 'Feature',
      properties: { id: arc.id },
      geometry: {
        type: 'LineString',
        coordinates: geodesicArcPoints(arc.from, arc.to).map(
          (point) => [point.lon, point.lat] as [number, number],
        ),
      },
    })),
  };
}

export function pinFeatureCollection(point: GlobePoint | null): {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    properties: Record<string, never>;
    geometry: { type: 'Point'; coordinates: [number, number] };
  }[];
} {
  return {
    type: 'FeatureCollection',
    features:
      point === null
        ? []
        : [
            {
              type: 'Feature',
              properties: {},
              geometry: { type: 'Point', coordinates: [point.lon, point.lat] },
            },
          ],
  };
}
