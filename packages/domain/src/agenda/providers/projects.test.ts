import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ProjectDetail, ProjectStatusKind } from '@cupula/contracts';
import { newId, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { dayStartMs, zonedDateTimeToInstant } from '../../calendar-time.ts';
import { Core } from '../../core.ts';
import { silentLogger, userCtx } from '../../ctx.ts';
import type { Ctx } from '../../ctx.ts';
import { createRegistry } from '../../entities.ts';
import { createRecurrenceWork } from '../../recurrence.ts';
import { cleanup, openVault, rawHandle } from '../../test-helpers.ts';
import type { OpenVault } from '../../test-helpers.ts';
import { createCupolasService } from '../../services/cupolas.ts';
import { createProjectStatusesService } from '../../services/project-statuses.ts';
import { createProjectsService } from '../../services/projects.ts';
import type { ProjectsService } from '../../services/projects.ts';
import type { AgendaBudget, AgendaRange } from '../registry.ts';
import { createProjectsProvider } from './projects.ts';

/**
 * Provedor "Projetos" do feed (contrato da fase 6, 2.7 e I2): prazo final e marcos como
 * marcadores de dia inteiro na paleta do projeto, com o tipo `cancelled` fora do calendário.
 */

const TZ = 'America/Sao_Paulo';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let projects: ProjectsService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'arquivos-provedor-projetos')),
    filesKey: Buffer.alloc(32, 11),
    dbKey: Buffer.alloc(32, 12),
    logger: silentLogger,
    now: env.clock.now,
  });
  projects = createProjectsService(core);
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

function expand(who: Ctx = ctx, from = '2027-02-01', to = '2027-03-01') {
  const budget: AgendaBudget = { limit: 100, remaining: 100, work: createRecurrenceWork(100) };
  return createProjectsProvider(core).expand(who, range(from, to), budget);
}

/** Cúpula "Casa" e projeto "Reforma da cozinha" com o marco "Demolição". */
function fixture(): {
  readonly cupolaId: string;
  readonly project: ProjectDetail;
  readonly milestoneId: string;
} {
  const cupola = createCupolasService(core).create(ctx, { name: 'Casa' });
  const project = projects.create(ctx, {
    cupolaId: cupola.id,
    name: 'Reforma da cozinha',
    palette: 'amber',
    dueDay: '2027-02-10',
  });
  const milestone = projects.addMilestone(ctx, project.id, {
    title: 'Demolição',
    day: '2027-02-05',
  });
  return { cupolaId: cupola.id, project, milestoneId: milestone.id };
}

function statusIdOf(cupolaId: string, kind: ProjectStatusKind): string {
  const status = createProjectStatusesService(core)
    .list(ctx, cupolaId)
    .items.find((item) => item.kind === kind);
  if (status === undefined) {
    throw new Error(`faltou o status ${kind}`);
  }
  return status.id;
}

describe('provedor "Projetos" do feed (2.7 e I2)', () => {
  it('devolve prazo final e marco como marcadores de dia inteiro', () => {
    const { project, milestoneId } = fixture();

    expect(expand()).toEqual([
      {
        kind: 'project',
        id: milestoneId,
        occurrenceAt: dayStartMs('2027-02-05', TZ),
        title: 'Reforma da cozinha · Demolição',
        start: dayStartMs('2027-02-05', TZ),
        end: dayStartMs('2027-02-06', TZ),
        allDay: true,
        timeZone: TZ,
        palette: 'amber',
        icon: 'folder-kanban',
        sourceId: null,
        navigable: true,
        meta: {
          projectId: project.id,
          projectName: 'Reforma da cozinha',
          milestoneId,
          projectItem: 'milestone',
        },
      },
      {
        kind: 'project',
        id: project.id,
        occurrenceAt: dayStartMs('2027-02-10', TZ),
        title: 'Reforma da cozinha',
        start: dayStartMs('2027-02-10', TZ),
        end: dayStartMs('2027-02-11', TZ),
        allDay: true,
        timeZone: TZ,
        palette: 'amber',
        icon: 'folder-kanban',
        sourceId: null,
        navigable: true,
        meta: {
          projectId: project.id,
          projectName: 'Reforma da cozinha',
          projectItem: 'deadline',
        },
      },
    ]);
  });

  it('cancelado sai dos marcadores e concluído continua no histórico', () => {
    const { cupolaId, project } = fixture();
    const cancelledId = statusIdOf(cupolaId, 'cancelled');
    const doneId = statusIdOf(cupolaId, 'done');
    const current = projects.get(ctx, project.id);

    projects.update(ctx, project.id, current.revision, { statusId: cancelledId });
    expect(expand()).toEqual([]);

    const reopened = projects.update(ctx, project.id, projects.get(ctx, project.id).revision, {
      statusId: doneId,
    });
    expect(reopened.status.kind).toBe('done');
    expect(expand().map((item) => [item.meta.projectItem, item.id])).toEqual([
      ['milestone', expect.any(String)],
      ['deadline', project.id],
    ]);
  });

  it('não mostra projeto de cúpula de que a pessoa não é membro', () => {
    fixture();

    // Usuário sintético no mesmo banco, sem sessão (6.7): não vê a cúpula alheia.
    const strangerId = newId();
    const now = env.clock.now();
    handle.db
      .insert(users)
      .values({ id: strangerId, displayName: 'Outra pessoa', createdAt: now, updatedAt: now })
      .run();
    const strangerCtx = userCtx(strangerId, 'req-teste', env.clock.now);

    expect(expand()).toHaveLength(2);
    expect(expand(strangerCtx)).toEqual([]);
  });

  it('ignora marco e prazo fora da janela do feed', () => {
    fixture();
    expect(expand(ctx, '2027-03-01', '2027-04-01')).toEqual([]);
  });

  it('inclui o prazo e o marco nas bordas da janela', () => {
    const cupola = createCupolasService(core).create(ctx, { name: 'Casa' });
    const first = projects.create(ctx, {
      cupolaId: cupola.id,
      name: 'Primeiro dia',
      palette: 'blue',
      dueDay: '2027-02-01',
    });
    const last = projects.create(ctx, {
      cupolaId: cupola.id,
      name: 'Último dia',
      palette: 'blue',
      dueDay: '2027-03-01',
    });
    const milestone = projects.addMilestone(ctx, last.id, {
      title: 'Fim',
      day: '2027-02-28',
    });

    expect(expand().map((item) => [item.id, item.meta.projectItem])).toEqual([
      [first.id, 'deadline'],
      [milestone.id, 'milestone'],
    ]);
    expect(expand()).toHaveLength(2);
  });
});
