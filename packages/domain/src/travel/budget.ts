import { RATE_SCALE, TRAVEL_BUDGET_CATEGORIES } from '@cupula/contracts';
import type {
  TravelBudgetCategory,
  TravelReservationStatus,
  TravelReservationType,
} from '@cupula/contracts';
import { addCents, sumCents } from '../finance/money.ts';
import { formatDay } from '../calendar-time.ts';
import { convertToBrl } from './money.ts';
import { pickRate, rateDayFor } from './rates.ts';

export interface CategoryAmount {
  readonly category: TravelBudgetCategory;
  readonly cents: number;
}

export interface BudgetInput {
  readonly total: number;
  readonly planned: readonly CategoryAmount[];
  readonly predicted: readonly CategoryAmount[];
  readonly realized: readonly CategoryAmount[];
}

export interface BudgetCategoryLine {
  readonly category: TravelBudgetCategory;
  readonly plannedCents: number;
  readonly predictedCents: number;
  readonly realizedCents: number;
  readonly percent: number;
}

export interface BudgetSummary {
  readonly totalCents: number;
  readonly plannedCents: number;
  readonly predictedCents: number;
  readonly realizedCents: number;
  readonly remainingCents: number;
  readonly percent: number;
  readonly categories: readonly BudgetCategoryLine[];
}

function sumByCategory(amounts: readonly CategoryAmount[]): Map<TravelBudgetCategory, number> {
  const totals = new Map<TravelBudgetCategory, number>();
  for (const amount of amounts) {
    const current = totals.get(amount.category) ?? 0;
    totals.set(amount.category, addCents(current, amount.cents));
  }
  return totals;
}

function percentOf(partCents: number, wholeCents: number): number {
  if (wholeCents <= 0) {
    return 0;
  }
  return Math.round((partCents / wholeCents) * 100);
}

export function budgetSummary(input: BudgetInput): BudgetSummary {
  const planned = sumByCategory(input.planned);
  const predicted = sumByCategory(input.predicted);
  const realized = sumByCategory(input.realized);
  const categories = TRAVEL_BUDGET_CATEGORIES.map((category) => {
    const plannedCents = planned.get(category) ?? 0;
    const realizedCents = realized.get(category) ?? 0;
    return {
      category,
      plannedCents,
      predictedCents: predicted.get(category) ?? 0,
      realizedCents,
      percent: percentOf(realizedCents, plannedCents),
    };
  });
  const plannedCents = sumCents(categories.map((line) => line.plannedCents));
  const predictedCents = sumCents(categories.map((line) => line.predictedCents));
  const realizedCents = sumCents(categories.map((line) => line.realizedCents));
  return {
    totalCents: input.total,
    plannedCents,
    predictedCents,
    realizedCents,
    remainingCents: addCents(input.total, -realizedCents),
    percent: percentOf(realizedCents, plannedCents),
    categories,
  };
}

const RESERVATION_CATEGORIES: Readonly<Record<TravelReservationType, TravelBudgetCategory>> =
  Object.freeze({
    flight: 'transport',
    car: 'transport',
    train: 'transport',
    stay: 'stay',
    restaurant: 'food',
    tour: 'tours',
    other: 'other',
  });

export interface PredictedReservationSource {
  readonly type: TravelReservationType;
  readonly status: TravelReservationStatus;
  readonly paid: boolean;
  readonly amountMinor: number | null;
  readonly currency: string | null;
  readonly startAt: number;
  readonly timeZone: string;
}

export interface ReservationCharge {
  readonly amountMinor: number | null;
  readonly currency: string | null;
  readonly startAt: number;
  readonly timeZone: string;
}

export function reservationBrlCents(
  charge: ReservationCharge,
  rateFor: (currency: string, rateDay: string) => number | null,
  today: string,
): number | null {
  if (charge.amountMinor === null || charge.currency === null) {
    return null;
  }
  const day = formatDay(charge.startAt, charge.timeZone);
  const rateDay = rateDayFor(day, today);
  const rateScaled = charge.currency === 'BRL' ? RATE_SCALE : rateFor(charge.currency, rateDay);
  if (rateScaled === null) {
    return null;
  }
  try {
    return convertToBrl({
      amountMinor: charge.amountMinor,
      currency: charge.currency,
      rateScaled,
    });
  } catch {
    return null;
  }
}

export function predictedFromReservations(
  reservations: readonly PredictedReservationSource[],
  rates: readonly {
    readonly currency: string;
    readonly day: string;
    readonly rateScaled: number;
  }[],
  today: string,
): readonly CategoryAmount[] {
  const byCategory = new Map<TravelBudgetCategory, number>();
  for (const reservation of reservations) {
    if (reservation.status === 'cancelled' || reservation.paid) {
      continue;
    }
    const brlCents = reservationBrlCents(
      reservation,
      (currency, rateDay) =>
        pickRate(
          rates.filter((rate) => rate.currency === currency),
          rateDay,
        )?.rateScaled ?? null,
      today,
    );
    if (brlCents === null) {
      continue;
    }
    const category = RESERVATION_CATEGORIES[reservation.type];
    byCategory.set(category, addCents(byCategory.get(category) ?? 0, brlCents));
  }
  return TRAVEL_BUDGET_CATEGORIES.map((category) => ({
    category,
    cents: byCategory.get(category) ?? 0,
  }));
}
