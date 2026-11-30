import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createCupolasService } from './cupolas.ts';
import type { CupolasService } from './cupolas.ts';
import { createProjectsService } from './projects.ts';
import type { ProjectsService } from './projects.ts';
import { createTaskFocusService, FocusLimitError, FocusTaskClosedError } from './task-focus.ts';
import type { TaskFocusService } from './task-focus.ts';
import { createTasksService } from './tasks.ts';
import type { TasksService } from './tasks.ts';

const TZ = 'America/Sao_Paulo';
const WEEK = '2027-01-11';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let tasks: TasksService;
let focus: TaskFocusService;
let activity: ActivityService;
let cupolas: CupolasService;
let projects: ProjectsService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-foco-teste')),
    filesKey: Buffer.alloc(32, 21),
    dbKey: Buffer.alloc(32, 22),
    logger: silentLogger,
    now: env.clock.now,
  });
  handle.db.update(users).set({ timezone: TZ }).where(eq(users.id, ctx.userId)).run();
  tasks = createTasksService(core);
  focus = createTaskFocusService(core);
  activity = createActivityService(core);
  cupolas = createCupolasService(core);
  projects = createProjectsService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

function syntheticUser(displayName: string): Ctx {
  const id = `user-${displayName}`;
  const now = env.clock.now();
  handle.db
    .insert(users)
    .values({ id, displayName, timezone: TZ, createdAt: now, updatedAt: now })
    .run();
  return userCtx(id, 'req-membro', env.clock.now);
}

function entries() {
  return activity.list(ctx, { limit: 100 }).items;
}

describe('foco da semana (2.7)', () => {
  it('lista o foco da semana com a contagem', () => {
    const first = tasks.create(ctx, { title: 'Enviar proposta' });
    const second = tasks.create(ctx, { title: 'Ligar para o banco' });
    focus.mark(ctx, first.id, WEEK);
    focus.mark(ctx, second.id, WEEK);

    const list = focus.list(ctx, WEEK);

    expect(list.count).toBe(2);
    expect(list.items.map((item) => item.id)).toEqual([first.id, second.id]);
    expect(list.items[0]).toMatchObject({ weekStart: WEEK, title: 'Enviar proposta' });
    expect(focus.list(ctx, '2027-01-18')).toEqual({ items: [], count: 0 });
  });

  it('marcar entra na atividade e o desfazer tira a marca', () => {
    const task = tasks.create(ctx, { title: 'Enviar proposta' });

    focus.mark(ctx, task.id, WEEK);

    const entry = entries().find((item) => item.entityType === 'task_focus');
    expect(entry).toMatchObject({ action: 'create', entityId: expect.any(String) as string });
    activity.undo(ctx, entry?.id ?? '');
    expect(focus.list(ctx, WEEK)).toEqual({ items: [], count: 0 });
  });

  it('marcar de novo não duplica', () => {
    const task = tasks.create(ctx, { title: 'Enviar proposta' });

    focus.mark(ctx, task.id, WEEK);
    focus.mark(ctx, task.id, WEEK);

    expect(focus.list(ctx, WEEK).count).toBe(1);
    expect(entries().filter((item) => item.entityType === 'task_focus')).toHaveLength(1);
  });

  it('só tarefa aberta pode ser marcada', () => {
    const task = tasks.create(ctx, { title: 'Enviar proposta' });
    tasks.complete(ctx, task.id, { baseRevision: task.revision });

    expect(() => focus.mark(ctx, task.id, WEEK)).toThrow(FocusTaskClosedError);
    expect(() => focus.mark(ctx, task.id, WEEK)).toThrow(
      expect.objectContaining({ code: 'focus_task_closed' }),
    );
  });

  it('tarefa aberta continua em foco depois de concluída', () => {
    const task = tasks.create(ctx, { title: 'Enviar proposta' });
    focus.mark(ctx, task.id, WEEK);

    tasks.complete(ctx, task.id, { baseRevision: task.revision });

    expect(focus.list(ctx, WEEK).items.map((item) => item.status)).toEqual(['done']);
  });

  it('tarefa apagada some da leitura', () => {
    const task = tasks.create(ctx, { title: 'Enviar proposta' });
    focus.mark(ctx, task.id, WEEK);

    tasks.remove(ctx, task.id);

    expect(focus.list(ctx, WEEK)).toEqual({ items: [], count: 0 });
  });

  it('o teto é de 50 por semana', () => {
    const ids: string[] = [];
    for (let index = 0; index < 50; index += 1) {
      const task = tasks.create(ctx, { title: `Tarefa ${String(index)}` });
      ids.push(task.id);
      focus.mark(ctx, task.id, WEEK);
    }
    const extra = tasks.create(ctx, { title: 'Extra' });

    expect(() => focus.mark(ctx, extra.id, WEEK)).toThrow(FocusLimitError);
    expect(focus.list(ctx, WEEK).count).toBe(50);
  });

  it('soltar o foco registra a atividade e o desfazer devolve a marca', () => {
    const task = tasks.create(ctx, { title: 'Enviar proposta' });
    focus.mark(ctx, task.id, WEEK);

    focus.unmark(ctx, task.id, WEEK);

    expect(focus.list(ctx, WEEK).count).toBe(0);
    const entry = entries().find((item) => item.entityType === 'task_unfocus');
    expect(entry).toMatchObject({ action: 'delete', undoable: true });
    activity.undo(ctx, entry?.id ?? '');
    expect(focus.list(ctx, WEEK).items.map((item) => item.id)).toEqual([task.id]);
  });

  it('soltar o que não está em foco não faz nada', () => {
    const task = tasks.create(ctx, { title: 'Enviar proposta' });

    focus.unmark(ctx, task.id, WEEK);

    expect(entries().filter((item) => item.entityType === 'task_unfocus')).toEqual([]);
  });

  it('tarefa de projeto de cúpula pode ser marcada por quem lê, sem vazar para outro membro', () => {
    const space = cupolas.create(ctx, { name: 'Casa' });
    const project = projects.create(ctx, { cupolaId: space.id, name: 'Reforma' });
    const task = tasks.create(ctx, { title: 'Comprar tinta', projectId: project.id });
    focus.mark(ctx, task.id, WEEK);
    const maria = syntheticUser('Maria');
    cupolas.addMember(ctx, space.id, maria.userId, 'viewer');

    expect(focus.list(maria, WEEK).items).toEqual([]);
    focus.mark(maria, task.id, WEEK);
    expect(focus.list(maria, WEEK).items.map((item) => item.id)).toEqual([task.id]);
    expect(focus.list(ctx, WEEK).items.map((item) => item.id)).toEqual([task.id]);
  });
});

describe('papel do usuário no foco (fase 10, 9.6, B19)', () => {
  it('tarefa sem projeto vem sem papel', () => {
    const task = tasks.create(ctx, { title: 'Enviar proposta' });
    focus.mark(ctx, task.id, WEEK);

    expect(focus.list(ctx, WEEK).items[0]?.myRole).toBeNull();
  });

  it('tarefa de projeto de cúpula traz o papel de cada membro', () => {
    const space = cupolas.create(ctx, { name: 'Casa' });
    const project = projects.create(ctx, { cupolaId: space.id, name: 'Reforma' });
    const task = tasks.create(ctx, { title: 'Comprar tinta', projectId: project.id });
    const maria = syntheticUser('Maria');
    cupolas.addMember(ctx, space.id, maria.userId, 'viewer');
    focus.mark(ctx, task.id, WEEK);
    focus.mark(maria, task.id, WEEK);

    expect(focus.list(ctx, WEEK).items[0]?.myRole).toBe('owner');
    expect(focus.list(maria, WEEK).items[0]?.myRole).toBe('viewer');
  });
});
