import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { goals as goalsTable, lifeAreas, newId, tags, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { DEFAULT_TIME_ZONE, formatDay } from '../calendar-time.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, ForbiddenError, NotFoundError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { refreshReminderHorizon } from './reminder-horizon.ts';
import { createRemindersService } from './reminders.ts';
import { createSettingsService } from './settings.ts';
import {
  createFakeImageSearchClient,
  FAKE_OPENVERSE_PNG,
} from '../test-support/dreams-fake-openverse.ts';
import type { FakeImageSearchClient } from '../test-support/dreams-fake-openverse.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createCupolasService } from './cupolas.ts';
import type { CupolasService } from './cupolas.ts';
import { createDreamBoardsService } from './dream-boards.ts';
import type { DreamBoardsService } from './dream-boards.ts';
import { createDreamImagesService } from './dream-images.ts';
import { createDreamLinksService } from './dream-links.ts';
import type { DreamLinksService } from './dream-links.ts';
import { createDreamsService } from './dreams.ts';
import type { DreamsService } from './dreams.ts';
import { createGoalsService } from './goals.ts';
import type { GoalsService } from './goals.ts';
import { createProjectsService } from './projects.ts';
import type { ProjectsService } from './projects.ts';
import { createSearchService } from './search.ts';
import type { SearchService } from './search.ts';
import { createTravelPlacesService } from './travel-places.ts';
import type { TravelPlacesService } from './travel-places.ts';
import { createTravelPhotosService } from './travel-photos.ts';
import type { TravelPhotosService } from './travel-photos.ts';
import { createTravelTripsService } from './travel-trips.ts';
import type { TravelTripsService } from './travel-trips.ts';

interface Fixture {
  readonly env: OpenVault;
  readonly handle: DatabaseHandle;
  readonly core: Core;
  readonly ctx: Ctx;
  readonly fake: FakeImageSearchClient;
  readonly activity: ActivityService;
  readonly cupolas: CupolasService;
  readonly dreams: DreamsService;
  readonly boards: DreamBoardsService;
  readonly goals: GoalsService;
  readonly projects: ProjectsService;
  readonly trips: TravelTripsService;
  readonly places: TravelPlacesService;
  readonly photos: TravelPhotosService;
  readonly links: DreamLinksService;
  readonly search: SearchService;
}

let fixture: Fixture;

async function openFixture(): Promise<Fixture> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-sonhos-ligacoes-teste')),
    filesKey: Buffer.alloc(32, 105),
    dbKey: Buffer.alloc(32, 106),
    logger: silentLogger,
    now: env.clock.now,
  });
  const fake = createFakeImageSearchClient();
  const goals = createGoalsService(core);
  const projects = createProjectsService(core);
  const trips = createTravelTripsService(core);
  const places = createTravelPlacesService(core);
  const images = createDreamImagesService(core, { client: fake.client });
  return {
    env,
    handle,
    core,
    ctx: env.ctx,
    fake,
    activity: createActivityService(core),
    cupolas: createCupolasService(core),
    dreams: createDreamsService(core),
    boards: createDreamBoardsService(core),
    goals,
    projects,
    trips,
    places,
    photos: createTravelPhotosService(core),
    links: createDreamLinksService(core, { goals, projects, trips, places, images }),
    search: createSearchService(core),
  };
}

beforeEach(async () => {
  fixture = await openFixture();
});

afterEach(() => {
  fixture.handle.close();
  cleanup();
});

function syntheticUser(displayName: string): Ctx {
  const id = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return userCtx(id, 'req-outra', fixture.env.clock.now);
}

function seedArea(ownerId: string, name = 'Lar'): string {
  const id = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db
    .insert(lifeAreas)
    .values({ id, userId: ownerId, name, createdAt: now, updatedAt: now, position: 0 })
    .run();
  return id;
}

function seedTag(ownerId: string, name: string): string {
  const id = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db
    .insert(tags)
    .values({
      id,
      userId: ownerId,
      name,
      nameKey: name.toLowerCase(),
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

describe('DreamLinksService: transformar', () => {
  it('transforma o sonho em meta com ligação, status e progresso', () => {
    const areaId = seedArea(fixture.ctx.userId);
    const dream = fixture.dreams.create(fixture.ctx, {
      title: 'Juntar a entrada da casa',
      lifeAreaId: areaId,
    });

    const updated = fixture.links.transform(fixture.ctx, dream.id, {
      target: 'goal',
      fields: { kind: 'numeric', unit: 'R$', startValue: 0, targetValue: 100_000 },
    });

    expect(updated.status).toBe('on_the_way');
    const items = fixture.links.list(fixture.ctx, dream.id).items;
    expect(items).toHaveLength(1);
    const link = items[0];
    expect(link).toMatchObject({
      targetType: 'goal',
      title: 'Juntar a entrada da casa',
      label: 'meta 0%',
      percent: 0,
      fulfilled: false,
      suggestionDismissedAt: null,
    });
    const goal = fixture.goals.get(fixture.ctx, link?.targetId ?? '');
    expect(goal).toMatchObject({
      title: 'Juntar a entrada da casa',
      lifeAreaId: areaId,
      kind: 'numeric',
    });
    expect(goal.dream).toEqual({ id: dream.id, title: 'Juntar a entrada da casa' });
  });

  it('transforma o sonho em projeto na cúpula pessoal do dono', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Reformar a cozinha' });

    fixture.links.transform(fixture.ctx, dream.id, { target: 'project', fields: {} });

    const items = fixture.links.list(fixture.ctx, dream.id).items;
    expect(items).toHaveLength(1);
    const link = items[0];
    expect(link).toMatchObject({
      targetType: 'project',
      title: 'Reformar a cozinha',
      label: 'projeto 0%',
      percent: 0,
      fulfilled: false,
    });
    const project = fixture.projects.get(fixture.ctx, link?.targetId ?? '');
    expect(project.name).toBe('Reformar a cozinha');
    expect(fixture.cupolas.get(fixture.ctx, project.cupolaId).isPersonal).toBe(true);
    expect(project.dream).toEqual({ id: dream.id, title: 'Reformar a cozinha' });
  });

  it('transforma o sonho em viagem sonho com área e tags herdadas', () => {
    const areaId = seedArea(fixture.ctx.userId, 'Viagem');
    const tagId = seedTag(fixture.ctx.userId, 'mar');
    const dream = fixture.dreams.create(fixture.ctx, {
      title: 'Lisboa e Porto',
      lifeAreaId: areaId,
      tagIds: [tagId],
    });

    fixture.links.transform(fixture.ctx, dream.id, {
      target: 'travel_trip',
      fields: { startDay: null, endDay: null },
    });

    const link = fixture.links.list(fixture.ctx, dream.id).items[0];
    expect(link).toMatchObject({
      targetType: 'travel_trip',
      title: 'Lisboa e Porto',
      label: 'viagem: sonho',
      percent: null,
      fulfilled: false,
    });
    const trip = fixture.trips.get(fixture.ctx, link?.targetId ?? '');
    expect(trip.name).toBe('Lisboa e Porto');
    expect(trip.status).toBe('dream');
    expect(trip.cupolaId).toBeNull();
    expect(trip.tagIds).toEqual([tagId]);
    expect(trip.lifeAreaId).toBe(areaId);
    expect(trip.page).not.toBeNull();
    expect(trip.dream).toEqual({ id: dream.id, title: 'Lisboa e Porto' });
  });

  it('transforma o sonho em lugar de Quero conhecer', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Sintra' });

    fixture.links.transform(fixture.ctx, dream.id, {
      target: 'travel_place',
      fields: { city: 'Sintra', country: 'Portugal' },
    });

    const link = fixture.links.list(fixture.ctx, dream.id).items[0];
    expect(link).toMatchObject({
      targetType: 'travel_place',
      title: 'Sintra',
      label: 'quero conhecer',
      percent: null,
      fulfilled: false,
    });
    const place = fixture.places.wishlist(fixture.ctx).items[0];
    expect(place).toMatchObject({
      id: link?.targetId,
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
      kind: 'wish',
    });
    expect(place?.dream).toEqual({ id: dream.id, title: 'Sintra' });
  });
});

describe('DreamLinksService: ligar, desligar e status', () => {
  it('liga a um alvo existente e recusa a repetição', () => {
    const goal = fixture.goals.create(fixture.ctx, {
      title: 'Ler 600 páginas',
      kind: 'numeric',
      startValue: 0,
      targetValue: 600,
      unit: 'páginas',
    });
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Ler mais' });

    const updated = fixture.links.link(fixture.ctx, dream.id, {
      targetType: 'goal',
      targetId: goal.id,
    });

    expect(updated.status).toBe('on_the_way');
    expect(fixture.links.list(fixture.ctx, dream.id).items).toHaveLength(1);
    expect(() =>
      fixture.links.link(fixture.ctx, dream.id, { targetType: 'goal', targetId: goal.id }),
    ).toThrow(ConflictError);
  });

  it('recusa alvo de outro dono', () => {
    const other = syntheticUser('Outra');
    const goal = fixture.goals.create(other, {
      title: 'Meta alheia',
      kind: 'boolean',
    });
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    expect(() =>
      fixture.links.link(fixture.ctx, dream.id, { targetType: 'goal', targetId: goal.id }),
    ).toThrow(NotFoundError);
  });

  it('recusa projeto de cúpula que não é a do sonho', () => {
    const cupola = fixture.cupolas.create(fixture.ctx, { name: 'Casa' });
    const project = fixture.projects.create(fixture.ctx, {
      cupolaId: cupola.id,
      name: 'Reforma',
    });
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    expect(() =>
      fixture.links.link(fixture.ctx, dream.id, {
        targetType: 'project',
        targetId: project.id,
      }),
    ).toThrow(NotFoundError);
  });

  it('recusa a décima primeira ligação', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Muitos caminhos' });
    for (let index = 0; index < 10; index += 1) {
      const goal = fixture.goals.create(fixture.ctx, {
        title: `Meta ${String(index)}`,
        kind: 'boolean',
      });
      fixture.links.link(fixture.ctx, dream.id, { targetType: 'goal', targetId: goal.id });
    }
    const extra = fixture.goals.create(fixture.ctx, { title: 'Meta extra', kind: 'boolean' });
    expect(() =>
      fixture.links.link(fixture.ctx, dream.id, { targetType: 'goal', targetId: extra.id }),
    ).toThrow(ConflictError);
  });

  it('não rebaixa um sonho realizado ao ligar', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    fixture.dreams.realize(fixture.ctx, dream.id, { day: '2026-12-20' });
    const goal = fixture.goals.create(fixture.ctx, { title: 'Meta', kind: 'boolean' });
    const updated = fixture.links.link(fixture.ctx, dream.id, {
      targetType: 'goal',
      targetId: goal.id,
    });
    expect(updated.status).toBe('realized');
  });

  it('tirar a última ligação não volta o status', () => {
    const goal = fixture.goals.create(fixture.ctx, { title: 'Meta', kind: 'boolean' });
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'goal', targetId: goal.id });
    const linkId = fixture.links.list(fixture.ctx, dream.id).items[0]?.id ?? '';
    const updated = fixture.links.unlink(fixture.ctx, dream.id, linkId);
    expect(updated.status).toBe('on_the_way');
    expect(fixture.links.list(fixture.ctx, dream.id).items).toEqual([]);
  });

  it('desfaz o desligar da ligação', () => {
    const goal = fixture.goals.create(fixture.ctx, { title: 'Meta', kind: 'boolean' });
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'goal', targetId: goal.id });
    const linkId = fixture.links.list(fixture.ctx, dream.id).items[0]?.id ?? '';
    fixture.links.unlink(fixture.ctx, dream.id, linkId);
    const entry = fixture.activity
      .list(fixture.ctx, { limit: 20, entityType: 'dream_link', entityId: linkId })
      .items.find((item) => item.action === 'delete');
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    expect(fixture.links.list(fixture.ctx, dream.id).items.map((item) => item.id)).toEqual([
      linkId,
    ]);
  });

  it('desfaz a criação da ligação', () => {
    const goal = fixture.goals.create(fixture.ctx, { title: 'Meta', kind: 'boolean' });
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'goal', targetId: goal.id });
    const linkId = fixture.links.list(fixture.ctx, dream.id).items[0]?.id ?? '';
    const entry = fixture.activity
      .list(fixture.ctx, { limit: 20, entityType: 'dream_link', entityId: linkId })
      .items.find((item) => item.action === 'create');
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    expect(fixture.links.list(fixture.ctx, dream.id).items).toEqual([]);
    expect(fixture.dreams.get(fixture.ctx, dream.id).status).toBe('on_the_way');
  });

  it('viewer não liga, não transforma e não desliga', () => {
    const cupola = fixture.cupolas.create(fixture.ctx, { name: 'Casa' });
    const viewer = syntheticUser('Leitora');
    fixture.cupolas.addMember(fixture.ctx, cupola.id, viewer.userId, 'viewer');
    const dream = fixture.dreams.create(fixture.ctx, { cupolaId: cupola.id, title: 'Casa' });
    const goal = fixture.goals.create(viewer, { title: 'Meta', kind: 'boolean' });

    expect(fixture.links.list(viewer, dream.id).items).toEqual([]);
    expect(() =>
      fixture.links.link(viewer, dream.id, { targetType: 'goal', targetId: goal.id }),
    ).toThrow(ForbiddenError);
    expect(() =>
      fixture.links.transform(viewer, dream.id, { target: 'goal', fields: { kind: 'boolean' } }),
    ).toThrow(ForbiddenError);
  });
});

describe('DreamLinksService: progresso e sugestão', () => {
  it('lê o progresso em lote com o rótulo de cada alvo', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Ano de mudanças' });
    const goal = fixture.goals.create(fixture.ctx, {
      title: 'Juntar a entrada',
      kind: 'numeric',
      startValue: 0,
      targetValue: 100,
      unit: 'mil',
    });
    fixture.goals.addCheckin(fixture.ctx, goal.id, { day: '2027-01-15', value: 40 });
    const project = fixture.projects.create(fixture.ctx, { name: 'Reformar' });
    const trip = fixture.trips.create(fixture.ctx, { name: 'Lisboa' });
    const place = fixture.places.create(fixture.ctx, {
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
    });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'goal', targetId: goal.id });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'project', targetId: project.id });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'travel_trip', targetId: trip.id });
    fixture.links.link(fixture.ctx, dream.id, {
      targetType: 'travel_place',
      targetId: place.id,
    });

    const byType = new Map(
      fixture.links.list(fixture.ctx, dream.id).items.map((item) => [item.targetType, item]),
    );
    expect(byType.get('goal')).toMatchObject({
      title: 'Juntar a entrada',
      label: 'meta 40%',
      percent: 40,
      fulfilled: false,
    });
    expect(byType.get('project')).toMatchObject({
      title: 'Reformar',
      label: 'projeto 0%',
      percent: 0,
      fulfilled: false,
    });
    expect(byType.get('travel_trip')).toMatchObject({
      title: 'Lisboa',
      label: 'viagem: sonho',
      percent: null,
      fulfilled: false,
    });
    expect(byType.get('travel_place')).toMatchObject({
      title: 'Sintra',
      label: 'quero conhecer',
      percent: null,
      fulfilled: false,
    });
  });

  it('sugere marcar como realizado quando a meta é concluída', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa de pedra' });
    const goal = fixture.goals.create(fixture.ctx, {
      title: 'Juntar a entrada',
      kind: 'boolean',
    });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'goal', targetId: goal.id });
    fixture.goals.complete(fixture.ctx, goal.id);

    const read = fixture.dreams.get(fixture.ctx, dream.id);
    expect(read.realizedSuggestion).toEqual({
      targetType: 'goal',
      targetId: goal.id,
      title: 'Juntar a entrada',
    });
    expect(read.progress[0]?.fulfilled).toBe(true);
  });

  it('dispensa a sugestão e ela não volta', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa de pedra' });
    const goal = fixture.goals.create(fixture.ctx, { title: 'Meta', kind: 'boolean' });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'goal', targetId: goal.id });
    fixture.goals.complete(fixture.ctx, goal.id);
    const linkId = fixture.links.list(fixture.ctx, dream.id).items[0]?.id ?? '';

    const dismissed = fixture.links.dismissSuggestion(fixture.ctx, dream.id, linkId);

    expect(dismissed.suggestionDismissedAt).not.toBeNull();
    expect(fixture.dreams.get(fixture.ctx, dream.id).realizedSuggestion).toBeNull();
    const entry = fixture.activity
      .list(fixture.ctx, { limit: 20, entityType: 'dream_link', entityId: linkId })
      .items.find((item) => item.action === 'update');
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    expect(fixture.dreams.get(fixture.ctx, dream.id).realizedSuggestion).not.toBeNull();
  });

  it('não sugere para um sonho já realizado', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa de pedra' });
    const goal = fixture.goals.create(fixture.ctx, { title: 'Meta', kind: 'boolean' });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'goal', targetId: goal.id });
    fixture.goals.complete(fixture.ctx, goal.id);
    fixture.dreams.realize(fixture.ctx, dream.id, { day: '2026-12-20' });
    expect(fixture.dreams.get(fixture.ctx, dream.id).realizedSuggestion).toBeNull();
  });

  it('concluir a meta não escreve no sonho', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const goal = fixture.goals.create(fixture.ctx, { title: 'Meta', kind: 'boolean' });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'goal', targetId: goal.id });
    fixture.goals.complete(fixture.ctx, goal.id);
    const read = fixture.dreams.get(fixture.ctx, dream.id);
    expect(read.status).toBe('on_the_way');
    expect(read.realized).toBeNull();
  });

  it('fechar o projeto não escreve no sonho', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const project = fixture.projects.create(fixture.ctx, { name: 'Reforma' });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'project', targetId: project.id });
    const statuses = fixture.projects.board(fixture.ctx, project.cupolaId).statuses;
    const closed = statuses.find((group) => group.status.kind === 'done')?.status;
    fixture.projects.update(fixture.ctx, project.id, project.revision, {
      statusId: closed?.id ?? '',
    });
    const read = fixture.dreams.get(fixture.ctx, dream.id);
    expect(read.status).toBe('on_the_way');
    expect(read.realized).toBeNull();
    expect(fixture.links.list(fixture.ctx, dream.id).items[0]?.fulfilled).toBe(true);
  });

  it('terminar a viagem não escreve no sonho', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const trip = fixture.trips.create(fixture.ctx, {
      name: 'Lisboa',
      startDay: '2026-10-01',
      endDay: '2026-10-10',
    });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'travel_trip', targetId: trip.id });
    const read = fixture.dreams.get(fixture.ctx, dream.id);
    expect(read.status).toBe('on_the_way');
    expect(read.realized).toBeNull();
    expect(fixture.links.list(fixture.ctx, dream.id).items[0]?.fulfilled).toBe(true);
  });

  it('visitar o lugar não escreve no sonho', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const place = fixture.places.create(fixture.ctx, {
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
    });
    fixture.links.link(fixture.ctx, dream.id, {
      targetType: 'travel_place',
      targetId: place.id,
    });
    fixture.places.visit(fixture.ctx, place.id, { day: '2026-11-05' });
    const read = fixture.dreams.get(fixture.ctx, dream.id);
    expect(read.status).toBe('on_the_way');
    expect(read.realized).toBeNull();
    expect(fixture.links.list(fixture.ctx, dream.id).items[0]).toMatchObject({
      label: 'visitado em 2026-11-05',
      fulfilled: true,
    });
  });
});

describe('DreamLinksService: apagar o alvo', () => {
  it('apagar a meta desliga a ligação e o desfazer religa', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const goal = fixture.goals.create(fixture.ctx, { title: 'Meta', kind: 'boolean' });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'goal', targetId: goal.id });

    fixture.goals.remove(fixture.ctx, goal.id);

    expect(fixture.links.list(fixture.ctx, dream.id).items).toEqual([]);
    expect(fixture.dreams.get(fixture.ctx, dream.id).progress).toEqual([]);
    expect(fixture.dreams.get(fixture.ctx, dream.id).status).toBe('on_the_way');
    const entry = fixture.activity
      .list(fixture.ctx, { limit: 20, entityType: 'goal_delete', entityId: goal.id })
      .items.find((item) => item.action === 'delete');
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');

    expect(fixture.links.list(fixture.ctx, dream.id).items).toHaveLength(1);
    expect(fixture.goals.get(fixture.ctx, goal.id).dream).toEqual({
      id: dream.id,
      title: 'Casa',
    });
  });

  it('apagar o projeto desliga a ligação e o desfazer religa', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const project = fixture.projects.create(fixture.ctx, { name: 'Reforma' });
    fixture.links.link(fixture.ctx, dream.id, {
      targetType: 'project',
      targetId: project.id,
    });

    fixture.projects.remove(fixture.ctx, project.id);

    expect(fixture.links.list(fixture.ctx, dream.id).items).toEqual([]);
    const entry = fixture.activity
      .list(fixture.ctx, { limit: 20, entityType: 'project_delete', entityId: project.id })
      .items.find((item) => item.action === 'delete');
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');

    expect(fixture.links.list(fixture.ctx, dream.id).items).toHaveLength(1);
    expect(fixture.projects.get(fixture.ctx, project.id).dream).toEqual({
      id: dream.id,
      title: 'Casa',
    });
  });

  it('apagar a viagem desliga a ligação e o desfazer religa', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const trip = fixture.trips.create(fixture.ctx, { name: 'Lisboa' });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'travel_trip', targetId: trip.id });

    fixture.trips.remove(fixture.ctx, trip.id);

    expect(fixture.links.list(fixture.ctx, dream.id).items).toEqual([]);
    const entry = fixture.activity
      .list(fixture.ctx, {
        limit: 20,
        entityType: 'travel_trip_delete',
        entityId: trip.id,
      })
      .items.find((item) => item.action === 'delete');
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');

    expect(fixture.links.list(fixture.ctx, dream.id).items).toHaveLength(1);
    expect(fixture.trips.get(fixture.ctx, trip.id).dream).toEqual({
      id: dream.id,
      title: 'Casa',
    });
  });

  it('apagar o lugar desliga a ligação e o desfazer religa', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const place = fixture.places.create(fixture.ctx, {
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
    });
    fixture.links.link(fixture.ctx, dream.id, {
      targetType: 'travel_place',
      targetId: place.id,
    });

    fixture.places.remove(fixture.ctx, place.id);

    expect(fixture.links.list(fixture.ctx, dream.id).items).toEqual([]);
    const entry = fixture.activity
      .list(fixture.ctx, { limit: 20, entityType: 'travel_place_delete', entityId: place.id })
      .items.find((item) => item.action === 'delete');
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');

    expect(fixture.links.list(fixture.ctx, dream.id).items).toHaveLength(1);
    expect(fixture.places.wishlist(fixture.ctx).items[0]?.dream).toEqual({
      id: dream.id,
      title: 'Casa',
    });
  });

  it('a meta apagada não ocupa o teto de ligações', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa de pedra' });
    for (let index = 0; index < 10; index += 1) {
      const goal = fixture.goals.create(fixture.ctx, {
        title: `Meta ${String(index)}`,
        kind: 'boolean',
      });
      fixture.links.link(fixture.ctx, dream.id, { targetType: 'goal', targetId: goal.id });
      fixture.goals.remove(fixture.ctx, goal.id);
    }
    const extra = fixture.goals.create(fixture.ctx, { title: 'Meta nova', kind: 'boolean' });

    expect(() =>
      fixture.links.link(fixture.ctx, dream.id, { targetType: 'goal', targetId: extra.id }),
    ).not.toThrow();
  });

  it('o desfazer da meta religa a ligação apagada com ela', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const goal = fixture.goals.create(fixture.ctx, { title: 'Meta', kind: 'boolean' });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'goal', targetId: goal.id });

    fixture.goals.remove(fixture.ctx, goal.id);
    const entry = fixture.activity
      .list(fixture.ctx, { limit: 20, entityType: 'goal_delete', entityId: goal.id })
      .items.find((item) => item.action === 'delete');
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');

    expect(fixture.goals.get(fixture.ctx, goal.id).title).toBe('Meta');
    expect(fixture.links.list(fixture.ctx, dream.id).items).toHaveLength(1);
    expect(fixture.links.list(fixture.ctx, dream.id).items[0]).toMatchObject({
      targetType: 'goal',
      targetId: goal.id,
    });
  });

  it('o lugar apagado não ocupa o teto de ligações', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa de pedra' });
    for (let index = 0; index < 10; index += 1) {
      const place = fixture.places.create(fixture.ctx, {
        name: `Lugar ${String(index)}`,
        city: 'Porto',
        country: 'Portugal',
      });
      fixture.links.link(fixture.ctx, dream.id, {
        targetType: 'travel_place',
        targetId: place.id,
      });
      fixture.places.remove(fixture.ctx, place.id);
    }
    const extra = fixture.places.create(fixture.ctx, {
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
    });

    expect(() =>
      fixture.links.link(fixture.ctx, dream.id, {
        targetType: 'travel_place',
        targetId: extra.id,
      }),
    ).not.toThrow();
  });

  it('o desfazer do lugar religa a ligação apagada com ele', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const place = fixture.places.create(fixture.ctx, {
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
    });
    fixture.links.link(fixture.ctx, dream.id, {
      targetType: 'travel_place',
      targetId: place.id,
    });

    fixture.places.remove(fixture.ctx, place.id);
    const entry = fixture.activity
      .list(fixture.ctx, { limit: 20, entityType: 'travel_place_delete', entityId: place.id })
      .items.find((item) => item.action === 'delete');
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');

    expect(fixture.places.wishlist(fixture.ctx).items.map((item) => item.id)).toEqual([place.id]);
    expect(fixture.links.list(fixture.ctx, dream.id).items).toHaveLength(1);
    expect(fixture.links.list(fixture.ctx, dream.id).items[0]).toMatchObject({
      targetType: 'travel_place',
      targetId: place.id,
    });
  });
});

describe('DreamLinksService: alvo apagado não conta no impacto nem no levar de volta', () => {
  function deleteEntry(entityType: string, entityId: string) {
    return fixture.activity
      .list(fixture.ctx, { limit: 20, entityType, entityId })
      .items.find((item) => item.action === 'delete');
  }

  it('apagar a meta tira a ligação do impacto e do levar de volta, e o desfazer religa', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const goal = fixture.goals.create(fixture.ctx, { title: 'Meta', kind: 'boolean' });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'goal', targetId: goal.id });

    fixture.goals.remove(fixture.ctx, goal.id);

    expect(fixture.dreams.impact(fixture.ctx, dream.id).links).toBe(0);
    expect(fixture.dreams.unrealize(fixture.ctx, dream.id).status).toBe('dreaming');

    const entry = deleteEntry('goal_delete', goal.id);
    expect(entry?.before?.['dreamLinks']).toHaveLength(1);
    expect(entry?.after?.['dreamLinks']).toEqual([]);

    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    expect(fixture.dreams.impact(fixture.ctx, dream.id).links).toBe(1);
    expect(fixture.links.list(fixture.ctx, dream.id).items).toHaveLength(1);
  });

  it('apagar o projeto tira a ligação do impacto e do levar de volta, e o desfazer religa', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const project = fixture.projects.create(fixture.ctx, { name: 'Reforma' });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'project', targetId: project.id });

    fixture.projects.remove(fixture.ctx, project.id);

    expect(fixture.dreams.impact(fixture.ctx, dream.id).links).toBe(0);
    expect(fixture.dreams.unrealize(fixture.ctx, dream.id).status).toBe('dreaming');

    const entry = deleteEntry('project_delete', project.id);
    expect(entry?.before?.['dreamLinks']).toHaveLength(1);
    expect(entry?.after?.['dreamLinks']).toEqual([]);

    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    expect(fixture.dreams.impact(fixture.ctx, dream.id).links).toBe(1);
    expect(fixture.links.list(fixture.ctx, dream.id).items).toHaveLength(1);
  });

  it('apagar a viagem tira a ligação do impacto e do levar de volta, e o desfazer religa', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const trip = fixture.trips.create(fixture.ctx, { name: 'Lisboa' });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'travel_trip', targetId: trip.id });

    fixture.trips.remove(fixture.ctx, trip.id);

    expect(fixture.dreams.impact(fixture.ctx, dream.id).links).toBe(0);
    expect(fixture.dreams.unrealize(fixture.ctx, dream.id).status).toBe('dreaming');

    const entry = deleteEntry('travel_trip_delete', trip.id);
    expect(entry?.before?.['dreamLinks']).toHaveLength(1);
    expect(entry?.after?.['dreamLinks']).toEqual([]);

    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    expect(fixture.dreams.impact(fixture.ctx, dream.id).links).toBe(1);
    expect(fixture.links.list(fixture.ctx, dream.id).items).toHaveLength(1);
  });

  it('apagar o lugar tira a ligação do impacto e do levar de volta, e o desfazer religa', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const place = fixture.places.create(fixture.ctx, {
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
    });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'travel_place', targetId: place.id });

    fixture.places.remove(fixture.ctx, place.id);

    expect(fixture.dreams.impact(fixture.ctx, dream.id).links).toBe(0);
    expect(fixture.dreams.unrealize(fixture.ctx, dream.id).status).toBe('dreaming');

    const entry = deleteEntry('travel_place_delete', place.id);
    expect(entry?.before?.['dreamLinks']).toHaveLength(1);
    expect(entry?.after?.['dreamLinks']).toEqual([]);

    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    expect(fixture.dreams.impact(fixture.ctx, dream.id).links).toBe(1);
    expect(fixture.links.list(fixture.ctx, dream.id).items).toHaveLength(1);
  });
});

describe('DreamLinksService: a pendência do sino some na hora', () => {
  beforeEach(() => {
    createSettingsService(fixture.core).patch(fixture.ctx, {
      review: { reminder: { enabled: false, weekday: 0, time: '18:00' } },
    });
  });

  function prepareFulfilledLink() {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const goal = fixture.goals.create(fixture.ctx, { title: 'Meta', kind: 'boolean' });
    fixture.goals.complete(fixture.ctx, goal.id);
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'goal', targetId: goal.id });
    const linkId = fixture.links.list(fixture.ctx, dream.id).items[0]?.id ?? '';
    expect(refreshReminderHorizon(fixture.core, fixture.ctx).created).toBe(1);
    return { dream, linkId, reminders: createRemindersService(fixture.core) };
  }

  it('marcar como realizado limpa a pendência do par na hora', () => {
    const { dream, reminders } = prepareFulfilledLink();
    expect(reminders.list(fixture.ctx, { limit: 100 }).items).toHaveLength(1);

    fixture.dreams.realize(fixture.ctx, dream.id, {
      day: formatDay(fixture.env.clock.now(), DEFAULT_TIME_ZONE),
    });

    expect(reminders.list(fixture.ctx, { limit: 100 }).items).toEqual([]);
  });

  it('desligar a ligação limpa a pendência do par na hora', () => {
    const { dream, linkId, reminders } = prepareFulfilledLink();
    expect(reminders.list(fixture.ctx, { limit: 100 }).items).toHaveLength(1);

    fixture.links.unlink(fixture.ctx, dream.id, linkId);

    expect(reminders.list(fixture.ctx, { limit: 100 }).items).toEqual([]);
  });

  it('dispensar a sugestão limpa a pendência do par na hora', () => {
    const { dream, linkId, reminders } = prepareFulfilledLink();
    expect(reminders.list(fixture.ctx, { limit: 100 }).items).toHaveLength(1);

    fixture.links.dismissSuggestion(fixture.ctx, dream.id, linkId);

    expect(reminders.list(fixture.ctx, { limit: 100 }).items).toEqual([]);
  });
});

describe('DreamLinksService: Trazer de Viagens', () => {
  it('lista viagens sonho e lugares desejados ainda sem sonho', () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    const trip = fixture.trips.create(fixture.ctx, { name: 'Lisboa' });
    const place = fixture.places.create(fixture.ctx, {
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
    });
    fixture.trips.create(fixture.ctx, {
      name: 'Viagem marcada',
      startDay: '2027-03-01',
      endDay: '2027-03-05',
    });

    const candidates = fixture.links.travelCandidates(fixture.ctx, board.id);

    expect(candidates.trips).toEqual([
      {
        id: trip.id,
        name: 'Lisboa',
        status: 'dream',
        startDay: null,
        endDay: null,
        coverFileId: null,
      },
    ]);
    expect(candidates.places).toEqual([
      { id: place.id, name: 'Sintra', city: 'Sintra', country: 'Portugal' },
    ]);
  });

  it('traz uma viagem com título, área, tags e a capa copiada', async () => {
    const areaId = seedArea(fixture.ctx.userId, 'Viagem');
    const tagId = seedTag(fixture.ctx.userId, 'mar');
    const board = fixture.boards.ensureMain(fixture.ctx);
    const trip = fixture.trips.create(fixture.ctx, {
      name: 'Lisboa',
      lifeAreaId: areaId,
      tagIds: [tagId],
    });
    const photo = await fixture.photos.upload(fixture.ctx, trip.id, FAKE_OPENVERSE_PNG, 'capa.png');
    fixture.photos.setCover(fixture.ctx, trip.id, photo.id);

    const dream = await fixture.links.fromTravel(fixture.ctx, board.id, { tripId: trip.id });

    expect(dream).toMatchObject({
      title: 'Lisboa',
      cupolaId: null,
      lifeAreaId: areaId,
      tagIds: [tagId],
      status: 'on_the_way',
    });
    expect(dream.image).toMatchObject({ source: 'app' });
    expect(dream.image?.fileId).not.toBe(photo.fileId);
    const link = fixture.links.list(fixture.ctx, dream.id).items[0];
    expect(link).toMatchObject({
      targetType: 'travel_trip',
      targetId: trip.id,
      title: 'Lisboa',
      label: 'viagem: sonho',
    });
    const items = fixture.boards.get(fixture.ctx, board.id).items;
    expect(items.some((item) => item.kind === 'dream' && item.dreamId === dream.id)).toBe(true);
    expect(fixture.links.travelCandidates(fixture.ctx, board.id).trips).toEqual([]);
  });

  it('traz um lugar de Quero conhecer com o nome composto', async () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    const place = fixture.places.create(fixture.ctx, {
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
    });

    const dream = await fixture.links.fromTravel(fixture.ctx, board.id, { placeId: place.id });

    expect(dream).toMatchObject({
      title: 'Sintra, Portugal',
      cupolaId: null,
      lifeAreaId: null,
      tagIds: [],
      status: 'on_the_way',
    });
    expect(dream.image).toBeNull();
    const link = fixture.links.list(fixture.ctx, dream.id).items[0];
    expect(link).toMatchObject({
      targetType: 'travel_place',
      targetId: place.id,
      label: 'quero conhecer',
    });
    expect(fixture.links.travelCandidates(fixture.ctx, board.id).places).toEqual([]);
  });

  it('recusa trazer de novo o que já virou sonho', async () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    const trip = fixture.trips.create(fixture.ctx, { name: 'Lisboa' });
    await fixture.links.fromTravel(fixture.ctx, board.id, { tripId: trip.id });
    await expect(
      fixture.links.fromTravel(fixture.ctx, board.id, { tripId: trip.id }),
    ).rejects.toThrow(ConflictError);
  });

  it('não traz viagem pessoal para quadro de cúpula', async () => {
    const cupola = fixture.cupolas.create(fixture.ctx, { name: 'Casa' });
    const trip = fixture.trips.create(fixture.ctx, { name: 'Lisboa' });
    const board = fixture.boards.create(fixture.ctx, {
      name: 'Casa',
      background: 'paper',
      cupolaId: cupola.id,
    });
    await expect(
      fixture.links.fromTravel(fixture.ctx, board.id, { tripId: trip.id }),
    ).rejects.toThrow(NotFoundError);
    expect(fixture.links.travelCandidates(fixture.ctx, board.id).trips).toEqual([]);
  });

  it('não traz lugar para quadro de cúpula', async () => {
    const cupola = fixture.cupolas.create(fixture.ctx, { name: 'Casa' });
    const place = fixture.places.create(fixture.ctx, {
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
    });
    const board = fixture.boards.create(fixture.ctx, {
      name: 'Casa',
      background: 'paper',
      cupolaId: cupola.id,
    });
    await expect(
      fixture.links.fromTravel(fixture.ctx, board.id, { placeId: place.id }),
    ).rejects.toThrow(NotFoundError);
  });

  it('desfaz o trazer e o candidato volta', async () => {
    const board = fixture.boards.ensureMain(fixture.ctx);
    const trip = fixture.trips.create(fixture.ctx, { name: 'Lisboa' });
    const dream = await fixture.links.fromTravel(fixture.ctx, board.id, { tripId: trip.id });
    const entry = fixture.activity
      .list(fixture.ctx, { limit: 20, entityType: 'dream', entityId: dream.id })
      .items.find((item) => item.action === 'create');
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    expect(() => fixture.dreams.get(fixture.ctx, dream.id)).toThrow(NotFoundError);
    expect(
      fixture.links.travelCandidates(fixture.ctx, board.id).trips.map((item) => item.id),
    ).toEqual([trip.id]);
  });

  it('traz viagem da cúpula para um quadro da mesma cúpula', async () => {
    const cupola = fixture.cupolas.create(fixture.ctx, { name: 'Casa' });
    const editor = syntheticUser('Editora');
    fixture.cupolas.addMember(fixture.ctx, cupola.id, editor.userId, 'editor');
    const trip = fixture.trips.create(fixture.ctx, { name: 'Lisboa', cupolaId: cupola.id });
    const board = fixture.boards.create(fixture.ctx, {
      name: 'Casa',
      background: 'paper',
      cupolaId: cupola.id,
    });
    const main = fixture.boards.ensureMain(fixture.ctx);

    expect(fixture.links.travelCandidates(fixture.ctx, main.id).trips).toEqual([]);
    expect(fixture.links.travelCandidates(editor, board.id).trips.map((entry) => entry.id)).toEqual(
      [trip.id],
    );

    const dream = await fixture.links.fromTravel(editor, board.id, { tripId: trip.id });

    expect(dream.cupolaId).toBe(cupola.id);
    expect(dream.status).toBe('on_the_way');
    expect(fixture.links.list(fixture.ctx, dream.id).items).toHaveLength(1);
  });
});

describe('DreamLinksService: desfazer transformar', () => {
  it('desfaz o alvo, a ligação e o status nos quatro alvos', () => {
    const areaId = seedArea(fixture.ctx.userId, 'Viagem');
    const script = [
      { target: 'goal' as const, fields: { kind: 'boolean' as const } },
      { target: 'project' as const, fields: {} },
      { target: 'travel_trip' as const, fields: { startDay: null, endDay: null } },
      {
        target: 'travel_place' as const,
        fields: { city: 'Sintra', country: 'Portugal' },
      },
    ];
    for (const input of script) {
      const dream = fixture.dreams.create(fixture.ctx, {
        title: `Sonho ${input.target}`,
        lifeAreaId: areaId,
      });
      fixture.links.transform(fixture.ctx, dream.id, input);
      const targetId = fixture.links.list(fixture.ctx, dream.id).items[0]?.targetId ?? '';
      const entry = fixture.activity.list(fixture.ctx, {
        limit: 20,
        entityType: 'dream_transform',
        entityId: dream.id,
      }).items[0];
      fixture.activity.undo(fixture.ctx, entry?.id ?? '');
      expect(fixture.links.list(fixture.ctx, dream.id).items).toEqual([]);
      expect(fixture.dreams.get(fixture.ctx, dream.id).status).toBe('dreaming');
      if (input.target === 'goal') {
        expect(() => fixture.goals.get(fixture.ctx, targetId)).toThrow(NotFoundError);
      } else if (input.target === 'project') {
        expect(() => fixture.projects.get(fixture.ctx, targetId)).toThrow(NotFoundError);
      } else if (input.target === 'travel_trip') {
        expect(() => fixture.trips.get(fixture.ctx, targetId)).toThrow(NotFoundError);
      } else {
        expect(fixture.places.wishlist(fixture.ctx).items).toEqual([]);
      }
    }
  });

  it('tira a meta criada da busca ao desfazer', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa de pedra com vista' });
    fixture.links.transform(fixture.ctx, dream.id, {
      target: 'goal',
      fields: { kind: 'boolean' },
    });
    const entry = fixture.activity.list(fixture.ctx, {
      limit: 20,
      entityType: 'dream_transform',
      entityId: dream.id,
    }).items[0];

    fixture.activity.undo(fixture.ctx, entry?.id ?? '');

    const hits = fixture.search.query(fixture.ctx, { q: 'Casa de pedra com vista', limit: 20 });
    expect(hits.items.filter((hit) => hit.entityType === 'goal')).toEqual([]);
  });
});

describe('DreamLinksService: a saída do detalhe das outras áreas', () => {
  it('mostra o sonho de origem na meta, no projeto, na viagem e no lugar', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa de pedra' });
    const goal = fixture.goals.create(fixture.ctx, { title: 'Entrada', kind: 'boolean' });
    const project = fixture.projects.create(fixture.ctx, { name: 'Construir' });
    const trip = fixture.trips.create(fixture.ctx, { name: 'Lisboa' });
    const place = fixture.places.create(fixture.ctx, {
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
    });
    for (const [targetType, targetId] of [
      ['goal', goal.id],
      ['project', project.id],
      ['travel_trip', trip.id],
      ['travel_place', place.id],
    ] as const) {
      fixture.links.link(fixture.ctx, dream.id, { targetType, targetId });
    }

    const expected = { id: dream.id, title: 'Casa de pedra' };
    expect(fixture.goals.get(fixture.ctx, goal.id).dream).toEqual(expected);
    expect(fixture.projects.get(fixture.ctx, project.id).dream).toEqual(expected);
    expect(fixture.trips.get(fixture.ctx, trip.id).dream).toEqual(expected);
    expect(fixture.places.wishlist(fixture.ctx).items[0]?.dream).toEqual(expected);
  });
});

describe('DreamLinksService: cúpula', () => {
  function sharedCupola(): { readonly cupolaId: string; readonly editor: Ctx } {
    const editor = syntheticUser('Editora');
    const cupola = fixture.cupolas.create(fixture.ctx, { name: 'Casa' });
    fixture.cupolas.addMember(fixture.ctx, cupola.id, editor.userId, 'editor');
    return { cupolaId: cupola.id, editor };
  }

  it('esconde a ligação pessoal com meta do outro membro', () => {
    const { cupolaId, editor } = sharedCupola();
    const dream = fixture.dreams.create(fixture.ctx, {
      cupolaId,
      title: 'Casa de praia',
    });
    const goal = fixture.goals.create(fixture.ctx, { title: 'Entrada', kind: 'boolean' });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'goal', targetId: goal.id });

    expect(fixture.links.list(fixture.ctx, dream.id).items).toHaveLength(1);
    expect(fixture.links.list(editor, dream.id).items).toEqual([]);
    expect(fixture.dreams.get(editor, dream.id).progress).toEqual([]);
    expect(fixture.dreams.get(editor, dream.id).status).toBe('on_the_way');
  });

  it('mostra a ligação com projeto da cúpula para o outro membro', () => {
    const { cupolaId, editor } = sharedCupola();
    const dream = fixture.dreams.create(fixture.ctx, {
      cupolaId,
      title: 'Casa de praia',
    });
    const project = fixture.projects.create(fixture.ctx, {
      cupolaId,
      name: 'Construir',
    });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'project', targetId: project.id });

    expect(fixture.links.list(editor, dream.id).items).toHaveLength(1);
    expect(fixture.dreams.get(editor, dream.id).progress).toHaveLength(1);
    expect(fixture.projects.get(editor, project.id).dream).toEqual({
      id: dream.id,
      title: 'Casa de praia',
    });
  });

  it('transformar sonho de cúpula em meta cria a meta pessoal de quem transformou', () => {
    const { cupolaId, editor } = sharedCupola();
    const dream = fixture.dreams.create(fixture.ctx, {
      cupolaId,
      title: 'Casa de praia',
    });

    fixture.links.transform(editor, dream.id, {
      target: 'goal',
      fields: { kind: 'boolean' },
    });

    const goal = fixture.goals.list(editor, { archived: false }).items[0];
    expect(goal?.title).toBe('Casa de praia');
    expect(() => fixture.goals.get(fixture.ctx, goal?.id ?? '')).toThrow(NotFoundError);
    expect(fixture.links.list(fixture.ctx, dream.id).items).toEqual([]);
    expect(fixture.links.list(editor, dream.id).items).toHaveLength(1);
    expect(fixture.dreams.get(fixture.ctx, dream.id).status).toBe('on_the_way');
  });

  it('transformar sonho de cúpula em projeto nasce na cúpula do sonho', () => {
    const { cupolaId, editor } = sharedCupola();
    const dream = fixture.dreams.create(fixture.ctx, {
      cupolaId,
      title: 'Casa de praia',
    });

    fixture.links.transform(editor, dream.id, { target: 'project', fields: {} });

    const project = fixture.projects.list(editor, cupolaId).items[0];
    expect(project?.name).toBe('Casa de praia');
    expect(fixture.projects.get(fixture.ctx, project?.id ?? '').dream).toEqual({
      id: dream.id,
      title: 'Casa de praia',
    });
  });
});

describe('DreamLinksService: compatibilidade das exclusões antigas de meta (fase 9)', () => {
  it('desfaz uma entrada antiga gravada como goal e a ligação continua viva', () => {
    const dream = fixture.dreams.create(fixture.ctx, { title: 'Casa' });
    const goal = fixture.goals.create(fixture.ctx, { title: 'Meta', kind: 'boolean' });
    fixture.links.link(fixture.ctx, dream.id, { targetType: 'goal', targetId: goal.id });

    fixture.core.mutate(
      fixture.ctx,
      {
        action: 'delete',
        entityType: 'goal',
        entityId: goal.id,
        summary: 'Meta excluída',
      },
      () => {
        fixture.handle.db
          .update(goalsTable)
          .set({ deletedAt: fixture.env.clock.now() })
          .where(eq(goalsTable.id, goal.id))
          .run();
      },
    );
    expect(fixture.links.list(fixture.ctx, dream.id).items).toEqual([]);

    const entry = fixture.activity
      .list(fixture.ctx, { limit: 20, entityType: 'goal', entityId: goal.id })
      .items.find((item) => item.action === 'delete');
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');

    expect(fixture.goals.get(fixture.ctx, goal.id).title).toBe('Meta');
    expect(fixture.links.list(fixture.ctx, dream.id).items).toHaveLength(1);
    expect(fixture.links.list(fixture.ctx, dream.id).items[0]).toMatchObject({
      targetType: 'goal',
      targetId: goal.id,
    });
  });
});
