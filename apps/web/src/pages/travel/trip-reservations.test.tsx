import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { TravelTripDetail } from '@cupula/contracts';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { TripReservations } from './trip-reservations.tsx';

function renderReservations(api: FakeApi, trip: TravelTripDetail, entry?: string) {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[entry ?? `/viagens/${trip.id}?aba=reservas`]}>
        <TripReservations trip={trip} />
      </MemoryRouter>
    </AppProviders>,
  );
}

function seed(api: FakeApi) {
  api.now = Date.UTC(2026, 10, 22, 12);
  const account = api.addFinanceAccount('Conta corrente', 'checking');
  const trip = api.addTravelTrip('Lisboa e Porto 2027', {
    startDay: '2027-03-03',
    endDay: '2027-03-09',
    defaultAccountId: account.id,
  });
  api.addTravelRate('EUR', '2027-03-03', 612_000_000);
  return { trip, account };
}

describe('reservas da viagem', () => {
  it('lista por dia com tipo, os dois fusos, o valor e o selo de pago', async () => {
    const api = new FakeApi();
    const seedData = seed(api);
    api.addTravelReservation(seedData.trip.id, {
      type: 'flight',
      title: 'Voo TP 123',
      startAt: Date.UTC(2027, 2, 3, 22, 40),
      endAt: Date.UTC(2027, 2, 4, 1, 0),
      timeZone: 'Europe/Lisbon',
      place: 'Lisboa',
      confirmationCode: 'ABC123',
      amountMinor: 42_000,
      currency: 'EUR',
      status: 'confirmed',
      paid: true,
      flight: { airline: 'TAP', number: 'TP123', origin: 'GRU', destination: 'LIS' },
    });
    renderReservations(api, seedData.trip);

    const row = await screen.findByRole('article', { name: 'Voo TP 123' });
    expect(within(row).getByText(/Voo/, { selector: 'p' })).toBeVisible();
    expect(within(row).getByText('Lisboa')).toBeVisible();
    expect(within(row).getByText('Confirmada')).toBeVisible();
    expect(within(row).getByText('Pago')).toBeVisible();
    expect(within(row).getByText('ABC123')).toBeVisible();
    expect(within(row).getByText('3 mar 2027')).toBeVisible();
    expect(within(row).getByText(/19:40 para você/)).toBeVisible();
    expect(within(row).getByText('22:40 no lugar')).toBeVisible();
    expect(within(row).getByText(/€ 420,00/)).toBeVisible();
    expect(within(row).getByText(/R\$ 2\.570,40/)).toBeVisible();
  });

  it('cria um voo com os campos próprios e o fuso do lugar', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seedData = seed(api);
    renderReservations(api, seedData.trip);

    await user.click(await screen.findByRole('button', { name: 'Nova reserva' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova reserva' });
    await user.type(within(dialog).getByLabelText('Título'), 'Voo TP 123');
    await user.clear(within(dialog).getByLabelText('Início'));
    await user.type(within(dialog).getByLabelText('Início'), '2027-03-03T22:40');
    await user.clear(within(dialog).getByLabelText('Fim'));
    await user.type(within(dialog).getByLabelText('Fim'), '2027-03-04T01:00');
    await user.selectOptions(within(dialog).getByLabelText('Fuso do lugar'), 'Europe/Lisbon');
    await user.type(within(dialog).getByLabelText('Local'), 'Lisboa');
    await user.type(within(dialog).getByLabelText('Código de confirmação'), 'ABC123');
    await user.type(within(dialog).getByLabelText('Valor'), '420,00');
    await user.selectOptions(within(dialog).getByLabelText('Moeda'), 'EUR');
    await user.selectOptions(within(dialog).getByLabelText('Status'), 'confirmed');
    await user.type(within(dialog).getByLabelText('Companhia'), 'TAP');
    await user.type(within(dialog).getByLabelText('Número do voo'), 'TP123');
    await user.type(within(dialog).getByLabelText('Origem'), 'GRU');
    await user.type(within(dialog).getByLabelText('Destino'), 'LIS');
    await user.click(within(dialog).getByRole('button', { name: 'Nova reserva' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/travel/trips/${seedData.trip.id}/reservations`)).toHaveLength(1);
    });
    const body = api.callsTo('POST', `/travel/trips/${seedData.trip.id}/reservations`)[0]?.body;
    expect(body).toMatchObject({
      type: 'flight',
      title: 'Voo TP 123',
      startAt: Date.UTC(2027, 2, 3, 22, 40),
      endAt: Date.UTC(2027, 2, 4, 1, 0),
      timeZone: 'Europe/Lisbon',
      place: 'Lisboa',
      confirmationCode: 'ABC123',
      amountMinor: 42_000,
      currency: 'EUR',
      status: 'confirmed',
      airline: 'TAP',
      flightNumber: 'TP123',
      origin: 'GRU',
      destination: 'LIS',
    });
  });

  it('cria uma hospedagem sem campos de voo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seedData = seed(api);
    renderReservations(api, seedData.trip);

    await user.click(await screen.findByRole('button', { name: 'Nova reserva' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova reserva' });
    await user.selectOptions(within(dialog).getByLabelText('Tipo'), 'stay');
    await user.type(within(dialog).getByLabelText('Título'), 'Hotel Avenida');
    await user.type(within(dialog).getByLabelText('Endereço'), 'Avenida da Liberdade 1');
    await user.type(within(dialog).getByLabelText('Check-in'), '15:00');
    await user.type(within(dialog).getByLabelText('Check-out'), '11:00');
    await user.click(within(dialog).getByRole('button', { name: 'Nova reserva' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/travel/trips/${seedData.trip.id}/reservations`)).toHaveLength(1);
    });
    const body = api.callsTo('POST', `/travel/trips/${seedData.trip.id}/reservations`)[0]?.body;
    expect(body).toMatchObject({
      type: 'stay',
      place: null,
      address: 'Avenida da Liberdade 1',
      checkIn: '15:00',
      checkOut: '11:00',
    });
    expect(body).not.toHaveProperty('airline');
  });

  it('abre a reserva pela URL e salva a edição', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seedData = seed(api);
    const reservation = api.addTravelReservation(seedData.trip.id, {
      type: 'tour',
      title: 'Passeio em Sintra',
      startAt: Date.UTC(2027, 2, 5, 10, 0),
      endAt: Date.UTC(2027, 2, 5, 14, 0),
      timeZone: 'Europe/Lisbon',
    });
    renderReservations(
      api,
      seedData.trip,
      `/viagens/${seedData.trip.id}?aba=reservas&reserva=${reservation.id}`,
    );

    const dialog = await screen.findByRole('dialog', { name: 'Editar reserva' });
    const title = within(dialog).getByLabelText('Título');
    expect(title).toHaveValue('Passeio em Sintra');
    await user.clear(title);
    await user.type(title, 'Passeio em Sintra e Cascais');
    await user.click(within(dialog).getByRole('button', { name: 'Editar reserva' }));

    await waitFor(() => {
      expect(
        api.callsTo('PATCH', `/travel/trips/${seedData.trip.id}/reservations/${reservation.id}`)[0]
          ?.body,
      ).toMatchObject({ baseRevision: 1, title: 'Passeio em Sintra e Cascais' });
    });
  });

  it('envia e remove anexos', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seedData = seed(api);
    const reservation = api.addTravelReservation(seedData.trip.id, {
      type: 'flight',
      title: 'Voo TP 123',
      startAt: Date.UTC(2027, 2, 3, 22, 40),
      endAt: Date.UTC(2027, 2, 4, 1, 0),
      timeZone: 'Europe/Lisbon',
    });
    renderReservations(
      api,
      seedData.trip,
      `/viagens/${seedData.trip.id}?aba=reservas&reserva=${reservation.id}`,
    );

    const dialog = await screen.findByRole('dialog', { name: 'Editar reserva' });
    const file = new File(['%PDF-1.4 bilhete'], 'bilhete.pdf', { type: 'application/pdf' });
    await user.upload(within(dialog).getByLabelText('Enviar anexo'), file);

    await waitFor(() => {
      expect(
        api.calls.filter(
          (call) =>
            call.method === 'POST' && call.path.endsWith(`/reservations/${reservation.id}/files`),
        ),
      ).toHaveLength(1);
    });
    const frame = await within(dialog).findByTitle('Prévia de bilhete.pdf');
    expect(frame.tagName).toBe('IFRAME');
    expect(frame).toHaveAttribute('src', expect.stringContaining('/api/v1/files/'));
    expect(within(dialog).queryByRole('link', { name: 'Abrir bilhete.pdf' })).toBeNull();
    expect(within(dialog).getByRole('link', { name: 'Baixar bilhete.pdf' })).toHaveAttribute(
      'href',
      expect.stringContaining('/api/v1/files/'),
    );

    const uploaded =
      api.travelReservations.find((item) => item.id === reservation.id)?.fileIds ?? [];
    const fileId = uploaded[0] ?? '';
    await user.click(within(dialog).getByRole('button', { name: 'Remover bilhete.pdf' }));
    await waitFor(() => {
      expect(
        api.calls.filter(
          (call) =>
            call.method === 'DELETE' &&
            call.path.includes(`/reservations/${reservation.id}/files/`),
        ),
      ).toHaveLength(1);
    });
    api.activity = api.activity.filter((entry) => entry.entityType !== 'travel_reservation');
    api.log('delete', 'travel_reservation_file', fileId, 'Anexo da reserva excluído');
    const undo = within(dialog).getByRole('button', { name: 'Desfazer remoção do anexo' });
    await user.click(undo);
    await waitFor(() => {
      expect(
        api.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/undo')),
      ).toHaveLength(1);
    });
  });

  it('marca como pago, avisa do Finanças e desfaz', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seedData = seed(api);
    const reservation = api.addTravelReservation(seedData.trip.id, {
      type: 'flight',
      title: 'Voo TP 123',
      startAt: Date.UTC(2027, 2, 3, 22, 40),
      endAt: Date.UTC(2027, 2, 4, 1, 0),
      timeZone: 'Europe/Lisbon',
      amountMinor: 42_000,
      currency: 'EUR',
      status: 'confirmed',
    });
    renderReservations(api, seedData.trip);

    const row = await screen.findByRole('article', { name: 'Voo TP 123' });
    await user.click(within(row).getByRole('button', { name: 'Ações de Voo TP 123' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Marcar como pago' }));

    const dialog = await screen.findByRole('dialog', { name: 'Marcar como pago' });
    expect(
      within(dialog).getByText(/vira gasto e lançamento no Finanças, na conta Conta corrente/),
    ).toBeVisible();
    expect(within(dialog).getByText('R$ 2.570,40')).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Marcar como pago' }));

    await waitFor(() => {
      expect(api.travelReservations.find((item) => item.id === reservation.id)?.paid).toBe(true);
    });
    expect(api.travelExpenses).toHaveLength(1);

    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(() => {
      expect(api.travelReservations.find((item) => item.id === reservation.id)?.paid).toBe(false);
    });
  });

  it('marca como pago com a conta escolhida no diálogo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seedData = seed(api);
    const outra = api.addFinanceAccount('Cartão', 'credit_card');
    const reservation = api.addTravelReservation(seedData.trip.id, {
      type: 'flight',
      title: 'Voo TP 123',
      startAt: Date.UTC(2027, 2, 3, 22, 40),
      endAt: Date.UTC(2027, 2, 4, 1, 0),
      timeZone: 'Europe/Lisbon',
      amountMinor: 42_000,
      currency: 'EUR',
      status: 'confirmed',
    });
    renderReservations(api, seedData.trip);

    const row = await screen.findByRole('article', { name: 'Voo TP 123' });
    await user.click(within(row).getByRole('button', { name: 'Ações de Voo TP 123' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Marcar como pago' }));

    const dialog = await screen.findByRole('dialog', { name: 'Marcar como pago' });
    const account = within(dialog).getByLabelText('Conta do gasto');
    expect(account).toHaveValue(seedData.account.id);
    await user.selectOptions(account, outra.id);
    await user.click(within(dialog).getByRole('button', { name: 'Marcar como pago' }));

    await waitFor(() => {
      expect(
        api.callsTo(
          'PUT',
          `/travel/trips/${seedData.trip.id}/reservations/${reservation.id}/paid`,
        )[0]?.body,
      ).toEqual({ paid: true, baseRevision: 1, accountId: outra.id });
    });
    expect(
      api.travelExpenses.find((item) => item.reservationId === reservation.id)?.accountId,
    ).toBe(outra.id);
  });

  it('atualiza o gasto da reserva paga para o novo valor', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seedData = seed(api);
    const reservation = api.addTravelReservation(seedData.trip.id, {
      type: 'stay',
      title: 'Hotel Avenida',
      startAt: Date.UTC(2027, 2, 3, 15, 0),
      endAt: Date.UTC(2027, 2, 6, 11, 0),
      timeZone: 'Europe/Lisbon',
      amountMinor: 80_000,
      currency: 'BRL',
      status: 'confirmed',
    });
    const expense = api.addTravelExpense(seedData.trip.id, {
      category: 'stay',
      description: 'Hotel Avenida',
      amountMinor: 60_000,
      currency: 'BRL',
      reservationId: reservation.id,
    });
    const record = api.travelReservations.find((item) => item.id === reservation.id);
    expect(record).toBeDefined();
    if (record !== undefined) {
      record.paid = true;
      record.paidExpenseId = expense.id;
    }
    renderReservations(api, seedData.trip);

    const row = await screen.findByRole('article', { name: 'Hotel Avenida' });
    await user.click(within(row).getByRole('button', { name: 'Ações de Hotel Avenida' }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'Atualizar o gasto para o novo valor' }),
    );

    await waitFor(() => {
      expect(
        api.callsTo('PATCH', `/travel/trips/${seedData.trip.id}/expenses/${expense.id}`)[0]?.body,
      ).toMatchObject({ baseRevision: 1, amountMinor: 80_000, currency: 'BRL' });
    });
    expect(api.travelExpenses.find((item) => item.id === expense.id)?.brlCents).toBe(80_000);
  });

  it('apaga a reserva paga avisando que o gasto fica, com desfazer', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seedData = seed(api);
    const reservation = api.addTravelReservation(seedData.trip.id, {
      type: 'stay',
      title: 'Hotel Avenida',
      startAt: Date.UTC(2027, 2, 3, 15, 0),
      endAt: Date.UTC(2027, 2, 6, 11, 0),
      timeZone: 'Europe/Lisbon',
      paid: true,
    });
    renderReservations(api, seedData.trip);

    const row = await screen.findByRole('article', { name: 'Hotel Avenida' });
    await user.click(within(row).getByRole('button', { name: 'Ações de Hotel Avenida' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Apagar reserva' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('O gasto já lançado no Finanças continua.')).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Apagar reserva' }));

    await waitFor(() => {
      expect(
        api.travelReservations.find((item) => item.id === reservation.id)?.deletedAt,
      ).not.toBeNull();
    });
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(() => {
      expect(
        api.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/undo')),
      ).toHaveLength(1);
    });
  });
});
