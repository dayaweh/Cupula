import {
  and,
  asc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';
import { LIMITS, MIN_YEAR } from '@cupula/contracts';
import type { TravelTrip, YearSummary } from '@cupula/contracts';
import {
  cupolaMembers,
  cupolas,
  dreams,
  financeCategories,
  financeTransactions,
  goals,
  habitLogs,
  habits,
  journalDays,
  lifeAreas,
  lifeWheelScores,
  pages,
  projectMemberAreas,
  projects,
  specialPages,
  tasks,
  weeklyReviews,
} from '@cupula/db';
import type { CupulaDatabase } from '@cupula/db';
import { addDays, dayStartMs, formatDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ValidationError } from '../errors.ts';
import { isScheduled } from '../habits/schedule.ts';
import { isDone } from '../habits/stats.ts';
import { toHabit } from './habits.ts';
import type { TravelTripsService } from './travel-trips.ts';
import { userTimeZone } from './settings.ts';

const YEAR_MESSAGE = 'Ano fora do intervalo.';

export interface YearSummaryServiceDeps {
  readonly trips: TravelTripsService;
}

export interface YearSummaryService {
  read(ctx: Ctx, year: number): YearSummary;
}

function accessibleCupolaIds(db: CupulaDatabase, userId: string): string[] {
  return db
    .select({ id: cupolaMembers.cupolaId })
    .from(cupolaMembers)
    .innerJoin(cupolas, and(eq(cupolas.id, cupolaMembers.cupolaId), isNull(cupolas.deletedAt)))
    .where(and(eq(cupolaMembers.userId, userId), isNull(cupolaMembers.deletedAt)))
    .all()
    .map((row) => row.id);
}

function accessibleProjectIds(db: CupulaDatabase, userId: string): string[] {
  return db
    .select({ id: projects.id })
    .from(projects)
    .innerJoin(
      cupolaMembers,
      and(
        eq(cupolaMembers.cupolaId, projects.cupolaId),
        eq(cupolaMembers.userId, userId),
        isNull(cupolaMembers.deletedAt),
      ),
    )
    .innerJoin(cupolas, and(eq(cupolas.id, projects.cupolaId), isNull(cupolas.deletedAt)))
    .where(isNull(projects.deletedAt))
    .all()
    .map((row) => row.id);
}

function countByArea(rows: readonly { lifeAreaId: string | null; n: number }[]) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (row.lifeAreaId === null) {
      continue;
    }
    counts.set(row.lifeAreaId, row.n);
  }
  return counts;
}

export function createYearSummaryService(
  core: Core,
  deps: YearSummaryServiceDeps,
): YearSummaryService {
  const { db } = core;

  return {
    read(ctx, year) {
      const timeZone = userTimeZone(db, ctx.userId);
      const today = formatDay(ctx.now(), timeZone);
      const currentYear = Number(today.slice(0, 4));
      if (!Number.isSafeInteger(year) || year < MIN_YEAR || year > currentYear) {
        throw new ValidationError(YEAR_MESSAGE);
      }
      const from = `${String(year)}-01-01`;
      const to = year < currentYear ? `${String(year)}-12-31` : today;
      const start = dayStartMs(from, timeZone);
      const end = dayStartMs(addDays(to, 1), timeZone);
      const cupolasOfUser = accessibleCupolaIds(db, ctx.userId);
      const projectIds = accessibleProjectIds(db, ctx.userId);
      const visibleTask =
        projectIds.length === 0
          ? eq(tasks.userId, ctx.userId)
          : or(eq(tasks.userId, ctx.userId), inArray(tasks.projectId, projectIds));

      const projectTaskCounts = countByArea(
        db
          .select({ lifeAreaId: tasks.lifeAreaId, n: sql<number>`count(*)` })
          .from(tasks)
          .where(
            and(
              isNull(tasks.deletedAt),
              eq(tasks.status, 'done'),
              isNotNull(tasks.completedAt),
              gte(tasks.completedAt, start),
              lt(tasks.completedAt, end),
              isNotNull(tasks.lifeAreaId),
              visibleTask,
            ),
          )
          .groupBy(tasks.lifeAreaId)
          .all(),
      );

      const goalCounts = countByArea(
        db
          .select({ lifeAreaId: goals.lifeAreaId, n: sql<number>`count(*)` })
          .from(goals)
          .where(
            and(
              eq(goals.userId, ctx.userId),
              isNull(goals.deletedAt),
              isNotNull(goals.completedAt),
              gte(goals.completedAt, start),
              lt(goals.completedAt, end),
              isNotNull(goals.lifeAreaId),
            ),
          )
          .groupBy(goals.lifeAreaId)
          .all(),
      );

      const habitCounts = countByArea(
        db
          .select({ lifeAreaId: habits.lifeAreaId, n: sql<number>`count(*)` })
          .from(habitLogs)
          .innerJoin(habits, eq(habits.id, habitLogs.habitId))
          .where(
            and(
              eq(habitLogs.userId, ctx.userId),
              isNull(habitLogs.deletedAt),
              gt(habitLogs.value, 0),
              gte(habitLogs.day, from),
              lt(habitLogs.day, addDays(to, 1)),
              eq(habits.userId, ctx.userId),
              isNull(habits.deletedAt),
              isNotNull(habits.lifeAreaId),
              sql`((${habits.kind} = 'check' and ${habitLogs.value} >= 1) or (${habits.kind} = 'quantity' and ${habits.target} is not null and ${habitLogs.value} >= ${habits.target}))`,
            ),
          )
          .groupBy(habits.lifeAreaId)
          .all(),
      );

      const dreamCounts = countByArea(
        db
          .select({ lifeAreaId: dreams.lifeAreaId, n: sql<number>`count(*)` })
          .from(dreams)
          .where(
            and(
              isNull(dreams.deletedAt),
              isNotNull(dreams.realizedDay),
              gte(dreams.realizedDay, from),
              lte(dreams.realizedDay, to),
              isNotNull(dreams.lifeAreaId),
              or(
                and(isNull(dreams.cupolaId), eq(dreams.userId, ctx.userId)),
                ...(cupolasOfUser.length === 0 ? [] : [inArray(dreams.cupolaId, cupolasOfUser)]),
              ),
            ),
          )
          .groupBy(dreams.lifeAreaId)
          .all(),
      );

      const tripItems: TravelTrip[] = [];
      let cursor: string | undefined;
      for (;;) {
        const page = deps.trips.list(ctx, {
          year,
          sort: 'date',
          limit: LIMITS.pageSize,
          ...(cursor === undefined ? {} : { cursor }),
        });
        tripItems.push(...page.items);
        if (page.nextCursor === null) {
          break;
        }
        cursor = page.nextCursor;
      }
      const yearTrips = tripItems.filter(
        (trip) =>
          trip.status !== 'cancelled' &&
          trip.endDay !== null &&
          trip.endDay >= from &&
          trip.endDay <= to,
      );
      const tripCounts = new Map<string, number>();
      for (const trip of yearTrips) {
        if (trip.lifeAreaId === null) {
          continue;
        }
        tripCounts.set(trip.lifeAreaId, (tripCounts.get(trip.lifeAreaId) ?? 0) + 1);
      }

      const closedProjectCounts = countByArea(
        db
          .select({ lifeAreaId: projectMemberAreas.lifeAreaId, n: sql<number>`count(*)` })
          .from(projectMemberAreas)
          .innerJoin(projects, eq(projects.id, projectMemberAreas.projectId))
          .where(
            and(
              eq(projectMemberAreas.userId, ctx.userId),
              isNull(projectMemberAreas.deletedAt),
              isNotNull(projectMemberAreas.lifeAreaId),
              isNull(projects.deletedAt),
              isNotNull(projects.closedAt),
              gte(projects.closedAt, start),
              lt(projects.closedAt, end),
              projectIds.length === 0 ? sql`1 = 0` : inArray(projects.id, projectIds),
            ),
          )
          .groupBy(projectMemberAreas.lifeAreaId)
          .all(),
      );

      const wheelAverages = new Map<string, number>();
      for (const row of db
        .select({
          lifeAreaId: lifeWheelScores.lifeAreaId,
          average: sql<number>`avg(${lifeWheelScores.score})`,
        })
        .from(lifeWheelScores)
        .where(
          and(
            eq(lifeWheelScores.userId, ctx.userId),
            isNull(lifeWheelScores.deletedAt),
            gte(lifeWheelScores.month, `${String(year)}-01`),
            lte(lifeWheelScores.month, `${String(year)}-12`),
          ),
        )
        .groupBy(lifeWheelScores.lifeAreaId)
        .all()) {
        wheelAverages.set(row.lifeAreaId, Math.round(row.average * 10) / 10);
      }

      const areaRows = db
        .select()
        .from(lifeAreas)
        .where(and(eq(lifeAreas.userId, ctx.userId), isNull(lifeAreas.deletedAt)))
        .orderBy(asc(lifeAreas.position), asc(lifeAreas.createdAt), asc(lifeAreas.id))
        .all();

      const dreamList = db
        .select({
          id: dreams.id,
          title: dreams.title,
          day: dreams.realizedDay,
          imageFileId: dreams.imageFileId,
        })
        .from(dreams)
        .where(
          and(
            isNull(dreams.deletedAt),
            isNotNull(dreams.realizedDay),
            gte(dreams.realizedDay, from),
            lte(dreams.realizedDay, to),
            or(
              and(isNull(dreams.cupolaId), eq(dreams.userId, ctx.userId)),
              ...(cupolasOfUser.length === 0 ? [] : [inArray(dreams.cupolaId, cupolasOfUser)]),
            ),
          ),
        )
        .orderBy(asc(dreams.realizedDay), asc(dreams.title), asc(dreams.id))
        .all()
        .map((row) => ({
          id: row.id,
          title: row.title,
          day: row.day ?? from,
          imageFileId: row.imageFileId,
        }));

      const goalList = db
        .select({ id: goals.id, title: goals.title, completedAt: goals.completedAt })
        .from(goals)
        .where(
          and(
            eq(goals.userId, ctx.userId),
            isNull(goals.deletedAt),
            isNotNull(goals.completedAt),
            gte(goals.completedAt, start),
            lt(goals.completedAt, end),
          ),
        )
        .orderBy(asc(goals.completedAt), asc(goals.id))
        .all()
        .map((row) => ({
          id: row.id,
          title: row.title,
          day: formatDay(row.completedAt ?? ctx.now(), timeZone),
        }));

      const tripList = [...yearTrips]
        .sort((left, right) => {
          const byEnd = (left.endDay ?? '').localeCompare(right.endDay ?? '');
          if (byEnd !== 0) {
            return byEnd;
          }
          const byName = left.name.localeCompare(right.name, 'pt-BR');
          return byName !== 0 ? byName : left.id.localeCompare(right.id);
        })
        .map((trip) => ({
          id: trip.id,
          name: trip.name,
          startDay: trip.startDay,
          endDay: trip.endDay,
          coverFileId: trip.coverFileId,
        }));

      const habitRows = db
        .select()
        .from(habits)
        .where(and(eq(habits.userId, ctx.userId), isNull(habits.deletedAt)))
        .orderBy(asc(habits.position), asc(habits.createdAt), asc(habits.id))
        .all();
      const habitValues = new Map<string, Map<string, number>>();
      for (const row of db
        .select({ habitId: habitLogs.habitId, day: habitLogs.day, value: habitLogs.value })
        .from(habitLogs)
        .where(
          and(
            eq(habitLogs.userId, ctx.userId),
            isNull(habitLogs.deletedAt),
            gte(habitLogs.day, from),
            lte(habitLogs.day, to),
          ),
        )
        .orderBy(asc(habitLogs.habitId), asc(habitLogs.day))
        .all()) {
        const values = habitValues.get(row.habitId) ?? new Map<string, number>();
        values.set(row.day, row.value);
        habitValues.set(row.habitId, values);
      }
      const streakItems: { habitId: string; title: string; days: number }[] = [];
      for (const row of habitRows) {
        const values = habitValues.get(row.id);
        if (values === undefined) {
          continue;
        }
        const habit = toHabit(row);
        const first = row.startDay > from ? row.startDay : from;
        let run = 0;
        let best = 0;
        for (let day = first; day <= to; day = addDays(day, 1)) {
          if (!isScheduled(habit, day, timeZone)) {
            continue;
          }
          if (isDone(habit, values.get(day) ?? 0)) {
            run += 1;
            if (run > best) {
              best = run;
            }
          } else {
            run = 0;
          }
        }
        if (best > 0) {
          streakItems.push({ habitId: row.id, title: row.title, days: best });
        }
      }
      const habitStreaks = streakItems
        .sort((left, right) => {
          if (left.days !== right.days) {
            return right.days - left.days;
          }
          const byTitle = left.title.localeCompare(right.title, 'pt-BR');
          return byTitle !== 0 ? byTitle : left.habitId.localeCompare(right.habitId);
        })
        .slice(0, 3);

      let incomeCents = 0;
      let expenseCents = 0;
      for (const row of db
        .select({
          kind: financeTransactions.kind,
          total: sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`,
        })
        .from(financeTransactions)
        .where(
          and(
            eq(financeTransactions.userId, ctx.userId),
            isNull(financeTransactions.deletedAt),
            eq(financeTransactions.status, 'cleared'),
            gte(financeTransactions.day, from),
            lte(financeTransactions.day, to),
          ),
        )
        .groupBy(financeTransactions.kind)
        .all()) {
        if (row.kind === 'income') {
          incomeCents = row.total;
        } else if (row.kind === 'expense') {
          expenseCents = row.total;
        }
      }
      const categoryNames = new Map(
        db
          .select({ id: financeCategories.id, name: financeCategories.name })
          .from(financeCategories)
          .where(and(eq(financeCategories.userId, ctx.userId), isNull(financeCategories.deletedAt)))
          .all()
          .map((row) => [row.id, row.name] as const),
      );
      const topCategories = db
        .select({
          categoryId: financeTransactions.categoryId,
          amountCents: sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`,
        })
        .from(financeTransactions)
        .where(
          and(
            eq(financeTransactions.userId, ctx.userId),
            isNull(financeTransactions.deletedAt),
            eq(financeTransactions.status, 'cleared'),
            eq(financeTransactions.kind, 'expense'),
            gte(financeTransactions.day, from),
            lte(financeTransactions.day, to),
          ),
        )
        .groupBy(financeTransactions.categoryId)
        .all()
        .map((row) => ({
          categoryId: row.categoryId,
          name:
            row.categoryId === null
              ? 'Sem categoria'
              : (categoryNames.get(row.categoryId) ?? 'Sem categoria'),
          amountCents: row.amountCents,
        }))
        .sort((left, right) => {
          if (left.amountCents !== right.amountCents) {
            return right.amountCents - left.amountCents;
          }
          const byName = left.name.localeCompare(right.name, 'pt-BR');
          if (byName !== 0) {
            return byName;
          }
          return (left.categoryId ?? '').localeCompare(right.categoryId ?? '');
        })
        .slice(0, 3);

      const monthlyMood: (number | null)[] = Array.from({ length: 12 }, () => null);
      for (const row of db
        .select({
          month: sql<string>`substr(${journalDays.day}, 1, 7)`,
          average: sql<number>`avg(${journalDays.mood})`,
        })
        .from(journalDays)
        .where(
          and(
            eq(journalDays.userId, ctx.userId),
            isNull(journalDays.deletedAt),
            isNotNull(journalDays.mood),
            gte(journalDays.day, from),
            lte(journalDays.day, to),
          ),
        )
        .groupBy(sql`substr(${journalDays.day}, 1, 7)`)
        .all()) {
        const index = Number(row.month.slice(5, 7)) - 1;
        if (index >= 0 && index < 12) {
          monthlyMood[index] = Math.round(row.average * 10) / 10;
        }
      }
      const moodCounts = new Map<number, number>();
      for (const row of db
        .select({ mood: journalDays.mood, n: sql<number>`count(*)` })
        .from(journalDays)
        .where(
          and(
            eq(journalDays.userId, ctx.userId),
            isNull(journalDays.deletedAt),
            isNotNull(journalDays.mood),
            gte(journalDays.day, from),
            lte(journalDays.day, to),
          ),
        )
        .groupBy(journalDays.mood)
        .all()) {
        if (row.mood !== null) {
          moodCounts.set(row.mood, row.n);
        }
      }
      const distribution = [1, 2, 3, 4, 5].map((mood) => ({
        mood,
        count: moodCounts.get(mood) ?? 0,
      }));

      const visiblePage = or(
        and(isNull(pages.cupolaId), eq(pages.userId, ctx.userId)),
        ...(cupolasOfUser.length === 0 ? [] : [inArray(pages.cupolaId, cupolasOfUser)]),
      );
      const writtenRow = db
        .select({ n: sql<number>`count(*)` })
        .from(pages)
        .where(
          and(
            isNull(pages.deletedAt),
            gte(pages.createdAt, start),
            lt(pages.createdAt, end),
            visiblePage,
            notInArray(
              pages.id,
              db
                .select({ id: journalDays.pageId })
                .from(journalDays)
                .where(
                  and(
                    eq(journalDays.userId, ctx.userId),
                    isNull(journalDays.deletedAt),
                    isNotNull(journalDays.pageId),
                  ),
                ),
            ),
            notInArray(
              pages.id,
              db
                .select({ id: weeklyReviews.pageId })
                .from(weeklyReviews)
                .where(
                  and(
                    eq(weeklyReviews.userId, ctx.userId),
                    isNull(weeklyReviews.deletedAt),
                    isNotNull(weeklyReviews.pageId),
                  ),
                ),
            ),
            notInArray(
              pages.id,
              db
                .select({ id: specialPages.pageId })
                .from(specialPages)
                .where(
                  and(
                    eq(specialPages.userId, ctx.userId),
                    isNull(specialPages.deletedAt),
                    isNotNull(specialPages.pageId),
                  ),
                ),
            ),
          ),
        )
        .get();
      const journalDayCount = db
        .select({ n: sql<number>`count(*)` })
        .from(journalDays)
        .where(
          and(
            eq(journalDays.userId, ctx.userId),
            isNull(journalDays.deletedAt),
            isNotNull(journalDays.pageId),
            gte(journalDays.day, from),
            lte(journalDays.day, to),
          ),
        )
        .get();
      const reviewCount = db
        .select({ n: sql<number>`count(*)` })
        .from(weeklyReviews)
        .where(
          and(
            eq(weeklyReviews.userId, ctx.userId),
            isNull(weeklyReviews.deletedAt),
            eq(weeklyReviews.status, 'done'),
            gte(weeklyReviews.weekStart, from),
            lte(weeklyReviews.weekStart, to),
          ),
        )
        .get();

      const highlights: { day: string; text: string }[] = [];
      for (const row of db
        .select({ day: weeklyReviews.weekStart, text: weeklyReviews.highlight })
        .from(weeklyReviews)
        .where(
          and(
            eq(weeklyReviews.userId, ctx.userId),
            isNull(weeklyReviews.deletedAt),
            eq(weeklyReviews.status, 'done'),
            isNotNull(weeklyReviews.highlight),
            gte(weeklyReviews.weekStart, from),
            lte(weeklyReviews.weekStart, to),
          ),
        )
        .orderBy(asc(weeklyReviews.weekStart), asc(weeklyReviews.id))
        .all()) {
        highlights.push({ day: row.day, text: row.text ?? '' });
      }
      for (const row of db
        .select({ day: journalDays.day, text: journalDays.highlight })
        .from(journalDays)
        .where(
          and(
            eq(journalDays.userId, ctx.userId),
            isNull(journalDays.deletedAt),
            eq(journalDays.starred, true),
            isNotNull(journalDays.highlight),
            sql`trim(${journalDays.highlight}) <> ''`,
            gte(journalDays.day, from),
            lte(journalDays.day, to),
          ),
        )
        .orderBy(asc(journalDays.day), asc(journalDays.id))
        .all()) {
        highlights.push({ day: row.day, text: row.text ?? '' });
      }
      highlights.sort((left, right) => (left.day < right.day ? -1 : left.day > right.day ? 1 : 0));

      return {
        year,
        from,
        to,
        areas: areaRows.map((area) => ({
          lifeAreaId: area.id,
          lifeAreaName: area.name,
          tasksDone: projectTaskCounts.get(area.id) ?? 0,
          goalsDone: goalCounts.get(area.id) ?? 0,
          habitDays: habitCounts.get(area.id) ?? 0,
          dreamsRealized: dreamCounts.get(area.id) ?? 0,
          tripsDone: tripCounts.get(area.id) ?? 0,
          projectsClosed: closedProjectCounts.get(area.id) ?? 0,
          wheelAverage: wheelAverages.get(area.id) ?? null,
        })),
        dreams: dreamList,
        trips: tripList,
        goals: goalList,
        habitStreaks,
        finance: {
          incomeCents,
          expenseCents,
          balanceCents: incomeCents - expenseCents,
          topCategories,
        },
        mood: {
          monthly: monthlyMood,
          distribution,
        },
        notes: {
          written: writtenRow?.n ?? 0,
          journalDays: journalDayCount?.n ?? 0,
          reviews: reviewCount?.n ?? 0,
        },
        highlights,
      };
    },
  };
}
