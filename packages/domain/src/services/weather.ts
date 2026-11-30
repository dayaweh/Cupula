import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Weather, WeatherCondition, WeatherPlace } from '@cupula/contracts';
import { newId, touch, weatherCache } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { InvalidStateError, ValidationError } from '../errors.ts';
import type { WeatherClient, WeatherForecast } from '../external/open-meteo.ts';
import { toJsonObject } from '../registry.ts';
import { cachedSettings } from './settings.ts';
import { weatherConditionFromCode } from '../today/weather-codes.ts';

const HOUR_MS = 60 * 60 * 1_000;
const DAY_MS = 24 * HOUR_MS;
const SEARCH_TTL_MS = DAY_MS;
const SEARCH_CACHE_MAX = 50;
const REQUEST_INTERVAL_MS = 1_000;
const OFFLINE_MESSAGE = 'Recursos online desligados nos Ajustes.';
const TERM_MESSAGE = 'Digite de 2 a 80 caracteres.';
const DAY = /^\d{4}-\d{2}-\d{2}$/u;
const CONTROL_AND_HTML = /[\u0000-\u001f\u007f-\u009f<>]/u;

const cachedForecastSchema = z.object({
  current: z.object({
    temperatureC: z.number(),
    code: z.int(),
  }),
  days: z
    .array(
      z.object({
        day: z.string().regex(DAY, 'Data inválida.'),
        code: z.int(),
        minC: z.number(),
        maxC: z.number(),
      }),
    )
    .min(1)
    .max(4),
});

export interface WeatherService {
  searchPlaces(ctx: Ctx, term: string): Promise<{ items: WeatherPlace[] }>;
  read(ctx: Ctx): Promise<Weather | null>;
}

export interface WeatherServiceDeps {
  readonly client: WeatherClient;
  readonly wait?: ((ms: number) => Promise<void>) | undefined;
}

interface CacheRow {
  readonly id: string;
  readonly payloadJson: unknown;
  readonly fetchedAt: number;
}

function defaultWait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function roundCoordinate(value: number): number {
  return Math.round(value * 100) / 100;
}

function hundredths(value: number): number {
  return Math.round(value * 100);
}

function normalize(term: string): string {
  return term.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ').trim();
}

function conditionOf(code: number): WeatherCondition {
  return weatherConditionFromCode(code);
}

function toWeather(
  city: WeatherPlace,
  forecast: WeatherForecast,
  stale: boolean,
  fetchedAt: number,
): Weather {
  return {
    city,
    current: {
      temperatureC: forecast.current.temperatureC,
      condition: conditionOf(forecast.current.code),
    },
    days: forecast.days.map((day) => ({
      day: day.day,
      condition: conditionOf(day.code),
      minC: day.minC,
      maxC: day.maxC,
    })),
    stale,
    fetchedAt,
  };
}

function parseCached(row: CacheRow): WeatherForecast | null {
  const parsed = cachedForecastSchema.safeParse(row.payloadJson);
  if (!parsed.success) {
    return null;
  }
  return {
    current: parsed.data.current,
    days: parsed.data.days,
  };
}

export function createWeatherService(core: Core, deps: WeatherServiceDeps): WeatherService {
  const { db } = core;
  const wait = deps.wait ?? defaultWait;
  const searchCache = new Map<string, { at: number; items: readonly WeatherPlace[] }>();
  const queues = new Map<string, { tail: Promise<unknown>; lastStartedAt: number | null }>();

  function storedPlace(userId: string, latitude: number, longitude: number): CacheRow | undefined {
    return db
      .select({
        id: weatherCache.id,
        payloadJson: weatherCache.payloadJson,
        fetchedAt: weatherCache.fetchedAt,
      })
      .from(weatherCache)
      .where(
        and(
          eq(weatherCache.userId, userId),
          eq(weatherCache.latitude, latitude),
          eq(weatherCache.longitude, longitude),
        ),
      )
      .get();
  }

  function writeCache(
    ctx: Ctx,
    latitude: number,
    longitude: number,
    forecast: WeatherForecast,
    fetchedAt: number,
  ): void {
    const payload = toJsonObject(forecast);
    const existing = storedPlace(ctx.userId, latitude, longitude);
    if (existing === undefined) {
      db.insert(weatherCache)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: fetchedAt,
          updatedAt: fetchedAt,
          latitude,
          longitude,
          payloadJson: payload,
          fetchedAt,
        })
        .run();
      return;
    }
    db.update(weatherCache)
      .set({ payloadJson: payload, fetchedAt, ...touch(fetchedAt) })
      .where(eq(weatherCache.id, existing.id))
      .run();
  }

  function searchKey(userId: string, term: string): string {
    return `${userId}|${normalize(term)}`;
  }

  function storedSearch(userId: string, term: string, now: number) {
    const key = searchKey(userId, term);
    const entry = searchCache.get(key);
    if (entry === undefined) {
      return null;
    }
    if (now - entry.at > SEARCH_TTL_MS) {
      searchCache.delete(key);
      return null;
    }
    searchCache.delete(key);
    searchCache.set(key, entry);
    return entry;
  }

  function storeSearch(userId: string, term: string, items: readonly WeatherPlace[], at: number) {
    searchCache.set(searchKey(userId, term), { at, items });
    while (searchCache.size > SEARCH_CACHE_MAX) {
      const oldest = searchCache.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      searchCache.delete(oldest);
    }
  }

  function limiter(ctx: Ctx): { tail: Promise<unknown>; lastStartedAt: number | null } {
    let state = queues.get(ctx.userId);
    if (state === undefined) {
      state = { tail: Promise.resolve(), lastStartedAt: null };
      queues.set(ctx.userId, state);
    }
    return state;
  }

  function limited<T>(ctx: Ctx, run: () => Promise<T>): Promise<T> {
    const state = limiter(ctx);
    const next = state.tail.then(async () => {
      const current = ctx.now();
      if (state.lastStartedAt !== null) {
        const remaining = REQUEST_INTERVAL_MS - (current - state.lastStartedAt);
        if (remaining > 0) {
          await wait(remaining);
        }
      }
      state.lastStartedAt = ctx.now();
      return run();
    });
    state.tail = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  return {
    async searchPlaces(ctx, term) {
      if (!cachedSettings(core, ctx.userId).online.enabled) {
        throw new InvalidStateError(OFFLINE_MESSAGE);
      }
      const query = term.trim();
      if (query.length < 2 || query.length > 80 || CONTROL_AND_HTML.test(query)) {
        throw new ValidationError(TERM_MESSAGE);
      }
      const now = ctx.now();
      const hit = storedSearch(ctx.userId, query, now);
      if (hit !== null) {
        return { items: hit.items.map((item) => ({ ...item })) };
      }
      const items = await limited(ctx, () => deps.client.geocode(query));
      storeSearch(ctx.userId, query, items, ctx.now());
      return { items: items.map((item) => ({ ...item })) };
    },

    async read(ctx) {
      const city = cachedSettings(core, ctx.userId).weather.city;
      if (city === null) {
        return null;
      }
      const latitude = hundredths(city.latitude);
      const longitude = hundredths(city.longitude);
      const online = cachedSettings(core, ctx.userId).online.enabled;
      const row = storedPlace(ctx.userId, latitude, longitude);
      const now = ctx.now();
      if (!online) {
        if (row === undefined) {
          return null;
        }
        const cached = parseCached(row);
        return cached === null ? null : toWeather(city, cached, true, row.fetchedAt);
      }
      if (row !== undefined && now - row.fetchedAt <= HOUR_MS) {
        const cached = parseCached(row);
        if (cached !== null) {
          return toWeather(city, cached, false, row.fetchedAt);
        }
      }
      try {
        const forecast = await deps.client.forecast(
          roundCoordinate(city.latitude),
          roundCoordinate(city.longitude),
          city.timeZone,
        );
        const fetchedAt = ctx.now();
        writeCache(ctx, latitude, longitude, forecast, fetchedAt);
        return toWeather(city, forecast, false, fetchedAt);
      } catch {
        if (row === undefined) {
          return null;
        }
        const cached = parseCached(row);
        return cached === null ? null : toWeather(city, cached, true, row.fetchedAt);
      }
    },
  };
}
