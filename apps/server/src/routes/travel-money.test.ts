import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { MONEY_MAX_CENTS } from '@cupula/contracts';
import { cupolaMembers, newId, sessions, users } from '@cupula/db';
import { API, call, readError, readItems, readJson, text } from '../test-helpers.ts';
import { SESSION_COOKIE } from '../session.ts';
import { openTravelHarness, type TravelHarness } from '../../../../test-support/travel-harness.ts';

let harness: TravelHarness | undefined;

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');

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

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}

interface Synthetic {
  readonly userId: string;
  readonly cookie: string;
}

function syntheticUser(displayName: string): Synthetic {
  const userId = newId();
  const now = current().env.clock.now();
  current()
    .core.db.insert(users)
    .values({ id: userId, displayName, createdAt: now, updatedAt: now })
    .run();
  const token = `synthetic-${userId}`;
  current()
    .core.db.insert(sessions)
    .values({
      userId,
      tokenHash: createHash('sha256').update(token, 'utf8').digest('hex'),
      expiresAt: now + 86_400_000,
      lastSeenAt: now,
      lockedAt: null,
      userAgent: null,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return { userId, cookie: `${SESSION_COOKIE}=${token}` };
}

function addMember(userId: string, cupolaId: string, role: 'owner' | 'editor' | 'viewer'): void {
  const now = current().env.clock.now();
  current()
    .core.db.insert(cupolaMembers)
    .values({
      id: newId(),
      userId,
      cupolaId,
      role,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    })
    .run();
}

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

async function createAccountFor(cookie: string, name: string): Promise<string> {
  const response = await call(current().app, `${API}/finance/accounts`, {
    cookie,
    json: { name, kind: 'checking', openingBalanceCents: 0, openingDay: '2027-01-01' },
  });
  expect(response.status).toBe(201);
  return text((await readJson(response)).id);
}

async function setupCupolaTrip(
  editor: Synthetic,
): Promise<{ id: string; ownerAccountId: string; editorAccountId: string; editorCookie: string }> {
  const cupola = await call(current().app, `${API}/cupolas`, {
    cookie: current().cookie,
    json: { name: 'Casa' },
  });
  expect(cupola.status).toBe(201);
  const cupolaId = text((await readJson(cupola)).id);
  addMember(editor.userId, cupolaId, 'editor');
  const ownerAccountId = await createAccountFor(current().cookie, 'Conta do dono');
  const trip = await call(current().app, `${API}/travel/trips`, {
    cookie: current().cookie,
    json: {
      name: 'Casa',
      cupolaId,
      timeZone: 'Europe/Lisbon',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
      defaultAccountId: ownerAccountId,
    },
  });
  expect(trip.status).toBe(201);
  const editorAccountId = await createAccountFor(editor.cookie, 'Conta do editor');
  return {
    id: text((await readJson(trip)).id),
    ownerAccountId,
    editorAccountId,
    editorCookie: editor.cookie,
  };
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
      rateSource: 'manual',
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

  it('grava o orçamento numa escrita só e desfaz total e categorias juntos', async () => {
    harness = await openTravelHarness();
    const { id } = await setupTrip();

    const first = await call(current().app, `${API}/travel/trips/${id}/budget`, {
      cookie: current().cookie,
      method: 'PUT',
      json: {
        totalCents: 120_000,
        categories: [
          { category: 'transport', plannedCents: 50_000 },
          { category: 'food', plannedCents: 20_000 },
        ],
      },
    });
    expect(first.status).toBe(200);

    const entries = await call(
      current().app,
      `${API}/activity?entityType=travel_budget_plan&entityId=${id}&limit=20`,
      { cookie: current().cookie },
    );
    expect(await readItems(entries)).toHaveLength(1);

    const second = await call(current().app, `${API}/travel/trips/${id}/budget`, {
      cookie: current().cookie,
      method: 'PUT',
      json: {
        totalCents: 300_000,
        categories: [
          { category: 'transport', plannedCents: 100_000 },
          { category: 'food', plannedCents: 200_000 },
        ],
      },
    });
    expect(second.status).toBe(200);

    const after = await readItems(
      await call(
        current().app,
        `${API}/activity?entityType=travel_budget_plan&entityId=${id}&limit=20`,
        { cookie: current().cookie },
      ),
    );
    expect(after).toHaveLength(2);
    const undo = await call(current().app, `${API}/activity/${text(after[0]?.id)}/undo`, {
      cookie: current().cookie,
      method: 'POST',
    });
    expect(undo.status).toBe(200);

    const restored = await readJson(
      await call(current().app, `${API}/travel/trips/${id}/budget`, { cookie: current().cookie }),
    );
    expect(restored).toMatchObject({ totalCents: 120_000, plannedCents: 70_000 });
    const categories = Array.isArray(restored.categories) ? restored.categories.map(record) : [];
    expect(categories.find((line) => line.category === 'transport')).toMatchObject({
      plannedCents: 50_000,
    });
    expect(categories.find((line) => line.category === 'food')).toMatchObject({
      plannedCents: 20_000,
    });
  });

  it('lançamento apagado por fora: PATCH responde 409, apagar libera e recriar devolve', async () => {
    harness = await openTravelHarness();
    const { id, accountId } = await setupTrip();
    const expense = await createExpense(id, accountId, { currency: 'BRL', rateScaled: undefined });
    const expenseId = text(expense.id);
    const transactionId = text(expense.transactionId);

    current().services.financeTransactions.deleteTravelTransaction(
      current().env.ctx,
      current().env.ctx.userId,
      transactionId,
    );

    const patched = await call(current().app, `${API}/travel/trips/${id}/expenses/${expenseId}`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { baseRevision: 1, description: 'Jantar 2' },
    });
    expect(patched.status).toBe(409);
    expect(await readError(patched)).toMatchObject({ code: 'conflict' });

    const recreated = await call(
      current().app,
      `${API}/travel/trips/${id}/expenses/${expenseId}/transaction`,
      { cookie: current().cookie, method: 'POST' },
    );
    expect(recreated.status).toBe(200);
    const recreatedId = text((await readJson(recreated)).transactionId);
    expect(recreatedId).not.toBe(transactionId);

    current().services.financeTransactions.deleteTravelTransaction(
      current().env.ctx,
      current().env.ctx.userId,
      recreatedId,
    );
    const removed = await call(current().app, `${API}/travel/trips/${id}/expenses/${expenseId}`, {
      cookie: current().cookie,
      method: 'DELETE',
    });
    expect(removed.status).toBe(200);
    const list = await call(current().app, `${API}/travel/trips/${id}/expenses`, {
      cookie: current().cookie,
    });
    expect(await readItems(list)).toHaveLength(0);
  });

  it('recusa taxa diferente de 1 no gasto em reais e valor acima do teto', async () => {
    harness = await openTravelHarness();
    const { id, accountId } = await setupTrip();
    const expense = await createExpense(id, accountId, { currency: 'BRL', rateScaled: undefined });
    const expenseId = text(expense.id);

    const wrongRate = await call(
      current().app,
      `${API}/travel/trips/${id}/expenses/${expenseId}/rate`,
      {
        cookie: current().cookie,
        method: 'PUT',
        json: { rateScaled: 500_000_000, baseRevision: 1 },
      },
    );
    expect(wrongRate.status).toBe(400);
    expect(await readError(wrongRate)).toMatchObject({ code: 'validation_error' });

    const aboveCeiling = await call(current().app, `${API}/travel/trips/${id}/expenses`, {
      cookie: current().cookie,
      json: {
        category: 'other',
        description: 'Estouro do teto',
        day: '2027-01-10',
        amountMinor: MONEY_MAX_CENTS,
        currency: 'EUR',
        rateScaled: 200_000_000,
        accountId,
      },
    });
    expect(aboveCeiling.status).toBe(409);
    expect(await readError(aboveCeiling)).toMatchObject({ code: 'conflict' });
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

describe('cúpula: conta do pagador e anexo no desfazer', () => {
  it('editor cria gasto e paga reserva com a própria conta; a do dono responde 404', async () => {
    harness = await openTravelHarness();
    const editor = syntheticUser('Editor');
    const { id, ownerAccountId, editorAccountId, editorCookie } = await setupCupolaTrip(editor);

    const created = await call(current().app, `${API}/travel/trips/${id}/expenses`, {
      cookie: editorCookie,
      json: {
        category: 'food',
        description: 'Jantar',
        day: '2027-01-10',
        amountMinor: 5_000,
        currency: 'BRL',
      },
    });
    expect(created.status).toBe(201);
    const createdBody = await readJson(created);
    expect(createdBody).toMatchObject({ accountId: editorAccountId, paidByUserId: editor.userId });

    const ownerAccount = await call(current().app, `${API}/travel/trips/${id}/expenses`, {
      cookie: editorCookie,
      json: {
        category: 'food',
        description: 'Jantar',
        day: '2027-01-10',
        amountMinor: 5_000,
        currency: 'BRL',
        accountId: ownerAccountId,
      },
    });
    expect(ownerAccount.status).toBe(404);

    const startAt = Date.UTC(2027, 2, 3, 22, 40);
    const reservation = await call(current().app, `${API}/travel/trips/${id}/reservations`, {
      cookie: editorCookie,
      json: {
        type: 'other',
        title: 'Ingresso',
        startAt,
        endAt: startAt + 60 * 60_000,
        timeZone: 'Europe/Lisbon',
        amountMinor: 1_000,
        currency: 'BRL',
      },
    });
    expect(reservation.status).toBe(201);
    const reservationId = text((await readJson(reservation)).id);

    const paid = await call(
      current().app,
      `${API}/travel/trips/${id}/reservations/${reservationId}/paid`,
      { cookie: editorCookie, method: 'PUT', json: { paid: true, baseRevision: 1 } },
    );
    expect(paid.status).toBe(200);
    const paidExpenseId = text((await readJson(paid)).paidExpenseId);
    const expenses = await readItems(
      await call(current().app, `${API}/travel/trips/${id}/expenses?limit=50`, {
        cookie: editorCookie,
      }),
    );
    expect(expenses.find((item) => item.id === paidExpenseId)).toMatchObject({
      accountId: editorAccountId,
      paidByUserId: editor.userId,
    });

    const rejected = await call(current().app, `${API}/travel/trips/${id}/reservations`, {
      cookie: editorCookie,
      json: {
        type: 'other',
        title: 'Passeio',
        startAt: startAt + 60 * 60_000,
        endAt: startAt + 2 * 60 * 60_000,
        timeZone: 'Europe/Lisbon',
        amountMinor: 2_000,
        currency: 'BRL',
      },
    });
    const rejectedId = text((await readJson(rejected)).id);
    const rejectedPaid = await call(
      current().app,
      `${API}/travel/trips/${id}/reservations/${rejectedId}/paid`,
      {
        cookie: editorCookie,
        method: 'PUT',
        json: { paid: true, baseRevision: 1, accountId: ownerAccountId },
      },
    );
    expect(rejectedPaid.status).toBe(404);
  });

  it('desfazer a exclusão de reserva feita por editor devolve o anexo do dono', async () => {
    harness = await openTravelHarness();
    const editor = syntheticUser('Editor');
    const { id, editorCookie } = await setupCupolaTrip(editor);

    const startAt = Date.UTC(2027, 2, 3, 22, 40);
    const reservation = await call(current().app, `${API}/travel/trips/${id}/reservations`, {
      cookie: current().cookie,
      json: {
        type: 'flight',
        title: 'Voo com bilhete',
        startAt,
        endAt: startAt + 60 * 60_000,
        timeZone: 'Europe/Lisbon',
      },
    });
    const reservationId = text((await readJson(reservation)).id);

    const form = new FormData();
    form.set('file', new Blob([new Uint8Array(PDF)], { type: 'application/pdf' }), 'bilhete.pdf');
    const upload = await call(
      current().app,
      `${API}/travel/trips/${id}/reservations/${reservationId}/files`,
      { cookie: editorCookie, method: 'POST', body: form },
    );
    expect(upload.status).toBe(201);

    const removed = await call(
      current().app,
      `${API}/travel/trips/${id}/reservations/${reservationId}`,
      { cookie: editorCookie, method: 'DELETE' },
    );
    expect(removed.status).toBe(200);

    const entries = await readItems(
      await call(
        current().app,
        `${API}/activity?entityType=travel_reservation_delete&entityId=${reservationId}&limit=20`,
        { cookie: editorCookie },
      ),
    );
    expect(entries).toHaveLength(1);
    const undo = await call(current().app, `${API}/activity/${text(entries[0]?.id)}/undo`, {
      cookie: editorCookie,
      method: 'POST',
    });
    expect(undo.status).toBe(200);

    const restored = await readJson(
      await call(current().app, `${API}/travel/trips/${id}/reservations/${reservationId}`, {
        cookie: current().cookie,
      }),
    );
    const files = Array.isArray(restored.files) ? restored.files.map(record) : [];
    expect(files).toMatchObject([{ name: 'bilhete.pdf', mime: 'application/pdf' }]);
  });

  it('reserva em reais entra no previsto sem cotação guardada', async () => {
    harness = await openTravelHarness();
    const { id } = await setupTrip();
    const startAt = Date.UTC(2027, 2, 6, 15, 0);
    const created = await call(current().app, `${API}/travel/trips/${id}/reservations`, {
      cookie: current().cookie,
      json: {
        type: 'stay',
        title: 'Hotel',
        startAt,
        endAt: startAt + 48 * 60 * 60_000,
        timeZone: 'Europe/Lisbon',
        amountMinor: 80_000,
        currency: 'BRL',
      },
    });
    expect(created.status).toBe(201);
    expect((await readJson(created)).amountBrlCents).toBe(80_000);

    const budget = await readJson(
      await call(current().app, `${API}/travel/trips/${id}/budget`, {
        cookie: current().cookie,
      }),
    );
    expect(budget).toMatchObject({ predictedCents: 80_000 });
    const categories = Array.isArray(budget.categories) ? budget.categories.map(record) : [];
    expect(categories.find((line) => line.category === 'stay')).toMatchObject({
      predictedCents: 80_000,
    });
  });
});
