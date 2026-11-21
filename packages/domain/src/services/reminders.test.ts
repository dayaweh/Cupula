import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newId, people, personDates, users } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createCupolasService } from './cupolas.ts';
import { createNotificationsService } from './notifications.ts';
import { createPeopleService } from './people.ts';
import { createProjectStatusesService } from './project-statuses.ts';
import { createProjectsService } from './projects.ts';
import { createRemindersService } from './reminders.ts';
import type { ReminderItemType, RemindersService } from './reminders.ts';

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

function pend(entityType: ReminderItemType, entityId: string, title = 'Aviso'): void {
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

    projects.update(ctx, projectId, projects.get(ctx, projectId).revision, {
      statusId: doneStatusId,
    });
    expect(reminders.fireDue(ctx)).toEqual({ fired: 0 });
    expect(pendingRows()).toEqual([]);

    projects.update(ctx, projectId, projects.get(ctx, projectId).revision, {
      statusId: cancelledStatusId,
    });
    pend('project', projectId);
    expect(reminders.fireDue(ctx)).toEqual({ fired: 0 });
    expect(pendingRows()).toEqual([]);
  });
});

function personFixture(): { readonly personId: string; readonly dateId: string } {
  const helena = createPeopleService(core).create(ctx, {
    name: 'Helena Prado',
    birthday: { month: 1, day: 20, year: 1992 },
    dates: [{ label: 'Casamento', month: 1, day: 30, year: 2018, yearly: true }],
    contactEveryDays: 30,
  });
  const date = helena.dates[0];
  if (date === undefined) throw new Error('faltou a data');
  return { personId: helena.id, dateId: date.id };
}

function softDeletePerson(personId: string): void {
  handle.db.update(people).set({ deletedAt: env.clock.now() }).where(eq(people.id, personId)).run();
}

function softDeleteDate(dateId: string): void {
  handle.db
    .update(personDates)
    .set({ deletedAt: env.clock.now() })
    .where(eq(personDates.id, dateId))
    .run();
}

describe('link da notificação de pessoa (fase 7, 7.12)', () => {
  it('o aviso do aniversário e o da cadência abrem a pessoa na aba de datas', () => {
    const { personId } = personFixture();
    pend('person_birthday', personId, 'Aniversário · Helena Prado');
    pend('person_cadence', personId, 'Falar com Helena Prado');

    expect(reminders.fireDue(ctx)).toEqual({ fired: 2 });
    expect(notifications.list(ctx, { limit: 10, unreadOnly: false }).items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          title: 'Aniversário · Helena Prado',
          link: `/pessoas/${personId}?aba=datas`,
        }),
        expect.objectContaining({
          title: 'Falar com Helena Prado',
          link: `/pessoas/${personId}?aba=datas`,
        }),
      ]),
    );
  });

  it('o aviso da data abre a pessoa dona da data', () => {
    const { personId, dateId } = personFixture();
    pend('person_date', dateId, 'Casamento · Helena Prado');

    expect(reminders.fireDue(ctx)).toEqual({ fired: 1 });
    expect(notifications.list(ctx, { limit: 10, unreadOnly: false }).items[0]).toMatchObject({
      title: 'Casamento · Helena Prado',
      link: `/pessoas/${personId}?aba=datas`,
    });
  });
});

describe('pessoa ou data apagada não avisa (fase 7, 2.12)', () => {
  it('pessoa apagada descarta o aniversário e a cadência', () => {
    const { personId } = personFixture();
    pend('person_birthday', personId);
    pend('person_cadence', personId);
    softDeletePerson(personId);

    expect(reminders.fireDue(ctx)).toEqual({ fired: 0 });
    expect(pendingRows()).toEqual([]);
    expect(notifications.list(ctx, { limit: 10, unreadOnly: false }).items).toEqual([]);
  });

  it('data apagada descarta o aviso da data', () => {
    const { dateId } = personFixture();
    pend('person_date', dateId);
    softDeleteDate(dateId);

    expect(reminders.fireDue(ctx)).toEqual({ fired: 0 });
    expect(pendingRows()).toEqual([]);
  });

  it('data viva de pessoa apagada não avisa', () => {
    const { personId, dateId } = personFixture();
    pend('person_date', dateId);
    softDeletePerson(personId);

    expect(reminders.fireDue(ctx)).toEqual({ fired: 0 });
    expect(pendingRows()).toEqual([]);
  });

  it('pessoa de outro dono não avisa', () => {
    const strangerId = newId();
    handle.db
      .insert(users)
      .values({ id: strangerId, displayName: 'Outra pessoa', createdAt: 1, updatedAt: 1 })
      .run();
    const strangerCtx = userCtx(strangerId, 'req-teste', env.clock.now);
    const other = createPeopleService(core).create(strangerCtx, { name: 'Tomás Reis' });
    pend('person_birthday', other.id, 'Aniversário · Tomás Reis');

    expect(reminders.fireDue(ctx)).toEqual({ fired: 0 });
    expect(pendingRows()).toEqual([]);
    expect(notifications.list(ctx, { limit: 10, unreadOnly: false }).items).toEqual([]);
  });
});
