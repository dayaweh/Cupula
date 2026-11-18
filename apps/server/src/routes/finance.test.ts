import { afterEach, describe, expect, it } from 'vitest';
import { formatDay } from '@cupula/domain';
import { MONEY_MAX_CENTS } from '@cupula/contracts';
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
 * Testes HTTP de Finanças — contas, categorias, lançamentos e cartão (contrato da fase 5,
 * seções 2.3, 2.4, 4.2, 4.3, 5 e 6).
 *
 * Cobre o caminho feliz de cada rota e o que só a rota prova em 6.6: centavos fracionário,
 * zero, negativo e acima do teto recusados, dia inexistente, campo calculado na entrada,
 * transferência para a mesma conta, referência de outro usuário (conta, destino, categoria,
 * tag e nota) respondendo 404 em toda rota com id, 409 de revisão, de teto e de pagamento
 * acima do que falta na fatura, exportação CSV com a fórmula neutralizada e os cabeçalhos
 * certos, e nenhum valor ou descrição em log.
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

function monthOffset(month: string, delta: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + delta;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(
    2,
    '0',
  )}`;
}

function currentMonth(): string {
  return today().slice(0, 7);
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}

function numeric(value: unknown): number {
  if (typeof value !== 'number') {
    throw new Error('Esperava um número.');
  }
  return value;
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

interface AccountBody {
  readonly [key: string]: unknown;
}

async function createAccount(
  signed: Signed,
  body: AccountBody = {},
): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/finance/accounts`, {
    cookie: signed.cookie,
    json: {
      name: 'Nubank',
      kind: 'checking',
      openingBalanceCents: 200_000,
      openingDay: '2026-01-01',
      color: '#7f94a8',
      ...body,
    },
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

async function createTransaction(
  signed: Signed,
  body: AccountBody = {},
): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/finance/transactions`, {
    cookie: signed.cookie,
    json: body,
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

interface ForeignFinance {
  readonly accountId: string;
  readonly walletId: string;
  readonly cardId: string;
  readonly categoryId: string;
  readonly tagId: string;
  readonly transactionId: string;
  readonly pageId: string;
}

/**
 * Contas, categoria, tag e lançamento de outro usuário, no padrão de `goals.test.ts`: outro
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
    openingDay: '2026-01-01',
    color: '#7f94a8',
  });
  const wallet = services.financeAccounts.create(ctx, {
    name: 'Carteira de outra pessoa',
    kind: 'cash',
    openingBalanceCents: 0,
    openingDay: '2026-01-01',
    color: '#b8a172',
  });
  const card = services.financeAccounts.create(ctx, {
    name: 'Cartão de outra pessoa',
    kind: 'credit_card',
    openingBalanceCents: 0,
    openingDay: '2026-01-01',
    closingDay: 3,
    dueDay: 10,
    color: '#8f9eb0',
  });
  const [category] = services.financeCategories
    .list(ctx)
    .items.filter((item) => item.kind === 'expense');
  if (category === undefined) {
    throw new Error('Esperava uma categoria no outro cofre.');
  }
  const tag = services.tags.create(ctx, { name: 'Etiqueta de outra pessoa' });
  const page = services.pages.create(ctx, { title: 'Nota de outra pessoa' });
  const transaction = services.financeTransactions.create(ctx, {
    kind: 'expense',
    day: today(),
    amountCents: 1_000,
    accountId: account.id,
    categoryId: category.id,
    description: 'Lançamento de outra pessoa',
  });
  other.vault.close();
  return {
    accountId: account.id,
    walletId: wallet.id,
    cardId: card.id,
    categoryId: category.id,
    tagId: tag.id,
    transactionId: transaction.id,
    pageId: page.id,
  };
}

describe('contas', () => {
  it('cria, lê com saldo, altera com revisão, arquiva, reordena e exclui', async () => {
    const signed = await signedIn();
    expect(
      await readItems(await call(signed.app, `${API}/finance/accounts`, { cookie: signed.cookie })),
    ).toHaveLength(0);

    const created = await createAccount(signed);
    const id = text(created.id);
    expect(created).toMatchObject({
      name: 'Nubank',
      kind: 'checking',
      openingBalanceCents: 200_000,
      balanceCents: 200_000,
      debtCents: null,
      availableCents: null,
      archivedAt: null,
      revision: 1,
    });

    const detail = await call(signed.app, `${API}/finance/accounts/${id}`, {
      cookie: signed.cookie,
    });
    expect(await readJson(detail)).toMatchObject({ id, balanceCents: 200_000 });

    const updated = await call(signed.app, `${API}/finance/accounts/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, name: 'Nubank principal' },
    });
    expect(updated.status).toBe(200);
    expect(await readJson(updated)).toMatchObject({ name: 'Nubank principal', revision: 2 });

    const stale = await call(signed.app, `${API}/finance/accounts/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, name: 'Outra' },
    });
    expect(stale.status).toBe(409);
    const conflict = await readError(stale);
    expect(conflict.code).toBe('conflict');
    expect(conflict.details).toMatchObject({ currentRevision: 2 });

    const archived = await call(signed.app, `${API}/finance/accounts/${id}/archive`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect(archived.status).toBe(200);
    expect(numeric((await readJson(archived)).archivedAt)).toBeGreaterThan(0);
    expect(
      await readItems(await call(signed.app, `${API}/finance/accounts`, { cookie: signed.cookie })),
    ).toHaveLength(0);
    expect(
      await readItems(
        await call(signed.app, `${API}/finance/accounts?archived=true`, { cookie: signed.cookie }),
      ),
    ).toHaveLength(1);

    const unarchived = await call(signed.app, `${API}/finance/accounts/${id}/unarchive`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect(await readJson(unarchived)).toMatchObject({ archivedAt: null });

    const [first] = await readItems(
      await call(signed.app, `${API}/finance/accounts`, { cookie: signed.cookie }),
    );
    const wallet = await createAccount(signed, {
      name: 'Carteira',
      kind: 'cash',
      openingBalanceCents: 0,
    });
    expect(first).toMatchObject({ id });
    const walletId = text(wallet.id);

    const reordered = await call(signed.app, `${API}/finance/accounts/order`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { ids: [walletId, id] },
    });
    expect(reordered.status).toBe(200);
    expect((await readItems(reordered)).map((item) => text(item.id))).toEqual([walletId, id]);

    const deleted = await call(signed.app, `${API}/finance/accounts/${walletId}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(deleted.status).toBe(200);
    expect(await readJson(deleted)).toEqual({ ok: true });
    expect(
      await readItems(await call(signed.app, `${API}/finance/accounts`, { cookie: signed.cookie })),
    ).toHaveLength(1);
  });

  it('ajusta o saldo do dia por lançamento de ajuste e recusa excluir conta com lançamento', async () => {
    const signed = await signedIn();
    const account = await createAccount(signed);
    const id = text(account.id);

    const adjusted = await call(signed.app, `${API}/finance/accounts/${id}/adjust`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { day: today(), targetBalanceCents: 150_000 },
    });
    expect(adjusted.status).toBe(200);
    expect(await readJson(adjusted)).toMatchObject({ balanceCents: 150_000 });

    const blocked = await call(signed.app, `${API}/finance/accounts/${id}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(blocked.status).toBe(409);
    expect((await readError(blocked)).code).toBe('conflict');
  });

  it('recusa o teto de 50 contas com 409', async () => {
    const signed = await signedIn();
    for (let index = 0; index < 50; index += 1) {
      await createAccount(signed, { name: `Conta ${String(index)}`, openingBalanceCents: 0 });
    }
    const response = await call(signed.app, `${API}/finance/accounts`, {
      cookie: signed.cookie,
      json: {
        name: 'Além do teto',
        kind: 'checking',
        openingBalanceCents: 0,
        openingDay: '2026-01-01',
        color: '#7f94a8',
      },
    });
    expect(response.status).toBe(409);
    expect((await readError(response)).code).toBe('conflict');
  });
});

describe('categorias', () => {
  it('lista a árvore padrão, cria subcategoria, altera, reordena e exclui com moveTo', async () => {
    const signed = await signedIn();
    const tree = await readItems(
      await call(signed.app, `${API}/finance/categories`, { cookie: signed.cookie }),
    );
    const food = record(tree.find((item) => item.name === 'Alimentação'));
    const foodId = text(food.id);
    const children = Array.isArray(food.children) ? food.children.map(record) : [];
    expect(children.map((child) => text(child.name))).toEqual(['Mercado', 'Restaurante']);

    const created = await call(signed.app, `${API}/finance/categories`, {
      cookie: signed.cookie,
      json: { name: 'Padaria', kind: 'expense', parentId: foodId, color: '#b8a172' },
    });
    expect(created.status).toBe(201);
    const child = await readJson(created);
    expect(child).toMatchObject({
      name: 'Padaria',
      parentId: foodId,
      kind: 'expense',
      children: [],
    });
    const childId = text(child.id);

    const renamed = await call(signed.app, `${API}/finance/categories/${childId}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { name: 'Panificadora' },
    });
    expect(await readJson(renamed)).toMatchObject({ name: 'Panificadora' });

    // Um nível só: subcategoria de subcategoria é recusada.
    const deep = await call(signed.app, `${API}/finance/categories`, {
      cookie: signed.cookie,
      json: { name: 'Fundo demais', kind: 'expense', parentId: childId, color: '#b8a172' },
    });
    expect(deep.status).toBe(400);

    const reordered = await call(signed.app, `${API}/finance/categories/order`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { ids: [childId, foodId] },
    });
    expect(reordered.status).toBe(200);
    const [top] = await readItems(reordered);
    const topChildren = Array.isArray(top?.children) ? top.children.map(record) : [];
    expect(text(top?.id)).toBe(foodId);
    expect(topChildren.map((item) => text(item.name))).toEqual([
      'Panificadora',
      'Mercado',
      'Restaurante',
    ]);

    // Categoria com subcategorias só sai depois delas.
    const parentBlocked = await call(signed.app, `${API}/finance/categories/${foodId}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(parentBlocked.status).toBe(409);

    const other = await defaultCategory(signed, 'expense', 'Outros');
    const account = await createAccount(signed, { openingBalanceCents: 0 });
    await createTransaction(signed, {
      kind: 'expense',
      day: today(),
      amountCents: 1_500,
      accountId: text(account.id),
      categoryId: childId,
      description: 'Pão',
    });

    const used = await call(signed.app, `${API}/finance/categories/${childId}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(used.status).toBe(409);
    expect((await readError(used)).code).toBe('conflict');

    const moved = await call(
      signed.app,
      `${API}/finance/categories/${childId}?moveTo=${other.id}`,
      { method: 'DELETE', cookie: signed.cookie },
    );
    expect(moved.status).toBe(200);
    expect(await readJson(moved)).toEqual({ ok: true });
  });
});

describe('lançamentos', () => {
  it('cria, lê, filtra, altera, efetiva e exclui', async () => {
    const signed = await signedIn();
    const account = await createAccount(signed, { openingBalanceCents: 0 });
    const accountId = text(account.id);
    const wallet = await createAccount(signed, {
      name: 'Carteira',
      kind: 'cash',
      openingBalanceCents: 0,
    });
    const walletId = text(wallet.id);
    const market = await defaultCategory(signed, 'expense', 'Mercado');
    const salary = await defaultCategory(signed, 'income', 'Salário');

    const expense = await createTransaction(signed, {
      kind: 'expense',
      day: today(),
      amountCents: 4_590,
      accountId,
      categoryId: market.id,
      description: 'Mercado da semana',
      paymentMethod: 'pix',
      status: 'cleared',
    });
    const expenseId = text(expense.id);
    expect(expense).toMatchObject({
      kind: 'expense',
      amountCents: 4_590,
      status: 'cleared',
      statementMonth: null,
      revision: 1,
      tagIds: [],
      attachmentCount: 0,
    });

    await createTransaction(signed, {
      kind: 'income',
      day: today(),
      amountCents: 500_000,
      accountId,
      categoryId: salary.id,
      description: 'Salário do mês',
    });

    const window = `from=${daysFromToday(-2)}&to=${today()}`;
    const list = await call(signed.app, `${API}/finance/transactions?${window}`, {
      cookie: signed.cookie,
    });
    const listBody = await readJson(list);
    expect(Array.isArray(listBody.items) ? listBody.items.length : 0).toBe(2);
    // Totais do filtro inteiro, calculados no SQL (7.1).
    expect(listBody).toMatchObject({
      totals: { incomeCents: 500_000, expenseCents: 4_590, netCents: 495_410 },
    });

    const filtered = await call(
      signed.app,
      `${API}/finance/transactions?${window}&q=semana&categoryId=${market.id}`,
      { cookie: signed.cookie },
    );
    expect(await readItems(filtered)).toHaveLength(1);

    const detail = await call(signed.app, `${API}/finance/transactions/${expenseId}`, {
      cookie: signed.cookie,
    });
    expect(await readJson(detail)).toMatchObject({
      id: expenseId,
      description: 'Mercado da semana',
    });

    const updated = await call(signed.app, `${API}/finance/transactions/${expenseId}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, description: 'Mercado e padaria' },
    });
    expect(updated.status).toBe(200);
    expect(await readJson(updated)).toMatchObject({
      description: 'Mercado e padaria',
      revision: 2,
    });

    const stale = await call(signed.app, `${API}/finance/transactions/${expenseId}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, description: 'Outra' },
    });
    expect(stale.status).toBe(409);

    // Previsto no futuro e depois efetivado com valor novo.
    const planned = await createTransaction(signed, {
      kind: 'expense',
      day: daysFromToday(5),
      amountCents: 10_000,
      accountId,
      categoryId: market.id,
      description: 'Conta de luz',
    });
    expect(planned).toMatchObject({ status: 'planned' });
    const cleared = await call(
      signed.app,
      `${API}/finance/transactions/${text(planned.id)}/clear`,
      {
        method: 'POST',
        cookie: signed.cookie,
        json: { amountCents: 9_870 },
      },
    );
    expect(cleared.status).toBe(200);
    expect(await readJson(cleared)).toMatchObject({ status: 'cleared', amountCents: 9_870 });

    // Transferência é uma linha só e aparece nas duas pontas do filtro de conta.
    const transfer = await createTransaction(signed, {
      kind: 'transfer',
      day: today(),
      amountCents: 10_000,
      accountId,
      transferAccountId: walletId,
      description: 'Para a carteira',
    });
    expect(transfer).toMatchObject({ kind: 'transfer', categoryId: null });
    const onWallet = await call(
      signed.app,
      `${API}/finance/transactions?${window}&accountId=${walletId}`,
      {
        cookie: signed.cookie,
      },
    );
    expect((await readItems(onWallet)).map((item) => text(item.id))).toContain(text(transfer.id));

    const deleted = await call(signed.app, `${API}/finance/transactions/${expenseId}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(deleted.status).toBe(200);
    expect(await readJson(deleted)).toEqual({ ok: true });
  });

  it('exporta CSV com cabeçalhos de download e fórmula neutralizada', async () => {
    const signed = await signedIn();
    const account = await createAccount(signed, { name: 'Nubank', openingBalanceCents: 0 });
    const market = await defaultCategory(signed, 'expense', 'Mercado');
    await createTransaction(signed, {
      kind: 'expense',
      day: today(),
      amountCents: 123_456,
      accountId: text(account.id),
      categoryId: market.id,
      description: '=HYPERLINK("x")',
      note: 'nota',
    });
    await createTransaction(signed, {
      kind: 'income',
      day: today(),
      amountCents: 1_000,
      accountId: text(account.id),
      categoryId: (await defaultCategory(signed, 'income', 'Salário')).id,
      description: 'Receita comum',
    });

    const response = await call(
      signed.app,
      `${API}/finance/transactions/export.csv?from=${daysFromToday(-2)}&to=${today()}`,
      { cookie: signed.cookie },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(response.headers.get('content-disposition')).toMatch(
      /^attachment; filename="lancamentos-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');

    const bytes = new Uint8Array(await response.clone().arrayBuffer());
    // UTF-8 com BOM (a decodificação de `text()` descarta o BOM; os bytes não).
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const body = await response.text();
    expect(body.startsWith('Data;Descrição;Categoria;Conta;Tipo;Valor;Situação;Nota\r\n')).toBe(
      true,
    );
    // A célula do usuário sai com o apóstrofo e as aspas do RFC 4180.
    expect(body).toContain(`"'=HYPERLINK(""x"")"`);
    expect(body).not.toContain(';=HYPERLINK');
    expect(body).not.toContain('\r\n=HYPERLINK');
    expect(body).toContain('Receita comum');
    expect(body).toContain('-1.234,56');
    expect(body).toContain('10,00');
  });
});

describe('cartão de crédito', () => {
  it('gera as parcelas, lista as faturas, mostra a fatura e paga', async () => {
    const signed = await signedIn();
    const card = await createAccount(signed, {
      name: 'Visa',
      kind: 'credit_card',
      openingBalanceCents: 0,
      closingDay: 3,
      dueDay: 10,
      creditLimitCents: 500_000,
    });
    const cardId = text(card.id);
    expect(card).toMatchObject({ debtCents: 0, availableCents: 500_000 });
    const bank = await createAccount(signed, { openingBalanceCents: 500_000 });
    const market = await defaultCategory(signed, 'expense', 'Mercado');

    const purchase = await createTransaction(signed, {
      kind: 'expense',
      day: today(),
      amountCents: 60_000,
      accountId: cardId,
      categoryId: market.id,
      description: 'Compra parcelada',
      installmentCount: 3,
    });
    const firstMonth = text(purchase.statementMonth);
    expect(purchase).toMatchObject({ installmentIndex: 1, installmentCount: 3, status: 'cleared' });

    const months = [firstMonth, monthOffset(firstMonth, 1), monthOffset(firstMonth, 2)];
    const list = await call(
      signed.app,
      `${API}/finance/cards/${cardId}/statements?from=${months[0] ?? firstMonth}&to=${
        months[2] ?? firstMonth
      }`,
      { cookie: signed.cookie },
    );
    expect(list.status).toBe(200);
    const statements = await readItems(list);
    expect(statements).toHaveLength(3);
    for (const statement of statements) {
      expect(numeric(statement.totalCents)).toBe(20_000);
      expect(text(statement.closingDate)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(text(statement.dueDate)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }

    const detail = await call(
      signed.app,
      `${API}/finance/cards/${cardId}/statements/${firstMonth}`,
      { cookie: signed.cookie },
    );
    expect(detail.status).toBe(200);
    const statement = await readJson(detail);
    expect(statement).toMatchObject({ month: firstMonth, totalCents: 20_000, paidCents: 0 });
    const items = Array.isArray(statement.items) ? statement.items.map(record) : [];
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      installmentIndex: 1,
      installmentCount: 3,
      amountCents: 20_000,
    });

    const paid = await call(
      signed.app,
      `${API}/finance/cards/${cardId}/statements/${firstMonth}/pay`,
      {
        method: 'POST',
        cookie: signed.cookie,
        json: { fromAccountId: text(bank.id), amountCents: 20_000, day: today() },
      },
    );
    expect(paid.status).toBe(200);
    const payment = await readJson(paid);
    expect(record(payment.transaction)).toMatchObject({
      kind: 'transfer',
      transferAccountId: cardId,
      statementMonth: firstMonth,
    });
    expect(record(payment.statement)).toMatchObject({
      totalCents: 20_000,
      paidCents: 20_000,
      state: 'paid',
    });

    // Dois cliques não pagam duas vezes: acima do que falta é 409 (SEG-5-05).
    const paidTwice = await call(
      signed.app,
      `${API}/finance/cards/${cardId}/statements/${firstMonth}/pay`,
      {
        method: 'POST',
        cookie: signed.cookie,
        json: { fromAccountId: text(bank.id), amountCents: 20_000, day: today() },
      },
    );
    expect(paidTwice.status).toBe(409);
    expect((await readError(paidTwice)).code).toBe('conflict');

    const tooWide = await call(
      signed.app,
      `${API}/finance/cards/${cardId}/statements?from=2020-01&to=2022-01`,
      { cookie: signed.cookie },
    );
    expect(tooWide.status).toBe(400);
  });
});

describe('6.6: entrada, referências e conflito', () => {
  it('recusa centavo fracionário, zero, negativo, acima do teto e dia inexistente', async () => {
    const signed = await signedIn();
    const account = await createAccount(signed, { openingBalanceCents: 0 });
    const accountId = text(account.id);
    const market = await defaultCategory(signed, 'expense', 'Mercado');

    const base = {
      kind: 'expense',
      day: today(),
      accountId,
      categoryId: market.id,
      description: 'Teste',
    };
    for (const amountCents of [1_000.5, 0, -100, MONEY_MAX_CENTS + 1]) {
      const response = await call(signed.app, `${API}/finance/transactions`, {
        cookie: signed.cookie,
        json: { ...base, amountCents },
      });
      expect([amountCents, response.status]).toEqual([amountCents, 400]);
      expect((await readError(response)).code).toBe('validation_error');
    }

    for (const day of ['2026-02-30', '31/12/2026', '2026-13-01']) {
      const response = await call(signed.app, `${API}/finance/transactions`, {
        cookie: signed.cookie,
        json: { ...base, amountCents: 100, day },
      });
      expect([day, response.status]).toEqual([day, 400]);
    }
  });

  it('recusa campo calculado na entrada, transferência para a mesma conta e cartão sem dia', async () => {
    const signed = await signedIn();
    const account = await createAccount(signed, { openingBalanceCents: 0 });
    const accountId = text(account.id);
    const market = await defaultCategory(signed, 'expense', 'Mercado');

    const calculatedAccount = await call(signed.app, `${API}/finance/accounts`, {
      cookie: signed.cookie,
      json: {
        name: 'Com saldo na entrada',
        kind: 'checking',
        openingBalanceCents: 0,
        openingDay: '2026-01-01',
        color: '#7f94a8',
        balanceCents: 100,
      },
    });
    expect(calculatedAccount.status).toBe(400);

    const calculatedPatch = await call(signed.app, `${API}/finance/accounts/${accountId}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, balanceCents: 100 },
    });
    expect(calculatedPatch.status).toBe(400);

    const sameAccount = await call(signed.app, `${API}/finance/transactions`, {
      cookie: signed.cookie,
      json: {
        kind: 'transfer',
        day: today(),
        amountCents: 100,
        accountId,
        transferAccountId: accountId,
        description: 'Mesma conta',
      },
    });
    expect(sameAccount.status).toBe(400);

    const cardWithoutDays = await call(signed.app, `${API}/finance/accounts`, {
      cookie: signed.cookie,
      json: {
        name: 'Cartão sem fechamento',
        kind: 'credit_card',
        openingBalanceCents: 0,
        openingDay: '2026-01-01',
        color: '#8f9eb0',
      },
    });
    expect(cardWithoutDays.status).toBe(400);

    const card = await createAccount(signed, {
      name: 'Visa',
      kind: 'credit_card',
      openingBalanceCents: 0,
      closingDay: 3,
      dueDay: 10,
    });
    const withState = await call(
      signed.app,
      `${API}/finance/cards/${text(card.id)}/statements/${currentMonth()}/pay`,
      {
        method: 'POST',
        cookie: signed.cookie,
        json: { fromAccountId: accountId, amountCents: 100, day: today(), state: 'paid' },
      },
    );
    expect(withState.status).toBe(400);

    // Ajuste com valor zero e transferência exterior sem categoria também são recusados.
    const zeroAdjust = await call(signed.app, `${API}/finance/transactions`, {
      cookie: signed.cookie,
      json: {
        kind: 'adjustment',
        day: today(),
        amountCents: 0,
        accountId,
        description: 'Zero',
      },
    });
    expect(zeroAdjust.status).toBe(400);

    const transferWithCategory = await call(signed.app, `${API}/finance/transactions`, {
      cookie: signed.cookie,
      json: {
        kind: 'transfer',
        day: today(),
        amountCents: 100,
        accountId,
        transferAccountId: MISSING_ID,
        categoryId: market.id,
        description: 'Com categoria',
      },
    });
    expect(transferWithCategory.status).toBe(400);
  });

  it('referência de outro usuário responde 404 em toda rota com id', async () => {
    const signed = await signedIn();
    const foreign = await foreignFinance();
    const account = await createAccount(signed, { openingBalanceCents: 0 });
    const accountId = text(account.id);
    const wallet = await createAccount(signed, {
      name: 'Carteira',
      kind: 'cash',
      openingBalanceCents: 0,
    });
    const market = await defaultCategory(signed, 'expense', 'Mercado');

    // Referências de outro usuário na criação: conta, conta de destino, categoria e tag.
    for (const body of [
      {
        kind: 'expense',
        day: today(),
        amountCents: 100,
        accountId: foreign.accountId,
        categoryId: market.id,
        description: 'Conta alheia',
      },
      {
        kind: 'transfer',
        day: today(),
        amountCents: 100,
        accountId,
        transferAccountId: foreign.walletId,
        description: 'Destino alheio',
      },
      {
        kind: 'expense',
        day: today(),
        amountCents: 100,
        accountId,
        categoryId: foreign.categoryId,
        description: 'Categoria alheia',
      },
      {
        kind: 'expense',
        day: today(),
        amountCents: 100,
        accountId,
        categoryId: market.id,
        description: 'Tag alheia',
        tagIds: [foreign.tagId],
      },
    ]) {
      const response = await call(signed.app, `${API}/finance/transactions`, {
        cookie: signed.cookie,
        json: body,
      });
      expect([body.description, response.status]).toEqual([body.description, 404]);
      expect((await readError(response)).code).toBe('not_found');
    }

    // Rotas com id de outro usuário: sempre 404, nunca 403.
    const cases: readonly (readonly [string, string, AccountBody | undefined])[] = [
      ['GET', `/finance/accounts/${foreign.accountId}`, undefined],
      ['PATCH', `/finance/accounts/${foreign.accountId}`, { baseRevision: 1, name: 'x' }],
      ['DELETE', `/finance/accounts/${foreign.accountId}`, undefined],
      ['POST', `/finance/accounts/${foreign.accountId}/archive`, undefined],
      ['POST', `/finance/accounts/${foreign.accountId}/unarchive`, undefined],
      [
        'POST',
        `/finance/accounts/${foreign.accountId}/adjust`,
        { day: today(), targetBalanceCents: 0 },
      ],
      ['GET', `/finance/transactions/${foreign.transactionId}`, undefined],
      [
        'PATCH',
        `/finance/transactions/${foreign.transactionId}`,
        { baseRevision: 1, description: 'x' },
      ],
      ['DELETE', `/finance/transactions/${foreign.transactionId}`, undefined],
      ['POST', `/finance/transactions/${foreign.transactionId}/clear`, {}],
      ['GET', `/finance/cards/${foreign.cardId}/statements?from=2026-01&to=2026-02`, undefined],
      ['GET', `/finance/cards/${foreign.cardId}/statements/2026-01`, undefined],
      [
        'POST',
        `/finance/cards/${foreign.cardId}/statements/2026-01/pay`,
        { fromAccountId: accountId, amountCents: 100, day: today() },
      ],
      ['PATCH', `/finance/categories/${foreign.categoryId}`, { name: 'x' }],
      ['DELETE', `/finance/categories/${foreign.categoryId}`, undefined],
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

    // A nota também é referência conferida na **edição** do lançamento (REV-5-09/SEG-5-02).
    const own = await createTransaction(signed, {
      kind: 'expense',
      day: today(),
      amountCents: 100,
      accountId,
      categoryId: market.id,
      description: 'Com nota alheia',
    });
    const foreignPage = await call(signed.app, `${API}/finance/transactions/${text(own.id)}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, pageId: foreign.pageId },
    });
    expect(foreignPage.status).toBe(404);
    expect((await readError(foreignPage)).code).toBe('not_found');

    // A ordem das contas também confere o dono da lista.
    const order = await call(signed.app, `${API}/finance/accounts/order`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { ids: [text(wallet.id), foreign.accountId] },
    });
    expect(order.status).toBe(404);

    // E a categoria de destino do `moveTo` da exclusão.
    const created = await call(signed.app, `${API}/finance/categories`, {
      cookie: signed.cookie,
      json: { name: 'Temporária', kind: 'expense', color: '#b8a172' },
    });
    const temporary = text((await readJson(created)).id);
    const moveToForeign = await call(
      signed.app,
      `${API}/finance/categories/${temporary}?moveTo=${foreign.categoryId}`,
      { method: 'DELETE', cookie: signed.cookie },
    );
    expect(moveToForeign.status).toBe(404);
  });

  it('a edição do lançamento confere a nota: 404 para inexistente e para a lixeira (SEG-5-02)', async () => {
    const signed = await signedIn();
    const grant = await signed.vault.login(PASSWORD);
    const ctx = signed.vault.ctx(grant, 'teste-rota-nota');
    const account = await createAccount(signed, { openingBalanceCents: 0 });
    const market = await defaultCategory(signed, 'expense', 'Mercado');
    const created = await createTransaction(signed, {
      kind: 'expense',
      day: today(),
      amountCents: 100,
      accountId: text(account.id),
      categoryId: market.id,
      description: 'Com nota',
    });
    const id = text(created.id);

    const page = signed.vault.services.pages.create(ctx, { title: 'Nota do lançamento' });
    const linked = await call(signed.app, `${API}/finance/transactions/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, pageId: page.id },
    });
    expect(linked.status).toBe(200);
    expect(await readJson(linked)).toMatchObject({ pageId: page.id, revision: 2 });

    // Id inexistente responde 404, nunca o 500 da chave estrangeira.
    const missing = await call(signed.app, `${API}/finance/transactions/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 2, pageId: MISSING_ID },
    });
    expect(missing.status).toBe(404);
    expect((await readError(missing)).code).toBe('not_found');

    // Nota na lixeira também é recusada.
    signed.vault.services.pages.trash(ctx, page.id);
    const trashed = await call(signed.app, `${API}/finance/transactions/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 2, pageId: page.id },
    });
    expect(trashed.status).toBe(404);
    expect((await readError(trashed)).code).toBe('not_found');
  });

  it('não registra valor nem descrição no log', async () => {
    const signed = await signedIn();
    const account = await createAccount(signed, {
      name: 'Conta-sigilosa-77',
      openingBalanceCents: 0,
    });
    const market = await defaultCategory(signed, 'expense', 'Mercado');
    await createTransaction(signed, {
      kind: 'expense',
      day: today(),
      amountCents: 987_654,
      accountId: text(account.id),
      categoryId: market.id,
      description: 'Segredo-do-usuario-99',
    });

    const all = JSON.stringify(signed.logs);
    for (const secret of ['Conta-sigilosa-77', 'Segredo-do-usuario-99', '987654']) {
      expect(all).not.toContain(secret);
    }
  });
});
