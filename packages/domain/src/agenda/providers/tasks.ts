import { and, asc, eq, getTableColumns, gte, isNotNull, isNull, lt, lte, ne } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AgendaOccurrence, AgendaOccurrenceMeta, CalendarPalette } from '@cupula/contracts';
import { projects, scoped, TASK_UNDATED_DUE_KEY, tasks } from '@cupula/db';
import type { Task as TaskRow } from '@cupula/db';
import { formatDay } from '../../calendar-time.ts';
import type { Core } from '../../core.ts';
import { ValidationError } from '../../errors.ts';
import { userTimeZone } from '../../services/settings.ts';
import { createDayBounds } from '../day-bounds.ts';
import type { DayBounds } from '../day-bounds.ts';
import type { AgendaBudget, AgendaProvider, AgendaRange } from '../registry.ts';
import { compareAgendaOccurrences } from '../registry.ts';

const MINUTE_MS = 60_000;

const DEFAULT_TASK_DURATION_MINUTES = 30;

const TASK_PALETTE = 'orange' as const;

type TaskWithProject = TaskRow & {
  readonly projectName: string | null;
  readonly projectPalette: CalendarPalette | null;
};

const DUE_KEY_MARGIN_DAYS = 2;
const DAY_MS = 24 * 60 * 60 * 1_000;

function toOccurrence(
  row: TaskWithProject,
  timeZone: string,
  boundsOf: (day: string) => DayBounds,
): AgendaOccurrence | null {
  let start: number;
  let end: number;
  let allDay: boolean;
  if (row.dueAt !== null) {
    start = row.dueAt;
    end = start + (row.estimateMinutes ?? DEFAULT_TASK_DURATION_MINUTES) * MINUTE_MS;
    allDay = false;
  } else if (row.dueDate !== null) {
    const bounds = boundsOf(row.dueDate);
    start = bounds.start;
    end = bounds.end;
    allDay = true;
  } else {
    return null;
  }

  const meta: AgendaOccurrenceMeta = {
    status: row.status === 'done' ? 'done' : 'open',
    priority: row.priority,
    taskId: row.id,
  };
  if (row.pageId !== null) {
    meta.pageId = row.pageId;
  }
  const projectPalette =
    row.projectId !== null && row.projectPalette !== null ? row.projectPalette : null;
  if (row.projectId !== null && row.projectName !== null && projectPalette !== null) {
    meta.projectId = row.projectId;
    meta.projectName = row.projectName;
    meta.projectPalette = projectPalette;
  }
  return {
    kind: 'task',
    id: row.id,
    occurrenceAt: start,
    title: row.title,
    start,
    end,
    allDay,
    timeZone,
    palette: projectPalette ?? TASK_PALETTE,
    icon: 'square-check',
    sourceId: null,
    navigable: true,
    meta,
  };
}

export function createTasksProvider(core: Core): AgendaProvider {
  const { db } = core;

  return {
    id: 'tasks',
    label: 'Tarefas',
    palettes: [TASK_PALETTE],
    icon: 'square-check',

    expand(ctx, range: AgendaRange, budget: AgendaBudget): AgendaOccurrence[] {
      if (budget.limit <= 0) {
        return [];
      }
      const timeZone = userTimeZone(db, ctx.userId);
      const boundsOf = createDayBounds(timeZone);
      const firstDay = formatDay(range.from, timeZone);
      const lastDay = formatDay(range.to - 1, timeZone);
      const margin = DUE_KEY_MARGIN_DAYS * DAY_MS;
      const selectRows = () =>
        db
          .select({
            ...getTableColumns(tasks),
            projectName: projects.name,
            projectPalette: projects.palette,
          })
          .from(tasks)
          .leftJoin(projects, eq(projects.id, tasks.projectId));
      const rowsOf = (condition: SQL | undefined) =>
        selectRows()
          .where(
            and(
              scoped(tasks, ctx.userId),
              isNull(tasks.parentId),
              ne(tasks.status, 'cancelled'),
              gte(tasks.dueKey, range.from - margin),
              lt(tasks.dueKey, range.to + margin),
              condition,
            ),
          )
          .orderBy(asc(tasks.dueKey), asc(tasks.id))
          .limit(budget.limit + 1)
          .all();
      const timedRows = rowsOf(
        and(isNotNull(tasks.dueAt), gte(tasks.dueAt, range.from), lt(tasks.dueAt, range.to)),
      );
      const allDayRows = rowsOf(
        and(isNotNull(tasks.dueDate), gte(tasks.dueDate, firstDay), lte(tasks.dueDate, lastDay)),
      );
      const corruptRows = selectRows()
        .where(
          and(
            scoped(tasks, ctx.userId),
            ne(tasks.status, 'cancelled'),
            eq(tasks.dueKey, TASK_UNDATED_DUE_KEY),
            isNotNull(tasks.dueDate),
            gte(tasks.dueDate, firstDay),
            lte(tasks.dueDate, lastDay),
          ),
        )
        .all()
        .filter((row) => row.parentId === null);
      const rows = [...timedRows, ...allDayRows, ...corruptRows];

      const result: AgendaOccurrence[] = [];
      let skipped = 0;
      let skippedId: string | null = null;
      for (const row of rows) {
        try {
          const occurrence = toOccurrence(row, timeZone, boundsOf);
          if (occurrence !== null) {
            result.push(occurrence);
          }
        } catch (error) {
          if (!(error instanceof ValidationError)) {
            throw error;
          }
          skipped += 1;
          skippedId ??= row.id;
        }
      }
      if (skipped > 0) {
        core.logger.warn('Tarefa com data inválida ignorada no feed.', {
          provider: 'tasks',
          skipped,
          ...(skippedId === null ? {} : { taskId: skippedId }),
        });
      }
      result.sort(compareAgendaOccurrences);
      return result.slice(0, budget.limit + 1);
    },
  };
}
