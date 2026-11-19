import {
  and,
  asc,
  eq,
  getTableColumns,
  gte,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AgendaOccurrence, AgendaOccurrenceMeta, CalendarPalette } from '@cupula/contracts';
import { projects, scoped, tasks } from '@cupula/db';
import type { Task as TaskRow } from '@cupula/db';
import { addDays, dayStartMs, formatDay } from '../../calendar-time.ts';
import type { Core } from '../../core.ts';
import { ValidationError } from '../../errors.ts';
import { userTimeZone } from '../../services/settings.ts';
import type { AgendaBudget, AgendaProvider, AgendaRange } from '../registry.ts';
import { compareAgendaOccurrences } from '../registry.ts';

/**
 * Provedor de tarefas do feed (contrato da fase 2, seções 2.4, 2.6, 2.7, 5.1 e 7.4).
 *
 * Só entra tarefa com data, aberta ou concluída: cancelada não é compromisso e subtarefa
 * se lê dentro do pai, então nenhuma das duas vira linha na grade. Tarefa com hora ocupa
 * um bloco curto (`estimate_minutes` ou 30 min); tarefa de dia inteiro ocupa o dia local.
 *
 * Tarefa com `due_date` corrompido (`2026-02-30` vindo de banco restaurado) é pulada com
 * `warn` e id, nunca derrubando o feed (SEG-2-02).
 */

const MINUTE_MS = 60_000;

/** Duração desenhada de uma tarefa com hora quando ela não tem estimativa. */
const DEFAULT_TASK_DURATION_MINUTES = 30;

/** Identidade visual da fonte: área de metas (7.4), na cor `orange` (2.3). */
const TASK_PALETTE = 'orange' as const;

/**
 * Linha da tarefa com o projeto juntado (fase 6, 2.7): a ocorrência usa a paleta do projeto
 * e leva nome e paleta no `meta`, sem consultar outra fonte.
 */
type TaskWithProject = TaskRow & {
  readonly projectName: string | null;
  readonly projectPalette: CalendarPalette | null;
};

/**
 * Chave de ordenação no banco, a mesma de `tasks.ts`: `due_at`, a meia-noite UTC do
 * `due_date` (só para ordenar) ou o sentinela das tarefas sem data.
 */
function dueKeyExpr(): SQL<number> {
  return sql<number>`coalesce(${tasks.dueAt}, cast(strftime('%s', ${tasks.dueDate}) as integer) * 1000, 0)`;
}

function toOccurrence(row: TaskWithProject, timeZone: string): AgendaOccurrence | null {
  let start: number;
  let end: number;
  let allDay: boolean;
  if (row.dueAt !== null) {
    start = row.dueAt;
    end = start + (row.estimateMinutes ?? DEFAULT_TASK_DURATION_MINUTES) * MINUTE_MS;
    allDay = false;
  } else if (row.dueDate !== null) {
    start = dayStartMs(row.dueDate, timeZone);
    end = dayStartMs(addDays(row.dueDate, 1), timeZone);
    allDay = true;
  } else {
    // A consulta já exige data; a guarda existe para o tipo e para dado inconsistente.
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
  // Tarefa com projeto veste a cor dele e leva o nome para o chip mostrar em texto (2.7).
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
      // `range.to` é exclusivo: o último dia coberto é o dia anterior ao instante final.
      const firstDay = formatDay(range.from, timeZone);
      const lastDay = formatDay(range.to - 1, timeZone);
      const rows = db
        .select({
          ...getTableColumns(tasks),
          projectName: projects.name,
          projectPalette: projects.palette,
        })
        .from(tasks)
        .leftJoin(projects, eq(projects.id, tasks.projectId))
        .where(
          and(
            scoped(tasks, ctx.userId),
            isNull(tasks.parentId),
            ne(tasks.status, 'cancelled'),
            or(
              and(isNotNull(tasks.dueAt), gte(tasks.dueAt, range.from), lt(tasks.dueAt, range.to)),
              and(
                isNotNull(tasks.dueDate),
                gte(tasks.dueDate, firstDay),
                lte(tasks.dueDate, lastDay),
              ),
            ),
          ),
        )
        .orderBy(asc(dueKeyExpr()), asc(tasks.id))
        .limit(budget.limit + 1)
        .all();

      const result: AgendaOccurrence[] = [];
      let skipped = 0;
      let skippedId: string | null = null;
      for (const row of rows) {
        try {
          const occurrence = toOccurrence(row, timeZone);
          if (occurrence !== null) {
            result.push(occurrence);
          }
        } catch (error) {
          // `due_date` inexistente (dado de banco restaurado) não derruba o feed: pula a
          // linha e registra só o id (SEG-2-02).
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
      // A chave do banco não é o início local do dia inteiro: ordena de novo antes de cortar.
      result.sort(compareAgendaOccurrences);
      return result.slice(0, budget.limit + 1);
    },
  };
}
