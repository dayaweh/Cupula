import { travelPlaceSearchSchema, type TravelPlaceSearch } from '@cupula/contracts';
import { z } from 'zod';
import { API_PREFIX, apiRequest } from './client.ts';

export const MAP_PREFIX = `${API_PREFIX}/map`;
export const TRAVEL_MAP_STYLE_URL = `${MAP_PREFIX}/style.json`;
export const TRAVEL_WORLD_PATH = '/travel/world';

export type TravelMapStyle = Record<string, unknown>;

const styleSchema = z.record(z.string(), z.unknown());

const worldSchema = z.object({
  type: z.literal('FeatureCollection'),
  features: z.array(z.record(z.string(), z.unknown())),
});

export interface TravelWorldFeature {
  readonly type: 'Feature';
  readonly properties: Record<string, unknown>;
  readonly geometry: unknown;
}

export interface TravelWorld {
  readonly type: 'FeatureCollection';
  readonly features: readonly TravelWorldFeature[];
}

export const travelMapStyleUrl = (): string => TRAVEL_MAP_STYLE_URL;

export const travelMapTileUrl = (z: number, x: number, y: number): string =>
  `${MAP_PREFIX}/tiles/${String(z)}/${String(x)}/${String(y)}`;

export const travelMapGlyphUrl = (font: string, range: string): string =>
  `${MAP_PREFIX}/fonts/${encodeURIComponent(font)}/${encodeURIComponent(range)}`;

export const travelMapSpriteUrl = (name: string): string =>
  `${MAP_PREFIX}/sprite/${encodeURIComponent(name)}`;

export const getTravelMapStyle = async (signal?: AbortSignal): Promise<TravelMapStyle> => {
  let response: Response;
  try {
    response = await fetch(TRAVEL_MAP_STYLE_URL, {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
      ...(signal ? { signal } : {}),
    });
  } catch {
    throw new Error('map_style_unavailable');
  }
  if (!response.ok) throw new Error('map_style_unavailable');
  const parsed = styleSchema.safeParse(await response.json().catch(() => undefined));
  if (!parsed.success) throw new Error('map_style_unavailable');
  return parsed.data;
};

export const getTravelWorld = async (signal?: AbortSignal): Promise<TravelWorld> => {
  const parsed = worldSchema.parse(
    await apiRequest({
      path: TRAVEL_WORLD_PATH,
      schema: z.unknown(),
      ...(signal ? { signal } : {}),
    }),
  );
  return parsed as unknown as TravelWorld;
};

export const geocodeTravelPlace = (q: string, signal?: AbortSignal): Promise<TravelPlaceSearch> =>
  apiRequest({
    path: '/travel/geocode',
    query: { q },
    schema: travelPlaceSearchSchema,
    ...(signal ? { signal } : {}),
  });

export const travelMapOpenUrl = (lat: number, lon: number): string =>
  `https://www.openstreetmap.org/?mlat=${String(lat)}&mlon=${String(lon)}#map=12/${String(lat)}/${String(lon)}`;
