import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DiskFileStore } from '@cupula/storage';
import { dayStartMs, zonedDateTimeToInstant } from '../../calendar-time.ts';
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
import { createTasksProvider } from './tasks.ts';

/**
 * Provedor de tarefas do feed com projeto (contrato da fase 6, 2.7 e I2): a ocorrência veste
 * a paleta do projeto e leva nome e paleta no `meta`; sem projeto continua `orange`.
 */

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
    fileStore: new DiskFileStore(path.join(env.dataDir, 'arquivos-provedor-tarefas')),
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

function expand(): ReturnType<ReturnType<typeof createTasksProvider>['expand']> {
  const budget: AgendaBudget = { limit: 100, remaining: 100, work: createRecurrenceWork(100) };
  return createTasksProvider(core).expand(ctx, range('2027-02-01', '2027-03-01'), budget);
}

function projectId(): string {
  const cupola = createCupolasService(core).create(ctx, { name: 'Casa' });
  return createProjectsService(core).create(ctx, {
    cupolaId: cupola.id,
    name: 'Reforma da cozinha',
    palette: 'teal',
  }).id;
}

describe('provedor de tarefas com projeto (2.7 e I2)', () => {
  it('a tarefa com projeto leva a cor e o nome do projeto', () => {
    const id = projectId();
    const task = tasks.create(ctx, {
      title: 'Comprar tinta',
      dueDate: '2027-02-10',
      projectId: id,
    });

    expect(expand()).toEqual([
      expect.objectContaining({
        id: task.id,
        palette: 'teal',
        meta: {
          status: 'open',
          priority: 'none',
          taskId: task.id,
          projectId: id,
          projectName: 'Reforma da cozinha',
          projectPalette: 'teal',
        },
      }),
    ]);
    expect(expand()[0]?.start).toBe(dayStartMs('2027-02-10', TZ));
  });

  it('a tarefa avulsa continua `orange`, sem o meta do projeto', () => {
    const task = tasks.create(ctx, { title: 'Pagar a luz', dueDate: '2027-02-10' });

    expect(expand()).toEqual([
      expect.objectContaining({
        id: task.id,
        palette: 'orange',
        meta: { status: 'open', priority: 'none', taskId: task.id },
      }),
    ]);
  });
});
