import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type { LifeAreaPanel } from '@cupula/contracts';
import {
  cupolaMembers,
  cupolas,
  dreams,
  lifeWheelScores,
  links,
  pages,
  projectMemberAreas,
  projects,
  tasks,
} from '@cupula/db';
import type { CupulaDatabase } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError } from '../errors.ts';
import { formatDay } from '../calendar-time.ts';
import { userTimeZone } from './settings.ts';
import { toTaskSummary } from './tasks.ts';
import type { GoalsService } from './goals.ts';
import type { HabitsService } from './habits.ts';
import type { LifeAreasService } from './life-areas.ts';
import type { PeopleService } from './people.ts';
import type { TravelTripsService } from './travel-trips.ts';

const AREA_MESSAGE = 'Área não encontrada.';

export interface LifeAreaPanelServiceDeps {
  readonly areas: LifeAreasService;
  readonly goals: GoalsService;
  readonly habits: HabitsService;
  readonly people: PeopleService;
  readonly trips: TravelTripsService;
}

export interface LifeAreaPanelService {
  read(ctx: Ctx, areaId: string): LifeAreaPanel;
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

function accessibleCupolaIds(db: CupulaDatabase, userId: string): string[] {
  return db
    .select({ id: cupolaMembers.cupolaId })
    .from(cupolaMembers)
    .innerJoin(cupolas, and(eq(cupolas.id, cupolaMembers.cupolaId), isNull(cupolas.deletedAt)))
    .where(and(eq(cupolaMembers.userId, userId), isNull(cupolaMembers.deletedAt)))
    .all()
    .map((row) => row.id);
}

function monthIndexOf(month: string): number {
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
}

function monthOfIndex(index: number): string {
  const year = Math.floor(index / 12);
  const month = index - year * 12 + 1;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

export function createLifeAreaPanelService(
  core: Core,
  deps: LifeAreaPanelServiceDeps,
): LifeAreaPanelService {
  const { db } = core;

  return {
    read(ctx, areaId) {
      const area = deps.areas.list(ctx).items.find((item) => item.id === areaId);
      if (area === undefined) {
        throw new NotFoundError(AREA_MESSAGE);
      }

      const projectIds = accessibleProjectIds(db, ctx.userId);
      const projectRows = db
        .select({
          id: projects.id,
          name: projects.name,
          pageId: projects.pageId,
          statusName: sql<string>`(select name from project_statuses s where s.id = ${projects.statusId} and s.deleted_at is null)`,
          manualProgress: projects.manualProgress,
        })
        .from(projectMemberAreas)
        .innerJoin(projects, eq(projects.id, projectMemberAreas.projectId))
        .where(
          and(
            eq(projectMemberAreas.userId, ctx.userId),
            eq(projectMemberAreas.lifeAreaId, area.id),
            isNull(projectMemberAreas.deletedAt),
            isNull(projects.deletedAt),
            projectIds.length === 0 ? sql`1 = 0` : inArray(projects.id, projectIds),
          ),
        )
        .orderBy(asc(projects.createdAt), asc(projects.id))
        .limit(LIMITS.projects)
        .all();
      const projectCounts = new Map<string, { open: number; done: number }>();
      if (projectRows.length > 0) {
        for (const row of db
          .select({
            projectId: tasks.projectId,
            status: tasks.status,
            n: sql<number>`count(*)`,
          })
          .from(tasks)
          .where(
            and(
              inArray(
                tasks.projectId,
                projectRows.map((project) => project.id),
              ),
              isNull(tasks.deletedAt),
              isNull(tasks.parentId),
              isNull(tasks.rrule),
              ne(tasks.status, 'cancelled'),
            ),
          )
          .groupBy(tasks.projectId, tasks.status)
          .all()) {
          if (row.projectId === null) {
            continue;
          }
          const counts = projectCounts.get(row.projectId) ?? { open: 0, done: 0 };
          if (row.status === 'done') {
            counts.done += row.n;
          } else if (row.status === 'open') {
            counts.open += row.n;
          }
          projectCounts.set(row.projectId, counts);
        }
      }
      const projectItems = projectRows.map((row) => {
        const counts = projectCounts.get(row.id);
        const total = counts === undefined ? 0 : counts.open + counts.done;
        if (total === 0) {
          const percent = row.manualProgress ?? 0;
          return { id: row.id, name: row.name, status: row.statusName, percent };
        }
        const done = counts?.done ?? 0;
        return {
          id: row.id,
          name: row.name,
          status: row.statusName,
          percent: Math.round((done / total) * 100),
        };
      });
      const attachedPageIds = new Set<string>();
      for (const row of projectRows) {
        if (row.pageId !== null) {
          attachedPageIds.add(row.pageId);
        }
      }

      const visibleTask =
        projectIds.length === 0
          ? eq(tasks.userId, ctx.userId)
          : or(eq(tasks.userId, ctx.userId), inArray(tasks.projectId, projectIds));
      const openTaskRows = db
        .select()
        .from(tasks)
        .where(
          and(
            isNull(tasks.deletedAt),
            eq(tasks.status, 'open'),
            eq(tasks.lifeAreaId, area.id),
            visibleTask,
          ),
        )
        .orderBy(asc(tasks.dueKey), asc(tasks.position), asc(tasks.id))
        .limit(20)
        .all();
      const recentDone = db
        .select({ n: sql<number>`count(*)` })
        .from(tasks)
        .where(
          and(
            isNull(tasks.deletedAt),
            eq(tasks.status, 'done'),
            eq(tasks.lifeAreaId, area.id),
            gte(tasks.completedAt, ctx.now() - 30 * 24 * 60 * 60 * 1000),
            visibleTask,
          ),
        )
        .get();

      const goalItems: LifeAreaPanel['goals'][number][] = [];
      for (const goal of deps.goals.list(ctx, { archived: true }).items) {
        if (goal.lifeAreaId !== area.id) {
          continue;
        }
        if (goal.pageId !== null) {
          attachedPageIds.add(goal.pageId);
        }
        goalItems.push({
          id: goal.id,
          title: goal.title,
          percent: goal.progress.percent,
          status: goal.progress.status,
        });
      }
      const habitItems: LifeAreaPanel['habits'][number][] = [];
      for (const habit of deps.habits.list(ctx, { archived: true }).items) {
        if (habit.lifeAreaId !== area.id) {
          continue;
        }
        if (habit.pageId !== null) {
          attachedPageIds.add(habit.pageId);
        }
        habitItems.push({ id: habit.id, title: habit.title, icon: habit.icon });
      }
      for (const row of openTaskRows) {
        if (row.pageId !== null) {
          attachedPageIds.add(row.pageId);
        }
      }

      const cupolaIds = accessibleCupolaIds(db, ctx.userId);
      const dreamItems: LifeAreaPanel['dreams'][number][] = [];
      for (const row of db
        .select({
          id: dreams.id,
          title: dreams.title,
          status: dreams.status,
          pageId: dreams.pageId,
        })
        .from(dreams)
        .where(
          and(
            eq(dreams.lifeAreaId, area.id),
            isNull(dreams.deletedAt),
            or(
              and(isNull(dreams.cupolaId), eq(dreams.userId, ctx.userId)),
              ...(cupolaIds.length === 0 ? [] : [inArray(dreams.cupolaId, cupolaIds)]),
            ),
          ),
        )
        .orderBy(asc(dreams.createdAt), asc(dreams.id))
        .all()) {
        if (row.pageId !== null) {
          attachedPageIds.add(row.pageId);
        }
        dreamItems.push({ id: row.id, title: row.title, status: row.status });
      }
      const tripItems: LifeAreaPanel['trips'][number][] = [];
      let tripCursor: string | undefined;
      for (;;) {
        const page = deps.trips.list(ctx, {
          areaId: area.id,
          sort: 'date',
          limit: 100,
          ...(tripCursor === undefined ? {} : { cursor: tripCursor }),
        });
        for (const trip of page.items) {
          if (trip.page !== null) {
            attachedPageIds.add(trip.page.id);
          }
          tripItems.push({ id: trip.id, name: trip.name, status: trip.status });
        }
        if (page.nextCursor === null) {
          break;
        }
        tripCursor = page.nextCursor;
      }

      const peopleItems: LifeAreaPanel['people'][number][] = [];
      let peopleCursor: string | undefined;
      for (;;) {
        const page = deps.people.list(ctx, {
          areaId: area.id,
          sort: 'name',
          limit: 100,
          ...(peopleCursor === undefined ? {} : { cursor: peopleCursor }),
        });
        for (const person of page.items) {
          peopleItems.push({
            id: person.id,
            name: person.name,
            nickname: person.nickname,
            photoFileId: person.photoFileId,
          });
        }
        if (page.nextCursor === null) {
          break;
        }
        peopleCursor = page.nextCursor;
      }

      const linkedPageIds = new Set(attachedPageIds);
      const groups: { type: string; ids: string[] }[] = [
        { type: 'project', ids: projectItems.map((item) => item.id) },
        { type: 'task', ids: openTaskRows.map((row) => row.id) },
        { type: 'goal', ids: goalItems.map((item) => item.id) },
        { type: 'habit', ids: habitItems.map((item) => item.id) },
        { type: 'dream', ids: dreamItems.map((item) => item.id) },
        { type: 'travel_trip', ids: tripItems.map((item) => item.id) },
        { type: 'person', ids: peopleItems.map((item) => item.id) },
      ];
      for (const group of groups) {
        if (group.ids.length === 0) {
          continue;
        }
        const rows = db
          .select({
            sourceType: links.sourceType,
            sourceId: links.sourceId,
            targetId: links.targetId,
          })
          .from(links)
          .where(
            and(
              isNull(links.deletedAt),
              or(
                and(
                  eq(links.sourceType, 'page'),
                  eq(links.targetType, group.type),
                  inArray(links.targetId, group.ids),
                ),
                and(
                  eq(links.sourceType, group.type),
                  inArray(links.sourceId, group.ids),
                  eq(links.targetType, 'page'),
                ),
              ),
            ),
          )
          .limit(100)
          .all();
        for (const row of rows) {
          if (row.sourceType === 'page') {
            linkedPageIds.add(row.sourceId);
          } else if (row.targetId !== null) {
            linkedPageIds.add(row.targetId);
          }
        }
      }
      const noteItems =
        linkedPageIds.size === 0
          ? []
          : db
              .select({ id: pages.id, title: pages.title, updatedAt: pages.updatedAt })
              .from(pages)
              .where(
                and(
                  inArray(pages.id, [...linkedPageIds]),
                  isNull(pages.deletedAt),
                  or(
                    and(isNull(pages.cupolaId), eq(pages.userId, ctx.userId)),
                    ...(cupolaIds.length === 0 ? [] : [inArray(pages.cupolaId, cupolaIds)]),
                  ),
                ),
              )
              .orderBy(desc(pages.updatedAt), asc(pages.id))
              .limit(20)
              .all();

      const currentMonth = formatDay(ctx.now(), userTimeZone(db, ctx.userId)).slice(0, 7);
      const startMonth = monthOfIndex(monthIndexOf(currentMonth) - 11);
      const wheel = db
        .select({ month: lifeWheelScores.month, score: lifeWheelScores.score })
        .from(lifeWheelScores)
        .where(
          and(
            eq(lifeWheelScores.userId, ctx.userId),
            eq(lifeWheelScores.lifeAreaId, area.id),
            isNull(lifeWheelScores.deletedAt),
            gte(lifeWheelScores.month, startMonth),
            lte(lifeWheelScores.month, currentMonth),
          ),
        )
        .orderBy(asc(lifeWheelScores.month))
        .all();

      return {
        area,
        projects: projectItems,
        tasks: {
          items: openTaskRows.map(toTaskSummary),
          doneLast30: recentDone?.n ?? 0,
        },
        goals: goalItems,
        habits: habitItems,
        dreams: dreamItems,
        trips: tripItems,
        people: peopleItems,
        notes: noteItems,
        wheel,
      };
    },
  };
}
