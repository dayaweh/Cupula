import { and, asc, eq, gte, isNotNull, isNull, lt, ne, or } from 'drizzle-orm';
import type { AgendaOccurrence, AgendaOccurrenceMeta } from '@cupula/contracts';
import { reminders, scoped } from '@cupula/db';
import type { Reminder as ReminderRow } from '@cupula/db';
import type { Core } from '../../core.ts';
import { ValidationError } from '../../errors.ts';
import { defaultRecurrenceLimits, expandSeries } from '../../recurrence.ts';
import { standaloneReminderLink } from '../../services/reminders.ts';
import { userTimeZone } from '../../services/settings.ts';
import type { AgendaBudget, AgendaProvider, AgendaRange } from '../registry.ts';
import { compareAgendaOccurrences } from '../registry.ts';

const MINUTE_MS = 60_000;

const REMINDER_DURATION_MS = MINUTE_MS;

const REMINDER_PALETTE = 'amber' as const;

function reminderLink(row: ReminderRow): string | null {
  if (row.entityType === null) {
    return standaloneReminderLink(row.id);
  }
  if (row.entityType !== 'page' || row.entityId === null) {
    return null;
  }
  const page = encodeURIComponent(row.entityId);
  if (row.blockId === null) {
    return `/anotacoes/${page}`;
  }
  return `/anotacoes/${page}#b-${encodeURIComponent(row.blockId)}`;
}

function toOccurrence(
  row: ReminderRow,
  start: number,
  end: number,
  occurrenceAt: number,
  timeZone: string,
): AgendaOccurrence {
  const pageId = row.entityType === 'page' ? row.entityId : null;
  const link = reminderLink(row);
  const meta: AgendaOccurrenceMeta = {};
  if (pageId !== null) {
    meta.pageId = pageId;
  }
  if (row.blockId !== null) {
    meta.blockId = row.blockId;
  }
  if (link !== null) {
    meta.link = link;
  }
  return {
    kind: 'reminder',
    id: row.id,
    occurrenceAt,
    title: row.title,
    start,
    end,
    allDay: false,
    timeZone,
    palette: REMINDER_PALETTE,
    icon: 'alarm-clock',
    sourceId: null,
    navigable: row.entityType === null || pageId !== null,
    meta,
  };
}

export function createRemindersProvider(core: Core): AgendaProvider {
  const { db } = core;

  return {
    id: 'reminders',
    label: 'Lembretes',
    palettes: [REMINDER_PALETTE],
    icon: 'alarm-clock',

    expand(ctx, range: AgendaRange, budget: AgendaBudget): AgendaOccurrence[] {
      if (budget.limit <= 0) {
        return [];
      }
      const timeZone = userTimeZone(db, ctx.userId);
      const rows = db
        .select()
        .from(reminders)
        .where(
          and(
            scoped(reminders, ctx.userId),
            or(isNull(reminders.entityType), eq(reminders.entityType, 'page')),
            ne(reminders.status, 'dismissed'),
            lt(reminders.dueAt, range.to),
            or(isNotNull(reminders.rrule), gte(reminders.dueAt, range.from)),
          ),
        )
        .orderBy(asc(reminders.dueAt), asc(reminders.id))
        .limit(budget.limit + 1)
        .all();

      const limits = defaultRecurrenceLimits(ctx.now());
      const result: AgendaOccurrence[] = [];
      let skipped = 0;

      for (const row of rows) {
        if (budget.work.exhausted) {
          break;
        }
        if (row.rrule === null) {
          result.push(
            toOccurrence(row, row.dueAt, row.dueAt + REMINDER_DURATION_MS, row.dueAt, timeZone),
          );
        } else {
          try {
            const occurrences = expandSeries(
              {
                startAt: row.dueAt,
                endAt: row.dueAt + REMINDER_DURATION_MS,
                allDay: false,
                timeZone,
                rrule: row.rrule,
                exceptions: [],
              },
              range,
              limits,
              budget.work,
            );
            for (const occurrence of occurrences) {
              result.push(
                toOccurrence(
                  row,
                  occurrence.startAt,
                  occurrence.endAt,
                  occurrence.recurrenceAt,
                  timeZone,
                ),
              );
            }
          } catch (error) {
            if (!(error instanceof ValidationError)) {
              throw error;
            }
            skipped += 1;
          }
        }
      }

      if (skipped > 0) {
        core.logger.warn('Regra de lembrete inválida ignorada no feed da agenda.', {
          provider: 'reminders',
          skipped,
        });
      }
      result.sort(compareAgendaOccurrences);
      return result.slice(0, budget.limit + 1);
    },
  };
}
