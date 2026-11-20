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

const PROJECT_ICON = 'folder-kanban' as const;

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
    palettes: [...CALENDAR_PALETTES],
    icon: PROJECT_ICON,

    expand(ctx, range: AgendaRange, budget: AgendaBudget): AgendaOccurrence[] {
      if (budget.limit <= 0) {
        return [];
      }
      const timeZone = userTimeZone(db, ctx.userId);
      const boundsOf = createDayBounds(timeZone);
      const firstDay = formatDay(range.from, timeZone);
      const lastDay = formatDay(range.to - 1, timeZone);

      const result: AgendaOccurrence[] = [];
      const push = (item: AgendaOccurrence): void => {
        if (result.length > budget.limit) {
          return;
        }
        result.push(item);
      };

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

      result.sort(compareAgendaOccurrences);
      return result.slice(0, budget.limit + 1);
    },
  };
}
