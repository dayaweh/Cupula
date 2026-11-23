import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { TravelPage } from './travel-page.tsx';

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderTravel(api = new FakeApi(), path = '/viagens') {
  api.install();
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[path]}>
        <TravelPage />
        <LocationProbe />
      </MemoryRouter>
    </AppProviders>,
  );
  return { api, ...view };
}

function seedTrips(api: FakeApi) {
  api.now = Date.UTC(2026, 10, 22, 12);
  api.addTravelTrip('Lisboa e Porto 2027', {
    startDay: '2027-03-03',
    endDay: '2027-03-09',
    status: 'planning',
    budgetTotalCents: 150_000,
    stops: [
      {
        city: 'Lisboa',
        country: 'Portugal',
        countryCode: 'PT',
        startDay: '2027-03-03',
        endDay: '2027-03-06',
      },
      {
        city: 'Porto',
        country: 'Portugal',
        countryCode: 'PT',
        startDay: '2027-03-06',
        endDay: '2027-03-09',
      },
    ],
  });
  api.addTravelTrip('Sintra', { status: 'dream' });
  api.addTravelTrip('Cancún', {
    startDay: '2027-07-01',
    endDay: '2027-07-10',
    status: 'cancelled',
  });
}

describe('lista de viagens', () => {
  it('deixa a navegação encolher dentro da grade para não estourar 360 px', async () => {
    const api = new FakeApi();
    seedTrips(api);
    renderTravel(api);

    const nav = await screen.findByRole('navigation', { name: 'Seções de viagens' });
    expect(nav).toHaveClass('min-w-0');
    expect(within(nav).getByRole('list').className).toContain('overflow-x-auto');
  });

  it('mostra nome, destino, datas, status e dias em cartões', async () => {
    const api = new FakeApi();
    seedTrips(api);
    renderTravel(api);

    const link = await screen.findByRole('link', { name: 'Lisboa e Porto 2027' });
    expect(link).toBeVisible();
    const list = screen.getByRole('list', { name: 'Lista de viagens' });
    expect(within(list).getByText('3–9 mar 2027')).toBeVisible();
    expect(within(list).getByText('Planejando')).toBeVisible();
    expect(within(list).getByText('7 dias')).toBeVisible();
    expect(screen.getByText('2 viagens')).toBeVisible();
    expect(within(list).getByRole('link', { name: 'Cancún' })).toBeVisible();
    expect(within(list).getByText('Arquivada')).toBeVisible();
  });

  it('separa os sonhos no topo, com ver no globo', async () => {
    const api = new FakeApi();
    seedTrips(api);
    renderTravel(api);

    await screen.findByRole('link', { name: 'Lisboa e Porto 2027' });
    const sonhos = screen.getByRole('region', { name: 'Sonhos' });
    expect(within(sonhos).getByRole('link', { name: 'Sintra' })).toBeVisible();
    expect(within(sonhos).getByText('Sonho')).toBeVisible();
    expect(within(sonhos).getByRole('link', { name: 'Ver no globo' })).toHaveAttribute(
      'href',
      '/viagens/quero-conhecer',
    );
    const list = screen.getByRole('list', { name: 'Lista de viagens' });
    expect(within(list).queryByRole('link', { name: 'Sintra' })).toBeNull();
  });

  it('filtra por sonho e por arquivo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    seedTrips(api);
    renderTravel(api);

    await screen.findByRole('link', { name: 'Lisboa e Porto 2027' });
    await user.selectOptions(screen.getByLabelText('Status'), 'dream');
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Lisboa e Porto 2027' })).toBeNull();
    });
    const dreamList = screen.getByRole('list', { name: 'Lista de viagens' });
    expect(within(dreamList).getByRole('link', { name: 'Sintra' })).toBeVisible();
    expect(screen.getByText('1 viagem')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Sonhos' })).toBeNull();

    await user.selectOptions(screen.getByLabelText('Status'), 'cancelled');
    const archiveList = await screen.findByRole('list', { name: 'Lista de viagens' });
    expect(within(archiveList).getByRole('link', { name: 'Cancún' })).toBeVisible();
    expect(within(archiveList).queryByRole('link', { name: 'Sintra' })).toBeNull();
  });

  it('busca com debounce por nome e parada', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    seedTrips(api);
    renderTravel(api);

    await screen.findByRole('link', { name: 'Lisboa e Porto 2027' });
    await user.type(screen.getByLabelText('Buscar viagens'), 'porto');
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Cancún' })).toBeNull();
    });
    expect(await screen.findByRole('link', { name: 'Lisboa e Porto 2027' })).toBeVisible();
    expect(await screen.findByText('1 viagem')).toBeVisible();
  });

  it('ordena por nome', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.UTC(2026, 10, 22, 12);
    api.addTravelTrip('Bahia', { startDay: '2027-01-02', endDay: '2027-01-08' });
    api.addTravelTrip('Acre', { startDay: '2027-02-02', endDay: '2027-02-08' });
    api.addTravelTrip('Curitiba', { startDay: '2027-03-02', endDay: '2027-03-08' });
    renderTravel(api);

    await screen.findByRole('link', { name: 'Bahia' });
    await user.selectOptions(screen.getByLabelText('Ordenar por'), 'name');
    await waitFor(() => {
      const links = screen.getAllByRole('link', { name: /^(Acre|Bahia|Curitiba)$/ });
      expect(links.map((item) => item.textContent)).toEqual(['Acre', 'Bahia', 'Curitiba']);
    });
  });

  it('navega entre cartões com as setas, Home e End', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.UTC(2026, 10, 22, 12);
    api.addTravelTrip('Acre', { startDay: '2027-02-02', endDay: '2027-02-08' });
    api.addTravelTrip('Bahia', { startDay: '2027-01-02', endDay: '2027-01-08' });
    renderTravel(api);

    const first = await screen.findByRole('link', { name: 'Bahia' });
    first.focus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('link', { name: 'Acre' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByRole('link', { name: 'Bahia' })).toHaveFocus();
    await user.keyboard('{End}');
    expect(screen.getByRole('link', { name: 'Acre' })).toHaveFocus();
  });

  it('o atalho V abre a criação', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderTravel(api);

    await screen.findByText('Nenhuma viagem ainda. Crie a primeira.');
    await user.keyboard('v');
    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/viagens/nova');
    });
  });

  it('mostra o vazio', async () => {
    const api = new FakeApi();
    renderTravel(api);

    expect(await screen.findByText('Nenhuma viagem ainda. Crie a primeira.')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Sonhos' })).toBeNull();
  });

  it('mostra erro com tentar de novo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.force('GET /travel/trips', 500, 'internal_error', 'Falha simulada.');
    renderTravel(api);

    expect(await screen.findByText('Não foi possível carregar as viagens')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => {
      expect(api.callsTo('GET', '/travel/trips').length).toBe(2);
    });
  });

  it('mostra destino, próxima reserva e o anel da checklist no cartão', async () => {
    const api = new FakeApi();
    api.now = Date.UTC(2026, 10, 22, 12);
    const trip = api.addTravelTrip('Lisboa e Porto 2027', {
      startDay: '2027-03-03',
      endDay: '2027-03-09',
      stops: [
        {
          city: 'Lisboa',
          country: 'Portugal',
          countryCode: 'PT',
          startDay: '2027-03-03',
          endDay: '2027-03-09',
        },
      ],
    });
    api.addTravelReservation(trip.id, {
      type: 'flight',
      title: 'Voo TP 123',
      startAt: Date.UTC(2027, 2, 3, 22, 40),
      endAt: Date.UTC(2027, 2, 4, 1, 0),
      timeZone: 'Europe/Lisbon',
    });
    api.travelChecklists.push({
      id: 'checklist-mala',
      tripId: trip.id,
      templateId: null,
      name: 'Mala',
      position: 0,
      revision: 1,
      deletedAt: null,
    });
    for (let index = 0; index < 12; index += 1) {
      api.travelChecklistItems.push({
        id: `item-${String(index)}`,
        checklistId: 'checklist-mala',
        title: `Item ${String(index)}`,
        checked: index < 3,
        position: index,
        taskId: null,
        revision: 1,
        deletedAt: null,
      });
    }
    renderTravel(api);

    const link = await screen.findByRole('link', { name: 'Lisboa e Porto 2027' });
    const card = link.closest('[role="article"]');
    expect(card).not.toBeNull();
    expect(within(card as HTMLElement).getByText('Lisboa')).toBeVisible();
    expect(within(card as HTMLElement).getByText(/Voo TP 123/)).toBeVisible();
    expect(within(card as HTMLElement).getByText('3 de 12')).toBeVisible();
    expect(
      within(card as HTMLElement).getByRole('progressbar', { name: 'Mala: 3 de 12' }),
    ).toBeVisible();
  });

  it('carrega a segunda página com carregar mais', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.UTC(2026, 10, 22, 12);
    for (let index = 1; index <= 60; index += 1) {
      const name = `Viagem ${String(index).padStart(2, '0')}`;
      api.addTravelTrip(name, { startDay: '2027-03-03', endDay: '2027-03-09' });
    }
    renderTravel(api);

    await screen.findByRole('link', { name: 'Viagem 01' });
    expect(screen.getAllByRole('link', { name: /^Viagem \d\d$/ })).toHaveLength(50);
    await user.click(screen.getByRole('button', { name: 'Carregar mais' }));
    await waitFor(() => {
      expect(screen.getAllByRole('link', { name: /^Viagem \d\d$/ })).toHaveLength(60);
    });
    expect(screen.getByText('60 viagens')).toBeVisible();
  });

  it('aceita o status sonho na URL e grava de volta', async () => {
    const api = new FakeApi();
    seedTrips(api);
    renderTravel(api, '/viagens?status=sonho');

    const list = await screen.findByRole('list', { name: 'Lista de viagens' });
    expect(within(list).getByRole('link', { name: 'Sintra' })).toBeVisible();
    expect(within(list).queryByRole('link', { name: 'Lisboa e Porto 2027' })).toBeNull();
    expect(screen.getByLabelText('Status')).toHaveValue('dream');
  });
});
