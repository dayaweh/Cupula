import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { TripPage } from './trip-page.tsx';

function renderTrip(api: FakeApi, path: string) {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/viagens/:tripId" element={<TripPage />} />
        </Routes>
      </MemoryRouter>
    </AppProviders>,
  );
}

interface Seed {
  readonly tripId: string;
  readonly personId: string;
}

function seedTrip(api: FakeApi): Seed {
  api.now = Date.UTC(2026, 10, 22, 12);
  const conta = api.addFinanceAccount('Conta corrente', 'checking');
  const trip = api.addTravelTrip('Lisboa e Porto 2027', {
    startDay: '2027-03-03',
    endDay: '2027-03-09',
    status: 'planning',
    budgetTotalCents: 300_000,
    defaultAccountId: conta.id,
    createNote: true,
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
  api.travelBudgets.push({
    tripId: trip.id,
    category: 'transport',
    plannedCents: 120_000,
    revision: 1,
  });
  api.addTravelReservation(trip.id, {
    type: 'flight',
    title: 'Voo TP 123',
    startAt: Date.UTC(2027, 2, 3, 22, 40),
    endAt: Date.UTC(2027, 2, 4, 1, 0),
    timeZone: 'Europe/Lisbon',
    place: 'Lisboa',
    confirmationCode: 'ABC123',
    status: 'confirmed',
    amountMinor: 42_000,
    currency: 'EUR',
  });
  api.addTravelExpense(trip.id, {
    category: 'transport',
    description: 'Voo',
    amountMinor: 257_040,
    currency: 'BRL',
  });
  const helena = api.addPerson('Helena Prado');
  api.travelCompanions.push({
    tripId: trip.id,
    personId: helena.id,
    revision: 1,
    deletedAt: null,
  });
  return { tripId: trip.id, personId: helena.id };
}

describe('detalhe da viagem', () => {
  it('mostra o cabeçalho e a visão geral', async () => {
    const api = new FakeApi();
    const seed = seedTrip(api);
    renderTrip(api, `/viagens/${seed.tripId}`);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Lisboa e Porto 2027' }),
    ).toBeVisible();
    expect(screen.getByText('Reservada')).toBeVisible();
    expect(screen.getByText('Pessoal')).toBeVisible();
    expect(screen.getAllByText('3–9 mar 2027').length).toBeGreaterThan(0);

    const resumo = await screen.findByRole('region', { name: 'Resumo' });
    expect(within(resumo).getByText('7 dias')).toBeVisible();
    expect(within(resumo).getByText('R$ 1.200,00')).toBeVisible();
    expect(within(resumo).getByText('R$ 2.570,40')).toBeVisible();

    const reserva = screen.getByText('Próxima reserva').closest('section');
    expect(reserva).not.toBeNull();
    expect(within(reserva as HTMLElement).getByText('Voo TP 123')).toBeVisible();

    const paradas = screen.getByRole('region', { name: 'Paradas' });
    expect(within(paradas).getByText('Lisboa')).toBeVisible();
    expect(within(paradas).getByText('Porto')).toBeVisible();
    expect(within(paradas).getAllByRole('link', { name: 'Ver no globo' })).toHaveLength(2);

    const companheiros = screen.getByRole('region', { name: 'Companheiros' });
    expect(within(companheiros).getByRole('link', { name: 'Helena Prado' })).toBeVisible();

    const diario = screen.getByRole('region', { name: 'Diário' });
    expect(within(diario).getByRole('link', { name: 'Abrir o diário' })).toHaveAttribute(
      'href',
      expect.stringContaining('/anotacoes/'),
    );
  });

  it('mostra as oito abas e abre a aba da URL', async () => {
    const api = new FakeApi();
    const seed = seedTrip(api);
    renderTrip(api, `/viagens/${seed.tripId}?aba=roteiro`);

    await screen.findByRole('heading', { level: 1, name: 'Lisboa e Porto 2027' });
    for (const name of [
      'Visão geral',
      'Roteiro',
      'Reservas',
      'Orçamento',
      'Checklists',
      'Fotos',
      'Lugares',
      'Mapa',
    ]) {
      expect(screen.getByRole('tab', { name })).toBeVisible();
    }
    expect(await screen.findByRole('heading', { name: 'Roteiro' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Resumo' })).toBeNull();
  });

  it('avisa os itens em Sem dia', async () => {
    const api = new FakeApi();
    const seed = seedTrip(api);
    api.addTravelItineraryItem(seed.tripId, { title: 'Pastéis de Belém' });
    api.addTravelItineraryItem(seed.tripId, { title: 'Livraria Lello' });
    renderTrip(api, `/viagens/${seed.tripId}`);

    const avisos = await screen.findByRole('region', { name: 'Avisos' });
    expect(within(avisos).getByText('2 itens em Sem dia')).toBeVisible();
  });

  it('adiciona um companheiro pelo seletor de pessoas', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.UTC(2026, 10, 22, 12);
    const trip = api.addTravelTrip('Lisboa', {
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    const tomas = api.addPerson('Tomás Alves');
    renderTrip(api, `/viagens/${trip.id}`);

    const companheiros = await screen.findByRole('region', { name: 'Companheiros' });
    await user.type(within(companheiros).getByLabelText('Buscar pessoas para adicionar'), 'tomás');
    await user.click(await within(companheiros).findByRole('button', { name: /Tomás Alves/ }));

    await waitFor(() => {
      expect(
        api.travelCompanions.some(
          (item) =>
            item.tripId === trip.id && item.personId === tomas.id && item.deletedAt === null,
        ),
      ).toBe(true);
    });
    expect(await within(companheiros).findByRole('link', { name: 'Tomás Alves' })).toBeVisible();
  });

  it('exclui com o diálogo de impacto e oferece desfazer', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seed = seedTrip(api);
    api.addTravelPhoto(seed.tripId);
    api.addTravelItineraryItem(seed.tripId, { title: 'Pastéis de Belém' });
    renderTrip(api, `/viagens/${seed.tripId}`);

    await screen.findByRole('heading', { level: 1, name: 'Lisboa e Porto 2027' });
    await user.click(screen.getByRole('button', { name: 'Ações da viagem' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Excluir viagem' }));

    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('1 reserva')).toBeVisible();
    expect(within(dialog).getByText('1 gasto')).toBeVisible();
    expect(within(dialog).getByText('1 foto')).toBeVisible();
    expect(within(dialog).getByText('1 item de roteiro')).toBeVisible();
    expect(within(dialog).getByText('Total gasto: R$ 2.570,40.')).toBeVisible();
    expect(
      within(dialog).getByText('Os lançamentos saem do Finanças. A nota do diário fica.'),
    ).toBeVisible();

    await user.click(within(dialog).getByRole('button', { name: 'Excluir viagem' }));
    await waitFor(() => {
      expect(api.travelTrips.find((item) => item.id === seed.tripId)?.deletedAt).not.toBeNull();
    });

    const undo = await screen.findByRole('button', { name: 'Desfazer' });
    await user.click(undo);
    expect(await screen.findByText('Viagem restaurada')).toBeVisible();
    expect(
      api.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/undo')).length,
    ).toBe(1);
  });
});
