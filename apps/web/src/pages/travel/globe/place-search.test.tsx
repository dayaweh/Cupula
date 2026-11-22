import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { TravelPlaceSearchItem } from '@cupula/contracts';
import { AppProviders } from '../../../app.tsx';
import { FakeApi } from '../../../test/fake-api.ts';
import { GlobePlaceCard } from './globe-place-card.tsx';
import { PlaceSearch } from './place-search.tsx';

function renderSearch(onPick: (item: TravelPlaceSearchItem) => void) {
  const api = new FakeApi().install();
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <PlaceSearch onPick={onPick} />
      </MemoryRouter>
    </AppProviders>,
  );
  return api;
}

describe('busca de lugar', () => {
  it('só busca no Enter e entrega o resultado escolhido', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    const api = renderSearch(onPick);

    const field = screen.getByLabelText('Buscar lugar');
    await user.type(field, 'Sintra');
    expect(api.callsTo('GET', '/travel/geocode')).toHaveLength(0);
    expect(screen.queryByRole('list', { name: 'Resultados da busca' })).not.toBeInTheDocument();

    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(api.callsTo('GET', '/travel/geocode')).toHaveLength(1);
    });
    const results = await screen.findByRole('list', { name: 'Resultados da busca' });
    expect(within(results).getByText('Sintra, Lisboa, Portugal')).toBeVisible();

    await user.click(within(results).getByRole('button', { name: 'Ir para Sintra' }));
    expect(onPick).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Sintra', countryCode: 'PT' }),
    );
  });

  it('avisa quando não acha nada', async () => {
    const user = userEvent.setup();
    renderSearch(vi.fn());
    await user.type(screen.getByLabelText('Buscar lugar'), 'Atlântida');
    await user.keyboard('{Enter}');
    expect(await screen.findByText('Nenhum lugar encontrado.')).toBeVisible();
  });
});

function renderCard(api: FakeApi, place: Parameters<typeof GlobePlaceCard>[0]['place']) {
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <GlobePlaceCard place={place} />
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('cartão do lugar', () => {
  it('adiciona a Quero conhecer a partir do resultado da busca', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    renderCard(api, {
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
      countryCode: 'PT',
      lat: 38.8029,
      lon: -9.3817,
    });

    await user.click(screen.getByRole('button', { name: 'Adicionar a Quero conhecer' }));
    await waitFor(() => {
      expect(api.callsTo('POST', '/travel/places')).toHaveLength(1);
    });
    expect(api.callsTo('POST', '/travel/places')[0]?.body).toMatchObject({
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
      countryCode: 'PT',
      kind: 'wish',
    });
    expect(await screen.findByText('Lugar adicionado a Quero conhecer')).toBeVisible();
  });

  it('marca como visitado com o dia de hoje', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    renderCard(api, {
      name: 'Lisboa',
      city: 'Lisboa',
      country: 'Portugal',
      countryCode: 'PT',
      lat: 38.7223,
      lon: -9.1393,
    });

    await user.click(screen.getByRole('button', { name: 'Marcar como visitado' }));
    await waitFor(() => {
      expect(api.callsTo('POST', '/travel/places')).toHaveLength(1);
    });
    const body = api.callsTo('POST', '/travel/places')[0]?.body as Record<string, unknown>;
    expect(body['kind']).toBe('visited');
    expect(String(body['visitedDay'])).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('cria a viagem sonho para o lugar', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    renderCard(api, {
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
      countryCode: 'PT',
      lat: 38.8029,
      lon: -9.3817,
    });

    await user.click(screen.getByRole('button', { name: 'Criar viagem para cá' }));
    await waitFor(() => {
      expect(
        api.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/trip')),
      ).toHaveLength(1);
    });
    const place = api.travelPlaces.find((entry) => entry.name === 'Sintra');
    expect(place).toBeDefined();
    expect(
      api.calls.some(
        (call) => call.method === 'POST' && call.path === `/travel/places/${place?.id}/trip`,
      ),
    ).toBe(true);
  });

  it('liga o lugar ao mapa externo com segurança', () => {
    const api = new FakeApi().install();
    renderCard(api, {
      name: 'Porto',
      city: 'Porto',
      country: 'Portugal',
      countryCode: 'PT',
      lat: 41.1579,
      lon: -8.6291,
    });
    const link = screen.getByRole('link', { name: 'Abrir no mapa' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noreferrer noopener');
    expect(link.getAttribute('href')).toContain('openstreetmap.org');
  });
});
