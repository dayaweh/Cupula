import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_PROJECT_STATUSES,
  cupolaMembers,
  cupolas,
  dreamLinks,
  newId,
  projectStatuses,
  reminders as remindersTable,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { addDays, dayStartMs, formatDay, zonedDateTimeToInstant } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createDreamBoardsService } from './dream-boards.ts';
import type { DreamBoardsService } from './dream-boards.ts';
import { createDreamsService } from './dreams.ts';
import type { DreamsService } from './dreams.ts';
import { createGoalsService } from './goals.ts';
import type { GoalsService } from './goals.ts';
import { createNotificationsService } from './notifications.ts';
import type { NotificationsService } from './notifications.ts';
import { createProjectsService } from './projects.ts';
import type { ProjectsService } from './projects.ts';
import { refreshReminderHorizon } from './reminder-horizon.ts';
import type { ReminderHorizonResult } from './reminder-horizon.ts';
import { createRemindersService } from './reminders.ts';
import type { RemindersService } from './reminders.ts';
import { createSettingsService } from './settings.ts';
import type { SettingsService } from './settings.ts';
import { createTravelPlacesService } from './travel-places.ts';
import type { TravelPlacesService } from './travel-places.ts';
import { createTravelTripsService } from './travel-trips.ts';
import type { TravelTripsService } from './travel-trips.ts';

const TZ = 'America/Sao_Paulo';
const DAY_MS = 24 * 60 * 60_000;
const MONTHLY_TITLE = 'Faz um mês que você não visita seu Quadro dos Sonhos';
const QUARTERLY_TITLE = 'Faz três meses que você não visita seu Quadro dos Sonhos';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let dreams: DreamsService;
let boards: DreamBoardsService;
let settings: SettingsService;
let goals: GoalsService;
let projects: ProjectsService;
let trips: TravelTripsService;
let places: TravelPlacesService;
let reminders: RemindersService;
let notifications: NotificationsService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-sino-sonhos')),
    filesKey: Buffer.alloc(32, 81),
    dbKey: Buffer.alloc(32, 82),
    logger: silentLogger,
    now: env.clock.now,
  });
  dreams = createDreamsService(core);
  boards = createDreamBoardsService(core);
  settings = createSettingsService(core);
  settings.patch(ctx, { review: { reminder: { enabled: false, weekday: 0, time: '18:00' } } });
  goals = createGoalsService(core);
  projects = createProjectsService(core);
  trips = createTravelTripsService(core);
  places = createTravelPlacesService(core);
  reminders = createRemindersService(core);
  notifications = createNotificationsService(core);
  handle.db.update(users).set({ timezone: TZ }).where(eq(users.id, ctx.userId)).run();
});

afterEach(() => {
  handle.close();
  cleanup();
});

function today(): string {
  return formatDay(env.clock.now(), TZ);
}

function syntheticUser(displayName: string): Ctx {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(users)
    .values({ id, displayName, timezone: TZ, createdAt: now, updatedAt: now })
    .run();
  const userCtxValue = userCtx(id, 'req-membro', env.clock.now);
  settings.patch(userCtxValue, {
    review: { reminder: { enabled: false, weekday: 0, time: '18:00' } },
  });
  return userCtxValue;
}

function seedCupola(
  owner: Ctx,
  members: readonly { readonly ctx: Ctx; readonly role: 'owner' | 'editor' | 'viewer' }[],
): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(cupolas)
    .values({
      id,
      userId: owner.userId,
      name: 'Casa',
      isPersonal: false,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    })
    .run();
  for (const member of members) {
    handle.db
      .insert(cupolaMembers)
      .values({
        id: newId(),
        userId: member.ctx.userId,
        cupolaId: id,
        role: member.role,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      })
      .run();
  }
  DEFAULT_PROJECT_STATUSES.forEach((status, position) => {
    handle.db
      .insert(projectStatuses)
      .values({
        id: newId(),
        userId: owner.userId,
        cupolaId: id,
        name: status.name,
        kind: status.kind,
        palette: status.palette,
        position,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      })
      .run();
  });
  return id;
}

function seedDreamLink(
  dreamId: string,
  targetType: 'goal' | 'project' | 'travel_trip' | 'travel_place',
  targetId: string,
  options: { readonly userId?: string; readonly dismissedAt?: number | null } = {},
): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(dreamLinks)
    .values({
      id,
      userId: options.userId ?? ctx.userId,
      createdAt: now,
      updatedAt: now,
      dreamId,
      targetType,
      targetId,
      suggestionDismissedAt: options.dismissedAt ?? null,
      revision: 1,
    })
    .run();
  return id;
}

function takenReminders(user: Ctx = ctx) {
  return handle.db
    .select()
    .from(remindersTable)
    .where(eq(remindersTable.userId, user.userId))
    .all();
}

function titles(user: Ctx = ctx): string[] {
  return reminders.list(user, { limit: 100 }).items.map((item) => item.title);
}

function refresh(user: Ctx = ctx): ReminderHorizonResult {
  return refreshReminderHorizon(core, user);
}

describe('sino: revisitar o quadro (2.13)', () => {
  it('cria o aviso mensal às 09:00 do dia em que vence o intervalo', () => {
    settings.patch(ctx, { dreams: { revisit: 'monthly' } });
    boards.ensureMain(ctx);
    boards.visit(ctx);
    const visitDay = today();

    env.clock.advance(30 * DAY_MS);
    const result = refresh();

    expect(result.created).toBe(1);
    const dueDay = addDays(visitDay, 30);
    const rows = takenReminders();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      entityType: 'dream_revisit',
      entityId: ctx.userId,
      title: MONTHLY_TITLE,
      dueAt: zonedDateTimeToInstant(dueDay, '09:00', TZ),
      occurrenceAt: dayStartMs(dueDay, TZ),
    });
  });

  it('cria o aviso trimestral só no dia em que vence o intervalo', () => {
    settings.patch(ctx, { dreams: { revisit: 'quarterly' } });
    boards.ensureMain(ctx);
    boards.visit(ctx);
    const visitDay = today();

    env.clock.advance(61 * DAY_MS);
    expect(refresh().created).toBe(0);
    expect(titles()).toEqual([]);

    env.clock.advance(29 * DAY_MS);
    expect(refresh().created).toBe(1);
    expect(titles()).toEqual([QUARTERLY_TITLE]);
    expect(takenReminders()[0]?.dueAt).toBe(
      zonedDateTimeToInstant(addDays(visitDay, 90), '09:00', TZ),
    );
  });

  it('cria o aviso atrasado quando o dia devido passou com o app fechado', () => {
    settings.patch(ctx, { dreams: { revisit: 'quarterly' } });
    boards.ensureMain(ctx);
    boards.visit(ctx);
    const visitDay = today();

    env.clock.advance(95 * DAY_MS);
    expect(refresh().created).toBe(1);
    expect(takenReminders()[0]?.dueAt).toBe(
      zonedDateTimeToInstant(addDays(visitDay, 90), '09:00', TZ),
    );
  });

  it('não cria nada com o lembrete desligado, que é o padrão', () => {
    expect(settings.get(ctx).dreams.revisit).toBe('off');
    settings.patch(ctx, { dreams: { revisit: 'off' } });
    boards.ensureMain(ctx);
    boards.visit(ctx);

    env.clock.advance(30 * DAY_MS);

    expect(refresh().created).toBe(0);
    expect(titles()).toEqual([]);
  });

  it('conta da ativação quando o quadro nunca foi visitado', () => {
    settings.patch(ctx, { dreams: { revisit: 'monthly' } });
    const activationDay = today();

    env.clock.advance(30 * DAY_MS);
    expect(refresh().created).toBe(1);
    expect(takenReminders()[0]?.dueAt).toBe(
      zonedDateTimeToInstant(addDays(activationDay, 30), '09:00', TZ),
    );
  });

  it('visitar o quadro limpa a pendência', () => {
    settings.patch(ctx, { dreams: { revisit: 'monthly' } });
    boards.ensureMain(ctx);
    boards.visit(ctx);
    env.clock.advance(30 * DAY_MS);
    expect(refresh().created).toBe(1);

    env.clock.advance(1 * DAY_MS);
    boards.visit(ctx);
    const result = refresh();

    expect(result.created).toBe(0);
    expect(titles()).toEqual([]);
  });

  it('o aviso do sino abre /sonhos', () => {
    settings.patch(ctx, { dreams: { revisit: 'monthly' } });
    boards.ensureMain(ctx);
    boards.visit(ctx);
    env.clock.advance(30 * DAY_MS);
    refresh();

    env.clock.advance(1 * DAY_MS);
    expect(reminders.fireDue(ctx).fired).toBe(1);

    expect(notifications.list(ctx, { limit: 10, unreadOnly: false }).items[0]).toMatchObject({
      title: MONTHLY_TITLE,
      link: '/sonhos',
    });
  });
});

describe('sino: sugestão de realizado (2.13)', () => {
  it('uma ocorrência por par sonho e meta cumprida, às 09:00 do dia seguinte', () => {
    const dream = dreams.create(ctx, { title: 'Casa de pedra' });
    const goal = goals.create(ctx, { title: 'Juntar a entrada', kind: 'boolean' });
    goals.complete(ctx, goal.id);
    const linkId = seedDreamLink(dream.id, 'goal', goal.id);
    const completionDay = today();

    expect(refresh().created).toBe(1);

    const rows = takenReminders();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      entityType: 'dream_realized',
      entityId: linkId,
      title: "Você concluiu a meta 'Juntar a entrada'. Marcar 'Casa de pedra' como realizado?",
      dueAt: zonedDateTimeToInstant(addDays(completionDay, 1), '09:00', TZ),
    });
    expect(rows[0]?.occurrenceAt).toBe(dayStartMs(addDays(completionDay, 1), TZ));
  });

  it('o aviso do sino abre o sonho', () => {
    const dream = dreams.create(ctx, { title: 'Casa de pedra' });
    const goal = goals.create(ctx, { title: 'Juntar a entrada', kind: 'boolean' });
    goals.complete(ctx, goal.id);
    seedDreamLink(dream.id, 'goal', goal.id);
    refresh();

    env.clock.advance(2 * DAY_MS);
    expect(reminders.fireDue(ctx).fired).toBe(1);

    expect(notifications.list(ctx, { limit: 10, unreadOnly: false }).items[0]?.link).toBe(
      `/sonhos/sonho/${dream.id}`,
    );
  });

  it('a sugestão dispensada não vira aviso', () => {
    const dream = dreams.create(ctx, { title: 'Casa de pedra' });
    const goal = goals.create(ctx, { title: 'Juntar a entrada', kind: 'boolean' });
    goals.complete(ctx, goal.id);
    seedDreamLink(dream.id, 'goal', goal.id, { dismissedAt: env.clock.now() });

    expect(refresh().created).toBe(0);
    expect(titles()).toEqual([]);
  });

  it('não repete o aviso em duas rodadas do horizonte', () => {
    const dream = dreams.create(ctx, { title: 'Casa de pedra' });
    const goal = goals.create(ctx, { title: 'Juntar a entrada', kind: 'boolean' });
    goals.complete(ctx, goal.id);
    seedDreamLink(dream.id, 'goal', goal.id);

    expect(refresh().created).toBe(1);
    env.clock.advance(60 * 60_000);
    expect(refresh().created).toBe(0);
    expect(takenReminders()).toHaveLength(1);
  });

  it('dispensar a sugestão limpa a pendência', () => {
    const dream = dreams.create(ctx, { title: 'Casa de pedra' });
    const goal = goals.create(ctx, { title: 'Juntar a entrada', kind: 'boolean' });
    goals.complete(ctx, goal.id);
    const linkId = seedDreamLink(dream.id, 'goal', goal.id);
    expect(refresh().created).toBe(1);

    handle.db
      .update(dreamLinks)
      .set({ suggestionDismissedAt: env.clock.now() })
      .where(eq(dreamLinks.id, linkId))
      .run();

    expect(refresh().removed).toBe(1);
    expect(titles()).toEqual([]);
  });

  it('apagar a ligação limpa a pendência', () => {
    const dream = dreams.create(ctx, { title: 'Casa de pedra' });
    const goal = goals.create(ctx, { title: 'Juntar a entrada', kind: 'boolean' });
    goals.complete(ctx, goal.id);
    const linkId = seedDreamLink(dream.id, 'goal', goal.id);
    expect(refresh().created).toBe(1);

    handle.db
      .update(dreamLinks)
      .set({ deletedAt: env.clock.now() })
      .where(eq(dreamLinks.id, linkId))
      .run();

    expect(refresh().removed).toBe(1);
    expect(titles()).toEqual([]);
  });

  it('sonho já realizado não gera aviso', () => {
    const dream = dreams.create(ctx, { title: 'Casa de pedra' });
    const goal = goals.create(ctx, { title: 'Juntar a entrada', kind: 'boolean' });
    goals.complete(ctx, goal.id);
    seedDreamLink(dream.id, 'goal', goal.id);
    dreams.realize(ctx, dream.id, { day: today() });

    expect(refresh().created).toBe(0);
  });

  it('viagem concluída sugere no dia seguinte ao fim da viagem', () => {
    const dream = dreams.create(ctx, { title: 'Casa de pedra' });
    const endDay = addDays(today(), -1);
    const trip = trips.create(ctx, {
      name: 'Serra da Canastra',
      startDay: addDays(endDay, -3),
      endDay,
    });
    seedDreamLink(dream.id, 'travel_trip', trip.id);

    expect(refresh().created).toBe(1);
    const rows = takenReminders();
    expect(rows[0]).toMatchObject({
      title: "Você concluiu a viagem 'Serra da Canastra'. Marcar 'Casa de pedra' como realizado?",
      dueAt: zonedDateTimeToInstant(today(), '09:00', TZ),
    });
  });

  it('lugar visitado sugere no dia seguinte à visita', () => {
    const dream = dreams.create(ctx, { title: 'Casa de pedra' });
    const visitedDay = addDays(today(), -1);
    const place = places.create(ctx, {
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
      countryCode: 'PT',
    });
    places.visit(ctx, place.id, { day: visitedDay });
    seedDreamLink(dream.id, 'travel_place', place.id);

    expect(refresh().created).toBe(1);
    expect(takenReminders()[0]).toMatchObject({
      title: "Você visitou 'Sintra'. Marcar 'Casa de pedra' como realizado?",
      dueAt: zonedDateTimeToInstant(today(), '09:00', TZ),
    });
  });

  it('projeto fechado sugere no dia seguinte ao fechamento', () => {
    const cupolaId = seedCupola(ctx, [{ ctx, role: 'owner' }]);
    const dream = dreams.create(ctx, { title: 'Casa de pedra' });
    const project = projects.create(ctx, { cupolaId, name: 'Reforma da casa' });
    const done = handle.db
      .select()
      .from(projectStatuses)
      .where(and(eq(projectStatuses.cupolaId, cupolaId), eq(projectStatuses.kind, 'done')))
      .get();
    projects.update(ctx, project.id, project.revision, { statusId: done?.id ?? '' });
    seedDreamLink(dream.id, 'project', project.id);
    const closedDay = today();

    expect(refresh().created).toBe(1);
    expect(takenReminders()[0]).toMatchObject({
      title: "Você fechou o projeto 'Reforma da casa'. Marcar 'Casa de pedra' como realizado?",
      dueAt: zonedDateTimeToInstant(addDays(closedDay, 1), '09:00', TZ),
    });
  });

  it('em cúpula, cada membro recebe o aviso da ligação que lê', () => {
    const owner = ctx;
    const member = syntheticUser('Sócia');
    const cupolaId = seedCupola(owner, [
      { ctx: owner, role: 'owner' },
      { ctx: member, role: 'editor' },
    ]);
    const dream = dreams.create(owner, { title: 'Casa da cúpula', cupolaId });
    const goal = goals.create(owner, { title: 'Juntar a entrada', kind: 'boolean' });
    goals.complete(owner, goal.id);
    seedDreamLink(dream.id, 'goal', goal.id, { userId: owner.userId });
    const endDay = addDays(today(), -1);
    const trip = trips.create(owner, {
      name: 'Serra',
      cupolaId,
      startDay: addDays(endDay, -3),
      endDay,
    });
    seedDreamLink(dream.id, 'travel_trip', trip.id, { userId: owner.userId });

    expect(refresh(owner).created).toBe(2);
    expect(refresh(member).created).toBe(1);
    expect(titles(member)).toEqual([
      "Você concluiu a viagem 'Serra'. Marcar 'Casa da cúpula' como realizado?",
    ]);
  });

  it('membro removido da cúpula perde o aviso de realizado na rodada seguinte', () => {
    const owner = ctx;
    const member = syntheticUser('Sócia');
    const cupolaId = seedCupola(owner, [
      { ctx: owner, role: 'owner' },
      { ctx: member, role: 'editor' },
    ]);
    const dream = dreams.create(owner, { title: 'Casa de pedra', cupolaId });
    const goal = goals.create(member, { title: 'Juntar a entrada', kind: 'boolean' });
    goals.complete(member, goal.id);
    seedDreamLink(dream.id, 'goal', goal.id, { userId: member.userId });
    expect(refresh(member).created).toBe(1);

    handle.db
      .update(cupolaMembers)
      .set({ deletedAt: env.clock.now() })
      .where(and(eq(cupolaMembers.cupolaId, cupolaId), eq(cupolaMembers.userId, member.userId)))
      .run();
    env.clock.advance(2 * DAY_MS);
    const result = refresh(member);

    expect(result.removed).toBe(1);
    expect(titles(member)).toEqual([]);
  });
});
