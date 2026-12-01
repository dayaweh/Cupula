import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { TravelTripDetail } from '@cupula/contracts';
import { AppProviders } from '../../../app.tsx';
import { FakeApi } from '../../../test/fake-api.ts';
import type { GlobeAdapter } from './globe-adapter.ts';
import { GlobeTrip } from './globe-trip.tsx';
import { FIXED_NOW } from '../../../../../../test-support/clock.ts';

class FakeGlobeAdapter implements GlobeAdapter {
  readonly calls: { type: string; [key: string]: unknown }[] = [];
  #zoom: ((zoom: number) => void) | null = null;

  flyTo(point: { lat: number; lon: number }, zoom: number): void {
    this.calls.push({ type: 'flyTo', lat: point.lat, lon: point.lon, zoom });
  }

  setMarkers(markers: readonly { id: string }[]): void {
    this.calls.push({ type: 'setMarkers', ids: markers.map((marker) => marker.id) });
  }

  setArcs(arcs: readonly { id: string; from: { lat: number }; to: { lat: number } }[]): void {
    this.calls.push({
      type: 'setArcs',
      arcs: arcs.map((arc) => ({ id: arc.id, from: arc.from.lat, to: arc.to.lat })),
    });
  }

  setVisitedCountries(codes: readonly string[]): void {
    this.calls.push({ type: 'setVisitedCountries', codes });
  }

  setPin(): void {
    this.calls.push({ type: 'setPin' });
  }

  setRotating(): void {
    this.calls.push({ type: 'setRotating' });
  }

  onPick(): () => void {
    return () => undefined;
  }

  onZoom(handler: (zoom: number) => void): () => void {
    this.#zoom = handler;
    return () => {
      this.#zoom = null;
    };
  }

  destroy(): void {
    this.calls.push({ type: 'destroy' });
  }

  of(type: string) {
    return this.calls.filter((call) => call.type === type);
  }

  zoomTo(zoom: number): void {
    this.#zoom?.(zoom);
  }
}

function dayOffset(offset: number): string {
  const date = new Date(FIXED_NOW);
  date.setDate(date.getDate() + offset);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${String(date.getFullYear())}-${month}-${day}`;
}

function seed(api: FakeApi, online = true): TravelTripDetail {
  api.settings = { ...api.settings, online: { enabled: online } };
  const trip = api.addTravelTrip('Lisboa e Porto 2027', {
    startDay: dayOffset(-2),
    endDay: dayOffset(3),
  });
  api.addTravelStop(trip.id, {
    city: 'Lisboa',
    country: 'Portugal',
    countryCode: 'PT',
    startDay: dayOffset(-2),
    endDay: dayOffset(0),
    lat: 38.7223,
    lon: -9.1393,
  });
  api.addTravelStop(trip.id, {
    city: 'Porto',
    country: 'Portugal',
    countryCode: 'PT',
    startDay: dayOffset(0),
    endDay: dayOffset(3),
    lat: 41.1579,
    lon: -8.6291,
  });
  api.addTravelReservation(trip.id, {
    type: 'flight',
    title: 'Voo TP123',
    startAt: FIXED_NOW,
    endAt: FIXED_NOW + 2 * 60 * 60 * 1_000,
    status: 'confirmed',
    place: 'Lisboa',
  });
  api.addTravelItineraryItem(trip.id, {
    day: dayOffset(0),
    title: 'Torre de Belém',
    time: '10:00',
  });
  return trip;
}

function renderTrip(api: FakeApi, trip: TravelTripDetail) {
  const adapter = new FakeGlobeAdapter();
  const factory = vi.fn(() => Promise.resolve(adapter));
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[`/viagens/${trip.id}?aba=mapa`]}>
        <GlobeTrip trip={trip} adapterFactory={factory} />
      </MemoryRouter>
    </AppProviders>,
  );
  return { adapter, factory };
}

describe('mapa da viagem', () => {
  it('liga as paradas por arcos e lista a alternativa', async () => {
    const api = new FakeApi().install();
    const trip = seed(api);
    const { adapter } = renderTrip(api, trip);

    await waitFor(() => {
      expect(adapter.of('setArcs')).toHaveLength(1);
    });
    const arcs = adapter.of('setArcs')[0]?.arcs as readonly { from: number; to: number }[];
    expect(arcs).toHaveLength(1);
    expect(arcs[0]?.from).toBeCloseTo(38.7223, 3);
    expect(arcs[0]?.to).toBeCloseTo(41.1579, 3);
    expect(adapter.of('setMarkers').at(-1)?.ids).toHaveLength(2);

    expect(await screen.findAllByRole('button', { name: 'Ver no globo' })).toHaveLength(2);
    expect(
      (await screen.findAllByText(/^\d{1,2} \w+ \d{4} – \d{1,2} \w+ \d{4}$/u))[0],
    ).toBeVisible();
    expect(
      screen.getByText('Aproxime o globo para ver as reservas e o roteiro do dia.'),
    ).toBeVisible();
  });

  it('ao aproximar mostra as reservas e o roteiro do dia', async () => {
    const api = new FakeApi().install();
    const trip = seed(api);
    const { adapter } = renderTrip(api, trip);
    await waitFor(() => {
      expect(adapter.of('setArcs')).toHaveLength(1);
    });

    adapter.zoomTo(6);
    expect(await screen.findByText('Voo TP123')).toBeVisible();
    expect(await screen.findByText('Torre de Belém')).toBeVisible();
    expect(
      screen.queryByText('Aproxime o globo para ver as reservas e o roteiro do dia.'),
    ).not.toBeInTheDocument();
  });

  it('voa até a parada escolhida na lista', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    const trip = seed(api);
    const { adapter } = renderTrip(api, trip);

    const buttons = await screen.findAllByRole('button', { name: 'Ver no globo' });
    await user.click(buttons[1] as HTMLElement);
    await waitFor(() => {
      expect(adapter.of('flyTo').at(-1)?.lat).toBeCloseTo(41.1579, 3);
    });
  });

  it('desligado mostra só os contornos e o link externo da parada', async () => {
    const api = new FakeApi().install();
    const trip = seed(api, false);
    renderTrip(api, trip);

    expect(await screen.findByText('Mapa detalhado desligado nos Ajustes')).toBeVisible();
    const links = screen.getAllByRole('link', { name: 'Abrir no mapa' });
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute('rel', 'noreferrer noopener');
  });
});
