import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, or } from 'drizzle-orm';
import { AGENDA_LIMITS, CALENDAR_PALETTES } from '@cupula/contracts';
import type { AgendaOccurrence, AgendaOccurrenceMeta, CalendarPalette } from '@cupula/contracts';
import { calendars, eventExceptions, events, projects, scoped, tasks } from '@cupula/db';
import type {
  CalendarEvent as EventRow,
  CupulaDatabase,
  EventException as EventExceptionRow,
} from '@cupula/db';
import { resolveTimeZone } from '../../calendar-time.ts';
import type { Core } from '../../core.ts';
import type { Ctx } from '../../ctx.ts';
import { ValidationError } from '../../errors.ts';
import { defaultRecurrenceLimits, expandSeries } from '../../recurrence.ts';
import type { Occurrence, SeriesException, SeriesInput } from '../../recurrence.ts';
import type { AgendaBudget, AgendaProvider, AgendaRange } from '../registry.ts';
import { compareAgendaOccurrences } from '../registry.ts';

const EVENT_SCAN_LIMIT = AGENDA_LIMITS.itemsPerSource;

const FALLBACK_PALETTE: CalendarPalette = 'blue';

function paletteByCalendar(db: CupulaDatabase, userId: string): Map<string, CalendarPalette> {
  const rows = db
    .select({ id: calendars.id, palette: calendars.palette })
    .from(calendars)
    .where(scoped(calendars, userId))
    .all();
  return new Map(rows.map((row) => [row.id, row.palette]));
}

function exceptionsByEvent(
  db: CupulaDatabase,
  userId: string,
  eventIds: readonly string[],
): Map<string, EventExceptionRow[]> {
  const result = new Map<string, EventExceptionRow[]>();
  if (eventIds.length === 0) {
    return result;
  }
  const rows = db
    .select()
    .from(eventExceptions)
    .where(
      and(
        eq(eventExceptions.userId, userId),
        inArray(eventExceptions.eventId, [...eventIds]),
        isNull(eventExceptions.deletedAt),
      ),
    )
    .orderBy(asc(eventExceptions.recurrenceAt), asc(eventExceptions.id))
    .all();
  for (const row of rows) {
    const list = result.get(row.eventId);
    if (list === undefined) {
      result.set(row.eventId, [row]);
    } else {
      list.push(row);
    }
  }
  return result;
}

function toSeriesException(row: EventExceptionRow): SeriesException {
  return {
    recurrenceAt: row.recurrenceAt,
    kind: row.kind,
    startAt: row.startAt,
    endAt: row.endAt,
    allDay: row.allDay,
  };
}

function seriesOf(row: EventRow, exceptions: readonly SeriesException[]): SeriesInput {
  return {
    startAt: row.startAt,
    endAt: row.endAt,
    allDay: row.allDay,
    timeZone: row.timeZone,
    rrule: row.rrule,
    exceptions,
  };
}

interface BlockMeta {
  readonly status: 'open' | 'done';
  readonly projectId: string | null;
  readonly projectName: string | null;
  readonly projectPalette: CalendarPalette | null;
}

function blocksByTask(db: CupulaDatabase, taskIds: readonly string[]): Map<string, BlockMeta> {
  const result = new Map<string, BlockMeta>();
  if (taskIds.length === 0) {
    return result;
  }
  const rows = db
    .select({
      id: tasks.id,
      status: tasks.status,
      projectId: tasks.projectId,
      projectName: projects.name,
      projectPalette: projects.palette,
    })
    .from(tasks)
    .leftJoin(projects, eq(projects.id, tasks.projectId))
    .where(inArray(tasks.id, [...taskIds]))
    .all();
  for (const row of rows) {
    result.set(row.id, {
      status: row.status === 'done' ? 'done' : 'open',
      projectId: row.projectId,
      projectName: row.projectName,
      projectPalette: row.projectPalette,
    });
  }
  return result;
}

function occurrenceItem(
  row: EventRow,
  occurrence: Occurrence,
  exception: EventExceptionRow | undefined,
  palettes: ReadonlyMap<string, CalendarPalette>,
  block: BlockMeta | undefined,
): AgendaOccurrence {
  const travelMinutes = exception?.travelMinutes ?? row.travelMinutes;
  const meta: AgendaOccurrenceMeta = {
    eventId: row.id,
    calendarId: row.calendarId,
    link: exception?.linkUrl ?? row.linkUrl,
    origin: row.origin,
  };
  if (row.pageId !== null) {
    meta.pageId = row.pageId;
  }
  if (travelMinutes !== null) {
    meta.travelMinutes = travelMinutes;
  }
  if (row.taskId !== null && block !== undefined) {
    meta.taskId = row.taskId;
    meta.status = block.status;
    if (block.projectId !== null && block.projectName !== null && block.projectPalette !== null) {
      meta.projectId = block.projectId;
      meta.projectName = block.projectName;
      meta.projectPalette = block.projectPalette;
    }
  }
  return {
    kind: 'event',
    id: row.id,
    occurrenceAt: occurrence.recurrenceAt,
    title: exception?.title ?? row.title,
    start: occurrence.startAt,
    end: occurrence.endAt,
    allDay: occurrence.allDay,
    timeZone: resolveTimeZone(exception?.timeZone ?? row.timeZone),
    palette: palettes.get(row.calendarId) ?? FALLBACK_PALETTE,
    icon: 'calendar-days',
    sourceId: row.calendarId,
    navigable: true,
    meta,
  };
}

export function createEventsProvider(core: Core): AgendaProvider {
  const { db } = core;

  return {
    id: 'events',
    label: 'Eventos',
    palettes: CALENDAR_PALETTES,
    icon: 'calendar-days',

    expand(ctx: Ctx, range: AgendaRange, budget: AgendaBudget): AgendaOccurrence[] {
      if (budget.limit <= 0) {
        return [];
      }
      const cap = budget.limit + 1;
      const rows = db
        .select()
        .from(events)
        .where(
          and(
            scoped(events, ctx.userId),
            lt(events.startAt, range.to),
            or(isNotNull(events.rrule), gt(events.endAt, range.from)),
          ),
        )
        .orderBy(asc(events.startAt), asc(events.id))
        .limit(EVENT_SCAN_LIMIT)
        .all();
      if (rows.length === 0) {
        return [];
      }

      const exceptions = exceptionsByEvent(
        db,
        ctx.userId,
        rows.map((row) => row.id),
      );
      const palettes = paletteByCalendar(db, ctx.userId);
      const blocks = blocksByTask(
        db,
        rows.flatMap((row) => (row.taskId === null ? [] : [row.taskId])),
      );
      const limits = defaultRecurrenceLimits(ctx.now());
      const items: AgendaOccurrence[] = [];
      let skipped = 0;
      let skippedId: string | null = null;

      for (const row of rows) {
        if (budget.work.exhausted) {
          break;
        }
        if (items.length >= cap) {
          let earlier = 0;
          for (const item of items) {
            if (item.start < row.startAt) {
              earlier += 1;
            }
          }
          if (earlier >= cap) {
            break;
          }
        }
        if (row.status === 'cancelled') {
          continue;
        }
        const rowExceptions = exceptions.get(row.id) ?? [];
        const exceptionByKey = new Map(rowExceptions.map((entry) => [entry.recurrenceAt, entry]));
        let occurrences: Occurrence[];
        try {
          occurrences = expandSeries(
            seriesOf(row, rowExceptions.map(toSeriesException)),
            range,
            limits,
            budget.work,
          );
        } catch (error) {
          if (!(error instanceof ValidationError)) {
            throw error;
          }
          skipped += 1;
          skippedId ??= row.id;
          continue;
        }
        for (const occurrence of occurrences) {
          const exception = exceptionByKey.get(occurrence.recurrenceAt);
          if (exception !== undefined && exception.status === 'cancelled') {
            continue;
          }
          items.push(
            occurrenceItem(
              row,
              occurrence,
              exception,
              palettes,
              row.taskId === null ? undefined : blocks.get(row.taskId),
            ),
          );
        }
      }
      if (skipped > 0) {
        core.logger.warn('Série de evento com regra inválida ignorada no feed.', {
          provider: 'events',
          skipped,
          ...(skippedId === null ? {} : { eventId: skippedId }),
        });
      }
      items.sort(compareAgendaOccurrences);
      return items.slice(0, cap);
    },
  };
}
