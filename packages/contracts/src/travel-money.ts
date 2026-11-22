import { z } from 'zod';
import {
  cursorSchema,
  daySchema,
  idSchema,
  LIMITS,
  pageLimitSchema,
  pageSchema,
  singleLineText,
  timestampSchema,
} from './common.ts';
import {
  aggregateCentsSchema,
  MONEY_MAX_CENTS,
  nonNegativeAggregateCentsSchema,
  nonNegativeCentsSchema,
} from './finance.ts';

export const RATE_SCALE = 100_000_000;

export interface TravelCurrency {
  readonly code: string;
  readonly minorUnits: number;
  readonly symbol: string;
}

export const TRAVEL_CURRENCY_CODES = [
  'BRL',
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'KRW',
  'CLP',
  'PYG',
  'ARS',
  'UYU',
  'MXN',
  'CAD',
  'AUD',
  'CHF',
  'SEK',
  'NOK',
  'DKK',
  'PLN',
  'CZK',
  'HUF',
  'RON',
  'TRY',
  'ZAR',
  'CNY',
  'HKD',
  'SGD',
  'NZD',
  'ILS',
  'AED',
  'INR',
] as const;

export const travelCurrencySchema = z.enum(TRAVEL_CURRENCY_CODES);
export type TravelCurrencyCode = z.infer<typeof travelCurrencySchema>;

export const TRAVEL_CURRENCIES: readonly TravelCurrency[] = Object.freeze([
  { code: 'BRL', minorUnits: 2, symbol: 'R$' },
  { code: 'USD', minorUnits: 2, symbol: 'US$' },
  { code: 'EUR', minorUnits: 2, symbol: '€' },
  { code: 'GBP', minorUnits: 2, symbol: '£' },
  { code: 'JPY', minorUnits: 0, symbol: '¥' },
  { code: 'KRW', minorUnits: 0, symbol: '₩' },
  { code: 'CLP', minorUnits: 0, symbol: 'CL$' },
  { code: 'PYG', minorUnits: 0, symbol: '₲' },
  { code: 'ARS', minorUnits: 2, symbol: 'AR$' },
  { code: 'UYU', minorUnits: 2, symbol: '$U' },
  { code: 'MXN', minorUnits: 2, symbol: 'MX$' },
  { code: 'CAD', minorUnits: 2, symbol: 'C$' },
  { code: 'AUD', minorUnits: 2, symbol: 'A$' },
  { code: 'CHF', minorUnits: 2, symbol: 'CHF' },
  { code: 'SEK', minorUnits: 2, symbol: 'kr' },
  { code: 'NOK', minorUnits: 2, symbol: 'kr' },
  { code: 'DKK', minorUnits: 2, symbol: 'kr' },
  { code: 'PLN', minorUnits: 2, symbol: 'zł' },
  { code: 'CZK', minorUnits: 2, symbol: 'Kč' },
  { code: 'HUF', minorUnits: 2, symbol: 'Ft' },
  { code: 'RON', minorUnits: 2, symbol: 'lei' },
  { code: 'TRY', minorUnits: 2, symbol: '₺' },
  { code: 'ZAR', minorUnits: 2, symbol: 'R' },
  { code: 'CNY', minorUnits: 2, symbol: '¥' },
  { code: 'HKD', minorUnits: 2, symbol: 'HK$' },
  { code: 'SGD', minorUnits: 2, symbol: 'S$' },
  { code: 'NZD', minorUnits: 2, symbol: 'NZ$' },
  { code: 'ILS', minorUnits: 2, symbol: '₪' },
  { code: 'AED', minorUnits: 2, symbol: 'د.إ' },
  { code: 'INR', minorUnits: 2, symbol: '₹' },
]);

const currencyByCode = new Map<string, TravelCurrency>(
  TRAVEL_CURRENCIES.map((currency) => [currency.code, currency]),
);

export function travelCurrencyInfo(code: string): TravelCurrency | undefined {
  return currencyByCode.get(code);
}

export type TravelConversion =
  | { readonly ok: true; readonly brlCents: number }
  | {
      readonly ok: false;
      readonly reason: 'invalid_currency' | 'invalid_amount' | 'invalid_rate' | 'overflow';
    };

export function convertToBrlCents(money: {
  readonly amountMinor: number;
  readonly currency: string;
  readonly rateScaled: number;
}): TravelConversion {
  const currency = travelCurrencyInfo(money.currency);
  if (currency === undefined) {
    return { ok: false, reason: 'invalid_currency' };
  }
  if (!Number.isSafeInteger(money.amountMinor) || money.amountMinor < 1) {
    return { ok: false, reason: 'invalid_amount' };
  }
  if (!Number.isSafeInteger(money.rateScaled) || money.rateScaled < 1) {
    return { ok: false, reason: 'invalid_rate' };
  }
  const numerator = BigInt(money.amountMinor) * BigInt(money.rateScaled) * 100n;
  const denominator = 10n ** BigInt(currency.minorUnits) * BigInt(RATE_SCALE);
  const brlCents = (numerator + denominator / 2n) / denominator;
  if (brlCents > BigInt(Number.MAX_SAFE_INTEGER)) {
    return { ok: false, reason: 'overflow' };
  }
  if (brlCents < 1n) {
    return { ok: false, reason: 'invalid_amount' };
  }
  return { ok: true, brlCents: Number(brlCents) };
}

export const rateScaledSchema = z.int().min(1, 'A taxa precisa ser maior que zero.');

export const travelMoneySchema = z.strictObject({
  amountMinor: z.int().min(1, 'O valor precisa ser maior que zero.'),
  currency: travelCurrencySchema,
  rateScaled: rateScaledSchema,
});
export type TravelMoney = z.infer<typeof travelMoneySchema>;

export const TRAVEL_RATE_SOURCES = ['api', 'manual'] as const;
export const travelRateSourceSchema = z.enum(TRAVEL_RATE_SOURCES);
export type TravelRateSource = z.infer<typeof travelRateSourceSchema>;

export const TRAVEL_RATE_ORIGINS = ['awesomeapi', 'frankfurter', 'manual'] as const;
export const travelRateOriginSchema = z.enum(TRAVEL_RATE_ORIGINS);
export type TravelRateOrigin = z.infer<typeof travelRateOriginSchema>;

export const TRAVEL_BUDGET_CATEGORIES = [
  'transport',
  'stay',
  'food',
  'tours',
  'shopping',
  'other',
] as const;
export const travelBudgetCategorySchema = z.enum(TRAVEL_BUDGET_CATEGORIES);
export type TravelBudgetCategory = z.infer<typeof travelBudgetCategorySchema>;

const revisionSchema = z.int().min(1);

const expenseDescriptionSchema = singleLineText(LIMITS.financeDescription);

const expenseAmountSchema = z
  .int()
  .min(1, 'O valor precisa ser maior que zero.')
  .max(MONEY_MAX_CENTS);

const accountIdSchema = idSchema;

export const travelExpenseCreateInputSchema = z.strictObject({
  category: travelBudgetCategorySchema,
  description: expenseDescriptionSchema,
  day: daySchema,
  amountMinor: expenseAmountSchema,
  currency: travelCurrencySchema,
  rateScaled: rateScaledSchema.optional(),
  rateSource: travelRateSourceSchema.optional(),
  accountId: accountIdSchema.optional(),
});
export type TravelExpenseCreateInput = z.infer<typeof travelExpenseCreateInputSchema>;

export const travelExpenseUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    category: travelBudgetCategorySchema.optional(),
    description: expenseDescriptionSchema.optional(),
    day: daySchema.optional(),
    amountMinor: expenseAmountSchema.optional(),
    currency: travelCurrencySchema.optional(),
    rateScaled: rateScaledSchema.optional(),
    rateSource: travelRateSourceSchema.optional(),
    accountId: accountIdSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 1, 'Informe ao menos um campo.');
export type TravelExpenseUpdateInput = z.infer<typeof travelExpenseUpdateInputSchema>;

export const travelExpenseRateInputSchema = z.strictObject({
  rateScaled: rateScaledSchema,
  baseRevision: revisionSchema,
});
export type TravelExpenseRateInput = z.infer<typeof travelExpenseRateInputSchema>;

export const travelReservationPaidAccountInputSchema = z.strictObject({
  paid: z.boolean(),
  baseRevision: revisionSchema,
  accountId: idSchema.optional(),
});
export type TravelReservationPaidAccountInput = z.infer<
  typeof travelReservationPaidAccountInputSchema
>;

export const travelExpenseFutureDayIssue = (day: string, today: string): string | null =>
  day > today ? 'O dia do gasto não pode estar no futuro.' : null;

export const travelExpenseSchema = z.object({
  id: idSchema,
  tripId: idSchema,
  category: travelBudgetCategorySchema,
  description: z.string(),
  day: daySchema,
  amountMinor: z.int().min(1),
  currency: travelCurrencySchema,
  rateScaled: rateScaledSchema,
  rateSource: travelRateSourceSchema,
  rateDay: daySchema,
  brlCents: z.int().min(1).max(MONEY_MAX_CENTS),
  accountId: idSchema,
  paidByUserId: idSchema,
  paidByName: z.string(),
  reservationId: idSchema.nullable(),
  transactionId: idSchema.nullable(),
  revision: z.int(),
});
export type TravelExpense = z.infer<typeof travelExpenseSchema>;

export const travelExpenseParamsSchema = z.strictObject({
  id: idSchema,
  expenseId: idSchema,
});
export type TravelExpenseParams = z.infer<typeof travelExpenseParamsSchema>;

export const travelExpenseListQuerySchema = z.strictObject({
  category: travelBudgetCategorySchema.optional(),
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
});
export type TravelExpenseListQuery = z.infer<typeof travelExpenseListQuerySchema>;

export const travelExpenseListSchema = pageSchema(travelExpenseSchema);
export type TravelExpenseList = z.infer<typeof travelExpenseListSchema>;

export const travelBudgetCategoryInputSchema = z.strictObject({
  category: travelBudgetCategorySchema,
  plannedCents: nonNegativeCentsSchema,
});
export type TravelBudgetCategoryInput = z.infer<typeof travelBudgetCategoryInputSchema>;

export const travelBudgetInputSchema = z.strictObject({
  totalCents: nonNegativeCentsSchema,
  categories: z
    .array(travelBudgetCategoryInputSchema)
    .max(LIMITS.travelBudgetCategories)
    .refine(
      (items) => new Set(items.map((item) => item.category)).size === items.length,
      'Categoria repetida no orçamento.',
    ),
});
export type TravelBudgetInput = z.infer<typeof travelBudgetInputSchema>;

export const travelBudgetCategorySummarySchema = z.object({
  category: travelBudgetCategorySchema,
  plannedCents: nonNegativeAggregateCentsSchema,
  predictedCents: nonNegativeAggregateCentsSchema,
  realizedCents: nonNegativeAggregateCentsSchema,
  percent: z.int().min(0),
});
export type TravelBudgetCategorySummary = z.infer<typeof travelBudgetCategorySummarySchema>;

export const travelBudgetPayerSchema = z.object({
  userId: idSchema,
  name: z.string(),
  brlCents: nonNegativeCentsSchema,
});
export type TravelBudgetPayer = z.infer<typeof travelBudgetPayerSchema>;

export const travelBudgetGoalSchema = z.object({
  id: idSchema,
  title: z.string(),
  percent: z.int().min(0),
  currentValue: z.number(),
  targetValue: z.number(),
});
export type TravelBudgetGoal = z.infer<typeof travelBudgetGoalSchema>;

export const travelBudgetSummarySchema = z.object({
  totalCents: nonNegativeCentsSchema,
  plannedCents: nonNegativeAggregateCentsSchema,
  predictedCents: nonNegativeAggregateCentsSchema,
  realizedCents: nonNegativeAggregateCentsSchema,
  remainingCents: aggregateCentsSchema,
  percent: z.int().min(0),
  categories: z.array(travelBudgetCategorySummarySchema).max(LIMITS.travelBudgetCategories),
  payers: z.array(travelBudgetPayerSchema).max(LIMITS.travelCompanionsPerTrip),
  goal: travelBudgetGoalSchema.nullable(),
});
export type TravelBudgetSummary = z.infer<typeof travelBudgetSummarySchema>;

export const travelRateQuerySchema = z.strictObject({
  currency: travelCurrencySchema,
  day: daySchema.optional(),
});
export type TravelRateQuery = z.infer<typeof travelRateQuerySchema>;

export const travelRateRefreshInputSchema = z.strictObject({
  currency: travelCurrencySchema,
  day: daySchema.optional(),
});
export type TravelRateRefreshInput = z.infer<typeof travelRateRefreshInputSchema>;

export const travelRateSchema = z.object({
  currency: travelCurrencySchema,
  day: daySchema,
  rateScaled: rateScaledSchema,
  source: travelRateOriginSchema,
  stale: z.boolean(),
  fetchedAt: timestampSchema,
});
export type TravelRate = z.infer<typeof travelRateSchema>;
