import { and, asc, eq, gt, inArray, isNull, lte, or } from 'drizzle-orm';
import { isReminderStatus } from '@cupula/contracts';
import type {
  Reminder,
  ReminderCreateInput,
  ReminderList,
  ReminderListQuery,
  ReminderUpdateInput,
} from '@cupula/contracts';
import { newId, notifications, reminders, scoped, softDelete, touch } from '@cupula/db';
import {
  cupolaMembers,
  dreamLinks,
  dreams,
  events,
  financeAccounts,
  financeRecurrences,
  habits,
  journalDays,
  pages as pagesTable,
  people,
  personDates,
  projectMilestones,
  projects,
  routines,
  tasks,
  travelReservations,
  travelTrips,
  weeklyReviews,
} from '@cupula/db';
import type { CupulaDatabase, Reminder as ReminderRow } from '@cupula/db';
import { formatDay } from '../calendar-time.ts';
import { afterKeyCursor, toKeyPage } from '../core.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError, ValidationError } from '../errors.ts';
import { defaultRecurrenceLimits, nextAfter, parseAndCanonicalize } from '../recurrence.ts';
import type { NextSeriesInput } from '../recurrence.ts';
import { travelRoleOf } from '../travel/access.ts';
import { dreamRoleOf } from '../dreams/access.ts';
import { userTimeZone } from './settings.ts';

export type ReminderItemType =
  | 'event'
  | 'task'
  | 'routine'
  | 'habit'
  | 'finance'
  | 'project'
  | 'project_milestone'
  | 'person_birthday'
  | 'person_date'
  | 'person_cadence'
  | 'travel_reservation'
  | 'dream_revisit'
  | 'dream_realized'
  | 'journal_daily'
  | 'weekly_review';

export function toReminder(row: ReminderRow): Reminder {
  return {
    id: row.id,
    title: row.title,
    dueAt: row.dueAt,
    rrule: row.rrule,
    status: row.status,
    snoozedUntil: row.snoozedUntil,
    entityType: row.entityType,
    entityId: row.entityId,
    blockId: row.blockId,
    occurrenceAt: row.occurrenceAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function occurrenceDay(row: ReminderRow, timeZone: string): string {
  return formatDay(row.occurrenceAt ?? row.dueAt, timeZone);
}

function itemIsLive(
  db: CupulaDatabase,
  userId: string,
  entityType: string,
  entityId: string,
): boolean {
  switch (entityType) {
    case 'event': {
      return (
        db
          .select({ id: events.id })
          .from(events)
          .where(and(eq(events.userId, userId), eq(events.id, entityId), isNull(events.deletedAt)))
          .get() !== undefined
      );
    }
    case 'task': {
      return (
        db
          .select({ id: tasks.id })
          .from(tasks)
          .where(and(eq(tasks.userId, userId), eq(tasks.id, entityId), isNull(tasks.deletedAt)))
          .get() !== undefined
      );
    }
    case 'routine': {
      return (
        db
          .select({ id: routines.id })
          .from(routines)
          .where(
            and(eq(routines.userId, userId), eq(routines.id, entityId), isNull(routines.deletedAt)),
          )
          .get() !== undefined
      );
    }
    case 'habit': {
      const row = db
        .select({ archivedAt: habits.archivedAt })
        .from(habits)
        .where(and(eq(habits.userId, userId), eq(habits.id, entityId), isNull(habits.deletedAt)))
        .get();
      return row !== undefined && row.archivedAt === null;
    }
    case 'finance': {
      const recurrence = db
        .select({ id: financeRecurrences.id })
        .from(financeRecurrences)
        .where(
          and(
            eq(financeRecurrences.userId, userId),
            eq(financeRecurrences.id, entityId),
            isNull(financeRecurrences.deletedAt),
          ),
        )
        .get();
      if (recurrence !== undefined) {
        return true;
      }
      const account = db
        .select({ archivedAt: financeAccounts.archivedAt })
        .from(financeAccounts)
        .where(
          and(
            eq(financeAccounts.userId, userId),
            eq(financeAccounts.id, entityId),
            isNull(financeAccounts.deletedAt),
          ),
        )
        .get();
      return account !== undefined && account.archivedAt === null;
    }
    case 'project': {
      const row = db
        .select({ closedAt: projects.closedAt })
        .from(projects)
        .innerJoin(
          cupolaMembers,
          and(
            eq(cupolaMembers.cupolaId, projects.cupolaId),
            eq(cupolaMembers.userId, userId),
            isNull(cupolaMembers.deletedAt),
          ),
        )
        .where(and(eq(projects.id, entityId), isNull(projects.deletedAt)))
        .get();
      return row !== undefined && row.closedAt === null;
    }
    case 'project_milestone': {
      const row = db
        .select({ closedAt: projects.closedAt })
        .from(projectMilestones)
        .innerJoin(projects, eq(projects.id, projectMilestones.projectId))
        .innerJoin(
          cupolaMembers,
          and(
            eq(cupolaMembers.cupolaId, projects.cupolaId),
            eq(cupolaMembers.userId, userId),
            isNull(cupolaMembers.deletedAt),
          ),
        )
        .where(
          and(
            eq(projectMilestones.id, entityId),
            isNull(projectMilestones.deletedAt),
            isNull(projects.deletedAt),
          ),
        )
        .get();
      return row !== undefined && row.closedAt === null;
    }
    case 'person_birthday':
    case 'person_cadence': {
      return (
        db
          .select({ id: people.id })
          .from(people)
          .where(and(eq(people.userId, userId), eq(people.id, entityId), isNull(people.deletedAt)))
          .get() !== undefined
      );
    }
    case 'person_date': {
      const row = db
        .select({ personId: personDates.personId })
        .from(personDates)
        .innerJoin(people, eq(people.id, personDates.personId))
        .where(
          and(
            eq(personDates.userId, userId),
            eq(personDates.id, entityId),
            isNull(personDates.deletedAt),
            eq(people.userId, userId),
            isNull(people.deletedAt),
          ),
        )
        .get();
      return row !== undefined;
    }
    case 'travel_reservation': {
      const row = db
        .select({
          cupolaId: travelTrips.cupolaId,
          ownerId: travelTrips.userId,
          tripStatus: travelTrips.status,
          remindEnabled: travelTrips.remindEnabled,
          reservationStatus: travelReservations.status,
        })
        .from(travelReservations)
        .innerJoin(travelTrips, eq(travelTrips.id, travelReservations.tripId))
        .where(
          and(
            eq(travelReservations.id, entityId),
            isNull(travelReservations.deletedAt),
            isNull(travelTrips.deletedAt),
          ),
        )
        .get();
      if (row === undefined) {
        return false;
      }
      if (
        row.reservationStatus === 'cancelled' ||
        row.tripStatus === 'cancelled' ||
        row.tripStatus === 'dream' ||
        !row.remindEnabled
      ) {
        return false;
      }
      return travelRoleOf(db, userId, { cupolaId: row.cupolaId, userId: row.ownerId }) !== null;
    }
    case 'dream_revisit':
      return true;
    case 'journal_daily': {
      const row = db
        .select({ mood: journalDays.mood, pageId: journalDays.pageId })
        .from(journalDays)
        .where(
          and(
            eq(journalDays.userId, userId),
            eq(journalDays.day, entityId),
            isNull(journalDays.deletedAt),
          ),
        )
        .get();
      if (row === undefined) {
        return true;
      }
      if (row.mood !== null) {
        return false;
      }
      if (row.pageId === null) {
        return true;
      }
      const page = db
        .select({ userId: pagesTable.userId, deletedAt: pagesTable.deletedAt })
        .from(pagesTable)
        .where(eq(pagesTable.id, row.pageId))
        .get();
      return page === undefined || page.userId !== userId || page.deletedAt !== null;
    }
    case 'weekly_review': {
      const row = db
        .select({ id: weeklyReviews.id })
        .from(weeklyReviews)
        .where(
          and(
            eq(weeklyReviews.userId, userId),
            eq(weeklyReviews.weekStart, entityId),
            isNull(weeklyReviews.deletedAt),
          ),
        )
        .get();
      return row === undefined;
    }
    case 'dream_realized': {
      const link = db
        .select({ dreamId: dreamLinks.dreamId, deletedAt: dreamLinks.deletedAt })
        .from(dreamLinks)
        .where(eq(dreamLinks.id, entityId))
        .get();
      if (link === undefined || link.deletedAt !== null) {
        return false;
      }
      const dream = db
        .select({
          deletedAt: dreams.deletedAt,
          status: dreams.status,
          userId: dreams.userId,
          cupolaId: dreams.cupolaId,
        })
        .from(dreams)
        .where(eq(dreams.id, link.dreamId))
        .get();
      if (dream === undefined || dream.deletedAt !== null || dream.status === 'realized') {
        return false;
      }
      return dreamRoleOf(db, userId, { cupolaId: dream.cupolaId, userId: dream.userId }) !== null;
    }
    default:
      return true;
  }
}

export function standaloneReminderLink(reminderId: string): string {
  return `/?lembrete=${encodeURIComponent(reminderId)}`;
}

function notificationLink(
  db: CupulaDatabase,
  userId: string,
  row: ReminderRow,
  timeZone: string,
): string | null {
  if (row.entityType === null) {
    return standaloneReminderLink(row.id);
  }
  if (row.entityId === null) {
    return null;
  }
  const id = encodeURIComponent(row.entityId);
  switch (row.entityType) {
    case 'page': {
      if (row.blockId === null) {
        return null;
      }
      return `/anotacoes/${id}#b-${encodeURIComponent(row.blockId)}`;
    }
    case 'event':
      return `/calendario?evento=${id}&data=${occurrenceDay(row, timeZone)}`;
    case 'task':
      return `/calendario/tarefas?tarefa=${id}`;
    case 'routine':
      return `/calendario/rotinas?rotina=${id}&dia=${occurrenceDay(row, timeZone)}`;
    case 'habit':
      return `/metas/habitos/${id}`;
    case 'finance': {
      const recurrence = db
        .select({ id: financeRecurrences.id })
        .from(financeRecurrences)
        .where(and(eq(financeRecurrences.userId, userId), eq(financeRecurrences.id, id)))
        .get();
      if (recurrence !== undefined) {
        return `/financas/recorrencias?recorrencia=${id}`;
      }
      return `/financas/contas/${id}`;
    }
    case 'project':
      return `/projetos/${id}`;
    case 'project_milestone': {
      const row = db
        .select({ projectId: projectMilestones.projectId })
        .from(projectMilestones)
        .innerJoin(projects, eq(projects.id, projectMilestones.projectId))
        .innerJoin(
          cupolaMembers,
          and(
            eq(cupolaMembers.cupolaId, projects.cupolaId),
            eq(cupolaMembers.userId, userId),
            isNull(cupolaMembers.deletedAt),
          ),
        )
        .where(eq(projectMilestones.id, id))
        .get();
      return row === undefined ? null : `/projetos/${encodeURIComponent(row.projectId)}`;
    }
    case 'person_birthday':
    case 'person_cadence':
      return `/pessoas/${id}?aba=datas`;
    case 'person_date': {
      const row = db
        .select({ personId: personDates.personId })
        .from(personDates)
        .innerJoin(people, eq(people.id, personDates.personId))
        .where(
          and(
            eq(personDates.userId, userId),
            eq(personDates.id, id),
            isNull(personDates.deletedAt),
            eq(people.userId, userId),
            isNull(people.deletedAt),
          ),
        )
        .get();
      return row === undefined ? null : `/pessoas/${encodeURIComponent(row.personId)}?aba=datas`;
    }
    case 'travel_reservation': {
      const row = db
        .select({ tripId: travelReservations.tripId })
        .from(travelReservations)
        .where(and(eq(travelReservations.id, id), isNull(travelReservations.deletedAt)))
        .get();
      return row === undefined
        ? null
        : `/viagens/${encodeURIComponent(row.tripId)}?aba=reservas&reserva=${id}`;
    }
    case 'dream_revisit':
      return '/sonhos';
    case 'journal_daily':
      return `/diario/${id}`;
    case 'weekly_review':
      return `/revisao/${id}`;
    case 'dream_realized': {
      const row = db
        .select({ dreamId: dreamLinks.dreamId })
        .from(dreamLinks)
        .where(and(eq(dreamLinks.id, id), isNull(dreamLinks.deletedAt)))
        .get();
      return row === undefined ? null : `/sonhos/sonho/${encodeURIComponent(row.dreamId)}`;
    }
    default:
      return null;
  }
}

function assertBlockTarget(
  entityType: string | null,
  entityId: string | null,
  blockId: string | null,
): void {
  if (blockId !== null && (entityType !== 'page' || entityId === null)) {
    throw new ValidationError('Lembrete de bloco precisa apontar para uma página.');
  }
}

export interface RemindersService {
  list(ctx: Ctx, query: ReminderListQuery): ReminderList;
  create(ctx: Ctx, input: ReminderCreateInput): Reminder;
  update(ctx: Ctx, id: string, input: ReminderUpdateInput): Reminder;
  delete(ctx: Ctx, id: string): void;
  fireDue(ctx: Ctx): { fired: number };
  createForOccurrence(ctx: Ctx, input: ReminderOccurrenceInput): Reminder | null;
  clearPendingForItem(ctx: Ctx, entityType: ReminderItemType, entityId: string): number;
  clearPendingForItemEverywhere(entityType: ReminderItemType, entityId: string): number;
  clearPendingForUserItem(userId: string, entityType: ReminderItemType, entityId: string): number;
  discardPending(ctx: Ctx, id: string): void;
}

export interface ReminderOccurrenceInput {
  readonly title: string;
  readonly dueAt: number;
  readonly occurrenceAt: number;
  readonly entityType: ReminderItemType;
  readonly entityId: string;
}

export function clearJournalDailyReminder(core: Core, ctx: Ctx, day: string): number {
  return createRemindersService(core).clearPendingForItem(ctx, 'journal_daily', day);
}

export function createRemindersService(core: Core): RemindersService {
  const { db, registry } = core;

  function find(ctx: Ctx, id: string): ReminderRow {
    const row = db
      .select()
      .from(reminders)
      .where(and(scoped(reminders, ctx.userId), eq(reminders.id, id)))
      .get();
    if (row === undefined) {
      throw new NotFoundError('Lembrete não encontrado.');
    }
    return row;
  }

  function discard(ctx: Ctx, id: string): void {
    core.mutate(
      ctx,
      {
        action: 'delete',
        entityType: 'reminder',
        entityId: id,
        summary: 'Lembrete da ocorrência removido',
        undoable: false,
      },
      () => {
        const row = find(ctx, id);
        if (row.status !== 'pending' || row.occurrenceAt === null) {
          return;
        }
        db.update(reminders)
          .set(softDelete(ctx.now()))
          .where(and(scoped(reminders, ctx.userId), eq(reminders.id, id)))
          .run();
      },
    );
  }

  function discardPendingOfItem(
    entityType: ReminderItemType,
    entityId: string,
    userId?: string,
  ): number {
    const where = and(
      eq(reminders.entityType, entityType),
      eq(reminders.entityId, entityId),
      eq(reminders.status, 'pending'),
      isNull(reminders.deletedAt),
      userId === undefined ? undefined : eq(reminders.userId, userId),
    );
    const rows = db.select({ id: reminders.id }).from(reminders).where(where).all();
    if (rows.length === 0) {
      return 0;
    }
    db.update(reminders).set(softDelete(core.now())).where(where).run();
    return rows.length;
  }

  return {
    list(ctx, query) {
      if (query.entityType !== undefined) {
        registry.get(query.entityType);
      }
      const statuses = query.status?.split(',').filter(isReminderStatus);
      const sourceCondition =
        query.source === undefined
          ? undefined
          : query.source === 'standalone'
            ? isNull(reminders.entityType)
            : query.source === 'project'
              ? inArray(reminders.entityType, ['project', 'project_milestone'])
              : eq(reminders.entityType, query.source);
      const rows = db
        .select()
        .from(reminders)
        .where(
          and(
            scoped(reminders, ctx.userId),
            statuses === undefined ? undefined : inArray(reminders.status, statuses),
            query.entityType === undefined ? undefined : eq(reminders.entityType, query.entityType),
            query.entityId === undefined ? undefined : eq(reminders.entityId, query.entityId),
            query.blockId === undefined ? undefined : eq(reminders.blockId, query.blockId),
            sourceCondition,
            afterKeyCursor(reminders.dueAt, reminders.id, query.cursor, 'asc'),
          ),
        )
        .orderBy(asc(reminders.dueAt), asc(reminders.id))
        .limit(query.limit + 1)
        .all();
      return toKeyPage(rows, query.limit, (row) => row.dueAt, toReminder);
    },

    create(ctx, input) {
      const id = newId();
      const now = ctx.now();
      const entityType = input.entityType ?? null;
      const entityId = input.entityId ?? null;
      const blockId = input.blockId ?? null;
      assertBlockTarget(entityType, entityId, blockId);
      const rrule =
        input.rrule === undefined || input.rrule === null
          ? null
          : parseAndCanonicalize(input.rrule, defaultRecurrenceLimits(now));
      const occurrenceAt = rrule === null ? null : input.dueAt;
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'reminder', entityId: id, summary: 'Lembrete criado' },
        () => {
          if (entityType !== null && entityId !== null) {
            registry.assertLinkable(db, ctx.userId, entityType, entityId);
          }
          db.insert(reminders)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              title: input.title,
              dueAt: input.dueAt,
              occurrenceAt,
              rrule,
              entityType,
              entityId,
              blockId,
            })
            .run();
          return toReminder(find(ctx, id));
        },
      );
    },

    update(ctx, id, input) {
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'reminder', entityId: id, summary: 'Lembrete alterado' },
        () => {
          const row = find(ctx, id);
          const rescheduled =
            input.dueAt !== undefined ||
            (input.snoozedUntil !== undefined && input.snoozedUntil !== null);
          const status =
            input.status ?? (rescheduled && row.status === 'fired' ? 'pending' : row.status);
          const dueAt = input.dueAt ?? row.dueAt;
          const rrule =
            input.rrule === undefined
              ? row.rrule
              : input.rrule === null
                ? null
                : parseAndCanonicalize(input.rrule, defaultRecurrenceLimits(ctx.now()));
          const occurrenceAt =
            rrule === null
              ? row.occurrenceAt
              : input.dueAt !== undefined || input.rrule !== undefined
                ? dueAt
                : row.occurrenceAt;
          db.update(reminders)
            .set({
              title: input.title ?? row.title,
              dueAt,
              occurrenceAt,
              rrule,
              snoozedUntil:
                input.snoozedUntil === undefined ? row.snoozedUntil : input.snoozedUntil,
              status,
              ...touch(ctx.now()),
            })
            .where(and(scoped(reminders, ctx.userId), eq(reminders.id, id)))
            .run();
          return toReminder(find(ctx, id));
        },
      );
    },

    delete(ctx, id) {
      core.mutate(
        ctx,
        { action: 'delete', entityType: 'reminder', entityId: id, summary: 'Lembrete excluído' },
        () => {
          find(ctx, id);
          db.update(reminders)
            .set(softDelete(ctx.now()))
            .where(and(scoped(reminders, ctx.userId), eq(reminders.id, id)))
            .run();
        },
      );
    },

    fireDue(ctx) {
      const now = ctx.now();
      const timeZone = userTimeZone(db, ctx.userId);
      const due = db
        .select({ id: reminders.id })
        .from(reminders)
        .where(
          and(
            scoped(reminders, ctx.userId),
            eq(reminders.status, 'pending'),
            lte(reminders.dueAt, now),
            or(isNull(reminders.snoozedUntil), lte(reminders.snoozedUntil, now)),
          ),
        )
        .orderBy(asc(reminders.dueAt))
        .all();

      let fired = 0;
      for (const { id } of due) {
        core.mutate(
          ctx,
          {
            action: 'update',
            entityType: 'reminder',
            entityId: id,
            summary: 'Lembrete disparado',
            undoable: false,
          },
          () => {
            const row = find(ctx, id);
            if (row.status !== 'pending') {
              return;
            }
            if (
              row.entityType !== null &&
              row.occurrenceAt !== null &&
              row.entityId !== null &&
              !itemIsLive(db, ctx.userId, row.entityType, row.entityId)
            ) {
              db.update(reminders)
                .set(softDelete(now))
                .where(and(scoped(reminders, ctx.userId), eq(reminders.id, id)))
                .run();
              return;
            }
            let nextAt: number | null = null;
            if (row.rrule !== null) {
              try {
                const anchor = row.occurrenceAt ?? row.dueAt;
                const series: NextSeriesInput = {
                  startAt: anchor,
                  allDay: false,
                  timeZone,
                  rrule: row.rrule,
                };
                nextAt = nextAfter(series, now, defaultRecurrenceLimits(now))?.startAt ?? null;
              } catch {
                core.logger.warn(
                  'Lembrete com regra de repetição inválida; marcado como disparado.',
                  { requestId: ctx.requestId },
                );
                nextAt = null;
              }
            }
            db.insert(notifications)
              .values({
                userId: ctx.userId,
                createdAt: now,
                updatedAt: now,
                reminderId: id,
                title: row.title,
                link: notificationLink(db, ctx.userId, row, timeZone),
              })
              .run();
            db.update(reminders)
              .set(
                nextAt === null
                  ? { status: 'fired', snoozedUntil: null, ...touch(now) }
                  : { status: 'pending', dueAt: nextAt, snoozedUntil: null, ...touch(now) },
              )
              .where(and(scoped(reminders, ctx.userId), eq(reminders.id, id)))
              .run();
            fired += 1;
          },
        );
      }
      return { fired };
    },

    createForOccurrence(ctx, input) {
      const existing = db
        .select({ id: reminders.id })
        .from(reminders)
        .where(
          and(
            scoped(reminders, ctx.userId),
            eq(reminders.entityType, input.entityType),
            eq(reminders.entityId, input.entityId),
            eq(reminders.occurrenceAt, input.occurrenceAt),
            eq(reminders.dueAt, input.dueAt),
          ),
        )
        .get();
      if (existing !== undefined) {
        return null;
      }
      const id = newId();
      const now = ctx.now();
      return core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'reminder',
          entityId: id,
          summary: 'Lembrete da ocorrência gerado',
          undoable: false,
        },
        () => {
          db.insert(reminders)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              title: input.title,
              dueAt: input.dueAt,
              occurrenceAt: input.occurrenceAt,
              rrule: null,
              entityType: input.entityType,
              entityId: input.entityId,
              blockId: null,
              status: 'pending',
            })
            .run();
          return toReminder(find(ctx, id));
        },
      );
    },

    clearPendingForItem(ctx, entityType, entityId) {
      const now = ctx.now();
      const rows = db
        .select({ id: reminders.id })
        .from(reminders)
        .where(
          and(
            scoped(reminders, ctx.userId),
            eq(reminders.entityType, entityType),
            eq(reminders.entityId, entityId),
            eq(reminders.status, 'pending'),
            gt(reminders.occurrenceAt, now),
          ),
        )
        .all();
      for (const row of rows) {
        discard(ctx, row.id);
      }
      return rows.length;
    },

    clearPendingForItemEverywhere(entityType, entityId) {
      return discardPendingOfItem(entityType, entityId);
    },

    clearPendingForUserItem(userId, entityType, entityId) {
      return discardPendingOfItem(entityType, entityId, userId);
    },

    discardPending(ctx, id) {
      discard(ctx, id);
    },
  };
}
