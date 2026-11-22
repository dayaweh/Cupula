import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { agendaKeys } from './agenda-hooks.ts';
import { createTravelPlace as createTravelPlaceRequest } from './travel.ts';
import {
  travelPlaceSearchKey,
  useCreateTravelPlace,
  useCreateTripFromTravelPlace,
  useTravelTimeline,
  useTravelVisited,
  useTravelWishlist,
  useVisitTravelPlace,
} from './travel-place-hooks.ts';
import { travelKeys } from './travel-hooks.ts';

function setup() {
  const api = new FakeApi().install();
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 0 },
      mutations: { retry: false },
    },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { api, client, wrapper };
}

function invalidated(client: QueryClient, key: Parameters<QueryClient['getQueryState']>[0]) {
  return client.getQueryState(key)?.isInvalidated;
}

describe('hooks de Viagens: lugares', () => {
  it('lê "Quero conhecer", "Por onde andei" e a linha do tempo', async () => {
    const { api, wrapper } = setup();
    api.addTravelPlace('Sintra', { city: 'Sintra', country: 'Portugal', countryCode: 'PT' });
    api.addTravelPlace('Lisboa', {
      kind: 'visited',
      city: 'Lisboa',
      country: 'Portugal',
      countryCode: 'PT',
      visitedDay: '2027-03-04',
    });

    const wishlist = renderHook(() => useTravelWishlist(), { wrapper });
    await waitFor(() => {
      expect(wishlist.result.current.isSuccess).toBe(true);
    });
    expect(wishlist.result.current.data?.items.map((item) => item.name)).toEqual(['Sintra']);

    const visited = renderHook(() => useTravelVisited(), { wrapper });
    await waitFor(() => {
      expect(visited.result.current.isSuccess).toBe(true);
    });
    expect(visited.result.current.data?.items.map((item) => item.name)).toEqual(['Lisboa']);

    const timeline = renderHook(() => useTravelTimeline(), { wrapper });
    await waitFor(() => {
      expect(timeline.result.current.isSuccess).toBe(true);
    });
    expect(timeline.result.current.data).toMatchObject({ countryCount: 1, cityCount: 1 });
    expect(travelPlaceSearchKey('sintra')).toEqual(['travel', 'places', 'search', 'sintra']);
  });

  it('criar lugar refaz lugares, linha do tempo e busca sem mexer na agenda', async () => {
    const { client, wrapper } = setup();
    client.setQueryData(travelKeys.places('wish'), { items: [] });
    client.setQueryData(travelKeys.places('visited'), { items: [] });
    client.setQueryData(travelKeys.timeline, {});
    client.setQueryData(agendaKeys.search, { items: [] });
    client.setQueryData(agendaKeys.feeds, {});

    const create = renderHook(() => useCreateTravelPlace(), { wrapper });
    await act(async () => {
      await create.result.current.mutateAsync({
        name: 'Sintra',
        city: 'Sintra',
        country: 'Portugal',
        countryCode: 'PT',
      });
    });

    expect(invalidated(client, travelKeys.places('wish'))).toBe(true);
    expect(invalidated(client, travelKeys.places('visited'))).toBe(true);
    expect(invalidated(client, travelKeys.timeline)).toBe(true);
    expect(invalidated(client, agendaKeys.search)).toBe(true);
    expect(invalidated(client, agendaKeys.feeds)).toBe(false);
  });

  it('marcar visitado refaz lugares e linha do tempo', async () => {
    const { api, client, wrapper } = setup();
    const place = await createTravelPlaceRequest({
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
      countryCode: 'PT',
    });
    client.setQueryData(travelKeys.places('wish'), { items: [] });
    client.setQueryData(travelKeys.timeline, {});

    const visit = renderHook(() => useVisitTravelPlace(), { wrapper });
    await act(async () => {
      await visit.result.current.mutateAsync({
        id: place.id,
        input: { day: '2027-03-04' },
      });
    });

    expect(invalidated(client, travelKeys.places('wish'))).toBe(true);
    expect(invalidated(client, travelKeys.timeline)).toBe(true);
    expect(api.callsTo('POST', `/travel/places/${place.id}/visit`)).toHaveLength(1);
  });

  it('viagem sonho a partir do lugar refaz a viagem e a Início', async () => {
    const { api, client, wrapper } = setup();
    const place = api.addTravelPlace('Sintra', { city: 'Sintra', country: 'Portugal' });
    client.setQueryData(travelKeys.all, { items: [] });
    client.setQueryData(travelKeys.overview, {});
    client.setQueryData(travelKeys.places('wish'), { items: [] });

    const create = renderHook(() => useCreateTripFromTravelPlace(), { wrapper });
    let tripId = '';
    await act(async () => {
      const trip = await create.result.current.mutateAsync({ id: place.id, input: {} });
      tripId = trip.id;
    });

    expect(client.getQueryData(travelKeys.detail(tripId))).toBeDefined();
    expect(invalidated(client, travelKeys.all)).toBe(true);
    expect(invalidated(client, travelKeys.overview)).toBe(true);
    expect(invalidated(client, travelKeys.places('wish'))).toBe(true);
  });
});
