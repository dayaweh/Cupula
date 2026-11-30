import {
  financeBudgetMonthItemSchema,
  financeOverviewBillSchema,
  goalListSchema,
  monthSchema,
  nonNegativeAggregateCentsSchema,
  type GoalList,
} from '@cupula/contracts';
import { z } from 'zod';
import { apiRequest } from './client.ts';

export const homeFinanceSchema = z.object({
  month: monthSchema,
  spentCents: nonNegativeAggregateCentsSchema,
  budgetCents: nonNegativeAggregateCentsSchema,
  categories: z.array(financeBudgetMonthItemSchema).max(3),
  upcoming: z.array(financeOverviewBillSchema).max(3),
});
export type HomeFinance = z.infer<typeof homeFinanceSchema>;

export const getHomeFinance = (signal?: AbortSignal): Promise<HomeFinance | null> =>
  apiRequest({
    path: '/home/finance',
    schema: homeFinanceSchema,
    emptyAsNull: true,
    ...(signal ? { signal } : {}),
  });

export const getHomeGoals = (signal?: AbortSignal): Promise<GoalList> =>
  apiRequest({
    path: '/home/goals',
    schema: goalListSchema,
    ...(signal ? { signal } : {}),
  });
