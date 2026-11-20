import { ValidationError } from '../errors.ts';
import type { CategoryNode, CategoryTotal } from './categories.ts';
import { parentTotals } from './categories.ts';
import { addCents, percentOf } from './money.ts';
import { monthIndex } from './months.ts';

export type BudgetThreshold = 80 | 100;

export interface BudgetRule {
  readonly categoryId: string;
  readonly month: string | null;
  readonly startMonth: string;
  readonly amountCents: number;
}

export interface BudgetBreakdown {
  readonly budgetCents: number;
  readonly defaultCents: number | null;
  readonly monthCents: number | null;
}

export interface BudgetMonthItem {
  readonly categoryId: string;
  readonly categoryName: string;
  readonly budgetCents: number;
  readonly defaultCents: number | null;
  readonly monthCents: number | null;
  readonly spentCents: number;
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

function reached(spentCents: number, budgetCents: number, threshold: BudgetThreshold): boolean {
  if (budgetCents <= 0) {
    return spentCents > 0;
  }
  return spentCents * 100 >= budgetCents * threshold;
}

export function budgetBreakdown(
  rules: readonly BudgetRule[],
  categoryId: string,
  month: string,
): BudgetBreakdown | null {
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
  const budgetCents = adjustment ?? defaultAmount;
  if (budgetCents === null) {
    return null;
  }
  return { budgetCents, defaultCents: defaultAmount, monthCents: adjustment };
}

export function effectiveBudget(
  rules: readonly BudgetRule[],
  categoryId: string,
  month: string,
): number | null {
  return budgetBreakdown(rules, categoryId, month)?.budgetCents ?? null;
}

function budgetPercent(spentCents: number, budgetCents: number): number {
  if (budgetCents <= 0) {
    return spentCents > 0 ? 100 : 0;
  }
  return percentOf(spentCents, budgetCents);
}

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

export function budgetProgress(budgetCents: number, spentCents: number): BudgetProgress {
  assertCents(spentCents, 'Gasto inválido.');
  assertCents(budgetCents, 'Orçamento inválido.');
  return {
    percent: budgetPercent(spentCents, budgetCents),
    thresholdReached: thresholdReached(spentCents, budgetCents),
  };
}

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
    const breakdown = budgetBreakdown(input.rules, categoryId, input.month);
    if (breakdown === null) {
      continue;
    }
    const spentCents =
      category.parentId === null ? (spent.get(categoryId) ?? 0) : (direct.get(categoryId) ?? 0);
    const progress = budgetProgress(breakdown.budgetCents, spentCents);
    items.push({
      categoryId,
      categoryName: category.name,
      budgetCents: breakdown.budgetCents,
      defaultCents: breakdown.defaultCents,
      monthCents: breakdown.monthCents,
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
  const budgeted = new Set(items.map((item) => item.categoryId));
  for (const item of items) {
    const category = byId.get(item.categoryId);
    if (category !== undefined && category.parentId !== null && budgeted.has(category.parentId)) {
      continue;
    }
    totalBudgetCents = addCents(totalBudgetCents, item.budgetCents);
    totalSpentCents = addCents(totalSpentCents, item.spentCents);
  }
  return { month: input.month, items, totalBudgetCents, totalSpentCents };
}
