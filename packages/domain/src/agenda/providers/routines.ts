import { and, asc, eq, gte, inArray, lte } from 'drizzle-orm';
import type { AgendaOccurrence, AgendaOccurrenceMeta } from '@cupula/contracts';
import { routineChecks, routines, routineSteps, scoped } from '@cupula/db';
import type {
  Routine as RoutineRow,
  RoutineCheck as CheckRow,
  RoutineStep as StepRow,
} from '@cupula/db';
import {
  addDays,
  daysBetween,
  formatDay,
  weekdayOfDay,
  zonedDateTimeToInstant,
} from '../../calendar-time.ts';
import type { Core } from '../../core.ts';
import { userTimeZone } from '../../services/settings.ts';
import type { AgendaBudget, AgendaProvider, AgendaRange } from '../registry.ts';
import { compareAgendaOccurrences } from '../registry.ts';

/**
 * Provedor de rotinas do feed (contrato da fase 2, seções 2.5, 2.7, 2.8, 5.1 e 7.4).
 *
 * Decisão do dono (11): a rotina **ocupa um bloco de horário** na grade, no dia em que os
 * `days_of_week` mandam. O item traz `checkedSteps` e `totalSteps` para o chip mostrar o
 * progresso do dia sem outra consulta. Rotina inativa não aparece.
 */

const MINUTE_MS = 60_000;

/** Identidade visual da fonte: área de finanças (7.4), na cor `green` (2.3). */
const ROUTINE_PALETTE = 'green' as const;

/** `HH:MM` do banco; o serviço valida na escrita, mas leitura tolera dado antigo. */
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

interface DayEntry {
  readonly day: string;
  readonly weekday: number;
}

/** `days_of_week` (`1,2,3`); valor corrompido é ignorado, como em `routines.ts`. */
function parseDaysOfWeek(value: string): Set<number> {
  const days = new Set<number>();
  for (const token of value.split(',')) {
    if (/^[0-6]$/.test(token)) {
      days.add(Number(token));
    }
  }
  return days;
}

function stepsByRoutine(
  db: Core['db'],
  userId: string,
  routineIds: readonly string[],
): Map<string, StepRow[]> {
  const result = new Map<string, StepRow[]>();
  if (routineIds.length === 0) {
    return result;
  }
  const rows = db
    .select()
    .from(routineSteps)
    .where(and(scoped(routineSteps, userId), inArray(routineSteps.routineId, [...routineIds])))
    .orderBy(asc(routineSteps.position), asc(routineSteps.id))
    .all();
  for (const row of rows) {
    const list = result.get(row.routineId);
    if (list === undefined) {
      result.set(row.routineId, [row]);
    } else {
      list.push(row);
    }
  }
  return result;
}

/** Marcações dos dias da janela (`passo` por `rotina|dia`), em uma consulta só. */
function checksByRoutineDay(
  db: Core['db'],
  userId: string,
  firstDay: string,
  lastDay: string,
): Map<string, Set<string>> {
  const rows: CheckRow[] = db
    .select()
    .from(routineChecks)
    .where(
      and(
        scoped(routineChecks, userId),
        gte(routineChecks.day, firstDay),
        lte(routineChecks.day, lastDay),
      ),
    )
    .all();
  const result = new Map<string, Set<string>>();
  for (const row of rows) {
    const key = `${row.routineId}|${row.day}`;
    const steps = result.get(key);
    if (steps === undefined) {
      result.set(key, new Set([row.stepId]));
    } else {
      steps.add(row.stepId);
    }
  }
  return result;
}

function toOccurrence(
  row: RoutineRow,
  entry: DayEntry,
  timeZone: string,
  stepIds: readonly string[],
  checkedStepIds: ReadonlySet<string>,
): AgendaOccurrence {
  const start = zonedDateTimeToInstant(entry.day, row.startTime, timeZone);
  const checkedSteps = stepIds.filter((id) => checkedStepIds.has(id)).length;
  const meta: AgendaOccurrenceMeta = {
    routineId: row.id,
    checkedSteps,
    totalSteps: stepIds.length,
  };
  if (row.pageId !== null) {
    meta.pageId = row.pageId;
  }
  return {
    kind: 'routine',
    id: row.id,
    occurrenceAt: start,
    title: row.title,
    start,
    end: start + row.durationMinutes * MINUTE_MS,
    allDay: false,
    timeZone,
    palette: ROUTINE_PALETTE,
    icon: 'list-checks',
    sourceId: null,
    navigable: true,
    meta,
  };
}

export function createRoutinesProvider(core: Core): AgendaProvider {
  const { db } = core;

  return {
    id: 'routines',
    label: 'Rotinas',
    palettes: [ROUTINE_PALETTE],
    icon: 'list-checks',

    expand(ctx, range: AgendaRange, budget: AgendaBudget): AgendaOccurrence[] {
      if (budget.limit <= 0) {
        return [];
      }
      const timeZone = userTimeZone(db, ctx.userId);
      // Um dia para trás cobre rotina que começa antes da meia-noite e termina na janela.
      const firstDay = addDays(formatDay(range.from, timeZone), -1);
      const lastDay = formatDay(range.to - 1, timeZone);
      const span = daysBetween(firstDay, lastDay);
      if (span < 0) {
        return [];
      }
      const dayEntries: DayEntry[] = Array.from({ length: span + 1 }, (_, index) => {
        const day = addDays(firstDay, index);
        return { day, weekday: weekdayOfDay(day) };
      });

      const routineRows = db
        .select()
        .from(routines)
        .where(and(scoped(routines, ctx.userId), eq(routines.isActive, true)))
        .orderBy(asc(routines.position), asc(routines.id))
        .all();
      if (routineRows.length === 0) {
        return [];
      }
      const steps = stepsByRoutine(
        db,
        ctx.userId,
        routineRows.map((row) => row.id),
      );
      const checks = checksByRoutineDay(db, ctx.userId, firstDay, lastDay);

      const result: AgendaOccurrence[] = [];
      for (const row of routineRows) {
        // Dado antigo com horário inválido não derruba o feed: a rotina só não aparece.
        if (!TIME_PATTERN.test(row.startTime)) {
          continue;
        }
        const days = parseDaysOfWeek(row.daysOfWeek);
        const stepIds = (steps.get(row.id) ?? []).map((step) => step.id);
        for (const entry of dayEntries) {
          if (!days.has(entry.weekday)) {
            continue;
          }
          const start = zonedDateTimeToInstant(entry.day, row.startTime, timeZone);
          const end = start + row.durationMinutes * MINUTE_MS;
          if (start >= range.to || end <= range.from) {
            continue;
          }
          result.push(
            toOccurrence(
              row,
              entry,
              timeZone,
              stepIds,
              checks.get(`${row.id}|${entry.day}`) ?? new Set<string>(),
            ),
          );
        }
      }
      // A varredura é por rotina e por dia; a grade é por início. Ordena antes de cortar.
      result.sort(compareAgendaOccurrences);
      return result.slice(0, budget.limit + 1);
    },
  };
}
