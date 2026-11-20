import { and, asc, eq, gte, inArray, isNull, lte, ne, sql } from 'drizzle-orm';
import type {
  Goal,
  GoalFinanceMetric,
  GoalSeriesPoint,
  Habit,
  ProjectStatusKind,
} from '@cupula/contracts';
import {
  cupolaMembers,
  financeAccounts,
  financeTransactions,
  goalCheckins,
  habitLogs,
  habits,
  projectStatuses,
  projects,
  scoped,
  taskCompletions,
  tasks,
} from '@cupula/db';
import type { CupulaDatabase, Habit as HabitRow } from '@cupula/db';
import { formatDay, parseDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';
import { addCents } from '../finance/money.ts';
import { isScheduledOn } from '../habits/schedule.ts';
import { isDone } from '../habits/stats.ts';
import { projectGoalFlags, projectGoalSeries } from '../projects/goal-source.ts';

export interface GoalSourceContext {
  readonly db: CupulaDatabase;
  readonly userId: string;
  readonly goal: Goal;
  readonly today: string;
  readonly timeZone: string;
}

export interface GoalSourceBatchContext {
  readonly db: CupulaDatabase;
  readonly userId: string;
  readonly goals: readonly Goal[];
  readonly today: string;
  readonly timeZone: string;
}

export interface GoalSourceResult {
  readonly currentValue: number;
  readonly series: readonly GoalSeriesPoint[];
  readonly habitRemoved: boolean;
  readonly projectRemoved?: boolean;
  readonly projectCancelled?: boolean;
}

export interface GoalSource {
  readonly id: string;
  read(context: GoalSourceContext): GoalSourceResult;
  readMany?(context: GoalSourceBatchContext): Map<string, GoalSourceResult>;
}

export class GoalSourceRegistry {
  readonly #sources = new Map<string, GoalSource>();

  register(source: GoalSource): void {
    if (this.#sources.has(source.id)) {
      throw new Error(`Fonte de meta registrada duas vezes: ${source.id}`);
    }
    this.#sources.set(source.id, source);
  }

  get(id: string): GoalSource {
    const source = this.#sources.get(id);
    if (source === undefined) {
      throw new ValidationError('Fonte de meta desconhecida.');
    }
    return source;
  }

  has(id: string): boolean {
    return this.#sources.has(id);
  }

  ids(): string[] {
    return [...this.#sources.keys()];
  }
}

function roundValue(value: number): number {
  return Math.round(value * 1_000) / 1_000;
}

function assertFinite(value: number): number {
  if (!Number.isFinite(value)) {
    throw new ValidationError('Valor de progresso inválido.');
  }
  return value;
}

function startValueOf(goal: Goal): number {
  return goal.startValue ?? 0;
}

interface DayValue {
  readonly day: string;
  readonly value: number;
}

function byDay(left: DayValue, right: DayValue): number {
  return left.day < right.day ? -1 : left.day > right.day ? 1 : 0;
}

function manualResultOf(goal: Goal, rows: readonly DayValue[]): GoalSourceResult {
  const byDayValue = new Map<string, number>();
  let current = startValueOf(goal);
  for (const row of rows) {
    current = assertFinite(row.value);
    byDayValue.set(row.day, current);
  }

  const series = [...byDayValue.entries()]
    .sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0))
    .map(([day, value]) => ({ day, value }));

  return { currentValue: current, series, habitRemoved: false };
}

export const manualGoalSource: GoalSource = {
  id: 'manual',
  read(context) {
    const rows = context.db
      .select({
        day: goalCheckins.day,
        value: goalCheckins.value,
        createdAt: goalCheckins.createdAt,
        id: goalCheckins.id,
      })
      .from(goalCheckins)
      .where(and(scoped(goalCheckins, context.userId), eq(goalCheckins.goalId, context.goal.id)))
      .orderBy(asc(goalCheckins.day), asc(goalCheckins.createdAt), asc(goalCheckins.id))
      .all();

    return manualResultOf(context.goal, rows);
  },
  readMany(context) {
    const results = new Map<string, GoalSourceResult>();
    if (context.goals.length === 0) {
      return results;
    }
    const ids = context.goals.map((goal) => goal.id);
    const rows = context.db
      .select({
        goalId: goalCheckins.goalId,
        day: goalCheckins.day,
        value: goalCheckins.value,
        createdAt: goalCheckins.createdAt,
        id: goalCheckins.id,
      })
      .from(goalCheckins)
      .where(and(scoped(goalCheckins, context.userId), inArray(goalCheckins.goalId, ids)))
      .orderBy(
        asc(goalCheckins.goalId),
        asc(goalCheckins.day),
        asc(goalCheckins.createdAt),
        asc(goalCheckins.id),
      )
      .all();

    const byGoal = new Map<string, DayValue[]>();
    for (const row of rows) {
      const list = byGoal.get(row.goalId);
      const entry = { day: row.day, value: row.value };
      if (list === undefined) {
        byGoal.set(row.goalId, [entry]);
      } else {
        list.push(entry);
      }
    }
    for (const goal of context.goals) {
      results.set(goal.id, manualResultOf(goal, byGoal.get(goal.id) ?? []));
    }
    return results;
  },
};

function storedDaysOfWeek(raw: string | null): number[] | null {
  if (raw === null) {
    return null;
  }
  const days = new Set<number>();
  for (const token of raw.split(',')) {
    if (/^[0-6]$/.test(token)) {
      days.add(Number(token));
    }
  }
  if (days.size === 0) {
    return null;
  }
  return [...days].sort((left, right) => left - right);
}

function habitContractOf(row: HabitRow): Habit {
  return {
    id: row.id,
    title: row.title,
    icon: row.icon,
    lifeAreaId: row.lifeAreaId,
    kind: row.kind,
    target: row.target,
    unit: row.unit,
    step: row.step,
    frequency: row.frequency,
    daysOfWeek: storedDaysOfWeek(row.daysOfWeek),
    timesPerWeek: row.timesPerWeek,
    reminderTime: row.reminderTime,
    startDay: row.startDay,
    archivedAt: row.archivedAt,
    pageId: row.pageId,
    position: row.position,
    revision: row.revision,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function startPoint(goal: Goal, value: number): GoalSeriesPoint {
  return { day: goal.startDay, value };
}

function emptyResult(goal: Goal, habitRemoved: boolean): GoalSourceResult {
  const startValue = startValueOf(goal);
  return { currentValue: startValue, series: [startPoint(goal, startValue)], habitRemoved };
}

interface HabitWindow {
  readonly from: string;
  readonly to: string;
}

function windowOf(goal: Goal, row: HabitRow, timeZone: string, today: string): HabitWindow | null {
  const from = goal.startDay > row.startDay ? goal.startDay : row.startDay;
  const deletedDay = row.deletedAt === null ? null : formatDay(row.deletedAt, timeZone);
  const to = deletedDay !== null && deletedDay < today ? deletedDay : today;
  return from > to ? null : { from, to };
}

function habitResultOf(
  goal: Goal,
  row: HabitRow,
  timeZone: string,
  logs: readonly DayValue[],
): GoalSourceResult {
  const habit = habitContractOf(row);
  const habitRemoved = row.deletedAt !== null;
  const startValue = startValueOf(goal);

  const values = new Map<string, number>();
  for (const log of logs) {
    values.set(log.day, log.value);
  }
  const days = [...values.entries()].map(([day, value]) => ({ day, value })).sort(byDay);

  const points = new Map<string, number>();
  points.set(goal.startDay, startValue);

  if (goal.habitMetric === 'days') {
    const archived = row.archivedAt === null ? null : formatDay(row.archivedAt, timeZone);
    let doneDays = 0;
    for (const entry of days) {
      if (!isScheduledOn(habit, entry.day, archived)) {
        continue;
      }
      if (isDone(habit, entry.value)) {
        doneDays += 1;
        points.set(entry.day, startValue + doneDays);
      }
    }
    return {
      currentValue: assertFinite(startValue + doneDays),
      series: sortedPoints(points),
      habitRemoved,
    };
  }

  let total = startValue;
  for (const entry of days) {
    if (!Number.isFinite(entry.value) || entry.value <= 0) {
      continue;
    }
    total = roundValue(total + entry.value);
    points.set(entry.day, total);
  }
  return { currentValue: assertFinite(total), series: sortedPoints(points), habitRemoved };
}

function logsOfHabits(
  context: GoalSourceContext | GoalSourceBatchContext,
  habitIds: readonly string[],
  from: string,
  to: string,
): readonly (DayValue & { readonly habitId: string })[] {
  return context.db
    .select({
      habitId: habitLogs.habitId,
      day: habitLogs.day,
      value: habitLogs.value,
      createdAt: habitLogs.createdAt,
      id: habitLogs.id,
    })
    .from(habitLogs)
    .where(
      and(
        scoped(habitLogs, context.userId),
        inArray(habitLogs.habitId, [...habitIds]),
        gte(habitLogs.day, from),
        lte(habitLogs.day, to),
      ),
    )
    .orderBy(
      asc(habitLogs.habitId),
      asc(habitLogs.day),
      asc(habitLogs.createdAt),
      asc(habitLogs.id),
    )
    .all();
}

export const habitGoalSource: GoalSource = {
  id: 'habit',
  read(context) {
    const { goal } = context;
    if (goal.habitId === null) {
      throw new ValidationError('Meta alimentada por hábito sem hábito ligado.');
    }
    if (goal.habitMetric === null) {
      throw new ValidationError('Meta alimentada por hábito sem métrica.');
    }
    const row = context.db
      .select()
      .from(habits)
      .where(and(eq(habits.userId, context.userId), eq(habits.id, goal.habitId)))
      .get();
    if (row === undefined) {
      return emptyResult(goal, true);
    }

    const window = windowOf(goal, row, context.timeZone, context.today);
    if (window === null) {
      return emptyResult(goal, row.deletedAt !== null);
    }

    const logs = logsOfHabits(context, [row.id], window.from, window.to);
    return habitResultOf(goal, row, context.timeZone, logs);
  },

  readMany(context) {
    const results = new Map<string, GoalSourceResult>();
    if (context.goals.length === 0) {
      return results;
    }

    const habitIds = new Set<string>();
    for (const goal of context.goals) {
      if (goal.habitId === null) {
        throw new ValidationError('Meta alimentada por hábito sem hábito ligado.');
      }
      if (goal.habitMetric === null) {
        throw new ValidationError('Meta alimentada por hábito sem métrica.');
      }
      habitIds.add(goal.habitId);
    }

    const rows = context.db
      .select()
      .from(habits)
      .where(and(eq(habits.userId, context.userId), inArray(habits.id, [...habitIds])))
      .all();
    const rowsById = new Map(rows.map((row) => [row.id, row]));

    interface PendingGoal {
      readonly goal: Goal;
      readonly row: HabitRow;
      readonly window: HabitWindow;
    }
    const pending: PendingGoal[] = [];
    let queryFrom: string | null = null;
    let queryTo: string | null = null;

    for (const goal of context.goals) {
      const row = goal.habitId === null ? undefined : rowsById.get(goal.habitId);
      if (row === undefined) {
        results.set(goal.id, emptyResult(goal, true));
        continue;
      }
      const window = windowOf(goal, row, context.timeZone, context.today);
      if (window === null) {
        results.set(goal.id, emptyResult(goal, row.deletedAt !== null));
        continue;
      }
      pending.push({ goal, row, window });
      if (queryFrom === null || window.from < queryFrom) {
        queryFrom = window.from;
      }
      if (queryTo === null || window.to > queryTo) {
        queryTo = window.to;
      }
    }

    if (pending.length === 0 || queryFrom === null || queryTo === null) {
      return results;
    }

    const logs = logsOfHabits(context, [...habitIds], queryFrom, queryTo);
    const byHabit = new Map<string, DayValue[]>();
    for (const log of logs) {
      const list = byHabit.get(log.habitId);
      const entry = { day: log.day, value: log.value };
      if (list === undefined) {
        byHabit.set(log.habitId, [entry]);
      } else {
        list.push(entry);
      }
    }

    for (const entry of pending) {
      const inWindow = (byHabit.get(entry.row.id) ?? []).filter(
        (log) => log.day >= entry.window.from && log.day <= entry.window.to,
      );
      results.set(entry.goal.id, habitResultOf(entry.goal, entry.row, context.timeZone, inWindow));
    }
    return results;
  },
};

function sortedPoints(points: ReadonlyMap<string, number>): GoalSeriesPoint[] {
  return [...points.entries()]
    .sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0))
    .map(([day, value]) => ({ day, value }));
}

interface FinanceGoalAccount {
  readonly accountId: string;
  readonly openingBalanceCents: number;
  readonly openingDay: string;
  readonly archivedDay: string | null;
}

interface FinanceGoalData {
  readonly accounts: readonly FinanceGoalAccount[];
  readonly movements: ReadonlyMap<string, ReadonlyMap<string, number>>;
}

function centsToReais(cents: number): number {
  return cents / 100;
}

function financeActiveAt(account: FinanceGoalAccount, day: string): boolean {
  return account.openingDay <= day && (account.archivedDay === null || account.archivedDay >= day);
}

function financeEffectiveDay(account: FinanceGoalAccount, today: string): string {
  return account.archivedDay !== null && account.archivedDay < today ? account.archivedDay : today;
}

function financeMovements(
  db: CupulaDatabase,
  userId: string,
  accountIds: readonly string[],
): Map<string, Map<string, number>> {
  const result = new Map<string, Map<string, number>>();
  if (accountIds.length === 0) {
    return result;
  }
  const ids = [...accountIds];
  const signedOnAccount = sql<number>`coalesce(sum(case
    when ${financeTransactions.kind} = 'income' then ${financeTransactions.amountCents}
    when ${financeTransactions.kind} = 'adjustment' then ${financeTransactions.amountCents}
    else -${financeTransactions.amountCents} end), 0)`;

  const outgoing = db
    .select({
      accountId: financeTransactions.accountId,
      day: financeTransactions.day,
      totalCents: signedOnAccount,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        eq(financeTransactions.status, 'cleared'),
        inArray(financeTransactions.accountId, ids),
      ),
    )
    .groupBy(financeTransactions.accountId, financeTransactions.day)
    .all();

  const incoming = db
    .select({
      accountId: financeTransactions.transferAccountId,
      day: financeTransactions.day,
      totalCents: sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        eq(financeTransactions.status, 'cleared'),
        eq(financeTransactions.kind, 'transfer'),
        inArray(financeTransactions.transferAccountId, ids),
      ),
    )
    .groupBy(financeTransactions.transferAccountId, financeTransactions.day)
    .all();

  const add = (accountId: string | null, day: string, cents: number): void => {
    if (accountId === null) {
      return;
    }
    const byDay = result.get(accountId) ?? new Map<string, number>();
    byDay.set(day, addCents(byDay.get(day) ?? 0, cents));
    result.set(accountId, byDay);
  };
  for (const row of outgoing) {
    add(row.accountId, row.day, row.totalCents);
  }
  for (const row of incoming) {
    add(row.accountId, row.day, row.totalCents);
  }
  return result;
}

function financeDataOf(
  db: CupulaDatabase,
  userId: string,
  goals: readonly Goal[],
  timeZone: string,
): FinanceGoalData {
  const ids = new Set<string>();
  for (const goal of goals) {
    for (const accountId of goal.financeAccountIds) {
      ids.add(accountId);
    }
  }
  if (ids.size === 0) {
    return { accounts: [], movements: new Map() };
  }
  const rows = db
    .select()
    .from(financeAccounts)
    .where(and(eq(financeAccounts.userId, userId), inArray(financeAccounts.id, [...ids])))
    .all();
  const accounts: FinanceGoalAccount[] = [];
  for (const row of rows) {
    if (row.deletedAt !== null) {
      continue;
    }
    accounts.push({
      accountId: row.id,
      openingBalanceCents: row.openingBalanceCents,
      openingDay: row.openingDay,
      archivedDay: row.archivedAt === null ? null : formatDay(row.archivedAt, timeZone),
    });
  }
  return {
    accounts,
    movements: financeMovements(
      db,
      userId,
      accounts.map((account) => account.accountId),
    ),
  };
}

function financeBalanceOf(
  account: FinanceGoalAccount,
  movements: FinanceGoalData['movements'],
  day: string,
): number {
  if (!financeActiveAt(account, day)) {
    return 0;
  }
  let total = account.openingBalanceCents;
  for (const [movementDay, cents] of movements.get(account.accountId) ?? []) {
    if (movementDay >= account.openingDay && movementDay <= day) {
      total = addCents(total, cents);
    }
  }
  return total;
}

function financeBalanceSeries(
  accounts: readonly FinanceGoalAccount[],
  movements: FinanceGoalData['movements'],
  from: string,
  to: string,
): GoalSeriesPoint[] {
  const days = new Set<string>();
  for (const account of accounts) {
    for (const day of movements.get(account.accountId)?.keys() ?? []) {
      if (
        day >= from &&
        day <= to &&
        day >= account.openingDay &&
        (account.archivedDay === null || day <= account.archivedDay)
      ) {
        days.add(day);
      }
    }
  }
  const ordered = [...days].sort();
  const anchor = ordered[0] === from ? ordered : [from, ...ordered];

  const running = new Map<string, number>();
  for (const account of accounts) {
    let value = 0;
    if (account.openingDay <= from) {
      value = account.openingBalanceCents;
      for (const [movementDay, cents] of movements.get(account.accountId) ?? []) {
        if (movementDay >= account.openingDay && movementDay < from) {
          value = addCents(value, cents);
        }
      }
    }
    running.set(account.accountId, value);
  }

  const points: GoalSeriesPoint[] = [];
  for (const day of anchor) {
    for (const account of accounts) {
      if (account.openingDay === day) {
        running.set(account.accountId, account.openingBalanceCents);
      }
      const cents = movements.get(account.accountId)?.get(day);
      if (
        cents !== undefined &&
        day >= account.openingDay &&
        (account.archivedDay === null || day <= account.archivedDay)
      ) {
        running.set(account.accountId, (running.get(account.accountId) ?? 0) + cents);
      }
    }
    let total = 0;
    for (const account of accounts) {
      if (account.openingDay <= day) {
        total = addCents(total, running.get(account.accountId) ?? 0);
      }
    }
    points.push({ day, value: centsToReais(total) });
  }
  return points;
}

function financeSavedSeries(
  accounts: readonly FinanceGoalAccount[],
  movements: FinanceGoalData['movements'],
  from: string,
  to: string,
): GoalSeriesPoint[] {
  const days = new Set<string>([from]);
  for (const account of accounts) {
    for (const day of movements.get(account.accountId)?.keys() ?? []) {
      if (
        day >= from &&
        day <= to &&
        day >= account.openingDay &&
        (account.archivedDay === null || day <= account.archivedDay)
      ) {
        days.add(day);
      }
    }
  }
  const ordered = [...days].sort();
  const points: GoalSeriesPoint[] = [];
  let cumulative = 0;
  for (const day of ordered) {
    for (const account of accounts) {
      if (!financeActiveAt(account, day)) {
        continue;
      }
      cumulative = addCents(cumulative, movements.get(account.accountId)?.get(day) ?? 0);
    }
    points.push({ day, value: centsToReais(cumulative) });
  }
  return points;
}

function financeResultOf(goal: Goal, data: FinanceGoalData, today: string): GoalSourceResult {
  const metric: GoalFinanceMetric | null = goal.financeMetric;
  if (metric === null) {
    throw new ValidationError('Meta financeira sem métrica.');
  }
  parseDay(goal.startDay);
  parseDay(today);
  const from = goal.startDay;
  const to = today > from ? today : from;

  if (metric === 'saved') {
    let current = 0;
    for (const account of data.accounts) {
      const limit = financeEffectiveDay(account, today);
      if (limit < from) {
        continue;
      }
      for (const [day, cents] of data.movements.get(account.accountId) ?? []) {
        if (day >= from && day <= limit && day >= account.openingDay) {
          current = addCents(current, cents);
        }
      }
    }
    return {
      currentValue: centsToReais(current),
      series: financeSavedSeries(data.accounts, data.movements, from, to),
      habitRemoved: false,
    };
  }

  let current = 0;
  for (const account of data.accounts) {
    current = addCents(
      current,
      financeBalanceOf(account, data.movements, financeEffectiveDay(account, today)),
    );
  }
  return {
    currentValue: centsToReais(current),
    series: financeBalanceSeries(data.accounts, data.movements, from, to),
    habitRemoved: false,
  };
}

function financeEmptyResult(goal: Goal): GoalSourceResult {
  return {
    currentValue: 0,
    series: [{ day: goal.startDay, value: 0 }],
    habitRemoved: false,
  };
}

export const financeGoalSource: GoalSource = {
  id: 'finance',
  read(context) {
    const data = financeDataOf(context.db, context.userId, [context.goal], context.timeZone);
    if (data.accounts.length === 0) {
      return financeEmptyResult(context.goal);
    }
    return financeResultOf(context.goal, data, context.today);
  },
  readMany(context) {
    const results = new Map<string, GoalSourceResult>();
    if (context.goals.length === 0) {
      return results;
    }
    const data = financeDataOf(context.db, context.userId, context.goals, context.timeZone);
    const accountsById = new Map(data.accounts.map((account) => [account.accountId, account]));
    for (const goal of context.goals) {
      const accounts: FinanceGoalAccount[] = [];
      for (const accountId of goal.financeAccountIds) {
        const account = accountsById.get(accountId);
        if (account !== undefined && !accounts.includes(account)) {
          accounts.push(account);
        }
      }
      results.set(
        goal.id,
        accounts.length === 0
          ? financeEmptyResult(goal)
          : financeResultOf(goal, { accounts, movements: data.movements }, context.today),
      );
    }
    return results;
  },
};

interface ProjectGoalRow {
  readonly id: string;
  readonly name: string;
  readonly statusKind: ProjectStatusKind;
  readonly closedAt: number | null;
  readonly deletedAt: number | null;
}

interface ProjectGoalData {
  readonly projects: ReadonlyMap<string, ProjectGoalRow>;
  readonly completions: ReadonlyMap<string, readonly string[]>;
}

function projectGoalDataOf(
  db: CupulaDatabase,
  userId: string,
  projectIds: readonly string[],
  timeZone: string,
): ProjectGoalData {
  const projectsById = new Map<string, ProjectGoalRow>();
  if (projectIds.length === 0) {
    return { projects: projectsById, completions: new Map() };
  }
  const ids = [...new Set(projectIds)];

  const projectRows = db
    .select({
      id: projects.id,
      name: projects.name,
      closedAt: projects.closedAt,
      deletedAt: projects.deletedAt,
      statusKind: projectStatuses.kind,
    })
    .from(projects)
    .innerJoin(projectStatuses, eq(projectStatuses.id, projects.statusId))
    .innerJoin(
      cupolaMembers,
      and(
        eq(cupolaMembers.cupolaId, projects.cupolaId),
        eq(cupolaMembers.userId, userId),
        isNull(cupolaMembers.deletedAt),
      ),
    )
    .where(inArray(projects.id, ids))
    .all();
  for (const row of projectRows) {
    projectsById.set(row.id, row);
  }

  const completionRows = db
    .select({ projectId: tasks.projectId, completedAt: taskCompletions.completedAt })
    .from(taskCompletions)
    .innerJoin(tasks, eq(tasks.id, taskCompletions.taskId))
    .where(
      and(
        inArray(tasks.projectId, ids),
        isNull(tasks.parentId),
        isNull(tasks.deletedAt),
        ne(tasks.status, 'cancelled'),
        isNull(taskCompletions.deletedAt),
      ),
    )
    .all();

  const completions = new Map<string, string[]>();
  for (const row of completionRows) {
    if (row.projectId === null) {
      continue;
    }
    const day = formatDay(row.completedAt, timeZone);
    const days = completions.get(row.projectId);
    if (days === undefined) {
      completions.set(row.projectId, [day]);
    } else {
      days.push(day);
    }
  }

  return { projects: projectsById, completions };
}

function projectResultOf(
  goal: Goal,
  data: ProjectGoalData,
  today: string,
  timeZone: string,
): GoalSourceResult {
  const startValue = startValueOf(goal);
  const project = goal.projectId === null ? undefined : data.projects.get(goal.projectId);
  const flags = projectGoalFlags(project ?? null);
  const points: GoalSeriesPoint[] = [startPoint(goal, startValue)];
  if (flags.projectRemoved || project === undefined) {
    return { currentValue: startValue, series: points, habitRemoved: false, ...flags };
  }

  const closedDay = project.closedAt === null ? null : formatDay(project.closedAt, timeZone);
  const endDay = closedDay !== null && closedDay < today ? closedDay : today;
  if (endDay < goal.startDay) {
    return { currentValue: startValue, series: points, habitRemoved: false, ...flags };
  }

  const days = data.completions.get(project.id) ?? [];
  const series = projectGoalSeries(days, goal.startDay, endDay, startValue);
  const last = series[series.length - 1];
  return {
    currentValue: last === undefined ? startValue : assertFinite(last.value),
    series,
    habitRemoved: false,
    ...flags,
  };
}

export const projectGoalSource: GoalSource = {
  id: 'project',
  read(context) {
    const { goal } = context;
    if (goal.projectId === null) {
      throw new ValidationError('Meta alimentada por projeto sem projeto ligado.');
    }
    const data = projectGoalDataOf(context.db, context.userId, [goal.projectId], context.timeZone);
    return projectResultOf(goal, data, context.today, context.timeZone);
  },

  readMany(context) {
    const results = new Map<string, GoalSourceResult>();
    if (context.goals.length === 0) {
      return results;
    }
    const projectIds: string[] = [];
    for (const goal of context.goals) {
      if (goal.projectId === null) {
        throw new ValidationError('Meta alimentada por projeto sem projeto ligado.');
      }
      projectIds.push(goal.projectId);
    }
    const data = projectGoalDataOf(context.db, context.userId, projectIds, context.timeZone);
    for (const goal of context.goals) {
      results.set(goal.id, projectResultOf(goal, data, context.today, context.timeZone));
    }
    return results;
  },
};

export function createGoalSourceRegistry(): GoalSourceRegistry {
  const registry = new GoalSourceRegistry();
  registry.register(manualGoalSource);
  registry.register(habitGoalSource);
  registry.register(financeGoalSource);
  registry.register(projectGoalSource);
  return registry;
}
