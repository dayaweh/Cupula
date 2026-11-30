import { and, asc, eq, gt, gte, inArray, isNull, like, lt, ne, or } from 'drizzle-orm';
import {
  calendars,
  dreams,
  financeTransactions,
  habitLogs,
  habits,
  journalDays,
  newId,
  pages as pagesTable,
  scoped,
  taskCompletions,
  tasks,
  travelTrips,
} from '@cupula/db';
import { monthSchema } from '@cupula/contracts';
import type { JournalDay, JournalDaySummary, JournalDayUpdateInput } from '@cupula/contracts';
import type { JournalDay as JournalDayRow } from '@cupula/db';
import { addDays, dayStartMs, formatDay, parseDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { dreamRoleOf } from '../dreams/access.ts';
import { DomainError, IntegrityError, ValidationError, isUniqueViolation } from '../errors.ts';
import { journalStarSnapshot } from '../entities.ts';
import { travelRoleOf } from '../travel/access.ts';
import { journalTitle } from '../today/journal-title.ts';
import type { AgendaService } from './agenda.ts';
import type { PagesService } from './pages.ts';
import { clearJournalDailyReminder } from './reminders.ts';
import { userTimeZone } from './settings.ts';
import { createSpecialPagesService } from './special-pages.ts';

export class JournalFutureDayError extends DomainError {
  readonly code = 'journal_future_day';
  constructor() {
    super('O diário do futuro ainda não existe.');
  }
}

export interface JournalService {
  open(ctx: Ctx, day: string): { pageId: string; day: string };
  get(ctx: Ctx, day: string): JournalDay;
  update(ctx: Ctx, day: string, input: JournalDayUpdateInput): JournalDay;
  month(ctx: Ctx, month: string): { items: JournalDay[] };
  summary(ctx: Ctx, day: string): JournalDaySummary;
}

export interface JournalServiceDeps {
  readonly pages: PagesService;
  readonly agenda: AgendaService;
}

function toJournalDay(row: JournalDayRow, pageId: string | null): JournalDay {
  return {
    day: row.day,
    pageId,
    mood: row.mood,
    starred: row.starred,
    highlight: row.highlight,
  };
}

export function createJournalService(core: Core, deps: JournalServiceDeps): JournalService {
  const { db } = core;
  const specialPages = createSpecialPagesService(core, { pages: deps.pages });

  function liveRow(userId: string, day: string): JournalDayRow | undefined {
    return db
      .select()
      .from(journalDays)
      .where(and(scoped(journalDays, userId), eq(journalDays.day, day)))
      .get();
  }

  function alivePage(userId: string, pageId: string | null): string | null {
    if (pageId === null) {
      return null;
    }
    const row = db
      .select({ userId: pagesTable.userId, deletedAt: pagesTable.deletedAt })
      .from(pagesTable)
      .where(eq(pagesTable.id, pageId))
      .get();
    return row !== undefined && row.userId === userId && row.deletedAt === null ? pageId : null;
  }

  function today(ctx: Ctx): string {
    return formatDay(ctx.now(), userTimeZone(db, ctx.userId));
  }

  function assertNotFuture(ctx: Ctx, day: string): void {
    parseDay(day);
    if (day > today(ctx)) {
      throw new JournalFutureDayError();
    }
  }

  function ensureRow(ctx: Ctx, day: string): JournalDayRow {
    const existing = liveRow(ctx.userId, day);
    if (existing !== undefined) {
      return existing;
    }
    const now = ctx.now();
    try {
      db.insert(journalDays)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          day,
          starred: false,
        })
        .run();
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }
    }
    const created = liveRow(ctx.userId, day);
    if (created === undefined) {
      throw new IntegrityError('O registro do diário não foi criado.');
    }
    return created;
  }

  function readDay(ctx: Ctx, day: string): JournalDay {
    parseDay(day);
    const row = liveRow(ctx.userId, day);
    if (row === undefined) {
      return { day, pageId: null, mood: null, starred: false, highlight: null };
    }
    return toJournalDay(row, alivePage(ctx.userId, row.pageId));
  }

  return {
    open(ctx, day) {
      parseDay(day);
      assertNotFuture(ctx, day);
      return core.transaction(() => {
        const row = ensureRow(ctx, day);
        const linked = alivePage(ctx.userId, row.pageId);
        if (linked !== null) {
          clearJournalDailyReminder(core, ctx, day);
          return { pageId: linked, day };
        }
        const mother = specialPages.ensure(ctx, 'journal');
        const page = deps.pages.create(ctx, {
          title: journalTitle(day),
          parentId: mother.pageId,
          templateRef: 'b.journal',
        });
        const latest = liveRow(ctx.userId, day);
        const winner = latest === undefined ? null : alivePage(ctx.userId, latest.pageId);
        if (winner !== null && winner !== page.id) {
          deps.pages.trash(ctx, page.id);
          clearJournalDailyReminder(core, ctx, day);
          return { pageId: winner, day };
        }
        db.update(journalDays)
          .set({ pageId: page.id, updatedAt: ctx.now() })
          .where(and(eq(journalDays.userId, ctx.userId), eq(journalDays.id, row.id)))
          .run();
        core.mutate(
          ctx,
          {
            action: 'create',
            entityType: 'journal_open',
            entityId: page.id,
            summary: 'Diário aberto',
            undoable: false,
            snapshot: () => null,
          },
          () => undefined,
        );
        clearJournalDailyReminder(core, ctx, day);
        return { pageId: page.id, day };
      });
    },

    get(ctx, day) {
      return readDay(ctx, day);
    },

    update(ctx, day, input) {
      parseDay(day);
      assertNotFuture(ctx, day);
      const row = ensureRow(ctx, day);
      const apply = (): void => {
        db.update(journalDays)
          .set({
            ...(input.mood === undefined ? {} : { mood: input.mood }),
            ...(input.starred === undefined ? {} : { starred: input.starred }),
            ...(input.highlight === undefined ? {} : { highlight: input.highlight }),
            updatedAt: ctx.now(),
          })
          .where(and(eq(journalDays.userId, ctx.userId), eq(journalDays.id, row.id)))
          .run();
      };
      if (input.starred !== undefined || input.highlight !== undefined) {
        core.mutate(
          ctx,
          {
            action: 'update',
            entityType: 'journal_star',
            entityId: day,
            summary: 'Destaque do dia',
            snapshot: () => journalStarSnapshot(db, ctx.userId, day),
          },
          apply,
        );
      } else {
        apply();
      }
      if (input.mood !== undefined) {
        clearJournalDailyReminder(core, ctx, day);
      }
      return readDay(ctx, day);
    },
    month(ctx, month) {
      const parsed = monthSchema.safeParse(month);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message ?? 'Mês inválido.');
      }
      const rows = db
        .select({ row: journalDays, alivePageId: pagesTable.id })
        .from(journalDays)
        .leftJoin(
          pagesTable,
          and(
            eq(pagesTable.id, journalDays.pageId),
            eq(pagesTable.userId, ctx.userId),
            isNull(pagesTable.deletedAt),
          ),
        )
        .where(and(scoped(journalDays, ctx.userId), like(journalDays.day, `${month}-%`)))
        .orderBy(asc(journalDays.day))
        .all();
      return { items: rows.map((row) => toJournalDay(row.row, row.alivePageId)) };
    },
    summary(ctx, day) {
      parseDay(day);
      const timeZone = userTimeZone(db, ctx.userId);
      const start = dayStartMs(day, timeZone);
      const end = dayStartMs(addDays(day, 1), timeZone);

      const visibleCalendars = new Set(
        db
          .select({ id: calendars.id })
          .from(calendars)
          .where(and(scoped(calendars, ctx.userId), eq(calendars.isVisible, true)))
          .all()
          .map((row) => row.id),
      );
      const feed = deps.agenda.feed(ctx, {
        from: start,
        to: end,
        sources: ['events'],
        limit: 100,
      });
      const events = feed.items.filter((item) => {
        const calendarId = item.meta.calendarId;
        return calendarId === undefined || visibleCalendars.has(calendarId);
      });

      const completionRows = db
        .select({ taskId: taskCompletions.taskId, id: taskCompletions.id })
        .from(taskCompletions)
        .where(
          and(
            scoped(taskCompletions, ctx.userId),
            gte(taskCompletions.completedAt, start),
            lt(taskCompletions.completedAt, end),
          ),
        )
        .orderBy(asc(taskCompletions.completedAt), asc(taskCompletions.id))
        .all();
      const orderedTaskIds: string[] = [];
      const seenTasks = new Set<string>();
      for (const row of completionRows) {
        if (seenTasks.has(row.taskId)) {
          continue;
        }
        seenTasks.add(row.taskId);
        orderedTaskIds.push(row.taskId);
      }
      const titles =
        orderedTaskIds.length === 0
          ? new Map<string, string>()
          : new Map(
              db
                .select({ id: tasks.id, title: tasks.title })
                .from(tasks)
                .where(and(inArray(tasks.id, orderedTaskIds), isNull(tasks.deletedAt)))
                .all()
                .map((row) => [row.id, row.title] as const),
            );
      const tasksDone: { readonly id: string; readonly title: string }[] = [];
      for (const taskId of orderedTaskIds) {
        const title = titles.get(taskId);
        if (title !== undefined) {
          tasksDone.push({ id: taskId, title });
        }
      }

      const habitsDone = db
        .select({ id: habits.id, title: habits.title })
        .from(habitLogs)
        .innerJoin(habits, eq(habits.id, habitLogs.habitId))
        .where(
          and(
            scoped(habitLogs, ctx.userId),
            eq(habitLogs.day, day),
            gt(habitLogs.value, 0),
            isNull(habits.deletedAt),
          ),
        )
        .orderBy(asc(habits.position), asc(habits.id))
        .all();

      const expenseRows = db
        .select({
          id: financeTransactions.id,
          day: financeTransactions.day,
          description: financeTransactions.description,
          amountCents: financeTransactions.amountCents,
          categoryId: financeTransactions.categoryId,
          accountId: financeTransactions.accountId,
        })
        .from(financeTransactions)
        .where(
          and(
            scoped(financeTransactions, ctx.userId),
            eq(financeTransactions.kind, 'expense'),
            eq(financeTransactions.status, 'cleared'),
            eq(financeTransactions.day, day),
          ),
        )
        .all();
      let totalCents = 0;
      for (const row of expenseRows) {
        totalCents += row.amountCents;
      }
      const topExpenses = [...expenseRows]
        .sort((left, right) =>
          left.amountCents !== right.amountCents
            ? right.amountCents - left.amountCents
            : left.id < right.id
              ? -1
              : 1,
        )
        .slice(0, 5)
        .map((row) => ({
          transactionId: row.id,
          day: row.day,
          description: row.description,
          amountCents: row.amountCents,
          categoryId: row.categoryId,
          accountId: row.accountId,
        }));

      const tripRows = db
        .select()
        .from(travelTrips)
        .where(
          and(
            scoped(travelTrips, ctx.userId),
            or(eq(travelTrips.startDay, day), eq(travelTrips.endDay, day)),
            ne(travelTrips.status, 'cancelled'),
          ),
        )
        .orderBy(asc(travelTrips.name), asc(travelTrips.id))
        .all();
      const tripItems: {
        readonly id: string;
        readonly name: string;
        readonly kind: 'start' | 'end';
      }[] = [];
      for (const row of tripRows) {
        if (travelRoleOf(db, ctx.userId, row) === null) {
          continue;
        }
        if (row.startDay === day) {
          tripItems.push({ id: row.id, name: row.name, kind: 'start' });
        }
        if (row.endDay === day) {
          tripItems.push({ id: row.id, name: row.name, kind: 'end' });
        }
      }

      const dreamRows = db
        .select()
        .from(dreams)
        .where(
          and(
            scoped(dreams, ctx.userId),
            eq(dreams.status, 'realized'),
            eq(dreams.realizedDay, day),
          ),
        )
        .orderBy(asc(dreams.title), asc(dreams.id))
        .all();
      const dreamItems = dreamRows
        .filter((row) => dreamRoleOf(db, ctx.userId, row) !== null)
        .map((row) => ({ id: row.id, title: row.title }));

      return {
        day,
        events,
        tasksDone,
        habitsDone,
        finance: { totalCents, topExpenses },
        trips: tripItems,
        dreams: dreamItems,
      } satisfies JournalDaySummary;
    },
  };
}
