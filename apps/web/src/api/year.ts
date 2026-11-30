import { yearSummarySchema, type YearSummary } from '@cupula/contracts';
import { apiRequest } from './client.ts';

export const getYearSummary = (year: number, signal?: AbortSignal): Promise<YearSummary> =>
  apiRequest({
    path: `/year/${String(year)}`,
    schema: yearSummarySchema,
    ...(signal ? { signal } : {}),
  });

export type { YearSummary };
