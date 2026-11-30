import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DiskFileStore } from '@cupula/storage';
import {
  cupolaMembers,
  cupolas,
  dreams,
  lifeAreas,
  lifeWheelScores,
  links,
  newId,
  pages,
  projectMemberAreas,
  projectStatuses,
  projects,
  tasks,
  travelTrips,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError } from '../errors.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createGoalsService } from './goals.ts';
import { createHabitsService } from './habits.ts';
import { createLifeAreasService } from './life-areas.ts';
import { createLifeAreaPanelService } from './life-area-panel.ts';
import type { LifeAreaPanelService } from './life-area-panel.ts';
import { createPeopleService } from './people.ts';
import { createTravelTripsService } from './travel-trips.ts';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let panel: LifeAreaPanelService;

function syntheticUser(displayName: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return id;
}

function seedArea(userId = ctx.userId, name = 'Saúde'): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(lifeAreas)
    .values({ id, userId, createdAt: now, updatedAt: now, name, position: 0 })
    .run();
  return id;
}

function areaNamed(name: string): string {
  const row = handle.db
    .select({ id: lifeAreas.id })
    .from(lifeAreas)
    .where(and(eq(lifeAreas.userId, ctx.userId), eq(lifeAreas.name, name)))
    .get();
  if (row === undefined) throw new Error(`Área ${name} não encontrada.`);
  return row.id;
}

function viewerContext(userId: string): Ctx {
  return userCtx(userId, 'req-painel', env.clock.now);
}

function seedCupola(ownerId = ctx.userId, memberIds: readonly string[] = []): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(cupolas)
    .values({
      id,
      userId: ownerId,
      name: `Cúpula ${id}`,
      isPersonal: false,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    })
    .run();
  for (const [index, userId] of [ownerId, ...memberIds].entries()) {
    handle.db
      .insert(cupolaMembers)
      .values({
        id: newId(),
        userId,
        cupolaId: id,
        role: index === 0 ? 'owner' : 'viewer',
        createdAt: now,
        updatedAt: now,
        revision: 1,
      })
      .run();
  }
  return id;
}

function insertProject(input: {
  cupolaId: string;
  name: string;
  statusName?: string;
  manualProgress?: number | null;
  userId?: string;
}): string {
  const id = newId();
  const statusId = newId();
  const now = env.clock.now();
  handle.db
    .insert(projectStatuses)
    .values({
      id: statusId,
      userId: input.userId ?? ctx.userId,
      cupolaId: input.cupolaId,
      name: input.statusName ?? `Em andamento ${statusId}`,
      kind: 'active',
      palette: 'amber',
      position: 0,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    })
    .run();
  handle.db
    .insert(projects)
    .values({
      id,
      userId: input.userId ?? ctx.userId,
      cupolaId: input.cupolaId,
      statusId,
      name: input.name,
      palette: 'amber',
      manualProgress: input.manualProgress ?? null,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    })
    .run();
  return id;
}

function associateProject(projectId: string, areaId: string, userId = ctx.userId): void {
  const now = env.clock.now();
  handle.db
    .insert(projectMemberAreas)
    .values({
      id: newId(),
      userId,
      createdAt: now,
      updatedAt: now,
      projectId,
      lifeAreaId: areaId,
      revision: 1,
    })
    .run();
}

function insertTask(input: {
  title: string;
  lifeAreaId?: string | null;
  projectId?: string | null;
  status?: 'open' | 'done' | 'cancelled';
  completedAt?: number | null;
  dueDate?: string | null;
  position?: number;
  rrule?: string | null;
  userId?: string;
}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(tasks)
    .values({
      id,
      userId: input.userId ?? ctx.userId,
      createdAt: now,
      updatedAt: now,
      title: input.title,
      status: input.status ?? 'open',
      completedAt: input.completedAt ?? null,
      lifeAreaId: input.lifeAreaId ?? null,
      projectId: input.projectId ?? null,
      dueDate: input.dueDate ?? null,
      dueKey:
        input.dueDate === null || input.dueDate === undefined
          ? 8_000_000_000_000_000
          : Date.parse(`${input.dueDate}T00:00:00.000Z`),
      position: input.position ?? 0,
      rrule: input.rrule ?? null,
    })
    .run();
  return id;
}

function insertDream(input: {
  title: string;
  lifeAreaId?: string | null;
  status?: 'dreaming' | 'on_the_way' | 'realized';
  cupolaId?: string | null;
  userId?: string;
}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(dreams)
    .values({
      id,
      userId: input.userId ?? ctx.userId,
      createdAt: now,
      updatedAt: now,
      title: input.title,
      cupolaId: input.cupolaId ?? null,
      horizonKind: 'someday',
      status: input.status ?? 'dreaming',
      realizedDay: input.status === 'realized' ? '2027-01-10' : null,
      lifeAreaId: input.lifeAreaId ?? null,
    })
    .run();
  return id;
}

function insertPage(title: string, updatedAt: number, userId = ctx.userId): string {
  const id = newId();
  handle.db
    .insert(pages)
    .values({
      id,
      userId,
      createdAt: updatedAt,
      updatedAt,
      title,
      titleKey: `${title.toLowerCase()}\u0000${id}`,
    })
    .run();
  return id;
}

function insertLink(input: {
  sourceType: string;
  sourceId: string;
  targetType: string;
  targetId: string;
}): void {
  const now = env.clock.now();
  handle.db
    .insert(links)
    .values({
      id: newId(),
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      targetType: input.targetType,
      targetId: input.targetId,
      relation: 'mentions',
    })
    .run();
}

function insertTrip(input: {
  name: string;
  lifeAreaId?: string | null;
  startDay: string;
  endDay: string;
  cupolaId?: string | null;
  userId?: string;
  deletedAt?: number | null;
}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(travelTrips)
    .values({
      id,
      userId: input.userId ?? ctx.userId,
      createdAt: now,
      updatedAt: now,
      name: input.name,
      cupolaId: input.cupolaId ?? null,
      status: 'planning',
      startDay: input.startDay,
      endDay: input.endDay,
      timeZone: 'America/Sao_Paulo',
      lifeAreaId: input.lifeAreaId ?? null,
      deletedAt: input.deletedAt ?? null,
    })
    .run();
  return id;
}

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-area-teste')),
    filesKey: Buffer.alloc(32, 1),
    dbKey: Buffer.alloc(32, 2),
    logger: silentLogger,
    now: env.clock.now,
  });
  panel = createLifeAreaPanelService(core, {
    areas: createLifeAreasService(core),
    goals: createGoalsService(core),
    habits: createHabitsService(core),
    people: createPeopleService(core),
    trips: createTravelTripsService(core),
  });
});

afterEach(() => {
  handle.close();
  cleanup();
});

describe('painel por área (2.9)', () => {
  it('responde 404 para área apagada', () => {
    const areaId = areaNamed('Saúde');
    handle.db
      .update(lifeAreas)
      .set({ deletedAt: env.clock.now() })
      .where(eq(lifeAreas.id, areaId))
      .run();

    expect(() => panel.read(ctx, areaId)).toThrow(NotFoundError);
  });

  it('responde 404 para área de outro usuário', () => {
    const other = syntheticUser('Outra pessoa');
    const areaId = seedArea(other, 'Viagens');

    expect(() => panel.read(ctx, areaId)).toThrow(NotFoundError);
  });

  it('devolve a área com as listas vazias quando não há itens', () => {
    const areaId = areaNamed('Saúde');

    const result = panel.read(ctx, areaId);

    expect(result.area).toMatchObject({ id: areaId, name: 'Saúde' });
    expect(result.wheel).toEqual([]);
  });

  it('lista os projetos associados à área por este usuário, com status e progresso', () => {
    const areaId = areaNamed('Saúde');
    const outraArea = areaNamed('Carreira');
    const other = syntheticUser('Outra pessoa');
    const cupolaId = seedCupola();
    const emAndamento = insertProject({
      cupolaId,
      name: 'Reforma',
      statusName: 'Em andamento',
    });
    insertTask({ title: 'Derrubar parede', projectId: emAndamento, status: 'done' });
    insertTask({ title: 'Pintar', projectId: emAndamento, status: 'done' });
    insertTask({ title: 'Comprar tinta', projectId: emAndamento });
    insertTask({ title: 'Trocar piso', projectId: emAndamento });
    insertTask({ title: 'Cancelada', projectId: emAndamento, status: 'cancelled' });
    insertTask({
      title: 'Recorrente',
      projectId: emAndamento,
      rrule: 'FREQ=WEEKLY',
    });
    const concluido = insertProject({
      cupolaId,
      name: 'Curso',
      statusName: 'Concluído',
      manualProgress: 80,
    });
    const outraAreaProject = insertProject({ cupolaId, name: 'Fora da área' });
    const doOutro = insertProject({ cupolaId, name: 'Do outro', userId: other });
    associateProject(emAndamento, areaId);
    associateProject(concluido, areaId);
    associateProject(outraAreaProject, outraArea);
    associateProject(doOutro, areaId, other);

    const result = panel.read(ctx, areaId);

    expect(result.projects).toEqual([
      { id: emAndamento, name: 'Reforma', status: 'Em andamento', percent: 50 },
      { id: concluido, name: 'Curso', status: 'Concluído', percent: 80 },
    ]);
  });

  it('traz as 20 tarefas abertas mais próximas do prazo e conta as concluídas em 30 dias', () => {
    const areaId = areaNamed('Saúde');
    for (let index = 1; index <= 22; index += 1) {
      insertTask({
        title: `Tarefa ${String(index)}`,
        lifeAreaId: areaId,
        dueDate: `2027-03-${String(index).padStart(2, '0')}`,
        position: index,
      });
    }
    insertTask({ title: 'Sem prazo', lifeAreaId: areaId, position: 1 });
    insertTask({
      title: 'Concluída recente 1',
      lifeAreaId: areaId,
      status: 'done',
      completedAt: Date.parse('2027-01-10T12:00:00.000Z'),
    });
    insertTask({
      title: 'Concluída recente 2',
      lifeAreaId: areaId,
      status: 'done',
      completedAt: Date.parse('2026-12-20T12:00:00.000Z'),
    });
    insertTask({
      title: 'Concluída antiga',
      lifeAreaId: areaId,
      status: 'done',
      completedAt: Date.parse('2026-10-01T12:00:00.000Z'),
    });
    insertTask({ title: 'De outra área', lifeAreaId: areaNamed('Lazer') });

    const result = panel.read(ctx, areaId);

    expect(result.tasks.items).toHaveLength(20);
    expect(result.tasks.items.map((item) => item.title)).toEqual(
      Array.from({ length: 20 }, (_, index) => `Tarefa ${String(index + 1)}`),
    );
    expect(result.tasks.doneLast30).toBe(2);
  });

  it('não traz tarefa aberta de outra área nem de projeto que o usuário não lê', () => {
    const areaId = areaNamed('Saúde');
    const other = syntheticUser('Outra pessoa');
    const cupolaId = seedCupola(other);
    const project = insertProject({ cupolaId, name: 'Da outra cúpula', userId: other });
    insertTask({
      title: 'Da outra cúpula',
      lifeAreaId: areaId,
      projectId: project,
      userId: other,
    });
    insertTask({ title: 'Minha', lifeAreaId: areaId });
    insertTask({ title: 'De outra área', lifeAreaId: areaNamed('Lazer') });

    const result = panel.read(ctx, areaId);

    expect(result.tasks.items.map((item) => item.title)).toEqual(['Minha']);
  });

  it('lista as metas e os hábitos da área', () => {
    const areaId = areaNamed('Saúde');
    const outraArea = areaNamed('Lazer');
    const goals = createGoalsService(core);
    const habits = createHabitsService(core);
    const goal = goals.create(ctx, {
      title: 'Correr 10 km',
      kind: 'numeric',
      startValue: 0,
      targetValue: 100,
      lifeAreaId: areaId,
      startDay: '2027-01-01',
      dueDay: '2027-06-30',
    });
    goals.addCheckin(ctx, goal.id, { day: '2027-01-15', value: 40 });
    goals.create(ctx, {
      title: 'Meta de outra área',
      kind: 'boolean',
      lifeAreaId: outraArea,
    });
    const habit = habits.create(ctx, {
      title: 'Alongar',
      lifeAreaId: areaId,
      kind: 'check',
      frequency: 'daily',
      startDay: '2027-01-01',
    });
    habits.create(ctx, {
      title: 'Hábito de outra área',
      lifeAreaId: outraArea,
      kind: 'check',
      frequency: 'daily',
      startDay: '2027-01-01',
    });

    const result = panel.read(ctx, areaId);

    expect(result.goals).toEqual([
      { id: goal.id, title: 'Correr 10 km', percent: 40, status: 'on_track' },
    ]);
    expect(result.habits).toEqual([{ id: habit.id, title: 'Alongar', icon: null }]);
  });

  it('lista os sonhos e as viagens da área', () => {
    const areaId = areaNamed('Saúde');
    const outraArea = areaNamed('Lazer');
    const sonho = insertDream({ title: 'Casa na praia', lifeAreaId: areaId });
    insertDream({ title: 'Sonho de outra área', lifeAreaId: outraArea });
    const viagemFeita = insertTrip({
      name: 'Serra',
      lifeAreaId: areaId,
      startDay: '2026-02-01',
      endDay: '2026-02-05',
    });
    const viagemFutura = insertTrip({
      name: 'Praia',
      lifeAreaId: areaId,
      startDay: '2027-06-01',
      endDay: '2027-06-10',
    });
    insertTrip({
      name: 'De outra área',
      lifeAreaId: outraArea,
      startDay: '2026-03-01',
      endDay: '2026-03-05',
    });
    insertTrip({
      name: 'Apagada',
      lifeAreaId: areaId,
      startDay: '2026-04-01',
      endDay: '2026-04-05',
      deletedAt: env.clock.now(),
    });
    handle.db
      .update(dreams)
      .set({ deletedAt: env.clock.now(), status: 'dreaming' })
      .where(eq(dreams.id, insertDream({ title: 'Sonho apagado', lifeAreaId: areaId })))
      .run();

    const result = panel.read(ctx, areaId);

    expect(result.dreams).toEqual([{ id: sonho, title: 'Casa na praia', status: 'dreaming' }]);
    expect(result.trips).toEqual([
      { id: viagemFeita, name: 'Serra', status: 'done' },
      { id: viagemFutura, name: 'Praia', status: 'planning' },
    ]);
  });

  it('lista as pessoas da área', () => {
    const areaId = areaNamed('Saúde');
    const outraArea = areaNamed('Lazer');
    const people = createPeopleService(core);
    const pessoa = people.create(ctx, {
      name: 'Marina',
      nickname: 'Mari',
      lifeAreaId: areaId,
    });
    people.create(ctx, { name: 'De outra área', lifeAreaId: outraArea });
    people.create(ctx, { name: 'Sem área' });

    const result = panel.read(ctx, areaId);

    expect(result.people).toEqual([
      { id: pessoa.id, name: 'Marina', nickname: 'Mari', photoFileId: null },
    ]);
  });

  it('lista até 20 notas ligadas pelos links, por atualização', () => {
    const areaId = areaNamed('Saúde');
    const cupolaId = seedCupola();
    const project = insertProject({ cupolaId, name: 'Reforma' });
    associateProject(project, areaId);
    const base = Date.parse('2026-01-01T12:00:00.000Z');
    const pageIds: string[] = [];
    for (let index = 0; index < 22; index += 1) {
      const pageId = insertPage(`Nota ${String(index)}`, base + index * 60_000);
      insertLink({
        sourceType: 'page',
        sourceId: pageId,
        targetType: 'project',
        targetId: project,
      });
      pageIds.push(pageId);
    }

    const result = panel.read(ctx, areaId);

    expect(result.notes).toHaveLength(20);
    expect(result.notes.map((note) => note.id)).toEqual(pageIds.slice(2, 22).reverse());
  });

  it('inclui a nota anexada ao próprio item da área', () => {
    const areaId = areaNamed('Saúde');
    const cupolaId = seedCupola();
    const project = insertProject({ cupolaId, name: 'Reforma' });
    associateProject(project, areaId);
    const pageId = insertPage('Nota do projeto', Date.parse('2026-05-01T12:00:00.000Z'));
    handle.db.update(projects).set({ pageId }).where(eq(projects.id, project)).run();

    const result = panel.read(ctx, areaId);

    expect(result.notes).toEqual([
      { id: pageId, title: 'Nota do projeto', updatedAt: Date.parse('2026-05-01T12:00:00.000Z') },
    ]);
  });

  it('traz o histórico da Roda da Vida da área nos últimos 12 meses', () => {
    const areaId = areaNamed('Saúde');
    const outraArea = areaNamed('Lazer');
    const now = env.clock.now();
    const insertScore = (area: string, month: string, score: number): void => {
      handle.db
        .insert(lifeWheelScores)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          month,
          lifeAreaId: area,
          score,
        })
        .run();
    };
    insertScore(areaId, '2026-01', 9);
    insertScore(areaId, '2026-02', 5);
    insertScore(areaId, '2027-01', 8);
    insertScore(outraArea, '2026-03', 7);

    const result = panel.read(ctx, areaId);

    expect(result.wheel).toEqual([
      { month: '2026-02', score: 5 },
      { month: '2027-01', score: 8 },
    ]);
  });
});

describe('acesso ao painel (2.9, 2.15)', () => {
  it('o membro da cúpula vê projeto, sonho e viagem de cúpula na sua área', () => {
    const ownerId = syntheticUser('Dona');
    const viewerId = syntheticUser('Leitora');
    const viewer = viewerContext(viewerId);
    const cupolaId = seedCupola(ownerId, [viewerId]);
    const areaId = seedArea(viewerId, 'Saúde');
    const project = insertProject({ cupolaId, name: 'Reforma', userId: ownerId });
    associateProject(project, areaId, viewerId);
    const sonho = insertDream({
      title: 'Casa compartilhada',
      lifeAreaId: areaId,
      cupolaId,
      userId: ownerId,
    });
    const viagem = insertTrip({
      name: 'Viagem compartilhada',
      lifeAreaId: areaId,
      cupolaId,
      userId: ownerId,
      startDay: '2026-02-01',
      endDay: '2026-02-05',
    });

    const result = panel.read(viewer, areaId);

    expect(result.projects.map((item) => item.id)).toEqual([project]);
    expect(result.dreams.map((item) => item.id)).toEqual([sonho]);
    expect(result.trips.map((item) => item.id)).toEqual([viagem]);
  });

  it('quem não é membro não vê os itens de cúpula na sua própria área', () => {
    const ownerId = syntheticUser('Dona');
    const outsiderId = syntheticUser('Estranha');
    const outsider = viewerContext(outsiderId);
    const cupolaId = seedCupola(ownerId, []);
    const areaId = seedArea(outsiderId, 'Saúde');
    const project = insertProject({ cupolaId, name: 'Reforma', userId: ownerId });
    associateProject(project, areaId, outsiderId);
    insertDream({
      title: 'Casa compartilhada',
      lifeAreaId: areaId,
      cupolaId,
      userId: ownerId,
    });
    insertTrip({
      name: 'Viagem compartilhada',
      lifeAreaId: areaId,
      cupolaId,
      userId: ownerId,
      startDay: '2026-02-01',
      endDay: '2026-02-05',
    });

    const result = panel.read(outsider, areaId);

    expect(result.projects).toEqual([]);
    expect(result.dreams).toEqual([]);
    expect(result.trips).toEqual([]);
  });
});
