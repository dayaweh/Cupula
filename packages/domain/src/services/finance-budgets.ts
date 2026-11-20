import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import { LIMITS, MONEY_MAX_CENTS } from '@cupula/contracts';
import type { FinanceBudgetMonth } from '@cupula/contracts';
import {
  financeAccounts,
  financeBudgetAlerts,
  financeBudgets,
  financeCategories,
  financeTransactions,
  newId,
  notifications,
  scoped,
  touch,
} from '@cupula/db';
import type { CupulaDatabase, FinanceBudget as FinanceBudgetRow } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError, ValidationError } from '../errors.ts';
import { budgetMonth, effectiveBudget, thresholdReached } from '../finance/budgets.ts';
import type { BudgetRule, BudgetThreshold } from '../finance/budgets.ts';
import type { CategoryNode, CategoryTotal } from '../finance/categories.ts';
import { addCents } from '../finance/money.ts';
import { endOfMonth, monthIndex } from '../finance/months.ts';

const CATEGORY_MESSAGE = 'Categoria não encontrada.';
const KIND_MESSAGE = 'O orçamento é só para categoria de despesa.';
const AMOUNT_MESSAGE = `O orçamento vai de zero a ${String(MONEY_MAX_CENTS)} centavos.`;

export interface BudgetAlertChange {
  readonly categoryId: string;
  readonly month: string;
}

export interface FinanceBudgetsService {
  month(ctx: Ctx, month: string): FinanceBudgetMonth;
  setDefault(
    ctx: Ctx,
    categoryId: string,
    amountCents: number,
    startMonth: string,
  ): FinanceBudgetMonth;
  setMonth(
    ctx: Ctx,
    categoryId: string,
    month: string,
    amountCents: number | null,
  ): FinanceBudgetMonth;
  checkBudgetAlerts(ctx: Ctx, change: BudgetAlertChange): void;
}

export function financeExpenseCategories(db: CupulaDatabase, userId: string): CategoryNode[] {
  return db
    .select({
      categoryId: financeCategories.id,
      name: financeCategories.name,
      parentId: financeCategories.parentId,
    })
    .from(financeCategories)
    .where(and(scoped(financeCategories, userId), eq(financeCategories.kind, 'expense')))
    .orderBy(
      asc(financeCategories.position),
      asc(financeCategories.createdAt),
      asc(financeCategories.id),
    )
    .limit(LIMITS.financeCategories)
    .all();
}

function expenseTotals(
  db: CupulaDatabase,
  userId: string,
  month: string,
  status: 'all' | 'cleared',
  categoryIds?: readonly string[],
): CategoryTotal[] {
  monthIndex(month);
  if (categoryIds !== undefined && categoryIds.length === 0) {
    return [];
  }
  const statusFilter = status === 'cleared' ? eq(financeTransactions.status, 'cleared') : undefined;
  const categoryFilter =
    categoryIds === undefined
      ? undefined
      : inArray(financeTransactions.categoryId, [...categoryIds]);
  const selectTotal = {
    categoryId: financeTransactions.categoryId,
    totalCents: sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`,
  };

  const cardIds = db
    .select({ id: financeAccounts.id })
    .from(financeAccounts)
    .where(and(eq(financeAccounts.userId, userId), eq(financeAccounts.kind, 'credit_card')))
    .all()
    .map((row) => row.id);
  const cardIdList = sql.join(
    cardIds.map((cardId) => sql`${cardId}`),
    sql`, `,
  );
  const categoryIdList =
    categoryIds === undefined
      ? sql``
      : sql`and category_id in (${sql.join(
          categoryIds.map((categoryId) => sql`${categoryId}`),
          sql`, `,
        )})`;
  const statusCondition = status === 'cleared' ? sql`and status = 'cleared'` : sql``;

  const cardRows =
    cardIds.length === 0
      ? []
      : db.all<{ categoryId: string | null; totalCents: number }>(sql`
          select category_id as "categoryId",
            coalesce(sum(amount_cents), 0) as "totalCents"
          from finance_transactions indexed by finance_transactions_statement_idx
          where user_id = ${userId}
            and deleted_at is null
            and kind = 'expense'
            ${statusCondition}
            ${categoryIdList}
            and account_id in (${cardIdList})
            and statement_month = ${month}
          group by category_id
        `);

  const dayRows = db
    .select(selectTotal)
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        eq(financeTransactions.kind, 'expense'),
        statusFilter,
        categoryFilter,
        isNull(financeTransactions.statementMonth),
        gte(financeTransactions.day, `${month}-01`),
        lte(financeTransactions.day, endOfMonth(month)),
      ),
    )
    .groupBy(financeTransactions.categoryId)
    .all();

  const totals = new Map<string, number>();
  for (const row of [...cardRows, ...dayRows]) {
    if (row.categoryId === null) {
      continue;
    }
    totals.set(row.categoryId, addCents(totals.get(row.categoryId) ?? 0, row.totalCents));
  }
  return [...totals].map(([categoryId, totalCents]) => ({ categoryId, totalCents }));
}

export function financeExpenseTotals(
  db: CupulaDatabase,
  userId: string,
  month: string,
  status: 'all' | 'cleared' = 'all',
): CategoryTotal[] {
  return expenseTotals(db, userId, month, status);
}

function budgetRules(
  db: CupulaDatabase,
  userId: string,
  categoryIds?: readonly string[],
): BudgetRule[] {
  return db
    .select()
    .from(financeBudgets)
    .where(
      and(
        eq(financeBudgets.userId, userId),
        or(isNull(financeBudgets.deletedAt), isNull(financeBudgets.month)),
        categoryIds === undefined
          ? undefined
          : inArray(financeBudgets.categoryId, [...categoryIds]),
      ),
    )
    .all()
    .map((row) => ({
      categoryId: row.categoryId,
      month: row.month,
      startMonth: row.startMonth,
      amountCents: row.amountCents,
    }));
}

function findCategoryRow(db: CupulaDatabase, userId: string, categoryId: string) {
  const row = db
    .select()
    .from(financeCategories)
    .where(and(scoped(financeCategories, userId), eq(financeCategories.id, categoryId)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(CATEGORY_MESSAGE);
  }
  if (row.kind !== 'expense') {
    throw new ValidationError(KIND_MESSAGE);
  }
  return row;
}

function findBudgetRow(
  db: CupulaDatabase,
  userId: string,
  categoryId: string,
  month: string | null,
): FinanceBudgetRow | undefined {
  return db
    .select()
    .from(financeBudgets)
    .where(
      and(
        scoped(financeBudgets, userId),
        eq(financeBudgets.categoryId, categoryId),
        month === null ? isNull(financeBudgets.month) : eq(financeBudgets.month, month),
      ),
    )
    .get();
}

function assertAmount(amountCents: number): void {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0 || amountCents > MONEY_MAX_CENTS) {
    throw new ValidationError(AMOUNT_MESSAGE);
  }
}

const MONTH_NAMES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

function monthLabel(month: string): string {
  const name = MONTH_NAMES[monthIndex(month) % 12] ?? month;
  return `${name} de ${month.slice(0, 4)}`;
}

export function createFinanceBudgetsService(core: Core): FinanceBudgetsService {
  const { db } = core;

  function monthView(ctx: Ctx, month: string): FinanceBudgetMonth {
    monthIndex(month);
    const categories = financeExpenseCategories(db, ctx.userId);
    const known = new Set(categories.map((category) => category.categoryId));
    const rules = budgetRules(db, ctx.userId).filter((rule) => known.has(rule.categoryId));
    const totals = financeExpenseTotals(db, ctx.userId, month).filter((total) =>
      known.has(total.categoryId),
    );
    const view = budgetMonth({ month, categories, rules, totals });
    return {
      month: view.month,
      items: view.items.map((item) => ({ ...item })),
      totalBudgetCents: view.totalBudgetCents,
      totalSpentCents: view.totalSpentCents,
    };
  }

  function keepVersion(
    userId: string,
    categoryId: string,
    startMonth: string,
    amountCents: number,
    now: number,
  ): void {
    const previous = db
      .select()
      .from(financeBudgets)
      .where(
        and(
          eq(financeBudgets.userId, userId),
          eq(financeBudgets.categoryId, categoryId),
          isNull(financeBudgets.month),
          eq(financeBudgets.startMonth, startMonth),
          isNotNull(financeBudgets.deletedAt),
        ),
      )
      .get();
    if (previous === undefined) {
      db.insert(financeBudgets)
        .values({
          id: newId(),
          userId,
          createdAt: now,
          updatedAt: now,
          deletedAt: now,
          categoryId,
          month: null,
          startMonth,
          amountCents,
        })
        .run();
      return;
    }
    if (previous.amountCents !== amountCents) {
      db.update(financeBudgets)
        .set({ amountCents, ...touch(now) })
        .where(eq(financeBudgets.id, previous.id))
        .run();
    }
  }

  function writeDefault(
    ctx: Ctx,
    categoryId: string,
    amountCents: number,
    startMonth: string,
  ): FinanceBudgetMonth {
    const live = findBudgetRow(db, ctx.userId, categoryId, null);
    const id = live?.id ?? newId();
    return core.mutate(
      ctx,
      {
        action: live === undefined ? 'create' : 'update',
        entityType: 'finance_budget',
        entityId: id,
        summary: live === undefined ? 'Orçamento padrão definido' : 'Orçamento padrão alterado',
      },
      () => {
        const now = ctx.now();
        if (live === undefined) {
          db.insert(financeBudgets)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              categoryId,
              month: null,
              startMonth,
              amountCents,
            })
            .run();
        } else {
          if (live.startMonth !== startMonth) {
            keepVersion(ctx.userId, categoryId, live.startMonth, live.amountCents, now);
          }
          db.update(financeBudgets)
            .set({ amountCents, startMonth, ...touch(now) })
            .where(and(scoped(financeBudgets, ctx.userId), eq(financeBudgets.id, live.id)))
            .run();
        }
        return monthView(ctx, startMonth);
      },
    );
  }

  function writeMonthBudget(
    ctx: Ctx,
    categoryId: string,
    month: string,
    amountCents: number,
  ): FinanceBudgetMonth {
    const existing = findBudgetRow(db, ctx.userId, categoryId, month);
    const id = existing?.id ?? newId();
    return core.mutate(
      ctx,
      {
        action: existing === undefined ? 'create' : 'update',
        entityType: 'finance_budget',
        entityId: id,
        summary: 'Ajuste de orçamento definido',
      },
      () => {
        const now = ctx.now();
        if (existing === undefined) {
          db.insert(financeBudgets)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              categoryId,
              month,
              startMonth: month,
              amountCents,
            })
            .run();
        } else {
          db.update(financeBudgets)
            .set({ amountCents, ...touch(now) })
            .where(and(scoped(financeBudgets, ctx.userId), eq(financeBudgets.id, existing.id)))
            .run();
        }
        return monthView(ctx, month);
      },
    );
  }

  function spentOf(totals: readonly CategoryTotal[], ids: ReadonlySet<string>): number {
    let total = 0;
    for (const item of totals) {
      if (ids.has(item.categoryId)) {
        total = addCents(total, item.totalCents);
      }
    }
    return total;
  }

  function writeAlert(
    ctx: Ctx,
    categoryId: string,
    categoryName: string,
    month: string,
    threshold: BudgetThreshold,
  ): void {
    const now = ctx.now();
    db.insert(financeBudgetAlerts)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        categoryId,
        month,
        threshold,
      })
      .run();
    db.insert(notifications)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        title: `Orçamento de ${categoryName}: ${String(threshold)}%`,
        body: `O gasto de ${categoryName} chegou a ${String(threshold)}% do orçamento de ${monthLabel(month)}.`,
        link: '/financas/orcamento',
      })
      .run();
  }

  return {
    month(ctx, month) {
      return monthView(ctx, month);
    },

    setDefault(ctx, categoryId, amountCents, startMonth) {
      monthIndex(startMonth);
      assertAmount(amountCents);
      findCategoryRow(db, ctx.userId, categoryId);
      return writeDefault(ctx, categoryId, amountCents, startMonth);
    },

    setMonth(ctx, categoryId, month, amountCents) {
      monthIndex(month);
      findCategoryRow(db, ctx.userId, categoryId);
      const existing = findBudgetRow(db, ctx.userId, categoryId, month);

      if (amountCents === null) {
        if (existing === undefined) {
          return monthView(ctx, month);
        }
        const now = ctx.now();
        return core.mutate(
          ctx,
          {
            action: 'delete',
            entityType: 'finance_budget',
            entityId: existing.id,
            summary: 'Ajuste de orçamento removido',
          },
          () => {
            db.update(financeBudgets)
              .set({ deletedAt: now, ...touch(now) })
              .where(and(scoped(financeBudgets, ctx.userId), eq(financeBudgets.id, existing.id)))
              .run();
            return monthView(ctx, month);
          },
        );
      }

      assertAmount(amountCents);
      return writeMonthBudget(ctx, categoryId, month, amountCents);
    },

    checkBudgetAlerts(ctx, change) {
      monthIndex(change.month);
      const categories = financeExpenseCategories(db, ctx.userId);
      const byId = new Map(categories.map((node) => [node.categoryId, node]));
      const category = byId.get(change.categoryId);
      if (category === undefined) {
        return;
      }

      const candidates = [category.categoryId];
      if (category.parentId !== null && byId.has(category.parentId)) {
        candidates.push(category.parentId);
      }

      const rules = budgetRules(db, ctx.userId, candidates);
      const withBudget = candidates.filter(
        (candidateId) => effectiveBudget(rules, candidateId, change.month) !== null,
      );
      if (withBudget.length === 0) {
        return;
      }

      const childrenByParent = new Map<string, string[]>();
      for (const node of categories) {
        if (node.parentId === null) {
          continue;
        }
        const list = childrenByParent.get(node.parentId) ?? [];
        list.push(node.categoryId);
        childrenByParent.set(node.parentId, list);
      }

      const ids = new Set<string>();
      for (const candidateId of withBudget) {
        ids.add(candidateId);
        for (const child of childrenByParent.get(candidateId) ?? []) {
          ids.add(child);
        }
      }
      const totals = expenseTotals(db, ctx.userId, change.month, 'all', [...ids]);

      const sent = new Set(
        db
          .select({
            categoryId: financeBudgetAlerts.categoryId,
            threshold: financeBudgetAlerts.threshold,
          })
          .from(financeBudgetAlerts)
          .where(
            and(
              scoped(financeBudgetAlerts, ctx.userId),
              eq(financeBudgetAlerts.month, change.month),
              inArray(financeBudgetAlerts.categoryId, withBudget),
            ),
          )
          .all()
          .map((row) => `${row.categoryId}#${String(row.threshold)}`),
      );

      for (const candidateId of withBudget) {
        const budgetCents = effectiveBudget(rules, candidateId, change.month);
        if (budgetCents === null) {
          continue;
        }
        const candidateIds = new Set<string>([
          candidateId,
          ...(childrenByParent.get(candidateId) ?? []),
        ]);
        const spentCents = spentOf(totals, candidateIds);
        const reached = thresholdReached(spentCents, budgetCents);
        if (reached === null) {
          continue;
        }
        const name = byId.get(candidateId)?.name ?? category.name;
        const thresholds: readonly BudgetThreshold[] = reached === 100 ? [80, 100] : [80];
        for (const threshold of thresholds) {
          const key = `${candidateId}#${String(threshold)}`;
          if (sent.has(key)) {
            continue;
          }
          writeAlert(ctx, candidateId, name, change.month, threshold);
          sent.add(key);
        }
      }
    },
  };
}
