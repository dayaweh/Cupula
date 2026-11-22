import type { TravelTripDetail } from '@cupula/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { ExpenseList } from './expense-list.tsx';

function renderList(api: FakeApi, trip: TravelTripDetail) {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[`/viagens/${trip.id}?aba=orcamento`]}>
        <ExpenseList trip={trip} />
      </MemoryRouter>
    </AppProviders>,
  );
}

interface Seed {
  readonly trip: TravelTripDetail;
  readonly expenseId: string;
  readonly reservationId: string;
}

function seed(api: FakeApi): Seed {
  api.now = Date.UTC(2026, 10, 22, 12);
  const account = api.addFinanceAccount('Conta corrente', 'checking');
  const trip = api.addTravelTrip('Lisboa e Porto 2027', {
    startDay: '2027-03-03',
    endDay: '2027-03-09',
    defaultAccountId: account.id,
  });
  const reservation = api.addTravelReservation(trip.id, {
    type: 'restaurant',
    title: 'Jantar reservado',
    startAt: Date.UTC(2026, 10, 20, 20),
    endAt: Date.UTC(2026, 10, 20, 22),
    timeZone: 'America/Sao_Paulo',
  });
  const expense = api.addTravelExpense(trip.id, {
    category: 'food',
    description: 'Jantar',
    day: '2026-11-20',
    amountMinor: 4_500,
    currency: 'EUR',
    rateScaled: 612_000_000,
    rateSource: 'manual',
  });
  const record = api.travelExpenses.find((item) => item.id === expense.id);
  if (record === undefined) throw new Error('Faltou o gasto.');
  record.reservationId = reservation.id;
  return { trip, expenseId: expense.id, reservationId: reservation.id };
}

describe('lista de gastos da viagem', () => {
  it('mostra valor original, cotação, reais, conta, quem pagou e os links', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seedData = seed(api);
    renderList(api, seedData.trip);

    const region = await screen.findByRole('region', { name: 'Gastos' });
    expect(await within(region).findByText('Jantar')).toBeVisible();
    expect(within(region).getByText('Alimentação')).toBeVisible();
    expect(within(region).getByText('20/11/2026')).toBeVisible();
    expect(within(region).getByText('€ 45,00 a R$ 6,12')).toBeVisible();
    expect(within(region).getByText('R$ 275,40')).toBeVisible();
    expect(within(region).getByText('Manual')).toBeVisible();
    expect(within(region).getByText('Conta corrente')).toBeVisible();
    expect(within(region).getByText('Pago por você')).toBeVisible();

    const finance = api.financeTransactions.find(
      (item) => item.travelExpenseId === seedData.expenseId,
    );
    const financeLink = within(region).getByRole('link', { name: 'Ver Jantar no Finanças' });
    expect(financeLink).toHaveAttribute(
      'href',
      `/financas/lancamentos?lancamento=${finance?.id ?? ''}`,
    );

    const reservationLink = within(region).getByRole('link', {
      name: 'Abrir a reserva do gasto Jantar',
    });
    expect(reservationLink).toHaveAttribute(
      'href',
      `/viagens/${seedData.trip.id}?aba=reservas&reserva=${seedData.reservationId}`,
    );

    await user.click(within(region).getByRole('button', { name: 'Novo gasto' }));
    expect(await screen.findByRole('dialog', { name: 'Novo gasto' })).toBeVisible();
  });

  it('apaga o gasto com desfazer', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seedData = seed(api);
    renderList(api, seedData.trip);

    const region = await screen.findByRole('region', { name: 'Gastos' });
    await within(region).findByText('Jantar');
    await user.click(within(region).getByRole('button', { name: 'Apagar Jantar' }));

    const dialog = await screen.findByRole('alertdialog', { name: 'Apagar o gasto?' });
    expect(
      within(dialog).getByText(
        '"Jantar" sai da viagem e do Finanças; dá para desfazer pelo aviso.',
      ),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Apagar gasto' }));

    await waitFor(() => {
      expect(
        api.travelExpenses.find((item) => item.id === seedData.expenseId)?.deletedAt,
      ).not.toBeNull();
    });
    expect(await screen.findByText('Gasto apagado')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Desfazer' }));
    await waitFor(() => {
      expect(
        api.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/undo')).length,
      ).toBe(1);
    });
    expect(await screen.findByText('Gasto restaurado')).toBeVisible();
    expect(api.travelExpenses.find((item) => item.id === seedData.expenseId)?.deletedAt).toBeNull();
    expect(await within(region).findByText('Jantar')).toBeVisible();
  });

  it('corrige a taxa pela rota manual', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seedData = seed(api);
    renderList(api, seedData.trip);

    const region = await screen.findByRole('region', { name: 'Gastos' });
    await within(region).findByText('Jantar');
    await user.click(within(region).getByRole('button', { name: 'Corrigir a taxa de Jantar' }));

    const dialog = await screen.findByRole('dialog', { name: 'Corrigir a taxa' });
    const input = within(dialog).getByLabelText('Taxa (R$ por 1 EUR)');
    await user.clear(input);
    await user.type(input, '6,50');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar taxa' }));

    await waitFor(() => {
      expect(
        api.callsTo('PUT', `/travel/trips/${seedData.trip.id}/expenses/${seedData.expenseId}/rate`),
      ).toHaveLength(1);
    });
    expect(
      api.callsTo('PUT', `/travel/trips/${seedData.trip.id}/expenses/${seedData.expenseId}/rate`)[0]
        ?.body,
    ).toMatchObject({ rateScaled: 650_000_000, baseRevision: 1 });
    expect(await screen.findByText('Taxa corrigida')).toBeVisible();
  });
});
