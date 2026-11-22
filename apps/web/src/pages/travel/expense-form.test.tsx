import type { TravelTripDetail } from '@cupula/contracts';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { ExpenseForm } from './expense-form.tsx';

function renderForm(api: FakeApi, trip: TravelTripDetail) {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <ExpenseForm open trip={trip} expense={null} onOpenChange={() => undefined} />
    </AppProviders>,
  );
}

function seedTrip(api: FakeApi): TravelTripDetail {
  api.now = Date.UTC(2026, 10, 22, 12);
  const account = api.addFinanceAccount('Conta corrente', 'checking');
  return api.addTravelTrip('Lisboa e Porto 2027', {
    startDay: '2027-03-03',
    endDay: '2027-03-09',
    defaultAccountId: account.id,
  });
}

describe('formulário de gasto', () => {
  it('usa a cotação online do dia e mostra a prévia em reais', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const trip = seedTrip(api);
    api.addTravelRate('EUR', '2026-11-20', 612_000_000);
    renderForm(api, trip);

    const dialog = await screen.findByRole('dialog', { name: 'Novo gasto' });
    await user.type(within(dialog).getByLabelText('Valor'), '45,00');
    await user.selectOptions(within(dialog).getByLabelText('Moeda'), 'EUR');
    fireEvent.change(within(dialog).getByLabelText('Data'), {
      target: { value: '2026-11-20' },
    });
    await user.selectOptions(within(dialog).getByLabelText('Categoria'), 'transport');
    await user.type(within(dialog).getByLabelText('Descrição'), 'Jantar');

    expect(await within(dialog).findByText('€ 45,00 a R$ 6,12 = R$ 275,40')).toBeVisible();

    await user.click(within(dialog).getByRole('button', { name: 'Salvar gasto' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/travel/trips/${trip.id}/expenses`)).toHaveLength(1);
    });
    const body = api.callsTo('POST', `/travel/trips/${trip.id}/expenses`)[0]?.body;
    expect(body).toMatchObject({
      category: 'transport',
      description: 'Jantar',
      day: '2026-11-20',
      amountMinor: 4_500,
      currency: 'EUR',
      accountId: trip.defaultAccountId,
    });
    expect(body).not.toHaveProperty('rateScaled');
    expect(await screen.findByText('Gasto lançado')).toBeVisible();
  });

  it('aceita a taxa manual, marcada como manual', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const trip = seedTrip(api);
    renderForm(api, trip);

    const dialog = await screen.findByRole('dialog', { name: 'Novo gasto' });
    await user.type(within(dialog).getByLabelText('Valor'), '45,00');
    await user.selectOptions(within(dialog).getByLabelText('Moeda'), 'EUR');
    await user.selectOptions(within(dialog).getByLabelText('Cotação'), 'manual');
    await user.type(within(dialog).getByLabelText('Taxa manual (R$ por 1 EUR)'), '6,50');
    await user.selectOptions(within(dialog).getByLabelText('Categoria'), 'transport');
    await user.type(within(dialog).getByLabelText('Descrição'), 'Jantar');

    expect(await within(dialog).findByText('€ 45,00 a R$ 6,50 = R$ 292,50')).toBeVisible();
    expect(within(dialog).getAllByText('Manual').length).toBeGreaterThan(0);

    await user.click(within(dialog).getByRole('button', { name: 'Salvar gasto' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/travel/trips/${trip.id}/expenses`)).toHaveLength(1);
    });
    expect(api.callsTo('POST', `/travel/trips/${trip.id}/expenses`)[0]?.body).toMatchObject({
      amountMinor: 4_500,
      currency: 'EUR',
      rateScaled: 650_000_000,
      rateSource: 'manual',
    });
  });

  it('avisa quando a cotação é de outro dia', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const trip = seedTrip(api);
    api.addTravelRate('EUR', '2026-11-18', 600_000_000);
    renderForm(api, trip);

    const dialog = await screen.findByRole('dialog', { name: 'Novo gasto' });
    await user.selectOptions(within(dialog).getByLabelText('Moeda'), 'EUR');
    fireEvent.change(within(dialog).getByLabelText('Data'), {
      target: { value: '2026-11-20' },
    });

    expect(await within(dialog).findByText('Cotação de 18 nov 2026')).toBeVisible();
    expect(within(dialog).getByText('Cotação de outro dia')).toBeVisible();
    expect(within(dialog).getByText('Cotação desatualizada')).toBeVisible();
  });

  it('com recursos online desligados, pede a taxa manual', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const trip = seedTrip(api);
    api.settings = { ...api.settings, online: { enabled: false } };
    renderForm(api, trip);

    const dialog = await screen.findByRole('dialog', { name: 'Novo gasto' });
    await user.selectOptions(within(dialog).getByLabelText('Moeda'), 'EUR');
    expect(
      await within(dialog).findByText(
        'Recursos online desligados nos Ajustes; informe a taxa manual.',
      ),
    ).toBeVisible();
    expect(within(dialog).queryByLabelText('Cotação')).toBeNull();

    await user.type(within(dialog).getByLabelText('Valor'), '45,00');
    await user.type(within(dialog).getByLabelText('Taxa manual (R$ por 1 EUR)'), '6,12');
    await user.selectOptions(within(dialog).getByLabelText('Categoria'), 'food');
    await user.type(within(dialog).getByLabelText('Descrição'), 'Café');

    await user.click(within(dialog).getByRole('button', { name: 'Salvar gasto' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/travel/trips/${trip.id}/expenses`)).toHaveLength(1);
    });
    expect(api.callsTo('POST', `/travel/trips/${trip.id}/expenses`)[0]?.body).toMatchObject({
      rateScaled: 612_000_000,
      rateSource: 'manual',
    });
  });

  it('edita o gasto pela revisão atual e mantém a taxa manual', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const trip = seedTrip(api);
    const expense = api.addTravelExpense(trip.id, {
      category: 'food',
      description: 'Jantar',
      day: '2026-11-20',
      amountMinor: 4_500,
      currency: 'EUR',
      rateScaled: 612_000_000,
      rateSource: 'manual',
    });
    api.install();
    render(
      <AppProviders initialStatus={api.status()}>
        <ExpenseForm open trip={trip} expense={expense} onOpenChange={() => undefined} />
      </AppProviders>,
    );

    const dialog = await screen.findByRole('dialog', { name: 'Editar gasto' });
    const amount = within(dialog).getByLabelText('Valor');
    expect(amount).toHaveValue('45,00');
    expect(within(dialog).getByLabelText('Taxa manual (R$ por 1 EUR)')).toHaveValue('6,12');

    await user.clear(amount);
    await user.type(amount, '50,00');
    const description = within(dialog).getByLabelText('Descrição');
    await user.clear(description);
    await user.type(description, 'Jantar maior');
    expect(await within(dialog).findByText('€ 50,00 a R$ 6,12 = R$ 306,00')).toBeVisible();

    await user.click(within(dialog).getByRole('button', { name: 'Salvar gasto' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/travel/trips/${trip.id}/expenses/${expense.id}`)).toHaveLength(
        1,
      );
    });
    expect(
      api.callsTo('PATCH', `/travel/trips/${trip.id}/expenses/${expense.id}`)[0]?.body,
    ).toMatchObject({
      baseRevision: 1,
      amountMinor: 5_000,
      description: 'Jantar maior',
      rateScaled: 612_000_000,
      rateSource: 'manual',
    });
  });

  it('oferece recriar o lançamento que sumiu', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const trip = seedTrip(api);
    const expense = api.addTravelExpense(trip.id, {
      category: 'food',
      description: 'Jantar',
      day: '2026-11-20',
      amountMinor: 4_500,
    });
    api.force(
      `PATCH /travel/trips/${trip.id}/expenses/${expense.id}`,
      409,
      'conflict',
      'O lançamento desse gasto sumiu. Recrie o lançamento na viagem.',
    );
    api.install();
    render(
      <AppProviders initialStatus={api.status()}>
        <ExpenseForm open trip={trip} expense={expense} onOpenChange={() => undefined} />
      </AppProviders>,
    );

    const dialog = await screen.findByRole('dialog', { name: 'Editar gasto' });
    const description = within(dialog).getByLabelText('Descrição');
    await user.clear(description);
    await user.type(description, 'Jantar maior');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar gasto' }));

    const warning = await within(dialog).findByRole('status');
    expect(warning).toHaveTextContent('O lançamento desse gasto sumiu');
    api.forced.clear();
    await user.click(within(warning).getByRole('button', { name: 'Recriar lançamento' }));

    await waitFor(() => {
      expect(
        api.callsTo('POST', `/travel/trips/${trip.id}/expenses/${expense.id}/transaction`),
      ).toHaveLength(1);
    });
  });
});
