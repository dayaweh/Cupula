import {
  LIMITS,
  TRAVEL_COUNTRY_CODES,
  travelCountryCodeSchema,
  travelLatSchema,
  travelLonSchema,
} from '@cupula/contracts';
import type { TravelPlaceSearchItem } from '@cupula/contracts';
import { ExternalError, EXTERNAL_HOSTS, fetchJson } from './http.ts';
import { cleanPlaceTerm, isRecord } from './parse.ts';
import type { PlaceSearchClient } from './types.ts';

const HOST = EXTERNAL_HOSTS.nominatim;
const MAX_BYTES = 64 * 1_024;
const MAX_RESULTS = LIMITS.travelGeocodeResults;

const COUNTRY_CODES: ReadonlySet<string> = new Set(TRAVEL_COUNTRY_CODES);

export interface NominatimPlaceSearchDeps {
  readonly fetch?: typeof fetch | undefined;
  readonly timeoutMs?: number | undefined;
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const clean = value.replace(/[\u0000-\u001f\u007f-\u009f]/gu, ' ').trim();
  return clean.length === 0 ? null : clean.slice(0, max);
}

function coordinate(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toItem(value: unknown): TravelPlaceSearchItem | null {
  if (!isRecord(value)) {
    return null;
  }
  const displayName = text(value['display_name'], 300);
  if (displayName === null) {
    return null;
  }
  const address = isRecord(value['address']) ? value['address'] : {};
  const code = text(address['country_code'], 2);
  if (code === null) {
    return null;
  }
  const upper = code.toUpperCase();
  if (!COUNTRY_CODES.has(upper)) {
    return null;
  }
  const countryCode = travelCountryCodeSchema.parse(upper);
  const lat = coordinate(value['lat']);
  const lon = coordinate(value['lon']);
  if (lat === null || lon === null) {
    return null;
  }
  if (!travelLatSchema.safeParse(lat).success || !travelLonSchema.safeParse(lon).success) {
    return null;
  }
  const name = text(value['name'], 120) ?? displayName.slice(0, 120);
  const city = text(address['city'], 120) ?? name;
  const country = text(address['country'], 80) ?? '';
  return { displayName, name, city, country, countryCode, lat, lon };
}

export function createNominatimPlaceSearchClient(
  deps: NominatimPlaceSearchDeps = {},
): PlaceSearchClient {
  return {
    async search(term: string): Promise<TravelPlaceSearchItem[]> {
      const q = cleanPlaceTerm(term);
      const json = await fetchJson(
        { fetch: deps.fetch, timeoutMs: deps.timeoutMs },
        {
          host: HOST,
          path: '/search',
          query: { q, format: 'jsonv2', addressdetails: '1', limit: String(MAX_RESULTS) },
          maxBytes: MAX_BYTES,
        },
      );
      if (!Array.isArray(json)) {
        throw new ExternalError('network');
      }
      const items: TravelPlaceSearchItem[] = [];
      for (const entry of json) {
        const item = toItem(entry);
        if (item !== null) {
          items.push(item);
          if (items.length === MAX_RESULTS) {
            break;
          }
        }
      }
      return items;
    },
  };
}
