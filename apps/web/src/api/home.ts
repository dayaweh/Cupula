import {
  homeFinanceSchema,
  homeGoalsSchema,
  type HomeFinance,
  type HomeGoals,
} from '@cupula/contracts';
import { apiRequest } from './client.ts';

export type { HomeFinance };

export const getHomeFinance = (signal?: AbortSignal): Promise<HomeFinance | null> =>
  apiRequest({
    path: '/home/finance',
    schema: homeFinanceSchema,
    emptyAsNull: true,
    ...(signal ? { signal } : {}),
  });

export const getHomeGoals = (signal?: AbortSignal): Promise<HomeGoals> =>
  apiRequest({
    path: '/home/goals',
    schema: homeGoalsSchema,
    ...(signal ? { signal } : {}),
  });
