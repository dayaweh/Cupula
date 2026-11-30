import { useQuery } from '@tanstack/react-query';
import * as weatherApi from './weather.ts';

export const weatherKeys = {
  all: ['weather'] as const,
  current: ['weather', 'current'] as const,
  places: (query: string) => ['weather', 'places', query] as const,
} as const;

export function useWeather(enabled = true) {
  return useQuery({
    queryKey: weatherKeys.current,
    queryFn: ({ signal }) => weatherApi.getWeather(signal),
    enabled,
  });
}

export function useWeatherPlaces(query: string, enabled = true) {
  const term = query.trim();
  return useQuery({
    queryKey: weatherKeys.places(term),
    queryFn: ({ signal }) => weatherApi.searchWeatherPlaces(term, signal),
    enabled: enabled && term.length >= 2,
  });
}
