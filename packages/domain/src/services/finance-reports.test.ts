import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinanceAccount, FinanceCategoryChild } from '@cupula/contracts';
import { financeRecurrences, newId } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { addDays, formatDay } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { divideCents } from '../finance/money.ts';
import {
  dayOfMonth,
  daysInMonth,
  endOfMonth,
  monthFromIndex,
  monthIndex,
  monthOfDay,
} from '../finance/months.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createFinanceAccountsService } from './finance-accounts.ts';
import type { FinanceAccountsService } from './finance-accounts.ts';
import { createFinanceBudgetsService } from './finance-budgets.ts';
import type { FinanceBudgetsService } from './finance-budgets.ts';
import { createFinanceCategoriesService } from './finance-categories.ts';
import type { FinanceCategoriesService } from './finance-categories.ts';
import { createFinanceReportsService } from './finance-reports.ts';
import type { FinanceReportsService } from './finance-reports.ts';
import { createFinanceRecurrencesService } from './finance-recurrences.ts';
import { createFinanceTransactionsService } from './finance-transactions.ts';
import type { FinanceTransactionsService } from './finance-transactions.ts';

/**
 * Painéis e visão geral (contrato da fase 5, seções 2.8, 7.1 e 6.4): receita × despesa sem
 * transferência nem ajuste, projeção com média de três meses, patrimônio com o cartão
 * negativo, fluxo de caixa com previstos, recorrências e fatura, e a visão geral numa
 * chamada. A contagem de consultas por chamada garante que nada carrega lançamento a
 * lançamento.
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
let reports: FinanceReportsService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-reports-teste')),
    filesKey: Buffer.alloc(32, 51),
    dbKey: Buffer.alloc(32, 52),
    logger: silentLogger,
    now: env.clock.now,
  });
  accounts = createFinanceAccountsService(core);
  categories = createFinanceCategoriesService(core);
  budgets = createFinanceBudgetsService(core);
  transactions = createFinanceTransactionsService(core);
  reports = createFinanceReportsService(core);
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
  return monthOfDay(day);
}

function checking(openingBalanceCents = 0): FinanceAccount {
  return accounts.create(ctx, {
    name: 'Nubank',
    kind: 'checking',
    openingBalanceCents,
    openingDay: dayOffset(-120),
    color: '#7f94a8',
  });
}

function wallet(): FinanceAccount {
  return accounts.create(ctx, {
    name: 'Carteira',
    kind: 'cash',
    openingBalanceCents: 0,
    openingDay: dayOffset(-120),
    color: '#b8a172',
  });
}

function card(closingDay: number, dueDay: number): FinanceAccount {
  return accounts.create(ctx, {
    name: 'Visa',
    kind: 'credit_card',
    openingBalanceCents: 0,
    openingDay: dayOffset(-120),
    color: '#7f94a8',
    closingDay,
    dueDay,
  });
}

function categoryOf(name: string, kind: 'income' | 'expense' = 'expense'): FinanceCategoryChild {
  const found = categories
    .list(ctx)
    .items.flatMap((item) => [item, ...item.children])
    .find((item) => item.kind === kind && item.name === name);
  if (found === undefined) {
    throw new Error(`faltou a categoria ${name}`);
  }
  return found;
}

function expense(accountId: string, categoryId: string, day: string, amountCents: number) {
  return transactions.create(ctx, {
    kind: 'expense',
    day,
    amountCents,
    accountId,
    categoryId,
    description: 'Compra',
  });
}

function income(accountId: string, categoryId: string, day: string, amountCents: number) {
  return transactions.create(ctx, {
    kind: 'income',
    day,
    amountCents,
    accountId,
    categoryId,
    description: 'Entrada',
  });
}

interface SeedRecurrence {
  readonly kind: 'income' | 'expense';
  readonly amountCents: number;
  readonly accountId: string;
  readonly categoryId: string;
  readonly rrule: string;
  readonly startDay: string;
}

/** Recorrência gravada direto na tabela: o serviço de recorrências é da B3 (2.5). */
function seedRecurrence(input: SeedRecurrence): void {
  const now = env.clock.now();
  handle.db
    .insert(financeRecurrences)
    .values({
      id: newId(),
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      kind: input.kind,
      amountCents: input.amountCents,
      accountId: input.accountId,
      categoryId: input.categoryId,
      description: 'Assinatura',
      rrule: input.rrule,
      startDay: input.startDay,
    })
    .run();
}

function countAllPrepared(run: () => void): number {
  const spy = vi.spyOn(handle.sqlite, 'prepare');
  try {
    run();
    return spy.mock.calls.length;
  } finally {
    spy.mockRestore();
  }
}

describe('painéis (2.8)', () => {
  it('gastos por categoria agrupam a subcategoria na mãe e ignoram transferência e ajuste', () => {
    const bank = checking();
    const cash = wallet();
    const current = monthOf(today());
    expense(bank.id, categoryOf('Mercado').id, today(), 20_000);
    expense(bank.id, categoryOf('Restaurante').id, today(), 5_000);
    expense(bank.id, categoryOf('Transporte').id, today(), 3_000);
    transactions.create(ctx, {
      kind: 'transfer',
      day: today(),
      amountCents: 10_000,
      accountId: bank.id,
      transferAccountId: cash.id,
      description: 'Saque',
    });
    accounts.adjustBalance(ctx, cash.id, { day: today(), targetBalanceCents: 15_000 });

    const report = reports.categories(ctx, current);
    expect(report.totalCents).toBe(28_000);
    expect(report.items.map((item) => [item.categoryName, item.totalCents])).toEqual([
      ['Alimentação', 25_000],
      ['Transporte', 3_000],
    ]);
    const food = report.items[0];
    expect(food?.percent).toBe(89.29);
    expect(food?.children).toEqual([
      { categoryId: categoryOf('Mercado').id, categoryName: 'Mercado', totalCents: 20_000 },
      { categoryId: categoryOf('Restaurante').id, categoryName: 'Restaurante', totalCents: 5_000 },
    ]);
  });

  it('receita × despesa cobre 12 meses e deixa transferência e ajuste de fora', () => {
    const bank = checking();
    const cash = wallet();
    const current = monthOf(today());
    income(bank.id, categoryOf('Salário', 'income').id, today(), 50_000);
    expense(bank.id, categoryOf('Outros').id, today(), 20_000);
    transactions.create(ctx, {
      kind: 'transfer',
      day: today(),
      amountCents: 10_000,
      accountId: bank.id,
      transferAccountId: cash.id,
      description: 'Saque',
    });
    accounts.adjustBalance(ctx, cash.id, { day: today(), targetBalanceCents: 1_000 });

    const report = reports.incomeExpense(ctx, { months: 12 });
    expect(report.items).toHaveLength(12);
    expect(report.items.at(-1)).toEqual({
      month: current,
      incomeCents: 50_000,
      expenseCents: 20_000,
      netCents: 30_000,
    });
    expect(
      report.items.slice(0, -1).every((item) => item.incomeCents === 0 && item.expenseCents === 0),
    ).toBe(true);
  });

  it('patrimônio líquido no fim do mês soma as contas e desconta a dívida do cartão', () => {
    checking(100_000);
    const visa = card(3, 10);
    const current = monthOf(today());
    expense(visa.id, categoryOf('Outros').id, today(), 30_000);

    const report = reports.netWorth(ctx, { from: current, to: current });
    expect(report.items).toEqual([{ month: current, balanceCents: 70_000 }]);
  });

  it('projeção do mês usa efetivado, previstos, recorrência e a média de três meses', () => {
    const bank = checking(0);
    const food = categoryOf('Alimentação');
    const current = monthOf(today());
    const currentIndex = monthIndex(current);

    // Histórico dos três meses completos anteriores: R$ 300,00 em cada um.
    for (const offset of [3, 2, 1]) {
      const month = monthFromIndex(currentIndex - offset);
      expense(bank.id, food.id, `${month}-10`, 30_000);
    }
    income(bank.id, categoryOf('Salário', 'income').id, today(), 100_000);
    expense(bank.id, food.id, today(), 10_000);
    // Previsto até o fim do mês (quando o dia +4 ainda cai neste mês).
    const plannedDay = addDays(today(), 4);
    expense(bank.id, food.id, plannedDay, 5_000);
    // Recorrência mensal ainda virtual no dia 25.
    seedRecurrence({
      kind: 'expense',
      amountCents: 1_000,
      accountId: bank.id,
      categoryId: food.id,
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=25',
      startDay: `${current}-01`,
    });

    const projection = reports.monthProjection(ctx, { month: current });
    const historyDays =
      daysInMonth(monthFromIndex(currentIndex - 3)) +
      daysInMonth(monthFromIndex(currentIndex - 2)) +
      daysInMonth(monthFromIndex(currentIndex - 1));
    const perDay = divideCents(90_000, historyDays);
    const variableCents = perDay * (daysInMonth(current) - dayOfMonth(today()));
    const plannedCents = monthOf(plannedDay) === current ? 6_000 : 1_000;

    expect(projection.incomeCents).toBe(100_000);
    expect(projection.expenseCents).toBe(10_000);
    expect(projection.plannedExpenseCents).toBe(plannedCents);
    expect(projection.variableExpenseCents).toBe(variableCents);
    expect(projection.projectedExpenseCents).toBe(10_000 + plannedCents + variableCents);
    expect(projection.projectedBalanceCents).toBe(
      100_000 - (10_000 + plannedCents + variableCents),
    );
  });

  it('maiores gastos traz no máximo 10 despesas, da maior para a menor', () => {
    const bank = checking();
    const current = monthOf(today());
    const food = categoryOf('Outros');
    for (let index = 1; index <= 12; index += 1) {
      expense(bank.id, food.id, today(), index * 1_000);
    }
    transactions.create(ctx, {
      kind: 'transfer',
      day: today(),
      amountCents: 900_000,
      accountId: bank.id,
      transferAccountId: wallet().id,
      description: 'Transferência grande',
    });

    const report = reports.topExpenses(ctx, {
      from: `${current}-01`,
      to: endOfMonth(current),
      limit: 10,
    });
    expect(report.items).toHaveLength(10);
    expect(report.items.map((item) => item.amountCents)).toEqual([
      12_000, 11_000, 10_000, 9_000, 8_000, 7_000, 6_000, 5_000, 4_000, 3_000,
    ]);
  });

  it('fluxo de caixa futuro soma previstos, recorrências e vencimento de fatura', () => {
    const bank = checking(100_000);
    const currentDay = dayOfMonth(today());
    const visa = card(currentDay + 1, currentDay + 3);
    const food = categoryOf('Alimentação');
    const from = today();
    const to = addDays(today(), 10);

    income(bank.id, categoryOf('Salário', 'income').id, dayOffset(3), 50_000);
    expense(bank.id, food.id, dayOffset(5), 20_000);
    // Recorrência semanal: duas ocorrências na janela (dias +2 e +9).
    seedRecurrence({
      kind: 'expense',
      amountCents: 2_000,
      accountId: bank.id,
      categoryId: food.id,
      rrule: 'FREQ=WEEKLY',
      startDay: dayOffset(2),
    });
    // Compra no cartão antes do fechamento: a fatura vence dentro da janela.
    expense(visa.id, categoryOf('Outros').id, today(), 30_000);

    const report = reports.cashFlow(ctx, { from, to });
    expect(report.items).toHaveLength(11);
    expect(report.initialBalanceCents).toBe(100_000);
    expect(report.items.at(-1)?.balanceCents).toBe(100_000 + 50_000 - 20_000 - 4_000 - 30_000);
    // O vencimento da fatura aparece no dia do cartão.
    const due = report.items.find((item) => item.outflowCents === 30_000);
    expect(due?.day).toBe(`${monthOfDay(to)}-${String(currentDay + 3).padStart(2, '0')}`);
    // O saldo nunca vem de lançamento no cartão: a compra entra só na fatura.
    expect(report.items.some((item) => item.outflowCents === 20_000)).toBe(true);
  });

  /*
   * QA-5-05: a janela padrão começa hoje. A conta que já existia antes entra no saldo de
   * partida; a aberta hoje entra com o saldo inicial no próprio dia, senão o fluxo some com
   * o dinheiro que a pessoa acabou de cadastrar.
   */
  it('conta aberta hoje entra com o saldo inicial no primeiro dia do fluxo padrão (QA-5-05)', () => {
    checking(50_000);
    accounts.create(ctx, {
      name: 'Poupança nova',
      kind: 'savings',
      openingBalanceCents: 119_910,
      openingDay: today(),
      color: '#b8a172',
    });

    const report = reports.cashFlow(ctx, {});
    expect(report.from).toBe(today());
    // O saldo de partida (ontem) só tem a conta que já existia.
    expect(report.initialBalanceCents).toBe(50_000);
    // O saldo inicial da conta aberta hoje entra no dia de abertura.
    expect(report.items[0]).toEqual({
      day: today(),
      balanceCents: 169_910,
      inflowCents: 0,
      outflowCents: 0,
    });
  });

  it('conta aberta antes da janela já está no saldo de partida (QA-5-05)', () => {
    checking(50_000);

    const report = reports.cashFlow(ctx, {});
    expect(report.initialBalanceCents).toBe(50_000);
    expect(report.items[0]?.balanceCents).toBe(50_000);
  });
});

describe('visão geral (7.1)', () => {
  it('traz saldos, patrimônio, mês, orçamento, vencimentos e faturas numa chamada', () => {
    const bank = checking(100_000);
    // Fechamento depois de hoje: a compra de hoje cai na fatura deste mês.
    const visa = card(dayOfMonth(today()) + 1, dayOfMonth(today()) + 3);
    const current = monthOf(today());
    const food = categoryOf('Alimentação');
    budgets.setDefault(ctx, food.id, 100_000, current);
    expense(bank.id, food.id, today(), 20_000);
    income(bank.id, categoryOf('Salário', 'income').id, today(), 50_000);
    const planned = expense(bank.id, food.id, addDays(today(), 4), 5_000);
    expense(visa.id, food.id, today(), 30_000);

    const overview = reports.overview(ctx, { month: current });
    expect(overview.today).toBe(today());
    expect(overview.month).toBe(current);
    expect(overview.accounts.map((item) => item.name)).toEqual(['Nubank', 'Visa']);
    // Caixa 100 000 + 50 000 − 20 000; cartão −30 000.
    expect(overview.netWorthCents).toBe(100_000);
    expect(overview.incomeCents).toBe(50_000);
    // Despesa efetivada do mês: R$ 200,00 na conta + R$ 300,00 na fatura do cartão.
    expect(overview.expenseCents).toBe(50_000);
    expect(overview.budgets).toEqual([
      expect.objectContaining({ categoryId: food.id, spentCents: 55_000, budgetCents: 100_000 }),
    ]);
    expect(overview.upcomingBills).toEqual([
      expect.objectContaining({ amountCents: planned.amountCents, kind: 'expense' }),
    ]);
    expect(overview.statements).toEqual([
      expect.objectContaining({
        month: current,
        totalCents: 30_000,
        accountId: visa.id,
        accountName: 'Visa',
      }),
    ]);
  });
});

describe('custo dos painéis (6.4)', () => {
  it('o número de consultas não cresce com o volume de lançamentos', () => {
    const bank = checking(100_000);
    const current = monthOf(today());
    const food = categoryOf('Alimentação');
    budgets.setDefault(ctx, food.id, 100_000, current);
    expense(bank.id, food.id, today(), 1_000);

    const measure = () => ({
      categories: countAllPrepared(() => reports.categories(ctx, current)),
      incomeExpense: countAllPrepared(() => reports.incomeExpense(ctx, { months: 12 })),
      netWorth: countAllPrepared(() => reports.netWorth(ctx, { from: current, to: current })),
      projection: countAllPrepared(() => reports.monthProjection(ctx, { month: current })),
      cashFlow: countAllPrepared(() => reports.cashFlow(ctx, {})),
      overview: countAllPrepared(() => reports.overview(ctx, { month: current })),
    });
    const small = measure();

    for (let index = 0; index < 30; index += 1) {
      expense(bank.id, food.id, dayOffset(-index), 500 + index);
    }
    expect(measure()).toEqual(small);
    // Agregação no SQL: cada painel é um punhado de consultas indexadas. As categorias somam
    // a própria lista, as contas (para o índice do mês) e as duas partes do mês efetivo.
    expect(small.categories).toBeLessThanOrEqual(4);
    // Uma de fuso, as contas e as duas partes do mês efetivo, cada uma com o seu índice (5.3).
    expect(small.incomeExpense).toBeLessThanOrEqual(4);
    // Uma de fuso, uma de contas e as duas partes do agregado de movimentos por mês.
    expect(small.netWorth).toBeLessThanOrEqual(4);
  });

  it('a visão geral não faz N+1 por cartão (REV-5-13)', () => {
    const bank = checking(100_000);
    const current = monthOf(today());
    const food = categoryOf('Alimentação');
    budgets.setDefault(ctx, food.id, 100_000, current);
    expense(bank.id, food.id, today(), 1_000);
    const first = card(3, 10);
    expense(first.id, food.id, today(), 1_000);

    // As faturas de todos os cartões saem das mesmas duas consultas, então o custo não muda
    // quando o dono acrescenta cartões.
    const withOneCard = countAllPrepared(() => reports.overview(ctx, { month: current }));
    for (const [closingDay, dueDay] of [
      [5, 12],
      [7, 14],
      [9, 16],
      [11, 18],
    ] as const) {
      const extra = card(closingDay, dueDay);
      expense(extra.id, food.id, today(), 2_000);
    }
    expect(countAllPrepared(() => reports.overview(ctx, { month: current }))).toBe(withOneCard);
    // Movimentos (2), mês (2), categorias, orçamento, vencimentos, recorrências, o que já foi
    // materializado e faturas (2) — mais a leitura do fuso e a das contas.
    expect(withOneCard).toBeLessThanOrEqual(14);
  });
});

describe('projeção no mês da fatura (REV-5-08)', () => {
  it('a ocorrência de cartão fica no mês da fatura antes e depois de materializada', () => {
    const visa = card(3, 10);
    const food = categoryOf('Alimentação');
    const current = monthOf(today());
    const next = monthFromIndex(monthIndex(current) + 1);
    const occurrenceDay = `${current}-20`;

    // Recorrência virtual no cartão, no dia 20: com fechamento no 3, a fatura vence no mês
    // seguinte (2.4).
    seedRecurrence({
      kind: 'expense',
      amountCents: 12_000,
      accountId: visa.id,
      categoryId: food.id,
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=20',
      startDay: occurrenceDay,
    });

    const projectionOf = (month: string) =>
      reports.monthProjection(ctx, { month }).plannedExpenseCents;
    expect({ current: projectionOf(current), next: projectionOf(next) }).toEqual({
      current: 0,
      next: 12_000,
    });

    // O job materializa a ocorrência: o lançamento nasce com o mês da fatura e a projeção dos
    // dois meses não pode mudar (antes da correção o valor saltava de maio para junho).
    const recurrences = createFinanceRecurrencesService(core);
    expect(recurrences.materializeDue(ctx, occurrenceDay).created).toBe(1);

    expect({ current: projectionOf(current), next: projectionOf(next) }).toEqual({
      current: 0,
      next: 12_000,
    });
  });
});
