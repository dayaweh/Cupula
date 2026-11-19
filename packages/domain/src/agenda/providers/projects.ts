import { and, asc, eq, gte, isNull, lte, ne } from 'drizzle-orm';
import { CALENDAR_PALETTES } from '@cupula/contracts';
import type { AgendaOccurrence, AgendaOccurrenceMeta } from '@cupula/contracts';
import { cupolaMembers, projectMilestones, projectStatuses, projects } from '@cupula/db';
import { formatDay } from '../../calendar-time.ts';
import type { Core } from '../../core.ts';
import { userTimeZone } from '../../services/settings.ts';
import { createDayBounds } from '../day-bounds.ts';
import type { AgendaBudget, AgendaProvider, AgendaRange } from '../registry.ts';
import { compareAgendaOccurrences } from '../registry.ts';

/**
 * Provedor "Projetos" do feed (contrato da fase 6, 2.7 e I2).
 *
 * Um item de dia inteiro por **prazo final** e por **marco** de projeto vivo, exceto o de
 * status tipo `cancelled` (2.3). O prazo leva o nome do projeto e o id do projeto; o marco
 * leva `Projeto · Marco` e o id do marco, para dois marcadores do mesmo projeto no mesmo dia
 * não colidirem. Clicar abre `/projetos/<id>` (o marco rola até ele).
 *
 * O feed é pessoal como o resto da agenda: o projeto aparece para os **membros da cúpula**,
 * com o papel conferido pela linha de `cupola_members` (6.2). Esconder a fonte na barra
 * lateral esconde só estes marcadores, nunca as tarefas (que são a fonte `tasks`).
 */

const PROJECT_ICON = 'folder-kanban' as const;

/** Título do marco: o projeto na frente, como o chip da tarefa com projeto (2.7). */
function milestoneTitle(projectName: string, title: string): string {
  return `${projectName} · ${title}`;
}

function occurrenceItem(input: {
  readonly id: string;
  readonly title: string;
  readonly start: number;
  readonly end: number;
  readonly timeZone: string;
  readonly palette: (typeof CALENDAR_PALETTES)[number];
  readonly meta: AgendaOccurrenceMeta;
}): AgendaOccurrence {
  return {
    kind: 'project',
    id: input.id,
    occurrenceAt: input.start,
    title: input.title,
    start: input.start,
    end: input.end,
    allDay: true,
    timeZone: input.timeZone,
    palette: input.palette,
    icon: PROJECT_ICON,
    sourceId: null,
    navigable: true,
    meta: input.meta,
  };
}

export function createProjectsProvider(core: Core): AgendaProvider {
  const { db } = core;

  return {
    id: 'projects',
    label: 'Projetos',
    // O projeto escolhe entre as oito paletas do design system; a fonte anuncia todas.
    palettes: [...CALENDAR_PALETTES],
    icon: PROJECT_ICON,

    expand(ctx, range: AgendaRange, budget: AgendaBudget): AgendaOccurrence[] {
      if (budget.limit <= 0) {
        return [];
      }
      const timeZone = userTimeZone(db, ctx.userId);
      const boundsOf = createDayBounds(timeZone);
      // `range.to` é exclusivo: o último dia coberto é o dia anterior ao instante final.
      const firstDay = formatDay(range.from, timeZone);
      const lastDay = formatDay(range.to - 1, timeZone);

      const result: AgendaOccurrence[] = [];
      const push = (item: AgendaOccurrence): void => {
        if (result.length > budget.limit) {
          return;
        }
        result.push(item);
      };

      /* -------------------------------------------------------------------------------------
       * 1. Prazo final dos projetos acessíveis na janela
       * ----------------------------------------------------------------------------------- */
      const deadlines = db
        .select({
          id: projects.id,
          name: projects.name,
          palette: projects.palette,
          dueDay: projects.dueDay,
        })
        .from(projects)
        .innerJoin(projectStatuses, eq(projectStatuses.id, projects.statusId))
        .innerJoin(
          cupolaMembers,
          and(
            eq(cupolaMembers.cupolaId, projects.cupolaId),
            eq(cupolaMembers.userId, ctx.userId),
            isNull(cupolaMembers.deletedAt),
          ),
        )
        .where(
          and(
            isNull(projects.deletedAt),
            ne(projectStatuses.kind, 'cancelled'),
            gte(projects.dueDay, firstDay),
            lte(projects.dueDay, lastDay),
          ),
        )
        .orderBy(asc(projects.dueDay), asc(projects.id))
        .all();

      for (const row of deadlines) {
        if (row.dueDay === null) {
          continue;
        }
        push(
          occurrenceItem({
            id: row.id,
            title: row.name,
            ...boundsOf(row.dueDay),
            timeZone,
            palette: row.palette,
            meta: {
              projectId: row.id,
              projectName: row.name,
              projectItem: 'deadline',
            },
          }),
        );
      }

      /* -------------------------------------------------------------------------------------
       * 2. Marcos dos projetos acessíveis na janela
       * ----------------------------------------------------------------------------------- */
      if (result.length <= budget.limit) {
        const milestones = db
          .select({
            id: projectMilestones.id,
            title: projectMilestones.title,
            day: projectMilestones.day,
            projectId: projects.id,
            projectName: projects.name,
            palette: projects.palette,
          })
          .from(projectMilestones)
          .innerJoin(projects, eq(projects.id, projectMilestones.projectId))
          .innerJoin(projectStatuses, eq(projectStatuses.id, projects.statusId))
          .innerJoin(
            cupolaMembers,
            and(
              eq(cupolaMembers.cupolaId, projects.cupolaId),
              eq(cupolaMembers.userId, ctx.userId),
              isNull(cupolaMembers.deletedAt),
            ),
          )
          .where(
            and(
              isNull(projectMilestones.deletedAt),
              isNull(projects.deletedAt),
              ne(projectStatuses.kind, 'cancelled'),
              gte(projectMilestones.day, firstDay),
              lte(projectMilestones.day, lastDay),
            ),
          )
          .orderBy(asc(projectMilestones.day), asc(projectMilestones.id))
          .limit(budget.limit + 1)
          .all();

        for (const row of milestones) {
          push(
            occurrenceItem({
              id: row.id,
              title: milestoneTitle(row.projectName, row.title),
              ...boundsOf(row.day),
              timeZone,
              palette: row.palette,
              meta: {
                projectId: row.projectId,
                projectName: row.projectName,
                milestoneId: row.id,
                projectItem: 'milestone',
              },
            }),
          );
        }
      }

      // A varredura é por origem; a grade é por início. Ordena antes de cortar (2.7).
      result.sort(compareAgendaOccurrences);
      return result.slice(0, budget.limit + 1);
    },
  };
}
