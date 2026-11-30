import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { useWeather, useWeatherPlaces, weatherKeys } from './weather-hooks.ts';

const CITY = {
  name: 'Lisboa',
  admin: null,
  country: 'Portugal',
  latitude: 38.72,
  longitude: -9.14,
  timeZone: 'Europe/Lisbon',
} as const;

function setup() {
  const api = new FakeApi().install();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { api, client, wrapper };
}

describe('chaves e leituras do Clima', () => {
  it('usa as chaves do dia e da busca', () => {
    expect(weatherKeys.all).toEqual(['weather']);
    expect(weatherKeys.current).toEqual(['weather', 'current']);
    expect(weatherKeys.places('Lisboa')).toEqual(['weather', 'places', 'Lisboa']);
  });

  it('lê o clima e não busca sem cidade', async () => {
    const { api, wrapper } = setup();

    const empty = renderHook(() => useWeather(), { wrapper });
    await waitFor(() => {
      expect(empty.result.current.isSuccess).toBe(true);
    });
    expect(empty.result.current.data).toBeNull();

    api.settings = { ...api.settings, weather: { city: CITY } };
    const withCity = renderHook(() => useWeather(), { wrapper });
    await waitFor(() => {
      expect(withCity.result.current.data?.city.name).toBe('Lisboa');
    });
  });

  it('busca lugares só com texto e devolve o resultado do fake', async () => {
    const { wrapper } = setup();

    const hidden = renderHook(() => useWeatherPlaces('L'), { wrapper });
    expect(hidden.result.current.fetchStatus).toBe('idle');

    const places = renderHook(() => useWeatherPlaces('Lisboa'), { wrapper });
    await waitFor(() => {
      expect(places.result.current.isSuccess).toBe(true);
    });
    expect(places.result.current.data?.items[0]?.name).toBe('Lisboa');
  });
});
