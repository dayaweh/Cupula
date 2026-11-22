import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import {
  adjustFinanceAccount,
  clearFinanceTransaction,
  createFinanceAccount,
  createFinanceTransaction,
  deleteFinanceCategory,
  financeTransactionsExportUrl,
  getCardStatement,
  getFinanceAccount,
  getFinanceBudget,
  getFinanceOverview,
  isFinanceConflict,
  listFinanceAccounts,
  listFinanceCategories,
  listFinanceSubscriptions,
  listFinanceTransactions,
  payFinanceStatement,
  setFinanceBudgetDefault,
  setFinanceBudgetMonth,
  updateFinanceAccount,
} from './finance.ts';

const DAY = '2026-11-13';
const COLOR = '#' + '7f9c84';

function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

describe('cliente de Finanças: contas', () => {
  it('lista, cria e lê a conta com saldo calculado', async () => {
    const api = new FakeApi().install();
    api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 200_000 });
    api.addFinanceAccount('Carteira', 'cash', { position: 1 });
    api.addFinanceAccount('Visa', 'credit_card', { closingDay: 3, dueDay: 10 });

    const active = await listFinanceAccounts();
    expect(active.items.map((item) => item.name)).toEqual(['Nubank', 'Carteira', 'Visa']);
    expect(active.items[0]?.balanceCents).toBe(200_000);
    expect(active.items[2]?.closingDay).toBe(3);
    expect(api.callsTo('GET', '/finance/accounts')[0]?.query.get('archived')).toBeNull();

    await listFinanceAccounts(true);
    expect(api.callsTo('GET', '/finance/accounts')[1]?.query.get('archived')).toBe('true');

    const created = await createFinanceAccount({
      name: 'Poupança',
      kind: 'savings',
      openingBalanceCents: 50_000,
      openingDay: DAY,
      color: COLOR,
    });
    expect(created.kind).toBe('savings');
    expect(created.balanceCents).toBe(50_000);
    expect(api.callsTo('POST', '/finance/accounts')[0]?.headers.get('X-Cupula-Request')).toBe('1');

    const detail = await getFinanceAccount(created.id);
    expect(detail.name).toBe('Poupança');
  });

  it('edita com baseRevision e traduz o 409 em conflito de conta', async () => {
    const api = new FakeApi().install();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const updated = await updateFinanceAccount(account.id, {
      baseRevision: 1,
      name: 'Nubank PJ',
    });
    expect(updated.name).toBe('Nubank PJ');
    expect(updated.revision).toBe(2);

    const error = await failureOf(
      updateFinanceAccount(account.id, { baseRevision: 1, name: 'Outra aba' }),
    );
    expect(isFinanceConflict(error)).toBe(true);
    if (!isFinanceConflict(error)) throw new Error('Era para ser conflito de conta.');
    expect(error.entity).toBe('finance_account');
    expect(error.entityId).toBe(account.id);
    expect(error.currentRevision).toBe(2);
    expect(api.financeAccounts[0]?.name).toBe('Nubank PJ');
  });

  it('ajusta o saldo do investimento com um lançamento de ajuste', async () => {
    const api = new FakeApi().install();
    const wallet = api.addFinanceAccount('Fundo', 'investment', { openingBalanceCents: 10_000 });

    const adjusted = await adjustFinanceAccount(wallet.id, {
      day: DAY,
      targetBalanceCents: 12_500,
    });
    expect(adjusted.balanceCents).toBe(12_500);
    expect(api.financeTransactions[0]?.kind).toBe('adjustment');
    expect(api.financeTransactions[0]?.amountCents).toBe(2_500);

    const same = await failureOf(
      adjustFinanceAccount(wallet.id, { day: DAY, targetBalanceCents: 12_500 }),
    );
    expect(same).not.toBeNull();
  });
});

describe('cliente de Finanças: lançamentos', () => {
  it('transferência muda os dois saldos e a lista pagina por cursor', async () => {
    const api = new FakeApi().install();
    const checking = api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 200_000 });
    const cash = api.addFinanceAccount('Carteira', 'cash', { position: 1 });

    await createFinanceTransaction({
      kind: 'transfer',
      day: DAY,
      amountCents: 10_000,
      accountId: checking.id,
      transferAccountId: cash.id,
      description: 'Saque',
    });

    const accounts = await listFinanceAccounts();
    expect(accounts.items.find((item) => item.id === checking.id)?.balanceCents).toBe(190_000);
    expect(accounts.items.find((item) => item.id === cash.id)?.balanceCents).toBe(10_000);

    for (let index = 0; index < 3; index += 1) {
      api.addFinanceTransaction(`Compra ${String(index)}`, {
        accountId: checking.id,
        day: '2026-11-0' + String(index + 1),
        amountCents: 1_000 + index,
      });
    }

    const first = await listFinanceTransactions({ from: '2026-11-01', to: DAY, limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toBe('2');

    const second = await listFinanceTransactions({
      from: '2026-11-01',
      to: DAY,
      limit: 2,
      cursor: '2',
    });
    expect(second.items).toHaveLength(2);
    expect(second.nextCursor).toBeNull();

    const call = api.callsTo('GET', '/finance/transactions')[0];
    expect(call?.query.get('from')).toBe('2026-11-01');
    expect(call?.query.get('limit')).toBe('2');
  });

  it('compra em 3× no cartão gera as três parcelas, cada uma na fatura certa (2.4)', async () => {
    const api = new FakeApi().install();
    const card = api.addFinanceAccount('Visa', 'credit_card', {
      closingDay: 3,
      dueDay: 10,
      creditLimitCents: 500_000,
    });
    const shopping = api.addFinanceCategory('Compras', 'expense');

    await createFinanceTransaction({
      kind: 'expense',
      day: '2026-11-05',
      amountCents: 60_000,
      accountId: card.id,
      categoryId: shopping.id,
      description: 'Notebook',
      installmentCount: 3,
    });

    const installments = api.financeTransactions;
    expect(installments).toHaveLength(3);
    expect(installments.map((item) => item.installmentIndex)).toEqual([1, 2, 3]);
    expect(installments.map((item) => item.statementMonth)).toEqual([
      '2026-12',
      '2027-01',
      '2027-02',
    ]);
    expect(installments.map((item) => item.amountCents)).toEqual([20_000, 20_000, 20_000]);
    expect(installments.every((item) => item.installmentGroupId !== null)).toBe(true);
  });

  it('a compra até o fechamento cai na fatura do mês; depois, na seguinte', async () => {
    const api = new FakeApi().install();
    const card = api.addFinanceAccount('Visa', 'credit_card', { closingDay: 3, dueDay: 10 });
    api.addFinanceTransaction('Mercado', {
      accountId: card.id,
      day: '2026-11-01',
      amountCents: 4_590,
    });
    api.addFinanceTransaction('Livraria', {
      accountId: card.id,
      day: '2026-11-05',
      amountCents: 8_000,
    });

    const current = await getCardStatement(card.id, '2026-11');
    expect(current.closingDate).toBe('2026-11-03');
    expect(current.dueDate).toBe('2026-11-10');
    expect(current.totalCents).toBe(4_590);
    expect(current.items.map((item) => item.description)).toEqual(['Mercado']);

    const next = await getCardStatement(card.id, '2026-12');
    expect(next.totalCents).toBe(8_000);
    expect(api.callsTo('GET', `/finance/cards/${card.id}/statements/2026-12`)).toHaveLength(1);
  });

  it('pagar parte da fatura vencida mantém o estado vencido e muda o saldo (2.4)', async () => {
    const api = new FakeApi().install();
    const checking = api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 100_000 });
    const card = api.addFinanceAccount('Visa', 'credit_card', { closingDay: 3, dueDay: 10 });
    api.addFinanceTransaction('Mercado', {
      accountId: card.id,
      day: '2026-11-01',
      amountCents: 10_000,
    });

    const paid = await payFinanceStatement(card.id, '2026-11', {
      fromAccountId: checking.id,
      amountCents: 4_000,
      day: DAY,
    });
    expect(paid.transaction.kind).toBe('transfer');
    expect(paid.transaction.statementMonth).toBe('2026-11');
    expect(paid.statement.paidCents).toBe(4_000);
    expect(paid.statement.state).toBe('overdue');

    const accounts = await listFinanceAccounts();
    expect(accounts.items.find((item) => item.id === checking.id)?.balanceCents).toBe(96_000);
    expect(accounts.items.find((item) => item.id === card.id)?.debtCents).toBe(6_000);
  });

  it('efetivar o previsto com valor corrigido tira do fluxo e põe no saldo (2.3)', async () => {
    const api = new FakeApi().install();
    const account = api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 10_000 });
    const planned = api.addFinanceTransaction('Luz', {
      accountId: account.id,
      status: 'planned',
      amountCents: 8_000,
    });

    expect((await listFinanceAccounts()).items[0]?.balanceCents).toBe(10_000);
    const cleared = await clearFinanceTransaction(planned.id, { amountCents: 8_500 });
    expect(cleared.status).toBe('cleared');
    expect(cleared.amountCents).toBe(8_500);
    expect((await listFinanceAccounts()).items[0]?.balanceCents).toBe(1_500);
  });

  it('monta a URL da exportação com os mesmos filtros da lista (2.9)', () => {
    const url = financeTransactionsExportUrl({
      from: '2026-11-01',
      to: DAY,
      accountId: 'a1',
      kind: 'expense',
      q: 'mercado',
    });
    expect(url.startsWith('/api/v1/finance/transactions/export.csv?')).toBe(true);
    const params = new URLSearchParams(url.split('?')[1]);
    expect(params.get('from')).toBe('2026-11-01');
    expect(params.get('to')).toBe(DAY);
    expect(params.get('accountId')).toBe('a1');
    expect(params.get('kind')).toBe('expense');
    expect(params.get('q')).toBe('mercado');
    expect(params.get('cursor')).toBeNull();
  });

  it('filtra por viagem no servidor, pela query do contrato (2.7, REV-8-27)', async () => {
    const api = new FakeApi().install();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const lisbon = api.addTravelTrip('Lisboa');
    const porto = api.addTravelTrip('Porto');
    api.addTravelExpense(lisbon.id, {
      category: 'food',
      description: 'Jantar em Alfama',
      day: '2026-11-10',
      amountMinor: 4_500,
      currency: 'BRL',
      accountId: account.id,
    });
    api.addTravelExpense(porto.id, {
      category: 'stay',
      description: 'Hotel em Cedofeita',
      day: '2026-11-12',
      amountMinor: 30_000,
      currency: 'BRL',
      accountId: account.id,
    });

    const list = await listFinanceTransactions({
      from: '2026-11-01',
      to: DAY,
      travel: true,
      travelTripId: lisbon.id,
    });

    expect(list.items.map((item) => item.description)).toEqual(['Jantar em Alfama']);
    const call = api.calls.filter(
      (entry) => entry.method === 'GET' && entry.path === '/finance/transactions',
    );
    expect(call.at(-1)?.query.get('travel')).toBe('1');
    expect(call.at(-1)?.query.get('travelTripId')).toBe(lisbon.id);
  });
});

describe('cliente de Finanças: categorias, orçamento e visão geral', () => {
  it('a árvore traz a subcategoria dentro da mãe e apagar com lançamentos exige destino', async () => {
    const api = new FakeApi().install();
    const food = api.addFinanceCategory('Alimentação', 'expense');
    const market = api.addFinanceCategory('Mercado', 'expense', { parentId: food.id });
    const other = api.addFinanceCategory('Outros', 'expense');

    const tree = await listFinanceCategories();
    expect(tree.items.map((item) => item.name)).toEqual(['Alimentação', 'Outros']);
    expect(tree.items[0]?.children.map((item) => item.id)).toEqual([market.id]);

    const account = api.addFinanceAccount('Nubank', 'checking');
    api.addFinanceTransaction('Feira', {
      accountId: account.id,
      categoryId: market.id,
      amountCents: 2_000,
    });

    const blocked = await failureOf(deleteFinanceCategory(market.id));
    expect(blocked).not.toBeNull();
    const moved = await deleteFinanceCategory(market.id, other.id);
    expect(moved).toEqual({ ok: true });
    expect(api.financeTransactions[0]?.categoryId).toBe(other.id);
  });

  it('orçamento padrão vale para o mês seguinte e o gasto soma a subcategoria (2.6)', async () => {
    const api = new FakeApi().install();
    const food = api.addFinanceCategory('Alimentação', 'expense');
    const market = api.addFinanceCategory('Mercado', 'expense', { parentId: food.id });
    const account = api.addFinanceAccount('Nubank', 'checking');

    await setFinanceBudgetDefault(food.id, { amountCents: 80_000, startMonth: '2026-11' });
    api.addFinanceTransaction('Feira', {
      accountId: account.id,
      categoryId: market.id,
      amountCents: 65_000,
      day: DAY,
    });

    const budget = await getFinanceBudget('2026-11');
    expect(budget.items[0]?.budgetCents).toBe(80_000);
    expect(budget.items[0]?.spentCents).toBe(65_000);
    expect(budget.items[0]?.percent).toBeCloseTo(81.25);
    expect(budget.items[0]?.thresholdReached).toBe(80);

    await setFinanceBudgetMonth('2026-11', food.id, { amountCents: 100_000 });
    const adjusted = await getFinanceBudget('2026-11');
    expect(adjusted.items[0]?.budgetCents).toBe(100_000);
    expect(adjusted.items[0]?.thresholdReached).toBeNull();

    await setFinanceBudgetMonth('2026-11', food.id, { amountCents: null });
    expect((await getFinanceBudget('2026-11')).items[0]?.budgetCents).toBe(80_000);
    expect(api.callsTo('PUT', `/finance/budgets/default/${food.id}`)).toHaveLength(1);
  });

  it('a visão geral traz saldos, orçamento e faturas com os campos do contrato', async () => {
    const api = new FakeApi().install();
    api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 200_000 });
    const card = api.addFinanceAccount('Visa', 'credit_card', { closingDay: 3, dueDay: 10 });
    api.addFinanceTransaction('Mercado', {
      accountId: card.id,
      day: '2026-11-01',
      amountCents: 10_000,
    });

    const overview = await getFinanceOverview('2026-11');
    expect(overview.month).toBe('2026-11');
    expect(overview.accounts).toHaveLength(2);
    expect(overview.netWorthCents).toBe(190_000);
    expect(overview.statements.length).toBeGreaterThan(0);
    expect(overview.statements[0]?.closingDate).toBe('2026-11-03');
    expect(api.callsTo('GET', '/finance/overview')[0]?.query.get('month')).toBe('2026-11');
  });

  it('assinaturas trazem a próxima cobrança e o custo anual (2.5)', async () => {
    const api = new FakeApi().install();
    const account = api.addFinanceAccount('Nubank', 'checking');
    api.addFinanceRecurrence('Netflix', {
      accountId: account.id,
      amountCents: 3_990,
      isSubscription: true,
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=20',
      startDay: '2026-11-20',
    });

    const subscriptions = await listFinanceSubscriptions();
    expect(subscriptions.items[0]?.description).toBe('Netflix');
    expect(subscriptions.items[0]?.nextChargeDay).toBe('2026-11-20');
    expect(subscriptions.items[0]?.annualCents).toBe(47_880);
    expect(subscriptions.totalAnnualCents).toBe(47_880);
  });
});
