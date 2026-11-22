import type { TravelPlaceSearch } from '@cupula/contracts';
import { LIMITS } from '@cupula/contracts';
import type { Ctx } from '../ctx.ts';
import { InvalidStateError } from '../errors.ts';
import { cleanPlaceTerm } from '../external/parse.ts';
import type { PlaceSearchClient } from '../external/types.ts';

const DAY_MS = 24 * 60 * 60 * 1_000;
const CACHE_TTL_MS = 30 * DAY_MS;
const CACHE_MAX_ENTRIES = 500;
const REQUEST_INTERVAL_MS = Math.ceil(1_000 / LIMITS.travelGeocodePerSecond);
const OFFLINE_MESSAGE = 'Recursos online desligados nos Ajustes.';

export interface TravelGeocodingDeps {
  readonly client: PlaceSearchClient;
  readonly online: (ctx: Ctx) => boolean;
  readonly now?: (() => number) | undefined;
  readonly wait?: ((ms: number) => Promise<void>) | undefined;
}

export interface TravelGeocodingService {
  search(ctx: Ctx, term: string): Promise<TravelPlaceSearch>;
}

interface CacheEntry {
  readonly at: number;
  readonly items: TravelPlaceSearch['items'];
}

function normalize(term: string): string {
  return term.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ').trim();
}

function defaultWait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function createTravelGeocodingService(deps: TravelGeocodingDeps): TravelGeocodingService {
  const clock = deps.now ?? Date.now;
  const wait = deps.wait ?? defaultWait;
  const cache = new Map<string, CacheEntry>();
  let tail: Promise<unknown> = Promise.resolve();
  let lastStartedAt: number | null = null;

  function assertOnline(ctx: Ctx): void {
    if (!deps.online(ctx)) {
      throw new InvalidStateError(OFFLINE_MESSAGE);
    }
  }

  function limited<T>(run: () => Promise<T>): Promise<T> {
    const next = tail.then(async () => {
      const current = clock();
      if (lastStartedAt !== null) {
        const remaining = REQUEST_INTERVAL_MS - (current - lastStartedAt);
        if (remaining > 0) {
          await wait(remaining);
        }
      }
      lastStartedAt = clock();
      return run();
    });
    tail = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  function stored(key: string): CacheEntry | null {
    const entry = cache.get(key);
    if (entry === undefined) {
      return null;
    }
    if (clock() - entry.at > CACHE_TTL_MS) {
      cache.delete(key);
      return null;
    }
    cache.delete(key);
    cache.set(key, entry);
    return entry;
  }

  function store(key: string, items: TravelPlaceSearch['items']): void {
    cache.set(key, { at: clock(), items });
    while (cache.size > CACHE_MAX_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      cache.delete(oldest);
    }
  }

  return {
    async search(ctx, term) {
      assertOnline(ctx);
      const query = cleanPlaceTerm(term);
      const key = normalize(query);
      const hit = stored(key);
      if (hit !== null) {
        return { items: hit.items.map((item) => ({ ...item })) };
      }
      const items = await limited(() => deps.client.search(query));
      store(key, items);
      return { items: items.map((item) => ({ ...item })) };
    },
  };
}
