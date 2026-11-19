import {
  and,
  asc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';
import {
  AGENDA_LIMITS,
  LIMITS,
  agendaRangeBounds,
  agendaRangeErrorMessage,
  PROJECT_OVERVIEW_ACTIVE,
  PROJECT_OVERVIEW_DAYS,
} from '@cupula/contracts';
import type {
  AgendaOccurrence,
  CupolaRole,
  CupolaSummary,
  ProjectAgenda,
  ProjectBoard,
  ProjectCard,
  ProjectCreateInput,
  ProjectDetail,
  ProjectDueFilter,
  ProjectList,
  ProjectMilestone,
  ProjectOverview,
  ProjectProgress,
  ProjectStatus,
  ProjectStatusKind,
  ProjectTaskGroup,
  ProjectTaskPage,
  ProjectTasks,
  ProjectTasksQuery,
  ProjectUpdateInput,
} from '@cupula/contracts';
import { addDays, formatDay, parseDay } from '../calendar-time.ts';
import {
  calendars,
  cupolaMembers,
  cupolas,
  events,
  lifeAreas,
  newId,
  pages,
  projectMemberAreas,
  projectMilestones,
  projects,
  projectStatuses,
  seedPersonalCupola,
  softDelete,
  tasks,
  touch,
} from '@cupula/db';
import type {
  Cupola as CupolaRow,
  CupulaDatabase,
  Page as PageRow,
  Project as ProjectRow,
  ProjectMilestone as ProjectMilestoneRow,
  ProjectStatus as ProjectStatusRow,
  Task as TaskRow,
} from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, isUniqueViolation, NotFoundError, ValidationError } from '../errors.ts';
import {
  PROJECT_AREA_TYPE,
  PROJECT_DELETE_TYPE,
  PROJECT_MILESTONE_DELETE_TYPE,
  PROJECT_NOTE_TYPE,
  projectAreaUndo,
  projectDeleteUndo,
  projectMilestoneDeleteUndo,
  projectNoteState,
} from '../entities.ts';
import { assertRole } from '../projects/roles.ts';
import { isArchiveKind, closedAtFor, defaultStatusFor } from '../projects/status.ts';
import { isOverdue, projectProgress } from '../projects/progress.ts';
import { assertBelowLimit, toJsonObject } from '../registry.ts';
import { createDayBounds } from '../agenda/day-bounds.ts';
import type { DayBounds } from '../agenda/day-bounds.ts';
import { resolvePendingLinks } from './page-links.ts';
import { createRemindersService } from './reminders.ts';
import { toTaskSummary } from './tasks.ts';
import { userTimeZone } from './settings.ts';
import { compareAgendaOccurrences } from '../agenda/registry.ts';

/**
 * `ProjectsService` (contrato da fase 6, seções 2.2 a 2.6 e 4.4).
 *
 * Toda leitura e escrita de projeto, status e marco passa por `resolveAccess`, que confere a
 * **cúpula** (não só o dono da linha): não-membro recebe 404, membro sem papel para a escrita
 * recebe 403. `viewer` lê e escolhe a própria área; `editor` cria e edita projeto e marco;
 * `owner` apaga projeto e status.
 *
 * O quadro e a lista leem os contadores de tarefa com `GROUP BY` no índice de projeto, sem
 * carregar tarefas em memória (6.5); o percentual segue a regra única da 2.5, que
 * `progress(ctx, id)` chama direto do módulo puro. A área da vida é a linha do **requester**:
 * ninguém lê a área do outro. A nota ligada compartilha a página com a cúpula e volta a ser
 * pessoal ao desvincular ou apagar o projeto, sem perder conteúdo.
 */

const MISSING_PROJECT_MESSAGE = 'Projeto não encontrado.';
const MISSING_CUPOLA_MESSAGE = 'Cúpula não encontrada.';
const MISSING_STATUS_MESSAGE = 'Status não encontrado.';
const MISSING_MILESTONE_MESSAGE = 'Marco não encontrado.';
const MISSING_PAGE_MESSAGE = 'Página não encontrada.';
const MISSING_AREA_MESSAGE = 'Área da vida não encontrada.';
const CONFLICT_MESSAGE = 'O projeto mudou em outra aba. Recarregue antes de salvar.';
const MILESTONE_CONFLICT_MESSAGE = 'O marco mudou em outra aba. Recarregue antes de salvar.';
const NO_STATUS_MESSAGE = 'A cúpula não tem status para receber o projeto.';
const TOO_MANY_PROJECTS_MESSAGE = `Você já tem ${String(LIMITS.projects)} projetos.`;
const TOO_MANY_IN_CUPOLA_MESSAGE = `Uma cúpula tem no máximo ${String(LIMITS.projectsPerCupola)} projetos.`;
const TOO_MANY_MILESTONES_MESSAGE = `Um projeto tem no máximo ${String(LIMITS.projectMilestones)} marcos.`;
const NAME_MESSAGE = 'Nome do projeto inválido.';
const DESCRIPTION_MESSAGE = 'Descrição do projeto inválida.';
const MILESTONE_TITLE_MESSAGE = 'Nome do marco inválido.';
const DAY_ORDER_MESSAGE = 'O prazo precisa ser no mesmo dia do início ou depois.';
const MANUAL_WITH_TASKS_MESSAGE =
  'O progresso manual só vale quando o projeto não tem tarefa contável.';
const PAGE_TRASHED_MESSAGE = 'A nota está na lixeira.';
const PAGE_CUPOLA_MESSAGE = 'Esta nota pertence a outra cúpula.';
const PAGE_LINKED_MESSAGE = 'Esta nota já está ligada a outro projeto.';
const PAGE_CHILDREN_MESSAGE = 'A nota escolhida tem subpáginas e não pode ser ligada ao projeto.';

/** Ordem dos tipos na lista (2.3): cancelados só no arquivo. */
const KIND_ORDER: Readonly<Record<ProjectStatusKind, number>> = {
  not_started: 0,
  active: 1,
  paused: 2,
  done: 3,
  cancelled: 4,
};

/** Filtros do quadro, da lista e do arquivo (5.3). */
export interface ProjectFilters {
  readonly statusKind?: ProjectStatusKind;
  readonly areaId?: string;
  readonly due?: ProjectDueFilter;
  readonly q?: string;
}

/** Janela da aba Agenda do projeto (2.7): a mesma do feed, de 62 dias. */
export interface ProjectAgendaRange {
  readonly from: number;
  readonly to: number;
}

/* ------------------------------------------------------------------------------------------------
 * Leitura: cúpula, papel e projeto (6.2)
 * ---------------------------------------------------------------------------------------------- */

function roleIn(db: CupulaDatabase, ctx: Ctx, cupola: CupolaRow): CupolaRole | undefined {
  const membership = db
    .select({ role: cupolaMembers.role })
    .from(cupolaMembers)
    .where(
      and(
        eq(cupolaMembers.cupolaId, cupola.id),
        eq(cupolaMembers.userId, ctx.userId),
        isNull(cupolaMembers.deletedAt),
      ),
    )
    .get();
  if (membership !== undefined) {
    return membership.role;
  }
  return cupola.isPersonal && cupola.userId === ctx.userId ? 'owner' : undefined;
}

function liveStatuses(db: CupulaDatabase, cupolaId: string): ProjectStatusRow[] {
  return db
    .select()
    .from(projectStatuses)
    .where(and(eq(projectStatuses.cupolaId, cupolaId), isNull(projectStatuses.deletedAt)))
    .orderBy(asc(projectStatuses.position), asc(projectStatuses.id))
    .all();
}

function toProjectStatus(row: ProjectStatusRow): ProjectStatus {
  return {
    id: row.id,
    cupolaId: row.cupolaId,
    name: row.name,
    kind: row.kind,
    palette: row.palette,
    position: row.position,
    revision: row.revision,
  };
}

/** Contadores agregados de uma tarefa de primeiro nível viva (2.5). */
interface TaskAggregate {
  open: number;
  done: number;
  cancelled: number;
  recurring: number;
  countable: number;
  countableDone: number;
}

const EMPTY_AGGREGATE: TaskAggregate = {
  open: 0,
  done: 0,
  cancelled: 0,
  recurring: 0,
  countable: 0,
  countableDone: 0,
};

/**
 * Progresso a partir do agregado do `GROUP BY`. É a mesma regra de `projects/progress.ts`:
 * contáveis são as de primeiro nível vivas, não canceladas e sem recorrência; sem contável,
 * vale o manual (ou vazio). A agregação evita carregar tarefas em memória no quadro (6.5).
 */
function progressOf(aggregate: TaskAggregate, manualProgress: number | null): ProjectProgress {
  if (aggregate.countable === 0) {
    if (manualProgress === null) {
      return { percent: 0, mode: 'empty', done: 0, total: 0 };
    }
    return { percent: manualProgress, mode: 'manual', done: 0, total: 0 };
  }
  return {
    percent: Math.round((aggregate.countableDone / aggregate.countable) * 100),
    mode: 'tasks',
    done: aggregate.countableDone,
    total: aggregate.countable,
  };
}

/** Linha bruta + agregados, antes de virar card. */
interface LoadedProject {
  readonly row: ProjectRow;
  readonly status: ProjectStatusRow;
  readonly aggregate: TaskAggregate;
  readonly milestoneCount: number;
  readonly lifeAreaId: string | null;
}

function readAggregates(
  db: CupulaDatabase,
  projectIds: readonly string[],
): Map<string, TaskAggregate> {
  const result = new Map<string, TaskAggregate>();
  if (projectIds.length === 0) {
    return result;
  }
  const rows = db
    .select({
      projectId: tasks.projectId,
      open: sqlCount(`"status" = 'open'`),
      done: sqlCount(`"status" = 'done'`),
      cancelled: sqlCount(`"status" = 'cancelled'`),
      recurring: sqlCount(`"rrule" is not null`),
      countable: sqlCount(`"status" <> 'cancelled' and "rrule" is null`),
      countableDone: sqlCount(`"status" = 'done' and "rrule" is null`),
    })
    .from(tasks)
    .where(
      and(
        inArray(tasks.projectId, [...projectIds]),
        isNull(tasks.deletedAt),
        isNull(tasks.parentId),
      ),
    )
    .groupBy(tasks.projectId)
    .all();
  for (const row of rows) {
    if (row.projectId === null) {
      continue;
    }
    result.set(row.projectId, {
      open: row.open,
      done: row.done,
      cancelled: row.cancelled,
      recurring: row.recurring,
      countable: row.countable,
      countableDone: row.countableDone,
    });
  }
  return result;
}

/** `sum(case when <condição> then 1 else 0 end)`, com as colunas citadas entre aspas. */
function sqlCount(condition: string) {
  // A condição é fixa no código (nunca vem do usuário); o helper só evita repetir o SQL.
  return sql<number>`sum(case when ${sql.raw(condition)} then 1 else 0 end)`;
}

function readMilestoneCounts(
  db: CupulaDatabase,
  projectIds: readonly string[],
): Map<string, number> {
  const result = new Map<string, number>();
  if (projectIds.length === 0) {
    return result;
  }
  const rows = db
    .select({ projectId: projectMilestones.projectId, n: sql<number>`count(*)` })
    .from(projectMilestones)
    .where(
      and(
        inArray(projectMilestones.projectId, [...projectIds]),
        isNull(projectMilestones.deletedAt),
      ),
    )
    .groupBy(projectMilestones.projectId)
    .all();
  for (const row of rows) {
    result.set(row.projectId, row.n);
  }
  return result;
}

function readMemberAreas(
  db: CupulaDatabase,
  userId: string,
  projectIds: readonly string[],
): Map<string, string | null> {
  const result = new Map<string, string | null>();
  if (projectIds.length === 0) {
    return result;
  }
  const rows = db
    .select({ projectId: projectMemberAreas.projectId, lifeAreaId: projectMemberAreas.lifeAreaId })
    .from(projectMemberAreas)
    .where(
      and(
        eq(projectMemberAreas.userId, userId),
        inArray(projectMemberAreas.projectId, [...projectIds]),
        isNull(projectMemberAreas.deletedAt),
      ),
    )
    .all();
  for (const row of rows) {
    result.set(row.projectId, row.lifeAreaId);
  }
  return result;
}

/** Excluído logicamente que continua apontando para um projeto vivo é impossível. */
function sortCards(left: ProjectCard, right: ProjectCard): number {
  const leftDue = left.dueDay ?? '9999-12-31';
  const rightDue = right.dueDay ?? '9999-12-31';
  if (leftDue !== rightDue) {
    return leftDue < rightDue ? -1 : 1;
  }
  const byName = left.name.localeCompare(right.name, 'pt-BR');
  if (byName !== 0) {
    return byName;
  }
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

/* ------------------------------------------------------------------------------------------------
 * Cursor da visão "Tarefas" (2.10 e 5.3)
 * ---------------------------------------------------------------------------------------------- */

/**
 * Chave da página: grupo (projeto; `''` em Avulsas), posição e id. A ordem é
 * `(Avulsas no fim, projeto, posição, id)`, então a chave tem quatro campos; o nome do projeto
 * não entra, senão o cursor passaria do teto de 200 caracteres de `LIMITS.cursor`.
 */
interface TaskViewCursor {
  readonly avulsas: number;
  readonly projectId: string;
  readonly position: number;
  readonly id: string;
}

function encodeTaskViewCursor(cursor: TaskViewCursor): string {
  return Buffer.from(
    `${String(cursor.avulsas)}.${cursor.projectId}.${String(cursor.position)}.${cursor.id}`,
    'utf8',
  ).toString('base64url');
}

function decodeTaskViewCursor(raw: string): TaskViewCursor {
  const text = Buffer.from(raw, 'base64url').toString('utf8');
  const match = /^([01])\.([0-9a-f-]{36}|)\.(\d{1,16})\.([0-9a-f-]{36})$/.exec(text);
  const avulsas = Number(match?.[1]);
  const projectId = match?.[2];
  const position = Number(match?.[3]);
  const id = match?.[4];
  if (
    id === undefined ||
    projectId === undefined ||
    (avulsas !== 0 && avulsas !== 1) ||
    !Number.isSafeInteger(position)
  ) {
    throw new ValidationError('Cursor de paginação inválido.');
  }
  return { avulsas, projectId, position, id };
}

/** `case when project_id is null then 1 else 0 end`: Avulsas no fim da visão (5.3). */
function avulsasRank() {
  return sql<number>`case when ${tasks.projectId} is null then 1 else 0 end`;
}

/** Chave de grupo: o id do projeto, vazio em Avulsas (o `coalesce` mantém o `ORDER BY` simples). */
function projectGroupKey() {
  return sql<string>`coalesce(${tasks.projectId}, '')`;
}

export interface ProjectsService {
  /** `GET /projects?view=board`: colunas sem `cancelled` e a contagem do arquivo (5.3). */
  board(ctx: Ctx, cupolaId: string | undefined, filters?: ProjectFilters): ProjectBoard;
  /** `GET /projects?view=list`: a mesma informação achatada, sem cancelados (2.3). */
  list(ctx: Ctx, cupolaId: string | undefined, filters?: ProjectFilters): ProjectList;
  /** `GET /projects?view=archive`: só cancelados, do fechamento mais recente (2.3). */
  archive(ctx: Ctx, cupolaId: string | undefined, filters?: ProjectFilters): ProjectList;
  get(ctx: Ctx, id: string): ProjectDetail;
  create(ctx: Ctx, input: ProjectCreateInput): ProjectDetail;
  update(
    ctx: Ctx,
    id: string,
    baseRevision: number,
    patch: Omit<ProjectUpdateInput, 'baseRevision'>,
  ): ProjectDetail;
  /** `PUT /projects/:id/area`: grava só a linha do requester, qualquer papel (4.4). */
  setArea(ctx: Ctx, id: string, lifeAreaId: string | null): ProjectDetail;
  /** `DELETE /projects/:id`: dono; tarefas para Avulsas, marcos e áreas somem, nota volta (2.2). */
  remove(ctx: Ctx, id: string): void;
  /** `GET /projects/overview`: projetos ativos e próximos prazos/marcos de 30 dias (4.4). */
  overview(ctx: Ctx): ProjectOverview;
  /** `GET /projects/:id/tasks`: marcos por data e "Sem marco" no fim (2.6). */
  tasks(ctx: Ctx, id: string): ProjectTasks;
  /**
   * `GET /projects/tasks`: a visão "Tarefas" do workspace, com todas as tarefas que a pessoa
   * vê (próprias e de projetos das cúpulas de que participa), agrupadas por projeto e com
   * "Avulsas" no fim (2.10 e 5.3).
   */
  allTasks(ctx: Ctx, query: ProjectTasksQuery): ProjectTaskPage;
  /** `GET /projects/:id/agenda`: marcadores, tarefas e blocos da janela (2.7). */
  agenda(ctx: Ctx, id: string, range: ProjectAgendaRange): ProjectAgenda;
  addMilestone(
    ctx: Ctx,
    projectId: string,
    input: { readonly title: string; readonly day: string },
  ): ProjectMilestone;
  updateMilestone(
    ctx: Ctx,
    projectId: string,
    milestoneId: string,
    baseRevision: number,
    patch: { readonly title?: string; readonly day?: string },
  ): ProjectMilestone;
  removeMilestone(ctx: Ctx, projectId: string, milestoneId: string): void;
  /** `progress` chama `projects/progress.ts`; não grava percentual (4.4). */
  progress(ctx: Ctx, id: string): ProjectProgress;
}

export function createProjectsService(core: Core): ProjectsService {
  const { db } = core;
  // Um serviço só para o sino: prazo e marco limpam as pendentes ao mudar ou sumir (I5).
  const reminders = createRemindersService(core);

  /**
   * Limpa as pendentes do sino do prazo do projeto e de todos os marcos vivos, para **todos**
   * os membros (4.7, I5 e SEG-6-06). O horizonte recria o que continuar valendo; apagar ou
   * fechar apenas tira o aviso velho de quem o receberia.
   */
  function clearProjectReminders(projectId: string): void {
    reminders.clearPendingForItemEverywhere('project', projectId);
    const milestones = db
      .select({ id: projectMilestones.id })
      .from(projectMilestones)
      .where(and(eq(projectMilestones.projectId, projectId), isNull(projectMilestones.deletedAt)))
      .all();
    for (const milestone of milestones) {
      reminders.clearPendingForItemEverywhere('project_milestone', milestone.id);
    }
  }

  function requireCupola(
    ctx: Ctx,
    cupolaId: string | undefined,
    minimum: CupolaRole,
  ): { row: CupolaRow; role: CupolaRole } {
    const id = cupolaId ?? seedPersonalCupola(core.handle, { userId: ctx.userId, now: ctx.now() });
    const row = db
      .select()
      .from(cupolas)
      .where(and(eq(cupolas.id, id), isNull(cupolas.deletedAt)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_CUPOLA_MESSAGE);
    }
    const role = roleIn(db, ctx, row);
    if (role === undefined) {
      throw new NotFoundError(MISSING_CUPOLA_MESSAGE);
    }
    assertRole(role, minimum);
    return { row, role };
  }

  /**
   * `resolveAccess` (4.4): o único caminho de leitura/escrita do projeto. Acha o projeto
   * vivo, a cúpula e o papel; 404 para não-membro, 403 para membro abaixo do mínimo (6.2).
   */
  function resolveAccess(
    ctx: Ctx,
    projectId: string,
    minimum: CupolaRole,
  ): { row: ProjectRow; cupola: CupolaRow; role: CupolaRole } {
    const row = db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), isNull(projects.deletedAt)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_PROJECT_MESSAGE);
    }
    const { row: cupola, role } = requireCupola(ctx, row.cupolaId, minimum);
    return { row, cupola, role };
  }

  function requireProjectRow(id: string): ProjectRow {
    const row = db
      .select()
      .from(projects)
      .where(and(eq(projects.id, id), isNull(projects.deletedAt)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_PROJECT_MESSAGE);
    }
    return row;
  }

  /** Cúpulas de que a pessoa participa: as do workspace quando `cupolaId` não vem (5.3). */
  function accessibleCupolaIds(ctx: Ctx): string[] {
    return db
      .select({ id: cupolaMembers.cupolaId })
      .from(cupolaMembers)
      .innerJoin(cupolas, and(eq(cupolas.id, cupolaMembers.cupolaId), isNull(cupolas.deletedAt)))
      .where(and(eq(cupolaMembers.userId, ctx.userId), isNull(cupolaMembers.deletedAt)))
      .all()
      .map((row) => row.id);
  }

  function findStatus(cupolaId: string, statusId: string): ProjectStatusRow {
    const row = db
      .select()
      .from(projectStatuses)
      .where(
        and(
          eq(projectStatuses.id, statusId),
          eq(projectStatuses.cupolaId, cupolaId),
          isNull(projectStatuses.deletedAt),
        ),
      )
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_STATUS_MESSAGE);
    }
    return row;
  }

  function assertProjectName(name: string): string {
    const trimmed = name.trim();
    if (trimmed.length === 0 || trimmed.length > LIMITS.projectName || /\p{Cc}/u.test(trimmed)) {
      throw new ValidationError(NAME_MESSAGE);
    }
    return trimmed;
  }

  function assertDescription(description: string | null): string | null {
    if (description === null) {
      return null;
    }
    const trimmed = description.trim();
    if (trimmed.length > LIMITS.projectDescription || /\p{Cc}/u.test(trimmed)) {
      throw new ValidationError(DESCRIPTION_MESSAGE);
    }
    return trimmed;
  }

  function assertDayPair(startDay: string | null, dueDay: string | null): void {
    if (startDay !== null) {
      parseDay(startDay);
    }
    if (dueDay !== null) {
      parseDay(dueDay);
    }
    if (startDay !== null && dueDay !== null && dueDay < startDay) {
      throw new ValidationError(DAY_ORDER_MESSAGE);
    }
  }

  function todayOf(ctx: Ctx): string {
    return formatDay(ctx.now(), userTimeZone(db, ctx.userId));
  }

  function loadProjectRows(
    ctx: Ctx,
    cupolaId: string,
  ): { statuses: ProjectStatusRow[]; loaded: LoadedProject[] } {
    const statuses = liveStatuses(db, cupolaId);
    const rows = db
      .select()
      .from(projects)
      .where(and(eq(projects.cupolaId, cupolaId), isNull(projects.deletedAt)))
      .orderBy(asc(projects.id))
      .all();
    const ids = rows.map((row) => row.id);
    const aggregate = readAggregates(db, ids);
    const milestones = readMilestoneCounts(db, ids);
    const areas = readMemberAreas(db, ctx.userId, ids);
    const statusById = new Map(statuses.map((status) => [status.id, status]));
    const loaded: LoadedProject[] = [];
    for (const row of rows) {
      const status = statusById.get(row.statusId);
      if (status === undefined) {
        // Banco restaurado com status apagado: a escrita nunca deixa isso acontecer.
        continue;
      }
      loaded.push({
        row,
        status,
        aggregate: aggregate.get(row.id) ?? EMPTY_AGGREGATE,
        milestoneCount: milestones.get(row.id) ?? 0,
        lifeAreaId: areas.get(row.id) ?? null,
      });
    }
    return { statuses, loaded };
  }

  function toCard(ctx: Ctx, item: LoadedProject, today: string): ProjectCard {
    const { row, status, aggregate } = item;
    return {
      id: row.id,
      cupolaId: row.cupolaId,
      name: row.name,
      description: row.description,
      icon: row.icon,
      palette: row.palette,
      priority: row.priority,
      status: toProjectStatus(status),
      startDay: row.startDay,
      dueDay: row.dueDay,
      isOverdue: isOverdue(row.dueDay, status.kind, today),
      progress: progressOf(aggregate, row.manualProgress),
      tasksOpen: aggregate.open,
      tasksDone: aggregate.done,
      tasksCancelled: aggregate.cancelled,
      tasksRecurring: aggregate.recurring,
      milestoneCount: item.milestoneCount,
      lifeAreaId: item.lifeAreaId,
      revision: row.revision,
    };
  }

  function applyFilters(
    ctx: Ctx,
    loaded: readonly LoadedProject[],
    filters: ProjectFilters,
  ): LoadedProject[] {
    const today = todayOf(ctx);
    const weekEnd = addDays(today, 7);
    const monthEnd = addDays(today, PROJECT_OVERVIEW_DAYS);
    const query = filters.q?.trim().toLocaleLowerCase('pt-BR');
    return loaded.filter((item) => {
      if (filters.statusKind !== undefined && item.status.kind !== filters.statusKind) {
        return false;
      }
      if (filters.areaId !== undefined && item.lifeAreaId !== filters.areaId) {
        return false;
      }
      if (filters.due !== undefined) {
        const due = item.row.dueDay;
        if (filters.due === 'none' && due !== null) {
          return false;
        }
        if (filters.due === 'overdue' && !isOverdue(due, item.status.kind, today)) {
          return false;
        }
        if (filters.due === 'week' && (due === null || due < today || due > weekEnd)) {
          return false;
        }
        if (filters.due === 'month' && (due === null || due < today || due > monthEnd)) {
          return false;
        }
      }
      if (query !== undefined && query.length > 0) {
        const haystack = `${item.row.name} ${item.row.description ?? ''}`.toLocaleLowerCase(
          'pt-BR',
        );
        if (!haystack.includes(query)) {
          return false;
        }
      }
      return true;
    });
  }

  function listOf(ctx: Ctx, loaded: readonly LoadedProject[]): ProjectList {
    const today = todayOf(ctx);
    const sorted = [...loaded]
      .filter((item) => !isArchiveKind(item.status.kind))
      .sort((left, right) => {
        const byKind = KIND_ORDER[left.status.kind] - KIND_ORDER[right.status.kind];
        if (byKind !== 0) {
          return byKind;
        }
        if (left.status.position !== right.status.position) {
          return left.status.position - right.status.position;
        }
        return sortCards(toCard(ctx, left, today), toCard(ctx, right, today));
      });
    return { items: sorted.map((item) => toCard(ctx, item, today)) };
  }

  function archiveOf(ctx: Ctx, loaded: readonly LoadedProject[]): ProjectList {
    const today = todayOf(ctx);
    const sorted = [...loaded]
      .filter((item) => isArchiveKind(item.status.kind))
      .sort((left, right) => {
        const leftClosed = left.row.closedAt ?? 0;
        const rightClosed = right.row.closedAt ?? 0;
        if (leftClosed !== rightClosed) {
          return rightClosed - leftClosed;
        }
        return sortCards(toCard(ctx, left, today), toCard(ctx, right, today));
      });
    return { items: sorted.map((item) => toCard(ctx, item, today)) };
  }

  function cupolaSummary(row: CupolaRow, role: CupolaRole): CupolaSummary {
    const members = db
      .select({ id: cupolaMembers.id })
      .from(cupolaMembers)
      .where(and(eq(cupolaMembers.cupolaId, row.id), isNull(cupolaMembers.deletedAt)))
      .all();
    const projectCount = db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.cupolaId, row.id), isNull(projects.deletedAt)))
      .all();
    return {
      id: row.id,
      name: row.name,
      isPersonal: row.isPersonal,
      role,
      memberCount: members.length,
      projectCount: projectCount.length,
      revision: row.revision,
    };
  }

  /** Nota do detalhe (5.3): a página compartilhada, mesmo na lixeira. */
  function noteOf(project: ProjectRow, role: CupolaRole) {
    if (project.pageId === null) {
      return null;
    }
    const page = db.select().from(pages).where(eq(pages.id, project.pageId)).get();
    if (page === undefined) {
      return null;
    }
    return {
      pageId: page.id,
      title: page.title,
      deletedAt: page.deletedAt,
      myRole: role,
    };
  }

  /** O projeto com o status, os agregados, os marcos e a área do requester. */
  function loadProject(ctx: Ctx, project: ProjectRow): LoadedProject {
    const status = db
      .select()
      .from(projectStatuses)
      .where(and(eq(projectStatuses.id, project.statusId), isNull(projectStatuses.deletedAt)))
      .get();
    if (status === undefined) {
      throw new NotFoundError(MISSING_STATUS_MESSAGE);
    }
    return {
      row: project,
      status,
      aggregate: readAggregates(db, [project.id]).get(project.id) ?? EMPTY_AGGREGATE,
      milestoneCount: readMilestoneCounts(db, [project.id]).get(project.id) ?? 0,
      lifeAreaId: readMemberAreas(db, ctx.userId, [project.id]).get(project.id) ?? null,
    };
  }

  function detailOf(ctx: Ctx, project: ProjectRow, role: CupolaRole): ProjectDetail {
    const item = loadProject(ctx, project);
    const objectives = db
      .select()
      .from(projectMilestones)
      .where(and(eq(projectMilestones.projectId, project.id), isNull(projectMilestones.deletedAt)))
      .orderBy(asc(projectMilestones.day), asc(projectMilestones.id))
      .all();
    return {
      ...toCard(ctx, item, todayOf(ctx)),
      milestones: objectives.map(toMilestone),
      manualProgress: project.manualProgress,
      closedAt: project.closedAt,
      note: noteOf(project, role),
      pageId: project.pageId,
      remindEnabled: project.remindEnabled,
    };
  }

  function toMilestone(row: ProjectMilestoneRow): ProjectMilestone {
    return {
      id: row.id,
      projectId: row.projectId,
      title: row.title,
      day: row.day,
      revision: row.revision,
    };
  }

  function findMilestone(projectId: string, milestoneId: string): ProjectMilestoneRow {
    const row = db
      .select()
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
    return row;
  }

  function projectSnapshot(id: string) {
    const row = db.select().from(projects).where(eq(projects.id, id)).get();
    return row === undefined ? null : toJsonObject(row);
  }

  function countableTasks(projectId: string): number {
    const rows = db
      .select({ id: tasks.id })
      .from(tasks)
      .where(
        and(
          eq(tasks.projectId, projectId),
          isNull(tasks.deletedAt),
          isNull(tasks.parentId),
          ne(tasks.status, 'cancelled'),
          isNull(tasks.rrule),
        ),
      )
      .all();
    return rows.length;
  }

  /**
   * Confere a página que vai virar nota do projeto (2.2): pessoal **do requester**, sem
   * subpáginas, viva e sem outro projeto; a nota de cúpula é plana. Devolve a linha para a
   * escrita que solta `parent_id`.
   */
  function assertLinkablePage(ctx: Ctx, project: ProjectRow, pageId: string): PageRow {
    const page = db.select().from(pages).where(eq(pages.id, pageId)).get();
    if (page === undefined || page.userId !== ctx.userId) {
      throw new NotFoundError(MISSING_PAGE_MESSAGE);
    }
    if (page.deletedAt !== null) {
      throw new ConflictError(PAGE_TRASHED_MESSAGE);
    }
    if (page.cupolaId !== null && project.pageId !== page.id) {
      throw new ConflictError(
        page.cupolaId === project.cupolaId ? PAGE_LINKED_MESSAGE : PAGE_CUPOLA_MESSAGE,
      );
    }
    const linked = db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.pageId, pageId), isNull(projects.deletedAt)))
      .get();
    if (linked !== undefined && linked.id !== project.id) {
      throw new ConflictError(PAGE_LINKED_MESSAGE);
    }
    const child = db
      .select({ id: pages.id })
      .from(pages)
      .where(and(eq(pages.parentId, pageId), isNull(pages.deletedAt)))
      .get();
    if (child !== undefined) {
      throw new ConflictError(PAGE_CHILDREN_MESSAGE);
    }
    return page;
  }

  /** Converte a página em nota da cúpula e solta a árvore pessoal (2.2). */
  function attachNote(ctx: Ctx, project: ProjectRow, page: PageRow): void {
    // `pages` não tem coluna `revision` (a revisão otimista da fase 1 é do conteúdo): o
    // vínculo mexe em `cupola_id` e `parent_id`, e o retrato guarda a linha inteira.
    db.update(pages)
      .set({
        cupolaId: project.cupolaId,
        parentId: null,
        ...touch(ctx.now()),
      })
      .where(eq(pages.id, page.id))
      .run();
    // O `[[ ]]` pendente de outro membro resolve quando a nota entra na cúpula (4.5), não só
    // no rename ou na próxima gravação da origem.
    resolvePendingLinks({ db }, ctx, {
      id: page.id,
      title: page.title,
      titleKey: page.titleKey,
    });
  }

  /** Devolve a nota ao estado pessoal do dono dos dados, sem apagar nada (2.2). */
  function detachNote(ctx: Ctx, pageId: string): void {
    const page = db.select().from(pages).where(eq(pages.id, pageId)).get();
    if (page === undefined) {
      return;
    }
    db.update(pages)
      .set({ cupolaId: null, parentId: null, ...touch(ctx.now()) })
      .where(eq(pages.id, pageId))
      .run();
  }

  function assertOwnArea(ctx: Ctx, lifeAreaId: string): void {
    const area = db
      .select({ id: lifeAreas.id })
      .from(lifeAreas)
      .where(
        and(
          eq(lifeAreas.id, lifeAreaId),
          eq(lifeAreas.userId, ctx.userId),
          isNull(lifeAreas.deletedAt),
        ),
      )
      .get();
    if (area === undefined) {
      throw new NotFoundError(MISSING_AREA_MESSAGE);
    }
  }

  function writeArea(ctx: Ctx, projectId: string, lifeAreaId: string | null): void {
    const existing = db
      .select()
      .from(projectMemberAreas)
      .where(
        and(
          eq(projectMemberAreas.projectId, projectId),
          eq(projectMemberAreas.userId, ctx.userId),
          isNull(projectMemberAreas.deletedAt),
        ),
      )
      .get();
    if (lifeAreaId === null) {
      if (existing !== undefined) {
        db.update(projectMemberAreas)
          .set(softDelete(ctx.now()))
          .where(eq(projectMemberAreas.id, existing.id))
          .run();
      }
      return;
    }
    if (existing === undefined) {
      db.insert(projectMemberAreas)
        .values({
          id: newId(),
          userId: ctx.userId,
          projectId,
          lifeAreaId,
          createdAt: ctx.now(),
          updatedAt: ctx.now(),
        })
        .run();
      return;
    }
    db.update(projectMemberAreas)
      .set({ lifeAreaId, revision: existing.revision + 1, ...touch(ctx.now()) })
      .where(eq(projectMemberAreas.id, existing.id))
      .run();
  }

  return {
    board(ctx, cupolaId, filters = {}) {
      const { row: cupola, role } = requireCupola(ctx, cupolaId, 'viewer');
      const { statuses, loaded } = loadProjectRows(ctx, cupola.id);
      const filtered = applyFilters(ctx, loaded, filters);
      const today = todayOf(ctx);
      const groups = statuses
        .filter((status) => !isArchiveKind(status.kind))
        .map((status) => ({
          status: toProjectStatus(status),
          projects: filtered
            .filter((item) => item.status.id === status.id)
            .map((item) => toCard(ctx, item, today))
            .sort(sortCards),
        }));
      return {
        cupola: cupolaSummary(cupola, role),
        statuses: groups,
        // A contagem do arquivo não depende dos filtros do quadro: o front sempre mostra
        // "arquivo (n)" na mesma tela.
        archiveCount: loaded.filter((item) => isArchiveKind(item.status.kind)).length,
      };
    },

    list(ctx, cupolaId, filters = {}) {
      const { row: cupola } = requireCupola(ctx, cupolaId, 'viewer');
      const { loaded } = loadProjectRows(ctx, cupola.id);
      return listOf(ctx, applyFilters(ctx, loaded, filters));
    },

    archive(ctx, cupolaId, filters = {}) {
      const { row: cupola } = requireCupola(ctx, cupolaId, 'viewer');
      const { loaded } = loadProjectRows(ctx, cupola.id);
      return archiveOf(ctx, applyFilters(ctx, loaded, filters));
    },

    get(ctx, id) {
      const { row, role } = resolveAccess(ctx, id, 'viewer');
      return detailOf(ctx, row, role);
    },

    create(ctx, input) {
      const { row: cupola, role } = requireCupola(ctx, input.cupolaId, 'editor');
      const available = liveStatuses(db, cupola.id);
      let status: ProjectStatusRow | undefined;
      if (input.statusId === undefined) {
        const fallback = defaultStatusFor(available);
        status =
          fallback === null
            ? undefined
            : available.find((candidate) => candidate.id === fallback.id);
        if (status === undefined) {
          throw new ConflictError(NO_STATUS_MESSAGE);
        }
      } else {
        status = findStatus(cupola.id, input.statusId);
      }
      const name = assertProjectName(input.name);
      const description = assertDescription(input.description ?? null);
      const startDay = input.startDay ?? null;
      const dueDay = input.dueDay ?? null;
      assertDayPair(startDay, dueDay);
      if (input.lifeAreaId !== undefined && input.lifeAreaId !== null) {
        assertOwnArea(ctx, input.lifeAreaId);
      }
      const id = newId();
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'project', entityId: id, summary: 'Projeto criado' },
        () => {
          assertBelowLimit(db, projects, ctx.userId, LIMITS.projects, TOO_MANY_PROJECTS_MESSAGE);
          const inCupola = db
            .select({ id: projects.id })
            .from(projects)
            .where(and(eq(projects.cupolaId, cupola.id), isNull(projects.deletedAt)))
            .all();
          if (inCupola.length >= LIMITS.projectsPerCupola) {
            throw new ConflictError(TOO_MANY_IN_CUPOLA_MESSAGE);
          }
          const now = ctx.now();
          db.insert(projects)
            .values({
              id,
              userId: ctx.userId,
              cupolaId: cupola.id,
              statusId: status.id,
              name,
              description,
              icon: input.icon ?? null,
              palette: input.palette ?? 'blue',
              priority: input.priority ?? 'none',
              startDay,
              dueDay,
              remindEnabled: input.remindEnabled ?? true,
              manualProgress: input.manualProgress ?? null,
              closedAt: closedAtFor(status.kind, now, null),
              revision: 1,
              createdAt: now,
              updatedAt: now,
            })
            .run();
          const created = requireProjectRow(id);
          if (input.pageId !== undefined && input.pageId !== null) {
            const page = assertLinkablePage(ctx, created, input.pageId);
            db.update(projects)
              .set({ pageId: page.id, ...touch(now) })
              .where(eq(projects.id, id))
              .run();
            // A ligação da nota entra na mesma transação e sob a atividade de criação do
            // projeto: não há entrada própria de `project_note` no instante do create.
            attachNote(ctx, created, page);
          }
          if (input.lifeAreaId !== undefined && input.lifeAreaId !== null) {
            writeArea(ctx, id, input.lifeAreaId);
          }
          return detailOf(ctx, requireProjectRow(id), role);
        },
      );
    },

    update(ctx, id, baseRevision, patch) {
      const { row, role } = resolveAccess(ctx, id, 'editor');
      if (Object.keys(patch).length === 0) {
        throw new ValidationError('Informe ao menos um campo.');
      }
      if (row.revision !== baseRevision) {
        throw new ConflictError(CONFLICT_MESSAGE, {
          currentRevision: row.revision,
          updatedAt: row.updatedAt,
        });
      }
      const startDay = patch.startDay === undefined ? row.startDay : patch.startDay;
      const dueDay = patch.dueDay === undefined ? row.dueDay : patch.dueDay;
      assertDayPair(startDay, dueDay);
      const nextStatus =
        patch.statusId === undefined ? null : findStatus(row.cupolaId, patch.statusId);
      if (patch.manualProgress !== undefined && patch.manualProgress !== null) {
        if (countableTasks(id) > 0) {
          throw new ValidationError(MANUAL_WITH_TASKS_MESSAGE);
        }
      }
      const noteChanging = patch.pageId !== undefined && patch.pageId !== row.pageId;
      let newPage: PageRow | undefined;
      if (noteChanging && typeof patch.pageId === 'string') {
        newPage = assertLinkablePage(ctx, row, patch.pageId);
      }
      const now = ctx.now();
      // Entrar em `done`/`cancelled`, desligar o sino ou mudar o prazo tira o aviso velho;
      // o horizonte recria o que ainda vale (4.7 e I5).
      const closing =
        nextStatus !== null && (nextStatus.kind === 'done' || nextStatus.kind === 'cancelled');
      const remindOff = patch.remindEnabled === false && row.remindEnabled;
      const dueChanged = patch.dueDay !== undefined && patch.dueDay !== row.dueDay;
      const values = {
        name: patch.name === undefined ? row.name : assertProjectName(patch.name),
        description:
          patch.description === undefined ? row.description : assertDescription(patch.description),
        icon: patch.icon === undefined ? row.icon : patch.icon,
        palette: patch.palette ?? row.palette,
        priority: patch.priority ?? row.priority,
        statusId: nextStatus?.id ?? row.statusId,
        startDay,
        dueDay,
        pageId: noteChanging ? (newPage?.id ?? null) : row.pageId,
        remindEnabled: patch.remindEnabled ?? row.remindEnabled,
        manualProgress:
          patch.manualProgress === undefined ? row.manualProgress : patch.manualProgress,
        closedAt:
          nextStatus === null ? row.closedAt : closedAtFor(nextStatus.kind, now, row.closedAt),
        revision: row.revision + 1,
      };
      const spec = noteChanging
        ? {
            action: 'update' as const,
            entityType: PROJECT_NOTE_TYPE,
            entityId: id,
            summary: 'Nota do projeto alterada',
            snapshot: () =>
              projectNoteState(db, ctx.userId, id, newPage === undefined ? [] : [newPage.id]),
          }
        : {
            action: 'update' as const,
            entityType: 'project',
            entityId: id,
            summary: 'Projeto alterado',
            snapshot: () => projectSnapshot(id),
          };
      return core.mutate(ctx, spec, () => {
        if (closing || remindOff || dueChanged) {
          clearProjectReminders(id);
        }
        if (noteChanging && newPage === undefined && row.pageId !== null) {
          detachNote(ctx, row.pageId);
        }
        try {
          db.update(projects)
            .set({ ...values, ...touch(now) })
            .where(eq(projects.id, id))
            .run();
        } catch (error) {
          if (isUniqueViolation(error)) {
            throw new ConflictError(PAGE_LINKED_MESSAGE);
          }
          throw error;
        }
        if (newPage !== undefined) {
          attachNote(ctx, requireProjectRow(id), newPage);
        }
        const updated = requireProjectRow(id);
        // O retrato explícito pula a sincronização automática; o índice é do dono dos dados.
        core.syncSearch(updated.userId, 'project', id, toJsonObject(updated));
        return detailOf(ctx, updated, role);
      });
    },

    setArea(ctx, id, lifeAreaId) {
      const { role } = resolveAccess(ctx, id, 'viewer');
      if (lifeAreaId !== null) {
        assertOwnArea(ctx, lifeAreaId);
      }
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: PROJECT_AREA_TYPE,
          entityId: id,
          summary: 'Área do projeto alterada',
          snapshot: () => projectAreaUndo.snapshot(db, ctx.userId, id),
        },
        () => {
          writeArea(ctx, id, lifeAreaId);
        },
      );
      return detailOf(ctx, requireProjectRow(id), role);
    },

    remove(ctx, id) {
      const { row } = resolveAccess(ctx, id, 'owner');
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: PROJECT_DELETE_TYPE,
          entityId: id,
          summary: 'Projeto excluído',
          snapshot: () => projectDeleteUndo.snapshot(db, ctx.userId, id),
        },
        () => {
          const now = ctx.now();
          // Os avisos do prazo e de cada marco saem antes de os marcos sumirem (I5).
          clearProjectReminders(id);
          // Tarefas não são apagadas: voltam para "Avulsas" (projeto e marco nulos), 2.2.
          const linked = db
            .select()
            .from(tasks)
            .where(and(eq(tasks.projectId, id), isNull(tasks.deletedAt)))
            .all();
          for (const task of linked) {
            db.update(tasks)
              .set({
                projectId: null,
                milestoneId: null,
                revision: task.revision + 1,
                ...touch(now),
              })
              .where(eq(tasks.id, task.id))
              .run();
          }
          db.update(projectMilestones)
            .set(softDelete(now))
            .where(and(eq(projectMilestones.projectId, id), isNull(projectMilestones.deletedAt)))
            .run();
          db.update(projectMemberAreas)
            .set(softDelete(now))
            .where(and(eq(projectMemberAreas.projectId, id), isNull(projectMemberAreas.deletedAt)))
            .run();
          if (row.pageId !== null) {
            detachNote(ctx, row.pageId);
          }
          db.update(projects).set(softDelete(now)).where(eq(projects.id, id)).run();
        },
      );
    },

    overview(ctx) {
      const memberships = db
        .select({ cupola: cupolas, role: cupolaMembers.role })
        .from(cupolas)
        .innerJoin(
          cupolaMembers,
          and(
            eq(cupolaMembers.cupolaId, cupolas.id),
            eq(cupolaMembers.userId, ctx.userId),
            isNull(cupolaMembers.deletedAt),
          ),
        )
        .where(isNull(cupolas.deletedAt))
        .all();
      const loaded: LoadedProject[] = [];
      for (const membership of memberships) {
        loaded.push(...loadProjectRows(ctx, membership.cupola.id).loaded);
      }
      const today = todayOf(ctx);
      const limitDay = addDays(today, PROJECT_OVERVIEW_DAYS);
      const active = loaded
        .filter((item) => item.status.kind === 'active')
        .sort((left, right) => sortCards(toCard(ctx, left, today), toCard(ctx, right, today)))
        .slice(0, PROJECT_OVERVIEW_ACTIVE)
        .map((item) => toCard(ctx, item, today));

      const upcoming: ProjectOverview['upcoming'] = [];
      for (const item of loaded) {
        if (item.status.kind === 'cancelled') {
          continue;
        }
        const { row } = item;
        if (row.dueDay !== null && row.dueDay >= today && row.dueDay <= limitDay) {
          upcoming.push({
            projectId: row.id,
            projectName: row.name,
            palette: row.palette,
            kind: 'deadline',
            title: row.name,
            day: row.dueDay,
            milestoneId: null,
          });
        }
        const milestones = db
          .select()
          .from(projectMilestones)
          .where(
            and(
              eq(projectMilestones.projectId, row.id),
              isNull(projectMilestones.deletedAt),
              gte(projectMilestones.day, today),
              lte(projectMilestones.day, limitDay),
            ),
          )
          .all();
        for (const milestone of milestones) {
          upcoming.push({
            projectId: row.id,
            projectName: row.name,
            palette: row.palette,
            kind: 'milestone',
            title: milestone.title,
            day: milestone.day,
            milestoneId: milestone.id,
          });
        }
      }
      upcoming.sort((left, right) => {
        if (left.day !== right.day) {
          return left.day < right.day ? -1 : 1;
        }
        const byProject = left.projectName.localeCompare(right.projectName, 'pt-BR');
        if (byProject !== 0) {
          return byProject;
        }
        return (left.milestoneId ?? '').localeCompare(right.milestoneId ?? '');
      });
      return {
        active,
        upcoming: upcoming.slice(0, LIMITS.projectMilestones + LIMITS.projects),
      };
    },

    tasks(ctx, id) {
      resolveAccess(ctx, id, 'viewer');
      const milestones = db
        .select()
        .from(projectMilestones)
        .where(and(eq(projectMilestones.projectId, id), isNull(projectMilestones.deletedAt)))
        .orderBy(asc(projectMilestones.day), asc(projectMilestones.id))
        .all();
      const rows = db
        .select()
        .from(tasks)
        .where(and(eq(tasks.projectId, id), isNull(tasks.deletedAt), isNull(tasks.parentId)))
        .orderBy(asc(tasks.position), asc(tasks.id))
        .all();
      const summaryOf = (row: TaskRow) => ({ ...toTaskSummary(row), milestoneId: row.milestoneId });
      const groups: ProjectTaskGroup[] = milestones.map((milestone) => ({
        milestone: toMilestone(milestone),
        tasks: rows.filter((row) => row.milestoneId === milestone.id).map(summaryOf),
      }));
      groups.push({
        milestone: null,
        tasks: rows.filter((row) => row.milestoneId === null).map(summaryOf),
      });
      return { groups };
    },

    allTasks(ctx, query) {
      const cupolaIds =
        query.cupolaId === undefined
          ? accessibleCupolaIds(ctx)
          : [requireCupola(ctx, query.cupolaId, 'viewer').row.id];
      if (query.projectId !== undefined) {
        // Id de projeto fora do acesso responde 404 antes de qualquer consulta (6.2).
        resolveAccess(ctx, query.projectId, 'viewer');
      }
      const today = todayOf(ctx);
      const weekEnd = addDays(today, 7);
      const monthEnd = addDays(today, PROJECT_OVERVIEW_DAYS);
      const dueCondition =
        query.due === undefined
          ? undefined
          : // Prazo, tipo e área são do projeto: Avulsas (sem projeto) ficam fora do filtro.
            and(
              isNotNull(tasks.projectId),
              query.due === 'none' ? isNull(projects.dueDay) : undefined,
              query.due === 'overdue'
                ? and(
                    isNotNull(projects.dueDay),
                    lt(projects.dueDay, today),
                    notInArray(projectStatuses.kind, ['done', 'cancelled']),
                  )
                : undefined,
              query.due === 'week'
                ? and(
                    isNotNull(projects.dueDay),
                    gte(projects.dueDay, today),
                    lte(projects.dueDay, weekEnd),
                  )
                : undefined,
              query.due === 'month'
                ? and(
                    isNotNull(projects.dueDay),
                    gte(projects.dueDay, today),
                    lte(projects.dueDay, monthEnd),
                  )
                : undefined,
            );
      const cursor = query.cursor === undefined ? undefined : decodeTaskViewCursor(query.cursor);
      const rank = avulsasRank();
      const groupKey = projectGroupKey();
      const visible = cupolaIds.length === 0 ? sql`1 = 0` : inArray(projects.cupolaId, cupolaIds);

      const rows = db
        .select({ task: tasks, projectName: projects.name, projectPalette: projects.palette })
        .from(tasks)
        .leftJoin(projects, and(eq(projects.id, tasks.projectId), isNull(projects.deletedAt)))
        .leftJoin(
          projectStatuses,
          and(eq(projectStatuses.id, projects.statusId), isNull(projectStatuses.deletedAt)),
        )
        .leftJoin(
          projectMemberAreas,
          and(
            eq(projectMemberAreas.projectId, tasks.projectId),
            eq(projectMemberAreas.userId, ctx.userId),
            isNull(projectMemberAreas.deletedAt),
          ),
        )
        .where(
          and(
            isNull(tasks.deletedAt),
            isNull(tasks.parentId),
            or(
              // `cupolaId` restringe à cúpula; Avulsas não tem cúpula e fica fora (5.3).
              query.cupolaId === undefined
                ? and(isNull(tasks.projectId), eq(tasks.userId, ctx.userId))
                : undefined,
              and(isNotNull(tasks.projectId), visible),
            ),
            query.projectId === undefined ? undefined : eq(tasks.projectId, query.projectId),
            query.statusKind === undefined ? undefined : eq(projectStatuses.kind, query.statusKind),
            query.areaId === undefined
              ? undefined
              : eq(projectMemberAreas.lifeAreaId, query.areaId),
            dueCondition,
            cursor === undefined
              ? undefined
              : sql`(
                  ${rank} > ${cursor.avulsas}
                  or (${rank} = ${cursor.avulsas} and ${groupKey} > ${cursor.projectId})
                  or (${rank} = ${cursor.avulsas} and ${groupKey} = ${cursor.projectId}
                    and ${tasks.position} > ${cursor.position})
                  or (${rank} = ${cursor.avulsas} and ${groupKey} = ${cursor.projectId}
                    and ${tasks.position} = ${cursor.position} and ${tasks.id} > ${cursor.id})
                )`,
          ),
        )
        .orderBy(asc(rank), asc(groupKey), asc(tasks.position), asc(tasks.id))
        .limit(query.limit + 1)
        .all();

      const pageRows = rows.slice(0, query.limit);
      const last = pageRows.at(-1);
      return {
        items: pageRows.map((row) => ({
          ...toTaskSummary(row.task),
          projectName: row.projectName ?? null,
          projectPalette: row.projectPalette ?? null,
        })),
        nextCursor:
          rows.length > query.limit && last !== undefined
            ? encodeTaskViewCursor({
                avulsas: last.task.projectId === null ? 1 : 0,
                projectId: last.task.projectId ?? '',
                position: last.task.position,
                id: last.task.id,
              })
            : null,
      };
    },

    agenda(ctx, id, range) {
      const { row: project } = resolveAccess(ctx, id, 'viewer');
      const bounds = agendaRangeBounds(range.from, range.to);
      if (!bounds.ok) {
        throw new ValidationError(agendaRangeErrorMessage(bounds.reason));
      }
      const timeZone = userTimeZone(db, ctx.userId);
      const boundsOf = createDayBounds(timeZone);
      const { from, to } = bounds;
      const status = findStatus(project.cupolaId, project.statusId);
      const items: AgendaOccurrence[] = [];

      if (status.kind !== 'cancelled' && project.dueDay !== null) {
        const { start, end } = boundsOf(project.dueDay);
        if (start < to && end > from) {
          items.push({
            kind: 'project',
            id: project.id,
            occurrenceAt: start,
            title: project.name,
            start,
            end,
            allDay: true,
            timeZone,
            palette: project.palette,
            icon: 'folder-kanban',
            sourceId: null,
            navigable: true,
            meta: {
              projectId: project.id,
              projectName: project.name,
              projectItem: 'deadline',
            },
          });
        }
      }

      if (status.kind !== 'cancelled') {
        const milestones = db
          .select()
          .from(projectMilestones)
          .where(
            and(eq(projectMilestones.projectId, project.id), isNull(projectMilestones.deletedAt)),
          )
          .orderBy(asc(projectMilestones.day), asc(projectMilestones.id))
          .all();
        for (const milestone of milestones) {
          const { start, end } = boundsOf(milestone.day);
          if (start >= to || end <= from) {
            continue;
          }
          items.push({
            kind: 'project',
            id: milestone.id,
            occurrenceAt: start,
            title: `${project.name} · ${milestone.title}`,
            start,
            end,
            allDay: true,
            timeZone,
            palette: project.palette,
            icon: 'folder-kanban',
            sourceId: null,
            navigable: true,
            meta: {
              projectId: project.id,
              projectName: project.name,
              milestoneId: milestone.id,
              projectItem: 'milestone',
            },
          });
        }
      }

      const firstDay = formatDay(from, timeZone);
      const lastDay = formatDay(to - 1, timeZone);
      const taskRows = db
        .select()
        .from(tasks)
        .where(
          and(
            eq(tasks.projectId, project.id),
            isNull(tasks.deletedAt),
            isNull(tasks.parentId),
            ne(tasks.status, 'cancelled'),
          ),
        )
        .orderBy(asc(tasks.position), asc(tasks.id))
        .all();
      const taskIds: string[] = [];
      for (const row of taskRows) {
        taskIds.push(row.id);
        const occurrence = taskOccurrence(
          row,
          project,
          timeZone,
          from,
          to,
          firstDay,
          lastDay,
          boundsOf,
        );
        if (occurrence !== null) {
          items.push(occurrence);
        }
      }

      if (taskIds.length > 0) {
        const blockRows = db
          .select()
          .from(events)
          .where(
            and(
              inArray(events.taskId, taskIds),
              isNull(events.deletedAt),
              lt(events.startAt, to),
              gte(events.endAt, from),
            ),
          )
          .all();
        const palettes = new Map(
          db
            .select({ id: calendars.id, palette: calendars.palette })
            .from(calendars)
            .all()
            .map((row) => [row.id, row.palette]),
        );
        for (const block of blockRows) {
          items.push({
            kind: 'event',
            id: block.id,
            occurrenceAt: block.startAt,
            title: block.title,
            start: block.startAt,
            end: block.endAt,
            allDay: block.allDay,
            timeZone: block.timeZone,
            palette: palettes.get(block.calendarId) ?? project.palette,
            icon: 'calendar-days',
            sourceId: block.calendarId,
            navigable: true,
            meta: {
              eventId: block.id,
              calendarId: block.calendarId,
              taskId: block.taskId ?? undefined,
              origin: block.origin,
              ...(block.pageId === null ? {} : { pageId: block.pageId }),
            },
          });
        }
      }

      items.sort(compareAgendaOccurrences);
      return { items: items.slice(0, AGENDA_LIMITS.items) };
    },

    addMilestone(ctx, projectId, input) {
      resolveAccess(ctx, projectId, 'editor');
      const title = assertMilestoneTitle(input.title);
      parseDay(input.day);
      const id = newId();
      return core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'project_milestone',
          entityId: id,
          summary: 'Marco criado',
          snapshot: () => {
            const row = db
              .select()
              .from(projectMilestones)
              .where(eq(projectMilestones.id, id))
              .get();
            return row === undefined ? null : toJsonObject(row);
          },
        },
        () => {
          const count = db
            .select({ id: projectMilestones.id })
            .from(projectMilestones)
            .where(
              and(eq(projectMilestones.projectId, projectId), isNull(projectMilestones.deletedAt)),
            )
            .all();
          if (count.length >= LIMITS.projectMilestones) {
            throw new ConflictError(TOO_MANY_MILESTONES_MESSAGE);
          }
          db.insert(projectMilestones)
            .values({
              id,
              userId: ctx.userId,
              projectId,
              title,
              day: input.day,
              createdAt: ctx.now(),
              updatedAt: ctx.now(),
            })
            .run();
          return toMilestone(findMilestone(projectId, id));
        },
      );
    },

    updateMilestone(ctx, projectId, milestoneId, baseRevision, patch) {
      resolveAccess(ctx, projectId, 'editor');
      const row = findMilestone(projectId, milestoneId);
      if (row.revision !== baseRevision) {
        throw new ConflictError(MILESTONE_CONFLICT_MESSAGE, {
          currentRevision: row.revision,
          updatedAt: row.updatedAt,
        });
      }
      const title = patch.title === undefined ? row.title : assertMilestoneTitle(patch.title);
      const day = patch.day ?? row.day;
      parseDay(day);
      if (patch.title === undefined && patch.day === undefined) {
        throw new ValidationError('Informe ao menos um campo.');
      }
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'project_milestone',
          entityId: milestoneId,
          summary: 'Marco alterado',
          snapshot: () => {
            const current = db
              .select()
              .from(projectMilestones)
              .where(eq(projectMilestones.id, milestoneId))
              .get();
            return current === undefined ? null : toJsonObject(current);
          },
        },
        () => {
          // Editar nome/data do marco invalida o aviso antigo; o horizonte recria (4.7).
          reminders.clearPendingForItemEverywhere('project_milestone', milestoneId);
          db.update(projectMilestones)
            .set({ title, day, revision: row.revision + 1, ...touch(ctx.now()) })
            .where(eq(projectMilestones.id, milestoneId))
            .run();
          return toMilestone(findMilestone(projectId, milestoneId));
        },
      );
    },

    removeMilestone(ctx, projectId, milestoneId) {
      resolveAccess(ctx, projectId, 'editor');
      findMilestone(projectId, milestoneId);
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: PROJECT_MILESTONE_DELETE_TYPE,
          entityId: milestoneId,
          summary: 'Marco excluído',
          snapshot: () => projectMilestoneDeleteUndo.snapshot(db, ctx.userId, milestoneId),
        },
        () => {
          const now = ctx.now();
          // O aviso do marco sai junto com ele; a tarefa só perde o vínculo (I5).
          reminders.clearPendingForItemEverywhere('project_milestone', milestoneId);
          // Apagar o marco não apaga tarefa: elas voltam para "Sem marco" (2.6).
          const linked = db
            .select()
            .from(tasks)
            .where(and(eq(tasks.milestoneId, milestoneId), isNull(tasks.deletedAt)))
            .all();
          for (const task of linked) {
            db.update(tasks)
              .set({ milestoneId: null, revision: task.revision + 1, ...touch(now) })
              .where(eq(tasks.id, task.id))
              .run();
          }
          db.update(projectMilestones)
            .set(softDelete(now))
            .where(eq(projectMilestones.id, milestoneId))
            .run();
        },
      );
    },

    progress(ctx, id) {
      const { row } = resolveAccess(ctx, id, 'viewer');
      const rows = db
        .select()
        .from(tasks)
        .where(and(eq(tasks.projectId, id), isNull(tasks.deletedAt), isNull(tasks.parentId)))
        .all();
      return projectProgress(rows, row.manualProgress);
    },
  };

  function assertMilestoneTitle(title: string): string {
    const trimmed = title.trim();
    if (trimmed.length === 0 || trimmed.length > LIMITS.projectName || /\p{Cc}/u.test(trimmed)) {
      throw new ValidationError(MILESTONE_TITLE_MESSAGE);
    }
    return trimmed;
  }
}

/** Ocorrência da tarefa com a cor e o nome do projeto (2.7), ou nulo fora da janela. */
function taskOccurrence(
  row: TaskRow,
  project: ProjectRow,
  timeZone: string,
  from: number,
  to: number,
  firstDay: string,
  lastDay: string,
  boundsOf: (day: string) => DayBounds,
): AgendaOccurrence | null {
  const minute = 60_000;
  let start: number;
  let end: number;
  let allDay: boolean;
  if (row.dueAt !== null) {
    if (row.dueAt < from || row.dueAt >= to) {
      return null;
    }
    start = row.dueAt;
    end = start + (row.estimateMinutes ?? 30) * minute;
    allDay = false;
  } else if (row.dueDate !== null) {
    if (row.dueDate < firstDay || row.dueDate > lastDay) {
      return null;
    }
    const bounds = boundsOf(row.dueDate);
    start = bounds.start;
    end = bounds.end;
    allDay = true;
  } else {
    return null;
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
    palette: project.palette,
    icon: 'square-check',
    sourceId: null,
    navigable: true,
    meta: {
      status: row.status === 'done' ? 'done' : 'open',
      priority: row.priority,
      taskId: row.id,
      projectId: project.id,
      projectName: project.name,
      projectPalette: project.palette,
      ...(row.pageId === null ? {} : { pageId: row.pageId }),
    },
  };
}
