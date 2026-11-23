import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../../app.tsx';
import { FakeApi } from '../../../test/fake-api.ts';
import type { GlobeAdapter } from './globe-adapter.ts';
import { VisitedPage } from './visited-page.tsx';
import { WishlistPage } from './wishlist-page.tsx';

class FakeGlobeAdapter implements GlobeAdapter {
  readonly calls: { type: string; [key: string]: unknown }[] = [];

  flyTo(point: { lat: number; lon: number }, zoom: number): void {
    this.calls.push({ type: 'flyTo', lat: point.lat, lon: point.lon, zoom });
  }

  setMarkers(markers: readonly { id: string }[]): void {
    this.calls.push({ type: 'setMarkers', ids: markers.map((marker) => marker.id) });
  }

  setArcs(): void {
    this.calls.push({ type: 'setArcs' });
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

  onZoom(): () => void {
    return () => undefined;
  }

  destroy(): void {
    this.calls.push({ type: 'destroy' });
  }

  of(type: string) {
    return this.calls.filter((call) => call.type === type);
  }
}

const adapters: FakeGlobeAdapter[] = [];

interface SetupOptions {
  readonly online?: boolean;
  readonly seed?: (api: FakeApi) => void;
}

function setup(
  path: string | ((api: FakeApi) => string),
  component: 'wishlist' | 'visited',
  options: SetupOptions = {},
) {
  const api = new FakeApi().install();
  api.now = Date.UTC(2026, 10, 22, 12);
  api.settings = { ...api.settings, online: { enabled: options.online ?? true } };
  options.seed?.(api);
  const entry = typeof path === 'string' ? path : path(api);
  const adapter = new FakeGlobeAdapter();
  adapters.push(adapter);
  const factory = vi.fn(() => Promise.resolve(adapter));
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[entry]}>
        {component === 'wishlist' ? (
          <WishlistPage adapterFactory={factory} />
        ) : (
          <VisitedPage adapterFactory={factory} />
        )}
      </MemoryRouter>
    </AppProviders>,
  );
  return { api, adapter, factory };
}

afterEach(() => {
  adapters.length = 0;
});

describe('Quero conhecer', () => {
  it('mostra a busca, a lista e os pinos no globo', async () => {
    const { adapter } = setup('/viagens/quero-conhecer', 'wishlist', {
      seed: (api) => {
        api.addTravelPlace('Sintra', {
          city: 'Sintra',
          country: 'Portugal',
          countryCode: 'PT',
          lat: 38.8029,
          lon: -9.3817,
        });
        api.addTravelPlace('Faro', { city: 'Faro', country: 'Portugal', countryCode: 'PT' });
      },
    });

    expect(await screen.findByText('Sintra')).toBeVisible();
    expect(screen.getByLabelText('Buscar lugar')).toBeVisible();
    await waitFor(() => {
      expect(adapter.of('setMarkers').at(-1)?.ids).toEqual([expect.stringMatching(/^place:/)]);
    });
    expect(screen.getByRole('link', { name: 'Abrir no mapa' })).toHaveAttribute(
      'rel',
      'noreferrer noopener',
    );
  });

  it('desligado esconde a busca e deixa cada local abrir no mapa', async () => {
    setup('/viagens/quero-conhecer', 'wishlist', {
      online: false,
      seed: (api) => {
        api.addTravelPlace('Sintra', {
          city: 'Sintra',
          country: 'Portugal',
          countryCode: 'PT',
          lat: 38.8029,
          lon: -9.3817,
        });
        api.addTravelPlace('Faro', { city: 'Faro', country: 'Portugal', countryCode: 'PT' });
      },
    });

    expect(await screen.findByText('Sintra')).toBeVisible();
    expect(screen.queryByLabelText('Buscar lugar')).not.toBeInTheDocument();
    expect(screen.getByText('Mapa detalhado desligado nos Ajustes')).toBeVisible();
    expect(screen.getAllByRole('link', { name: 'Abrir no mapa' })).toHaveLength(1);
    expect(screen.getByText('Sem localização')).toBeVisible();
  });

  it('busca por Enter, voa e adiciona o lugar à lista', async () => {
    const user = userEvent.setup();
    const { api, adapter } = setup('/viagens/quero-conhecer', 'wishlist');
    const field = await screen.findByLabelText('Buscar lugar');
    await user.type(field, 'Sintra');
    await user.keyboard('{Enter}');
    await screen.findByRole('button', { name: 'Ir para Sintra' });
    await user.click(screen.getByRole('button', { name: 'Ir para Sintra' }));

    const card = await screen.findByRole('region', { name: 'Lugar' });
    expect(within(card).getByText('Sintra, Portugal')).toBeVisible();
    expect(adapter.of('flyTo')).toHaveLength(1);
    await user.click(within(card).getByRole('button', { name: 'Adicionar a Quero conhecer' }));
    await waitFor(() => {
      expect(api.callsTo('POST', '/travel/places')).toHaveLength(1);
    });
    expect(await screen.findByText('Lugar adicionado a Quero conhecer')).toBeVisible();
  });

  it('foca e voa até o lugar pedido por ?lugar=', async () => {
    const { adapter } = setup((api) => {
      const place = api.addTravelPlace('Sintra', {
        city: 'Sintra',
        country: 'Portugal',
        countryCode: 'PT',
        lat: 38.8029,
        lon: -9.3817,
      });
      return `/viagens/quero-conhecer?lugar=${place.id}`;
    }, 'wishlist');

    const item = (await screen.findByText('Sintra')).closest('li');
    await waitFor(() => {
      expect(item).toHaveAttribute('aria-current', 'true');
    });
    await waitFor(() => {
      expect(adapter.of('flyTo')).toHaveLength(1);
    });
    expect(adapter.of('flyTo')[0]).toMatchObject({ lat: 38.8029, lon: -9.3817 });
  });
});

describe('Por onde andei', () => {
  function seedVisited(api: FakeApi) {
    api.addTravelPlace('Lisboa', {
      kind: 'visited',
      city: 'Lisboa',
      country: 'Portugal',
      countryCode: 'PT',
      lat: 38.7223,
      lon: -9.1393,
      visitedDay: '2027-03-04',
    });
    api.addTravelPlace('Porto', {
      kind: 'visited',
      city: 'Porto',
      country: 'Portugal',
      countryCode: 'PT',
      lat: 41.1579,
      lon: -8.6291,
      visitedDay: '2027-03-08',
    });
    api.addTravelPlace('Paris', {
      kind: 'visited',
      city: 'Paris',
      country: 'França',
      countryCode: 'FR',
      lat: 48.8566,
      lon: 2.3522,
      visitedDay: '2026-07-01',
    });
  }

  it('conta países e cidades, pinta o globo e mostra a linha do tempo', async () => {
    const { adapter } = setup('/viagens/por-onde-andei', 'visited', { seed: seedVisited });

    expect(await screen.findByText('2 países, 3 cidades')).toBeVisible();
    await waitFor(() => {
      expect(adapter.of('setVisitedCountries').at(-1)?.codes).toEqual(['FR', 'PT']);
    });
    expect(adapter.of('setMarkers').at(-1)?.ids).toHaveLength(3);

    const timeline = screen.getByRole('region', { name: 'Linha do tempo' });
    expect(within(timeline).getByRole('heading', { name: '2027' })).toBeVisible();
    expect(within(timeline).getByText('Lisboa')).toBeVisible();
    expect(within(timeline).getByRole('heading', { name: '2026' })).toBeVisible();
  });

  it('abre o cartão do lugar no pino solto, com as três ações', async () => {
    const user = userEvent.setup();
    setup('/viagens/por-onde-andei', 'visited');
    const globe = await screen.findByRole('application', { name: 'Globo da área Viagens' });
    globe.focus();
    await user.keyboard('{ArrowRight}{ArrowUp}{Enter}');

    const card = await screen.findByRole('region', { name: 'Lugar' });
    expect(within(card).getByLabelText('Nome do lugar')).toBeVisible();
    expect(within(card).getByRole('button', { name: 'Criar viagem para cá' })).toBeVisible();
    expect(within(card).getByRole('button', { name: 'Adicionar a Quero conhecer' })).toBeVisible();
    expect(within(card).getByRole('button', { name: 'Marcar como visitado' })).toBeVisible();
    expect(within(card).getByRole('link', { name: 'Abrir no mapa' })).toHaveAttribute(
      'rel',
      'noreferrer noopener',
    );
  });

  it('mostra o vazio sem lugares visitados', async () => {
    setup('/viagens/por-onde-andei', 'visited');
    expect(await screen.findByText('Nenhum lugar visitado ainda.')).toBeVisible();
  });
});
