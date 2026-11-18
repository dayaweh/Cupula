import { afterEach, describe, expect, it } from 'vitest';
import { formatDay } from '@cupula/domain';
import {
  financeAccountListSchema,
  financeBudgetMonthSchema,
  financeCategoriesReportSchema,
  financeOverviewSchema,
  MONEY_MAX_CENTS,
} from '@cupula/contracts';
import {
  API,
  PASSWORD,
  call,
  cleanup,
  createHarness,
  readError,
  readItems,
  readJson,
  signedIn,
  text,
} from '../test-helpers.ts';
import type { Signed } from '../test-helpers.ts';

/**
 * Testes HTTP de recorrências, assinaturas, orçamento, painéis e visão geral (contrato da fase
 * 5, seções 2.5, 2.6, 2.8, 5, 6.4 e 6.6).
 *
 * Cobre o caminho feliz de cada rota, a ordem das rotas fixas do orçamento, a gramática da
 * `rrule` (diária e com `BYHOUR` recusadas), assinatura em receita recusada, mês inválido,
 * janela de painel acima de 60 meses e fluxo acima de 365 dias recusados pela validação,
 * categoria de receita no orçamento recusada, campo calculado na entrada, referência de outro
 * usuário respondendo 404 (recorrência, categoria e conta) e as duas integrações obrigatórias:
 * o aviso de orçamento no sino uma vez (I10) e a meta financeira mudando com um lançamento na
 * conta ligada (I3). Sessão e CSRF de todas as rotas ficam em `security.test.ts`.
 */

afterEach(cleanup);

const MISSING_ID = '01234567-89ab-7def-8123-456789abcdef';
const TIME_ZONE = 'America/Sao_Paulo';

function today(): string {
  return formatDay(Date.now(), TIME_ZONE);
}

function daysFromToday(days: number): string {
  return formatDay(Date.now() + days * 86_400_000, TIME_ZONE);
}

function currentMonth(): string {
  return today().slice(0, 7);
}

function monthOffset(month: string, delta: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + delta;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(
    2,
    '0',
  )}`;
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}

interface Category {
  readonly id: string;
  readonly name: string;
}

/** Categoria do conjunto padrão, pelo nome e tipo (o cofre já vem semeado). */
async function defaultCategory(
  signed: Signed,
  kind: 'income' | 'expense',
  name: string,
): Promise<Category> {
  const items = await readItems(
    await call(signed.app, `${API}/finance/categories`, { cookie: signed.cookie }),
  );
  const found = items
    .flatMap((item) => [
      record(item),
      ...(Array.isArray(item.children) ? item.children.map(record) : []),
    ])
    .find((item) => item.kind === kind && item.name === name);
  if (found === undefined) {
    throw new Error(`faltou a categoria ${name}`);
  }
  return { id: text(found.id), name: text(found.name) };
}

interface Body {
  readonly [key: string]: unknown;
}

async function createAccount(signed: Signed, body: Body = {}): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/finance/accounts`, {
    cookie: signed.cookie,
    json: {
      name: 'Nubank',
      kind: 'checking',
      openingBalanceCents: 0,
      openingDay: daysFromToday(-30),
      color: '#7f94a8',
      ...body,
    },
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

async function createTransaction(signed: Signed, body: Body): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/finance/transactions`, {
    cookie: signed.cookie,
    json: body,
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

/** Recorrência de despesa semanal começando hoje, com a categoria informada. */
function recurrenceBody(accountId: string, categoryId: string, extra: Body = {}): Body {
  return {
    kind: 'expense',
    amountCents: 150_000,
    accountId,
    categoryId,
    description: 'Aluguel',
    rrule: 'FREQ=WEEKLY',
    startDay: today(),
    ...extra,
  };
}

interface ForeignFinance {
  readonly accountId: string;
  readonly categoryId: string;
  readonly incomeCategoryId: string;
  readonly recurrenceId: string;
}

/**
 * Conta, categorias e recorrência de outro usuário, no padrão de `finance.test.ts`: outro
 * cofre cria os registros e é fechado; o id alheio precisa responder 404, nunca 403.
 */
async function foreignFinance(): Promise<ForeignFinance> {
  const other = createHarness();
  const grant = await other.vault.setup(PASSWORD);
  const ctx = other.vault.ctx({ userId: grant.userId }, 'teste-outro');
  const services = other.vault.services;
  const account = services.financeAccounts.create(ctx, {
    name: 'Conta de outra pessoa',
    kind: 'checking',
    openingBalanceCents: 0,
    openingDay: daysFromToday(-30),
    color: '#7f94a8',
  });
  const categories = services.financeCategories.list(ctx).items;
  const expense = categories.find((item) => item.name === 'Alimentação');
  const income = categories.find((item) => item.name === 'Salário');
  if (expense === undefined || income === undefined) {
    throw new Error('Esperava as categorias padrão no outro cofre.');
  }
  const recurrence = services.financeRecurrences.create(ctx, {
    kind: 'expense',
    amountCents: 1_000,
    accountId: account.id,
    categoryId: expense.id,
    description: 'Recorrência de outra pessoa',
    rrule: 'FREQ=WEEKLY',
    startDay: today(),
  });
  other.vault.close();
  return {
    accountId: account.id,
    categoryId: expense.id,
    incomeCategoryId: income.id,
    recurrenceId: recurrence.id,
  };
}

describe('recorrências e assinaturas', () => {
  it('cria, lê, lista, altera, pausa, retoma, pula uma ocorrência e exclui', async () => {
    const signed = await signedIn();
    const account = await createAccount(signed);
    const accountId = text(account.id);
    const market = await defaultCategory(signed, 'expense', 'Mercado');

    expect(
      await readItems(
        await call(signed.app, `${API}/finance/recurrences`, { cookie: signed.cookie }),
      ),
    ).toHaveLength(0);

    const created = await call(signed.app, `${API}/finance/recurrences`, {
      cookie: signed.cookie,
      json: recurrenceBody(accountId, market.id, { remindDaysBefore: 3 }),
    });
    expect(created.status).toBe(201);
    const recurrence = await readJson(created);
    const id = text(recurrence.id);
    expect(recurrence).toMatchObject({
      kind: 'expense',
      amountCents: 150_000,
      rrule: 'FREQ=WEEKLY',
      remindDaysBefore: 3,
      autoClear: false,
      isSubscription: false,
      paused: false,
      revision: 1,
    });
    const next = Array.isArray(recurrence.nextOccurrences)
      ? recurrence.nextOccurrences.map(text)
      : [];
    expect(next[0]).toBe(today());

    const list = await call(signed.app, `${API}/finance/recurrences`, { cookie: signed.cookie });
    expect((await readItems(list)).map((item) => text(item.id))).toContain(id);

    const detail = await call(signed.app, `${API}/finance/recurrences/${id}`, {
      cookie: signed.cookie,
    });
    expect(await readJson(detail)).toMatchObject({ id, description: 'Aluguel' });

    const updated = await call(signed.app, `${API}/finance/recurrences/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, amountCents: 160_000, remindDaysBefore: 0 },
    });
    expect(updated.status).toBe(200);
    expect(await readJson(updated)).toMatchObject({ amountCents: 160_000, revision: 2 });

    const stale = await call(signed.app, `${API}/finance/recurrences/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, description: 'Outra' },
    });
    expect(stale.status).toBe(409);
    expect((await readError(stale)).details).toMatchObject({ currentRevision: 2 });

    const paused = await call(signed.app, `${API}/finance/recurrences/${id}/pause`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect(paused.status).toBe(200);
    expect(await readJson(paused)).toMatchObject({ paused: true });

    const resumed = await call(signed.app, `${API}/finance/recurrences/${id}/resume`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect(resumed.status).toBe(200);
    expect(await readJson(resumed)).toMatchObject({ paused: false });

    const skipped = await call(signed.app, `${API}/finance/recurrences/${id}/skip`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { day: next[0] ?? today() },
    });
    expect(skipped.status).toBe(200);
    const afterSkip = await readJson(skipped);
    const remaining = Array.isArray(afterSkip.nextOccurrences)
      ? afterSkip.nextOccurrences.map(text)
      : [];
    expect(remaining).not.toContain(next[0]);

    const deleted = await call(signed.app, `${API}/finance/recurrences/${id}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(deleted.status).toBe(200);
    expect(await readJson(deleted)).toEqual({ ok: true });
    expect(
      await readItems(
        await call(signed.app, `${API}/finance/recurrences`, { cookie: signed.cookie }),
      ),
    ).toHaveLength(0);
  });

  it('painel de Assinaturas: próxima cobrança, custo mensal e anual das ativas', async () => {
    const signed = await signedIn();
    const account = await createAccount(signed);
    const accountId = text(account.id);
    const market = await defaultCategory(signed, 'expense', 'Mercado');
    const dayOfMonth = String(Number(today().slice(8, 10)));

    const created = await call(signed.app, `${API}/finance/recurrences`, {
      cookie: signed.cookie,
      json: recurrenceBody(accountId, market.id, {
        description: 'Netflix',
        amountCents: 3_000,
        rrule: `FREQ=MONTHLY;BYMONTHDAY=${dayOfMonth}`,
        isSubscription: true,
      }),
    });
    expect(created.status).toBe(201);

    // Receita não pode ser assinatura (2.5).
    const salary = await defaultCategory(signed, 'income', 'Salário');
    const rejected = await call(signed.app, `${API}/finance/recurrences`, {
      cookie: signed.cookie,
      json: {
        kind: 'income',
        amountCents: 500_000,
        accountId,
        categoryId: salary.id,
        description: 'Assinatura de receita',
        rrule: 'FREQ=MONTHLY',
        startDay: today(),
        isSubscription: true,
      },
    });
    expect(rejected.status).toBe(400);

    const panel = await call(signed.app, `${API}/finance/subscriptions`, { cookie: signed.cookie });
    expect(panel.status).toBe(200);
    const body = await readJson(panel);
    const items = Array.isArray(body.items) ? body.items.map(record) : [];
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      description: 'Netflix',
      amountCents: 3_000,
      nextChargeDay: today(),
      monthlyCents: 3_000,
      annualCents: 36_000,
    });
    expect(body.totalAnnualCents).toBe(36_000);
  });

  it('recusa rrule fora da gramática financeira e campo calculado na entrada', async () => {
    const signed = await signedIn();
    const account = await createAccount(signed);
    const accountId = text(account.id);
    const market = await defaultCategory(signed, 'expense', 'Mercado');

    // Diária: válida na gramática da fase 2, fora da lista fechada da recorrência financeira.
    for (const rrule of [
      'FREQ=DAILY',
      'FREQ=WEEKLY;BYHOUR=9',
      'FREQ=MONTHLY;BYHOUR=8;BYMINUTE=0',
    ]) {
      const response = await call(signed.app, `${API}/finance/recurrences`, {
        cookie: signed.cookie,
        json: recurrenceBody(accountId, market.id, { rrule }),
      });
      expect([rrule, response.status]).toEqual([rrule, 400]);
      expect((await readError(response)).code).toBe('validation_error');
    }

    // `nextOccurrences` e `paused` são calculados na leitura (6.1 e 6.6).
    for (const extra of [{ nextOccurrences: [] }, { paused: false }, { revision: 1 }]) {
      const response = await call(signed.app, `${API}/finance/recurrences`, {
        cookie: signed.cookie,
        json: recurrenceBody(accountId, market.id, extra),
      });
      expect([Object.keys(extra)[0], response.status]).toEqual([Object.keys(extra)[0], 400]);
    }

    // Conta e categoria de outro usuário respondem 404, nunca 403 (6.2).
    const foreign = await foreignFinance();
    for (const body of [
      recurrenceBody(foreign.accountId, market.id),
      recurrenceBody(accountId, foreign.categoryId),
    ]) {
      const response = await call(signed.app, `${API}/finance/recurrences`, {
        cookie: signed.cookie,
        json: body,
      });
      expect([text(body.accountId), response.status]).toEqual([text(body.accountId), 404]);
      expect((await readError(response)).code).toBe('not_found');
    }
  });

  it('recorrência de outro usuário responde 404 em toda rota com id', async () => {
    const signed = await signedIn();
    const foreign = await foreignFinance();
    const account = await createAccount(signed);
    const accountId = text(account.id);
    const market = await defaultCategory(signed, 'expense', 'Mercado');

    const created = await call(signed.app, `${API}/finance/recurrences`, {
      cookie: signed.cookie,
      json: recurrenceBody(accountId, market.id),
    });
    const own = text((await readJson(created)).id);

    const cases: readonly (readonly [string, string, Body | undefined])[] = [
      ['GET', `/finance/recurrences/${foreign.recurrenceId}`, undefined],
      [
        'PATCH',
        `/finance/recurrences/${foreign.recurrenceId}`,
        { baseRevision: 1, description: 'x' },
      ],
      ['DELETE', `/finance/recurrences/${foreign.recurrenceId}`, undefined],
      ['POST', `/finance/recurrences/${foreign.recurrenceId}/pause`, undefined],
      ['POST', `/finance/recurrences/${foreign.recurrenceId}/resume`, undefined],
      ['POST', `/finance/recurrences/${foreign.recurrenceId}/skip`, { day: today() }],
    ];
    for (const [method, route, body] of cases) {
      const response = await call(signed.app, `${API}${route}`, {
        method,
        cookie: signed.cookie,
        ...(body === undefined ? {} : { json: body }),
      });
      expect([route, response.status]).toEqual([route, 404]);
      expect((await readError(response)).code).toBe('not_found');
    }

    // A própria recorrência continua respondendo: a conferência é por dono, não por id.
    expect(
      (await call(signed.app, `${API}/finance/recurrences/${own}`, { cookie: signed.cookie }))
        .status,
    ).toBe(200);
    expect(MISSING_ID).not.toBe(own);
    expect(
      (
        await call(signed.app, `${API}/finance/recurrences/${MISSING_ID}`, {
          cookie: signed.cookie,
        })
      ).status,
    ).toBe(404);
  });
});

describe('orçamento mensal', () => {
  it('define o padrão, lê o mês, ajusta e remove o ajuste', async () => {
    const signed = await signedIn();
    const account = await createAccount(signed);
    const market = await defaultCategory(signed, 'expense', 'Mercado');
    const month = currentMonth();

    const empty = await call(signed.app, `${API}/finance/budgets/${month}`, {
      cookie: signed.cookie,
    });
    expect(empty.status).toBe(200);
    expect(await readJson(empty)).toMatchObject({ month, totalBudgetCents: 0 });

    // `/finance/budgets/default/{categoryId}` antes de `/{month}/{categoryId}`: `default`
    // não pode ser lido como mês.
    const defined = await call(signed.app, `${API}/finance/budgets/default/${market.id}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { amountCents: 80_000, startMonth: month },
    });
    expect(defined.status).toBe(200);
    expect(await readJson(defined)).toMatchObject({ month, totalBudgetCents: 80_000 });

    await createTransaction(signed, {
      kind: 'expense',
      day: today(),
      amountCents: 20_000,
      accountId: text(account.id),
      categoryId: market.id,
      description: 'Mercado do mês',
      status: 'cleared',
    });

    const withSpent = await call(signed.app, `${API}/finance/budgets/${month}`, {
      cookie: signed.cookie,
    });
    const view = await readJson(withSpent);
    const items = Array.isArray(view.items) ? view.items.map(record) : [];
    const food = items.find((item) => item.categoryId === market.id);
    expect(food).toMatchObject({
      categoryName: 'Mercado',
      budgetCents: 80_000,
      defaultCents: 80_000,
      monthCents: null,
      spentCents: 20_000,
      percent: 25,
      thresholdReached: null,
    });
    expect(view).toMatchObject({ totalBudgetCents: 80_000, totalSpentCents: 20_000 });

    const adjusted = await call(signed.app, `${API}/finance/budgets/${month}/${market.id}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { amountCents: 100_000 },
    });
    expect(adjusted.status).toBe(200);
    const adjustedView = await readJson(adjusted);
    const adjustedFood = (Array.isArray(adjustedView.items) ? adjustedView.items : [])
      .map(record)
      .find((item) => item.categoryId === market.id);
    expect(adjustedFood).toMatchObject({ budgetCents: 100_000, monthCents: 100_000 });

    const removed = await call(signed.app, `${API}/finance/budgets/${month}/${market.id}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { amountCents: null },
    });
    expect(removed.status).toBe(200);
    const removedView = await readJson(removed);
    const removedFood = (Array.isArray(removedView.items) ? removedView.items : [])
      .map(record)
      .find((item) => item.categoryId === market.id);
    expect(removedFood).toMatchObject({ budgetCents: 80_000, monthCents: null });
  });

  it('recusa categoria de receita, mês inválido, campo calculado e categoria alheia', async () => {
    const signed = await signedIn();
    const market = await defaultCategory(signed, 'expense', 'Mercado');
    const salary = await defaultCategory(signed, 'income', 'Salário');
    const month = currentMonth();

    const incomeCategory = await call(signed.app, `${API}/finance/budgets/default/${salary.id}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { amountCents: 50_000, startMonth: month },
    });
    expect(incomeCategory.status).toBe(400);
    expect((await readError(incomeCategory)).code).toBe('validation_error');

    const invalidMonth = await call(signed.app, `${API}/finance/budgets/2026-13/${market.id}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { amountCents: 50_000 },
    });
    expect(invalidMonth.status).toBe(400);

    expect(
      (await call(signed.app, `${API}/finance/budgets/2026-13`, { cookie: signed.cookie })).status,
    ).toBe(400);
    expect(
      (await call(signed.app, `${API}/finance/budgets/13-2026`, { cookie: signed.cookie })).status,
    ).toBe(400);

    const calculated = await call(signed.app, `${API}/finance/budgets/default/${market.id}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { amountCents: 50_000, startMonth: month, spentCents: 0 },
    });
    expect(calculated.status).toBe(400);

    const calculatedMonth = await call(signed.app, `${API}/finance/budgets/${month}/${market.id}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { amountCents: 50_000, percent: 90 },
    });
    expect(calculatedMonth.status).toBe(400);

    const foreign = await foreignFinance();
    const defaultRoute = `/finance/budgets/default/${foreign.categoryId}`;
    const fromDefault = await call(signed.app, `${API}${defaultRoute}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { amountCents: 10_000, startMonth: month },
    });
    expect([defaultRoute, fromDefault.status]).toEqual([defaultRoute, 404]);
    expect((await readError(fromDefault)).code).toBe('not_found');

    const monthRoute = `/finance/budgets/${month}/${foreign.categoryId}`;
    const fromMonth = await call(signed.app, `${API}${monthRoute}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { amountCents: 10_000 },
    });
    expect([monthRoute, fromMonth.status]).toEqual([monthRoute, 404]);
    expect((await readError(fromMonth)).code).toBe('not_found');
  });

  it('avisa no sino uma vez ao cruzar 80 % e outra ao cruzar 100 % (I10)', async () => {
    const signed = await signedIn();
    const account = await createAccount(signed);
    const accountId = text(account.id);
    const market = await defaultCategory(signed, 'expense', 'Mercado');
    const month = currentMonth();

    const defined = await call(signed.app, `${API}/finance/budgets/default/${market.id}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { amountCents: 100_000, startMonth: month },
    });
    expect(defined.status).toBe(200);

    async function notifications(): Promise<Record<string, unknown>[]> {
      return readItems(
        await call(signed.app, `${API}/notifications?limit=50`, { cookie: signed.cookie }),
      );
    }

    expect(await notifications()).toHaveLength(0);

    // 85 % do orçamento: um aviso de 80 %.
    await createTransaction(signed, {
      kind: 'expense',
      day: today(),
      amountCents: 85_000,
      accountId,
      categoryId: market.id,
      description: 'Compra grande',
      status: 'cleared',
    });
    const first = await notifications();
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ title: 'Orçamento de Mercado: 80%' });

    // 90 %: o mesmo limiar não repete o aviso.
    await createTransaction(signed, {
      kind: 'expense',
      day: today(),
      amountCents: 5_000,
      accountId,
      categoryId: market.id,
      description: 'Compra pequena',
      status: 'cleared',
    });
    expect(await notifications()).toHaveLength(1);

    // 105 %: agora entra o aviso de 100 %.
    await createTransaction(signed, {
      kind: 'expense',
      day: today(),
      amountCents: 15_000,
      accountId,
      categoryId: market.id,
      description: 'Estourou',
      status: 'cleared',
    });
    const all = await notifications();
    expect(all).toHaveLength(2);
    expect(all.map((item) => text(item.title)).sort()).toEqual([
      'Orçamento de Mercado: 100%',
      'Orçamento de Mercado: 80%',
    ]);
  });
});

describe('painéis e visão geral', () => {
  it('serve os seis painéis e a visão geral em uma chamada', async () => {
    const signed = await signedIn();
    const account = await createAccount(signed, { openingBalanceCents: 500_000 });
    const accountId = text(account.id);
    const wallet = await createAccount(signed, { name: 'Carteira', kind: 'cash' });
    const card = await createAccount(signed, {
      name: 'Visa',
      kind: 'credit_card',
      closingDay: 3,
      dueDay: 10,
      creditLimitCents: 500_000,
    });
    const market = await defaultCategory(signed, 'expense', 'Mercado');
    const salary = await defaultCategory(signed, 'income', 'Salário');
    const month = currentMonth();

    await createTransaction(signed, {
      kind: 'income',
      day: today(),
      amountCents: 400_000,
      accountId,
      categoryId: salary.id,
      description: 'Salário do mês',
      status: 'cleared',
    });
    await createTransaction(signed, {
      kind: 'expense',
      day: today(),
      amountCents: 45_900,
      accountId,
      categoryId: market.id,
      description: 'Mercado do mês',
      status: 'cleared',
    });
    // Previsto, sem mexer no saldo: entra na projeção e no fluxo de caixa (2.8).
    await createTransaction(signed, {
      kind: 'expense',
      day: today(),
      amountCents: 10_000,
      accountId,
      categoryId: market.id,
      description: 'Conta de luz',
      status: 'planned',
    });
    await createTransaction(signed, {
      kind: 'transfer',
      day: today(),
      amountCents: 20_000,
      accountId,
      transferAccountId: text(wallet.id),
      description: 'Para a carteira',
      status: 'cleared',
    });
    // A compra do cartão cai na fatura do mês seguinte (explícito): o mês do painel é o da
    // fatura, nunca o do dia da compra (2.4 e 2.6).
    await createTransaction(signed, {
      kind: 'expense',
      day: today(),
      amountCents: 30_000,
      accountId: text(card.id),
      categoryId: market.id,
      description: 'Compra no cartão',
      status: 'cleared',
      statementMonth: monthOffset(month, 1),
    });

    const categories = await call(signed.app, `${API}/finance/reports/categories?month=${month}`, {
      cookie: signed.cookie,
    });
    expect(categories.status).toBe(200);
    const categoriesReport = await readJson(categories);
    expect(categoriesReport).toMatchObject({ month, totalCents: 45_900 });
    const [top] = (Array.isArray(categoriesReport.items) ? categoriesReport.items : []).map(record);
    expect(top).toMatchObject({ categoryName: 'Alimentação', totalCents: 45_900, percent: 100 });

    const incomeExpense = await call(
      signed.app,
      `${API}/finance/reports/income-expense?months=12`,
      { cookie: signed.cookie },
    );
    expect(incomeExpense.status).toBe(200);
    const points = await readItems(incomeExpense);
    expect(points).toHaveLength(12);
    const last = record(points[points.length - 1]);
    expect(last).toMatchObject({ month, incomeCents: 400_000, expenseCents: 45_900 });

    const netWorth = await call(
      signed.app,
      `${API}/finance/reports/net-worth?from=${monthOffset(month, -2)}&to=${month}`,
      { cookie: signed.cookie },
    );
    expect(netWorth.status).toBe(200);
    const netWorthItems = await readItems(netWorth);
    expect(netWorthItems).toHaveLength(3);
    expect(record(netWorthItems[netWorthItems.length - 1]).month).toBe(month);

    const projection = await call(
      signed.app,
      `${API}/finance/reports/month-projection?month=${month}`,
      { cookie: signed.cookie },
    );
    expect(projection.status).toBe(200);
    expect(await readJson(projection)).toMatchObject({
      month,
      today: today(),
      incomeCents: 400_000,
      expenseCents: 45_900,
      plannedExpenseCents: 10_000,
    });

    const topExpenses = await call(
      signed.app,
      `${API}/finance/reports/top-expenses?from=${monthOffset(month, 0)}-01&to=${daysFromToday(
        10,
      )}&limit=10`,
      { cookie: signed.cookie },
    );
    expect(topExpenses.status).toBe(200);
    const topReport = await readJson(topExpenses);
    expect(topReport).toMatchObject({ from: `${month}-01` });
    const topItems = Array.isArray(topReport.items) ? topReport.items.map(record) : [];
    expect(topItems).toHaveLength(2);
    expect(topItems[0]).toMatchObject({ description: 'Mercado do mês', amountCents: 45_900 });

    const cashFlow = await call(
      signed.app,
      `${API}/finance/reports/cash-flow?from=${today()}&to=${daysFromToday(30)}`,
      { cookie: signed.cookie },
    );
    expect(cashFlow.status).toBe(200);
    const flow = await readJson(cashFlow);
    expect(flow).toMatchObject({ from: today(), to: daysFromToday(30) });
    const flowItems = Array.isArray(flow.items) ? flow.items.map(record) : [];
    expect(flowItems).toHaveLength(31);
    // O previsto entra no dia dele.
    const billDay = flowItems.find((item) => item.day === today());
    expect(billDay).toMatchObject({ outflowCents: 10_000 });

    // Sem janela, o padrão é hoje + 89 dias (90 dias no total).
    const defaultFlow = await call(signed.app, `${API}/finance/reports/cash-flow`, {
      cookie: signed.cookie,
    });
    expect(defaultFlow.status).toBe(200);
    const defaultFlowBody = await readJson(defaultFlow);
    expect(Array.isArray(defaultFlowBody.items) ? defaultFlowBody.items.length : 0).toBe(90);

    const overviewResponse = await call(signed.app, `${API}/finance/overview?month=${month}`, {
      cookie: signed.cookie,
    });
    expect(overviewResponse.status).toBe(200);
    const overview = await readJson(overviewResponse);
    expect(overview).toMatchObject({
      today: today(),
      month,
      incomeCents: 400_000,
      expenseCents: 45_900,
    });
    // Caixa: 500 000 + 400 000 - 45 900 - 20 000 + 20 000 (carteira) = 854 100; cartão -30 000.
    expect(overview.netWorthCents).toBe(824_100);
    expect(Array.isArray(overview.accounts) ? overview.accounts.length : 0).toBe(3);
    const bills = Array.isArray(overview.upcomingBills) ? overview.upcomingBills.map(record) : [];
    expect(bills).toContainEqual(expect.objectContaining({ description: 'Conta de luz' }));
    const statements = Array.isArray(overview.statements) ? overview.statements.map(record) : [];
    expect(statements).toHaveLength(2);
    expect(statements[1]).toMatchObject({
      month: monthOffset(month, 1),
      accountName: 'Visa',
      totalCents: 30_000,
    });
  });

  it('entrega agregados acima do teto por valor que o cliente consegue ler (SEG-5-03)', async () => {
    const signed = await signedIn();
    const account = await createAccount(signed);
    const accountId = text(account.id);
    const market = await defaultCategory(signed, 'expense', 'Mercado');
    const salary = await defaultCategory(signed, 'income', 'Salário');
    const month = currentMonth();

    // Duas parcelas do teto por valor em cada lado: a soma passa de R$ 999.999.999,99 e
    // continua sendo um inteiro seguro (2.1). Antes da correção, o servidor respondia 200 e o
    // schema do cliente recusava o corpo inteiro da lista, da visão geral e dos painéis.
    for (let index = 0; index < 2; index += 1) {
      await createTransaction(signed, {
        kind: 'income',
        day: today(),
        amountCents: MONEY_MAX_CENTS,
        accountId,
        categoryId: salary.id,
        description: 'Receita máxima',
        status: 'cleared',
      });
      await createTransaction(signed, {
        kind: 'expense',
        day: today(),
        amountCents: MONEY_MAX_CENTS,
        accountId,
        categoryId: market.id,
        description: 'Despesa máxima',
        status: 'cleared',
      });
    }

    const budget = await call(signed.app, `${API}/finance/budgets/default/${market.id}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { amountCents: 100_000, startMonth: month },
    });
    expect(budget.status).toBe(200);

    const accounts = await call(signed.app, `${API}/finance/accounts`, { cookie: signed.cookie });
    expect(accounts.status).toBe(200);
    const accountsBody = await readJson(accounts);
    const parsedAccounts = financeAccountListSchema.safeParse(accountsBody);
    expect(parsedAccounts.success).toBe(true);
    const own = (Array.isArray(accountsBody.items) ? accountsBody.items : [])
      .map(record)
      .find((item) => item.id === accountId);
    expect(own?.balanceCents).toBe(0);

    const overview = await call(signed.app, `${API}/finance/overview?month=${month}`, {
      cookie: signed.cookie,
    });
    expect(overview.status).toBe(200);
    const overviewBody = await readJson(overview);
    const parsedOverview = financeOverviewSchema.safeParse(overviewBody);
    expect(parsedOverview.success).toBe(true);
    if (parsedOverview.success) {
      expect(parsedOverview.data.incomeCents).toBeGreaterThan(MONEY_MAX_CENTS);
      expect(parsedOverview.data.expenseCents).toBeGreaterThan(MONEY_MAX_CENTS);
    }

    const budgetMonth = await call(signed.app, `${API}/finance/budgets/${month}`, {
      cookie: signed.cookie,
    });
    expect(budgetMonth.status).toBe(200);
    const budgetBody = await readJson(budgetMonth);
    const parsedBudget = financeBudgetMonthSchema.safeParse(budgetBody);
    expect(parsedBudget.success).toBe(true);
    if (parsedBudget.success) {
      expect(parsedBudget.data.totalSpentCents).toBeGreaterThan(MONEY_MAX_CENTS);
    }

    const categories = await call(signed.app, `${API}/finance/reports/categories?month=${month}`, {
      cookie: signed.cookie,
    });
    expect(categories.status).toBe(200);
    const categoriesBody = await readJson(categories);
    const parsedCategories = financeCategoriesReportSchema.safeParse(categoriesBody);
    expect(parsedCategories.success).toBe(true);
    if (parsedCategories.success) {
      expect(parsedCategories.data.totalCents).toBeGreaterThan(MONEY_MAX_CENTS);
    }
  });

  it('recusa janela acima do teto e mês inválido nos painéis', async () => {
    const signed = await signedIn();
    const month = currentMonth();

    // Patrimônio: no máximo 60 meses (6.4).
    const wideNetWorth = await call(
      signed.app,
      `${API}/finance/reports/net-worth?from=${monthOffset(month, -60)}&to=${month}`,
      { cookie: signed.cookie },
    );
    expect(wideNetWorth.status).toBe(400);
    expect((await readError(wideNetWorth)).code).toBe('validation_error');

    // Fluxo de caixa: no máximo 365 dias, contando as duas pontas.
    const wideFlow = await call(
      signed.app,
      `${API}/finance/reports/cash-flow?from=${today()}&to=${daysFromToday(365)}`,
      { cookie: signed.cookie },
    );
    expect(wideFlow.status).toBe(400);
    expect((await readError(wideFlow)).code).toBe('validation_error');

    const invertedFlow = await call(
      signed.app,
      `${API}/finance/reports/cash-flow?from=${today()}&to=${daysFromToday(-1)}`,
      { cookie: signed.cookie },
    );
    expect(invertedFlow.status).toBe(400);

    for (const route of [
      '/finance/reports/categories?month=2026-13',
      '/finance/reports/month-projection?month=13-2026',
      '/finance/overview?month=2026-00',
    ]) {
      const response = await call(signed.app, `${API}${route}`, { cookie: signed.cookie });
      expect([route, response.status]).toEqual([route, 400]);
    }
  });
});

describe('I3: meta financeira acompanha o lançamento na conta ligada', () => {
  it('o progresso muda quando entra um lançamento na conta da meta', async () => {
    const signed = await signedIn();
    const savings = await createAccount(signed, {
      name: 'Poupança',
      kind: 'savings',
      openingBalanceCents: 100_000,
      openingDay: daysFromToday(-30),
    });
    const savingsId = text(savings.id);
    const salary = await defaultCategory(signed, 'income', 'Salário');

    const created = await call(signed.app, `${API}/goals`, {
      cookie: signed.cookie,
      json: {
        title: 'Reserva de emergência',
        kind: 'numeric',
        unit: 'R$',
        startValue: 0,
        targetValue: 2_000,
        source: 'finance',
        financeMetric: 'balance',
        financeAccountIds: [savingsId],
      },
    });
    expect(created.status).toBe(201);
    const goal = await readJson(created);
    const goalId = text(goal.id);
    expect(goal).toMatchObject({ source: 'finance', financeMetric: 'balance' });
    expect(record(goal.progress)).toMatchObject({ currentValue: 1_000, percent: 50 });

    // Lançamento pela rota de lançamentos, na conta ligada: o saldo sobe e a meta também.
    await createTransaction(signed, {
      kind: 'income',
      day: today(),
      amountCents: 50_000,
      accountId: savingsId,
      categoryId: salary.id,
      description: 'Depósito na reserva',
      status: 'cleared',
    });

    const after = await call(signed.app, `${API}/goals/${goalId}`, { cookie: signed.cookie });
    expect(after.status).toBe(200);
    const updated = await readJson(after);
    expect(record(updated.progress)).toMatchObject({ currentValue: 1_500, percent: 75 });
  });
});
