import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinanceAccount, FinanceCategoryChild } from '@cupula/contracts';
import { financeBudgetAlerts, notifications } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { addDays, formatDay } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { monthFromIndex, monthIndex } from '../finance/months.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createFinanceAccountsService } from './finance-accounts.ts';
import type { FinanceAccountsService } from './finance-accounts.ts';
import { createFinanceBudgetsService } from './finance-budgets.ts';
import type { FinanceBudgetsService } from './finance-budgets.ts';
import { createFinanceCategoriesService } from './finance-categories.ts';
import type { FinanceCategoriesService } from './finance-categories.ts';
import { createFinanceTransactionsService } from './finance-transactions.ts';
import type { FinanceTransactionsService } from './finance-transactions.ts';

/**
 * Orçamento mensal e alertas (contrato da fase 5, seções 2.6, 4.5 e I10): padrão × ajuste,
 * subcategoria somando na mãe, parcela de cartão no mês da fatura, previsto no gasto,
 * limiares de 80 % e 100 % uma vez só — inclusive ao editar — e mês seguinte zerado.
 */

const TIME_ZONE = 'America/Sao_Paulo';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let accounts: FinanceAccountsService;
let categories: FinanceCategoriesService;
let budgets: FinanceBudgetsService;
let transactions: FinanceTransactionsService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-budgets-teste')),
    filesKey: Buffer.alloc(32, 41),
    dbKey: Buffer.alloc(32, 42),
    logger: silentLogger,
    now: env.clock.now,
  });
  accounts = createFinanceAccountsService(core);
  categories = createFinanceCategoriesService(core);
  budgets = createFinanceBudgetsService(core);
  // A fiação que a B3 aplica em `services/index.ts`: despesa criada ou editada avalia o
  // orçamento dentro da mesma transação (I10).
  transactions = createFinanceTransactionsService(core, {
    onExpenseChanged: (hookCtx, change) => {
      budgets.checkBudgetAlerts(hookCtx, change);
    },
  });
  // Semeia a árvore padrão antes dos testes usarem os nomes dela.
  categories.list(ctx);
});

afterEach(() => {
  handle.close();
  cleanup();
});

function today(): string {
  return formatDay(env.clock.now(), TIME_ZONE);
}

function dayOffset(days: number): string {
  return addDays(today(), days);
}

function monthOf(day: string): string {
  return day.slice(0, 7);
}

function nextMonth(month: string): string {
  return monthFromIndex(monthIndex(month) + 1);
}

function categoryOf(name: string): FinanceCategoryChild {
  const found = categories
    .list(ctx)
    .items.flatMap((item) => [item, ...item.children])
    .find((item) => item.kind === 'expense' && item.name === name);
  if (found === undefined) {
    throw new Error(`faltou a categoria ${name}`);
  }
  return found;
}

function checking(openingBalanceCents = 500_000): FinanceAccount {
  return accounts.create(ctx, {
    name: 'Nubank',
    kind: 'checking',
    openingBalanceCents,
    openingDay: dayOffset(-30),
    color: '#7f94a8',
  });
}

function expense(
  accountId: string,
  categoryId: string,
  day: string,
  amountCents: number,
  extra: { readonly installmentCount?: number; readonly statementMonth?: string } = {},
) {
  return transactions.create(ctx, {
    kind: 'expense',
    day,
    amountCents,
    accountId,
    categoryId,
    description: 'Compra',
    ...extra,
  });
}

function alertRows() {
  return handle.db
    .select()
    .from(financeBudgetAlerts)
    .where(eq(financeBudgetAlerts.userId, ctx.userId))
    .orderBy(financeBudgetAlerts.month, financeBudgetAlerts.threshold)
    .all();
}

function notificationCount(): number {
  return handle.db.select().from(notifications).where(eq(notifications.userId, ctx.userId)).all()
    .length;
}

/** SQL preparado durante `run`, em ordem (padrão de `goals/sources.test.ts`). */
function preparedSql(run: () => void): string[] {
  const spy = vi.spyOn(handle.sqlite, 'prepare');
  try {
    run();
    return spy.mock.calls.map(([source]) => source);
  } finally {
    spy.mockRestore();
  }
}

describe('orçamento mensal (2.6)', () => {
  it('padrão vale para os meses seguintes e o ajuste do mês vence e pode ser removido', () => {
    const bank = checking();
    const food = categoryOf('Alimentação');
    const market = categoryOf('Mercado');
    const current = monthOf(today());

    expect(budgets.month(ctx, current).items).toEqual([]);
    budgets.setDefault(ctx, food.id, 80_000, current);
    expense(bank.id, market.id, today(), 30_000);

    const view = budgets.month(ctx, current);
    expect(view.items).toEqual([
      {
        categoryId: food.id,
        categoryName: 'Alimentação',
        budgetCents: 80_000,
        defaultCents: 80_000,
        monthCents: null,
        spentCents: 30_000,
        percent: 37.5,
        thresholdReached: null,
      },
    ]);
    expect(view.totalBudgetCents).toBe(80_000);
    expect(view.totalSpentCents).toBe(30_000);

    budgets.setMonth(ctx, food.id, current, 40_000);
    expect(budgets.month(ctx, current).items[0]).toMatchObject({
      budgetCents: 40_000,
      defaultCents: 80_000,
      monthCents: 40_000,
    });
    // O padrão continua valendo no mês seguinte.
    expect(budgets.month(ctx, nextMonth(current)).items[0]?.budgetCents).toBe(80_000);

    budgets.setMonth(ctx, food.id, current, null);
    expect(budgets.month(ctx, current).items[0]).toMatchObject({
      budgetCents: 80_000,
      defaultCents: 80_000,
      monthCents: null,
    });
  });

  it('subcategoria soma na mãe e o orçamento da filha usa o gasto dela', () => {
    const bank = checking();
    const food = categoryOf('Alimentação');
    const market = categoryOf('Mercado');
    const current = monthOf(today());
    budgets.setDefault(ctx, food.id, 50_000, current);
    budgets.setDefault(ctx, market.id, 10_000, current);
    expense(bank.id, market.id, today(), 20_000);

    expect(budgets.month(ctx, current).items).toEqual([
      {
        categoryId: food.id,
        categoryName: 'Alimentação',
        budgetCents: 50_000,
        defaultCents: 50_000,
        monthCents: null,
        spentCents: 20_000,
        percent: 40,
        thresholdReached: null,
      },
      {
        categoryId: market.id,
        categoryName: 'Mercado',
        budgetCents: 10_000,
        defaultCents: 10_000,
        monthCents: null,
        spentCents: 20_000,
        percent: 200,
        thresholdReached: 100,
      },
    ]);
  });

  it('o total não conta duas vezes a subcategoria que já está dentro da mãe', () => {
    const bank = checking();
    const food = categoryOf('Alimentação');
    const market = categoryOf('Mercado');
    const current = monthOf(today());
    budgets.setDefault(ctx, food.id, 100_000, current);
    budgets.setDefault(ctx, market.id, 30_000, current);
    expense(bank.id, market.id, today(), 20_000);

    const view = budgets.month(ctx, current);
    // Cada linha continua mostrando o próprio gasto: o da mãe já inclui a filha (2.6).
    expect(view.items.map((item) => [item.categoryId, item.spentCents])).toEqual([
      [food.id, 20_000],
      [market.id, 20_000],
    ]);
    // Nos totais, a filha que já está dentro da mãe orçada não soma de novo.
    expect(view.totalBudgetCents).toBe(100_000);
    expect(view.totalSpentCents).toBe(20_000);
  });

  it('parcela de cartão conta no mês da fatura, não no mês da compra', () => {
    const card = accounts.create(ctx, {
      name: 'Visa',
      kind: 'credit_card',
      openingBalanceCents: 0,
      openingDay: dayOffset(-30),
      color: '#7f94a8',
      closingDay: 3,
      dueDay: 10,
    });
    const food = categoryOf('Alimentação');
    const current = monthOf(today());
    const afterClosing = `${current}-05`;
    budgets.setDefault(ctx, food.id, 100_000, current);

    // Compra de R$ 600,00 em 3× depois do fechamento: cada parcela na fatura seguinte.
    expense(card.id, food.id, afterClosing, 60_000, { installmentCount: 3 });

    expect(budgets.month(ctx, current).items[0]?.spentCents).toBe(0);
    const firstStatement = nextMonth(current);
    expect(budgets.month(ctx, firstStatement).items[0]?.spentCents).toBe(20_000);
    expect(budgets.month(ctx, nextMonth(firstStatement)).items[0]?.spentCents).toBe(20_000);
  });

  it('soma o mês em duas leituras indexadas, sem a expressão de mês que varria a tabela', () => {
    const bank = checking();
    const card = accounts.create(ctx, {
      name: 'Visa',
      kind: 'credit_card',
      openingBalanceCents: 0,
      openingDay: dayOffset(-30),
      color: '#7f94a8',
      closingDay: 3,
      dueDay: 10,
    });
    const food = categoryOf('Alimentação');
    const current = monthOf(today());
    budgets.setDefault(ctx, food.id, 100_000, current);
    expense(bank.id, food.id, today(), 45_000);
    // Uma despesa de cartão garante as duas leituras: a da fatura e a do dia.
    expense(card.id, food.id, today(), 30_000, { statementMonth: current });

    const statements = preparedSql(() => budgets.month(ctx, current));
    const transactionReads = statements.filter(
      (text) =>
        text.includes('from "finance_transactions"') || text.includes('from finance_transactions'),
    );

    // Uma leitura pela fatura e outra pelo dia: nenhuma usa `coalesce(...substr(day...))`.
    expect(transactionReads).toHaveLength(2);
    for (const text of transactionReads) {
      expect(text).not.toMatch(/substr/i);
    }
    // A leitura da fatura usa o índice próprio; a do dia usa `statement_month is null`.
    expect(
      transactionReads.some((text) =>
        text.includes('indexed by finance_transactions_statement_idx'),
      ),
    ).toBe(true);
    expect(transactionReads.some((text) => text.includes('statement_month ='))).toBe(true);
    expect(transactionReads.some((text) => text.includes('"statement_month" is null'))).toBe(true);
    // O painel continua com o gasto certo, somando a conta e o cartão.
    expect(
      budgets.month(ctx, current).items.find((item) => item.categoryId === food.id),
    ).toMatchObject({ spentCents: 75_000 });
  });

  it('despesa prevista entra no gasto do mês', () => {
    const bank = checking();
    const food = categoryOf('Alimentação');
    const plannedDay = addDays(today(), 4);
    budgets.setDefault(ctx, food.id, 100_000, monthOf(today()));
    expense(bank.id, food.id, plannedDay, 12_000);

    expect(budgets.month(ctx, monthOf(plannedDay)).items[0]?.spentCents).toBe(12_000);
  });

  it('padrão novo vale a partir do mês dele e preserva o orçado dos anteriores (REV-5-05)', () => {
    const food = categoryOf('Alimentação');

    budgets.setDefault(ctx, food.id, 80_000, '2026-01');
    // Reajuste aberto no editor de março: o padrão novo vale de março em diante.
    budgets.setDefault(ctx, food.id, 90_000, '2026-03');

    expect(budgets.month(ctx, '2025-12').items).toEqual([]);
    expect(budgets.month(ctx, '2026-01').items).toEqual([
      {
        categoryId: food.id,
        categoryName: 'Alimentação',
        budgetCents: 80_000,
        defaultCents: 80_000,
        monthCents: null,
        spentCents: 0,
        percent: 0,
        thresholdReached: null,
      },
    ]);
    expect(budgets.month(ctx, '2026-02').items[0]?.budgetCents).toBe(80_000);
    expect(budgets.month(ctx, '2026-03').items[0]).toMatchObject({
      budgetCents: 90_000,
      defaultCents: 90_000,
    });
    expect(budgets.month(ctx, '2026-04').items[0]?.budgetCents).toBe(90_000);

    // Reajuste de novo em maio: as três versões convivem, uma por `startMonth`.
    budgets.setDefault(ctx, food.id, 95_000, '2026-05');
    expect(
      ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'].map(
        (month) => budgets.month(ctx, month).items[0]?.budgetCents,
      ),
    ).toEqual([80_000, 80_000, 90_000, 90_000, 95_000, 95_000]);
  });

  it('o ajuste do mês antigo continua vencendo o padrão novo', () => {
    const food = categoryOf('Alimentação');
    budgets.setDefault(ctx, food.id, 80_000, '2026-01');
    budgets.setMonth(ctx, food.id, '2026-02', 40_000);
    budgets.setDefault(ctx, food.id, 90_000, '2026-03');

    expect(budgets.month(ctx, '2026-02').items[0]).toMatchObject({
      budgetCents: 40_000,
      defaultCents: 80_000,
      monthCents: 40_000,
    });
    expect(budgets.month(ctx, '2026-04').items[0]).toMatchObject({
      budgetCents: 90_000,
      defaultCents: 90_000,
      monthCents: null,
    });
  });
});

describe('alertas de orçamento (I10)', () => {
  it('avisa uma vez em 80 % e em 100 %, não repete ao editar e zera no mês seguinte', () => {
    const bank = checking();
    const food = categoryOf('Alimentação');
    const current = monthOf(today());
    budgets.setDefault(ctx, food.id, 100_000, current);

    // 79 %: nenhum aviso ainda.
    expense(bank.id, food.id, today(), 79_000);
    expect(alertRows()).toHaveLength(0);
    expect(notificationCount()).toBe(0);

    // 80 %: um aviso e uma linha de alerta.
    expense(bank.id, food.id, today(), 1_000);
    expect(alertRows()).toHaveLength(1);
    expect(alertRows()[0]).toMatchObject({ categoryId: food.id, month: current, threshold: 80 });
    expect(notificationCount()).toBe(1);

    // Mais gasto no mesmo mês: não repete o aviso de 80 %.
    expense(bank.id, food.id, today(), 1_000);
    expect(alertRows()).toHaveLength(1);
    expect(notificationCount()).toBe(1);

    // Passou de 100 %: entra o aviso de 100 % uma vez só.
    const big = expense(bank.id, food.id, today(), 20_000);
    expect(alertRows().map((row) => row.threshold)).toEqual([80, 100]);
    expect(notificationCount()).toBe(2);

    // Editar a despesa para cima e para baixo não repete nem apaga o aviso já dado.
    transactions.update(ctx, big.id, { baseRevision: big.revision, amountCents: 5_000 }, 'one');
    expect(alertRows()).toHaveLength(2);
    transactions.update(
      ctx,
      big.id,
      { baseRevision: big.revision + 1, amountCents: 25_000 },
      'one',
    );
    expect(alertRows().map((row) => row.threshold)).toEqual([80, 100]);
    expect(notificationCount()).toBe(2);

    // Mês seguinte começa zerado e ganha o próprio aviso.
    const following = nextMonth(current);
    expense(bank.id, food.id, `${following}-10`, 85_000);
    expect(alertRows()).toHaveLength(3);
    expect(alertRows().map((row) => `${row.month}:${String(row.threshold)}`)).toEqual([
      `${current}:80`,
      `${current}:100`,
      `${following}:80`,
    ]);
    expect(notificationCount()).toBe(3);
  });

  it('gasto na subcategoria dispara o alerta do orçamento da mãe', () => {
    const bank = checking();
    const food = categoryOf('Alimentação');
    const market = categoryOf('Mercado');
    const current = monthOf(today());
    budgets.setDefault(ctx, food.id, 100_000, current);

    expense(bank.id, market.id, today(), 85_000);

    expect(alertRows()).toEqual([
      expect.objectContaining({ categoryId: food.id, month: current, threshold: 80 }),
    ]);
    expect(notificationCount()).toBe(1);
  });

  it('não avisa sem orçamento, em receita nem em mês sem limite atingido', () => {
    const bank = checking();
    const food = categoryOf('Alimentação');
    const salary = categories
      .list(ctx)
      .items.flatMap((item) => [item, ...item.children])
      .find((item) => item.kind === 'income');
    if (salary === undefined) {
      throw new Error('faltou a categoria de receita');
    }

    expense(bank.id, food.id, today(), 900_000);
    transactions.create(ctx, {
      kind: 'income',
      day: today(),
      amountCents: 900_000,
      accountId: bank.id,
      categoryId: salary.id,
      description: 'Salário',
    });
    expect(alertRows()).toHaveLength(0);
    expect(notificationCount()).toBe(0);

    budgets.setDefault(ctx, food.id, 1_000_000, monthOf(today()));
    // O alerta é gerado na escrita do lançamento, não ao definir o orçamento.
    expect(alertRows()).toHaveLength(0);
  });

  it('avalia os limiares em no máximo seis leituras, sem N+1 por categoria ou limiar', () => {
    const bank = checking();
    const food = categoryOf('Alimentação');
    const market = categoryOf('Mercado');
    const current = monthOf(today());
    // O gasto entra antes dos orçamentos, então o gancho da escrita não gera aviso ainda.
    expense(bank.id, market.id, today(), 100_000);
    budgets.setDefault(ctx, food.id, 100_000, current);
    budgets.setDefault(ctx, market.id, 100_000, current);

    const reads = preparedSql(() => {
      budgets.checkBudgetAlerts(ctx, { categoryId: market.id, month: current });
    }).filter((text) => text.trimStart().toLowerCase().startsWith('select'));

    // Antes: categoria + árvore + regras + gasto + 4 `alertExists` = 8 leituras.
    expect(reads.length).toBeLessThanOrEqual(6);
    // A regra continua: a mãe e a filha avisam uma vez em 80 % e em 100 %.
    expect(
      alertRows()
        .map((row) => `${row.categoryId}:${String(row.threshold)}`)
        .sort(),
    ).toEqual([`${food.id}:80`, `${food.id}:100`, `${market.id}:80`, `${market.id}:100`].sort());
    expect(notificationCount()).toBe(4);
  });
});
