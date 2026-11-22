import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  LIMITS,
  MONEY_MAX_CENTS,
  RATE_SCALE,
  TRAVEL_BUDGET_CATEGORIES,
  travelExpenseFutureDayIssue,
} from '@cupula/contracts';
import type {
  TravelBudgetCategory,
  TravelBudgetInput,
  TravelBudgetSummary,
  TravelExpense,
  TravelExpenseCreateInput,
  TravelExpenseList,
  TravelExpenseListQuery,
  TravelExpenseUpdateInput,
  TravelRate,
  TravelReservationType,
} from '@cupula/contracts';
import {
  financeAccounts,
  financeTransactions,
  newId,
  settings,
  travelBudgets,
  travelExpenses,
  travelRates,
  travelReservations,
  travelTrips,
  users,
} from '@cupula/db';
import type {
  CupulaDatabase,
  JsonObject,
  TravelExpense as TravelExpenseRow,
  TravelTrip as TravelTripRow,
} from '@cupula/db';
import { addDays, formatDay, parseDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, InvalidStateError, NotFoundError, ValidationError } from '../errors.ts';
import type { UndoHandler } from '../registry.ts';
import type { TravelRateClient, TravelRatePoint } from '../external/types.ts';
import { budgetSummary, predictedFromReservations } from '../travel/budget.ts';
import { loadTripForRead, requireTrip, travelRoleOf } from '../travel/access.ts';
import { travelExpenseSnapshot, UNDO_STALE_MESSAGE } from '../entities.ts';
import { convertToBrl } from '../travel/money.ts';
import { pairOf, pickRate, rateDayFor } from '../travel/rates.ts';
import { ensureTravelCategories, travelCategoryId } from './finance-categories.ts';
import { createFinanceBudgetsService } from './finance-budgets.ts';
import { createFinanceTransactionsService } from './finance-transactions.ts';
import type { FinanceTransactionsService } from './finance-transactions.ts';
import { createGoalsService } from './goals.ts';
import type { GoalsService } from './goals.ts';
import { userTimeZone } from './settings.ts';

export const RATES_OFFLINE_MESSAGE = 'Recursos online desligados nos Ajustes.';
export const RATES_MISSING_MESSAGE = 'Sem cotação para esse dia. Informe a taxa manual.';
export const TRAVEL_ACCOUNT_MESSAGE =
  'A viagem ainda não tem conta. Escolha uma conta para o gasto.';
export const TRAVEL_ACCOUNT_ARCHIVED_MESSAGE = 'A conta está arquivada. Escolha outra.';
const MISSING_EXPENSE_MESSAGE = 'Gasto não encontrado.';
const REVISION_MESSAGE = 'O gasto mudou em outra aba. Recarregue antes de salvar.';
const TRANSACTION_MISSING_MESSAGE =
  'O lançamento desse gasto sumiu. Recrie o lançamento na viagem.';
const TRANSACTION_EXISTS_MESSAGE = 'O lançamento desse gasto já existe.';
const DESCRIPTION_MESSAGE = `A descrição precisa ter de 1 a ${String(
  LIMITS.financeDescription,
)} caracteres.`;
const CURSOR_MESSAGE = 'Cursor de paginação inválido.';
const TOO_MANY_TRIP_MESSAGE = `Uma viagem tem no máximo ${String(
  LIMITS.travelExpensesPerTrip,
)} gastos.`;
const TOO_MANY_MESSAGE = `Você já tem ${String(LIMITS.travelExpenses)} gastos de viagem.`;

export const TRAVEL_RESERVATION_CATEGORIES: Readonly<
  Record<TravelReservationType, TravelBudgetCategory>
> = Object.freeze({
  flight: 'transport',
  car: 'transport',
  train: 'transport',
  stay: 'stay',
  restaurant: 'food',
  tour: 'tours',
  other: 'other',
});

export const TRAVEL_BUDGET_PLAN_TYPE = 'travel_budget_plan';

function objectField(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : null;
}

function travelBudgetPlanSnapshot(db: CupulaDatabase, tripId: string): JsonObject | null {
  const trip = db.select().from(travelTrips).where(eq(travelTrips.id, tripId)).get();
  if (trip === undefined) {
    return null;
  }
  const rows = db
    .select({
      id: travelBudgets.id,
      category: travelBudgets.category,
      plannedCents: travelBudgets.plannedCents,
      revision: travelBudgets.revision,
      userId: travelBudgets.userId,
      createdAt: travelBudgets.createdAt,
    })
    .from(travelBudgets)
    .where(and(eq(travelBudgets.tripId, tripId), isNull(travelBudgets.deletedAt)))
    .orderBy(asc(travelBudgets.category))
    .all();
  return {
    tripId,
    trip: { budgetTotalCents: trip.budgetTotalCents, revision: trip.revision },
    budgets: rows.map((row) => ({ ...row })),
  };
}

const travelBudgetPlanUndo: UndoHandler = {
  type: TRAVEL_BUDGET_PLAN_TYPE,
  snapshot(db, _userId, entityId) {
    return travelBudgetPlanSnapshot(db, entityId);
  },
  restore(db, userId, entityId, snapshot, now) {
    const tripId = typeof snapshot.tripId === 'string' ? snapshot.tripId : entityId;
    const trip = db.select().from(travelTrips).where(eq(travelTrips.id, tripId)).get();
    if (trip === undefined || travelRoleOf(db, userId, trip) === null) {
      throw new ConflictError(UNDO_STALE_MESSAGE);
    }
    const tripState = objectField(snapshot.trip);
    const total = tripState?.['budgetTotalCents'];
    const revision = tripState?.['revision'];
    if (typeof total === 'number' && typeof revision === 'number') {
      db.update(travelTrips)
        .set({ budgetTotalCents: total, revision, updatedAt: now })
        .where(eq(travelTrips.id, tripId))
        .run();
    }
    const rows = Array.isArray(snapshot.budgets) ? snapshot.budgets : [];
    const state = rows.flatMap((entry) => {
      const row = objectField(entry);
      if (
        row === null ||
        typeof row.id !== 'string' ||
        typeof row.category !== 'string' ||
        typeof row.plannedCents !== 'number' ||
        typeof row.revision !== 'number'
      ) {
        return [];
      }
      return [
        {
          id: row.id,
          category: row.category as TravelBudgetCategory,
          plannedCents: row.plannedCents,
          revision: row.revision,
          userId: typeof row.userId === 'string' ? row.userId : trip.userId,
          createdAt: typeof row.createdAt === 'number' ? row.createdAt : now,
        },
      ];
    });
    const keep = new Set(state.map((row) => row.id));
    const live = db
      .select({ id: travelBudgets.id })
      .from(travelBudgets)
      .where(and(eq(travelBudgets.tripId, tripId), isNull(travelBudgets.deletedAt)))
      .all();
    for (const row of live) {
      if (keep.has(row.id)) {
        continue;
      }
      db.update(travelBudgets)
        .set({ deletedAt: now, updatedAt: now })
        .where(eq(travelBudgets.id, row.id))
        .run();
    }
    for (const row of state) {
      const existing = db
        .select({ id: travelBudgets.id })
        .from(travelBudgets)
        .where(eq(travelBudgets.id, row.id))
        .get();
      if (existing === undefined) {
        db.insert(travelBudgets)
          .values({
            id: row.id,
            userId: row.userId,
            createdAt: row.createdAt,
            updatedAt: now,
            tripId,
            category: row.category,
            plannedCents: row.plannedCents,
            revision: row.revision,
          })
          .run();
        continue;
      }
      db.update(travelBudgets)
        .set({
          plannedCents: row.plannedCents,
          revision: row.revision,
          deletedAt: null,
          updatedAt: now,
        })
        .where(eq(travelBudgets.id, row.id))
        .run();
    }
  },
};

export interface TravelMoneyOptions {
  readonly rates?: TravelRateClient | null;
  readonly goals?: GoalsService;
  readonly finance?: FinanceTransactionsService;
}

export interface TravelRateQuery {
  readonly currency: string;
  readonly day?: string;
}

export interface CachedTravelRate {
  readonly rateScaled: number;
  readonly rateDay: string;
  readonly source: TravelRatePoint['source'] | 'manual';
}

export interface ReservationExpenseInput {
  readonly reservationId: string;
  readonly category: TravelBudgetCategory;
  readonly description: string;
  readonly day: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly accountId?: string | null;
}

export interface TravelMoneyService {
  rates(ctx: Ctx, query: TravelRateQuery): Promise<TravelRate>;
  refreshRate(ctx: Ctx, query: TravelRateQuery): Promise<TravelRate>;
  resolveMoney(
    ctx: Ctx,
    trip: TravelTripRow,
    input: {
      readonly day: string;
      readonly amountMinor: number;
      readonly currency: string;
      readonly rateScaled?: number | undefined;
      readonly rateSource?: 'api' | 'manual' | undefined;
    },
  ): Promise<MoneyTravel>;
  budget(ctx: Ctx, tripId: string): TravelBudgetSummary;
  setBudget(
    ctx: Ctx,
    tripId: string,
    category: TravelBudgetCategory,
    plannedCents: number,
  ): TravelBudgetSummary;
  setPlan(ctx: Ctx, tripId: string, input: TravelBudgetInput): TravelBudgetSummary;
  setTotal(ctx: Ctx, tripId: string, totalCents: number): TravelBudgetSummary;
  listExpenses(ctx: Ctx, tripId: string, query: TravelExpenseListQuery): TravelExpenseList;
  createExpense(ctx: Ctx, tripId: string, input: TravelExpenseCreateInput): Promise<TravelExpense>;
  createReservationExpense(
    ctx: Ctx,
    tripId: string,
    input: ReservationExpenseInput,
    options?: { readonly money?: MoneyTravel; readonly recordActivity?: boolean },
  ): Promise<TravelExpense>;
  createReservationExpenseSync(
    ctx: Ctx,
    trip: TravelTripRow,
    input: ReservationExpenseInput,
    money: MoneyTravel,
  ): TravelExpense;
  updateExpense(
    ctx: Ctx,
    tripId: string,
    id: string,
    baseRevision: number,
    patch: Omit<TravelExpenseUpdateInput, 'baseRevision'>,
  ): Promise<TravelExpense>;
  removeExpense(
    ctx: Ctx,
    tripId: string,
    id: string,
    options?: { readonly recordActivity?: boolean },
  ): void;
  manualRate(
    ctx: Ctx,
    tripId: string,
    id: string,
    rateScaled: number,
    baseRevision: number,
  ): TravelExpense;
  recreateTransaction(ctx: Ctx, tripId: string, id: string): TravelExpense;
}

export function onlineEnabled(db: CupulaDatabase, userId: string): boolean {
  const row = db
    .select({ value: settings.valueJson })
    .from(settings)
    .where(and(eq(settings.userId, userId), eq(settings.key, 'online'), isNull(settings.deletedAt)))
    .get();
  const value = row?.value;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return true;
  }
  return value['enabled'] !== false;
}

interface StoredRate {
  readonly day: string;
  readonly rateScaled: number;
  readonly source: string;
  readonly fetchedAt: number;
}

function storedRows(db: CupulaDatabase, userId: string, currency: string): StoredRate[] {
  return db
    .select({
      day: travelRates.day,
      rateScaled: travelRates.rateScaled,
      source: travelRates.source,
      fetchedAt: travelRates.fetchedAt,
    })
    .from(travelRates)
    .where(
      and(
        eq(travelRates.userId, userId),
        eq(travelRates.currency, currency as TravelRate['currency']),
        isNull(travelRates.deletedAt),
      ),
    )
    .orderBy(asc(travelRates.day))
    .all();
}

export function cachedTravelRate(
  db: CupulaDatabase,
  userId: string,
  currency: string,
  day: string,
): CachedTravelRate | null {
  if (currency === 'BRL') {
    return { rateScaled: RATE_SCALE, rateDay: day, source: 'manual' };
  }
  const chosen = pickRate(storedRows(db, userId, currency), day);
  if (chosen === null) {
    return null;
  }
  return {
    rateScaled: chosen.rateScaled,
    rateDay: chosen.day,
    source: sourceOf(chosen.source),
  };
}

function sourceOf(source: string): TravelRatePoint['source'] | 'manual' {
  if (source === 'awesomeapi' || source === 'frankfurter') {
    return source;
  }
  return 'manual';
}

interface ResolvedRate {
  readonly rateScaled: number;
  readonly rateDay: string;
  readonly source: TravelRatePoint['source'] | 'manual';
  readonly stale: boolean;
  readonly fetchedAt: number;
}

interface MoneyTravel {
  readonly rateScaled: number;
  readonly rateSource: 'api' | 'manual';
  readonly rateDay: string;
  readonly brlCents: number;
}

export type { MoneyTravel };

interface ExpenseCursor {
  readonly day: string;
  readonly createdAt: number;
  readonly id: string;
}

function encodeExpenseCursor(cursor: ExpenseCursor): string {
  return Buffer.from(`${cursor.day}.${cursor.createdAt}.${cursor.id}`, 'utf8').toString(
    'base64url',
  );
}

function decodeExpenseCursor(raw: string): ExpenseCursor {
  const text = Buffer.from(raw, 'base64url').toString('utf8');
  const match = /^(\d{4}-\d{2}-\d{2})\.(\d{1,16})\.([0-9a-f-]{36})$/.exec(text);
  const day = match?.[1];
  const createdAt = Number(match?.[2]);
  const id = match?.[3];
  if (day === undefined || id === undefined || !Number.isSafeInteger(createdAt)) {
    throw new ValidationError(CURSOR_MESSAGE);
  }
  parseDay(day);
  return { day, createdAt, id };
}

function afterExpenseCursor(cursor: ExpenseCursor) {
  return sql`(${travelExpenses.day} < ${cursor.day}
    or (${travelExpenses.day} = ${cursor.day} and ${travelExpenses.createdAt} < ${cursor.createdAt})
    or (${travelExpenses.day} = ${cursor.day} and ${travelExpenses.createdAt} = ${cursor.createdAt} and ${travelExpenses.id} < ${cursor.id}))`;
}

function assertDescription(description: string): string {
  const trimmed = description.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > LIMITS.financeDescription ||
    /\p{Cc}/u.test(trimmed)
  ) {
    throw new ValidationError(DESCRIPTION_MESSAGE);
  }
  return trimmed;
}

export function createTravelMoneyService(
  core: Core,
  options: TravelMoneyOptions = {},
): TravelMoneyService {
  const { db } = core;
  const client = options.rates ?? null;
  const goals = options.goals ?? createGoalsService(core);
  const budgets = options.finance === undefined ? createFinanceBudgetsService(core) : null;
  const finance =
    options.finance ??
    createFinanceTransactionsService(core, {
      onExpenseChanged: (hookCtx, change) => {
        budgets?.checkBudgetAlerts(hookCtx, change);
      },
    });

  if (core.registry.findUndoHandler(TRAVEL_BUDGET_PLAN_TYPE) === undefined) {
    core.registry.registerUndoHandler(travelBudgetPlanUndo);
  }

  function todayOf(ctx: Ctx): string {
    return formatDay(ctx.now(), userTimeZone(db, ctx.userId));
  }

  function targetDay(ctx: Ctx, query: TravelRateQuery): string {
    const day = query.day ?? todayOf(ctx);
    parseDay(day);
    return day;
  }

  function storePoint(
    userId: string,
    currency: string,
    point: TravelRatePoint,
    fetchedAt: number,
  ): void {
    const existing = db
      .select({ id: travelRates.id })
      .from(travelRates)
      .where(
        and(
          eq(travelRates.userId, userId),
          eq(travelRates.currency, currency as TravelRate['currency']),
          eq(travelRates.day, point.day),
          isNull(travelRates.deletedAt),
        ),
      )
      .get();
    if (existing !== undefined) {
      return;
    }
    db.insert(travelRates)
      .values({
        id: newId(),
        userId,
        createdAt: fetchedAt,
        updatedAt: fetchedAt,
        currency: currency as TravelRate['currency'],
        day: point.day,
        rateScaled: point.rateScaled,
        source: point.source,
        fetchedAt,
      })
      .run();
  }

  async function fetchInto(ctx: Ctx, userId: string, currency: string, day: string): Promise<void> {
    if (!onlineEnabled(db, userId)) {
      throw new InvalidStateError(RATES_OFFLINE_MESSAGE);
    }
    if (client === null) {
      throw new InvalidStateError(RATES_MISSING_MESSAGE);
    }
    const pair = pairOf(currency);
    if (pair === null) {
      return;
    }
    const today = formatDay(ctx.now(), userTimeZone(db, userId));
    const firstInWindow = addDays(today, -(LIMITS.travelRatesWindowDays - 1));
    const points =
      day >= firstInWindow
        ? await client.daily(pair, LIMITS.travelRatesWindowDays)
        : await singlePoint(client, pair, day);
    const fetchedAt = ctx.now();
    for (const point of points) {
      storePoint(userId, currency, point, fetchedAt);
    }
  }

  async function resolveRate(
    ctx: Ctx,
    userId: string,
    currency: string,
    day: string,
  ): Promise<ResolvedRate> {
    if (currency === 'BRL') {
      return {
        rateScaled: RATE_SCALE,
        rateDay: day,
        source: 'manual',
        stale: false,
        fetchedAt: ctx.now(),
      };
    }
    const today = formatDay(ctx.now(), userTimeZone(db, userId));
    const wanted = rateDayFor(day, today);
    const before = pickRate(storedRows(db, userId, currency), wanted);
    if (before !== null && before.day === wanted) {
      return {
        rateScaled: before.rateScaled,
        rateDay: before.day,
        source: sourceOf(before.source),
        stale: false,
        fetchedAt: before.fetchedAt,
      };
    }
    try {
      await fetchInto(ctx, userId, currency, wanted);
    } catch (error) {
      if (before === null) {
        throw error;
      }
      return {
        rateScaled: before.rateScaled,
        rateDay: before.day,
        source: sourceOf(before.source),
        stale: true,
        fetchedAt: before.fetchedAt,
      };
    }
    const chosen = pickRate(storedRows(db, userId, currency), wanted);
    if (chosen === null) {
      throw new InvalidStateError(RATES_MISSING_MESSAGE);
    }
    return {
      rateScaled: chosen.rateScaled,
      rateDay: chosen.day,
      source: sourceOf(chosen.source),
      stale: chosen.day !== day,
      fetchedAt: chosen.fetchedAt,
    };
  }

  function toRate(currency: string, day: string, resolved: ResolvedRate): TravelRate {
    return {
      currency: currency as TravelRate['currency'],
      day,
      rateScaled: resolved.rateScaled,
      source: resolved.source,
      stale: resolved.stale,
      fetchedAt: resolved.fetchedAt,
    };
  }

  function findExpense(tripId: string, id: string): TravelExpenseRow {
    const row = db
      .select()
      .from(travelExpenses)
      .where(
        and(
          eq(travelExpenses.id, id),
          eq(travelExpenses.tripId, tripId),
          isNull(travelExpenses.deletedAt),
        ),
      )
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_EXPENSE_MESSAGE);
    }
    return row;
  }

  function payerNames(ids: readonly string[]): Map<string, string> {
    if (ids.length === 0) {
      return new Map();
    }
    return new Map(
      db
        .select({ id: users.id, name: users.displayName })
        .from(users)
        .where(inArray(users.id, [...ids]))
        .all()
        .map((row): [string, string] => [row.id, row.name]),
    );
  }

  function toExpense(row: TravelExpenseRow, names: ReadonlyMap<string, string>): TravelExpense {
    return {
      id: row.id,
      tripId: row.tripId,
      category: row.category,
      description: row.description,
      day: row.day,
      amountMinor: row.amountMinor,
      currency: row.currency as TravelExpense['currency'],
      rateScaled: row.rateScaled,
      rateSource: row.rateSource,
      rateDay: row.rateDay,
      brlCents: row.brlCents,
      accountId: row.accountId,
      paidByUserId: row.paidByUserId,
      paidByName: names.get(row.paidByUserId) ?? '',
      reservationId: row.reservationId,
      transactionId: row.transactionId,
      revision: row.revision,
    };
  }

  function detailOf(ctx: Ctx, tripId: string, id: string): TravelExpense {
    const row = findExpense(tripId, id);
    return toExpense(row, payerNames([row.paidByUserId]));
  }

  function assertAccount(trip: TravelTripRow, accountId: string, ownerId: string): void {
    const row = db
      .select({
        id: financeAccounts.id,
        archivedAt: financeAccounts.archivedAt,
        deletedAt: financeAccounts.deletedAt,
      })
      .from(financeAccounts)
      .where(and(eq(financeAccounts.id, accountId), eq(financeAccounts.userId, ownerId)))
      .get();
    if (row === undefined || row.deletedAt !== null) {
      throw new NotFoundError('Conta não encontrada.');
    }
    if (row.archivedAt !== null) {
      throw new ConflictError(TRAVEL_ACCOUNT_ARCHIVED_MESSAGE);
    }
  }

  function liveAccountOf(
    accountId: string,
    userId: string,
  ): { readonly id: string; readonly archivedAt: number | null } | undefined {
    return db
      .select({ id: financeAccounts.id, archivedAt: financeAccounts.archivedAt })
      .from(financeAccounts)
      .where(
        and(
          eq(financeAccounts.id, accountId),
          eq(financeAccounts.userId, userId),
          isNull(financeAccounts.deletedAt),
        ),
      )
      .get();
  }

  function firstLiveAccount(userId: string): string | null {
    const row = db
      .select({ id: financeAccounts.id })
      .from(financeAccounts)
      .where(
        and(
          eq(financeAccounts.userId, userId),
          isNull(financeAccounts.deletedAt),
          isNull(financeAccounts.archivedAt),
        ),
      )
      .orderBy(asc(financeAccounts.position), asc(financeAccounts.id))
      .get();
    return row?.id ?? null;
  }

  function accountForPayer(trip: TravelTripRow, payerId: string, requested: string | null): string {
    if (requested !== null) {
      assertAccount(trip, requested, payerId);
      return requested;
    }
    if (trip.defaultAccountId !== null) {
      const own = liveAccountOf(trip.defaultAccountId, payerId);
      if (own !== undefined) {
        if (own.archivedAt !== null) {
          throw new ConflictError(TRAVEL_ACCOUNT_ARCHIVED_MESSAGE);
        }
        return own.id;
      }
    }
    const fallback = firstLiveAccount(payerId);
    if (fallback === null) {
      throw new ConflictError(TRAVEL_ACCOUNT_MESSAGE);
    }
    return fallback;
  }

  function assertExpenseLimits(trip: TravelTripRow): void {
    const perTrip = db
      .select({ n: sql<number>`count(*)` })
      .from(travelExpenses)
      .where(and(eq(travelExpenses.tripId, trip.id), isNull(travelExpenses.deletedAt)))
      .get();
    if ((perTrip?.n ?? 0) >= LIMITS.travelExpensesPerTrip) {
      throw new ConflictError(TOO_MANY_TRIP_MESSAGE);
    }
    const total = db
      .select({ n: sql<number>`count(*)` })
      .from(travelExpenses)
      .where(and(eq(travelExpenses.userId, trip.userId), isNull(travelExpenses.deletedAt)))
      .get();
    if ((total?.n ?? 0) >= LIMITS.travelExpenses) {
      throw new ConflictError(TOO_MANY_MESSAGE);
    }
  }

  async function moneyFor(
    ctx: Ctx,
    userId: string,
    input: {
      readonly day: string;
      readonly amountMinor: number;
      readonly currency: string;
      readonly rateScaled?: number | undefined;
      readonly rateSource?: 'api' | 'manual' | undefined;
    },
  ): Promise<MoneyTravel> {
    if (input.currency === 'BRL') {
      return {
        rateScaled: RATE_SCALE,
        rateSource: 'api',
        rateDay: input.day,
        brlCents: convertToBrl({
          amountMinor: input.amountMinor,
          currency: 'BRL',
          rateScaled: RATE_SCALE,
        }),
      };
    }
    if (input.rateScaled !== undefined) {
      return {
        rateScaled: input.rateScaled,
        rateSource: 'manual',
        rateDay: input.day,
        brlCents: convertToBrl({
          amountMinor: input.amountMinor,
          currency: input.currency,
          rateScaled: input.rateScaled,
        }),
      };
    }
    const resolved = await resolveRate(ctx, userId, input.currency, input.day);
    return {
      rateScaled: resolved.rateScaled,
      rateSource: 'api',
      rateDay: resolved.rateDay,
      brlCents: convertToBrl({
        amountMinor: input.amountMinor,
        currency: input.currency,
        rateScaled: resolved.rateScaled,
      }),
    };
  }

  function transactionLive(transactionId: string | null, userId: string): boolean {
    if (transactionId === null) {
      return false;
    }
    const row = db
      .select({ id: financeTransactions.id })
      .from(financeTransactions)
      .where(
        and(
          eq(financeTransactions.id, transactionId),
          eq(financeTransactions.userId, userId),
          isNull(financeTransactions.deletedAt),
        ),
      )
      .get();
    return row !== undefined;
  }

  function rateRows(userId: string) {
    return db
      .select({
        currency: travelRates.currency,
        day: travelRates.day,
        rateScaled: travelRates.rateScaled,
      })
      .from(travelRates)
      .where(and(eq(travelRates.userId, userId), isNull(travelRates.deletedAt)))
      .all();
  }

  function writeExpense(
    ctx: Ctx,
    trip: TravelTripRow,
    input: {
      readonly category: TravelBudgetCategory;
      readonly description: string;
      readonly day: string;
      readonly amountMinor: number;
      readonly currency: string;
      readonly accountId: string;
      readonly reservationId?: string | null;
      readonly paidByUserId?: string;
    },
    money: MoneyTravel,
    options: { readonly recordActivity?: boolean } = {},
  ): TravelExpense {
    const id = newId();
    const paidByUserId = input.paidByUserId ?? ctx.userId;
    const write = (): TravelExpense => {
      assertExpenseLimits(trip);
      const now = ctx.now();
      const categoryId = travelCategoryId(db, paidByUserId, input.category, now);
      db.insert(travelExpenses)
        .values({
          id,
          userId: trip.userId,
          createdAt: now,
          updatedAt: now,
          tripId: trip.id,
          category: input.category,
          description: input.description,
          day: input.day,
          amountMinor: input.amountMinor,
          currency: input.currency,
          rateScaled: money.rateScaled,
          rateSource: money.rateSource,
          rateDay: money.rateDay,
          brlCents: money.brlCents,
          accountId: input.accountId,
          paidByUserId,
          reservationId: input.reservationId ?? null,
          transactionId: null,
          revision: 1,
        })
        .run();
      const transactionId = finance.createTravelTransaction(ctx, {
        userId: paidByUserId,
        travelExpenseId: id,
        day: input.day,
        amountCents: money.brlCents,
        accountId: input.accountId,
        categoryId,
        description: input.description,
        note: `Viagem: ${trip.name}`,
      });
      db.update(travelExpenses)
        .set({ transactionId, updatedAt: ctx.now() })
        .where(eq(travelExpenses.id, id))
        .run();
      return detailOf(ctx, trip.id, id);
    };
    if (options.recordActivity === false) {
      return core.transaction(write);
    }
    return core.mutate(
      ctx,
      {
        action: 'create',
        entityType: 'travel_expense',
        entityId: id,
        summary: 'Gasto de viagem criado',
        snapshot: () => travelExpenseSnapshot(db, ctx.userId, id),
      },
      write,
    );
  }

  async function insertExpense(
    ctx: Ctx,
    trip: TravelTripRow,
    input: {
      readonly category: TravelBudgetCategory;
      readonly description: string;
      readonly day: string;
      readonly amountMinor: number;
      readonly currency: string;
      readonly rateScaled?: number | undefined;
      readonly rateSource?: 'api' | 'manual' | undefined;
      readonly accountId: string;
      readonly reservationId?: string | null;
      readonly paidByUserId?: string;
    },
    options: { readonly money?: MoneyTravel; readonly recordActivity?: boolean } = {},
  ): Promise<TravelExpense> {
    const money = options.money ?? (await moneyFor(ctx, ctx.userId, input));
    return writeExpense(ctx, trip, input, money, options);
  }

  function budgetOf(ctx: Ctx, trip: TravelTripRow): TravelBudgetSummary {
    const today = todayOf(ctx);
    core.transaction(() => {
      ensureTravelCategories(db, trip.userId, ctx.now());
    });
    const planned = db
      .select({ category: travelBudgets.category, plannedCents: travelBudgets.plannedCents })
      .from(travelBudgets)
      .where(and(eq(travelBudgets.tripId, trip.id), isNull(travelBudgets.deletedAt)))
      .all();
    const realizedRows = db
      .select({
        category: travelExpenses.category,
        cents: sql<number>`coalesce(sum(${travelExpenses.brlCents}), 0)`,
      })
      .from(travelExpenses)
      .where(and(eq(travelExpenses.tripId, trip.id), isNull(travelExpenses.deletedAt)))
      .groupBy(travelExpenses.category)
      .all();
    const payerTotals = db
      .select({
        paidByUserId: travelExpenses.paidByUserId,
        cents: sql<number>`coalesce(sum(${travelExpenses.brlCents}), 0)`,
      })
      .from(travelExpenses)
      .where(and(eq(travelExpenses.tripId, trip.id), isNull(travelExpenses.deletedAt)))
      .groupBy(travelExpenses.paidByUserId)
      .all();
    const reservations = db
      .select({
        type: travelReservations.type,
        status: travelReservations.status,
        paid: travelReservations.paid,
        amountMinor: travelReservations.amountMinor,
        currency: travelReservations.currency,
        startAt: travelReservations.startAt,
        timeZone: travelReservations.timeZone,
      })
      .from(travelReservations)
      .where(and(eq(travelReservations.tripId, trip.id), isNull(travelReservations.deletedAt)))
      .all();
    const realizedByCategory = new Map<TravelBudgetCategory, number>(
      realizedRows.map((row) => [row.category, row.cents]),
    );
    const predicted = predictedFromReservations(
      reservations.filter((row) => row.status !== 'cancelled'),
      rateRows(trip.userId),
      today,
    );
    const summary = budgetSummary({
      total: trip.budgetTotalCents,
      planned: planned.map((row) => ({ category: row.category, cents: row.plannedCents })),
      predicted,
      realized: TRAVEL_BUDGET_CATEGORIES.map((category) => ({
        category,
        cents: realizedByCategory.get(category) ?? 0,
      })),
    });
    const totals = new Map(payerTotals.map((row) => [row.paidByUserId, row.cents]));
    const names = payerNames([...totals.keys()]);
    const payerRows = [...totals.entries()]
      .map(([userId, brlCents]) => ({ userId, name: names.get(userId) ?? '', brlCents }))
      .sort((left, right) => right.brlCents - left.brlCents);
    const goalLines = goals.readMany(ctx, trip.goalId === null ? [] : [trip.goalId]);
    const goal = trip.goalId === null ? null : (goalLines.get(trip.goalId) ?? null);
    return {
      ...summary,
      categories: summary.categories.map((line) => ({ ...line })),
      payers: payerRows,
      goal,
    };
  }

  function assertPlanned(value: number): void {
    if (!Number.isSafeInteger(value) || value < 0 || value > MONEY_MAX_CENTS) {
      throw new ValidationError('Valor do orçamento inválido.');
    }
  }

  function writePlan(
    ctx: Ctx,
    trip: TravelTripRow,
    totalCents: number,
    changes: readonly { readonly category: TravelBudgetCategory; readonly plannedCents: number }[],
    summary: string,
  ): TravelBudgetSummary {
    assertPlanned(totalCents);
    for (const change of changes) {
      assertPlanned(change.plannedCents);
    }
    core.mutate(
      ctx,
      {
        action: 'update',
        entityType: TRAVEL_BUDGET_PLAN_TYPE,
        entityId: trip.id,
        summary,
        snapshot: () => travelBudgetPlanSnapshot(db, trip.id),
      },
      () => {
        const now = ctx.now();
        if (totalCents !== trip.budgetTotalCents) {
          db.update(travelTrips)
            .set({ budgetTotalCents: totalCents, revision: trip.revision + 1, updatedAt: now })
            .where(eq(travelTrips.id, trip.id))
            .run();
        }
        const existing = db
          .select()
          .from(travelBudgets)
          .where(and(eq(travelBudgets.tripId, trip.id), isNull(travelBudgets.deletedAt)))
          .all();
        const byCategory = new Map(existing.map((row) => [row.category, row]));
        for (const change of changes) {
          const row = byCategory.get(change.category);
          if (row === undefined) {
            db.insert(travelBudgets)
              .values({
                id: newId(),
                userId: trip.userId,
                createdAt: now,
                updatedAt: now,
                tripId: trip.id,
                category: change.category,
                plannedCents: change.plannedCents,
                revision: 1,
              })
              .run();
            continue;
          }
          if (row.plannedCents === change.plannedCents) {
            continue;
          }
          db.update(travelBudgets)
            .set({ plannedCents: change.plannedCents, revision: row.revision + 1, updatedAt: now })
            .where(eq(travelBudgets.id, row.id))
            .run();
        }
      },
    );
    return budgetOf(ctx, requireTrip(db, ctx, trip.id, 'viewer').row);
  }

  return {
    rates(ctx, query) {
      const day = targetDay(ctx, query);
      return resolveRate(ctx, ctx.userId, query.currency, day).then((resolved) =>
        toRate(query.currency, day, resolved),
      );
    },

    refreshRate(ctx, query) {
      const day = targetDay(ctx, query);
      if (query.currency === 'BRL') {
        return Promise.resolve(
          toRate(query.currency, day, {
            rateScaled: RATE_SCALE,
            rateDay: day,
            source: 'manual',
            stale: false,
            fetchedAt: ctx.now(),
          }),
        );
      }
      if (!onlineEnabled(db, ctx.userId)) {
        return Promise.reject(new InvalidStateError(RATES_OFFLINE_MESSAGE));
      }
      if (client === null) {
        return Promise.reject(new InvalidStateError(RATES_MISSING_MESSAGE));
      }
      const wanted = rateDayFor(day, todayOf(ctx));
      const pair = pairOf(query.currency);
      const userId = ctx.userId;
      return (async () => {
        if (pair !== null) {
          const firstInWindow = addDays(todayOf(ctx), -(LIMITS.travelRatesWindowDays - 1));
          const points =
            wanted >= firstInWindow
              ? await client.daily(pair, LIMITS.travelRatesWindowDays)
              : await singlePoint(client, pair, wanted);
          const fetchedAt = ctx.now();
          for (const point of points) {
            storePoint(userId, query.currency, point, fetchedAt);
          }
        }
        const chosen = pickRate(storedRows(db, userId, query.currency), wanted);
        if (chosen === null) {
          throw new InvalidStateError(RATES_MISSING_MESSAGE);
        }
        return toRate(query.currency, day, {
          rateScaled: chosen.rateScaled,
          rateDay: chosen.day,
          source: sourceOf(chosen.source),
          stale: chosen.day !== day,
          fetchedAt: chosen.fetchedAt,
        });
      })();
    },

    resolveMoney(ctx, _trip, input) {
      return moneyFor(ctx, ctx.userId, input);
    },

    budget(ctx, tripId) {
      const trip = loadTripForRead(db, ctx, tripId);
      return budgetOf(ctx, trip);
    },

    setBudget(ctx, tripId, category, plannedCents) {
      const trip = requireTrip(db, ctx, tripId, 'editor').row;
      return writePlan(
        ctx,
        trip,
        trip.budgetTotalCents,
        [{ category, plannedCents }],
        'Orçamento da viagem alterado',
      );
    },

    setPlan(ctx, tripId, input) {
      const trip = requireTrip(db, ctx, tripId, 'editor').row;
      return writePlan(
        ctx,
        trip,
        input.totalCents,
        input.categories.map((item) => ({
          category: item.category,
          plannedCents: item.plannedCents,
        })),
        'Orçamento da viagem alterado',
      );
    },

    setTotal(ctx, tripId, totalCents) {
      const trip = requireTrip(db, ctx, tripId, 'editor').row;
      return writePlan(ctx, trip, totalCents, [], 'Orçamento total da viagem alterado');
    },

    listExpenses(ctx, tripId, query) {
      loadTripForRead(db, ctx, tripId);
      const conditions = [
        eq(travelExpenses.tripId, tripId),
        isNull(travelExpenses.deletedAt),
        query.category === undefined ? undefined : eq(travelExpenses.category, query.category),
      ];
      if (query.cursor !== undefined) {
        conditions.push(afterExpenseCursor(decodeExpenseCursor(query.cursor)));
      }
      const rows = db
        .select()
        .from(travelExpenses)
        .where(and(...conditions))
        .orderBy(desc(travelExpenses.day), desc(travelExpenses.createdAt), desc(travelExpenses.id))
        .limit(query.limit + 1)
        .all();
      const pageRows = rows.slice(0, query.limit);
      const names = payerNames([...new Set(pageRows.map((row) => row.paidByUserId))]);
      const last = pageRows.at(-1);
      return {
        items: pageRows.map((row) => toExpense(row, names)),
        nextCursor:
          rows.length > query.limit && last !== undefined
            ? encodeExpenseCursor({ day: last.day, createdAt: last.createdAt, id: last.id })
            : null,
      };
    },

    async createExpense(ctx, tripId, input) {
      const trip = requireTrip(db, ctx, tripId, 'editor').row;
      const description = assertDescription(input.description);
      parseDay(input.day);
      const today = todayOf(ctx);
      const issue = travelExpenseFutureDayIssue(input.day, today);
      if (issue !== null) {
        throw new ValidationError(issue);
      }
      const accountId = accountForPayer(trip, ctx.userId, input.accountId ?? null);
      return insertExpense(ctx, trip, {
        category: input.category,
        description,
        day: input.day,
        amountMinor: input.amountMinor,
        currency: input.currency,
        rateScaled: input.rateScaled,
        rateSource: input.rateSource,
        accountId,
      });
    },

    async createReservationExpense(ctx, tripId, input, options = {}) {
      const trip = requireTrip(db, ctx, tripId, 'editor').row;
      const accountId = accountForPayer(trip, ctx.userId, input.accountId ?? null);
      const reservation = db
        .select({ id: travelReservations.id })
        .from(travelReservations)
        .where(
          and(
            eq(travelReservations.id, input.reservationId),
            eq(travelReservations.tripId, tripId),
            isNull(travelReservations.deletedAt),
          ),
        )
        .get();
      if (reservation === undefined) {
        throw new NotFoundError('Reserva não encontrada.');
      }
      return insertExpense(
        ctx,
        trip,
        {
          category: input.category,
          description: assertDescription(input.description),
          day: input.day,
          amountMinor: input.amountMinor,
          currency: input.currency,
          accountId,
          reservationId: input.reservationId,
        },
        options,
      );
    },

    createReservationExpenseSync(ctx, trip, input, money) {
      const accountId = accountForPayer(trip, ctx.userId, input.accountId ?? null);
      const reservation = db
        .select({ id: travelReservations.id })
        .from(travelReservations)
        .where(
          and(
            eq(travelReservations.id, input.reservationId),
            eq(travelReservations.tripId, trip.id),
            isNull(travelReservations.deletedAt),
          ),
        )
        .get();
      if (reservation === undefined) {
        throw new NotFoundError('Reserva não encontrada.');
      }
      return writeExpense(
        ctx,
        trip,
        {
          category: input.category,
          description: assertDescription(input.description),
          day: input.day,
          amountMinor: input.amountMinor,
          currency: input.currency,
          accountId,
          reservationId: input.reservationId,
        },
        money,
        { recordActivity: false },
      );
    },

    async updateExpense(ctx, tripId, id, baseRevision, patch) {
      const trip = requireTrip(db, ctx, tripId, 'editor').row;
      const row = findExpense(tripId, id);
      if (row.revision !== baseRevision) {
        throw new ConflictError(REVISION_MESSAGE, {
          currentRevision: row.revision,
          updatedAt: row.updatedAt,
        });
      }
      if (!transactionLive(row.transactionId, row.paidByUserId)) {
        throw new ConflictError(TRANSACTION_MISSING_MESSAGE);
      }
      const day = patch.day ?? row.day;
      parseDay(day);
      const issue = travelExpenseFutureDayIssue(day, todayOf(ctx));
      if (issue !== null) {
        throw new ValidationError(issue);
      }
      const amountMinor = patch.amountMinor ?? row.amountMinor;
      const currency = patch.currency ?? row.currency;
      const description =
        patch.description === undefined ? row.description : assertDescription(patch.description);
      const accountId = patch.accountId ?? row.accountId;
      assertAccount(trip, accountId, row.paidByUserId);
      const money: MoneyTravel = await (async () => {
        if (patch.rateScaled !== undefined) {
          return moneyFor(ctx, row.paidByUserId, {
            day,
            amountMinor,
            currency,
            rateScaled: patch.rateScaled,
            rateSource: patch.rateSource ?? 'manual',
          });
        }
        if (
          row.rateSource === 'manual' &&
          patch.rateSource !== 'api' &&
          currency === row.currency
        ) {
          return {
            rateScaled: row.rateScaled,
            rateSource: 'manual',
            rateDay: day,
            brlCents: convertToBrl({
              amountMinor,
              currency,
              rateScaled: row.rateScaled,
            }),
          };
        }
        if (day === row.day && currency === row.currency && patch.rateSource !== 'api') {
          return {
            rateScaled: row.rateScaled,
            rateSource: row.rateSource,
            rateDay: row.rateDay,
            brlCents: row.brlCents,
          };
        }
        return moneyFor(ctx, row.paidByUserId, { day, amountMinor, currency });
      })();
      const category = patch.category ?? row.category;
      const updated = core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'travel_expense',
          entityId: id,
          summary: 'Gasto de viagem alterado',
          snapshot: () => travelExpenseSnapshot(db, ctx.userId, id),
        },
        () => {
          const now = ctx.now();
          const categoryId = travelCategoryId(db, row.paidByUserId, category, now);
          db.update(travelExpenses)
            .set({
              category,
              description,
              day,
              amountMinor,
              currency,
              rateScaled: money.rateScaled,
              rateSource: money.rateSource,
              rateDay: money.rateDay,
              brlCents: money.brlCents,
              accountId,
              revision: row.revision + 1,
              updatedAt: now,
            })
            .where(eq(travelExpenses.id, id))
            .run();
          if (row.transactionId !== null) {
            finance.updateTravelTransaction(ctx, {
              userId: row.paidByUserId,
              transactionId: row.transactionId,
              day,
              amountCents: money.brlCents,
              accountId,
              categoryId,
              description,
              note: `Viagem: ${trip.name}`,
            });
          }
          return detailOf(ctx, tripId, id);
        },
      );
      return updated;
    },

    removeExpense(ctx, tripId, id, options = {}) {
      requireTrip(db, ctx, tripId, 'editor');
      const row = findExpense(tripId, id);
      const write = () => {
        const now = ctx.now();
        if (row.transactionId !== null && transactionLive(row.transactionId, row.paidByUserId)) {
          finance.deleteTravelTransaction(ctx, row.paidByUserId, row.transactionId);
        }
        db.update(travelExpenses)
          .set({ deletedAt: now, updatedAt: now })
          .where(eq(travelExpenses.id, id))
          .run();
      };
      if (options.recordActivity === false) {
        core.transaction(write);
        return;
      }
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: 'travel_expense_delete',
          entityId: id,
          summary: 'Gasto de viagem excluído',
          snapshot: () => travelExpenseSnapshot(db, ctx.userId, id),
        },
        write,
      );
    },

    manualRate(ctx, tripId, id, rateScaled, baseRevision) {
      const trip = requireTrip(db, ctx, tripId, 'editor').row;
      const row = findExpense(tripId, id);
      if (row.revision !== baseRevision) {
        throw new ConflictError(REVISION_MESSAGE, {
          currentRevision: row.revision,
          updatedAt: row.updatedAt,
        });
      }
      if (row.currency === 'BRL' && rateScaled !== RATE_SCALE) {
        throw new ValidationError('O gasto em reais usa a taxa 1.');
      }
      if (!transactionLive(row.transactionId, row.paidByUserId)) {
        throw new ConflictError(TRANSACTION_MISSING_MESSAGE);
      }
      const brlCents = convertToBrl({
        amountMinor: row.amountMinor,
        currency: row.currency,
        rateScaled,
      });
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'travel_expense',
          entityId: id,
          summary: 'Cotação do gasto corrigida',
          snapshot: () => travelExpenseSnapshot(db, ctx.userId, id),
        },
        () => {
          const now = ctx.now();
          const categoryId = travelCategoryId(db, row.paidByUserId, row.category, now);
          db.update(travelExpenses)
            .set({
              rateScaled,
              rateSource: 'manual',
              rateDay: row.day,
              brlCents,
              revision: row.revision + 1,
              updatedAt: now,
            })
            .where(eq(travelExpenses.id, id))
            .run();
          if (row.transactionId !== null) {
            finance.updateTravelTransaction(ctx, {
              userId: row.paidByUserId,
              transactionId: row.transactionId,
              day: row.day,
              amountCents: brlCents,
              accountId: row.accountId,
              categoryId,
              description: row.description,
              note: `Viagem: ${trip.name}`,
            });
          }
          return detailOf(ctx, tripId, id);
        },
      );
    },

    recreateTransaction(ctx, tripId, id) {
      const trip = requireTrip(db, ctx, tripId, 'editor').row;
      const row = findExpense(tripId, id);
      if (transactionLive(row.transactionId, row.paidByUserId)) {
        throw new ConflictError(TRANSACTION_EXISTS_MESSAGE);
      }
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'travel_expense',
          entityId: id,
          summary: 'Lançamento do gasto recriado',
          snapshot: () => travelExpenseSnapshot(db, ctx.userId, id),
        },
        () => {
          const now = ctx.now();
          const categoryId = travelCategoryId(db, row.paidByUserId, row.category, now);
          const transactionId = finance.createTravelTransaction(ctx, {
            userId: row.paidByUserId,
            travelExpenseId: id,
            day: row.day,
            amountCents: row.brlCents,
            accountId: row.accountId,
            categoryId,
            description: row.description,
            note: `Viagem: ${trip.name}`,
          });
          db.update(travelExpenses)
            .set({ transactionId, revision: row.revision + 1, updatedAt: now })
            .where(eq(travelExpenses.id, id))
            .run();
          return detailOf(ctx, tripId, id);
        },
      );
    },
  };
}

async function singlePoint(
  client: TravelRateClient,
  pair: string,
  day: string,
): Promise<TravelRatePoint[]> {
  const point = await client.on(pair, day);
  return point === null ? [] : [point];
}
