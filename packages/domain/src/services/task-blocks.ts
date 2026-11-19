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

/**
 * Acesso de tarefa de projeto e bloco de tempo (contrato da fase 6, seções 2.4, 2.7, 4.6 e
 * 6.2). Fica fora de `tasks.ts` e `events.ts` para os dois serviços usarem o mesmo caminho:
 *
 * - `resolveProjectAccess` é a porta de escrita/leitura do projeto pela cúpula: não-membro
 *   recebe 404 (nunca 403, para não confirmar a existência) e membro abaixo do papel mínimo
 *   recebe 403;
 * - `assertMilestoneOfProject` confere que o marco é do mesmo projeto (2.6);
 * - `localCalendarForBlock` escolhe um calendário **local** para o bloco: o padrão da pessoa
 *   se ele for local, senão o primeiro local, senão cria "Pessoal" (2.7);
 * - `assertBlockShape` garante que o evento ligado à tarefa continua sendo um bloco: local,
 *   sem dia inteiro, sem `rrule` e com 5–480 minutos no mesmo dia local (6.4).
 */

const MISSING_PROJECT_MESSAGE = 'Projeto não encontrado.';
const MISSING_MILESTONE_MESSAGE = 'Marco não encontrado.';
const MISSING_CALENDAR_MESSAGE = 'Calendário não encontrado.';
const BLOCK_CALENDAR_MESSAGE = 'O bloco de tempo precisa ir para um calendário local.';
const BLOCK_ALL_DAY_MESSAGE = 'O bloco de tempo não pode ser de dia inteiro.';
const BLOCK_RRULE_MESSAGE = 'O bloco de tempo não se repete.';

/** Papel na cúpula, com a cúpula pessoal do dono sempre como `owner` (2.1 e 6.2). */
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

/** Projeto vivo + papel de quem pediu; 404 para não-membro, 403 abaixo do mínimo (6.2). */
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

/** Marco do projeto pedido; id de outro projeto responde 404 (2.6). */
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

/** Calendário do usuário que existe, está vivo e é local; Google responde erro (6.4). */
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

/**
 * Calendário local do bloco (2.7): o padrão da pessoa quando é local, senão o primeiro local
 * na ordem, senão um "Pessoal" novo. Um calendário-espelho do Google nunca recebe bloco.
 */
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

/** Janela do bloco (2.7): mesma data local e 5–480 minutos, conferida no fuso do usuário. */
export function assertBlockWindowFor(startAt: number, endAt: number, timeZone: string): void {
  assertBlockWindow(startAt, endAt, timeZone);
}

/** Ocorrência da tarefa gravada no bloco (2.7): `dueAt`, meia-noite local de `dueDate` ou nulo. */
export function blockOccurrenceFor(
  task: { readonly dueAt: number | null; readonly dueDate: string | null },
  timeZone: string,
): number | null {
  return blockOccurrenceOf(task, timeZone);
}

/**
 * Forma do evento que já é bloco de tarefa (6.4): local, sem dia inteiro, sem repetição e na
 * janela de 5–480 minutos. Vale para a criação e para cada edição do evento.
 */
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
