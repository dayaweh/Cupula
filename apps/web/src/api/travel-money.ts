import {
  okSchema,
  travelBudgetInputSchema,
  travelBudgetSummarySchema,
  travelExpenseCreateInputSchema,
  travelExpenseListSchema,
  travelExpenseRateInputSchema,
  travelExpenseSchema,
  travelExpenseUpdateInputSchema,
  travelRateRefreshInputSchema,
  travelRateSchema,
  type TravelBudgetInput,
  type TravelBudgetSummary,
  type TravelCurrencyCode,
  type TravelExpense,
  type TravelExpenseCreateInput,
  type TravelExpenseList,
  type TravelExpenseRateInput,
  type TravelExpenseUpdateInput,
  type TravelRate,
  type TravelRateRefreshInput,
} from '@cupula/contracts';
import { apiRequest } from './client.ts';
import { TRAVEL_EXPENSES_PAGE_SIZE, type TravelExpensesRequest } from './travel.ts';

const encode = encodeURIComponent;

export interface TravelRateRequest {
  readonly currency: TravelCurrencyCode;
  readonly day?: string;
}

export const getTravelRate = (
  query: TravelRateRequest,
  signal?: AbortSignal,
): Promise<TravelRate> =>
  apiRequest({
    path: '/travel/rates',
    query: { currency: query.currency, day: query.day },
    schema: travelRateSchema,
    ...(signal ? { signal } : {}),
  });

export const refreshTravelRate = (input: TravelRateRefreshInput): Promise<TravelRate> =>
  apiRequest({
    method: 'POST',
    path: '/travel/rates/refresh',
    body: travelRateRefreshInputSchema.parse(input),
    schema: travelRateSchema,
  });

export const getTravelBudget = (
  tripId: string,
  signal?: AbortSignal,
): Promise<TravelBudgetSummary> =>
  apiRequest({
    path: `/travel/trips/${encode(tripId)}/budget`,
    schema: travelBudgetSummarySchema,
    ...(signal ? { signal } : {}),
  });

export const setTravelBudget = (
  tripId: string,
  input: TravelBudgetInput,
): Promise<TravelBudgetSummary> =>
  apiRequest({
    method: 'PUT',
    path: `/travel/trips/${encode(tripId)}/budget`,
    body: travelBudgetInputSchema.parse(input),
    schema: travelBudgetSummarySchema,
  });

export const listTravelExpenses = (
  tripId: string,
  query: TravelExpensesRequest = {},
  signal?: AbortSignal,
): Promise<TravelExpenseList> =>
  apiRequest({
    path: `/travel/trips/${encode(tripId)}/expenses`,
    query: {
      category: query.category,
      cursor: query.cursor,
      limit: query.limit ?? TRAVEL_EXPENSES_PAGE_SIZE,
    },
    schema: travelExpenseListSchema,
    ...(signal ? { signal } : {}),
  });

export const createTravelExpense = (
  tripId: string,
  input: TravelExpenseCreateInput,
): Promise<TravelExpense> =>
  apiRequest({
    method: 'POST',
    path: `/travel/trips/${encode(tripId)}/expenses`,
    body: travelExpenseCreateInputSchema.parse(input),
    schema: travelExpenseSchema,
  });

export const updateTravelExpense = (
  tripId: string,
  id: string,
  input: TravelExpenseUpdateInput,
): Promise<TravelExpense> =>
  apiRequest({
    method: 'PATCH',
    path: `/travel/trips/${encode(tripId)}/expenses/${encode(id)}`,
    body: travelExpenseUpdateInputSchema.parse(input),
    schema: travelExpenseSchema,
  });

export const removeTravelExpense = (tripId: string, id: string): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/travel/trips/${encode(tripId)}/expenses/${encode(id)}`,
    schema: okSchema,
  });

export const setTravelExpenseRate = (
  tripId: string,
  id: string,
  input: TravelExpenseRateInput,
): Promise<TravelExpense> =>
  apiRequest({
    method: 'PUT',
    path: `/travel/trips/${encode(tripId)}/expenses/${encode(id)}/rate`,
    body: travelExpenseRateInputSchema.parse(input),
    schema: travelExpenseSchema,
  });

export const recreateTravelExpenseTransaction = (
  tripId: string,
  id: string,
): Promise<TravelExpense> =>
  apiRequest({
    method: 'POST',
    path: `/travel/trips/${encode(tripId)}/expenses/${encode(id)}/transaction`,
    schema: travelExpenseSchema,
  });

export type { TravelBudgetSummary, TravelExpense, TravelExpenseList, TravelRate };
