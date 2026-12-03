import type { HomeFinance, HomeGoals } from '@cupula/contracts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { addDays, formatDay } from '../calendar-time.ts';
import type { FinanceBudgetsService } from './finance-budgets.ts';
import { liveAccountIds, monthTotalsOf, scheduledBills } from './finance-reports.ts';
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

export function createHomeService(core: Core, deps: HomeServiceDeps): HomeService {
  const { db } = core;

  return {
    finance(ctx) {
      const timeZone = userTimeZone(db, ctx.userId);
      const today = formatDay(ctx.now(), timeZone);
      const month = today.slice(0, 7);
      const accountIds = liveAccountIds(db, ctx.userId);
      if (accountIds.length === 0) {
        return null;
      }

      const totals = monthTotalsOf(db, ctx.userId, accountIds, month);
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

      const upcoming = scheduledBills(db, ctx, timeZone, {
        from: today,
        to: addDays(today, UPCOMING_DAYS),
        limit: UPCOMING_LIMIT,
        kind: 'expense',
      });

      return {
        month,
        spentCents: totals.expenseCents,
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
