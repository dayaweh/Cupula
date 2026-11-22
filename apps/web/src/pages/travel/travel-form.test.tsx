import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { NewTripPage, TravelForm } from './travel-form.tsx';

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderNew(api = new FakeApi()) {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={['/viagens/nova']}>
        <NewTripPage />
        <LocationProbe />
      </MemoryRouter>
    </AppProviders>,
  );
}

function seedOptions(api: FakeApi) {
  const casa = api.addCupola('Casa');
  const lazer = api.addLifeArea('Lazer');
  const conta = api.addFinanceAccount('Conta corrente', 'checking');
  const tag = {
    id: api.id(),
    name: 'Prado',
    color: null,
    createdAt: api.now,
    updatedAt: api.now,
  };
  api.tags.push(tag);
  return { casa, lazer, conta, tag };
}

describe('formulário de viagem', () => {
  it('cria a viagem com paradas, tag, área, cúpula, conta e orçamento', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.UTC(2026, 10, 22, 12);
    const options = seedOptions(api);
    renderNew(api);

    const dialog = await screen.findByRole('dialog', { name: 'Nova viagem' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Lisboa e Porto 2027');
    await user.selectOptions(within(dialog).getByLabelText('Área da vida'), options.lazer.id);
    await user.selectOptions(within(dialog).getByLabelText('Cúpula'), options.casa.id);
    await user.selectOptions(within(dialog).getByLabelText('Conta padrão'), options.conta.id);
    await user.type(within(dialog).getByLabelText('Orçamento inicial'), '1.200,00');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Prado' }));

    await user.click(within(dialog).getByRole('button', { name: 'Adicionar parada' }));
    const first = within(dialog).getByRole('group', { name: 'Parada 1' });
    await user.type(within(first).getByLabelText('Cidade'), 'Lisboa');
    await user.type(within(first).getByLabelText('País'), 'Portugal');
    await user.type(within(first).getByLabelText('Chegada'), '2027-03-03');
    await user.type(within(first).getByLabelText('Saída'), '2027-03-06');

    await user.click(within(dialog).getByRole('button', { name: 'Adicionar parada' }));
    const second = within(dialog).getByRole('group', { name: 'Parada 2' });
    await user.type(within(second).getByLabelText('Cidade'), 'Porto');
    await user.type(within(second).getByLabelText('País'), 'Portugal');
    await user.type(within(second).getByLabelText('Chegada'), '2027-03-06');
    await user.type(within(second).getByLabelText('Saída'), '2027-03-09');

    await user.click(within(dialog).getByRole('button', { name: 'Criar viagem' }));

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/viagens/');
    });
    const trip = api.travelTrips.find((item) => item.name === 'Lisboa e Porto 2027');
    expect(trip).toBeDefined();
    expect(trip?.lifeAreaId).toBe(options.lazer.id);
    expect(trip?.cupolaId).toBe(options.casa.id);
    expect(trip?.defaultAccountId).toBe(options.conta.id);
    expect(trip?.budgetTotalCents).toBe(120_000);
    expect(
      api.taggings.find((item) => item.entityType === 'travel_trip' && item.entityId === trip?.id)
        ?.tagIds,
    ).toEqual([options.tag.id]);
    const stops = api.travelStops
      .filter((item) => item.tripId === trip?.id && item.deletedAt === null)
      .map((item) => [item.city, item.startDay, item.endDay]);
    expect(stops).toEqual([
      ['Lisboa', '2027-03-03', '2027-03-06'],
      ['Porto', '2027-03-06', '2027-03-09'],
    ]);
  });

  it('cobra o nome obrigatório', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderNew(api);

    const dialog = await screen.findByRole('dialog', { name: 'Nova viagem' });
    await user.click(within(dialog).getByRole('button', { name: 'Criar viagem' }));

    expect(await within(dialog).findByText('Campo obrigatório.')).toBeVisible();
    expect(api.callsTo('POST', '/travel/trips').length).toBe(0);
  });

  it('edita nome, datas e orçamento de uma viagem', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.UTC(2026, 10, 22, 12);
    const trip = api.addTravelTrip('Lisboa', {
      startDay: '2027-03-03',
      endDay: '2027-03-09',
      budgetTotalCents: 50_000,
    });
    api.install();
    render(
      <AppProviders initialStatus={api.status()}>
        <MemoryRouter initialEntries={[`/viagens/${trip.id}`]}>
          <TravelForm open tripId={trip.id} onOpenChange={() => undefined} />
        </MemoryRouter>
      </AppProviders>,
    );

    const dialog = await screen.findByRole('dialog', { name: 'Editar viagem' });
    const name = await within(dialog).findByLabelText('Nome');
    await waitFor(() => {
      expect(name).toHaveValue('Lisboa');
    });
    await user.clear(name);
    await user.type(name, 'Lisboa e Porto 2027');
    const budget = within(dialog).getByLabelText('Orçamento inicial');
    await user.clear(budget);
    await user.type(budget, '1.500,00');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar viagem' }));

    await waitFor(() => {
      expect(api.travelTrips.find((item) => item.id === trip.id)?.name).toBe('Lisboa e Porto 2027');
    });
    expect(api.travelTrips.find((item) => item.id === trip.id)?.budgetTotalCents).toBe(150_000);
  });

  it('edita o fuso da viagem', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.UTC(2026, 10, 22, 12);
    const trip = api.addTravelTrip('Lisboa', {
      startDay: '2027-03-03',
      endDay: '2027-03-09',
      timeZone: 'America/Sao_Paulo',
    });
    api.install();
    render(
      <AppProviders initialStatus={api.status()}>
        <MemoryRouter initialEntries={[`/viagens/${trip.id}`]}>
          <TravelForm open tripId={trip.id} onOpenChange={() => undefined} />
        </MemoryRouter>
      </AppProviders>,
    );

    const dialog = await screen.findByRole('dialog', { name: 'Editar viagem' });
    const timeZone = await within(dialog).findByLabelText('Fuso da viagem');
    expect(timeZone).toHaveValue('America/Sao_Paulo');
    await user.selectOptions(timeZone, 'Europe/Lisbon');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar viagem' }));

    await waitFor(() => {
      expect(api.travelTrips.find((item) => item.id === trip.id)?.timeZone).toBe('Europe/Lisbon');
    });
  });
});
