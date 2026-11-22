import type { TravelTripDetail } from '@cupula/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { TripBudget } from './trip-budget.tsx';

function renderBudget(api: FakeApi, trip: TravelTripDetail) {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={['/viagens/x']}>
        <TripBudget trip={trip} />
      </MemoryRouter>
    </AppProviders>,
  );
}

function seedTrip(api: FakeApi): TravelTripDetail {
  api.now = Date.UTC(2026, 10, 22, 12);
  const account = api.addFinanceAccount('Conta corrente', 'checking');
  const trip = api.addTravelTrip('Lisboa e Porto 2027', {
    startDay: '2027-03-03',
    endDay: '2027-03-09',
    budgetTotalCents: 300_000,
    defaultAccountId: account.id,
  });
  api.travelBudgets.push({
    tripId: trip.id,
    category: 'transport',
    plannedCents: 120_000,
    revision: 1,
  });
  api.travelBudgets.push({
    tripId: trip.id,
    category: 'stay',
    plannedCents: 50_000,
    revision: 1,
  });
  api.addTravelReservation(trip.id, {
    type: 'flight',
    title: 'Voo TP 123',
    startAt: Date.UTC(2027, 2, 3, 22, 40),
    endAt: Date.UTC(2027, 2, 4, 1, 0),
    timeZone: 'Europe/Lisbon',
    amountMinor: 42_000,
    currency: 'EUR',
    status: 'confirmed',
  });
  api.addTravelExpense(trip.id, {
    category: 'transport',
    description: 'Voo pago',
    day: '2026-11-20',
    amountMinor: 257_040,
    currency: 'BRL',
  });
  return trip;
}

describe('orçamento da viagem', () => {
  it('mostra planejado, previsto e realizado por categoria, com o total e o que falta', async () => {
    const api = new FakeApi();
    const trip = seedTrip(api);
    renderBudget(api, trip);

    const region = await screen.findByRole('region', { name: 'Orçamento da viagem' });
    expect(within(region).getByText('R$ 1.700,00')).toBeVisible();
    expect(within(region).getAllByText('R$ 2.570,40').length).toBeGreaterThan(0);
    expect(within(region).getByText('-R$ 870,40')).toBeVisible();
    expect(within(region).getByText('O orçamento estourou o planejado.')).toBeVisible();
    expect(within(region).getByRole('button', { name: 'Novo gasto' })).toBeVisible();
    expect(await within(region).findByText('Voo pago')).toBeVisible();

    const table = within(region).getByRole('table', { name: 'Orçamento por categoria' });
    const transport = within(table).getByRole('row', { name: /Transporte/ });
    expect(within(transport).getByText('R$ 1.200,00')).toBeVisible();
    expect(within(transport).getAllByText('R$ 2.570,40', { selector: 'td' })).toHaveLength(2);
    expect(within(transport).getByText('-R$ 1.370,40')).toBeVisible();

    const stay = within(table).getByRole('row', { name: /Hospedagem/ });
    expect(within(stay).getAllByText('R$ 500,00', { selector: 'td' })).toHaveLength(2);
    expect(within(stay).getAllByText('R$ 0,00', { selector: 'td' })).toHaveLength(2);
  });

  it('edita o total e o planejado de cada categoria', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const trip = seedTrip(api);
    renderBudget(api, trip);

    const region = await screen.findByRole('region', { name: 'Orçamento da viagem' });
    await user.click(within(region).getByRole('button', { name: 'Editar orçamento' }));

    const dialog = await screen.findByRole('dialog', { name: 'Editar orçamento' });
    const total = within(dialog).getByLabelText('Orçamento total');
    await user.clear(total);
    await user.type(total, '2.500,00');

    const transport = within(dialog).getByLabelText('Transporte');
    await user.clear(transport);
    await user.type(transport, '1.500,00');

    await user.click(within(dialog).getByRole('button', { name: 'Salvar orçamento' }));

    await waitFor(() => {
      expect(api.callsTo('PUT', `/travel/trips/${trip.id}/budget`)).toHaveLength(1);
    });
    const body = api.callsTo('PUT', `/travel/trips/${trip.id}/budget`)[0]?.body as
      { totalCents: number; categories: { category: string; plannedCents: number }[] } | undefined;
    expect(body?.totalCents).toBe(250_000);
    expect(body?.categories).toContainEqual({ category: 'transport', plannedCents: 150_000 });
    expect(body?.categories).toContainEqual({ category: 'stay', plannedCents: 50_000 });
    expect(body?.categories).toContainEqual({ category: 'food', plannedCents: 0 });
    expect(await screen.findByText('Orçamento salvo')).toBeVisible();
  });

  it('mostra a meta financeira ligada e quem pagou cada gasto', async () => {
    const api = new FakeApi();
    const trip = seedTrip(api);
    const goal = api.addGoal('Reserva da viagem', {
      kind: 'numeric',
      source: 'finance',
      startValue: 0,
      targetValue: 1_000,
    });
    api.addGoalCheckin(goal.id, '2026-11-20', 250);
    const record = api.travelTrips.find((item) => item.id === trip.id);
    if (record === undefined) throw new Error('Faltou a viagem.');
    record.goalId = goal.id;
    renderBudget(api, trip);

    const goalRegion = await screen.findByRole('region', { name: 'Meta ligada' });
    expect(within(goalRegion).getByText('Reserva da viagem')).toBeVisible();
    expect(within(goalRegion).getByText('25%')).toBeVisible();
    expect(within(goalRegion).getByText(/250 de 1\.000/)).toBeVisible();
    expect(within(goalRegion).getByRole('link', { name: 'Ver meta' })).toHaveAttribute(
      'href',
      `/metas/${goal.id}`,
    );

    const payers = screen.getByRole('region', { name: 'Quem pagou' });
    expect(within(payers).getByText('Você')).toBeVisible();
    expect(within(payers).getByText('R$ 2.570,40')).toBeVisible();
  });
});
