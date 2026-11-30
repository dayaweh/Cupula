import type { WeatherPlace } from '@cupula/contracts';
import { ExternalError } from '../external/http.ts';
import type { WeatherClient, WeatherForecast } from '../external/open-meteo.ts';

export const FAKE_WEATHER_FORECAST: WeatherForecast = Object.freeze({
  current: { temperatureC: 23.4, code: 61 },
  days: Object.freeze([
    { day: '2026-11-30', code: 3, minC: 18.3, maxC: 27.1 },
    { day: '2026-12-01', code: 61, minC: 17.9, maxC: 24.8 },
    { day: '2026-12-02', code: 0, minC: 19.4, maxC: 30.2 },
    { day: '2026-12-03', code: 95, minC: 18.1, maxC: 26.5 },
  ]),
});

export const FAKE_WEATHER_PLACES: readonly WeatherPlace[] = Object.freeze([
  {
    name: 'São Paulo',
    admin: 'São Paulo',
    country: 'Brasil',
    latitude: -23.5505,
    longitude: -46.6333,
    timeZone: 'America/Sao_Paulo',
  },
  {
    name: 'Lisboa',
    admin: 'Lisboa',
    country: 'Portugal',
    latitude: 38.72,
    longitude: -9.14,
    timeZone: 'Europe/Lisbon',
  },
]);

export interface FakeWeatherForecastCall {
  readonly latitude: number;
  readonly longitude: number;
  readonly timeZone: string;
}

export interface FakeWeatherGeocodeCall {
  readonly name: string;
}

export interface FakeWeatherClientOptions {
  readonly forecast?: WeatherForecast | undefined;
  readonly places?: readonly WeatherPlace[] | undefined;
  readonly failForecast?: 'network' | 'timeout' | undefined;
  readonly failGeocode?: 'network' | 'timeout' | undefined;
}

export interface FakeWeatherClient {
  readonly client: WeatherClient;
  readonly forecastCalls: FakeWeatherForecastCall[];
  readonly geocodeCalls: FakeWeatherGeocodeCall[];
  readonly callCount: () => number;
  readonly reset: () => void;
  readonly failNext: (kind: 'forecast' | 'geocode', reason?: 'network' | 'timeout') => void;
}

export function createFakeWeatherClient(options: FakeWeatherClientOptions = {}): FakeWeatherClient {
  const forecastCalls: FakeWeatherForecastCall[] = [];
  const geocodeCalls: FakeWeatherGeocodeCall[] = [];
  const forecast = options.forecast ?? FAKE_WEATHER_FORECAST;
  const places = options.places ?? FAKE_WEATHER_PLACES;
  let nextForecastFailure: 'network' | 'timeout' | undefined = options.failForecast;
  let nextGeocodeFailure: 'network' | 'timeout' | undefined = options.failGeocode;

  function fail(reason: 'network' | 'timeout' | undefined): Promise<never> | null {
    return reason === undefined ? null : Promise.reject(new ExternalError(reason));
  }

  const client: WeatherClient = {
    forecast(latitude, longitude, timeZone): Promise<WeatherForecast> {
      forecastCalls.push({ latitude, longitude, timeZone });
      const reason = nextForecastFailure;
      if (options.failForecast === undefined) {
        nextForecastFailure = undefined;
      }
      return (
        fail(reason) ??
        Promise.resolve({
          current: { ...forecast.current },
          days: forecast.days.map((day) => ({ ...day })),
        })
      );
    },
    geocode(name: string): Promise<WeatherPlace[]> {
      geocodeCalls.push({ name });
      const reason = nextGeocodeFailure;
      if (options.failGeocode === undefined) {
        nextGeocodeFailure = undefined;
      }
      return fail(reason) ?? Promise.resolve(places.map((place) => ({ ...place })));
    },
  };

  return {
    client,
    forecastCalls,
    geocodeCalls,
    callCount: () => forecastCalls.length + geocodeCalls.length,
    reset: () => {
      forecastCalls.length = 0;
      geocodeCalls.length = 0;
      nextForecastFailure = options.failForecast;
      nextGeocodeFailure = options.failGeocode;
    },
    failNext(kind, reason = 'network') {
      if (kind === 'forecast') {
        nextForecastFailure = reason;
      } else {
        nextGeocodeFailure = reason;
      }
    },
  };
}
