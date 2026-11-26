import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  newId,
  dreamLinks,
  people,
  personDates,
  users,
  travelReservations,
  travelTrips,
} from '@cupula/db';
import { cupolaMembers, cupolas } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createCupolasService } from './cupolas.ts';
import { createDreamsService } from './dreams.ts';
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
  pendFor(ctx, entityType, entityId, title);
}

function pendFor(who: Ctx, entityType: ReminderItemType, entityId: string, title = 'Aviso'): void {
  reminders.createForOccurrence(who, {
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

interface TravelFixture {
  readonly tripId: string;
  readonly reservationId: string;
}

function travelFixture(cupolaId: string | null = null): TravelFixture {
  const tripId = newId();
  const reservationId = newId();
  const now = env.clock.now();
  handle.db
    .insert(travelTrips)
    .values({
      id: tripId,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      cupolaId,
      name: 'Lisboa e Porto 2027',
      status: 'planning',
      startDay: '2027-02-05',
      endDay: '2027-02-09',
      timeZone: 'Europe/Lisbon',
      revision: 1,
    })
    .run();
  handle.db
    .insert(travelReservations)
    .values({
      id: reservationId,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      tripId,
      type: 'flight',
      title: 'Voo TP123',
      startAt: now + 24 * 60 * MINUTE_MS,
      endAt: now + 26 * 60 * MINUTE_MS,
      timeZone: 'Europe/Lisbon',
      place: 'Lisboa',
      status: 'confirmed',
      paid: false,
      revision: 1,
    })
    .run();
  return { tripId, reservationId };
}

function updateReservation(
  reservationId: string,
  values: Partial<typeof travelReservations.$inferInsert>,
): void {
  handle.db
    .update(travelReservations)
    .set(values)
    .where(eq(travelReservations.id, reservationId))
    .run();
}

function updateTrip(tripId: string, values: Partial<typeof travelTrips.$inferInsert>): void {
  handle.db.update(travelTrips).set(values).where(eq(travelTrips.id, tripId)).run();
}

function addMember(cupolaId: string, userId: string): void {
  const now = env.clock.now();
  handle.db
    .insert(cupolaMembers)
    .values({
      id: newId(),
      cupolaId,
      userId,
      role: 'viewer',
      revision: 1,
      createdAt: now,
      updatedAt: now,
    })
    .run();
}

function tripCupola(): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(cupolas)
    .values({ id, userId: ctx.userId, name: 'Casa', createdAt: now, updatedAt: now, revision: 1 })
    .run();
  addMember(id, ctx.userId);
  return id;
}

describe('link e fonte do sino de reserva (fase 8, 2.14 e I2)', () => {
  it('a fonte lista a reserva e o aviso abre a viagem na aba de reservas', () => {
    const { tripId, reservationId } = travelFixture();
    pend('travel_reservation', reservationId, 'Voo TP123 · Lisboa');

    expect(
      reminders.list(ctx, { limit: 100, source: 'travel_reservation' }).items.map((row) => row.id),
    ).toHaveLength(1);

    expect(reminders.fireDue(ctx)).toEqual({ fired: 1 });
    expect(notifications.list(ctx, { limit: 10, unreadOnly: false }).items[0]).toMatchObject({
      title: 'Voo TP123 · Lisboa',
      link: `/viagens/${tripId}?aba=reservas&reserva=${reservationId}`,
    });
  });

  it('reserva apagada ou cancelada não avisa e sai da pendência', () => {
    const deleted = travelFixture();
    pend('travel_reservation', deleted.reservationId);
    updateReservation(deleted.reservationId, { deletedAt: env.clock.now() });

    expect(reminders.fireDue(ctx)).toEqual({ fired: 0 });
    expect(pendingRows()).toEqual([]);

    const cancelled = travelFixture();
    pend('travel_reservation', cancelled.reservationId);
    updateReservation(cancelled.reservationId, { status: 'cancelled' });

    expect(reminders.fireDue(ctx)).toEqual({ fired: 0 });
    expect(pendingRows()).toEqual([]);
    expect(notifications.list(ctx, { limit: 10, unreadOnly: false }).items).toEqual([]);
  });

  it('viagem apagada, cancelada ou com o sino desligado não avisa', () => {
    for (const values of [
      { deletedAt: env.clock.now() },
      { status: 'cancelled' as const },
      { remindEnabled: false },
    ]) {
      const { tripId, reservationId } = travelFixture();
      pend('travel_reservation', reservationId);
      updateTrip(tripId, values);

      expect(reminders.fireDue(ctx)).toEqual({ fired: 0 });
      expect(pendingRows()).toEqual([]);
    }
  });

  it('o membro da cúpula é avisado e quem foi removido deixa de ser', () => {
    const cupolaId = tripCupola();
    const { reservationId } = travelFixture(cupolaId);
    const memberId = newId();
    const now = env.clock.now();
    handle.db
      .insert(users)
      .values({ id: memberId, displayName: 'Membro', createdAt: now, updatedAt: now })
      .run();
    const member = userCtx(memberId, 'req-teste', env.clock.now);
    addMember(cupolaId, memberId);

    pend('travel_reservation', reservationId);
    pendFor(member, 'travel_reservation', reservationId);

    expect(reminders.fireDue(member)).toEqual({ fired: 1 });
    expect(reminders.fireDue(ctx)).toEqual({ fired: 1 });

    pendFor(member, 'travel_reservation', reservationId);
    handle.db
      .update(cupolaMembers)
      .set({ deletedAt: env.clock.now() })
      .where(eq(cupolaMembers.userId, memberId))
      .run();

    expect(reminders.fireDue(member)).toEqual({ fired: 0 });
    expect(pendingRows()).toEqual([]);
  });

  it('a área da viagem limpa a pendência de todos pela interface do sino', () => {
    const { reservationId } = travelFixture();

    pend('travel_reservation', reservationId);
    expect(reminders.clearPendingForItemEverywhere('travel_reservation', reservationId)).toBe(1);
    env.clock.advance(MINUTE_MS);
    expect(reminders.clearPendingForItemEverywhere('travel_reservation', reservationId)).toBe(0);
  });
});

describe('fonte dream_realized do sino (2.13)', () => {
  function seedDreamLink(dreamId: string, userId: string): string {
    const id = newId();
    const now = env.clock.now();
    handle.db
      .insert(dreamLinks)
      .values({
        id,
        userId,
        createdAt: now,
        updatedAt: now,
        dreamId,
        targetType: 'goal',
        targetId: newId(),
        suggestionDismissedAt: null,
        revision: 1,
      })
      .run();
    return id;
  }

  it('membro removido da cúpula não recebe o aviso de realizado', () => {
    const cupola = createCupolasService(core).create(ctx, { name: 'Casa' });
    const dream = createDreamsService(core).create(ctx, {
      title: 'Casa de pedra',
      cupolaId: cupola.id,
    });
    const linkId = seedDreamLink(dream.id, ctx.userId);
    const memberId = newId();
    const now = env.clock.now();
    handle.db
      .insert(users)
      .values({ id: memberId, displayName: 'Membro', createdAt: now, updatedAt: now })
      .run();
    const member = userCtx(memberId, 'req-teste', env.clock.now);
    addMember(cupola.id, memberId);

    pendFor(member, 'dream_realized', linkId, 'Marcar como realizado?');
    expect(reminders.fireDue(member)).toEqual({ fired: 1 });

    env.clock.advance(MINUTE_MS);
    pendFor(member, 'dream_realized', linkId, 'Marcar como realizado?');
    handle.db
      .update(cupolaMembers)
      .set({ deletedAt: env.clock.now() })
      .where(eq(cupolaMembers.userId, memberId))
      .run();

    expect(reminders.fireDue(member)).toEqual({ fired: 0 });
    expect(reminders.list(member, { limit: 100, status: 'pending' }).items).toEqual([]);
  });
});
