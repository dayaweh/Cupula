import { and, asc, eq, isNull } from 'drizzle-orm';
import type { CupolaRole } from '@cupula/contracts';
import { calendars, cupolaMembers, cupolas, projectMilestones, projects } from '@cupula/db';
import type { CupulaDatabase, Project as ProjectRow } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError, ValidationError } from '../errors.ts';
import { assertBlockWindow, blockOccurrenceOf } from '../projects/blocks.ts';
import { assertRole } from '../projects/roles.ts';
import { createCalendarsService } from './calendars.ts';
import { readSettings } from './settings.ts';

const MISSING_PROJECT_MESSAGE = 'Projeto não encontrado.';
const MISSING_MILESTONE_MESSAGE = 'Marco não encontrado.';
const MISSING_CALENDAR_MESSAGE = 'Calendário não encontrado.';
const BLOCK_CALENDAR_MESSAGE = 'O bloco de tempo precisa ir para um calendário local.';
const BLOCK_ALL_DAY_MESSAGE = 'O bloco de tempo não pode ser de dia inteiro.';
const BLOCK_RRULE_MESSAGE = 'O bloco de tempo não se repete.';

export function cupolaRoleOf(
  db: CupulaDatabase,
  userId: string,
  cupolaId: string,
): CupolaRole | null {
  const membership = db
    .select({ role: cupolaMembers.role })
    .from(cupolaMembers)
    .where(
      and(
        eq(cupolaMembers.cupolaId, cupolaId),
        eq(cupolaMembers.userId, userId),
        isNull(cupolaMembers.deletedAt),
      ),
    )
    .get();
  if (membership !== undefined) {
    return membership.role;
  }
  const cupola = db
    .select({ userId: cupolas.userId, isPersonal: cupolas.isPersonal })
    .from(cupolas)
    .where(and(eq(cupolas.id, cupolaId), isNull(cupolas.deletedAt)))
    .get();
  if (cupola !== undefined && cupola.isPersonal && cupola.userId === userId) {
    return 'owner';
  }
  return null;
}

export function resolveProjectAccess(
  db: CupulaDatabase,
  userId: string,
  projectId: string,
  minimum: CupolaRole,
): { project: ProjectRow; role: CupolaRole } {
  const project = db
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), isNull(projects.deletedAt)))
    .get();
  if (project === undefined) {
    throw new NotFoundError(MISSING_PROJECT_MESSAGE);
  }
  const role = cupolaRoleOf(db, userId, project.cupolaId);
  if (role === null) {
    throw new NotFoundError(MISSING_PROJECT_MESSAGE);
  }
  assertRole(role, minimum);
  return { project, role };
}

export function assertMilestoneOfProject(
  db: CupulaDatabase,
  projectId: string,
  milestoneId: string,
): void {
  const row = db
    .select({ id: projectMilestones.id })
    .from(projectMilestones)
    .where(
      and(
        eq(projectMilestones.id, milestoneId),
        eq(projectMilestones.projectId, projectId),
        isNull(projectMilestones.deletedAt),
      ),
    )
    .get();
  if (row === undefined) {
    throw new NotFoundError(MISSING_MILESTONE_MESSAGE);
  }
}

export function assertLocalCalendar(db: CupulaDatabase, userId: string, calendarId: string): void {
  const row = db
    .select({ origin: calendars.origin })
    .from(calendars)
    .where(
      and(eq(calendars.id, calendarId), eq(calendars.userId, userId), isNull(calendars.deletedAt)),
    )
    .get();
  if (row === undefined) {
    throw new NotFoundError(MISSING_CALENDAR_MESSAGE);
  }
  if (row.origin !== 'local') {
    throw new ValidationError(BLOCK_CALENDAR_MESSAGE);
  }
}

export function localCalendarForBlock(core: Core, ctx: Ctx): string {
  const { db } = core;
  const defaultId = readSettings(db, ctx.userId).calendar.defaultCalendarId;
  if (defaultId !== null) {
    const row = db
      .select({ origin: calendars.origin })
      .from(calendars)
      .where(
        and(
          eq(calendars.id, defaultId),
          eq(calendars.userId, ctx.userId),
          isNull(calendars.deletedAt),
        ),
      )
      .get();
    if (row?.origin === 'local') {
      return defaultId;
    }
  }
  const first = db
    .select({ id: calendars.id })
    .from(calendars)
    .where(
      and(
        eq(calendars.userId, ctx.userId),
        eq(calendars.origin, 'local'),
        isNull(calendars.deletedAt),
      ),
    )
    .orderBy(asc(calendars.position), asc(calendars.id))
    .get();
  if (first !== undefined) {
    return first.id;
  }
  return createCalendarsService(core).create(ctx, {
    name: 'Pessoal',
    palette: 'blue',
    isDefault: true,
  }).id;
}

export function assertBlockWindowFor(startAt: number, endAt: number, timeZone: string): void {
  assertBlockWindow(startAt, endAt, timeZone);
}

export function blockOccurrenceFor(
  task: { readonly dueAt: number | null; readonly dueDate: string | null },
  timeZone: string,
): number | null {
  return blockOccurrenceOf(task, timeZone);
}

export function assertBlockShape(
  db: CupulaDatabase,
  userId: string,
  values: {
    readonly calendarId: string;
    readonly allDay: boolean;
    readonly rrule: string | null;
    readonly startAt: number;
    readonly endAt: number;
    readonly timeZone: string;
  },
): void {
  assertLocalCalendar(db, userId, values.calendarId);
  if (values.allDay) {
    throw new ValidationError(BLOCK_ALL_DAY_MESSAGE);
  }
  if (values.rrule !== null) {
    throw new ValidationError(BLOCK_RRULE_MESSAGE);
  }
  assertBlockWindow(values.startAt, values.endAt, values.timeZone);
}
