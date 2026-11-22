import { afterEach, describe, expect, it } from 'vitest';
import { MONEY_MAX_CENTS } from '@cupula/contracts';
import { API, call, readError, readItems, readJson, text } from '../test-helpers.ts';
import { openTravelHarness, type TravelHarness } from './travel-test-helpers.ts';

let harness: TravelHarness | undefined;

function current(): TravelHarness {
  if (harness === undefined) {
    throw new Error('faltou o cenário');
  }
  return harness;
}

afterEach(() => {
  harness?.close();
  harness = undefined;
});

async function setupTrip(): Promise<{ id: string; accountId: string }> {
  const account = await call(current().app, `${API}/finance/accounts`, {
    cookie: current().cookie,
    json: {
      name: 'Conta viagem',
      kind: 'checking',
      openingBalanceCents: 0,
      openingDay: '2027-01-01',
    },
  });
  expect(account.status).toBe(201);
  const accountId = text((await readJson(account)).id);
  const trip = await call(current().app, `${API}/travel/trips`, {
    cookie: current().cookie,
    json: {
      name: 'Orçamento',
      timeZone: 'America/Sao_Paulo',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
      defaultAccountId: accountId,
    },
  });
  expect(trip.status).toBe(201);
  return { id: text((await readJson(trip)).id), accountId };
}

async function createExpense(
  tripId: string,
  accountId: string,
  body: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const response = await call(current().app, `${API}/travel/trips/${tripId}/expenses`, {
    cookie: current().cookie,
    json: {
      category: 'transport',
      description: 'Táxi',
      day: '2027-01-10',
      amountMinor: 4_500,
      currency: 'EUR',
      rateScaled: 612_000_000,
      rateSource: 'api',
      accountId,
      ...body,
    },
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

describe('cotações', () => {
  it('lê a cotação pela fonte falsa, grava no cache e recusa atualizar com recursos offline', async () => {
    harness = await openTravelHarness();
    const rate = await call(current().app, `${API}/travel/rates?currency=EUR&day=2026-11-21`, {
      cookie: current().cookie,
    });
    expect(rate.status).toBe(200);
    expect(await readJson(rate)).toMatchObject({
      currency: 'EUR',
      day: '2026-11-21',
      rateScaled: 612_000_000,
      source: 'awesomeapi',
      stale: false,
    });
    expect(current().rates.callCount()).toBe(1);

    const cached = await call(current().app, `${API}/travel/rates?currency=EUR&day=2026-11-21`, {
      cookie: current().cookie,
    });
    expect(cached.status).toBe(200);
    expect(current().rates.callCount()).toBe(1);

    const offline = await call(current().app, `${API}/settings`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { online: { enabled: false } },
    });
    expect(offline.status).toBe(200);

    const refresh = await call(current().app, `${API}/travel/rates/refresh`, {
      cookie: current().cookie,
      json: { currency: 'EUR' },
    });
    expect(refresh.status).toBe(409);
    expect(await readError(refresh)).toMatchObject({ code: 'invalid_state' });
    expect(current().rates.callCount()).toBe(1);
  });
});

describe('orçamento e gastos', () => {
  it('grava o orçamento, converte o gasto e mantém o realizado no orçamento', async () => {
    harness = await openTravelHarness();
    const { id, accountId } = await setupTrip();

    const budget = await call(current().app, `${API}/travel/trips/${id}/budget`, {
      cookie: current().cookie,
      method: 'PUT',
      json: { totalCents: 120_000, categories: [{ category: 'transport', plannedCents: 120_000 }] },
    });
    expect(budget.status).toBe(200);
    expect(await readJson(budget)).toMatchObject({
      totalCents: 120_000,
      plannedCents: 120_000,
      predictedCents: 0,
      realizedCents: 0,
      remainingCents: 120_000,
    });

    const expense = await createExpense(id, accountId);
    expect(expense).toMatchObject({
      tripId: id,
      category: 'transport',
      amountMinor: 4_500,
      currency: 'EUR',
      rateScaled: 612_000_000,
      rateSource: 'api',
      rateDay: '2027-01-10',
      brlCents: 27_540,
      accountId,
      reservationId: null,
    });
    expect(typeof expense.transactionId).toBe('string');

    const after = await call(current().app, `${API}/travel/trips/${id}/budget`, {
      cookie: current().cookie,
    });
    expect(await readJson(after)).toMatchObject({
      totalCents: 120_000,
      plannedCents: 120_000,
      realizedCents: 27_540,
      remainingCents: 92_460,
      percent: 23,
      payers: [{ name: 'Você', brlCents: 27_540 }],
    });

    const list = await call(current().app, `${API}/travel/trips/${id}/expenses`, {
      cookie: current().cookie,
    });
    expect(list.status).toBe(200);
    const items = await readItems(list);
    expect(items).toMatchObject([{ description: 'Táxi', brlCents: 27_540 }]);
  });

  it('corrige a taxa à mão, preserva a manual na edição e recria o lançamento apagado por fora', async () => {
    harness = await openTravelHarness();
    const { id, accountId } = await setupTrip();
    const expense = await createExpense(id, accountId);
    const expenseId = text(expense.id);

    const manual = await call(
      current().app,
      `${API}/travel/trips/${id}/expenses/${expenseId}/rate`,
      {
        cookie: current().cookie,
        method: 'PUT',
        json: { rateScaled: 650_000_000, baseRevision: 1 },
      },
    );
    expect(manual.status).toBe(200);
    expect(await readJson(manual)).toMatchObject({
      rateScaled: 650_000_000,
      rateSource: 'manual',
      brlCents: 29_250,
    });

    const edited = await call(current().app, `${API}/travel/trips/${id}/expenses/${expenseId}`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { baseRevision: 2, amountMinor: 9_000 },
    });
    expect(edited.status).toBe(200);
    const editedBody = await readJson(edited);
    expect(editedBody).toMatchObject({
      amountMinor: 9_000,
      rateScaled: 650_000_000,
      rateSource: 'manual',
      brlCents: 58_500,
    });

    const future = await call(current().app, `${API}/travel/trips/${id}/expenses`, {
      cookie: current().cookie,
      json: {
        category: 'food',
        description: 'Futuro',
        day: '2027-02-01',
        amountMinor: 1_000,
        currency: 'BRL',
        accountId,
      },
    });
    expect(future.status).toBe(400);

    const transactionId = text(editedBody.transactionId);
    current().services.financeTransactions.deleteTravelTransaction(
      current().env.ctx,
      current().env.ctx.userId,
      transactionId,
    );
    const recreated = await call(
      current().app,
      `${API}/travel/trips/${id}/expenses/${expenseId}/transaction`,
      { cookie: current().cookie, method: 'POST' },
    );
    expect(recreated.status).toBe(200);
    const recreatedBody = await readJson(recreated);
    expect(recreatedBody.transactionId).not.toBe(transactionId);

    const again = await call(
      current().app,
      `${API}/travel/trips/${id}/expenses/${expenseId}/transaction`,
      { cookie: current().cookie, method: 'POST' },
    );
    expect(again.status).toBe(409);

    const removed = await call(current().app, `${API}/travel/trips/${id}/expenses/${expenseId}`, {
      cookie: current().cookie,
      method: 'DELETE',
    });
    expect(removed.status).toBe(200);

    const transactions = await call(
      current().app,
      `${API}/finance/transactions?from=2027-01-01&to=2027-12-31&travel=1&limit=20`,
      { cookie: current().cookie },
    );
    expect(await readItems(transactions)).toHaveLength(0);
  });

  it('estouro de conversão responde 409 sem gravar gasto nem lançamento', async () => {
    harness = await openTravelHarness();
    const { id, accountId } = await setupTrip();

    const overflow = await call(current().app, `${API}/travel/trips/${id}/expenses`, {
      cookie: current().cookie,
      json: {
        category: 'other',
        description: 'Estouro',
        day: '2027-01-10',
        amountMinor: MONEY_MAX_CENTS,
        currency: 'EUR',
        rateScaled: 9_000_000_000_000_000,
        rateSource: 'manual',
        accountId,
      },
    });
    expect(overflow.status).toBe(409);
    expect(await readError(overflow)).toMatchObject({ code: 'conflict' });

    expect(
      await readItems(
        await call(current().app, `${API}/travel/trips/${id}/expenses`, {
          cookie: current().cookie,
        }),
      ),
    ).toHaveLength(0);
    expect(
      await readItems(
        await call(
          current().app,
          `${API}/finance/transactions?from=2027-01-01&to=2027-12-31&travel=1&limit=20`,
          { cookie: current().cookie },
        ),
      ),
    ).toHaveLength(0);
  });

  it('o lançamento da viagem é só leitura no Finanças e não nasce pela rota genérica', async () => {
    harness = await openTravelHarness();
    const { id, accountId } = await setupTrip();
    const expense = await createExpense(id, accountId);
    const transactionId = text(expense.transactionId);
    const expenseId = text(expense.id);

    const patched = await call(current().app, `${API}/finance/transactions/${transactionId}`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { baseRevision: 1, description: 'Editado por fora' },
    });
    expect(patched.status).toBe(409);
    expect(await readError(patched)).toMatchObject({
      code: 'conflict',
      message: 'Edite esse gasto na viagem.',
      details: { tripId: id },
    });

    const deleted = await call(current().app, `${API}/finance/transactions/${transactionId}`, {
      cookie: current().cookie,
      method: 'DELETE',
    });
    expect(deleted.status).toBe(409);

    const generic = await call(current().app, `${API}/finance/transactions`, {
      cookie: current().cookie,
      json: {
        kind: 'expense',
        day: '2027-01-10',
        amountCents: 1_000,
        accountId,
        description: 'Cópia',
        travelExpenseId: expenseId,
      },
    });
    expect(generic.status).toBe(400);
    expect(await readError(generic)).toMatchObject({ code: 'validation_error' });
  });
});
