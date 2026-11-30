import { and, asc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import type { HomeFinance, HomeGoals } from '@cupula/contracts';
import { LIMITS } from '@cupula/contracts';
import { financeAccounts, financeRecurrences, financeTransactions, scoped } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { addDays, formatDay } from '../calendar-time.ts';
import { occurrences } from '../finance/recurrences.ts';
import type { FinanceRecurrenceSeries } from '../finance/recurrences.ts';
import type { FinanceBudgetsService } from './finance-budgets.ts';
import type { FinanceReportsService } from './finance-reports.ts';
import type { GoalsService } from './goals.ts';
import { userTimeZone } from './settings.ts';

export interface HomeServiceDeps {
  readonly budgets: FinanceBudgetsService;
  readonly reports: FinanceReportsService;
  readonly goals: GoalsService;
}

export interface HomeService {
  finance(ctx: Ctx): HomeFinance | null;
  goals(ctx: Ctx): HomeGoals;
}

const UPCOMING_DAYS = 7;
const UPCOMING_LIMIT = 3;

function nextMonth(month: string): string {
  const year = Number(month.slice(0, 4));
  const number = Number(month.slice(5, 7));
  const nextYear = number === 12 ? year + 1 : year;
  const nextNumber = number === 12 ? 1 : number + 1;
  return `${String(nextYear)}-${String(nextNumber).padStart(2, '0')}-01`;
}

export function createHomeService(core: Core, deps: HomeServiceDeps): HomeService {
  const { db } = core;

  return {
    finance(ctx) {
      const timeZone = userTimeZone(db, ctx.userId);
      const today = formatDay(ctx.now(), timeZone);
      const month = today.slice(0, 7);
      const account = db
        .select({ id: financeAccounts.id })
        .from(financeAccounts)
        .where(scoped(financeAccounts, ctx.userId))
        .get();
      if (account === undefined) {
        return null;
      }

      const start = `${month}-01`;
      const end = nextMonth(month);
      const spentRow = db
        .select({ total: sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)` })
        .from(financeTransactions)
        .where(
          and(
            scoped(financeTransactions, ctx.userId),
            eq(financeTransactions.kind, 'expense'),
            eq(financeTransactions.status, 'cleared'),
            gte(financeTransactions.day, start),
            lte(financeTransactions.day, addDays(end, -1)),
          ),
        )
        .get();
      const budget = deps.budgets.month(ctx, month);
      const categories = [...budget.items]
        .filter((item) => item.budgetCents > 0)
        .sort((left, right) => {
          if (left.percent !== right.percent) {
            return right.percent - left.percent;
          }
          const byName = left.categoryName.localeCompare(right.categoryName, 'pt-BR');
          return byName !== 0 ? byName : left.categoryId.localeCompare(right.categoryId);
        })
        .slice(0, 3);

      const until = addDays(today, UPCOMING_DAYS);
      const bills = db
        .select({
          day: financeTransactions.day,
          description: financeTransactions.description,
          amountCents: financeTransactions.amountCents,
          accountId: financeTransactions.accountId,
          kind: financeTransactions.kind,
        })
        .from(financeTransactions)
        .where(
          and(
            scoped(financeTransactions, ctx.userId),
            eq(financeTransactions.status, 'planned'),
            inArray(financeTransactions.kind, ['income', 'expense']),
            gte(financeTransactions.day, today),
            lte(financeTransactions.day, until),
          ),
        )
        .orderBy(
          asc(financeTransactions.day),
          asc(financeTransactions.createdAt),
          asc(financeTransactions.id),
        )
        .all()
        .map((row) => ({
          day: row.day,
          description: row.description,
          amountCents: row.amountCents,
          accountId: row.accountId,
          kind: row.kind === 'income' ? ('income' as const) : ('expense' as const),
        }));
      const recurring = db
        .select()
        .from(financeRecurrences)
        .where(scoped(financeRecurrences, ctx.userId))
        .orderBy(asc(financeRecurrences.createdAt), asc(financeRecurrences.id))
        .limit(LIMITS.financeRecurrences)
        .all();
      if (recurring.length > 0) {
        const materialized = new Set(
          db
            .select({
              recurrenceId: financeTransactions.recurrenceId,
              occurrenceDay: financeTransactions.occurrenceDay,
            })
            .from(financeTransactions)
            .where(
              and(
                scoped(financeTransactions, ctx.userId),
                inArray(
                  financeTransactions.recurrenceId,
                  recurring.map((row) => row.id),
                ),
                gte(financeTransactions.occurrenceDay, today),
                lte(financeTransactions.occurrenceDay, until),
              ),
            )
            .all()
            .flatMap((row) =>
              row.recurrenceId === null || row.occurrenceDay === null
                ? []
                : [`${row.recurrenceId}|${row.occurrenceDay}`],
            ),
        );
        for (const row of recurring) {
          if (row.kind !== 'expense') {
            continue;
          }
          const series: FinanceRecurrenceSeries = {
            rrule: row.rrule,
            startDay: row.startDay,
            endDay: row.endDay,
            exceptions: row.exceptions ?? [],
            pausedFrom: row.pausedAt === null ? null : formatDay(row.pausedAt, timeZone),
            timeZone,
          };
          for (const day of occurrences(series, today, until)) {
            if (materialized.has(`${row.id}|${day}`)) {
              continue;
            }
            bills.push({
              day,
              description: row.description,
              amountCents: row.amountCents,
              accountId: row.accountId,
              kind: 'expense',
            });
          }
        }
      }
      const upcoming = bills
        .filter((bill) => bill.kind === 'expense' && bill.day >= today && bill.day <= until)
        .sort((left, right) => {
          if (left.day !== right.day) {
            return left.day < right.day ? -1 : 1;
          }
          const byDescription = left.description.localeCompare(right.description, 'pt-BR');
          return byDescription !== 0 ? byDescription : left.accountId < right.accountId ? -1 : 1;
        })
        .slice(0, UPCOMING_LIMIT);

      return {
        month,
        spentCents: spentRow?.total ?? 0,
        budgetCents: budget.totalBudgetCents,
        categories,
        upcoming,
      };
    },

    goals(ctx) {
      const items = deps.goals
        .list(ctx, { archived: false })
        .items.filter((goal) => goal.completedAt === null)
        .sort((left, right) => {
          if (left.dueDay === null && right.dueDay === null) {
            return right.updatedAt - left.updatedAt;
          }
          if (left.dueDay === null) {
            return 1;
          }
          if (right.dueDay === null) {
            return -1;
          }
          const byDue = left.dueDay.localeCompare(right.dueDay);
          return byDue !== 0 ? byDue : right.updatedAt - left.updatedAt;
        })
        .slice(0, 3);
      return { items };
    },
  };
}
