import type { FinanceBudgetMonthItem, FinanceOverviewBill, GoalList } from '@cupula/contracts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { addDays } from '../calendar-time.ts';
import type { FinanceBudgetsService } from './finance-budgets.ts';
import type { FinanceReportsService } from './finance-reports.ts';
import type { GoalsService } from './goals.ts';

export interface HomeFinance {
  readonly month: string;
  readonly spentCents: number;
  readonly budgetCents: number;
  readonly categories: readonly FinanceBudgetMonthItem[];
  readonly upcoming: readonly FinanceOverviewBill[];
}

export interface HomeServiceDeps {
  readonly budgets: FinanceBudgetsService;
  readonly reports: FinanceReportsService;
  readonly goals: GoalsService;
}

export interface HomeService {
  finance(ctx: Ctx): HomeFinance | null;
  goals(ctx: Ctx): GoalList;
}

export function createHomeService(_core: Core, deps: HomeServiceDeps): HomeService {
  return {
    finance(ctx) {
      const overview = deps.reports.overview(ctx, {});
      if (overview.accounts.length === 0) {
        return null;
      }
      const budget = deps.budgets.month(ctx, overview.month);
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
      const until = addDays(overview.today, 7);
      const upcoming = overview.upcomingBills
        .filter(
          (bill) => bill.kind === 'expense' && bill.day >= overview.today && bill.day <= until,
        )
        .slice(0, 3);
      return {
        month: overview.month,
        spentCents: overview.expenseCents,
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
