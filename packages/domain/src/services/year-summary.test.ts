import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DiskFileStore } from '@cupula/storage';
import {
  cupolaMembers,
  cupolas,
  dreams,
  financeAccounts,
  financeCategories,
  financeTransactions,
  goals,
  habitLogs,
  habits,
  journalDays,
  lifeAreas,
  lifeWheelScores,
  newId,
  pages,
  projectMemberAreas,
  projectStatuses,
  projects,
  specialPages,
  tasks,
  travelTrips,
  users,
  weeklyReviews,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { ValidationError } from '../errors.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createTravelTripsService } from './travel-trips.ts';
import { createYearSummaryService } from './year-summary.ts';
import type { YearSummaryService } from './year-summary.ts';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let service: YearSummaryService;

function instant(day: string): number {
  return Date.parse(`${day}T12:00:00.000Z`);
}

function areaNamed(name: string): { id: string } {
  const row = handle.db
    .select({ id: lifeAreas.id })
    .from(lifeAreas)
    .where(and(eq(lifeAreas.userId, ctx.userId), eq(lifeAreas.name, name)))
    .get();
  if (row === undefined) throw new Error(`Área ${name} não encontrada.`);
  return row;
}

function insertGoal(input: {
  title: string;
  lifeAreaId?: string | null;
  completedAt?: number | null;
}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(goals)
    .values({
      id,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      title: input.title,
      kind: 'boolean',
      startDay: '2025-01-01',
      completedAt: input.completedAt ?? null,
      lifeAreaId: input.lifeAreaId ?? null,
    })
    .run();
  return id;
}

function insertHabit(input: {
  title: string;
  lifeAreaId?: string | null;
  kind?: 'check' | 'quantity';
  target?: number | null;
}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(habits)
    .values({
      id,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      title: input.title,
      kind: input.kind ?? 'check',
      target: input.target ?? null,
      frequency: 'daily',
      startDay: '2025-01-01',
      lifeAreaId: input.lifeAreaId ?? null,
    })
    .run();
  return id;
}

function insertHabitLog(habitId: string, day: string, value: number): void {
  const now = env.clock.now();
  handle.db
    .insert(habitLogs)
    .values({
      id: newId(),
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      habitId,
      day,
      value,
    })
    .run();
}

function insertDream(input: {
  title: string;
  lifeAreaId?: string | null;
  realizedDay?: string | null;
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
      status:
        input.realizedDay === null || input.realizedDay === undefined ? 'dreaming' : 'realized',
      realizedDay: input.realizedDay ?? null,
      lifeAreaId: input.lifeAreaId ?? null,
    })
    .run();
  return id;
}

function insertTrip(input: {
  name: string;
  lifeAreaId?: string | null;
  startDay: string;
  endDay: string;
  status?: 'dream' | 'planning' | 'cancelled';
  coverFileId?: string | null;
  cupolaId?: string | null;
  userId?: string;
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
      status: input.status ?? 'planning',
      startDay: input.startDay,
      endDay: input.endDay,
      timeZone: 'America/Sao_Paulo',
      coverFileId: input.coverFileId ?? null,
      lifeAreaId: input.lifeAreaId ?? null,
    })
    .run();
  return id;
}

function syntheticUser(displayName: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return id;
}

function seedCupola(ownerId: string, memberIds: readonly string[]): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(cupolas)
    .values({
      id,
      userId: ownerId,
      name: `Cúpula ${id.slice(0, 4)}`,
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
  closedAt?: number | null;
  userId?: string;
}): { id: string; statusId: string } {
  const id = newId();
  const statusId = newId();
  const now = env.clock.now();
  handle.db
    .insert(projectStatuses)
    .values({
      id: statusId,
      userId: input.userId ?? ctx.userId,
      cupolaId: input.cupolaId,
      name: `Concluído ${statusId}`,
      kind: 'done',
      palette: 'green',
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
      palette: 'green',
      closedAt: input.closedAt ?? null,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    })
    .run();
  return { id, statusId };
}

function insertWheel(areaId: string, month: string, score: number): void {
  const now = env.clock.now();
  handle.db
    .insert(lifeWheelScores)
    .values({
      id: newId(),
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      month,
      lifeAreaId: areaId,
      score,
    })
    .run();
}

function seedArea(userId: string, name: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(lifeAreas)
    .values({ id, userId, createdAt: now, updatedAt: now, name, position: 0 })
    .run();
  return id;
}

function viewerContext(userId: string): Ctx {
  return userCtx(userId, 'req-leitor', env.clock.now);
}

function insertAccount(userId = ctx.userId): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(financeAccounts)
    .values({
      id,
      userId,
      createdAt: now,
      updatedAt: now,
      name: 'Conta',
      kind: 'checking',
      openingBalanceCents: 0,
      openingDay: '2025-01-01',
      color: '#7f94a8',
    })
    .run();
  return id;
}

function insertCategory(name: string, kind: 'income' | 'expense', userId = ctx.userId): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(financeCategories)
    .values({
      id,
      userId,
      createdAt: now,
      updatedAt: now,
      name,
      kind,
      color: '#7f94a8',
    })
    .run();
  return id;
}

function insertTransaction(input: {
  accountId: string;
  kind: 'income' | 'expense';
  day: string;
  amountCents: number;
  categoryId?: string | null;
  status?: 'cleared' | 'planned';
  userId?: string;
}): void {
  const now = env.clock.now();
  handle.db
    .insert(financeTransactions)
    .values({
      id: newId(),
      userId: input.userId ?? ctx.userId,
      createdAt: now,
      updatedAt: now,
      kind: input.kind,
      day: input.day,
      amountCents: input.amountCents,
      accountId: input.accountId,
      categoryId: input.categoryId ?? null,
      description: 'Lançamento',
      status: input.status ?? 'cleared',
    })
    .run();
}

function insertJournalDay(input: {
  day: string;
  mood?: number | null;
  starred?: boolean;
  highlight?: string | null;
  pageId?: string | null;
}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(journalDays)
    .values({
      id,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      day: input.day,
      mood: input.mood ?? null,
      starred: input.starred ?? false,
      highlight: input.highlight ?? null,
      pageId: input.pageId ?? null,
    })
    .run();
  return id;
}

function insertPage(input: {
  title: string;
  createdAt: number;
  cupolaId?: string | null;
  userId?: string;
}): string {
  const id = newId();
  handle.db
    .insert(pages)
    .values({
      id,
      userId: input.userId ?? ctx.userId,
      createdAt: input.createdAt,
      updatedAt: input.createdAt,
      title: input.title,
      titleKey: input.title.toLowerCase(),
      cupolaId: input.cupolaId ?? null,
    })
    .run();
  return id;
}

function insertReview(input: {
  weekStart: string;
  status?: 'done' | 'skipped';
  pageId?: string | null;
  highlight?: string | null;
}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(weeklyReviews)
    .values({
      id,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      weekStart: input.weekStart,
      status: input.status ?? 'done',
      pageId: input.pageId ?? null,
      highlight: input.highlight ?? null,
      completedAt: input.status === 'skipped' ? null : now,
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
  status?: 'open' | 'done';
  completedAt?: number | null;
  userId?: string;
  projectId?: string | null;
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
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-ano-teste')),
    filesKey: Buffer.alloc(32, 1),
    dbKey: Buffer.alloc(32, 2),
    logger: silentLogger,
    now: env.clock.now,
  });
  service = createYearSummaryService(core, { trips: createTravelTripsService(core) });
});

afterEach(() => {
  handle.close();
  cleanup();
});

describe('ano por área (2.8)', () => {
  it('conta as tarefas concluídas de cada área só no ano', () => {
    const saude = areaNamed('Saúde');
    const carreira = areaNamed('Carreira');
    insertTask({
      title: 'Corrida',
      lifeAreaId: saude.id,
      status: 'done',
      completedAt: instant('2026-03-01'),
    });
    insertTask({
      title: 'Exame',
      lifeAreaId: saude.id,
      status: 'done',
      completedAt: instant('2026-12-31'),
    });
    insertTask({
      title: 'Corrida de 2027',
      lifeAreaId: saude.id,
      status: 'done',
      completedAt: instant('2027-01-02'),
    });
    insertTask({ title: 'Aberta', lifeAreaId: saude.id });
    insertTask({ title: 'Sem área', status: 'done', completedAt: instant('2026-04-01') });

    const summary = service.read(ctx, 2026);

    expect(summary.from).toBe('2026-01-01');
    expect(summary.to).toBe('2026-12-31');
    expect(summary.areas.find((area) => area.lifeAreaId === saude.id)).toMatchObject({
      lifeAreaName: 'Saúde',
      tasksDone: 2,
    });
    expect(summary.areas.find((area) => area.lifeAreaId === carreira.id)?.tasksDone).toBe(0);
    expect(summary.areas).toHaveLength(6);
  });

  it('conta as metas concluídas de cada área só no ano', () => {
    const saude = areaNamed('Saúde');
    const estudos = areaNamed('Estudos');
    insertGoal({
      title: 'Beber água',
      lifeAreaId: saude.id,
      completedAt: instant('2026-02-10'),
    });
    insertGoal({
      title: 'Correr 10 km',
      lifeAreaId: saude.id,
      completedAt: instant('2026-11-30'),
    });
    insertGoal({
      title: 'Meta de 2027',
      lifeAreaId: saude.id,
      completedAt: instant('2027-01-03'),
    });
    insertGoal({ title: 'Meta aberta', lifeAreaId: saude.id });

    const summary = service.read(ctx, 2026);

    expect(summary.areas.find((area) => area.lifeAreaId === saude.id)?.goalsDone).toBe(2);
    expect(summary.areas.find((area) => area.lifeAreaId === estudos.id)?.goalsDone).toBe(0);
  });

  it('conta os dias de hábito feitos por área, respeitando o alvo', () => {
    const saude = areaNamed('Saúde');
    const lazer = areaNamed('Lazer');
    const corrida = insertHabit({ title: 'Corrida', lifeAreaId: saude.id });
    const agua = insertHabit({
      title: 'Água',
      lifeAreaId: saude.id,
      kind: 'quantity',
      target: 3,
    });
    const leitura = insertHabit({ title: 'Leitura', lifeAreaId: lazer.id });
    insertHabitLog(corrida, '2026-01-01', 1);
    insertHabitLog(corrida, '2026-01-02', 1);
    insertHabitLog(corrida, '2025-12-31', 1);
    insertHabitLog(corrida, '2027-01-01', 1);
    insertHabitLog(agua, '2026-02-01', 2);
    insertHabitLog(agua, '2026-02-02', 3);
    insertHabitLog(leitura, '2026-03-01', 1);

    const summary = service.read(ctx, 2026);

    expect(summary.areas.find((area) => area.lifeAreaId === saude.id)?.habitDays).toBe(3);
    expect(summary.areas.find((area) => area.lifeAreaId === lazer.id)?.habitDays).toBe(1);
  });

  it('conta os sonhos realizados e as viagens terminadas de cada área no ano', () => {
    const saude = areaNamed('Saúde');
    const lazer = areaNamed('Lazer');
    insertDream({ title: 'Viagem ao mar', lifeAreaId: saude.id, realizedDay: '2026-04-10' });
    insertDream({ title: 'Sonho de 2027', lifeAreaId: saude.id, realizedDay: '2027-01-05' });
    insertDream({ title: 'Sonho do lazer', lifeAreaId: lazer.id, realizedDay: '2026-06-01' });
    insertTrip({
      name: 'Serra',
      lifeAreaId: saude.id,
      startDay: '2026-02-01',
      endDay: '2026-02-05',
    });
    insertTrip({
      name: 'Praia',
      lifeAreaId: saude.id,
      startDay: '2026-12-20',
      endDay: '2026-12-27',
    });
    insertTrip({
      name: 'Viagem de 2027',
      lifeAreaId: saude.id,
      startDay: '2027-01-02',
      endDay: '2027-01-09',
    });
    insertTrip({
      name: 'Cancelada',
      lifeAreaId: saude.id,
      startDay: '2026-08-01',
      endDay: '2026-08-02',
      status: 'cancelled',
    });

    const summary = service.read(ctx, 2026);

    expect(summary.areas.find((area) => area.lifeAreaId === saude.id)).toMatchObject({
      dreamsRealized: 1,
      tripsDone: 2,
    });
    expect(summary.areas.find((area) => area.lifeAreaId === lazer.id)).toMatchObject({
      dreamsRealized: 1,
      tripsDone: 0,
    });
  });

  it('conta os projetos fechados no ano pela associação de área de cada usuário', () => {
    const saude = areaNamed('Saúde');
    const carreira = areaNamed('Carreira');
    const cupolaId = seedCupola(ctx.userId, []);
    const otherUser = syntheticUser('Outra pessoa');
    const fechado = insertProject({
      cupolaId,
      name: 'Reforma',
      closedAt: instant('2026-05-20'),
    });
    const antigo = insertProject({
      cupolaId,
      name: 'Antigo',
      closedAt: instant('2025-05-20'),
    });
    const outraArea = insertProject({
      cupolaId,
      name: 'Curso',
      closedAt: instant('2026-06-01'),
    });
    const doOutro = insertProject({
      cupolaId,
      name: 'Do outro',
      closedAt: instant('2026-07-01'),
    });
    associateProject(fechado.id, saude.id);
    associateProject(antigo.id, saude.id);
    associateProject(outraArea.id, carreira.id);
    associateProject(doOutro.id, saude.id, otherUser);

    const summary = service.read(ctx, 2026);

    expect(summary.areas.find((area) => area.lifeAreaId === saude.id)?.projectsClosed).toBe(1);
    expect(summary.areas.find((area) => area.lifeAreaId === carreira.id)?.projectsClosed).toBe(1);
  });

  it('calcula a média da Roda da Vida do ano por área, com uma casa decimal', () => {
    const saude = areaNamed('Saúde');
    const carreira = areaNamed('Carreira');
    const lazer = areaNamed('Lazer');
    insertWheel(saude.id, '2026-01', 6);
    insertWheel(saude.id, '2026-07', 8);
    insertWheel(saude.id, '2027-01', 2);
    insertWheel(carreira.id, '2026-02', 6);
    insertWheel(carreira.id, '2026-03', 7);
    insertWheel(carreira.id, '2026-04', 7);

    const summary = service.read(ctx, 2026);

    expect(summary.areas.find((area) => area.lifeAreaId === saude.id)?.wheelAverage).toBe(7);
    expect(summary.areas.find((area) => area.lifeAreaId === carreira.id)?.wheelAverage).toBe(6.7);
    expect(summary.areas.find((area) => area.lifeAreaId === lazer.id)?.wheelAverage).toBeNull();
  });
});

describe('hábitos (2.8)', () => {
  it('mostra as três maiores sequências de hábitos dentro do ano', () => {
    const corrida = insertHabit({ title: 'Corrida' });
    const agua = insertHabit({ title: 'Água' });
    const leitura = insertHabit({ title: 'Leitura' });
    const meditacao = insertHabit({ title: 'Meditação' });
    for (const day of [
      '2025-12-20',
      '2025-12-21',
      '2025-12-22',
      '2025-12-23',
      '2025-12-24',
      '2025-12-25',
      '2025-12-26',
      '2025-12-27',
      '2025-12-28',
      '2025-12-29',
      '2025-12-30',
      '2025-12-31',
      '2026-01-01',
      '2026-01-02',
      '2026-01-03',
      '2026-01-04',
      '2026-01-05',
    ]) {
      insertHabitLog(corrida, day, 1);
    }
    for (const day of ['2026-02-01', '2026-02-02', '2026-02-03', '2026-02-04']) {
      insertHabitLog(agua, day, 1);
    }
    for (const day of ['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-10']) {
      insertHabitLog(leitura, day, 1);
    }
    for (const day of ['2026-04-01', '2026-04-02', '2026-04-03']) {
      insertHabitLog(meditacao, day, 1);
    }
    for (const day of ['2026-05-01', '2026-05-02']) {
      insertHabitLog(meditacao, day, 0);
    }

    const summary = service.read(ctx, 2026);

    expect(summary.habitStreaks).toEqual([
      { habitId: corrida, title: 'Corrida', days: 5 },
      { habitId: agua, title: 'Água', days: 4 },
      { habitId: leitura, title: 'Leitura', days: 3 },
    ]);
  });
});

describe('destaques (2.8)', () => {
  it('junta o destaque das revisões feitas com os dias com estrela e destaque não vazio, por data', () => {
    insertReview({
      weekStart: '2026-03-02',
      highlight: 'Viagem em família',
    });
    insertReview({
      weekStart: '2026-06-01',
      status: 'skipped',
      highlight: 'Não conta',
    });
    insertJournalDay({
      day: '2026-01-10',
      starred: true,
      highlight: 'Primeiro mergulho',
    });
    insertJournalDay({ day: '2026-05-01', starred: true });
    insertJournalDay({ day: '2026-05-02', highlight: 'Sem estrela' });
    insertJournalDay({ day: '2026-05-03', starred: true, highlight: '   ' });

    const summary = service.read(ctx, 2026);

    expect(summary.highlights).toEqual([
      { day: '2026-01-10', text: 'Primeiro mergulho' },
      { day: '2026-03-02', text: 'Viagem em família' },
    ]);
  });
});

describe('notas (2.8)', () => {
  it('conta as notas escritas sem diário, revisões e páginas-mãe', () => {
    insertPage({ title: 'Projeto da casa', createdAt: instant('2026-03-01') });
    insertPage({ title: 'Nota de 2025', createdAt: instant('2025-03-01') });
    const diarioPage = insertPage({ title: 'Diário: 1 de maio', createdAt: instant('2026-05-01') });
    const revisaoPage = insertPage({
      title: 'Revisão: semana 18',
      createdAt: instant('2026-05-04'),
    });
    const motherPage = insertPage({ title: 'Diário', createdAt: instant('2026-01-01') });
    insertJournalDay({ day: '2026-05-01', mood: 4, pageId: diarioPage });
    insertJournalDay({ day: '2026-05-02', mood: 5 });
    insertReview({ weekStart: '2026-05-04', pageId: revisaoPage });
    insertReview({ weekStart: '2026-05-11', status: 'skipped' });
    const now = env.clock.now();
    handle.db
      .insert(specialPages)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        kind: 'journal',
        pageId: motherPage,
      })
      .run();

    const summary = service.read(ctx, 2026);

    expect(summary.notes).toEqual({ written: 1, journalDays: 1, reviews: 1 });
  });
});

describe('humor (2.8)', () => {
  it('calcula a média por mês e a distribuição das notas do ano', () => {
    insertJournalDay({ day: '2026-01-01', mood: 4 });
    insertJournalDay({ day: '2026-01-10', mood: 5 });
    insertJournalDay({ day: '2026-01-20', mood: 5 });
    insertJournalDay({ day: '2026-02-02', mood: 3 });
    insertJournalDay({ day: '2026-02-03' });
    insertJournalDay({ day: '2025-12-31', mood: 1 });
    insertJournalDay({ day: '2027-01-01', mood: 2 });

    const summary = service.read(ctx, 2026);

    expect(summary.mood.monthly).toEqual([
      4.7,
      3,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(summary.mood.distribution).toEqual([
      { mood: 1, count: 0 },
      { mood: 2, count: 0 },
      { mood: 3, count: 1 },
      { mood: 4, count: 1 },
      { mood: 5, count: 2 },
    ]);
  });
});

describe('finanças (2.8)', () => {
  it('soma receitas, despesas, saldo e as três maiores categorias do ano', () => {
    const account = insertAccount();
    const mercado = insertCategory('Mercado', 'expense');
    const moradia = insertCategory('Moradia', 'expense');
    const lazer = insertCategory('Lazer', 'expense');
    const salario = insertCategory('Salário', 'income');
    insertTransaction({
      accountId: account,
      kind: 'income',
      day: '2026-01-05',
      amountCents: 500_000,
      categoryId: salario,
    });
    insertTransaction({
      accountId: account,
      kind: 'expense',
      day: '2026-01-10',
      amountCents: 120_000,
      categoryId: mercado,
    });
    insertTransaction({
      accountId: account,
      kind: 'expense',
      day: '2026-02-10',
      amountCents: 80_000,
      categoryId: mercado,
    });
    insertTransaction({
      accountId: account,
      kind: 'expense',
      day: '2026-03-10',
      amountCents: 50_000,
      categoryId: moradia,
    });
    insertTransaction({
      accountId: account,
      kind: 'expense',
      day: '2026-04-10',
      amountCents: 50_000,
      categoryId: lazer,
    });
    insertTransaction({
      accountId: account,
      kind: 'expense',
      day: '2025-12-31',
      amountCents: 100_000,
      categoryId: mercado,
    });
    insertTransaction({
      accountId: account,
      kind: 'expense',
      day: '2026-06-10',
      amountCents: 99_999,
      categoryId: mercado,
      status: 'planned',
    });

    const summary = service.read(ctx, 2026);

    expect(summary.finance).toEqual({
      incomeCents: 500_000,
      expenseCents: 300_000,
      balanceCents: 200_000,
      topCategories: [
        { categoryId: mercado, name: 'Mercado', amountCents: 200_000 },
        { categoryId: lazer, name: 'Lazer', amountCents: 50_000 },
        { categoryId: moradia, name: 'Moradia', amountCents: 50_000 },
      ],
    });
  });
});

describe('listas (2.8)', () => {
  it('lista os sonhos realizados no ano por data', () => {
    const saude = areaNamed('Saúde');
    insertDream({ title: 'Casa na praia', lifeAreaId: saude.id, realizedDay: '2026-07-10' });
    insertDream({ title: 'Curso de mergulho', realizedDay: '2026-01-05' });
    insertDream({ title: 'Sonho de 2027', realizedDay: '2027-01-04' });
    insertDream({ title: 'Ainda sonhando' });

    const summary = service.read(ctx, 2026);

    expect(summary.dreams.map((dream) => [dream.title, dream.day, dream.imageFileId])).toEqual([
      ['Curso de mergulho', '2026-01-05', null],
      ['Casa na praia', '2026-07-10', null],
    ]);
  });

  it('lista as viagens com fim no ano, com as datas efetivas', () => {
    insertTrip({
      name: 'Serra',
      startDay: '2026-02-01',
      endDay: '2026-02-05',
    });
    insertTrip({
      name: 'Praia',
      startDay: '2026-12-20',
      endDay: '2026-12-27',
    });
    insertTrip({
      name: '2027',
      startDay: '2027-01-02',
      endDay: '2027-01-09',
    });

    const summary = service.read(ctx, 2026);

    expect(
      summary.trips.map((trip) => [trip.name, trip.startDay, trip.endDay, trip.coverFileId]),
    ).toEqual([
      ['Serra', '2026-02-01', '2026-02-05', null],
      ['Praia', '2026-12-20', '2026-12-27', null],
    ]);
  });

  it('lista as metas concluídas no ano por data', () => {
    const saude = areaNamed('Saúde');
    insertGoal({
      title: 'Beber água',
      lifeAreaId: saude.id,
      completedAt: instant('2026-02-10'),
    });
    insertGoal({
      title: 'Correr 10 km',
      lifeAreaId: saude.id,
      completedAt: instant('2026-11-30'),
    });
    insertGoal({ title: 'Meta de 2027', completedAt: instant('2027-01-03') });

    const summary = service.read(ctx, 2026);

    expect(summary.goals.map((goal) => [goal.title, goal.day])).toEqual([
      ['Beber água', '2026-02-10'],
      ['Correr 10 km', '2026-11-30'],
    ]);
  });
});

describe('limites do ano (2.8)', () => {
  it('recusa o ano futuro', () => {
    expect(() => service.read(ctx, 2028)).toThrow(ValidationError);
  });

  it('recusa ano antes de 2000', () => {
    expect(() => service.read(ctx, 1999)).toThrow(ValidationError);
  });

  it('o ano corrente vai de 1º de janeiro até hoje', () => {
    insertDream({ title: 'Sonho do ano', realizedDay: '2027-01-10' });
    insertDream({ title: 'Sonho do ano passado', realizedDay: '2026-12-31' });

    const summary = service.read(ctx, 2027);

    expect(summary.from).toBe('2027-01-01');
    expect(summary.to).toBe('2027-01-15');
    expect(summary.dreams.map((dream) => dream.title)).toEqual(['Sonho do ano']);
  });
});

describe('acesso (2.8, 2.15)', () => {
  it('o membro da cúpula vê os itens de cúpula que lê no ano', () => {
    const ownerId = syntheticUser('Dona');
    const viewerId = syntheticUser('Leitora');
    const viewer = viewerContext(viewerId);
    const cupolaId = seedCupola(ownerId, [viewerId]);
    const areaId = seedArea(viewerId, 'Saúde');
    const sharedDream = insertDream({
      title: 'Casa compartilhada',
      cupolaId,
      userId: ownerId,
      realizedDay: '2026-03-03',
    });
    insertDream({
      title: 'Sonho pessoal do dono',
      userId: ownerId,
      realizedDay: '2026-04-04',
    });
    const sharedTrip = insertTrip({
      name: 'Viagem da cúpula',
      cupolaId,
      userId: ownerId,
      startDay: '2026-07-01',
      endDay: '2026-07-10',
    });
    insertTrip({
      name: 'Viagem pessoal do dono',
      userId: ownerId,
      startDay: '2026-08-01',
      endDay: '2026-08-10',
    });
    const project = insertProject({
      cupolaId,
      userId: ownerId,
      name: 'Reforma da cúpula',
      closedAt: instant('2026-09-01'),
    });
    associateProject(project.id, areaId, viewerId);
    insertTask({
      userId: ownerId,
      projectId: project.id,
      title: 'Pintar a sala',
      lifeAreaId: areaId,
      status: 'done',
      completedAt: instant('2026-06-01'),
    });
    insertPage({
      title: 'Nota da cúpula',
      cupolaId,
      userId: ownerId,
      createdAt: instant('2026-10-01'),
    });
    insertPage({
      title: 'Nota pessoal do dono',
      userId: ownerId,
      createdAt: instant('2026-10-02'),
    });

    const summary = service.read(viewer, 2026);

    expect(summary.dreams.map((dream) => dream.id)).toEqual([sharedDream]);
    expect(summary.trips.map((trip) => trip.id)).toEqual([sharedTrip]);
    expect(summary.areas.find((area) => area.lifeAreaId === areaId)).toMatchObject({
      tasksDone: 1,
      projectsClosed: 1,
    });
    expect(summary.notes.written).toBe(1);
  });

  it('quem não é membro não vê sonho, viagem, tarefa nem nota da cúpula', () => {
    const ownerId = syntheticUser('Dona');
    const outsiderId = syntheticUser('Estranha');
    const outsider = viewerContext(outsiderId);
    const cupolaId = seedCupola(ownerId, []);
    const areaId = seedArea(outsiderId, 'Saúde');
    const project = insertProject({
      cupolaId,
      userId: ownerId,
      name: 'Reforma da cúpula',
      closedAt: instant('2026-09-01'),
    });
    associateProject(project.id, areaId, outsiderId);
    insertDream({
      title: 'Casa compartilhada',
      cupolaId,
      userId: ownerId,
      realizedDay: '2026-03-03',
    });
    insertTrip({
      name: 'Viagem da cúpula',
      cupolaId,
      userId: ownerId,
      startDay: '2026-07-01',
      endDay: '2026-07-10',
    });
    insertTask({
      userId: ownerId,
      projectId: project.id,
      title: 'Pintar a sala',
      lifeAreaId: areaId,
      status: 'done',
      completedAt: instant('2026-06-01'),
    });
    insertPage({
      title: 'Nota da cúpula',
      cupolaId,
      userId: ownerId,
      createdAt: instant('2026-10-01'),
    });

    const summary = service.read(outsider, 2026);

    expect(summary.dreams).toEqual([]);
    expect(summary.trips).toEqual([]);
    expect(summary.areas.find((area) => area.lifeAreaId === areaId)).toMatchObject({
      tasksDone: 0,
      projectsClosed: 0,
    });
    expect(summary.notes.written).toBe(0);
  });

  it('as finanças do ano são só as pessoais', () => {
    const ownerId = syntheticUser('Dona');
    const ownerAccount = insertAccount(ownerId);
    const ownerIncome = insertCategory('Salário', 'income', ownerId);
    const ownerExpense = insertCategory('Mercado', 'expense', ownerId);
    insertTransaction({
      userId: ownerId,
      accountId: ownerAccount,
      kind: 'income',
      day: '2026-01-05',
      amountCents: 900_000,
      categoryId: ownerIncome,
    });
    insertTransaction({
      userId: ownerId,
      accountId: ownerAccount,
      kind: 'expense',
      day: '2026-01-06',
      amountCents: 300_000,
      categoryId: ownerExpense,
    });
    const account = insertAccount();
    const income = insertCategory('Meu salário', 'income');
    insertTransaction({
      accountId: account,
      kind: 'income',
      day: '2026-02-05',
      amountCents: 200_000,
      categoryId: income,
    });

    const summary = service.read(ctx, 2026);

    expect(summary.finance.incomeCents).toBe(200_000);
    expect(summary.finance.expenseCents).toBe(0);
    expect(summary.finance.balanceCents).toBe(200_000);
  });
});
