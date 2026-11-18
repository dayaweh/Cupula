import type { FinanceTransactionKind } from '@cupula/contracts';
import { LIMITS } from '@cupula/contracts';
import { addDays, daysBetween, parseDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';
import type {
  AccountBalanceInput,
  AccountMovementTotal,
  MovementTotal,
  NetWorthPoint,
} from './balances.ts';
import { netWorthSeries, nonCardBalanceFromTotals } from './balances.ts';
import type { CategoryNode, CategoryTotal } from './categories.ts';
import { rollUpCategories } from './categories.ts';
import { addCents, divideCents, percentOf, sumCents } from './money.ts';
import { dayOfMonth, daysInMonth, endOfMonth, monthIndex } from './months.ts';
import type { FinanceRecurrenceSeries } from './recurrences.ts';
import { occurrences } from './recurrences.ts';

/**
 * Os seis painéis de Finanças (contrato da fase 5, seção 2.8).
 *
 * Módulo **puro**: cada painel recebe **dados já agregados** pelo banco (`SUM ... GROUP BY`,
 * 6.4) e aplica a regra única — servidor e telas nunca recalculam por conta própria. O que o
 * serviço precisa agregar está no comentário de cada função; nada aqui lê banco, relógio ou
 * ambiente.
 *
 * Regras que moram aqui (2.8):
 *
 * - gastos por categoria: despesas do mês, subcategoria agrupada na mãe (com o detalhe),
 *   maior primeiro; a fatia é sobre o total de despesas do mês;
 * - receita × despesa: por mês, **sem transferência nem ajuste** — os agregados podem vir
 *   com todos os tipos, e o filtro é daqui;
 * - evolução do patrimônio: fim de cada mês, até 60 meses (de `balances.ts`);
 * - projeção do mês: efetivado até hoje + previstos e ocorrências até o fim do mês + despesa
 *   variável dos últimos três meses pela média diária × dias restantes;
 * - maiores gastos: as despesas indicadas, maior primeiro, no máximo 10;
 * - fluxo de caixa futuro: saldo das contas **não-cartão** dia a dia, com previstos,
 *   recorrências e vencimentos de fatura, até 365 dias.
 */

const MAX_INCOME_EXPENSE_MONTHS = 12;
const MAX_TOP_EXPENSES = 10;
const PROJECTION_HISTORY_MONTHS = 3;

// ---------------------------------------------------------------------------------------
// Gastos por categoria
// ---------------------------------------------------------------------------------------

export interface CategorySpendingChild {
  readonly categoryId: string;
  readonly categoryName: string;
  readonly totalCents: number;
}

export interface CategorySpending {
  readonly categoryId: string;
  readonly categoryName: string;
  readonly totalCents: number;
  /** Fatia do total de despesas do mês, de 0 a 100 (2.8). */
  readonly percent: number;
  readonly children: readonly CategorySpendingChild[];
}

export interface CategorySpendingReport {
  readonly month: string;
  readonly totalCents: number;
  readonly items: readonly CategorySpending[];
}

/**
 * Gastos por categoria no mês (2.8). O serviço agrega as **despesas efetivadas** do mês por
 * categoria (a parcela conta no mês da fatura, `statement_month`); a subcategoria é somada
 * na mãe e aparece no detalhe, e a lista sai da maior para a menor.
 */
export function spendingByCategory(input: {
  readonly month: string;
  readonly categories: readonly CategoryNode[];
  readonly totals: readonly CategoryTotal[];
}): CategorySpendingReport {
  monthIndex(input.month);
  const rolled = rollUpCategories(input.categories, input.totals);
  const totalCents = sumCents(rolled.map((item) => item.totalCents));
  const items: CategorySpending[] = rolled.map((item) => ({
    categoryId: item.categoryId,
    categoryName: item.name,
    totalCents: item.totalCents,
    percent: Math.min(100, percentOf(item.totalCents, totalCents)),
    children: item.children.map((child) => ({
      categoryId: child.categoryId,
      categoryName: child.name,
      totalCents: child.totalCents,
    })),
  }));
  return { month: input.month, totalCents, items };
}

// ---------------------------------------------------------------------------------------
// Receita × despesa
// ---------------------------------------------------------------------------------------

/** Soma de um tipo de lançamento num mês, como o banco entrega (agregado). */
export interface MonthKindTotal {
  readonly month: string;
  readonly kind: FinanceTransactionKind;
  readonly totalCents: number;
}

export interface IncomeExpensePoint {
  readonly month: string;
  readonly incomeCents: number;
  readonly expenseCents: number;
  /** Receita menos despesa; transferência e ajuste não entram (2.8). */
  readonly netCents: number;
}

export interface IncomeExpenseReport {
  readonly items: readonly IncomeExpensePoint[];
}

/**
 * Receita × despesa dos meses pedidos (2.8), do mais antigo ao mais recente. Transferência e
 * ajuste são ignorados mesmo que venham nos agregados; mês sem movimento aparece zerado,
 * para o gráfico não ter buracos. Os meses são a janela escolhida por quem chama (até 12).
 */
export function incomeExpenseByMonth(input: {
  readonly months: readonly string[];
  readonly totals: readonly MonthKindTotal[];
}): IncomeExpenseReport {
  if (input.months.length === 0 || input.months.length > MAX_INCOME_EXPENSE_MONTHS) {
    throw new ValidationError(
      `O painel de receita e despesa cobre de 1 a ${String(MAX_INCOME_EXPENSE_MONTHS)} meses.`,
    );
  }
  const months = [...input.months].sort();
  if (new Set(months).size !== months.length) {
    throw new ValidationError('Mês repetido no painel de receita e despesa.');
  }
  for (const month of months) {
    monthIndex(month);
  }
  const inWindow = new Set(months);
  const income = new Map<string, number>();
  const expense = new Map<string, number>();
  for (const total of input.totals) {
    monthIndex(total.month);
    if (!inWindow.has(total.month)) {
      continue;
    }
    if (total.kind === 'income') {
      assertNonNegative(total.totalCents, 'Total mensal inválido.');
      income.set(total.month, addCents(income.get(total.month) ?? 0, total.totalCents));
    } else if (total.kind === 'expense') {
      assertNonNegative(total.totalCents, 'Total mensal inválido.');
      expense.set(total.month, addCents(expense.get(total.month) ?? 0, total.totalCents));
    }
    // `transfer` e `adjustment` ficam de fora de propósito (2.8), inclusive o ajuste
    // negativo: ele não é receita nem despesa.
  }
  return {
    items: months.map((month) => {
      const incomeCents = income.get(month) ?? 0;
      const expenseCents = expense.get(month) ?? 0;
      return {
        month,
        incomeCents,
        expenseCents,
        netCents: addCents(incomeCents, -expenseCents),
      };
    }),
  };
}

// ---------------------------------------------------------------------------------------
// Evolução do patrimônio
// ---------------------------------------------------------------------------------------

export interface NetWorthReport {
  readonly items: readonly NetWorthPoint[];
}

/**
 * Patrimônio líquido no fim de cada mês (2.8 e 2.2). O serviço passa as contas (com o dia de
 * abertura e o arquivamento), os agregados de lançamentos efetivados por conta e dia, e a
 * janela de até 60 meses.
 */
export function netWorthReport(input: {
  readonly accounts: readonly AccountBalanceInput[];
  readonly movements: readonly MovementTotal[];
  readonly fromMonth: string;
  readonly toMonth: string;
}): NetWorthReport {
  return { items: netWorthSeries(input) };
}

// ---------------------------------------------------------------------------------------
// Projeção do mês
// ---------------------------------------------------------------------------------------

export interface MonthProjectionInput {
  readonly month: string;
  /** Dia local de hoje, por parâmetro. */
  readonly today: string;
  /** Receita e despesa **efetivadas** do mês até hoje. */
  readonly incomeCents: number;
  readonly expenseCents: number;
  /** Previstos e ocorrências de recorrência até o fim do mês (sem os já efetivados). */
  readonly plannedIncomeCents: number;
  readonly plannedExpenseCents: number;
  /**
   * Despesa **variável** efetivada dos meses anteriores completos, em ordem qualquer. O
   * serviço escolhe quais entram (a média é a dos últimos três meses, pergunta 8).
   */
  readonly variableExpenseByMonth: readonly {
    readonly month: string;
    readonly totalCents: number;
  }[];
}

export interface MonthProjection {
  readonly month: string;
  readonly today: string;
  readonly incomeCents: number;
  readonly expenseCents: number;
  readonly plannedIncomeCents: number;
  readonly plannedExpenseCents: number;
  /** Despesa variável projetada para os dias que faltam. */
  readonly variableExpenseCents: number;
  readonly projectedExpenseCents: number;
  readonly projectedBalanceCents: number;
}

function assertNonNegative(value: number, message: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ValidationError(message);
  }
}

/**
 * Dias do mês que ainda faltam a partir de hoje: 0 no último dia e 0 depois do mês; mês
 * inteiro quando a projeção é de um mês futuro.
 */
function remainingDays(month: string, today: string): number {
  const total = daysInMonth(month);
  if (today < `${month}-01`) {
    return total;
  }
  if (today > endOfMonth(month)) {
    return 0;
  }
  return total - dayOfMonth(today);
}

/**
 * Projeção do mês (2.8, pergunta 8):
 *
 * `projetado = efetivado + previstos + média diária de despesa variável × dias restantes`,
 * com a média tirada dos meses que o serviço entregou (os três anteriores completos) e
 * arredondada uma vez por `divideCents`. O saldo projetado é receita − despesa projetada.
 */
export function monthProjection(input: MonthProjectionInput): MonthProjection {
  monthIndex(input.month);
  parseDay(input.today);
  assertNonNegative(input.incomeCents, 'Receita do mês inválida.');
  assertNonNegative(input.expenseCents, 'Despesa do mês inválida.');
  assertNonNegative(input.plannedIncomeCents, 'Receita prevista inválida.');
  assertNonNegative(input.plannedExpenseCents, 'Despesa prevista inválida.');
  if (input.variableExpenseByMonth.length > PROJECTION_HISTORY_MONTHS) {
    throw new ValidationError('A média de despesa variável usa no máximo três meses.');
  }

  const historyCents: number[] = [];
  let historyDays = 0;
  for (const history of input.variableExpenseByMonth) {
    monthIndex(history.month);
    assertNonNegative(history.totalCents, 'Despesa variável inválida.');
    historyCents.push(history.totalCents);
    historyDays += daysInMonth(history.month);
  }
  let totalHistory = 0;
  for (const value of historyCents) {
    totalHistory = addCents(totalHistory, value);
  }
  const perDay = historyDays === 0 ? 0 : divideCents(totalHistory, historyDays);
  const variableExpenseCents = perDay * remainingDays(input.month, input.today);
  const projectedExpenseCents = addCents(
    addCents(input.expenseCents, input.plannedExpenseCents),
    variableExpenseCents,
  );
  const projectedBalanceCents = addCents(
    addCents(input.incomeCents, input.plannedIncomeCents),
    -projectedExpenseCents,
  );
  return {
    month: input.month,
    today: input.today,
    incomeCents: input.incomeCents,
    expenseCents: input.expenseCents,
    plannedIncomeCents: input.plannedIncomeCents,
    plannedExpenseCents: input.plannedExpenseCents,
    variableExpenseCents,
    projectedExpenseCents,
    projectedBalanceCents,
  };
}

// ---------------------------------------------------------------------------------------
// Maiores gastos
// ---------------------------------------------------------------------------------------

/** Despesa já efetivada, como a lista de maiores gastos precisa vê-la (2.8). */
export interface ExpenseEntry {
  readonly transactionId: string;
  readonly day: string;
  readonly description: string;
  readonly amountCents: number;
  readonly categoryId: string | null;
  readonly accountId: string;
}

export interface TopExpensesReport {
  readonly from: string;
  readonly to: string;
  readonly items: readonly ExpenseEntry[];
}

/**
 * Maiores despesas do período (2.8), no máximo 10. Ordem: valor decrescente, depois dia
 * mais recente, depois identificador — critério estável para a tabela e o teste.
 */
export function topExpenses(input: {
  readonly from: string;
  readonly to: string;
  readonly expenses: readonly ExpenseEntry[];
  readonly limit?: number;
}): TopExpensesReport {
  parseDay(input.from);
  parseDay(input.to);
  if (input.to < input.from) {
    throw new ValidationError('O fim do período precisa ser o mesmo dia do início ou depois.');
  }
  const limit = input.limit ?? MAX_TOP_EXPENSES;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_TOP_EXPENSES) {
    throw new ValidationError(`A lista traz de 1 a ${String(MAX_TOP_EXPENSES)} despesas.`);
  }
  const items: ExpenseEntry[] = [];
  for (const expense of input.expenses) {
    parseDay(expense.day);
    if (expense.day < input.from || expense.day > input.to) {
      continue;
    }
    if (!Number.isSafeInteger(expense.amountCents) || expense.amountCents <= 0) {
      throw new ValidationError('Valor de despesa inválido.');
    }
    items.push({
      transactionId: expense.transactionId,
      day: expense.day,
      description: expense.description,
      amountCents: expense.amountCents,
      categoryId: expense.categoryId,
      accountId: expense.accountId,
    });
  }
  items.sort((left, right) => {
    if (left.amountCents !== right.amountCents) {
      return right.amountCents - left.amountCents;
    }
    if (left.day !== right.day) {
      return left.day < right.day ? 1 : -1;
    }
    return left.transactionId < right.transactionId
      ? -1
      : left.transactionId > right.transactionId
        ? 1
        : 0;
  });
  return { from: input.from, to: input.to, items: items.slice(0, limit) };
}

// ---------------------------------------------------------------------------------------
// Fluxo de caixa futuro
// ---------------------------------------------------------------------------------------

/**
 * Item previsto do fluxo (lançamento `planned` ou ocorrência de recorrência, 2.5 e 2.8). O
 * serviço só traz o que ainda não foi efetivado; o vencimento de fatura entra à parte, em
 * `statementDues`.
 */
export interface CashFlowItem {
  readonly day: string;
  readonly kind: FinanceTransactionKind;
  readonly amountCents: number;
  readonly accountId: string;
  readonly transferAccountId: string | null;
}

/** Recorrência que entra no fluxo futuro: o modelo do lançamento e a regra (2.5). */
export interface CashFlowRecurrence {
  readonly series: FinanceRecurrenceSeries;
  readonly kind: FinanceTransactionKind;
  readonly amountCents: number;
  readonly accountId: string;
  readonly transferAccountId: string | null;
}

export interface CashFlowPoint {
  readonly day: string;
  readonly balanceCents: number;
  readonly inflowCents: number;
  readonly outflowCents: number;
}

export interface CashFlowReport {
  readonly from: string;
  readonly to: string;
  readonly initialBalanceCents: number;
  readonly items: readonly CashFlowPoint[];
}

function cashEffect(
  item: CashFlowItem,
  accounts: ReadonlyMap<string, AccountBalanceInput>,
): number {
  const account = accounts.get(item.accountId);
  if (account === undefined) {
    throw new ValidationError('Lançamento previsto numa conta desconhecida.');
  }
  if (item.kind === 'adjustment') {
    if (!Number.isSafeInteger(item.amountCents) || item.amountCents === 0) {
      throw new ValidationError('Ajuste previsto inválido.');
    }
    return account.kind === 'credit_card' ? 0 : item.amountCents;
  }
  if (!Number.isSafeInteger(item.amountCents) || item.amountCents <= 0) {
    throw new ValidationError('Valor previsto inválido.');
  }
  if (item.kind === 'income') {
    return account.kind === 'credit_card' ? 0 : item.amountCents;
  }
  if (item.kind === 'expense') {
    // Despesa no cartão não tira dinheiro agora: ela vira dívida e só sai no pagamento da
    // fatura, que entra em `statementDues`.
    return account.kind === 'credit_card' ? 0 : -item.amountCents;
  }
  // Transferência: sai da origem em dinheiro e entra no destino em dinheiro; entre duas
  // contas de dinheiro o efeito líquido é zero.
  const transferAccountId = item.transferAccountId;
  if (transferAccountId === null) {
    throw new ValidationError('Transferência prevista sem a conta de destino.');
  }
  if (transferAccountId === item.accountId) {
    throw new ValidationError('A conta de destino precisa ser diferente da origem.');
  }
  const destination = accounts.get(transferAccountId);
  if (destination === undefined) {
    throw new ValidationError('Transferência prevista para uma conta desconhecida.');
  }
  let effect = 0;
  if (account.kind !== 'credit_card') {
    effect -= item.amountCents;
  }
  if (destination.kind !== 'credit_card') {
    effect += item.amountCents;
  }
  return effect;
}

/**
 * Fluxo de caixa futuro dia a dia (2.8): saldo das contas **não-cartão** de `from` a `to`,
 * com os previstos (`items`), as ocorrências de recorrência (`recurrences`) e os vencimentos
 * de fatura (`statementDues`). A janela vai até 365 dias (6.4). O saldo inicial é o das
 * contas não-cartão no dia anterior a `from`, calculado do agregado **por conta** — uma linha
 * por conta e tipo, sem a série diária, que o gráfico não usa (5.4).
 *
 * O serviço precisa agregar: o saldo de partida por conta até `from − 1` (`accountTotals`,
 * já sem os lançamentos anteriores ao dia de abertura de cada conta), lançamentos `planned`
 * ainda não efetivados, recorrências ativas (a pausa e o fim já estão na série) e as faturas
 * em aberto com o vencimento e o valor. Conta aberta dentro da janela entra com o saldo
 * inicial no próprio dia de abertura (QA-5-05). Item fora da janela é ignorado (o serviço pode
 * entregar ocorrências de um horizonte maior). Despesa no cartão não mexe no caixa; o
 * pagamento da fatura, sim.
 */
export function cashFlow(input: {
  readonly accounts: readonly AccountBalanceInput[];
  readonly accountTotals: readonly AccountMovementTotal[];
  readonly from: string;
  readonly to: string;
  readonly items?: readonly CashFlowItem[];
  readonly recurrences?: readonly CashFlowRecurrence[];
  readonly statementDues?: readonly { readonly day: string; readonly amountCents: number }[];
}): CashFlowReport {
  parseDay(input.from);
  parseDay(input.to);
  const span = daysBetween(input.from, input.to);
  if (span < 0) {
    throw new ValidationError('O fim da janela precisa ser o mesmo dia do início ou depois.');
  }
  if (span + 1 > LIMITS.financeCashFlowDays) {
    throw new ValidationError(
      `O fluxo de caixa cobre no máximo ${String(LIMITS.financeCashFlowDays)} dias.`,
    );
  }

  const accounts = new Map(input.accounts.map((account) => [account.accountId, account]));
  const daily = new Map<string, { inflowCents: number; outflowCents: number }>();
  const addEffect = (day: string, effect: number): void => {
    if (day < input.from || day > input.to) {
      return;
    }
    const current = daily.get(day) ?? { inflowCents: 0, outflowCents: 0 };
    if (effect >= 0) {
      current.inflowCents = addCents(current.inflowCents, effect);
    } else {
      current.outflowCents = addCents(current.outflowCents, -effect);
    }
    daily.set(day, current);
  };

  for (const item of input.items ?? []) {
    parseDay(item.day);
    addEffect(item.day, cashEffect(item, accounts));
  }
  for (const recurrence of input.recurrences ?? []) {
    for (const day of occurrences(recurrence.series, input.from, input.to)) {
      addEffect(
        day,
        cashEffect(
          {
            day,
            kind: recurrence.kind,
            amountCents: recurrence.amountCents,
            accountId: recurrence.accountId,
            transferAccountId: recurrence.transferAccountId,
          },
          accounts,
        ),
      );
    }
  }
  for (const due of input.statementDues ?? []) {
    parseDay(due.day);
    assertNonNegative(due.amountCents, 'Vencimento de fatura inválido.');
    addEffect(due.day, -due.amountCents);
  }

  let balance = nonCardBalanceFromTotals(
    input.accounts,
    input.accountTotals,
    addDays(input.from, -1),
  );
  const initialBalanceCents = balance;
  /*
   * Conta aberta **dentro** da janela (QA-5-05): no dia anterior ela ainda não existia, então
   * o saldo de partida não a enxerga. O saldo inicial dela entra no caixa no próprio dia de
   * abertura — como dinheiro que chega, não como movimento de lançamento —, do mesmo jeito
   * que `netWorthSeries` soma a abertura no mês dela. Conta aberta antes de `from` já está no
   * saldo de partida; cartão não entra no fluxo de caixa.
   */
  const openingByDay = new Map<string, number>();
  for (const account of input.accounts) {
    if (account.kind === 'credit_card') continue;
    if (account.openingDay < input.from || account.openingDay > input.to) continue;
    openingByDay.set(
      account.openingDay,
      addCents(openingByDay.get(account.openingDay) ?? 0, account.openingBalanceCents),
    );
  }
  const points: CashFlowPoint[] = [];
  for (let day = input.from; day <= input.to; day = addDays(day, 1)) {
    const movement = daily.get(day) ?? { inflowCents: 0, outflowCents: 0 };
    const opening = openingByDay.get(day) ?? 0;
    balance = addCents(
      balance,
      addCents(opening, addCents(movement.inflowCents, -movement.outflowCents)),
    );
    points.push({
      day,
      balanceCents: balance,
      inflowCents: movement.inflowCents,
      outflowCents: movement.outflowCents,
    });
  }
  return { from: input.from, to: input.to, initialBalanceCents, items: points };
}
