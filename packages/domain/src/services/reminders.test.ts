import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createCupolasService } from './cupolas.ts';
import { createNotificationsService } from './notifications.ts';
import { createProjectStatusesService } from './project-statuses.ts';
import { createProjectsService } from './projects.ts';
import { createRemindersService } from './reminders.ts';
import type { RemindersService } from './reminders.ts';

/**
 * Lembretes de projeto (contrato da fase 6, 2.9 e I5): a fonte `project` do filtro cobre o
 * prazo e o marco, o sino do prazo/marco abre `/projetos/<id>` e item apagado, concluído ou
 * cancelado não avisa — mesmo quando a pendente foi criada antes do fechamento.
 */

const MINUTE_MS = 60_000;

let env: OpenVault;
let handle: Awaited<ReturnType<typeof rawHandle>>;
let core: Core;
let ctx: Ctx;
let reminders: RemindersService;
let notifications: ReturnType<typeof createNotificationsService>;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'arquivos-lembretes-teste')),
    filesKey: Buffer.alloc(32, 15),
    dbKey: Buffer.alloc(32, 16),
    logger: silentLogger,
    now: env.clock.now,
  });
  reminders = createRemindersService(core);
  notifications = createNotificationsService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

interface ProjectFixture {
  readonly projectId: string;
  readonly milestoneId: string;
  readonly cancelledStatusId: string;
  readonly doneStatusId: string;
}

function projectFixture(): ProjectFixture {
  const cupola = createCupolasService(core).create(ctx, { name: 'Casa' });
  const projects = createProjectsService(core);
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
  const statuses = createProjectStatusesService(core).list(ctx, project.cupolaId).items;
  const kindId = (kind: 'done' | 'cancelled'): string => {
    const status = statuses.find((item) => item.kind === kind);
    if (status === undefined) throw new Error(`faltou o status ${kind}`);
    return status.id;
  };
  return {
    projectId: project.id,
    milestoneId: milestone.id,
    doneStatusId: kindId('done'),
    cancelledStatusId: kindId('cancelled'),
  };
}

/** Lembrete de ocorrência, como o horizonte cria: vencido agora, ocorrência no futuro. */
function pend(
  entityType: 'project' | 'project_milestone',
  entityId: string,
  title = 'Aviso',
): void {
  reminders.createForOccurrence(ctx, {
    title,
    dueAt: env.clock.now() - MINUTE_MS,
    occurrenceAt: env.clock.now() + 24 * 60 * MINUTE_MS,
    entityType,
    entityId,
  });
}

function pendingRows(): ReturnType<RemindersService['list']>['items'] {
  return reminders.list(ctx, { limit: 100, status: 'pending' }).items;
}

describe('fonte project no filtro de lembretes (2.9)', () => {
  it('a fonte project lista o prazo e o marco', () => {
    const { projectId, milestoneId } = projectFixture();
    pend('project', projectId, 'Reforma da cozinha');
    pend('project_milestone', milestoneId, 'Reforma da cozinha · Demolição');

    const rows = reminders.list(ctx, { limit: 100, source: 'project' }).items;
    expect(rows.map((row) => row.entityType).sort()).toEqual(['project', 'project_milestone']);
    expect(rows.map((row) => row.entityId).sort()).toEqual([projectId, milestoneId].sort());
  });
});

describe('link da notificação de projeto (2.9 e I5)', () => {
  it('o aviso do prazo abre o projeto', () => {
    const { projectId } = projectFixture();
    pend('project', projectId, 'Reforma da cozinha');

    expect(reminders.fireDue(ctx)).toEqual({ fired: 1 });
    expect(notifications.list(ctx, { limit: 10, unreadOnly: false }).items[0]).toMatchObject({
      title: 'Reforma da cozinha',
      link: `/projetos/${projectId}`,
    });
  });

  it('o aviso do marco abre o projeto dele', () => {
    const { projectId, milestoneId } = projectFixture();
    pend('project_milestone', milestoneId, 'Reforma da cozinha · Demolição');

    expect(reminders.fireDue(ctx)).toEqual({ fired: 1 });
    expect(notifications.list(ctx, { limit: 10, unreadOnly: false }).items[0]).toMatchObject({
      title: 'Reforma da cozinha · Demolição',
      link: `/projetos/${projectId}`,
    });
  });
});

describe('item apagado ou fechado não avisa (I5)', () => {
  it('projeto apagado antes do disparo descarta a pendente', () => {
    const { projectId } = projectFixture();
    pend('project', projectId);
    createProjectsService(core).remove(ctx, projectId);

    expect(reminders.fireDue(ctx)).toEqual({ fired: 0 });
    expect(pendingRows()).toEqual([]);
    expect(notifications.list(ctx, { limit: 10, unreadOnly: false }).items).toEqual([]);
  });

  it('marco apagado antes do disparo descarta a pendente', () => {
    const { projectId, milestoneId } = projectFixture();
    pend('project_milestone', milestoneId);
    createProjectsService(core).removeMilestone(ctx, projectId, milestoneId);

    expect(reminders.fireDue(ctx)).toEqual({ fired: 0 });
    expect(pendingRows()).toEqual([]);
  });

  describe('limpeza de pendentes não mexe em aviso já apagado (2.11)', () => {
    it('a segunda limpeza não conta nem regrava a pendente apagada', () => {
      const { projectId } = projectFixture();
      pend('project', projectId);

      expect(reminders.clearPendingForItemEverywhere('project', projectId)).toBe(1);
      env.clock.advance(MINUTE_MS);
      expect(reminders.clearPendingForItemEverywhere('project', projectId)).toBe(0);
    });
  });

  it('projeto concluído ou cancelado antes do disparo não avisa', () => {
    const { projectId, doneStatusId, cancelledStatusId } = projectFixture();
    const projects = createProjectsService(core);
    pend('project', projectId);

    // Concluído depois de a pendente nascer: o disparo confere o estado atual (I5).
    projects.update(ctx, projectId, projects.get(ctx, projectId).revision, {
      statusId: doneStatusId,
    });
    expect(reminders.fireDue(ctx)).toEqual({ fired: 0 });
    expect(pendingRows()).toEqual([]);

    // O mesmo vale para cancelado, com a pendente recriada.
    projects.update(ctx, projectId, projects.get(ctx, projectId).revision, {
      statusId: cancelledStatusId,
    });
    pend('project', projectId);
    expect(reminders.fireDue(ctx)).toEqual({ fired: 0 });
    expect(pendingRows()).toEqual([]);
  });
});
