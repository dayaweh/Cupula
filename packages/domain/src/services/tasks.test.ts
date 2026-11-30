import path from 'node:path';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  files,
  lifeAreas,
  newId,
  pageContents,
  pages,
  people,
  personInteractions,
  personNameKey,
  projectMilestones,
  projects,
  projectStatuses,
  scoped,
  tagNameKey,
  tasks,
  taskCompletions,
  taskFocus,
  taskPeople,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { LIMITS } from '@cupula/contracts';
import type { EditorDoc, TaskListQuery, TaskView } from '@cupula/contracts';
import { DiskFileStore } from '@cupula/storage';
import {
  addDays,
  dayStartMs,
  formatDay,
  parseDay,
  zonedDateTimeToInstant,
} from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createCupolasService } from './cupolas.ts';
import type { CupolasService } from './cupolas.ts';
import { createEventsService } from './events.ts';
import type { EventsService } from './events.ts';
import { createTasksService, TASK_DELETE_TYPE, TASK_MOVE_TYPE } from './tasks.ts';
import type { TasksService } from './tasks.ts';
import { createTaskFocusService } from './task-focus.ts';
import type { TaskFocusService } from './task-focus.ts';

const TIME_ZONE = 'America/Sao_Paulo';
const LIST: TaskListQuery = { view: 'all', limit: 50 };

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let service: TasksService;
let focus: TaskFocusService;
let activity: ActivityService;
let cupolas: CupolasService;
let eventsService: EventsService;
let today: string;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-tarefas-teste')),
    filesKey: Buffer.alloc(32, 7),
    dbKey: Buffer.alloc(32, 8),
    logger: silentLogger,
    now: env.clock.now,
  });
  service = createTasksService(core);
  focus = createTaskFocusService(core);
  activity = createActivityService(core);
  cupolas = createCupolasService(core);
  eventsService = createEventsService(core);
  today = formatDay(env.clock.now(), TIME_ZONE);
});

afterEach(() => {
  handle.close();
  cleanup();
});

function listIds(view: TaskView, extra: Partial<TaskListQuery> = {}): string[] {
  return service.list(ctx, { ...LIST, view, ...extra }).items.map((task) => task.id);
}

function entries() {
  return activity.list(ctx, { limit: 100 }).items;
}

function countPrepared(needle: string, run: () => void): number {
  const spy = vi.spyOn(handle.sqlite, 'prepare');
  try {
    run();
    return spy.mock.calls.filter(([source]) => source.includes(needle)).length;
  } finally {
    spy.mockRestore();
  }
}

function rawTask(taskId: string) {
  return handle.db.select().from(tasks).where(eq(tasks.id, taskId)).get();
}

function completionRows(taskId: string) {
  return core.db
    .select()
    .from(taskCompletions)
    .where(eq(taskCompletions.taskId, taskId))
    .orderBy(taskCompletions.occurrenceAt)
    .all();
}

async function raw<T>(run: (handle: DatabaseHandle) => T): Promise<T> {
  const extra = await rawHandle(env.dataDir);
  try {
    return run(extra);
  } finally {
    extra.close();
  }
}

const docWithBlock = (blockId: string): EditorDoc => ({
  type: 'doc',
  attrs: { version: 1 },
  content: [{ type: 'paragraph', attrs: { blockId }, content: [] }],
});

describe('criação e leitura', () => {
  it('cria com os padrões, devolve o detalhe e entra na busca', () => {
    const task = service.create(ctx, {
      title: 'Comprar pão',
      notes: 'na padaria da esquina',
      dueDate: today,
      priority: 'high',
    });

    expect(task).toMatchObject({
      title: 'Comprar pão',
      notes: 'na padaria da esquina',
      dueDate: today,
      dueAt: null,
      priority: 'high',
      status: 'open',
      completedAt: null,
      rrule: null,
      estimateMinutes: null,
      parentId: null,
      pageId: null,
      lifeAreaId: null,
      projectId: null,
      position: 0,
      revision: 1,
      tagIds: [],
      subtasks: [],
    });
    expect(service.get(ctx, task.id).id).toBe(task.id);

    expect(entries()[0]).toMatchObject({
      action: 'create',
      entityType: 'task',
      entityId: task.id,
      summary: 'Tarefa criada',
    });
    expect(
      env.vault.services.search
        .query(ctx, { q: 'padaria', limit: 5 })
        .items.map((hit) => hit.entityId),
    ).toContain(task.id);
  });

  it('guarda o lembrete da tarefa e recusa offset fora da faixa (2.11)', () => {
    const instant = zonedDateTimeToInstant(today, '15:20', TIME_ZONE);
    const task = service.create(ctx, {
      title: 'Pagar conta',
      dueAt: instant,
      reminderOffsetMinutes: 15,
    });
    expect(task.reminderOffsetMinutes).toBe(15);
    expect(service.get(ctx, task.id).reminderOffsetMinutes).toBe(15);

    const cleared = service.update(ctx, task.id, {
      baseRevision: task.revision,
      reminderOffsetMinutes: null,
    });
    expect(cleared.reminderOffsetMinutes).toBeNull();
    expect(cleared.revision).toBe(task.revision + 1);

    expect(() =>
      service.update(ctx, task.id, {
        baseRevision: cleared.revision,
        reminderOffsetMinutes: 10_081,
      }),
    ).toThrow(ValidationError);
    expect(() => service.create(ctx, { title: 'x', reminderOffsetMinutes: -1 })).toThrow(
      ValidationError,
    );
    expect(service.get(ctx, task.id).reminderOffsetMinutes).toBeNull();
  });

  it('grava a regra em forma canônica e recusa regra inválida', () => {
    const task = service.create(ctx, {
      title: 'Revisão',
      dueDate: today,
      rrule: 'FREQ=WEEKLY;BYDAY=WE,MO;INTERVAL=2',
    });
    expect(task.rrule).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE');

    expect(() =>
      service.create(ctx, { title: 'Nunca', dueDate: today, rrule: 'FREQ=MINUTELY' }),
    ).toThrow(ValidationError);
    expect(() =>
      service.create(ctx, {
        title: 'Dois',
        dueDate: today,
        rrule: 'FREQ=DAILY;COUNT=2;UNTIL=20270101T000000Z',
      }),
    ).toThrow(ValidationError);
  });

  it('recusa prazo com hora e dia ao mesmo tempo', () => {
    expect(() =>
      service.create(ctx, {
        title: 'Ambíguo',
        dueAt: zonedDateTimeToInstant(today, '09:00', TIME_ZONE),
        dueDate: today,
      }),
    ).toThrow(ValidationError);
  });

  it('atualiza campos e troca o tipo de prazo limpando o outro lado', () => {
    const task = service.create(ctx, { title: 'Prazo', dueDate: today });
    const instant = zonedDateTimeToInstant(today, '15:20', TIME_ZONE);
    const updated = service.update(ctx, task.id, {
      baseRevision: task.revision,
      title: 'Prazo com hora',
      dueAt: instant,
      priority: 'medium',
      estimateMinutes: 30,
    });
    expect(updated).toMatchObject({
      title: 'Prazo com hora',
      dueAt: instant,
      dueDate: null,
      priority: 'medium',
      estimateMinutes: 30,
      revision: task.revision + 1,
    });
  });
});

describe('listas', () => {
  it('separa Hoje, Próximos, Atrasadas e Sem data, sem repetir atrasada em Hoje', () => {
    const yesterday = addDays(today, -1);
    const tomorrow = addDays(today, 1);

    const overdue = service.create(ctx, { title: 'Ontem', dueDate: yesterday });
    const todayDate = service.create(ctx, { title: 'Hoje (dia)', dueDate: today });
    const todayTime = service.create(ctx, {
      title: 'Hoje (hora)',
      dueAt: zonedDateTimeToInstant(today, '18:30', TIME_ZONE),
    });
    const upcomingDate = service.create(ctx, { title: 'Amanhã (dia)', dueDate: tomorrow });
    const upcomingTime = service.create(ctx, {
      title: 'Amanhã (hora)',
      dueAt: zonedDateTimeToInstant(tomorrow, '09:00', TIME_ZONE),
    });
    const noDate = service.create(ctx, { title: 'Sem data' });

    expect(listIds('today')).toEqual([todayDate.id, todayTime.id]);
    expect(listIds('upcoming')).toEqual([upcomingDate.id, upcomingTime.id]);
    expect(listIds('overdue')).toEqual([overdue.id]);
    expect(listIds('no_date')).toEqual([noDate.id]);
    expect(listIds('today')).not.toContain(overdue.id);
    expect(listIds('all')).toEqual([
      overdue.id,
      todayDate.id,
      todayTime.id,
      upcomingDate.id,
      upcomingTime.id,
      noDate.id,
    ]);
  });

  it('ordena por prazo, prioridade desc, posição e id', () => {
    const low = service.create(ctx, { title: 'Baixa', dueDate: today, priority: 'low' });
    const high = service.create(ctx, { title: 'Alta', dueDate: today, priority: 'high' });
    const none = service.create(ctx, { title: 'Sem prioridade', dueDate: today });
    expect(listIds('today')).toEqual([high.id, low.id, none.id]);
  });

  it('esconde tarefas concluídas das listas de pendência', () => {
    const done = service.create(ctx, { title: 'Feita', dueDate: today });
    const open = service.create(ctx, { title: 'Aberta', dueDate: today });
    service.complete(ctx, done.id, { baseRevision: done.revision });

    expect(listIds('today')).toEqual([open.id]);
    expect(listIds('all').sort()).toEqual([done.id, open.id].sort());
  });

  it('pagina por cursor sem repetir nem pular tarefa', () => {
    const created = ['a', 'b', 'c', 'd', 'e'].map((title, index) =>
      service.create(ctx, {
        title,
        dueDate: today,
        priority: index % 2 === 0 ? 'high' : 'low',
      }),
    );
    expect(created).toHaveLength(5);

    const expected = listIds('today');
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const query: TaskListQuery =
        cursor === null
          ? { ...LIST, view: 'today', limit: 2 }
          : { ...LIST, view: 'today', limit: 2, cursor };
      const page = service.list(ctx, query);
      seen.push(...page.items.map((task) => task.id));
      cursor = page.nextCursor;
    } while (cursor !== null);

    expect(seen).toEqual(expected);
    expect(new Set(seen).size).toBe(5);
  });

  it('recusa cursor adulterado', () => {
    expect(() => service.list(ctx, { ...LIST, view: 'today', cursor: 'nada-a-ver' })).toThrow(
      ValidationError,
    );
  });

  it('devolve Hoje e Atrasadas em blocos separados, com teto de 50', () => {
    const overdue = service.create(ctx, { title: 'Atrasada', dueDate: addDays(today, -1) });
    const dueToday = service.create(ctx, { title: 'Hoje', dueDate: today });
    const block = service.today(ctx);
    expect(block.today.map((task) => task.id)).toEqual([dueToday.id]);
    expect(block.overdue.map((task) => task.id)).toEqual([overdue.id]);
  });

  it('resolve os dois blocos numa consulta só (REV-2-20)', () => {
    service.create(ctx, { title: 'Atrasada', dueDate: addDays(today, -1) });
    service.create(ctx, { title: 'Hoje', dueDate: today });
    expect(countPrepared('from "tasks"', () => void service.today(ctx))).toBe(1);
    expect(countPrepared('from "tasks"', () => void service.list(ctx, LIST))).toBe(1);
  });

  it('ordena e pagina pelo índice, sem B-tree temporária (REV-2-05)', () => {
    service.create(ctx, { title: 'Atrasada', dueDate: addDays(today, -1), priority: 'high' });
    service.create(ctx, { title: 'Hoje', dueDate: today });
    service.create(ctx, {
      title: 'Amanhã',
      dueAt: zonedDateTimeToInstant(addDays(today, 1), '09:00', TIME_ZONE),
    });

    const compiled = core.db
      .select()
      .from(tasks)
      .where(and(scoped(tasks, ctx.userId), eq(tasks.status, 'open'), isNull(tasks.parentId)))
      .orderBy(asc(tasks.dueKey), desc(tasks.priorityRank), asc(tasks.position), asc(tasks.id))
      .limit(51)
      .toSQL();
    const plan = handle.sqlite
      .prepare(`EXPLAIN QUERY PLAN ${compiled.sql}`)
      .all(...compiled.params)
      .map((row) =>
        String(typeof row === 'object' && row !== null ? Reflect.get(row, 'detail') : ''),
      )
      .join(' | ');
    expect(plan).toContain('tasks_order_idx');
    expect(plan).not.toContain('TEMP B-TREE');
  });

  it('mantém due_key e priority_rank iguais à ordem em toda escrita (REV-2-05)', () => {
    const day = parseDay(today);
    const task = service.create(ctx, { title: 'Alta', dueDate: today, priority: 'high' });
    expect(rawTask(task.id)).toMatchObject({
      dueKey: Date.UTC(day.year, day.month - 1, day.date),
      priorityRank: 3,
    });

    const instant = zonedDateTimeToInstant(addDays(today, 1), '09:00', TIME_ZONE);
    const updated = service.update(ctx, task.id, {
      baseRevision: task.revision,
      dueAt: instant,
      priority: 'low',
    });
    expect(rawTask(task.id)).toMatchObject({ dueKey: instant, priorityRank: 1 });

    service.complete(ctx, task.id, { baseRevision: updated.revision });
    expect(rawTask(task.id)).toMatchObject({ status: 'done', dueKey: instant });
  });
});

describe('busca por texto na lista', () => {
  it('acha pelo título sem diferenciar maiúscula nem acento', () => {
    const reunion = service.create(ctx, { title: 'Reunião com a equipe' });
    const bread = service.create(ctx, { title: 'Comprar pão' });
    service.create(ctx, { title: 'Pagar conta' });

    expect(listIds('all', { q: 'reuniao' })).toEqual([reunion.id]);
    expect(listIds('all', { q: '  PÃO ' })).toEqual([bread.id]);
    expect(listIds('all', { q: 'nada a ver' })).toEqual([]);
  });

  it('combina a busca com a visão de abertas e com o cursor', () => {
    service.create(ctx, { title: 'Comprar café', dueDate: today });
    const first = service.create(ctx, { title: 'Revisar proposta um', dueDate: today });
    const second = service.create(ctx, { title: 'Revisar proposta dois', dueDate: today });
    const third = service.create(ctx, { title: 'Revisar proposta três', dueDate: today });
    const done = service.create(ctx, { title: 'Revisar proposta feita', dueDate: today });
    service.complete(ctx, done.id, { baseRevision: done.revision });

    expect(listIds('today', { q: 'proposta' })).toEqual([first.id, second.id, third.id]);

    const page = service.list(ctx, { ...LIST, view: 'today', q: 'proposta', limit: 2 });
    expect(page.items.map((task) => task.id)).toEqual([first.id, second.id]);
    if (page.nextCursor === null) {
      throw new Error('Era para ter próxima página.');
    }
    const next = service.list(ctx, {
      ...LIST,
      view: 'today',
      q: 'proposta',
      limit: 2,
      cursor: page.nextCursor,
    });
    expect(next.items.map((task) => task.id)).toEqual([third.id]);
    expect(next.nextCursor).toBeNull();
  });

  it('respeita o escopo de cúpula das outras listas', () => {
    const cupola = cupolas.create(ctx, { name: 'Casa' });
    const viewerId = syntheticUser('Vera');
    cupolas.addMember(ctx, cupola.id, viewerId, 'viewer');
    const project = seedProject(cupola.id);
    const task = service.create(ctx, { title: 'Pintar a sala', projectId: project });
    service.create(ctx, { title: 'Pagar conta' });
    const viewerCtx = ctxOf(viewerId);
    const viewerTask = service.create(viewerCtx, { title: 'Pintar o portão' });

    expect(listIds('all', { q: 'pintar' })).toEqual([task.id]);
    expect(service.list(viewerCtx, { ...LIST, q: 'pintar' }).items.map((item) => item.id)).toEqual([
      viewerTask.id,
    ]);
  });
});

describe('subtarefas', () => {
  it('tem profundidade 2, some da lista de primeiro nível e aparece no pai', () => {
    const parent = service.create(ctx, { title: 'Projeto' });
    const child = service.create(ctx, { title: 'Parte 1', parentId: parent.id });

    expect(service.get(ctx, parent.id).subtasks.map((task) => task.id)).toEqual([child.id]);
    expect(listIds('all')).toEqual([parent.id]);
    expect(listIds('all', { parentId: parent.id })).toEqual([child.id]);

    expect(() => service.create(ctx, { title: 'Neto', parentId: child.id })).toThrow(
      ValidationError,
    );
    expect(() =>
      service.update(ctx, child.id, { baseRevision: child.revision, parentId: child.id }),
    ).toThrow(ValidationError);
    expect(() =>
      service.update(ctx, parent.id, { baseRevision: parent.revision, parentId: child.id }),
    ).toThrow(ConflictError);
  });

  it('limita a 50 subtarefas por tarefa', () => {
    const parent = service.create(ctx, { title: 'Mãe' });
    for (let index = 0; index < LIMITS.subtasksPerTask; index += 1) {
      service.create(ctx, { title: `Passo ${index}`, parentId: parent.id });
    }
    expect(service.get(ctx, parent.id).subtasks).toHaveLength(LIMITS.subtasksPerTask);
    expect(() => service.create(ctx, { title: 'Um a mais', parentId: parent.id })).toThrow(
      ConflictError,
    );
  });

  it('apagar o pai leva as subtarefas e tira as duas da busca', () => {
    const parent = service.create(ctx, { title: 'Relatório' });
    const child = service.create(ctx, { title: 'Anexo do relatório', parentId: parent.id });

    service.remove(ctx, parent.id);
    expect(() => service.get(ctx, parent.id)).toThrow(NotFoundError);
    expect(() => service.get(ctx, child.id)).toThrow(NotFoundError);
    expect(
      env.vault.services.search
        .query(ctx, { q: 'relatório', limit: 5 })
        .items.map((hit) => hit.entityId),
    ).not.toContain(child.id);
  });
});

describe('conclusão', () => {
  it('S15: tarefa com rrule rola para a próxima ocorrência e não duplica', () => {
    const task = service.create(ctx, { title: 'Alongar', dueDate: today, rrule: 'FREQ=DAILY' });
    const now = env.clock.now();
    const result = service.complete(ctx, task.id, { baseRevision: task.revision });

    expect(result.task).toMatchObject({
      id: task.id,
      status: 'open',
      completedAt: null,
      dueDate: addDays(today, 1),
      dueAt: null,
      revision: task.revision + 1,
    });
    expect(result.next?.id).toBe(task.id);
    expect(service.list(ctx, LIST).items).toHaveLength(1);
    expect(listIds('today')).toEqual([]);

    const completions = completionRows(task.id);
    expect(completions).toHaveLength(1);
    expect(completions[0]).toMatchObject({
      occurrenceAt: dayStartMs(today, TIME_ZONE),
      completedAt: now,
    });

    const again = service.complete(ctx, task.id, { baseRevision: result.task.revision });
    expect(again.task.dueDate).toBe(addDays(today, 1));
    expect(completionRows(task.id)).toHaveLength(2);
    expect(service.list(ctx, LIST).items).toHaveLength(1);
  });

  it('S15: com COUNT esgotado, fecha como done e devolve next nulo', () => {
    const task = service.create(ctx, {
      title: 'Uma vez só',
      dueDate: today,
      rrule: 'FREQ=DAILY;COUNT=1',
    });
    const now = env.clock.now();
    const result = service.complete(ctx, task.id, { baseRevision: task.revision });

    expect(result.task).toMatchObject({ status: 'done', dueDate: today, completedAt: now });
    expect(result.next).toBeNull();
    expect(() => service.complete(ctx, task.id, { baseRevision: result.task.revision })).toThrow(
      ValidationError,
    );
  });

  it('recalcula o prazo com hora preservando o tipo', () => {
    const yesterday = addDays(today, -1);
    const task = service.create(ctx, {
      title: 'Beber água',
      dueAt: zonedDateTimeToInstant(yesterday, '09:00', TIME_ZONE),
      rrule: 'FREQ=DAILY',
    });
    const result = service.complete(ctx, task.id, { baseRevision: task.revision });
    expect(result.task.dueAt).toBe(zonedDateTimeToInstant(today, '09:00', TIME_ZONE));
    expect(result.task.dueDate).toBeNull();
  });

  it('sem rrule fecha, e reabrir volta ao estado aberto', () => {
    const task = service.create(ctx, { title: 'Fechar', dueDate: today });
    const done = service.complete(ctx, task.id, { baseRevision: task.revision });
    expect(done.task.status).toBe('done');
    expect(done.next).toBeNull();

    const reopened = service.reopen(ctx, task.id, { baseRevision: done.task.revision });
    expect(reopened).toMatchObject({
      status: 'open',
      completedAt: null,
      revision: done.task.revision + 1,
    });

    const again = service.reopen(ctx, task.id, { baseRevision: reopened.revision });
    expect(again.revision).toBe(reopened.revision);
    expect(entries()[0]?.action).toBe('update');
  });
});

describe('revisão e concorrência', () => {
  it('S7: duas escritas com a mesma baseRevision — a segunda é 409 e nada é sobrescrito', () => {
    const task = service.create(ctx, { title: 'Original', dueDate: today });
    const updated = service.update(ctx, task.id, { baseRevision: task.revision, title: 'Nova' });
    expect(updated.revision).toBe(task.revision + 1);

    let error: unknown;
    try {
      service.update(ctx, task.id, { baseRevision: task.revision, title: 'Concorrente' });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ConflictError);
    if (!(error instanceof ConflictError)) {
      throw new Error('a segunda escrita deveria ser um conflito de revisão');
    }
    expect(error.details).toMatchObject({
      currentRevision: updated.revision,
      updatedAt: updated.updatedAt,
    });
    expect(service.get(ctx, task.id).title).toBe('Nova');
  });

  it('concluir, reabrir e reordenar também conferem a revisão', () => {
    const task = service.create(ctx, { title: 'Revisão', dueDate: today });
    const stale = task.revision + 5;
    expect(() => service.complete(ctx, task.id, { baseRevision: stale })).toThrow(ConflictError);
    expect(() => service.reopen(ctx, task.id, { baseRevision: stale })).toThrow(ConflictError);
    expect(() => service.move(ctx, task.id, { beforeId: null, baseRevision: stale })).toThrow(
      ConflictError,
    );
  });
});

describe('reordenação', () => {
  it('move antes de outra tarefa e o desfazer devolve a ordem', () => {
    const a = service.create(ctx, { title: 'A' });
    const b = service.create(ctx, { title: 'B' });
    const c = service.create(ctx, { title: 'C' });
    expect(listIds('all')).toEqual([a.id, b.id, c.id]);

    const moved = service.move(ctx, c.id, { beforeId: a.id, baseRevision: c.revision });
    expect(moved.revision).toBe(c.revision + 1);
    expect(listIds('all')).toEqual([c.id, a.id, b.id]);

    const entry = entries().find(
      (item) => item.entityType === TASK_MOVE_TYPE && item.entityId === c.id,
    );
    expect(entry).toBeDefined();
    if (entry === undefined) {
      throw new Error('a reordenação deveria estar no histórico');
    }
    const undone = activity.undo(ctx, entry.id);
    expect(undone.undoOfId).toBe(entry.id);
    expect(listIds('all')).toEqual([a.id, b.id, c.id]);
  });

  it('beforeId nulo põe no fim e trocar de lista é recusado', () => {
    const a = service.create(ctx, { title: 'A' });
    const b = service.create(ctx, { title: 'B' });
    const moved = service.move(ctx, a.id, { beforeId: null, baseRevision: a.revision });
    expect(moved.position).toBe(1);
    expect(listIds('all')).toEqual([b.id, a.id]);

    const parent = service.create(ctx, { title: 'Pai' });
    const child = service.create(ctx, { title: 'Filho', parentId: parent.id });
    expect(() =>
      service.move(ctx, child.id, { beforeId: a.id, baseRevision: child.revision }),
    ).toThrow(ValidationError);
  });
});

describe('desfazer', () => {
  it('desfazer a conclusão devolve o estado e desfazer a criação apaga', () => {
    const task = service.create(ctx, { title: 'Desfazer', dueDate: today });
    const createEntry = entries()[0];
    if (createEntry === undefined) {
      throw new Error('a criação deveria estar no histórico');
    }

    const done = service.complete(ctx, task.id, { baseRevision: task.revision });
    const completeEntry = entries()[0];
    if (completeEntry === undefined) {
      throw new Error('a conclusão deveria estar no histórico');
    }
    expect(completeEntry.entityId).toBe(task.id);

    activity.undo(ctx, completeEntry.id);
    const restored = service.get(ctx, task.id);
    expect(restored).toMatchObject({
      status: 'open',
      completedAt: null,
      dueDate: today,
      revision: done.task.revision - 1,
    });

    activity.undo(ctx, createEntry.id);
    expect(() => service.get(ctx, task.id)).toThrow(NotFoundError);
  });

  it('apagar é desfazível e a tarefa volta à lista', () => {
    const task = service.create(ctx, { title: 'Voltar', dueDate: today });
    service.remove(ctx, task.id);
    const removeEntry = entries()[0];
    if (removeEntry === undefined) {
      throw new Error('a exclusão deveria estar no histórico');
    }
    activity.undo(ctx, removeEntry.id);
    expect(service.get(ctx, task.id).id).toBe(task.id);
    expect(listIds('today')).toEqual([task.id]);
  });

  it('desfazer a exclusão do pai devolve as subtarefas e a busca (REV-2-04)', () => {
    const parent = service.create(ctx, { title: 'Relatório' });
    const child = service.create(ctx, { title: 'Anexo do relatório', parentId: parent.id });

    service.remove(ctx, parent.id);
    const removeEntry = entries().find((entry) => entry.entityType === TASK_DELETE_TYPE);
    if (removeEntry === undefined) {
      throw new Error('a exclusão deveria estar no histórico');
    }
    expect(removeEntry.before?.childIds).toEqual([child.id]);
    expect(
      env.vault.services.search
        .query(ctx, { q: 'Anexo', limit: 10 })
        .items.map((hit) => hit.entityId),
    ).not.toContain(child.id);

    activity.undo(ctx, removeEntry.id);
    expect(service.get(ctx, parent.id).subtasks.map((task) => task.id)).toEqual([child.id]);
    expect(service.get(ctx, child.id).id).toBe(child.id);
    expect(
      env.vault.services.search
        .query(ctx, { q: 'Anexo', limit: 10 })
        .items.map((hit) => hit.entityId),
    ).toContain(child.id);
    expect(listIds('all')).toEqual([parent.id]);
  });
});

describe('nota, tags e checklist', () => {
  it('liga e desliga a nota da tarefa', () => {
    const page = env.vault.services.pages.create(ctx, { title: 'Reunião' });
    const task = service.create(ctx, { title: 'Preparar pauta', pageId: page.id });
    expect(service.get(ctx, task.id).pageId).toBe(page.id);

    const unlinked = service.linkPage(ctx, task.id, { pageId: null });
    expect(unlinked.pageId).toBeNull();
    expect(unlinked.revision).toBe(task.revision + 1);

    const linked = service.linkPage(ctx, task.id, { pageId: page.id });
    expect(linked.pageId).toBe(page.id);
  });

  it('substitui as tags e filtra a lista por tag', () => {
    const home = env.vault.services.tags.create(ctx, { name: 'Casa' });
    const work = env.vault.services.tags.create(ctx, { name: 'Trabalho' });
    const task = service.create(ctx, { title: 'Luz', tagIds: [home.id] });
    expect(service.get(ctx, task.id).tagIds).toEqual([home.id]);

    const updated = service.update(ctx, task.id, {
      baseRevision: task.revision,
      tagIds: [work.id],
    });
    expect(updated.tagIds).toEqual([work.id]);
    expect(listIds('all', { tagId: work.id })).toEqual([task.id]);
    expect(listIds('all', { tagId: home.id })).toEqual([]);
  });

  it('cria a tarefa a partir de um item de checklist, mantendo o item na nota', () => {
    const blockId = newId();
    const page = env.vault.services.pages.create(ctx, {
      title: 'Lista',
      doc: docWithBlock(blockId),
    });

    const task = service.createFromChecklist(ctx, {
      pageId: page.id,
      blockId,
      text: '  Comprar leite  ',
    });
    expect(task).toMatchObject({
      title: 'Comprar leite',
      pageId: page.id,
      dueAt: null,
      dueDate: null,
      status: 'open',
    });
    expect(listIds('no_date')).toContain(task.id);
    expect(JSON.stringify(env.vault.services.pages.get(ctx, page.id).doc)).toContain(blockId);

    expect(() =>
      service.createFromChecklist(ctx, { pageId: page.id, blockId: newId(), text: 'Fantasma' }),
    ).toThrow(NotFoundError);
    expect(() =>
      service.createFromChecklist(ctx, { pageId: page.id, blockId, text: '   ' }),
    ).toThrow(ValidationError);
  });
});

describe('isolamento por usuário (S6)', () => {
  async function seedOtherUser() {
    const otherUser = newId();
    const otherTask = newId();
    const otherPage = newId();
    const otherArea = newId();
    await raw((handle) => {
      const now = env.clock.now();
      handle.db
        .insert(users)
        .values({ id: otherUser, displayName: 'Outra pessoa', createdAt: now, updatedAt: now })
        .run();
      handle.db
        .insert(lifeAreas)
        .values({
          id: otherArea,
          userId: otherUser,
          createdAt: now,
          updatedAt: now,
          name: 'Trabalho',
        })
        .run();
      handle.db
        .insert(pages)
        .values({
          id: otherPage,
          userId: otherUser,
          createdAt: now,
          updatedAt: now,
          title: 'Nota alheia',
          titleKey: tagNameKey('Nota alheia'),
        })
        .run();
      handle.db
        .insert(pageContents)
        .values({
          userId: otherUser,
          createdAt: now,
          updatedAt: now,
          pageId: otherPage,
          contentJson: { type: 'doc', attrs: { version: 1 }, content: [] },
          contentText: '',
          contentBytes: 1,
          contentHash: 'a'.repeat(64),
        })
        .run();
      handle.db
        .insert(tasks)
        .values({
          id: otherTask,
          userId: otherUser,
          createdAt: now,
          updatedAt: now,
          title: 'Alheia',
          priority: 'none',
          status: 'open',
          position: 0,
          revision: 1,
        })
        .run();
    });
    return { otherUser, otherTask, otherPage, otherArea };
  }

  it('não lê, não altera e não referencia dado de outro usuário', async () => {
    const { otherUser, otherTask, otherPage, otherArea } = await seedOtherUser();

    expect(service.list(ctx, LIST).items).toEqual([]);
    expect(() => service.get(ctx, otherTask)).toThrow(NotFoundError);
    expect(() => service.update(ctx, otherTask, { baseRevision: 1, title: 'x' })).toThrow(
      NotFoundError,
    );
    expect(() => service.complete(ctx, otherTask, { baseRevision: 1 })).toThrow(NotFoundError);
    expect(() => service.reopen(ctx, otherTask, { baseRevision: 1 })).toThrow(NotFoundError);
    expect(() => {
      service.remove(ctx, otherTask);
    }).toThrow(NotFoundError);
    expect(() => service.move(ctx, otherTask, { beforeId: null, baseRevision: 1 })).toThrow(
      NotFoundError,
    );
    expect(() => service.linkPage(ctx, otherTask, { pageId: null })).toThrow(NotFoundError);

    expect(() => service.create(ctx, { title: 'X', parentId: otherTask })).toThrow(NotFoundError);
    expect(() => service.create(ctx, { title: 'X', pageId: otherPage })).toThrow(NotFoundError);
    expect(() => service.create(ctx, { title: 'X', lifeAreaId: otherArea })).toThrow(NotFoundError);
    expect(() => service.list(ctx, { ...LIST, parentId: otherTask })).toThrow(NotFoundError);
    expect(() => service.list(ctx, { ...LIST, pageId: otherPage })).toThrow(NotFoundError);

    const otherCtx: Ctx = {
      userId: otherUser,
      actor: { type: 'user', id: otherUser },
      requestId: 'req-outro',
      now: env.clock.now,
    };
    const theirs = service.create(otherCtx, { title: 'Deles' });
    expect(service.list(otherCtx, LIST).items.map((task) => task.id)).toEqual([
      otherTask,
      theirs.id,
    ]);
    expect(service.list(ctx, LIST).items).toEqual([]);
  });
});

describe('limites', () => {
  it('recusa a tarefa 50 001', async () => {
    await raw((handle) => {
      const now = env.clock.now();
      handle.sqlite
        .prepare(
          `with recursive n(i) as (select 1 union all select i + 1 from n where i < ?)
           insert into tasks (id, user_id, created_at, updated_at, title, priority, status, position, revision)
           select 'seed-' || i, ?, ?, ?, 'Semeada', 'none', 'open', i, 1 from n`,
        )
        .run(LIMITS.tasks, ctx.userId, now, now);
    });

    expect(() => service.create(ctx, { title: 'A mais' })).toThrow(ConflictError);
  });

  it('recusa a tarefa 1 001ª de um projeto e a troca de projeto no teto (6.5)', async () => {
    const cupolaId = cupolas.ensurePersonal(ctx).id;
    const project = seedProject(cupolaId);
    const other = seedProject(cupolaId, 'Outra obra');
    await raw((handle) => {
      const now = env.clock.now();
      handle.sqlite
        .prepare(
          `with recursive n(i) as (select 1 union all select i + 1 from n where i < ?)
           insert into tasks (id, user_id, created_at, updated_at, title, priority, status, position, revision, project_id)
           select 'seed-proj-' || i, ?, ?, ?, 'Semeada', 'none', 'open', i, 1, ? from n`,
        )
        .run(LIMITS.projectTasks - 1, ctx.userId, now, now, project);
    });

    const last = service.create(ctx, { title: 'A milésima', projectId: project });
    expect(last.projectId).toBe(project);
    expect(() => service.create(ctx, { title: 'A milésima primeira', projectId: project })).toThrow(
      ConflictError,
    );

    const free = service.create(ctx, { title: 'Avulsa' });
    expect(free.projectId).toBeNull();
    expect(service.create(ctx, { title: 'Outra', projectId: other }).projectId).toBe(other);

    expect(() =>
      service.update(ctx, free.id, { baseRevision: free.revision, projectId: project }),
    ).toThrow(ConflictError);
    expect(
      service.update(ctx, last.id, { baseRevision: last.revision, title: 'A milésima editada' })
        .title,
    ).toBe('A milésima editada');
  });
});

function seedProject(cupolaId: string, name = 'Reforma'): string {
  const status = handle.db
    .select({ id: projectStatuses.id })
    .from(projectStatuses)
    .where(
      and(
        eq(projectStatuses.cupolaId, cupolaId),
        eq(projectStatuses.kind, 'not_started'),
        isNull(projectStatuses.deletedAt),
      ),
    )
    .orderBy(asc(projectStatuses.position))
    .get();
  if (status === undefined) {
    throw new Error('faltou o status padr�o da c�pula');
  }
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(projects)
    .values({
      id,
      userId: ctx.userId,
      cupolaId,
      statusId: status.id,
      name,
      palette: 'blue',
      priority: 'none',
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

function seedMilestone(projectId: string, title = 'Demoli��o', day = '2027-02-10'): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(projectMilestones)
    .values({ id, userId: ctx.userId, projectId, title, day, createdAt: now, updatedAt: now })
    .run();
  return id;
}

function syntheticUser(displayName: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return id;
}

function seedPerson(
  name: string,
  options: {
    readonly nickname?: string;
    readonly userId?: string;
    readonly photoFileId?: string;
  } = {},
): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(people)
    .values({
      id,
      userId: options.userId ?? ctx.userId,
      createdAt: now,
      updatedAt: now,
      name,
      nameKey: personNameKey(name),
      nickname: options.nickname ?? null,
      photoFileId: options.photoFileId ?? null,
      revision: 1,
    })
    .run();
  return id;
}

function seedPhoto(): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(files)
    .values({
      id,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      storageKey: `files/${id}`,
      sha256: 'a'.repeat(64),
      mime: 'image/webp',
      size: 1_024,
      originalName: 'foto.webp',
    })
    .run();
  return id;
}

function liveTaskPeople(taskId: string): string[] {
  return handle.db
    .select({ personId: taskPeople.personId })
    .from(taskPeople)
    .where(and(eq(taskPeople.taskId, taskId), isNull(taskPeople.deletedAt)))
    .orderBy(asc(taskPeople.personId))
    .all()
    .map((row) => row.personId);
}

function ctxOf(userId: string): Ctx {
  return {
    userId,
    actor: { type: 'user', id: userId },
    requestId: 'req-teste',
    now: env.clock.now,
  };
}

describe('fase 6: projeto e marco da tarefa', () => {
  it('atribui projeto e marco na cria��o e na edi��o, e trocar de projeto limpa o marco', () => {
    const project = seedProject(cupolas.ensurePersonal(ctx).id);
    const milestone = seedMilestone(project);
    const task = service.create(ctx, {
      title: 'Comprar tinta',
      projectId: project,
      milestoneId: milestone,
    });
    expect(task).toMatchObject({ projectId: project, milestoneId: milestone, position: 0 });

    const other = seedProject(cupolas.ensurePersonal(ctx).id, 'Outra obra');
    const updated = service.update(ctx, task.id, { baseRevision: task.revision, projectId: other });
    expect(updated).toMatchObject({ projectId: other, milestoneId: null });

    const back = service.update(ctx, task.id, {
      baseRevision: updated.revision,
      projectId: null,
    });
    expect(back).toMatchObject({ projectId: null, milestoneId: null });
  });

  it('recusa marco de outro projeto, marco sem projeto e subtarefa em projeto', () => {
    const cupolaId = cupolas.ensurePersonal(ctx).id;
    const project = seedProject(cupolaId);
    const other = seedProject(cupolaId, 'Outra');
    const foreign = seedMilestone(other);

    expect(() =>
      service.create(ctx, { title: 'X', projectId: project, milestoneId: foreign }),
    ).toThrow(NotFoundError);
    expect(() => service.create(ctx, { title: 'X', milestoneId: foreign })).toThrow(
      ValidationError,
    );

    const parent = service.create(ctx, { title: 'Pai' });
    expect(() =>
      service.create(ctx, { title: 'Filha', parentId: parent.id, projectId: project }),
    ).toThrow(ValidationError);
    const inProject = service.create(ctx, { title: 'No projeto', projectId: project });
    expect(() =>
      service.update(ctx, inProject.id, { baseRevision: inProject.revision, parentId: parent.id }),
    ).toThrow(ValidationError);
  });

  it('agrupa a ordem por (projeto, marco) e o move fecha o buraco do grupo antigo', () => {
    const project = seedProject(cupolas.ensurePersonal(ctx).id);
    const m1 = seedMilestone(project, 'M1');
    const m2 = seedMilestone(project, 'M2');
    const a = service.create(ctx, { title: 'A', projectId: project });
    const b = service.create(ctx, { title: 'B', projectId: project });
    expect(b.position).toBe(1);

    const movedSame = service.move(ctx, b.id, { beforeId: a.id, baseRevision: b.revision });
    expect(movedSame).toMatchObject({ position: 0, projectId: project });
    expect(service.get(ctx, a.id).position).toBe(1);

    const first = service.create(ctx, { title: 'M1-a', projectId: project, milestoneId: m1 });
    const second = service.create(ctx, { title: 'M1-b', projectId: project, milestoneId: m1 });
    expect(second.position).toBe(1);
    service.move(ctx, second.id, { beforeId: first.id, baseRevision: second.revision });
    expect(service.get(ctx, first.id).position).toBe(1);

    const cross = service.move(ctx, a.id, {
      beforeId: null,
      baseRevision: service.get(ctx, a.id).revision,
      milestoneId: m2,
    });
    expect(cross).toMatchObject({ milestoneId: m2, position: 0 });
    expect(service.get(ctx, b.id).position).toBe(0);

    expect(() =>
      service.move(ctx, first.id, {
        beforeId: a.id,
        baseRevision: service.get(ctx, first.id).revision,
      }),
    ).toThrow(ValidationError);
  });

  it('o desfazer da troca de grupo devolve a ordem dos dois grupos', () => {
    const project = seedProject(cupolas.ensurePersonal(ctx).id);
    const m2 = seedMilestone(project, 'M2');
    const a = service.create(ctx, { title: 'A', projectId: project });
    const b = service.create(ctx, { title: 'B', projectId: project });
    const c = service.create(ctx, { title: 'C', projectId: project });
    service.move(ctx, c.id, { beforeId: a.id, baseRevision: c.revision });
    service.move(ctx, a.id, {
      beforeId: null,
      baseRevision: service.get(ctx, a.id).revision,
      milestoneId: m2,
    });
    expect(service.get(ctx, b.id).position).toBe(1);

    const entry = entries().find(
      (item) => item.entityType === TASK_MOVE_TYPE && item.entityId === a.id,
    );
    if (entry === undefined) {
      throw new Error('a troca de grupo deveria estar no hist�rico');
    }
    activity.undo(ctx, entry.id);
    expect(service.get(ctx, a.id)).toMatchObject({ milestoneId: null, position: 1 });
    expect(service.get(ctx, c.id).position).toBe(0);
    expect(service.get(ctx, b.id).position).toBe(2);
  });
});

describe('fase 6: papel na c�pula do projeto', () => {
  it('viewer n�o altera a tarefa do projeto, mas l�; n�o-membro recebe 404', () => {
    const cupola = cupolas.create(ctx, { name: 'Casa' });
    const viewerId = syntheticUser('Vera');
    cupolas.addMember(ctx, cupola.id, viewerId, 'viewer');
    const outsiderId = syntheticUser('Fora');
    const project = seedProject(cupola.id);
    const task = service.create(ctx, { title: 'Pintar a sala', projectId: project });
    const subtask = service.create(ctx, { title: 'Comprar rolo', parentId: task.id });
    const viewerCtx = ctxOf(viewerId);

    expect(service.get(viewerCtx, task.id)).toMatchObject({ id: task.id, projectId: project });
    expect(service.get(viewerCtx, subtask.id)).toMatchObject({ id: subtask.id, projectId: null });
    expect(() =>
      service.update(viewerCtx, task.id, { baseRevision: task.revision, title: 'Outra' }),
    ).toThrow(ForbiddenError);
    expect(() => service.complete(viewerCtx, task.id, { baseRevision: task.revision })).toThrow(
      ForbiddenError,
    );
    expect(() => {
      service.remove(viewerCtx, task.id);
    }).toThrow(ForbiddenError);
    expect(() => service.create(viewerCtx, { title: 'Nova', projectId: project })).toThrow(
      ForbiddenError,
    );

    const outsiderCtx = ctxOf(outsiderId);
    expect(() => service.get(outsiderCtx, task.id)).toThrow(NotFoundError);
    expect(() =>
      service.update(outsiderCtx, task.id, { baseRevision: task.revision, title: 'Outra' }),
    ).toThrow(NotFoundError);
    expect(() => {
      service.remove(outsiderCtx, task.id);
    }).toThrow(NotFoundError);
  });

  it('a primeira tarefa cont�vel do projeto limpa o progresso manual (2.5)', () => {
    const project = seedProject(cupolas.ensurePersonal(ctx).id);
    handle.db.update(projects).set({ manualProgress: 40 }).where(eq(projects.id, project)).run();
    service.create(ctx, { title: 'Cont�vel', projectId: project });
    expect(
      handle.db
        .select({ manualProgress: projects.manualProgress })
        .from(projects)
        .where(eq(projects.id, project))
        .get(),
    ).toEqual({ manualProgress: null });
  });
  it('quem edita não troca a nota pessoal nem a área da vida da tarefa de outro membro', () => {
    const cupola = cupolas.create(ctx, { name: 'Casa' });
    const maria = syntheticUser('Maria');
    cupolas.addMember(ctx, cupola.id, maria, 'editor');
    const project = seedProject(cupola.id);
    const task = service.create(ctx, { title: 'Pintar a sala', projectId: project });
    const mariaCtx = ctxOf(maria);
    const now = env.clock.now();
    const pageId = newId();
    handle.db
      .insert(pages)
      .values({
        id: pageId,
        userId: maria,
        title: 'Nota da Maria',
        titleKey: tagNameKey('Nota da Maria'),
        createdAt: now,
        updatedAt: now,
      })
      .run();
    const areaId = newId();
    handle.db
      .insert(lifeAreas)
      .values({ id: areaId, userId: maria, name: 'Casa da Maria', createdAt: now, updatedAt: now })
      .run();

    expect(() =>
      service.update(mariaCtx, task.id, { baseRevision: task.revision, pageId }),
    ).toThrow(NotFoundError);
    expect(() =>
      service.update(mariaCtx, task.id, { baseRevision: task.revision, lifeAreaId: areaId }),
    ).toThrow(NotFoundError);
    expect(service.get(ctx, task.id)).toMatchObject({ pageId: null, lifeAreaId: null });
  });
  it('quem edita não move a tarefa de outro membro para cúpula sem o dono dela', () => {
    const casa = cupolas.create(ctx, { name: 'Casa' });
    const maria = syntheticUser('Maria');
    cupolas.addMember(ctx, casa.id, maria, 'editor');
    const origin = seedProject(casa.id);
    const task = service.create(ctx, { title: 'Pintar a sala', projectId: origin });
    const mariaCtx = ctxOf(maria);
    const trabalho = cupolas.create(mariaCtx, { name: 'Trabalho' });
    const destination = seedProject(trabalho.id, 'Obra da Maria');

    expect(() =>
      service.update(mariaCtx, task.id, { baseRevision: task.revision, projectId: destination }),
    ).toThrow(ForbiddenError);
    expect(service.get(ctx, task.id).projectId).toBe(origin);
  });
});

describe('fase 6: blocos de tempo da tarefa', () => {
  it('apagar a tarefa apaga os blocos e o desfazer devolve os dois (2.7)', () => {
    const project = seedProject(cupolas.ensurePersonal(ctx).id);
    const task = service.create(ctx, {
      title: 'Lixar a parede',
      projectId: project,
      dueDate: today,
    });
    const startAt = dayStartMs(today, TIME_ZONE) + 14 * 60 * 60 * 1_000;
    const block = service.createTimeBlock(ctx, task.id, {
      startAt,
      endAt: startAt + 60 * 60 * 1_000,
    });
    expect(block).toMatchObject({ taskId: task.id, allDay: false, rrule: null, origin: 'local' });

    service.remove(ctx, task.id);
    expect(() => service.get(ctx, task.id)).toThrow(NotFoundError);
    expect(() => eventsService.get(ctx, block.id)).toThrow(NotFoundError);

    const removeEntry = entries().find((entry) => entry.entityType === TASK_DELETE_TYPE);
    if (removeEntry === undefined) {
      throw new Error('a exclus�o deveria estar no hist�rico');
    }
    activity.undo(ctx, removeEntry.id);
    expect(service.get(ctx, task.id).id).toBe(task.id);
    expect(eventsService.get(ctx, block.id)).toMatchObject({ id: block.id, taskId: task.id });
  });

  it('concluir a tarefa mant�m o bloco (2.7)', () => {
    const task = service.create(ctx, { title: 'Pintar', dueDate: today });
    const startAt = dayStartMs(today, TIME_ZONE) + 9 * 60 * 60 * 1_000;
    const block = service.createTimeBlock(ctx, task.id, {
      startAt,
      endAt: startAt + 30 * 60 * 1_000,
    });

    service.complete(ctx, task.id, { baseRevision: task.revision });
    expect(eventsService.get(ctx, block.id)).toMatchObject({ id: block.id, taskId: task.id });
    expect(service.listTimeBlocks(ctx, task.id, { from: startAt, to: startAt + 60_000 })).toEqual({
      items: [expect.objectContaining({ id: block.id })],
      nextCursor: null,
    });
  });
});

describe('fase 7: pessoas na tarefa', () => {
  it('cria a tarefa com pessoas e o detalhe devolve id, nome, apelido e foto (2.8)', () => {
    const photoFileId = seedPhoto();
    const helena = seedPerson('Helena Prado', { nickname: 'Hel', photoFileId });
    const tomas = seedPerson('Tomás');

    const task = service.create(ctx, {
      title: 'Almoço com as duas',
      personIds: [tomas, helena],
    });

    expect(task.people).toEqual([
      { id: helena, name: 'Helena Prado', nickname: 'Hel', photoFileId },
      { id: tomas, name: 'Tomás', nickname: null, photoFileId: null },
    ]);
    expect(service.get(ctx, task.id).people).toEqual(task.people);
    expect(liveTaskPeople(task.id)).toEqual([helena, tomas].sort());
  });

  it('a edição substitui o conjunto e a lista vazia desliga todas (2.8)', () => {
    const helena = seedPerson('Helena Prado');
    const tomas = seedPerson('Tomás');
    const task = service.create(ctx, { title: 'Ligar', personIds: [helena, tomas] });

    const onlyTomas = service.update(ctx, task.id, {
      baseRevision: task.revision,
      personIds: [tomas],
    });
    expect(onlyTomas.people?.map((person) => person.id)).toEqual([tomas]);

    const cleared = service.update(ctx, task.id, {
      baseRevision: onlyTomas.revision,
      personIds: [],
    });
    expect(cleared.people).toEqual([]);
    expect(liveTaskPeople(task.id)).toEqual([]);

    const untouched = service.update(ctx, task.id, {
      baseRevision: cleared.revision,
      title: 'Ligar de novo',
    });
    expect(untouched.people).toEqual([]);
  });

  it('recusa acima de 20 pessoas, pessoa inexistente e pessoa de outro dono com 404 (2.8)', () => {
    const ids = Array.from({ length: LIMITS.taskPeople + 1 }, () => newId());
    expect(() => service.create(ctx, { title: 'X', personIds: ids })).toThrow(ValidationError);
    expect(() => service.create(ctx, { title: 'X', personIds: [newId()] })).toThrow(NotFoundError);

    const task = service.create(ctx, { title: 'Y' });
    expect(() =>
      service.update(ctx, task.id, { baseRevision: task.revision, personIds: ids }),
    ).toThrow(ValidationError);
    expect(() =>
      service.update(ctx, task.id, { baseRevision: task.revision, personIds: [newId()] }),
    ).toThrow(NotFoundError);

    const otherUser = syntheticUser('Outra pessoa');
    const foreign = seedPerson('Alheia', { userId: otherUser });
    expect(() => service.create(ctx, { title: 'Z', personIds: [foreign] })).toThrow(NotFoundError);
    expect(() =>
      service.update(ctx, task.id, { baseRevision: task.revision, personIds: [foreign] }),
    ).toThrow(NotFoundError);

    const twenty = Array.from({ length: LIMITS.taskPeople }, () => seedPerson('Pessoa'));
    const full = service.create(ctx, { title: 'Cheia', personIds: twenty });
    expect(full.people).toHaveLength(LIMITS.taskPeople);
  });

  it('concluir e reabrir não mexem em contato, interação nem cadência (I4)', () => {
    const helena = seedPerson('Helena Prado');
    const task = service.create(ctx, {
      title: 'Preparar café',
      dueDate: today,
      personIds: [helena],
    });

    const done = service.complete(ctx, task.id, { baseRevision: task.revision });
    expect(done.task.people?.map((person) => person.id)).toEqual([helena]);
    expect(handle.db.select().from(personInteractions).all()).toEqual([]);
    expect(liveTaskPeople(task.id)).toEqual([helena]);
    expect(entries().filter((entry) => entry.entityType.startsWith('person'))).toEqual([]);

    const reopened = service.reopen(ctx, task.id, { baseRevision: done.task.revision });
    expect(reopened.people?.map((person) => person.id)).toEqual([helena]);
    expect(handle.db.select().from(personInteractions).all()).toEqual([]);
  });

  it('membro da cúpula não lê nem escreve as pessoas da tarefa do dono (2.13)', () => {
    const cupola = cupolas.create(ctx, { name: 'Casa' });
    const memberId = syntheticUser('Edna');
    cupolas.addMember(ctx, cupola.id, memberId, 'editor');
    const project = seedProject(cupola.id);
    const helena = seedPerson('Helena Prado');
    const outra = seedPerson('Outra');
    const task = service.create(ctx, {
      title: 'Do projeto',
      projectId: project,
      personIds: [helena],
    });
    const memberCtx = ctxOf(memberId);

    expect(service.get(memberCtx, task.id)).not.toHaveProperty('people');
    expect(service.list(ctx, LIST).items[0]).not.toHaveProperty('people');
    expect(() =>
      service.update(memberCtx, task.id, { baseRevision: 1, personIds: [helena] }),
    ).toThrow(NotFoundError);
    expect(() =>
      service.update(memberCtx, task.id, { baseRevision: 1, personIds: [outra] }),
    ).toThrow(NotFoundError);

    const renamed = service.update(memberCtx, task.id, { baseRevision: 1, title: 'Renomeada' });
    expect(renamed).not.toHaveProperty('people');
    expect(service.get(ctx, task.id).people?.map((person) => person.id)).toEqual([helena]);
  });

  it('apagar a tarefa desliga os vínculos e o desfazer devolve, inclusive da subtarefa (2.8)', () => {
    const helena = seedPerson('Helena Prado');
    const tomas = seedPerson('Tomás');
    const parent = service.create(ctx, { title: 'Mudança', personIds: [helena] });
    const child = service.create(ctx, {
      title: 'Caixas',
      parentId: parent.id,
      personIds: [tomas],
    });

    service.remove(ctx, parent.id);
    expect(() => service.get(ctx, parent.id)).toThrow(NotFoundError);
    expect(liveTaskPeople(parent.id)).toEqual([]);
    expect(liveTaskPeople(child.id)).toEqual([]);

    const removeEntry = entries().find((entry) => entry.entityType === TASK_DELETE_TYPE);
    if (removeEntry === undefined) {
      throw new Error('a exclusão deveria estar no histórico');
    }
    activity.undo(ctx, removeEntry.id);
    expect(service.get(ctx, parent.id).people?.map((person) => person.id)).toEqual([helena]);
    expect(service.get(ctx, child.id).people?.map((person) => person.id)).toEqual([tomas]);
    expect(liveTaskPeople(parent.id)).toEqual([helena]);
    expect(liveTaskPeople(child.id)).toEqual([tomas]);
  });
});

describe('filtro por foco da semana (2.7, 5.2)', () => {
  const WEEK = '2027-01-11';

  function focused(week: string): string[] {
    return listIds('all', { focusWeek: week });
  }

  it('devolve só as tarefas com marca viva na semana pedida', () => {
    const comFoco = service.create(ctx, { title: 'Escrever o capítulo' });
    const outraSemana = service.create(ctx, { title: 'Ligar para o banco' });
    service.create(ctx, { title: 'Sem foco' });
    focus.mark(ctx, comFoco.id, WEEK);
    focus.mark(ctx, outraSemana.id, addDays(WEEK, 7));

    expect(focused(WEEK)).toEqual([comFoco.id]);
  });

  it('soltar o foco tira a tarefa do filtro', () => {
    const task = service.create(ctx, { title: 'Escrever o capítulo' });
    focus.mark(ctx, task.id, WEEK);
    expect(focused(WEEK)).toEqual([task.id]);

    focus.unmark(ctx, task.id, WEEK);

    expect(focused(WEEK)).toEqual([]);
  });

  it('concluir a tarefa mantém a marca no filtro', () => {
    const task = service.create(ctx, { title: 'Escrever o capítulo' });
    focus.mark(ctx, task.id, WEEK);

    service.complete(ctx, task.id, { baseRevision: task.revision });

    expect(focused(WEEK)).toEqual([task.id]);
  });

  it('apagar a tarefa esconde do filtro e o desfazer a traz de volta', () => {
    const task = service.create(ctx, { title: 'Escrever o capítulo' });
    focus.mark(ctx, task.id, WEEK);

    service.remove(ctx, task.id);
    expect(focused(WEEK)).toEqual([]);

    const removeEntry = entries().find((entry) => entry.entityType === TASK_DELETE_TYPE);
    if (removeEntry === undefined) {
      throw new Error('a exclusão deveria estar no histórico');
    }
    activity.undo(ctx, removeEntry.id);

    expect(focused(WEEK)).toEqual([task.id]);
  });

  it('a marca de outra pessoa não aparece', () => {
    const task = service.create(ctx, { title: 'Escrever o capítulo' });
    const otherId = syntheticUser('Outra pessoa');
    const now = env.clock.now();
    handle.db
      .insert(taskFocus)
      .values({
        id: newId(),
        userId: otherId,
        createdAt: now,
        updatedAt: now,
        taskId: task.id,
        weekStart: WEEK,
      })
      .run();

    expect(focused(WEEK)).toEqual([]);
  });
});
