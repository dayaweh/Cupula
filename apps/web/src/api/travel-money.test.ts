import { describe, expect, it } from 'vitest';
import type { FinanceTransactionList } from '@cupula/contracts';
import { FakeApi } from '../test/fake-api.ts';
import { createTravelTrip } from './travel.ts';
import {
  createTravelExpense,
  getTravelBudget,
  getTravelRate,
  listTravelExpenses,
  recreateTravelExpenseTransaction,
  refreshTravelRate,
  removeTravelExpense,
  setTravelBudget,
  setTravelExpenseRate,
  updateTravelExpense,
} from './travel-money.ts';

function setup(): FakeApi {
  return new FakeApi().install();
}

const FROM = '2026-11-01';
const TO = '2026-11-30';

async function transactions(query = ''): Promise<FinanceTransactionList> {
  const response = await fetch(
    `/api/v1/finance/transactions?from=${FROM}&to=${TO}${query === '' ? '' : `&${query}`}`,
  );
  return (await response.json()) as FinanceTransactionList;
}

describe('cliente de Viagens: cotação', () => {
  it('força a coleta e devolve a taxa do dia; o dia sem coleta vem da mais próxima', async () => {
    const api = setup();

    const refreshed = await refreshTravelRate({ currency: 'EUR', day: '2026-11-10' });
    expect(refreshed).toMatchObject({
      currency: 'EUR',
      day: '2026-11-10',
      rateScaled: 612_000_000,
      source: 'awesomeapi',
      stale: false,
    });

    expect(await getTravelRate({ currency: 'EUR', day: '2026-11-10' })).toMatchObject({
      rateScaled: 612_000_000,
      stale: false,
    });
    expect(await getTravelRate({ currency: 'EUR', day: '2026-11-12' })).toMatchObject({
      day: '2026-11-10',
      stale: true,
    });
    expect(api.callsTo('POST', '/travel/rates/refresh')).toHaveLength(1);
  });

  it('responde 409 com recursos online desligados', async () => {
    const api = setup();
    api.settings = { ...api.settings, online: { enabled: false } };

    await expect(refreshTravelRate({ currency: 'EUR' })).rejects.toMatchObject({
      status: 409,
      code: 'invalid_state',
    });
  });
});

describe('cliente de Viagens: orçamento', () => {
  it('guarda o total e as categorias e calcula planejado, realizado, falta e percentual', async () => {
    const api = setup();
    const account = api.addFinanceAccount('Conta', 'checking');
    const trip = await createTravelTrip({
      name: 'Lisboa',
      timeZone: 'Europe/Lisbon',
      defaultAccountId: account.id,
      startDay: '2026-11-01',
      endDay: '2026-11-30',
    });

    const budget = await setTravelBudget(trip.id, {
      totalCents: 200_000,
      categories: [
        { category: 'transport', plannedCents: 120_000 },
        { category: 'food', plannedCents: 40_000 },
      ],
    });

    expect(budget.totalCents).toBe(200_000);
    expect(budget.plannedCents).toBe(160_000);
    expect(budget.realizedCents).toBe(0);
    expect(budget.remainingCents).toBe(160_000);
    expect(budget.percent).toBe(0);
    expect(budget.categories).toHaveLength(6);
    expect(budget.categories.find((item) => item.category === 'transport')).toMatchObject({
      plannedCents: 120_000,
      realizedCents: 0,
    });
  });
});

describe('cliente de Viagens: gastos', () => {
  it('cria gasto em reais e o lançamento com categoria Viagem, selo e filtro', async () => {
    const api = setup();
    const account = api.addFinanceAccount('Conta', 'checking');
    const trip = await createTravelTrip({
      name: 'Lisboa e Porto 2027',
      timeZone: 'Europe/Lisbon',
      defaultAccountId: account.id,
      startDay: '2026-11-01',
      endDay: '2026-11-30',
    });

    const expense = await createTravelExpense(trip.id, {
      category: 'food',
      description: 'Jantar',
      day: '2026-11-12',
      amountMinor: 4_500,
      currency: 'BRL',
    });

    expect(expense).toMatchObject({
      category: 'food',
      rateScaled: 100_000_000,
      rateSource: 'api',
      rateDay: '2026-11-12',
      brlCents: 4_500,
      paidByName: 'Você',
      reservationId: null,
    });

    const ledger = await transactions('travel=1');
    expect(ledger.items).toHaveLength(1);
    expect(ledger.items[0]).toMatchObject({
      kind: 'expense',
      amountCents: 4_500,
      day: '2026-11-12',
      accountId: account.id,
      description: 'Jantar',
      note: 'Viagem: Lisboa e Porto 2027',
      status: 'cleared',
      travelExpenseId: expense.id,
      travel: {
        tripId: trip.id,
        tripName: 'Lisboa e Porto 2027',
        expenseId: expense.id,
        amountMinor: 4_500,
        currency: 'BRL',
        rateScaled: 100_000_000,
      },
    });
    expect((await transactions()).items).toHaveLength(1);
    expect(expense.transactionId).toBe(ledger.items[0]?.id);
    expect(ledger.totals.expenseCents).toBe(4_500);
  });

  it('o lançamento de viagem é só leitura no Finanças', async () => {
    const api = setup();
    const account = api.addFinanceAccount('Conta', 'checking');
    const trip = await createTravelTrip({
      name: 'Lisboa',
      defaultAccountId: account.id,
      startDay: '2026-11-01',
      endDay: '2026-11-30',
    });
    const expense = await createTravelExpense(trip.id, {
      category: 'other',
      description: 'Táxi',
      day: '2026-11-12',
      amountMinor: 3_000,
      currency: 'BRL',
    });

    const response = await fetch(`/api/v1/finance/transactions/${expense.transactionId ?? ''}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Cupula-Request': '1' },
      body: JSON.stringify({ baseRevision: 1, description: 'Outra' }),
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { message: 'Edite esse gasto na viagem.', details: { tripId: trip.id } },
    });

    const removeResponse = await fetch(
      `/api/v1/finance/transactions/${expense.transactionId ?? ''}`,
      { method: 'DELETE', headers: { 'X-Cupula-Request': '1' } },
    );
    expect(removeResponse.status).toBe(409);

    const createResponse = await fetch('/api/v1/finance/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Cupula-Request': '1' },
      body: JSON.stringify({
        kind: 'expense',
        day: '2026-11-12',
        amountCents: 1_000,
        accountId: account.id,
        description: 'Com viagem na entrada',
        travelExpenseId: expense.id,
      }),
    });
    expect(createResponse.status).toBe(400);
  });

  it('converte moeda estrangeira pela cotação do dia do gasto', async () => {
    const api = setup();
    const account = api.addFinanceAccount('Conta', 'checking');
    const trip = await createTravelTrip({
      name: 'Lisboa',
      defaultAccountId: account.id,
      startDay: '2026-11-01',
      endDay: '2026-11-30',
    });
    api.addTravelRate('EUR', '2026-11-10', 612_000_000);

    const expense = await createTravelExpense(trip.id, {
      category: 'transport',
      description: 'Metrô',
      day: '2026-11-10',
      amountMinor: 4_500,
      currency: 'EUR',
    });

    expect(expense).toMatchObject({
      rateScaled: 612_000_000,
      rateSource: 'api',
      rateDay: '2026-11-10',
      brlCents: 27_540,
    });
  });

  it('a taxa manual nunca é sobrescrita por edição de dia ou valor', async () => {
    const api = setup();
    const account = api.addFinanceAccount('Conta', 'checking');
    const trip = await createTravelTrip({
      name: 'Lisboa',
      defaultAccountId: account.id,
      startDay: '2026-11-01',
      endDay: '2026-11-30',
    });
    api.addTravelRate('EUR', '2026-11-10', 612_000_000);

    const expense = await createTravelExpense(trip.id, {
      category: 'food',
      description: 'Café',
      day: '2026-11-10',
      amountMinor: 1_000,
      currency: 'EUR',
      rateScaled: 650_000_000,
      rateSource: 'manual',
    });
    expect(expense.brlCents).toBe(6_500);

    const changed = await updateTravelExpense(trip.id, expense.id, {
      baseRevision: expense.revision,
      day: '2026-11-11',
      amountMinor: 2_000,
    });
    expect(changed.rateScaled).toBe(650_000_000);
    expect(changed.rateSource).toBe('manual');
    expect(changed.brlCents).toBe(13_000);

    const viaRate = await setTravelExpenseRate(trip.id, expense.id, {
      baseRevision: changed.revision,
      rateScaled: 600_000_000,
    });
    expect(viaRate).toMatchObject({
      rateScaled: 600_000_000,
      rateSource: 'manual',
      brlCents: 12_000,
    });

    const ledger = await transactions('travel=1');
    expect(ledger.items[0]?.amountCents).toBe(12_000);
  });

  it('recusa dia futuro, conta de outro dono, conta arquivada e taxa ausente sem rede', async () => {
    const api = setup();
    const account = api.addFinanceAccount('Conta', 'checking');
    const archived = api.addFinanceAccount('Velha', 'checking', { archivedAt: api.now });
    const trip = await createTravelTrip({
      name: 'Lisboa',
      defaultAccountId: account.id,
      startDay: '2026-11-01',
      endDay: '2026-11-30',
    });
    api.settings = { ...api.settings, online: { enabled: false } };

    await expect(
      createTravelExpense(trip.id, {
        category: 'food',
        description: 'Amanhã',
        day: '2026-11-20',
        amountMinor: 1_000,
        currency: 'BRL',
      }),
    ).rejects.toMatchObject({ status: 400 });

    await expect(
      createTravelExpense(trip.id, {
        category: 'food',
        description: 'Sem conta',
        day: '2026-11-12',
        amountMinor: 1_000,
        currency: 'BRL',
        accountId: '00000000-0000-7000-8000-0000000000ff',
      }),
    ).rejects.toMatchObject({ status: 404 });

    await expect(
      createTravelExpense(trip.id, {
        category: 'food',
        description: 'Arquivada',
        day: '2026-11-12',
        amountMinor: 1_000,
        currency: 'BRL',
        accountId: archived.id,
      }),
    ).rejects.toMatchObject({ status: 409 });

    await expect(
      createTravelExpense(trip.id, {
        category: 'food',
        description: 'Sem cotação',
        day: '2026-11-12',
        amountMinor: 1_000,
        currency: 'EUR',
      }),
    ).rejects.toMatchObject({ status: 409 });

    const manual = await createTravelExpense(trip.id, {
      category: 'food',
      description: 'Com taxa manual',
      day: '2026-11-12',
      amountMinor: 1_000,
      currency: 'EUR',
      rateScaled: 600_000_000,
      rateSource: 'manual',
    });
    expect(manual.brlCents).toBe(6_000);
  });

  it('apaga gasto e lançamento juntos', async () => {
    const api = setup();
    const account = api.addFinanceAccount('Conta', 'checking');
    const trip = await createTravelTrip({
      name: 'Lisboa',
      defaultAccountId: account.id,
      startDay: '2026-11-01',
      endDay: '2026-11-30',
    });
    const expense = await createTravelExpense(trip.id, {
      category: 'other',
      description: 'Lembrança',
      day: '2026-11-12',
      amountMinor: 2_000,
      currency: 'BRL',
    });

    expect(await removeTravelExpense(trip.id, expense.id)).toEqual({ ok: true });
    expect((await listTravelExpenses(trip.id)).items).toEqual([]);
    expect((await transactions('travel=1')).items).toEqual([]);
  });

  it('recria o lançamento que sumiu por fora e recusa quando ele existe', async () => {
    const api = setup();
    const account = api.addFinanceAccount('Conta', 'checking');
    const trip = await createTravelTrip({
      name: 'Lisboa',
      defaultAccountId: account.id,
      startDay: '2026-11-01',
      endDay: '2026-11-30',
    });
    const expense = await createTravelExpense(trip.id, {
      category: 'other',
      description: 'Museu',
      day: '2026-11-12',
      amountMinor: 1_500,
      currency: 'BRL',
    });

    await expect(recreateTravelExpenseTransaction(trip.id, expense.id)).rejects.toMatchObject({
      status: 409,
    });

    const ledger = api.financeTransactions.find((item) => item.id === expense.transactionId);
    if (ledger === undefined) throw new Error('Lançamento ausente no fake.');
    ledger.deletedAt = api.now;

    const recreated = await recreateTravelExpenseTransaction(trip.id, expense.id);
    expect(recreated.transactionId).not.toBe(expense.transactionId);
    expect((await transactions('travel=1')).items).toHaveLength(1);
    expect((await getTravelBudget(trip.id)).realizedCents).toBe(1_500);
  });
});
