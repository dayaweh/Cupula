import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DiskFileStore } from '@cupula/storage';
import { zonedDateTimeToInstant } from '../../calendar-time.ts';
import { Core } from '../../core.ts';
import { silentLogger } from '../../ctx.ts';
import type { Ctx } from '../../ctx.ts';
import { createRegistry } from '../../entities.ts';
import { createRecurrenceWork } from '../../recurrence.ts';
import { cleanup, openVault, rawHandle } from '../../test-helpers.ts';
import type { OpenVault } from '../../test-helpers.ts';
import { createCupolasService } from '../../services/cupolas.ts';
import { createProjectsService } from '../../services/projects.ts';
import { createTasksService } from '../../services/tasks.ts';
import type { TasksService } from '../../services/tasks.ts';
import type { AgendaBudget, AgendaRange } from '../registry.ts';
import { createEventsProvider } from './events.ts';

const TZ = 'America/Sao_Paulo';

let env: OpenVault;
let handle: Awaited<ReturnType<typeof rawHandle>>;
let core: Core;
let ctx: Ctx;
let tasks: TasksService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'arquivos-provedor-eventos')),
    filesKey: Buffer.alloc(32, 13),
    dbKey: Buffer.alloc(32, 14),
    logger: silentLogger,
    now: env.clock.now,
  });
  tasks = createTasksService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

function range(from: string, to: string): AgendaRange {
  return {
    from: zonedDateTimeToInstant(from, '00:00', TZ),
    to: zonedDateTimeToInstant(to, '00:00', TZ),
  };
}

function expand(): ReturnType<ReturnType<typeof createEventsProvider>['expand']> {
  const budget: AgendaBudget = { limit: 100, remaining: 100, work: createRecurrenceWork(100) };
  return createEventsProvider(core).expand(ctx, range('2027-02-01', '2027-03-01'), budget);
}

function projectId(): string {
  const cupola = createCupolasService(core).create(ctx, { name: 'Casa' });
  return createProjectsService(core).create(ctx, {
    cupolaId: cupola.id,
    name: 'Reforma da cozinha',
    palette: 'teal',
  }).id;
}

function createBlock(taskId: string): void {
  tasks.createTimeBlock(ctx, taskId, {
    startAt: zonedDateTimeToInstant('2027-02-10', '14:00', TZ),
    endAt: zonedDateTimeToInstant('2027-02-10', '15:00', TZ),
  });
}

describe('provedor de eventos com bloco de tempo (2.7 e I2)', () => {
  it('o bloco de tarefa de projeto leva tarefa, estado e projeto no meta', () => {
    const project = projectId();
    const task = tasks.create(ctx, {
      title: 'Comprar tinta',
      dueDate: '2027-02-10',
      projectId: project,
    });
    createBlock(task.id);

    const items = expand();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: 'event',
      title: 'Comprar tinta',
      meta: {
        taskId: task.id,
        status: 'open',
        projectId: project,
        projectName: 'Reforma da cozinha',
        projectPalette: 'teal',
      },
    });
    expect(items[0]?.id).toBeTypeOf('string');
  });

  it('o bloco de tarefa concluída continua no feed com o estado done', () => {
    const project = projectId();
    const task = tasks.create(ctx, {
      title: 'Comprar tinta',
      dueDate: '2027-02-10',
      projectId: project,
    });
    createBlock(task.id);
    tasks.complete(ctx, task.id, { baseRevision: tasks.get(ctx, task.id).revision });

    expect(expand()[0]?.meta).toMatchObject({ taskId: task.id, status: 'done' });
  });

  it('a tarefa sem projeto leva só a tarefa e o estado', () => {
    const task = tasks.create(ctx, { title: 'Pagar a luz', dueDate: '2027-02-10' });
    createBlock(task.id);

    const meta = expand()[0]?.meta ?? {};
    expect(meta).toMatchObject({ taskId: task.id, status: 'open' });
    expect(meta.projectId).toBeUndefined();
    expect(meta.projectName).toBeUndefined();
    expect(meta.projectPalette).toBeUndefined();
  });
});
