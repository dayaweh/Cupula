import { render, screen, within } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { TodayWeather } from './today-weather.tsx';

const FAKE_NOW = Date.UTC(2026, 10, 13, 15, 0);

const CITY = {
  name: 'Lisboa',
  admin: 'Lisboa',
  country: 'Portugal',
  latitude: 38.72,
  longitude: -9.14,
  timeZone: 'Europe/Lisbon',
} as const;

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(FAKE_NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function renderCard(api: FakeApi, now = FAKE_NOW) {
  const router = createMemoryRouter([{ path: '/', element: <TodayWeather now={now} /> }], {
    initialEntries: ['/'],
  });
  render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

function withCity(api: FakeApi): void {
  api.settings.weather.city = { ...CITY };
}

describe('cartão do clima', () => {
  it('mostra a cidade, agora, mínima e máxima de hoje e os três dias seguintes', async () => {
    const api = new FakeApi().install();
    withCity(api);

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Clima' });
    expect(await within(card).findByText('Lisboa')).toBeInTheDocument();
    expect(within(card).getByText('25°')).toBeInTheDocument();
    expect(within(card).getByText('Parcialmente nublado')).toBeInTheDocument();
    expect(within(card).getByText('18° / 26°')).toBeInTheDocument();
    expect(within(card).getByText('hoje')).toBeInTheDocument();
    expect(within(card).getByText(/sáb/)).toBeInTheDocument();
    expect(within(card).getByText(/dom/)).toBeInTheDocument();
    expect(within(card).getByText(/seg/)).toBeInTheDocument();
    expect(within(card).queryByText(/vento|umidade|previsão completa/i)).not.toBeInTheDocument();
  });

  it('com dado velho mostra "atualizado há X" mesmo sem stale', async () => {
    const api = new FakeApi().install();
    withCity(api);

    renderCard(api, FAKE_NOW + 3 * 60 * 60 * 1_000);

    expect(await screen.findByText('atualizado há 3 horas')).toBeInTheDocument();
  });

  it('com stale do servidor mostra "atualizado há 2 horas"', async () => {
    const api = new FakeApi().install();
    withCity(api);
    api.settings.online.enabled = false;
    api.weatherCache = {
      latitude: Math.round(CITY.latitude * 100),
      longitude: Math.round(CITY.longitude * 100),
      city: { ...CITY },
      fetchedAt: FAKE_NOW - 2 * 60 * 60 * 1_000,
    };

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Clima' });
    expect(await within(card).findByText('atualizado há 2 horas')).toBeInTheDocument();
  });

  it('sem dado nenhum, o cartão some', async () => {
    const api = new FakeApi().install();
    api.settings.weather.city = null;

    renderCard(api);

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('region', { name: 'Clima' })).not.toBeInTheDocument();
  });

  it('mostra o esqueleto enquanto carrega', () => {
    const api = new FakeApi().install();
    withCity(api);

    renderCard(api);

    expect(screen.getByRole('status', { name: 'Carregando o clima' })).toBeInTheDocument();
  });

  it('com erro, mostra "Tentar de novo" e recarrega', async () => {
    const api = new FakeApi().install();
    withCity(api);
    api.force('GET /weather', 500, 'internal_error');

    renderCard(api);

    expect(await screen.findByText('Não deu para carregar o clima')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
});
