import {
  weatherPlaceSchema,
  weatherSchema,
  type Weather,
  type WeatherPlace,
} from '@cupula/contracts';
import { z } from 'zod';
import { apiRequest } from './client.ts';

export const weatherPlaceListSchema = z.object({ items: z.array(weatherPlaceSchema) });
export type WeatherPlaceList = z.infer<typeof weatherPlaceListSchema>;

export const searchWeatherPlaces = (
  query: string,
  signal?: AbortSignal,
): Promise<WeatherPlaceList> =>
  apiRequest({
    path: '/weather/places',
    query: { q: query },
    schema: weatherPlaceListSchema,
    ...(signal ? { signal } : {}),
  });

export const getWeather = (signal?: AbortSignal): Promise<Weather | null> =>
  apiRequest({
    path: '/weather',
    schema: weatherSchema,
    emptyAsNull: true,
    ...(signal ? { signal } : {}),
  });

export type { Weather, WeatherPlace };
