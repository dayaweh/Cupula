import { z } from 'zod';
import { timeZoneSchema } from '@cupula/contracts';
import type { WeatherPlace } from '@cupula/contracts';
import { ValidationError } from '../errors.ts';
import { EXTERNAL_HOSTS, ExternalError, fetchJson } from './http.ts';

const FORECAST_PATH = '/v1/forecast';
const GEOCODE_PATH = '/v1/search';
const MAX_JSON_BYTES = 256 * 1_024;
const DEFAULT_TIMEOUT_MS = 8_000;
const FORECAST_DAYS = 4;
const PLACE_RESULTS = 8;
const DAY = /^\d{4}-\d{2}-\d{2}$/u;

const latitudeSchema = z.number().min(-90).max(90);
const longitudeSchema = z.number().min(-180).max(180);

const daySchema = z.string().regex(DAY, 'Data inválida.');

const forecastSchema = z
  .object({
    current: z.object({
      temperature_2m: z.number(),
      weather_code: z.int(),
    }),
    daily: z.object({
      time: z.array(daySchema).min(1).max(FORECAST_DAYS),
      weather_code: z.array(z.int()),
      temperature_2m_max: z.array(z.number()),
      temperature_2m_min: z.array(z.number()),
    }),
  })
  .refine(
    (value) =>
      value.daily.weather_code.length === value.daily.time.length &&
      value.daily.temperature_2m_max.length === value.daily.time.length &&
      value.daily.temperature_2m_min.length === value.daily.time.length,
    'Listas de dias inconsistentes.',
  );

const placeSchema = z.object({
  name: z.string().trim().min(1).max(120),
  admin1: z.string().trim().min(1).max(120).nullable().optional(),
  country: z.string().trim().min(1).max(80),
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  timezone: timeZoneSchema,
});

const geocodeSchema = z.object({
  results: z.array(z.unknown()).optional(),
});

export interface WeatherForecastCurrent {
  readonly temperatureC: number;
  readonly code: number;
}

export interface WeatherForecastDay {
  readonly day: string;
  readonly code: number;
  readonly minC: number;
  readonly maxC: number;
}

export interface WeatherForecast {
  readonly current: WeatherForecastCurrent;
  readonly days: readonly WeatherForecastDay[];
}

export interface WeatherClient {
  forecast(latitude: number, longitude: number, timeZone: string): Promise<WeatherForecast>;
  geocode(name: string): Promise<WeatherPlace[]>;
}

export interface OpenMeteoDeps {
  readonly fetch?: typeof fetch | undefined;
  readonly timeoutMs?: number | undefined;
}

export function roundedCoordinate(value: number): string {
  return String(Math.round(value * 100) / 100);
}

function assertCoordinate(value: unknown, schema: z.ZodType<number>, message: string): number {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new ValidationError(message);
  }
  return parsed.data;
}

function parseForecast(payload: unknown): WeatherForecast {
  const parsed = forecastSchema.safeParse(payload);
  if (!parsed.success) {
    throw new ExternalError('network');
  }
  const { current, daily } = parsed.data;
  return {
    current: { temperatureC: current.temperature_2m, code: current.weather_code },
    days: daily.time.map((day, index) => ({
      day,
      code: daily.weather_code[index] ?? 0,
      minC: daily.temperature_2m_min[index] ?? 0,
      maxC: daily.temperature_2m_max[index] ?? 0,
    })),
  };
}

export function createOpenMeteoWeatherClient(deps: OpenMeteoDeps = {}): WeatherClient {
  const http = { fetch: deps.fetch, timeoutMs: deps.timeoutMs ?? DEFAULT_TIMEOUT_MS };

  return {
    async forecast(latitude, longitude, timeZone) {
      const lat = assertCoordinate(latitude, latitudeSchema, 'Coordenada inválida.');
      const lon = assertCoordinate(longitude, longitudeSchema, 'Coordenada inválida.');
      const zone = timeZoneSchema.safeParse(timeZone);
      if (!zone.success) {
        throw new ValidationError('Fuso inválido.');
      }
      const payload = await fetchJson(http, {
        host: EXTERNAL_HOSTS.openmeteo,
        path: FORECAST_PATH,
        query: {
          latitude: roundedCoordinate(lat),
          longitude: roundedCoordinate(lon),
          current: 'temperature_2m,weather_code',
          daily: 'weather_code,temperature_2m_max,temperature_2m_min',
          forecast_days: String(FORECAST_DAYS),
          timezone: zone.data,
        },
        maxBytes: MAX_JSON_BYTES,
      });
      return parseForecast(payload);
    },

    async geocode(name) {
      const term = name.trim();
      if (term.length === 0) {
        throw new ValidationError('Digite o lugar.');
      }
      const payload = await fetchJson(http, {
        host: EXTERNAL_HOSTS.openmeteoGeo,
        path: GEOCODE_PATH,
        query: {
          name: term,
          count: String(PLACE_RESULTS),
          language: 'pt',
          format: 'json',
        },
        maxBytes: MAX_JSON_BYTES,
      });
      const envelope = geocodeSchema.safeParse(payload);
      if (!envelope.success) {
        throw new ExternalError('network');
      }
      const places: WeatherPlace[] = [];
      for (const entry of envelope.data.results ?? []) {
        const place = placeSchema.safeParse(entry);
        if (!place.success) {
          continue;
        }
        places.push({
          name: place.data.name,
          admin: place.data.admin1 ?? null,
          country: place.data.country,
          latitude: place.data.latitude,
          longitude: place.data.longitude,
          timeZone: place.data.timezone,
        });
      }
      return places;
    },
  };
}
