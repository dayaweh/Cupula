import { ValidationError } from '../errors.ts';
import type { CategoryNode, CategoryTotal } from './categories.ts';
import { parentTotals } from './categories.ts';
import { addCents, percentOf } from './money.ts';
import { monthIndex } from './months.ts';

/**
 * Orçamento mensal por categoria de despesa (contrato da fase 5, seção 2.6).
 *
 * Módulo **puro**: as regras chegam prontas do banco e o gasto chega como **total agregado
 * por categoria** (o serviço soma despesas efetivadas e previstas do mês, incluindo as
 * subcategorias; a parcela de cartão conta no mês da fatura, `statement_month`). Aqui ficam:
 *
 * - **orçado efetivo do mês**: o ajuste daquele mês vence; sem ajuste, vale o padrão com o
 *   maior `startMonth` que já começou. Padrão novo não reescreve meses antigos;
 * - **progresso**: gasto ÷ orçado; orçamento zerado com gasto é 100 %, não divisão por zero;
 * - **limiares cruzados**: 80 % e 100 %, comparados em centavos inteiros (sem ponto
 *   flutuante) para o aviso do sino não repetir nem atrasar. O limite é o maior limiar
 *   atingido; `crossedThreshold` devolve o limiar **novo** entre o gasto antigo e o novo,
 *   que é o que o serviço grava em `finance_budget_alerts` (único por categoria, mês e
 *   limiar).
 */

/** Limiar de alerta de orçamento (2.6). */
export type BudgetThreshold = 80 | 100;

/** Orçamento como o banco o guarda (3.1): `month` nulo é o padrão a partir de `startMonth`. */
export interface BudgetRule {
  readonly categoryId: string;
  /** Mês do ajuste (`AAAA-MM`), ou nulo no padrão. */
  readonly month: string | null;
  /** Primeiro mês em que o padrão vale (`AAAA-MM`); ignorado no ajuste. */
  readonly startMonth: string;
  readonly amountCents: number;
}

/** Linha do painel de orçamento do mês (2.6). */
export interface BudgetMonthItem {
  readonly categoryId: string;
  readonly categoryName: string;
  readonly budgetCents: number;
  readonly spentCents: number;
  /** Gasto ÷ orçado em pontos percentuais, com duas casas; passa de 100 quando estoura. */
  readonly percent: number;
  readonly thresholdReached: BudgetThreshold | null;
}

export interface BudgetMonth {
  readonly month: string;
  readonly items: readonly BudgetMonthItem[];
  readonly totalBudgetCents: number;
  readonly totalSpentCents: number;
}

export interface BudgetProgress {
  readonly percent: number;
  readonly thresholdReached: BudgetThreshold | null;
}

function assertCents(value: number, message: string, allowZero = true): void {
  if (!Number.isSafeInteger(value) || value < 0 || (!allowZero && value === 0)) {
    throw new ValidationError(message);
  }
}

function assertMonth(month: string): void {
  monthIndex(month);
}

/** Limiar atingido com o gasto informado, em comparação inteira (2.6). */
function reached(spentCents: number, budgetCents: number, threshold: BudgetThreshold): boolean {
  if (budgetCents <= 0) {
    return spentCents > 0;
  }
  return spentCents * 100 >= budgetCents * threshold;
}

/**
 * Orçado efetivo de uma categoria no mês (2.6), ou nulo quando não há padrão nem ajuste.
 * O ajuste exato do mês vence o padrão, mesmo que o padrão tenha começado depois. Entre
 * vários padrões, vale o de `startMonth` mais recente que já começou.
 */
export function effectiveBudget(
  rules: readonly BudgetRule[],
  categoryId: string,
  month: string,
): number | null {
  assertMonth(month);
  let adjustment: number | null = null;
  let defaultAmount: number | null = null;
  let defaultStart = '';
  for (const rule of rules) {
    assertCents(rule.amountCents, 'Valor de orçamento inválido.');
    assertMonth(rule.startMonth);
    if (rule.categoryId !== categoryId) {
      continue;
    }
    if (rule.month !== null) {
      assertMonth(rule.month);
      if (rule.month === month) {
        if (adjustment !== null) {
          throw new ValidationError('Orçamento repetido para a categoria no mês.');
        }
        adjustment = rule.amountCents;
      }
      continue;
    }
    if (rule.startMonth <= month && rule.startMonth > defaultStart) {
      defaultAmount = rule.amountCents;
      defaultStart = rule.startMonth;
    }
  }
  return adjustment ?? defaultAmount;
}

/** Percentual do orçamento consumido, com duas casas (2.6). */
function budgetPercent(spentCents: number, budgetCents: number): number {
  if (budgetCents <= 0) {
    return spentCents > 0 ? 100 : 0;
  }
  return percentOf(spentCents, budgetCents);
}

/** Maior limiar atingido pelo gasto (2.6); nulo abaixo de 80 %. */
export function thresholdReached(spentCents: number, budgetCents: number): BudgetThreshold | null {
  assertCents(spentCents, 'Gasto inválido.');
  assertCents(budgetCents, 'Orçamento inválido.');
  if (reached(spentCents, budgetCents, 100)) {
    return 100;
  }
  if (reached(spentCents, budgetCents, 80)) {
    return 80;
  }
  return null;
}

/**
 * Progresso do orçamento (2.6). Orçamento zero com gasto é 100 % e limiar 100, para a tela
 * e o aviso concordarem; sem gasto, zero e nenhum limiar.
 */
export function budgetProgress(budgetCents: number, spentCents: number): BudgetProgress {
  assertCents(spentCents, 'Gasto inválido.');
  assertCents(budgetCents, 'Orçamento inválido.');
  return {
    percent: budgetPercent(spentCents, budgetCents),
    thresholdReached: thresholdReached(spentCents, budgetCents),
  };
}

/**
 * Limiar **novo** cruzado entre o gasto antigo e o novo (2.6): devolve 100 quando o gasto
 * passou de 100 %, 80 quando cruzou só os 80 %, e nulo quando não houve cruzamento para
 * cima. Editar um lançamento para baixo nunca "descruza" um aviso já gravado.
 */
export function crossedThreshold(
  beforeCents: number,
  afterCents: number,
  budgetCents: number,
): BudgetThreshold | null {
  assertCents(beforeCents, 'Gasto inválido.');
  assertCents(afterCents, 'Gasto inválido.');
  assertCents(budgetCents, 'Orçamento inválido.');
  if (reached(afterCents, budgetCents, 100) && !reached(beforeCents, budgetCents, 100)) {
    return 100;
  }
  if (reached(afterCents, budgetCents, 80) && !reached(beforeCents, budgetCents, 80)) {
    return 80;
  }
  return null;
}

/**
 * Painel do orçamento do mês (2.6): uma linha por categoria com orçado efetivo, com o gasto
 * das subcategorias somado na mãe, progresso e limiar. Orçamento definido numa subcategoria
 * usa o gasto dela mesma (não herda o da mãe, e a mãe não conta a filha duas vezes). A ordem
 * é por nome (pt-BR), estável por identificador; os totais somam só as categorias com
 * orçamento.
 */
export function budgetMonth(input: {
  readonly month: string;
  readonly categories: readonly CategoryNode[];
  readonly rules: readonly BudgetRule[];
  readonly totals: readonly CategoryTotal[];
}): BudgetMonth {
  assertMonth(input.month);
  const spent = parentTotals(input.categories, input.totals);
  const direct = new Map<string, number>();
  for (const total of input.totals) {
    direct.set(total.categoryId, addCents(direct.get(total.categoryId) ?? 0, total.totalCents));
  }
  const byId = new Map(input.categories.map((category) => [category.categoryId, category]));
  const categoryIds = new Set(input.rules.map((rule) => rule.categoryId));
  const items: BudgetMonthItem[] = [];

  for (const categoryId of categoryIds) {
    const category = byId.get(categoryId);
    if (category === undefined) {
      throw new ValidationError('Orçamento de categoria desconhecida.');
    }
    const budgetCents = effectiveBudget(input.rules, categoryId, input.month);
    if (budgetCents === null) {
      continue;
    }
    const spentCents =
      category.parentId === null ? (spent.get(categoryId) ?? 0) : (direct.get(categoryId) ?? 0);
    const progress = budgetProgress(budgetCents, spentCents);
    items.push({
      categoryId,
      categoryName: category.name,
      budgetCents,
      spentCents,
      percent: progress.percent,
      thresholdReached: progress.thresholdReached,
    });
  }

  items.sort((left, right) => {
    const byName = left.categoryName.localeCompare(right.categoryName, 'pt-BR');
    return byName !== 0 ? byName : left.categoryId < right.categoryId ? -1 : 1;
  });

  let totalBudgetCents = 0;
  let totalSpentCents = 0;
  for (const item of items) {
    totalBudgetCents = addCents(totalBudgetCents, item.budgetCents);
    totalSpentCents = addCents(totalSpentCents, item.spentCents);
  }
  return { month: input.month, items, totalBudgetCents, totalSpentCents };
}
