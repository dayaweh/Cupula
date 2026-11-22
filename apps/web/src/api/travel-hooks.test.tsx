import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { agendaKeys } from './agenda-hooks.ts';
import { financeKeys } from './finance-hooks.ts';
import { createTravelTrip as createTravelTripRequest } from './travel.ts';
import {
  travelKeys,
  useCreateTravelExpense,
  useCreateTravelTrip,
  useSetTravelReservationPaid,
  useTravelChecklistTemplates,
  useTravelItinerary,
  useTravelOverview,
  useTravelPhotos,
  useTravelTrip,
  useTravelTrips,
  useUploadTravelPhoto,
} from './travel-hooks.ts';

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

describe('chaves de cache de Viagens (5.9)', () => {
  it('usa as chaves do contrato', () => {
    expect(travelKeys.all).toEqual(['travel']);
    expect(travelKeys.list({})).toEqual([
      'travel',
      'list',
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(travelKeys.detail('t1')).toEqual(['travel', 't1']);
    expect(travelKeys.itinerary('t1')).toEqual(['travel', 't1', 'itinerary']);
    expect(travelKeys.reservations('t1')).toEqual(['travel', 't1', 'reservations']);
    expect(travelKeys.budget('t1')).toEqual(['travel', 't1', 'budget']);
    expect(travelKeys.expenses('t1')).toEqual(['travel', 't1', 'expenses']);
    expect(travelKeys.checklists('t1')).toEqual(['travel', 't1', 'checklists']);
    expect(travelKeys.photos('t1')).toEqual(['travel', 't1', 'photos']);
    expect(travelKeys.map('t1')).toEqual(['travel', 't1', 'map']);
    expect(travelKeys.overview).toEqual(['travel', 'overview']);
    expect(travelKeys.rates('EUR', '2026-11-10')).toEqual(['travel', 'rates', 'EUR', '2026-11-10']);
    expect(travelKeys.places('wish')).toEqual(['travel', 'places', 'wish']);
    expect(travelKeys.timeline).toEqual(['travel', 'timeline']);
    expect(travelKeys.checklistTemplates).toEqual(['travel', 'checklist-templates']);
  });
});

describe('hooks de Viagens: consultas', () => {
  it('lê lista, detalhe, roteiro, Início, fotos e modelos', async () => {
    const { api, wrapper } = setup();
    const account = api.addFinanceAccount('Conta', 'checking');
    const trip = api.addTravelTrip('Lisboa', {
      startDay: '2027-03-03',
      endDay: '2027-03-06',
      defaultAccountId: account.id,
    });
    api.addTravelPhoto(trip.id, { fileName: 'capa.jpg' });

    const list = renderHook(() => useTravelTrips({ sort: 'date' }), { wrapper });
    await waitFor(() => {
      expect(list.result.current.isSuccess).toBe(true);
    });
    expect(list.result.current.data?.pages[0]?.items[0]?.id).toBe(trip.id);

    const detail = renderHook(() => useTravelTrip(trip.id), { wrapper });
    await waitFor(() => {
      expect(detail.result.current.isSuccess).toBe(true);
    });
    expect(detail.result.current.data?.name).toBe('Lisboa');

    const itinerary = renderHook(() => useTravelItinerary(trip.id), { wrapper });
    await waitFor(() => {
      expect(itinerary.result.current.isSuccess).toBe(true);
    });
    expect(itinerary.result.current.data?.days).toHaveLength(4);

    const photos = renderHook(() => useTravelPhotos(trip.id), { wrapper });
    await waitFor(() => {
      expect(photos.result.current.isSuccess).toBe(true);
    });
    expect(photos.result.current.data?.items).toHaveLength(1);

    const templates = renderHook(() => useTravelChecklistTemplates(), { wrapper });
    await waitFor(() => {
      expect(templates.result.current.isSuccess).toBe(true);
    });
    expect(templates.result.current.data?.items[0]?.name).toBe('Mala');

    const overview = renderHook(() => useTravelOverview(), { wrapper });
    await waitFor(() => {
      expect(overview.result.current.isSuccess).toBe(true);
    });
    expect(overview.result.current.data?.next?.tripId).toBe(trip.id);
  });
});

describe('hooks de Viagens: invalidação', () => {
  it('criar viagem refaz travel, agenda, busca e Início', async () => {
    const { api, client, wrapper } = setup();
    api.addFinanceAccount('Conta', 'checking');
    client.setQueryData(travelKeys.all, { items: [] });
    client.setQueryData(agendaKeys.feeds, { items: [] });
    client.setQueryData(agendaKeys.search, { items: [] });
    client.setQueryData(travelKeys.overview, {});
    client.setQueryData(financeKeys.all, {});

    const create = renderHook(() => useCreateTravelTrip(), { wrapper });
    let id = '';
    await act(async () => {
      const trip = await create.result.current.mutateAsync({
        name: 'Lisboa',
        timeZone: 'Europe/Lisbon',
        startDay: '2027-03-03',
        endDay: '2027-03-06',
      });
      id = trip.id;
    });

    expect(client.getQueryData(travelKeys.detail(id))).toBeDefined();
    expect(invalidated(client, travelKeys.all)).toBe(true);
    expect(invalidated(client, agendaKeys.feeds)).toBe(true);
    expect(invalidated(client, agendaKeys.search)).toBe(true);
    expect(invalidated(client, travelKeys.overview)).toBe(true);
    expect(invalidated(client, financeKeys.all)).toBe(false);
  });

  it('gasto refaz orçamento, detalhe e Finanças', async () => {
    const { api, client, wrapper } = setup();
    const account = api.addFinanceAccount('Conta', 'checking');
    const trip = await createTravelTripRequest({
      name: 'Lisboa',
      timeZone: 'Europe/Lisbon',
      defaultAccountId: account.id,
      startDay: '2026-11-01',
      endDay: '2026-11-30',
    });
    client.setQueryData(travelKeys.budget(trip.id), {});
    client.setQueryData(travelKeys.detail(trip.id), trip);
    client.setQueryData(financeKeys.all, {});
    client.setQueryData(agendaKeys.feeds, {});

    const create = renderHook(() => useCreateTravelExpense(), { wrapper });
    await act(async () => {
      await create.result.current.mutateAsync({
        tripId: trip.id,
        input: {
          category: 'food',
          description: 'Jantar',
          day: '2026-11-12',
          amountMinor: 4_500,
          currency: 'BRL',
        },
      });
    });

    expect(invalidated(client, travelKeys.budget(trip.id))).toBe(true);
    expect(invalidated(client, travelKeys.detail(trip.id))).toBe(true);
    expect(invalidated(client, financeKeys.all)).toBe(true);
    expect(invalidated(client, agendaKeys.feeds)).toBe(false);
  });

  it('marcar reserva paga refaz Finanças e orçamento', async () => {
    const { api, client, wrapper } = setup();
    const account = api.addFinanceAccount('Conta', 'checking');
    const trip = await createTravelTripRequest({
      name: 'Lisboa',
      timeZone: 'Europe/Lisbon',
      defaultAccountId: account.id,
      startDay: '2027-03-03',
      endDay: '2027-03-06',
    });
    const reservation = api.addTravelReservation(trip.id, {
      title: 'Voo',
      startAt: Date.parse('2027-03-03T22:40:00Z'),
      endAt: Date.parse('2027-03-04T00:10:00Z'),
      timeZone: 'Europe/Lisbon',
      amountMinor: 42_000,
      currency: 'EUR',
    });
    client.setQueryData(travelKeys.budget(trip.id), {});
    client.setQueryData(travelKeys.detail(trip.id), trip);
    client.setQueryData(travelKeys.reservations(trip.id), { items: [] });
    client.setQueryData(financeKeys.all, {});
    client.setQueryData(travelKeys.overview, {});

    const paid = renderHook(() => useSetTravelReservationPaid(), { wrapper });
    await act(async () => {
      await paid.result.current.mutateAsync({
        tripId: trip.id,
        reservationId: reservation.id,
        input: { paid: true, baseRevision: reservation.revision },
      });
    });

    expect(invalidated(client, financeKeys.all)).toBe(true);
    expect(invalidated(client, travelKeys.budget(trip.id))).toBe(true);
    expect(invalidated(client, travelKeys.reservations(trip.id))).toBe(true);
  });

  it('foto refaz fotos e detalhe sem mexer no Finanças', async () => {
    const { client, wrapper } = setup();
    const trip = await createTravelTripRequest({
      name: 'Lisboa',
      timeZone: 'Europe/Lisbon',
      startDay: '2027-03-03',
      endDay: '2027-03-06',
    });
    client.setQueryData(travelKeys.photos(trip.id), { items: [] });
    client.setQueryData(travelKeys.detail(trip.id), trip);
    client.setQueryData(financeKeys.all, {});

    const upload = renderHook(() => useUploadTravelPhoto(), { wrapper });
    await act(async () => {
      await upload.result.current.mutateAsync({
        tripId: trip.id,
        file: new File(['foto'], 'capa.jpg', { type: 'image/jpeg' }),
      });
    });

    expect(invalidated(client, travelKeys.photos(trip.id))).toBe(true);
    expect(invalidated(client, travelKeys.detail(trip.id))).toBe(true);
    expect(invalidated(client, financeKeys.all)).toBe(false);
  });
});
