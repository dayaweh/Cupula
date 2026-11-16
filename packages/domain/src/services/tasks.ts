import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type {
  TaskCompleteInput,
  TaskCompleteResult,
  TaskCreateInput,
  TaskDetail,
  TaskFromChecklistInput,
  TaskLinkPageInput,
  TaskList,
  TaskListQuery,
  TaskMoveInput,
  TaskPriority,
  TaskSummary,
  TaskToday,
  TaskUpdateInput,
  TaskView,
} from '@cupula/contracts';
import {
  lifeAreas,
  newId,
  pageContents,
  pages,
  scoped,
  softDelete,
  taggings,
  TASK_UNDATED_DUE_KEY,
  tasks,
  taskCompletions,
  touch,
} from '@cupula/db';
import type { CupulaDatabase, JsonObject, Task as TaskRow } from '@cupula/db';
import { addDays, dayStartMs, formatDay, parseDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { assertBelowLimit, toJsonObject } from '../registry.ts';
import type { UndoHandler } from '../registry.ts';
import { defaultRecurrenceLimits, nextAfter, parseAndCanonicalize } from '../recurrence.ts';
import type { Occurrence, SeriesInput } from '../recurrence.ts';
import { createRemindersService } from './reminders.ts';
import { userTimeZone } from './settings.ts';
import { createTagsService } from './tags.ts';

/**
 * `TasksService` (contrato da fase 2, seções 2.4, 2.8, 2.9, 2.13, 4.4 e 6.4).
 *
 * Decisões que valem para o arquivo inteiro:
 *
 * - Tarefa é tabela própria, com recorrência **rolante**: concluir grava uma linha em
 *   `task_completions` e, se houver `rrule`, a data anda para a próxima ocorrência a partir
 *   de agora, mantendo o status aberto. Sem `rrule`, concluir fecha a tarefa (2.4).
 * - Toda escrita confere `baseRevision` e incrementa `revision` (2.8). `PUT /tasks/:id/page`
 *   é a única sem revisão na entrada, porque o contrato da 5.3 não a pede; ela ainda assim
 *   incrementa, e o detalhe devolvido traz a revisão nova.
 * - Toda escrita passa por `Core.mutate`, com o retrato genérico da linha (2.9). A exceção é
 *   `move`: reordenar mexe na posição dos irmãos, então usa o manipulador `task_move`, com o
 *   mesmo desenho de `page_move` (retrato da ordem inteira, não só da tarefa movida).
 * - As quatro listas de pendência (Hoje, Próximos, Atrasadas, Sem data) excluem subtarefas e
 *   tarefas que não estão abertas. `all` mostra todas as tarefas vivas, com qualquer status, e
 *   também deixa as subtarefas fora porque elas se leem pelo `parentId` (o detalhe do pai já as
 *   devolve). Assim nenhuma tarefa aparece duas vezes na mesma lista.
 * - "Hoje", "atrasada" e "próxima" são calculados no fuso do usuário (`users.timezone`), com
 *   `calendar-time.ts`; `due_date` é o dia inteiro e `due_at` é o instante com hora.
 */

/** Teto de tarefas vivas por usuário (seção 6.4). */
const MAX_TASKS_PER_USER = LIMITS.tasks;

/** Teto de subtarefas por tarefa (seção 6.4). */
const MAX_SUBTASKS = LIMITS.subtasksPerTask;

/** Chave de ordenação das tarefas sem data: ficam no fim de `all` e de `no_date`. */
const UNDATED_DUE_KEY = TASK_UNDATED_DUE_KEY;

/** Teto de cada bloco de `GET /tasks/today` (5.3). */
const TODAY_BLOCK_LIMIT = 50;

const MISSING_MESSAGE = 'Tarefa não encontrada.';
const PAGE_MESSAGE = 'Nota não encontrada.';
const LIFE_AREA_MESSAGE = 'Área da vida não encontrada.';
const SUBTASK_DEPTH_MESSAGE = 'Uma subtarefa não pode ter subtarefas.';

/** Tipo de atividade da reordenação, sem tabela própria (padrão de `page_move`, 2.9). */
export const TASK_MOVE_TYPE = 'task_move';

/** Duração fictícia de uma ocorrência com hora: `nextAfter` só usa o início. */
const MINUTE_MS = 60_000;

/* ------------------------------------------------------------------------------------------------
 * Utilidades de leitura
 * ---------------------------------------------------------------------------------------------- */

function taskRowById(db: CupulaDatabase, userId: string, id: string): TaskRow | undefined {
  return db
    .select()
    .from(tasks)
    .where(and(eq(tasks.userId, userId), eq(tasks.id, id)))
    .get();
}

/** Irmãos vivos em ordem de `position`; o id desempata posições repetidas. */
function siblingRows(
  db: CupulaDatabase,
  userId: string,
  parentId: string | null,
  excludeId?: string,
): TaskRow[] {
  return db
    .select()
    .from(tasks)
    .where(
      and(
        scoped(tasks, userId),
        parentId === null ? isNull(tasks.parentId) : eq(tasks.parentId, parentId),
        excludeId === undefined ? undefined : ne(tasks.id, excludeId),
      ),
    )
    .orderBy(asc(tasks.position), asc(tasks.id))
    .all();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Mapeador único de tarefa para o resumo do contrato (REV-2-19): a lista de tarefas e o
 * painel "itens desta nota" (`pages.ts`) usam este, então um campo novo no `TaskSummary`
 * não exige duas edições.
 */
export function toTaskSummary(row: TaskRow): TaskSummary {
  return {
    id: row.id,
    title: row.title,
    dueAt: row.dueAt,
    dueDate: row.dueDate,
    priority: row.priority,
    status: row.status,
    completedAt: row.completedAt,
    rrule: row.rrule,
    estimateMinutes: row.estimateMinutes,
    parentId: row.parentId,
    position: row.position,
    pageId: row.pageId,
    lifeAreaId: row.lifeAreaId,
    projectId: row.projectId,
    revision: row.revision,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function priorityWeight(priority: TaskPriority): number {
  switch (priority) {
    case 'high':
      return 3;
    case 'medium':
      return 2;
    case 'low':
      return 1;
    case 'none':
      return 0;
  }
}

/**
 * Chave de ordenação: `due_at`, ou a meia-noite UTC do `due_date` (que é só ordem, não
 * conversão de fuso — a comparação com o dia local é feita em coluna separada), ou o
 * sentinela das tarefas sem data.
 *
 * O valor vai para a coluna `due_key` na escrita (REV-2-05): a lista ordena e pagina por
 * coluna simples, coberta pelo índice `tasks_order_idx`, sem B-tree temporária.
 */
function dueKeyOf(dueAt: number | null, dueDate: string | null): number {
  if (dueAt !== null) {
    return dueAt;
  }
  if (dueDate !== null) {
    const day = parseDay(dueDate);
    return Date.UTC(day.year, day.month - 1, day.date);
  }
  return UNDATED_DUE_KEY;
}

/* ------------------------------------------------------------------------------------------------
 * Cursor próprio (due, prioridade, position, id)
 * ---------------------------------------------------------------------------------------------- */

/**
 * Cursor da lista. A ordem é `(due, prioridade desc, position, id)`, então a chave tem quatro
 * campos. `core.encodeCursor` só carrega um número e um id; aqui a paginação é da tarefa, e
 * compor a chave inteira evita página repetida ou saltada quando duas tarefas têm o mesmo dia.
 */
interface TaskCursor {
  readonly due: number;
  readonly priority: number;
  readonly position: number;
  readonly id: string;
}

function encodeTaskCursor(cursor: TaskCursor): string {
  return Buffer.from(
    `${cursor.due}.${cursor.priority}.${cursor.position}.${cursor.id}`,
    'utf8',
  ).toString('base64url');
}

function decodeTaskCursor(raw: string): TaskCursor {
  const text = Buffer.from(raw, 'base64url').toString('utf8');
  const match = /^(\d{1,17})\.(\d)\.(\d{1,16})\.([0-9a-f-]{36})$/.exec(text);
  const due = Number(match?.[1]);
  const priority = Number(match?.[2]);
  const position = Number(match?.[3]);
  const id = match?.[4];
  if (
    id === undefined ||
    !Number.isSafeInteger(due) ||
    !Number.isSafeInteger(priority) ||
    !Number.isSafeInteger(position)
  ) {
    throw new ValidationError('Cursor de paginação inválido.');
  }
  return { due, priority, position, id };
}

function afterTaskCursor(cursor: TaskCursor): SQL {
  return sql`(${tasks.dueKey} > ${cursor.due}
    or (${tasks.dueKey} = ${cursor.due} and ${tasks.priorityRank} < ${cursor.priority})
    or (${tasks.dueKey} = ${cursor.due} and ${tasks.priorityRank} = ${cursor.priority} and ${tasks.position} > ${cursor.position})
    or (${tasks.dueKey} = ${cursor.due} and ${tasks.priorityRank} = ${cursor.priority} and ${tasks.position} = ${cursor.position} and ${tasks.id} > ${cursor.id}))`;
}

/** Ordem da lista (5.3) numa chave só — a mesma do índice `tasks_order_idx`. */
function taskOrder(): SQL[] {
  return [asc(tasks.dueKey), desc(tasks.priorityRank), asc(tasks.position), asc(tasks.id)];
}

/** Condição de cada visão da lista (5.3), com o dia local do usuário já resolvido. */
function viewConditionFor(
  view: TaskView,
  day: string,
  dayStart: number,
  nextStart: number,
): SQL | undefined {
  switch (view) {
    case 'today':
      return or(
        eq(tasks.dueDate, day),
        and(isNotNull(tasks.dueAt), gte(tasks.dueAt, dayStart), lt(tasks.dueAt, nextStart)),
      );
    case 'upcoming':
      return or(
        and(isNotNull(tasks.dueDate), gt(tasks.dueDate, day)),
        and(isNotNull(tasks.dueAt), gte(tasks.dueAt, nextStart)),
      );
    case 'overdue':
      return or(
        and(isNotNull(tasks.dueDate), lt(tasks.dueDate, day)),
        and(isNotNull(tasks.dueAt), lt(tasks.dueAt, dayStart)),
      );
    case 'no_date':
      return and(isNull(tasks.dueAt), isNull(tasks.dueDate));
    case 'all':
      return undefined;
  }
}

/* ------------------------------------------------------------------------------------------------
 * Validações de entrada
 * ---------------------------------------------------------------------------------------------- */

function assertDuePair(dueAt: number | null, dueDate: string | null): void {
  if (dueAt !== null && dueDate !== null) {
    throw new ValidationError('Informe o prazo com hora ou o dia, não os dois.');
  }
  if (dueAt !== null && (!Number.isSafeInteger(dueAt) || dueAt < 0)) {
    throw new ValidationError('Prazo inválido.');
  }
  if (dueDate !== null) {
    // `parseDay` recusa dia inexistente, como o schema do contrato.
    parseDay(dueDate);
  }
}

/** `AAAA-MM-DD` no fuso do usuário; o padrão é hoje. */
function dayInUse(now: number, timeZone: string, date: string | undefined): string {
  return date ?? formatDay(now, timeZone);
}

/**
 * Deslocamento do lembrete da tarefa (2.11): inteiro de 0 a 10 080 minutos, ou nulo.
 * O contrato já valida; o serviço é a última linha antes do banco.
 */
function assertReminderOffset(value: number | null): number | null {
  if (value === null) {
    return null;
  }
  if (!Number.isInteger(value) || value < 0 || value > LIMITS.eventReminderMinutes) {
    throw new ValidationError('Lembrete da tarefa inválido.');
  }
  return value;
}

/* ------------------------------------------------------------------------------------------------
 * Documento da nota (item de checklist)
 * ---------------------------------------------------------------------------------------------- */

/** O bloco existe no documento? O documento já foi validado na escrita da nota (fase 1). */
function documentHasBlock(value: unknown, blockId: string): boolean {
  if (Array.isArray(value)) {
    return value.some((item) => documentHasBlock(item, blockId));
  }
  if (!isRecord(value)) {
    return false;
  }
  const attrs = value['attrs'];
  if (isRecord(attrs) && attrs['blockId'] === blockId) {
    return true;
  }
  return Object.values(value).some((item) => documentHasBlock(item, blockId));
}

/* ------------------------------------------------------------------------------------------------
 * Retrato de reordenação e desfazer (padrão de `page_move`, 2.9)
 * ---------------------------------------------------------------------------------------------- */

export interface TaskMoveSnapshot {
  readonly taskId: string;
  readonly siblings: readonly { readonly id: string; readonly position: number }[];
}

function readSiblings(
  snapshot: JsonObject,
): readonly { readonly id: string; readonly position: number }[] {
  const { siblings } = snapshot;
  if (!Array.isArray(siblings)) {
    throw new ValidationError('Retrato da tarefa inválido.');
  }
  return siblings.map((entry) => {
    if (!isRecord(entry)) {
      throw new ValidationError('Retrato da tarefa inválido.');
    }
    const id = entry['id'];
    const position = entry['position'];
    if (
      typeof id !== 'string' ||
      typeof position !== 'number' ||
      !Number.isSafeInteger(position) ||
      position < 0
    ) {
      throw new ValidationError('Retrato da tarefa inválido.');
    }
    return { id, position };
  });
}

function taskMoveSnapshot(db: CupulaDatabase, userId: string, taskId: string): JsonObject | null {
  const row = taskRowById(db, userId, taskId);
  if (row === undefined || row.deletedAt !== null) {
    return null;
  }
  return {
    taskId: row.id,
    siblings: siblingRows(db, userId, row.parentId).map((sibling) => ({
      id: sibling.id,
      position: sibling.position,
    })),
  };
}

/**
 * Desfazer de reordenar: devolve a posição de todos os irmãos. Registrar só a posição da
 * tarefa movida deixaria duas tarefas com a mesma posição (REV do padrão `page_move`).
 *
 * O serviço registra este manipulador na construção porque `services/index.ts` é arquivo de
 * encontro do orquestrador: quem ligar `createTasksService` **não** registra de novo.
 */
export const taskMoveUndo: UndoHandler = {
  type: TASK_MOVE_TYPE,
  snapshot(db, userId, entityId) {
    return taskMoveSnapshot(db, userId, entityId);
  },
  restore(db, userId, _entityId, snapshot, now) {
    for (const sibling of readSiblings(snapshot)) {
      db.update(tasks)
        .set({ position: sibling.position, ...touch(now) })
        .where(and(eq(tasks.userId, userId), eq(tasks.id, sibling.id)))
        .run();
    }
  },
};

/* ------------------------------------------------------------------------------------------------
 * Exclusão com subtarefas e desfazer (REV-2-04)
 * ---------------------------------------------------------------------------------------------- */

/** Tipo de atividade da exclusão de tarefa: o retrato leva pai **e** filhas. */
export const TASK_DELETE_TYPE = 'task_delete';

interface TaskDeleteSnapshot {
  readonly taskId: string;
  readonly childIds: readonly string[];
}

/**
 * Retrato da exclusão: a tarefa e as subtarefas que caem junto. As filhas são lidas pelo
 * `parent_id`, inclusive já excluídas, para o retrato ser o **mesmo** antes e depois da
 * escrita (é o que o desfazer compara) e para o desfazer saber quem ressuscitar.
 */
function taskDeleteSnapshot(db: CupulaDatabase, userId: string, taskId: string): JsonObject | null {
  const row = taskRowById(db, userId, taskId);
  if (row === undefined) {
    return null;
  }
  const childIds = db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.userId, userId), eq(tasks.parentId, taskId)))
    .orderBy(asc(tasks.id))
    .all()
    .map((child) => child.id);
  return { taskId, childIds };
}

function readDeleteSnapshot(snapshot: JsonObject): TaskDeleteSnapshot {
  const { taskId, childIds } = snapshot;
  if (
    typeof taskId !== 'string' ||
    !Array.isArray(childIds) ||
    !childIds.every((id) => typeof id === 'string')
  ) {
    throw new ValidationError('Retrato da tarefa inválido.');
  }
  return { taskId, childIds: childIds.filter((id): id is string => typeof id === 'string') };
}

/**
 * Desfazer da exclusão devolve a tarefa **e as subtarefas**: sem isso a filha continuaria
 * excluída e invisível (as listas só mostram primeiro nível), e a pessoa acharia que
 * restaurou tudo (REV-2-04). O `resync` repõe pai e filhas no índice de busca.
 */
export const taskDeleteUndo: UndoHandler = {
  type: TASK_DELETE_TYPE,
  snapshot(db, userId, entityId) {
    return taskDeleteSnapshot(db, userId, entityId);
  },
  restore(db, userId, _entityId, snapshot, now) {
    const { taskId, childIds } = readDeleteSnapshot(snapshot);
    for (const id of [taskId, ...childIds]) {
      db.update(tasks)
        .set({ deletedAt: null, ...touch(now) })
        .where(and(eq(tasks.userId, userId), eq(tasks.id, id)))
        .run();
    }
  },
  resync(db, userId, _entityId, snapshot, core) {
    const { taskId, childIds } = readDeleteSnapshot(snapshot);
    for (const id of [taskId, ...childIds]) {
      const row = taskRowById(db, userId, id);
      core.syncSearch(userId, 'task', id, row === undefined ? null : toJsonObject(row));
    }
  },
};

/* ------------------------------------------------------------------------------------------------
 * Serviço
 * ---------------------------------------------------------------------------------------------- */

/** `GET /tasks/today`: o dia pedido (padrão hoje) no fuso do usuário. */
export interface TaskTodayQuery {
  readonly date?: string;
}

export interface TasksService {
  /** `GET /tasks`: view, filtros e cursor (5.3). */
  list(ctx: Ctx, query: TaskListQuery): TaskList;
  /** `GET /tasks/today`: duas listas, cada uma com teto de 50 (5.3). */
  today(ctx: Ctx, query?: TaskTodayQuery): TaskToday;
  /** `GET /tasks/:id`: a tarefa com notas, tags e subtarefas. */
  get(ctx: Ctx, id: string): TaskDetail;
  create(ctx: Ctx, input: TaskCreateInput): TaskDetail;
  update(ctx: Ctx, id: string, input: TaskUpdateInput): TaskDetail;
  /** Conclui; com `rrule`, a tarefa volta aberta na próxima ocorrência (2.4 e S15). */
  complete(ctx: Ctx, id: string, input: TaskCompleteInput): TaskCompleteResult;
  reopen(ctx: Ctx, id: string, input: TaskCompleteInput): TaskDetail;
  /** Exclusão lógica da tarefa e das subtarefas dela. */
  remove(ctx: Ctx, id: string): void;
  move(ctx: Ctx, id: string, input: TaskMoveInput): TaskSummary;
  linkPage(ctx: Ctx, id: string, input: TaskLinkPageInput): TaskDetail;
  /** `POST /tasks/from-checklist`: o item continua na nota; a tarefa nasce com `page_id` (2.13). */
  createFromChecklist(ctx: Ctx, input: TaskFromChecklistInput): TaskDetail;
}

export function createTasksService(core: Core): TasksService {
  const { db } = core;
  const tags = createTagsService(core);
  // Limpeza das pendentes de lembrete (2.11): a tarefa avisa quantas ocorrências futuras
  // perderam o aviso, para o job do horizonte recriar as que ainda valem.
  const reminders = createRemindersService(core);

  // `services/index.ts` é do orquestrador; o manipulador de desfazer nasce aqui, uma vez por
  // cofre. O guarda evita o erro de tipo repetido se a ligação for refeita.
  if (core.registry.findUndoHandler(TASK_MOVE_TYPE) === undefined) {
    core.registry.registerUndoHandler(taskMoveUndo);
  }
  if (core.registry.findUndoHandler(TASK_DELETE_TYPE) === undefined) {
    core.registry.registerUndoHandler(taskDeleteUndo);
  }

  function findLive(ctx: Ctx, id: string): TaskRow {
    const row = taskRowById(db, ctx.userId, id);
    if (row === undefined || row.deletedAt !== null) {
      throw new NotFoundError(MISSING_MESSAGE);
    }
    return row;
  }

  function assertRevision(row: TaskRow, baseRevision: number): void {
    if (row.revision !== baseRevision) {
      throw new ConflictError('A tarefa mudou em outra aba.', {
        currentRevision: row.revision,
        updatedAt: row.updatedAt,
      });
    }
  }

  function assertPage(ctx: Ctx, pageId: string): void {
    const row = db
      .select({ id: pages.id })
      .from(pages)
      .where(and(scoped(pages, ctx.userId), eq(pages.id, pageId)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(PAGE_MESSAGE);
    }
  }

  function assertLifeArea(ctx: Ctx, lifeAreaId: string): void {
    const row = db
      .select({ id: lifeAreas.id })
      .from(lifeAreas)
      .where(and(scoped(lifeAreas, ctx.userId), eq(lifeAreas.id, lifeAreaId)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(LIFE_AREA_MESSAGE);
    }
  }

  function childCount(ctx: Ctx, taskId: string): number {
    const row = db
      .select({ n: sql<number>`count(*)` })
      .from(tasks)
      .where(and(scoped(tasks, ctx.userId), eq(tasks.parentId, taskId)))
      .get();
    return row?.n ?? 0;
  }

  /** Pai válido de uma subtarefa: vivo, sem pai (profundidade 2) e abaixo do teto. */
  function assertParent(ctx: Ctx, parentId: string): TaskRow {
    const parent = findLive(ctx, parentId);
    if (parent.parentId !== null) {
      throw new ValidationError(SUBTASK_DEPTH_MESSAGE);
    }
    if (childCount(ctx, parent.id) >= MAX_SUBTASKS) {
      throw new ConflictError('Limite de subtarefas atingido.');
    }
    return parent;
  }

  /** Próxima posição livre no fim da lista dos irmãos. */
  function nextPosition(ctx: Ctx, parentId: string | null): number {
    const row = db
      .select({ position: tasks.position })
      .from(tasks)
      .where(
        and(
          scoped(tasks, ctx.userId),
          parentId === null ? isNull(tasks.parentId) : eq(tasks.parentId, parentId),
        ),
      )
      .orderBy(desc(tasks.position))
      .limit(1)
      .get();
    return (row?.position ?? -1) + 1;
  }

  function detailOf(ctx: Ctx, row: TaskRow): TaskDetail {
    const subtasks = db
      .select()
      .from(tasks)
      .where(and(scoped(tasks, ctx.userId), eq(tasks.parentId, row.id)))
      .orderBy(asc(tasks.position), asc(tasks.id))
      .limit(MAX_SUBTASKS)
      .all();
    return {
      ...toTaskSummary(row),
      notes: row.notes,
      // O offset do lembrete é do detalhe (2.11): a lista não o usa.
      reminderOffsetMinutes: row.reminderOffsetMinutes,
      tagIds: tags.listTaggings(ctx, { entityType: 'task', entityId: row.id }).tagIds,
      subtasks: subtasks.map(toTaskSummary),
    };
  }

  function canonicalRule(ctx: Ctx, rule: string | null): string | null {
    if (rule === null) {
      return null;
    }
    return parseAndCanonicalize(rule, defaultRecurrenceLimits(ctx.now()));
  }

  /** Série da recorrência rolante: o prazo atual é o início da primeira ocorrência. */
  function seriesOf(row: TaskRow, timeZone: string): SeriesInput {
    if (row.dueDate !== null) {
      const startAt = dayStartMs(row.dueDate, timeZone);
      return {
        startAt,
        endAt: startAt + 24 * 60 * 60 * 1_000,
        allDay: true,
        timeZone,
        rrule: row.rrule,
      };
    }
    const startAt = row.dueAt ?? 0;
    return {
      startAt,
      endAt: startAt + MINUTE_MS,
      allDay: false,
      timeZone,
      rrule: row.rrule,
    };
  }

  /** Histórico de conclusão idempotente por ocorrência (índice único da 3.1). */
  function recordCompletion(
    ctx: Ctx,
    taskId: string,
    occurrenceAt: number,
    completedAt: number,
  ): void {
    const existing = db
      .select({ id: taskCompletions.id })
      .from(taskCompletions)
      .where(
        and(
          scoped(taskCompletions, ctx.userId),
          eq(taskCompletions.taskId, taskId),
          eq(taskCompletions.occurrenceAt, occurrenceAt),
        ),
      )
      .get();
    if (existing === undefined) {
      db.insert(taskCompletions)
        .values({
          userId: ctx.userId,
          createdAt: completedAt,
          updatedAt: completedAt,
          taskId,
          occurrenceAt,
          completedAt,
        })
        .run();
      return;
    }
    // Concluir de novo a mesma ocorrência não cria uma segunda linha.
    db.update(taskCompletions)
      .set({ completedAt, ...touch(completedAt) })
      .where(and(eq(taskCompletions.userId, ctx.userId), eq(taskCompletions.id, existing.id)))
      .run();
  }

  /** A próxima ocorrência depois de agora, ou nulo quando a regra acabou (COUNT/UNTIL). */
  function nextOccurrence(ctx: Ctx, row: TaskRow, timeZone: string): Occurrence | null {
    if (row.rrule === null) {
      return null;
    }
    return nextAfter(seriesOf(row, timeZone), ctx.now(), defaultRecurrenceLimits(ctx.now()));
  }

  /** Campos de prazo da próxima ocorrência, preservando o tipo (dia inteiro × com hora). */
  function duePatchOf(
    next: Occurrence,
    allDay: boolean,
    timeZone: string,
  ): { dueAt: number | null; dueDate: string | null } {
    if (allDay) {
      return { dueAt: null, dueDate: formatDay(next.startAt, timeZone) };
    }
    return { dueAt: next.startAt, dueDate: null };
  }

  function insertTask(ctx: Ctx, id: string, input: TaskCreateInput): void {
    assertBelowLimit(db, tasks, ctx.userId, MAX_TASKS_PER_USER, 'Limite de tarefas atingido.');

    const dueAt = input.dueAt ?? null;
    const dueDate = input.dueDate ?? null;
    assertDuePair(dueAt, dueDate);

    const parentId = input.parentId ?? null;
    if (parentId !== null) {
      assertParent(ctx, parentId);
    }
    if (input.pageId !== undefined && input.pageId !== null) {
      assertPage(ctx, input.pageId);
    }
    if (input.lifeAreaId !== undefined && input.lifeAreaId !== null) {
      assertLifeArea(ctx, input.lifeAreaId);
    }

    const now = ctx.now();
    const priority = input.priority ?? 'none';
    db.insert(tasks)
      .values({
        id,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        title: input.title,
        notes: input.notes ?? null,
        dueAt,
        dueDate,
        dueKey: dueKeyOf(dueAt, dueDate),
        priorityRank: priorityWeight(priority),
        priority,
        rrule: canonicalRule(ctx, input.rrule ?? null),
        reminderOffsetMinutes: assertReminderOffset(input.reminderOffsetMinutes ?? null),
        estimateMinutes: input.estimateMinutes ?? null,
        parentId,
        position: nextPosition(ctx, parentId),
        pageId: input.pageId ?? null,
        lifeAreaId: input.lifeAreaId ?? null,
        revision: 1,
      })
      .run();

    if (input.tagIds !== undefined) {
      tags.setTaggings(ctx, { entityType: 'task', entityId: id, tagIds: input.tagIds });
    }
  }

  /** Uma página da lista, com o cursor próprio. `date` sobrepõe o dia de hoje. */
  function pageOf(
    ctx: Ctx,
    query: TaskListQuery,
    view: TaskView,
    limit: number,
    date?: string,
  ): TaskList {
    const timeZone = userTimeZone(db, ctx.userId);
    const day = dayInUse(ctx.now(), timeZone, date);
    const dayStart = dayStartMs(day, timeZone);
    const nextStart = dayStartMs(addDays(day, 1), timeZone);

    if (query.parentId !== undefined) {
      findLive(ctx, query.parentId);
    }
    if (query.pageId !== undefined) {
      assertPage(ctx, query.pageId);
    }

    // As listas de pendência mostram só o que está aberto; `all` mostra qualquer status.
    const viewCondition = viewConditionFor(view, day, dayStart, nextStart);

    const tagCondition =
      query.tagId === undefined
        ? undefined
        : inArray(
            tasks.id,
            db
              .select({ entityId: taggings.entityId })
              .from(taggings)
              .where(
                and(
                  scoped(taggings, ctx.userId),
                  eq(taggings.entityType, 'task'),
                  eq(taggings.tagId, query.tagId),
                ),
              ),
          );

    const cursor = query.cursor === undefined ? undefined : decodeTaskCursor(query.cursor);
    const rows = db
      .select()
      .from(tasks)
      .where(
        and(
          scoped(tasks, ctx.userId),
          view === 'all' ? undefined : eq(tasks.status, 'open'),
          viewCondition,
          query.parentId === undefined
            ? isNull(tasks.parentId)
            : eq(tasks.parentId, query.parentId),
          query.pageId === undefined ? undefined : eq(tasks.pageId, query.pageId),
          tagCondition,
          cursor === undefined ? undefined : afterTaskCursor(cursor),
        ),
      )
      .orderBy(...taskOrder())
      .limit(limit + 1)
      .all();

    const pageRows = rows.slice(0, limit);
    const last = pageRows.at(-1);
    return {
      items: pageRows.map(toTaskSummary),
      nextCursor:
        rows.length > limit && last !== undefined
          ? encodeTaskCursor({
              due: last.dueKey,
              priority: last.priorityRank,
              position: last.position,
              id: last.id,
            })
          : null,
    };
  }

  return {
    list(ctx, query) {
      return pageOf(ctx, query, query.view, query.limit, query.date);
    },

    today(ctx, query = {}) {
      const timeZone = userTimeZone(db, ctx.userId);
      if (query.date !== undefined) {
        parseDay(query.date);
      }
      const day = dayInUse(ctx.now(), timeZone, query.date);
      const dayStart = dayStartMs(day, timeZone);
      const nextStart = dayStartMs(addDays(day, 1), timeZone);

      // Uma consulta só (9.3/C2 e REV-2-20): cada bloco é um `SELECT` com o próprio teto de
      // 50, unidos por `UNION ALL`. Um `LIMIT` único faria "Hoje" sumir atrás de centenas de
      // atrasadas, que vêm antes na ordem `(prazo, prioridade, posição, id)`.
      const blockOf = (view: TaskView) =>
        db
          .select()
          .from(tasks)
          .where(
            and(
              scoped(tasks, ctx.userId),
              eq(tasks.status, 'open'),
              viewConditionFor(view, day, dayStart, nextStart),
              isNull(tasks.parentId),
            ),
          )
          .orderBy(...taskOrder())
          .limit(TODAY_BLOCK_LIMIT);

      const rows = db
        .select()
        .from(blockOf('today').as('today_block'))
        .unionAll(db.select().from(blockOf('overdue').as('overdue_block')))
        .all();

      const isToday = (row: TaskRow): boolean =>
        row.dueDate === day ||
        (row.dueAt !== null && row.dueAt >= dayStart && row.dueAt < nextStart);
      const byOrder = (left: TaskRow, right: TaskRow): number =>
        left.dueKey - right.dueKey ||
        right.priorityRank - left.priorityRank ||
        left.position - right.position ||
        (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
      return {
        today: rows.filter(isToday).sort(byOrder).slice(0, TODAY_BLOCK_LIMIT).map(toTaskSummary),
        overdue: rows
          .filter((row) => !isToday(row))
          .sort(byOrder)
          .slice(0, TODAY_BLOCK_LIMIT)
          .map(toTaskSummary),
      };
    },

    get(ctx, id) {
      return detailOf(ctx, findLive(ctx, id));
    },

    create(ctx, input) {
      const id = newId();
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'task', entityId: id, summary: 'Tarefa criada' },
        () => {
          insertTask(ctx, id, input);
          return detailOf(ctx, findLive(ctx, id));
        },
      );
    },

    update(ctx, id, input) {
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'task', entityId: id, summary: 'Tarefa alterada' },
        () => {
          const row = findLive(ctx, id);
          assertRevision(row, input.baseRevision);

          let dueAt = row.dueAt;
          let dueDate = row.dueDate;
          // Trocar o tipo de prazo limpa o outro lado: a invariante é ter no máximo um.
          if (input.dueAt !== undefined) {
            dueAt = input.dueAt;
            if (dueAt !== null) {
              dueDate = null;
            }
          }
          if (input.dueDate !== undefined) {
            dueDate = input.dueDate;
            if (dueDate !== null) {
              dueAt = null;
            }
          }
          assertDuePair(dueAt, dueDate);

          let parentId = row.parentId;
          let position = row.position;
          if (input.parentId !== undefined && input.parentId !== row.parentId) {
            if (input.parentId === id) {
              throw new ValidationError('A tarefa não pode ser subtarefa dela mesma.');
            }
            if (input.parentId !== null) {
              if (childCount(ctx, id) > 0) {
                throw new ConflictError('Uma tarefa com subtarefas não pode virar subtarefa.');
              }
              assertParent(ctx, input.parentId);
            }
            parentId = input.parentId;
            position = nextPosition(ctx, parentId);
          }
          if (input.pageId !== undefined && input.pageId !== null) {
            assertPage(ctx, input.pageId);
          }
          if (input.lifeAreaId !== undefined && input.lifeAreaId !== null) {
            assertLifeArea(ctx, input.lifeAreaId);
          }

          const now = ctx.now();
          const oldParentId = row.parentId;
          // `status` pelo PATCH mantém `completed_at` coerente, mas não grava histórico de
          // conclusão: o caminho com histórico é `complete` (2.4).
          const status = input.status ?? row.status;
          const completedAt =
            input.status === undefined
              ? row.completedAt
              : status === 'done'
                ? (row.completedAt ?? now)
                : null;
          const priority = input.priority ?? row.priority;

          db.update(tasks)
            .set({
              title: input.title ?? row.title,
              notes: input.notes === undefined ? row.notes : input.notes,
              dueAt,
              dueDate,
              dueKey: dueKeyOf(dueAt, dueDate),
              priority,
              priorityRank: priorityWeight(priority),
              status,
              completedAt,
              rrule: input.rrule === undefined ? row.rrule : canonicalRule(ctx, input.rrule),
              reminderOffsetMinutes:
                input.reminderOffsetMinutes === undefined
                  ? row.reminderOffsetMinutes
                  : assertReminderOffset(input.reminderOffsetMinutes),
              estimateMinutes:
                input.estimateMinutes === undefined ? row.estimateMinutes : input.estimateMinutes,
              parentId,
              position,
              pageId: input.pageId === undefined ? row.pageId : input.pageId,
              lifeAreaId: input.lifeAreaId === undefined ? row.lifeAreaId : input.lifeAreaId,
              revision: row.revision + 1,
              ...touch(now),
            })
            .where(and(eq(tasks.userId, ctx.userId), eq(tasks.id, id)))
            .run();

          // Trocar de lista deixa um buraco na ordem antiga; fecha o buraco como `move`.
          if (parentId !== oldParentId) {
            siblingRows(db, ctx.userId, oldParentId).forEach((sibling, index) => {
              if (sibling.position !== index) {
                db.update(tasks)
                  .set({ position: index, ...touch(now) })
                  .where(and(eq(tasks.userId, ctx.userId), eq(tasks.id, sibling.id)))
                  .run();
              }
            });
          }

          if (input.tagIds !== undefined) {
            tags.setTaggings(ctx, { entityType: 'task', entityId: id, tagIds: input.tagIds });
          }
          // Editar a tarefa apaga as pendentes futuras na mesma transação (2.11); o job do
          // horizonte recria no próximo ciclo o que continuar valendo.
          reminders.clearPendingForItem(ctx, 'task', id);
          return detailOf(ctx, findLive(ctx, id));
        },
      );
    },

    complete(ctx, id, input) {
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'task', entityId: id, summary: 'Tarefa concluída' },
        () => {
          const row = findLive(ctx, id);
          assertRevision(row, input.baseRevision);
          if (row.status === 'done') {
            throw new ValidationError('A tarefa já está concluída.');
          }
          if (row.status === 'cancelled') {
            throw new ValidationError('A tarefa está cancelada.');
          }

          const now = ctx.now();
          const timeZone = userTimeZone(db, ctx.userId);
          const occurrenceAt =
            row.dueAt ?? (row.dueDate === null ? now : dayStartMs(row.dueDate, timeZone));
          recordCompletion(ctx, row.id, occurrenceAt, now);

          // Sem data não há o que rolar: a série não tem âncora, então a tarefa fecha.
          const hasAnchor = row.dueAt !== null || row.dueDate !== null;
          const next = hasAnchor ? nextOccurrence(ctx, row, timeZone) : null;
          const allDay = row.dueDate !== null;
          const due =
            next === null
              ? { dueAt: row.dueAt, dueDate: row.dueDate }
              : duePatchOf(next, allDay, timeZone);

          db.update(tasks)
            .set(
              next === null
                ? {
                    status: 'done',
                    completedAt: now,
                    dueKey: dueKeyOf(due.dueAt, due.dueDate),
                    revision: row.revision + 1,
                    ...touch(now),
                  }
                : {
                    status: 'open',
                    completedAt: null,
                    ...due,
                    dueKey: dueKeyOf(due.dueAt, due.dueDate),
                    revision: row.revision + 1,
                    ...touch(now),
                  },
            )
            .where(and(eq(tasks.userId, ctx.userId), eq(tasks.id, id)))
            .run();

          // Concluir move o prazo: as pendentes futuras da ocorrência antiga saem (2.11).
          reminders.clearPendingForItem(ctx, 'task', id);

          const updated = findLive(ctx, id);
          return {
            task: detailOf(ctx, updated),
            next: next === null ? null : toTaskSummary(updated),
          };
        },
      );
    },

    reopen(ctx, id, input) {
      const current = findLive(ctx, id);
      assertRevision(current, input.baseRevision);
      // Reabrir o que já está aberto é uma chamada idempotente: não suja o histórico.
      if (current.status === 'open') {
        return detailOf(ctx, current);
      }
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'task', entityId: id, summary: 'Tarefa reaberta' },
        () => {
          const row = findLive(ctx, id);
          db.update(tasks)
            .set({
              status: 'open',
              completedAt: null,
              revision: row.revision + 1,
              ...touch(ctx.now()),
            })
            .where(and(eq(tasks.userId, ctx.userId), eq(tasks.id, id)))
            .run();
          return detailOf(ctx, findLive(ctx, id));
        },
      );
    },

    remove(ctx, id) {
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: TASK_DELETE_TYPE,
          entityId: id,
          summary: 'Tarefa excluída',
          // O retrato leva pai e filhas: o desfazer devolve as duas (REV-2-04).
          snapshot: () => taskDeleteUndo.snapshot(db, ctx.userId, id),
        },
        () => {
          const row = findLive(ctx, id);
          const now = ctx.now();
          db.update(tasks)
            .set(softDelete(now))
            .where(and(eq(tasks.userId, ctx.userId), eq(tasks.id, row.id)))
            .run();
          // Sem `deleted_at` na busca: o `mutate` não sincroniza quando há retrato explícito.
          core.syncSearch(ctx.userId, 'task', row.id, null);
          // Apagar o item apaga as pendentes na mesma transação (2.11).
          reminders.clearPendingForItem(ctx, 'task', row.id);
          // Apagar o pai leva as subtarefas junto: sem isso elas ficariam órfãs e invisíveis,
          // porque as listas só mostram tarefas de primeiro nível.
          const children = db
            .select({ id: tasks.id })
            .from(tasks)
            .where(and(scoped(tasks, ctx.userId), eq(tasks.parentId, row.id)))
            .all();
          for (const child of children) {
            db.update(tasks)
              .set(softDelete(now))
              .where(and(eq(tasks.userId, ctx.userId), eq(tasks.id, child.id)))
              .run();
            reminders.clearPendingForItem(ctx, 'task', child.id);
            core.syncSearch(ctx.userId, 'task', child.id, null);
          }
        },
      );
    },

    move(ctx, id, input) {
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: TASK_MOVE_TYPE,
          entityId: id,
          summary: 'Tarefa reordenada',
          snapshot: () => taskMoveSnapshot(db, ctx.userId, id),
        },
        () => {
          const row = findLive(ctx, id);
          assertRevision(row, input.baseRevision);
          if (input.beforeId === id) {
            throw new ValidationError('A tarefa não pode ir antes dela mesma.');
          }

          const siblings = siblingRows(db, ctx.userId, row.parentId, row.id);
          let insertAt = siblings.length;
          if (input.beforeId !== null) {
            const target = findLive(ctx, input.beforeId);
            if (target.parentId !== row.parentId) {
              throw new ValidationError('As duas tarefas precisam estar na mesma lista.');
            }
            const index = siblings.findIndex((sibling) => sibling.id === input.beforeId);
            if (index < 0) {
              throw new NotFoundError(MISSING_MESSAGE);
            }
            insertAt = index;
          }

          const ordered = siblings.map((sibling) => sibling.id);
          ordered.splice(insertAt, 0, row.id);
          const now = ctx.now();
          ordered.forEach((siblingId, index) => {
            if (siblingId === row.id) {
              db.update(tasks)
                .set({ position: index, revision: row.revision + 1, ...touch(now) })
                .where(and(eq(tasks.userId, ctx.userId), eq(tasks.id, siblingId)))
                .run();
              return;
            }
            db.update(tasks)
              .set({ position: index, ...touch(now) })
              .where(and(eq(tasks.userId, ctx.userId), eq(tasks.id, siblingId)))
              .run();
          });

          return toTaskSummary(findLive(ctx, id));
        },
      );
    },

    linkPage(ctx, id, input) {
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'task', entityId: id, summary: 'Nota da tarefa alterada' },
        () => {
          const row = findLive(ctx, id);
          if (input.pageId !== null) {
            assertPage(ctx, input.pageId);
          }
          db.update(tasks)
            .set({
              pageId: input.pageId,
              revision: row.revision + 1,
              ...touch(ctx.now()),
            })
            .where(and(eq(tasks.userId, ctx.userId), eq(tasks.id, id)))
            .run();
          return detailOf(ctx, findLive(ctx, id));
        },
      );
    },

    createFromChecklist(ctx, input) {
      const text = input.text.trim();
      if (text.length === 0) {
        throw new ValidationError('Informe o texto do item.');
      }
      const id = newId();
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'task', entityId: id, summary: 'Tarefa criada' },
        () => {
          assertPage(ctx, input.pageId);
          const content = db
            .select({ json: pageContents.contentJson })
            .from(pageContents)
            .where(and(scoped(pageContents, ctx.userId), eq(pageContents.pageId, input.pageId)))
            .get();
          if (content === undefined) {
            throw new NotFoundError('O conteúdo da nota não foi encontrado.');
          }
          if (!documentHasBlock(content.json, input.blockId)) {
            throw new NotFoundError('Item da nota não encontrado.');
          }
          // O item continua na nota (não removemos conteúdo do documento, decisão da 4.4).
          insertTask(ctx, id, { title: text, pageId: input.pageId });
          return detailOf(ctx, findLive(ctx, id));
        },
      );
    },
  };
}
