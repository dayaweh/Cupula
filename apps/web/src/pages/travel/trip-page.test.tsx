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

  it('mostra a área e as tags na visão', async () => {
    const api = new FakeApi();
    api.now = Date.UTC(2026, 10, 22, 12);
    const lazer = api.addLifeArea('Lazer');
    const tag = {
      id: api.id(),
      name: 'Prado',
      color: null,
      createdAt: api.now,
      updatedAt: api.now,
    };
    api.tags.push(tag);
    const trip = api.addTravelTrip('Lisboa', {
      startDay: '2027-03-03',
      endDay: '2027-03-09',
      lifeAreaId: lazer.id,
      tagIds: [tag.id],
    });
    renderTrip(api, `/viagens/${trip.id}`);

    const resumo = await screen.findByRole('region', { name: 'Resumo' });
    expect(await within(resumo).findByText('Lazer')).toBeVisible();
    expect(await within(resumo).findByText('Prado')).toBeVisible();
  });

  it('liga e desliga o sino da viagem', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seed = seedTrip(api);
    renderTrip(api, `/viagens/${seed.tripId}`);

    const sino = await screen.findByRole('region', { name: 'Sino' });
    const toggle = within(sino).getByRole('switch', { name: 'Sino desta viagem' });
    expect(toggle).toBeChecked();
    await user.click(toggle);

    await waitFor(() => {
      expect(api.travelTrips.find((item) => item.id === seed.tripId)?.remindEnabled).toBe(false);
    });
    expect(api.callsTo('PATCH', `/travel/trips/${seed.tripId}`)[0]?.body).toMatchObject({
      remindEnabled: false,
    });
    expect(await screen.findByText('Sino desligado')).toBeVisible();
  });

  it('cria e desvincula a nota do diário', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.UTC(2026, 10, 22, 12);
    const trip = api.addTravelTrip('Lisboa', {
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    renderTrip(api, `/viagens/${trip.id}`);

    const diario = await screen.findByRole('region', { name: 'Diário' });
    await user.click(within(diario).getByRole('button', { name: 'Criar nota' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/pages')[0]?.body).toEqual({
        title: 'Lisboa',
        templateRef: 'b.trip',
      });
    });
    const page = api.pages.find((item) => item.title === 'Lisboa');
    expect(page).toBeDefined();
    await waitFor(() => {
      expect(api.travelTrips.find((item) => item.id === trip.id)?.pageId).toBe(page?.id);
    });
    expect(await within(diario).findByRole('link', { name: 'Abrir o diário' })).toHaveAttribute(
      'href',
      `/anotacoes/${page?.id ?? ''}`,
    );

    await user.click(within(diario).getByRole('button', { name: 'Desvincular' }));
    await waitFor(() => {
      expect(api.travelTrips.find((item) => item.id === trip.id)?.pageId).toBeNull();
    });
    expect(await within(diario).findByText('Sem nota ligada a esta viagem')).toBeVisible();

    api.activity = api.activity.filter((entry) => entry.entityType !== 'travel_trip');
    api.log('update', 'travel_trip_edit', trip.id, 'Viagem alterada');
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(() => {
      expect(
        api.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/undo')),
      ).toHaveLength(1);
    });
  });

  it('cancela e descancela a viagem pelo menu', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seed = seedTrip(api);
    renderTrip(api, `/viagens/${seed.tripId}`);

    await screen.findByRole('heading', { level: 1, name: 'Lisboa e Porto 2027' });
    await user.click(screen.getByRole('button', { name: 'Ações da viagem' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Cancelar viagem' }));
    await waitFor(() => {
      expect(api.travelTrips.find((item) => item.id === seed.tripId)?.status).toBe('cancelled');
    });
    expect(await screen.findByText('Arquivada')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Ações da viagem' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Descancelar viagem' }));
    await waitFor(() => {
      expect(api.travelTrips.find((item) => item.id === seed.tripId)?.status).toBe('planning');
    });
  });

  it('mostra os membros da cúpula em leitura', async () => {
    const api = new FakeApi();
    api.now = Date.UTC(2026, 10, 22, 12);
    const casa = api.addCupola('Casa');
    api.cupolaMembers.push({
      cupolaId: casa.id,
      userId: api.id(),
      displayName: 'Helena Prado',
      role: 'viewer',
      revision: 1,
      createdAt: api.now,
      updatedAt: api.now,
      deletedAt: null,
    });
    const trip = api.addTravelTrip('Lisboa', {
      cupolaId: casa.id,
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    renderTrip(api, `/viagens/${trip.id}`);

    const membros = await screen.findByRole('region', { name: 'Cúpula' });
    expect(await within(membros).findByText('Helena Prado')).toBeVisible();
    expect(within(membros).getByText('Leitor')).toBeVisible();
    expect(within(membros).getByText('Dono')).toBeVisible();
  });

  it('esconde as ações que o papel proíbe', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.UTC(2026, 10, 22, 12);
    const casa = api.addCupola('Casa');
    const conta = api.addFinanceAccount('Conta corrente', 'checking');
    const trip = api.addTravelTrip('Lisboa', {
      cupolaId: casa.id,
      myRole: 'viewer',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
      defaultAccountId: conta.id,
    });
    api.addTravelExpense(trip.id, { category: 'food', description: 'Jantar', amountMinor: 5000 });
    renderTrip(api, `/viagens/${trip.id}?aba=orcamento`);

    await screen.findByRole('heading', { level: 1, name: 'Lisboa' });
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Ações da viagem' }));
    await screen.findByRole('menu');
    expect(screen.queryByRole('menuitem', { name: 'Excluir viagem' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Cancelar viagem' })).toBeNull();

    const gastos = await screen.findByRole('region', { name: 'Gastos' });
    expect(within(gastos).queryByRole('button', { name: 'Novo gasto' })).toBeNull();
    await waitFor(() => {
      expect(within(gastos).getByText('Jantar')).toBeVisible();
    });
    expect(within(gastos).queryByRole('button', { name: 'Apagar Jantar' })).toBeNull();
  });

  it('liga e desliga a meta no orçamento', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seed = seedTrip(api);
    const meta = api.addGoal('Europa 2027');
    renderTrip(api, `/viagens/${seed.tripId}?aba=orcamento`);

    const metaSection = await screen.findByRole('region', { name: 'Meta financeira' });
    await within(metaSection).findByRole('option', { name: 'Europa 2027' });
    await user.selectOptions(within(metaSection).getByLabelText('Meta'), meta.id);
    await user.click(within(metaSection).getByRole('button', { name: 'Ligar meta' }));

    await waitFor(() => {
      expect(api.callsTo('PUT', `/travel/trips/${seed.tripId}/goal`)[0]?.body).toEqual({
        goalId: meta.id,
      });
    });
    expect(api.travelTrips.find((item) => item.id === seed.tripId)?.goalId).toBe(meta.id);

    const ligada = await screen.findByRole('region', { name: 'Meta financeira' });
    await user.click(await within(ligada).findByRole('button', { name: 'Desligar meta' }));
    await waitFor(() => {
      expect(api.travelTrips.find((item) => item.id === seed.tripId)?.goalId).toBeNull();
    });
  });

  it('esconde a ação de apagar foto do editor', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.UTC(2026, 10, 22, 12);
    const casa = api.addCupola('Casa');
    const trip = api.addTravelTrip('Lisboa', {
      cupolaId: casa.id,
      myRole: 'editor',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    api.addTravelPhoto(trip.id);
    renderTrip(api, `/viagens/${trip.id}?aba=fotos`);

    await screen.findByRole('heading', { level: 1, name: 'Lisboa' });
    const menu = await screen.findByRole('button', { name: /Ações de Foto 1/ });
    await user.click(menu);
    expect(await screen.findByRole('menuitem', { name: /Editar Foto 1/ })).toBeVisible();
    expect(screen.queryByRole('menuitem', { name: /Apagar Foto 1/ })).toBeNull();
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
    expect(api.travelTrips.find((item) => item.id === seed.tripId)?.deletedAt).toBeNull();
    expect(
      api.travelStops.some((item) => item.tripId === seed.tripId && item.deletedAt === null),
    ).toBe(true);
    expect(
      api.travelReservations.some((item) => item.tripId === seed.tripId && item.deletedAt === null),
    ).toBe(true);
    expect(
      api.travelExpenses.some((item) => item.tripId === seed.tripId && item.deletedAt === null),
    ).toBe(true);
    expect(
      api.travelPhotos.some((item) => item.tripId === seed.tripId && item.deletedAt === null),
    ).toBe(true);
  });
});
