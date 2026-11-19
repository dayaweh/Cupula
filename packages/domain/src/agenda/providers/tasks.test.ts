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

function expand(limit = 100): ReturnType<ReturnType<typeof createTasksProvider>['expand']> {
  const budget: AgendaBudget = { limit, remaining: limit, work: createRecurrenceWork(limit) };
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

  it('inclui o primeiro e o último dia da janela e descarta as bordas', () => {
    const first = tasks.create(ctx, { title: 'Primeiro dia', dueDate: '2027-02-01' });
    const last = tasks.create(ctx, { title: 'Último dia', dueDate: '2027-02-28' });
    tasks.create(ctx, { title: 'Antes', dueDate: '2027-01-31' });
    tasks.create(ctx, { title: 'Depois', dueDate: '2027-03-01' });

    expect(expand().map((item) => item.id)).toEqual([first.id, last.id]);
    expect(expand()[0]?.start).toBe(dayStartMs('2027-02-01', TZ));
    expect(expand()[1]?.start).toBe(dayStartMs('2027-02-28', TZ));
  });

  it('tarefa com hora entra pelo instante e a cancelada fica fora', () => {
    const timed = tasks.create(ctx, {
      title: 'Com hora',
      dueAt: zonedDateTimeToInstant('2027-02-10', '14:00', TZ),
    });
    tasks.create(ctx, {
      title: 'Antes da janela',
      dueAt: zonedDateTimeToInstant('2027-01-31', '23:00', TZ),
    });
    const done = tasks.create(ctx, { title: 'Concluída', dueDate: '2027-02-11' });
    tasks.complete(ctx, done.id, { baseRevision: done.revision });
    const cancelled = tasks.create(ctx, { title: 'Cancelada', dueDate: '2027-02-12' });
    tasks.update(ctx, cancelled.id, { baseRevision: cancelled.revision, status: 'cancelled' });

    const items = expand();
    expect(items.map((item) => item.id)).toEqual([timed.id, done.id]);
    expect(items[0]).toMatchObject({ allDay: false, start: timed.dueAt });
    expect(items[1]).toMatchObject({ allDay: true, meta: { status: 'done' } });
  });

  it('devolve no máximo o teto da fonte, na ordem da grade', () => {
    const expected: string[] = [];
    for (let day = 1; day <= 6; day += 1) {
      const date = `2027-02-${String(day).padStart(2, '0')}`;
      const timed = tasks.create(ctx, {
        title: `Com hora ${String(day)}`,
        dueAt: zonedDateTimeToInstant(date, '14:00', TZ),
      });
      const allDay = tasks.create(ctx, { title: `Dia ${String(day)}`, dueDate: date });
      expected.push(allDay.id, timed.id);
    }

    expect(expand(5).map((item) => item.id)).toEqual(expected.slice(0, 6));
  });
});
