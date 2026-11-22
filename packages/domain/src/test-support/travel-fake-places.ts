import type { TravelPlaceSearchItem } from '@cupula/contracts';
import { ExternalError } from '../external/http.ts';
import type { PlaceSearchClient } from '../external/types.ts';

export const FAKE_PLACES: readonly TravelPlaceSearchItem[] = Object.freeze([
  {
    displayName: 'Sintra, Lisboa, Portugal',
    name: 'Sintra',
    city: 'Sintra',
    country: 'Portugal',
    countryCode: 'PT',
    lat: 38.8029,
    lon: -9.3817,
  },
  {
    displayName: 'Lisboa, Portugal',
    name: 'Lisboa',
    city: 'Lisboa',
    country: 'Portugal',
    countryCode: 'PT',
    lat: 38.7223,
    lon: -9.1393,
  },
]);

export interface FakePlaceSearchClientOptions {
  readonly items?: readonly TravelPlaceSearchItem[] | undefined;
  readonly fail?: 'network' | 'timeout' | undefined;
}

export interface FakePlaceSearchClient {
  readonly client: PlaceSearchClient;
  readonly terms: string[];
  readonly callCount: () => number;
  readonly reset: () => void;
}

export function createFakePlaceSearchClient(
  options: FakePlaceSearchClientOptions = {},
): FakePlaceSearchClient {
  const terms: string[] = [];
  const items = options.items ?? FAKE_PLACES;

  return {
    client: {
      search(term) {
        terms.push(term);
        if (options.fail !== undefined) {
          return Promise.reject(new ExternalError(options.fail));
        }
        return Promise.resolve(items.slice());
      },
    },
    terms,
    callCount: () => terms.length,
    reset: () => {
      terms.length = 0;
    },
  };
}
