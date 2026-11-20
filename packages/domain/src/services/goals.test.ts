import path from 'node:path';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIMITS } from '@cupula/contracts';
import type { ActivityEntry, GoalCreateInput, GoalDetail, GoalMilestone } from '@cupula/contracts';
import {
  financeAccounts,
  goalCheckins,
  goalFinanceAccounts,
  goalMilestones,
  goals,
  habitLogs,
  habits,
  lifeAreas,
  newId,
  projectStatuses,
  projects as projectsTable,
  taskCompletions,
  tasks as tasksTable,
  users,
} from '@cupula/db';
import type {
  DatabaseHandle,
  LifeArea as LifeAreaRow,
  NewFinanceAccount,
  NewGoal,
  NewGoalCheckin,
  NewGoalMilestone,
  NewHabit,
  NewProject,
  NewTask,
  NewUser,
} from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { addDays, formatDay, zonedDateTimeToInstant } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { createGoalSourceRegistry } from '../goals/sources.ts';
import { GoalSourceRegistry, habitGoalSource, manualGoalSource } from '../goals/sources.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createCupolasService } from './cupolas.ts';
import { createFinanceAccountsService } from './finance-accounts.ts';
import { createFinanceCategoriesService } from './finance-categories.ts';
import { createFinanceTransactionsService } from './finance-transactions.ts';
import { createGoalsService } from './goals.ts';
import type { GoalsService } from './goals.ts';

/**
 * `GoalsService` (contrato da fase 4, seções 2.6, 3.4, 4.3, 5.2, 6.2 e 6.3): CRUD, estados,
 * check-ins, marcos, fonte por hábito (I4), conversão de hábito removido, status e
 * projeção, tetos, referências de outro usuário e desfazer (I8).
 */

const TIME_ZONE = 'America/Sao_Paulo';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let service: GoalsService;
let activity: ActivityService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-goals-teste')),
    filesKey: Buffer.alloc(32, 31),
    dbKey: Buffer.alloc(32, 32),
    logger: silentLogger,
    now: env.clock.now,
  });
  service = createGoalsService(core);
  activity = createActivityService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

function today(): string {
  return formatDay(env.clock.now(), TIME_ZONE);
}

function dayOffset(days: number): string {
  return addDays(today(), days);
}

function areas(): LifeAreaRow[] {
  return handle.db
    .select()
    .from(lifeAreas)
    .where(eq(lifeAreas.userId, ctx.userId))
    .orderBy(asc(lifeAreas.position))
    .all();
}

function createNumeric(overrides: Partial<GoalCreateInput> = {}): GoalDetail {
  return service.create(ctx, {
    title: 'Ler 600 páginas',
    kind: 'numeric',
    unit: 'páginas',
    startValue: 0,
    targetValue: 100,
    startDay: dayOffset(-10),
    dueDay: dayOffset(10),
    ...overrides,
  });
}

function createBoolean(overrides: Partial<GoalCreateInput> = {}): GoalDetail {
  return service.create(ctx, { title: 'Terminar o curso', kind: 'boolean', ...overrides });
}

function createMilestones(overrides: Partial<GoalCreateInput> = {}): GoalDetail {
  return service.create(ctx, { title: 'Reformar a casa', kind: 'milestones', ...overrides });
}

function seedHabit(overrides: Partial<NewHabit> = {}, userId = ctx.userId): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(habits)
    .values({
      id,
      userId,
      createdAt: now,
      updatedAt: now,
      title: 'Ler',
      kind: 'quantity',
      target: 10,
      unit: 'páginas',
      step: 1,
      frequency: 'daily',
      startDay: dayOffset(-10),
      position: 0,
      ...overrides,
    })
    .run();
  return id;
}

function seedLog(habitId: string, day: string, value: number): void {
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

function seedUser(displayName: string): string {
  const now = env.clock.now();
  const id = newId();
  const row: NewUser = { id, createdAt: now, updatedAt: now, displayName };
  handle.db.insert(users).values(row).run();
  return id;
}

function seedArea(userId: string, name: string, position: number): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(lifeAreas)
    .values({ id, userId, createdAt: now, updatedAt: now, name, position })
    .run();
  return id;
}

function seedGoalRow(userId: string, overrides: Partial<NewGoal> = {}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(goals)
    .values({
      id,
      userId,
      createdAt: now,
      updatedAt: now,
      title: 'Meta de teste',
      kind: 'numeric',
      source: 'manual',
      startValue: 0,
      targetValue: 100,
      startDay: dayOffset(-10),
      position: 0,
      ...overrides,
    })
    .run();
  return id;
}

function seedCheckinRow(goalId: string, userId: string, day: string, value: number): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(goalCheckins)
    .values({ id, userId, createdAt: now, updatedAt: now, goalId, day, value })
    .run();
  return id;
}

function seedMilestoneRow(goalId: string, userId: string, title: string, position: number): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(goalMilestones)
    .values({ id, userId, createdAt: now, updatedAt: now, goalId, title, position })
    .run();
  return id;
}

function seedAccount(overrides: Partial<NewFinanceAccount> = {}, userId = ctx.userId): string {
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
      openingDay: dayOffset(-30),
      color: '#7aa38a',
      ...overrides,
    })
    .run();
  return id;
}

/**
 * Serviço com uma fonte `finance` de teste: a A3 só grava e lê a métrica e as contas; a
 * leitura do saldo chega na B4. Sem isso, toda leitura de meta `finance` cairia no
 * esqueleto que lança "ainda não implementada".
 */
function createFinanceService(): GoalsService {
  const sources = new GoalSourceRegistry();
  sources.register(manualGoalSource);
  sources.register(habitGoalSource);
  sources.register({
    id: 'finance',
    read: (sourceContext) => ({
      currentValue: sourceContext.goal.startValue ?? 0,
      series: [],
      habitRemoved: false,
    }),
  });
  return createGoalsService(core, { sources });
}

/** Contas vivas ligadas a uma meta, para conferir a troca de lista (2.7). */
function linkedAccounts(goalId: string): string[] {
  return handle.db
    .select({ accountId: goalFinanceAccounts.accountId })
    .from(goalFinanceAccounts)
    .where(
      and(
        eq(goalFinanceAccounts.userId, ctx.userId),
        eq(goalFinanceAccounts.goalId, goalId),
        isNull(goalFinanceAccounts.deletedAt),
      ),
    )
    .all()
    .map((row) => row.accountId);
}

function entries(): ActivityEntry[] {
  return activity.list(ctx, { limit: 100 }).items;
}

function entryOf(entityType: string): ActivityEntry {
  const found = entries().find((entry) => entry.entityType === entityType);
  if (found === undefined) {
    throw new Error(`nenhuma entrada de atividade ${entityType}`);
  }
  return found;
}

function milestoneAt(detail: GoalDetail, index: number): GoalMilestone {
  const found = detail.milestones[index];
  if (found === undefined) {
    throw new Error(`a meta não tem o marco ${String(index)}`);
  }
  return found;
}

/** Id válido que não existe em nenhuma tabela. */
const MISSING_ID = '01234567-89ab-7def-8123-456789abcdef';

/** Conta as instruções SQL preparadas durante `run` (padrão de `habits.test.ts`). */
function countPrepared(needle: string, run: () => void): number {
  const spy = vi.spyOn(handle.sqlite, 'prepare');
  try {
    run();
    return spy.mock.calls.filter(([source]) => source.includes(needle)).length;
  } finally {
    spy.mockRestore();
  }
}

/** Todas as instruções preparadas durante `run`. */
function countAllPrepared(run: () => void): number {
  const spy = vi.spyOn(handle.sqlite, 'prepare');
  try {
    run();
    return spy.mock.calls.length;
  } finally {
    spy.mockRestore();
  }
}

function conflictOf(run: () => void): ConflictError {
  try {
    run();
  } catch (error) {
    if (error instanceof ConflictError) {
      return error;
    }
    throw error;
  }
  throw new Error('esperava ConflictError');
}

describe('CRUD, revisão e ordem (4.3)', () => {
  it('cria, lê, altera, reordena, arquiva e exclui', () => {
    const areaId = areas()[0]?.id;
    if (areaId === undefined) {
      throw new Error('as áreas padrão não foram semeadas');
    }
    const first = service.create(ctx, {
      title: 'Meta A',
      description: 'Descrição',
      kind: 'numeric',
      unit: 'páginas',
      startValue: 0,
      targetValue: 100,
      startDay: dayOffset(-5),
      lifeAreaId: areaId,
    });
    expect(first.revision).toBe(1);
    expect(first.lifeAreaId).toBe(areaId);
    expect(first.progress).toEqual({ currentValue: 0, percent: 0, status: 'no_due' });

    const second = service.create(ctx, {
      title: 'Meta B',
      kind: 'boolean',
    });
    expect(service.list(ctx, { archived: false }).items.map((goal) => goal.title)).toEqual([
      'Meta A',
      'Meta B',
    ]);

    const updated = service.update(ctx, first.id, { baseRevision: 1, title: 'Meta A2' });
    expect(updated.title).toBe('Meta A2');
    expect(updated.revision).toBe(2);
    expect(() => service.update(ctx, first.id, { baseRevision: 1, title: 'Meta A3' })).toThrow(
      ConflictError,
    );

    const reordered = service.reorder(ctx, { ids: [second.id, first.id] });
    expect(reordered.items.map((goal) => goal.title)).toEqual(['Meta B', 'Meta A2']);

    service.archive(ctx, first.id);
    expect(service.list(ctx, { archived: false }).items.map((goal) => goal.id)).toEqual([
      second.id,
    ]);
    expect(service.list(ctx, { archived: true }).items).toHaveLength(2);
    service.unarchive(ctx, first.id);
    expect(service.list(ctx, { archived: false }).items).toHaveLength(2);

    service.remove(ctx, second.id);
    expect(() => service.get(ctx, second.id)).toThrow(NotFoundError);
    expect(service.list(ctx, { archived: false }).items.map((goal) => goal.id)).toEqual([first.id]);
  });

  it('recusa ordem que não contém todas as metas', () => {
    const first = createNumeric({ title: 'Uma' });
    createNumeric({ title: 'Duas' });
    expect(() => service.reorder(ctx, { ids: [first.id] })).toThrow(ValidationError);
  });
});

describe('estados complete e reopen (2.6)', () => {
  it('conclui e reabre meta sim/não', () => {
    const goal = createBoolean();
    expect(goal.progress.status).toBe('no_due');

    const done = service.complete(ctx, goal.id);
    expect(done.completedAt).not.toBeNull();
    expect(done.progress).toEqual({ currentValue: 1, percent: 100, status: 'completed' });

    const reopened = service.reopen(ctx, goal.id);
    expect(reopened.completedAt).toBeNull();
    expect(reopened.progress.percent).toBe(0);
    expect(reopened.progress.status).toBe('no_due');
  });

  it('meta numérica não aceita conclusão manual', () => {
    const goal = createNumeric();
    expect(() => service.complete(ctx, goal.id)).toThrow(ValidationError);
  });
});

describe('check-ins manuais (2.6)', () => {
  it('vale o último registro do mesmo dia e reabre ao corrigir para baixo', () => {
    const goal = createNumeric({ startDay: dayOffset(-5), dueDay: dayOffset(5) });
    service.addCheckin(ctx, goal.id, { day: dayOffset(-1), value: 40 });
    env.clock.advance(1_000);
    service.addCheckin(ctx, goal.id, { day: dayOffset(-1), value: 60 });

    const detail = service.get(ctx, goal.id);
    expect(detail.checkins.map((checkin) => checkin.value)).toEqual([40, 60]);
    expect(detail.progress.currentValue).toBe(60);
    expect(detail.completedAt).toBeNull();

    env.clock.advance(1_000);
    const completed = service.addCheckin(ctx, goal.id, { day: today(), value: 100 });
    expect(completed.progress).toEqual({ currentValue: 100, percent: 100, status: 'completed' });
    expect(completed.completedAt).not.toBeNull();

    env.clock.advance(1_000);
    const reopened = service.addCheckin(ctx, goal.id, { day: today(), value: 50 });
    expect(reopened.progress.currentValue).toBe(50);
    expect(reopened.completedAt).toBeNull();

    const last = reopened.checkins.at(-1);
    if (last === undefined) {
      throw new Error('o check-in recém-criado não voltou no detalhe');
    }
    const removed = service.removeCheckin(ctx, goal.id, last.id);
    expect(removed.progress.currentValue).toBe(100);
    expect(removed.completedAt).not.toBeNull();
  });

  it('recusa dia futuro e dia anterior ao início', () => {
    const goal = createNumeric({ startDay: dayOffset(-5) });
    expect(() => service.addCheckin(ctx, goal.id, { day: dayOffset(1), value: 1 })).toThrow(
      ValidationError,
    );
    expect(() => service.addCheckin(ctx, goal.id, { day: dayOffset(-6), value: 1 })).toThrow(
      ValidationError,
    );
  });

  it('meta de hábito recusa check-in manual', () => {
    const habitId = seedHabit();
    const goal = createNumeric({
      source: 'habit',
      habitId,
      habitMetric: 'sum',
      startDay: dayOffset(-10),
    });
    expect(() => service.addCheckin(ctx, goal.id, { day: today(), value: 1 })).toThrow(
      ValidationError,
    );
  });
});

describe('marcos (2.6)', () => {
  it('conta o progresso, reordena e reabre ao remover marco', () => {
    const goal = createMilestones();
    const first = service.addMilestone(ctx, goal.id, { title: 'Planta', dueDay: dayOffset(5) });
    const second = service.addMilestone(ctx, goal.id, { title: 'Obra' });
    expect(second.milestones.map((milestone) => milestone.position)).toEqual([0, 1]);
    expect(first.progress.percent).toBe(0);

    const half = service.updateMilestone(ctx, goal.id, milestoneAt(first, 0).id, {
      done: true,
    });
    expect(half.progress.percent).toBe(50);
    expect(half.milestones[0]?.doneAt).not.toBeNull();

    const third = service.addMilestone(ctx, goal.id, { title: 'Mudança' });
    expect(third.progress.percent).toBeCloseTo(100 / 3, 5);

    const ordered = service.reorderMilestones(ctx, goal.id, {
      ids: [milestoneAt(third, 2).id, milestoneAt(first, 0).id, milestoneAt(second, 1).id],
    });
    expect(ordered.milestones.map((milestone) => milestone.title)).toEqual([
      'Mudança',
      'Planta',
      'Obra',
    ]);

    const partial = service.updateMilestone(ctx, goal.id, milestoneAt(second, 1).id, {
      done: true,
    });
    expect(partial.progress.percent).toBeCloseTo(66.67, 1);

    const done = service.updateMilestone(ctx, goal.id, milestoneAt(third, 2).id, {
      done: true,
    });
    expect(done.progress.percent).toBe(100);
    expect(done.completedAt).not.toBeNull();

    const reopened = service.updateMilestone(ctx, goal.id, milestoneAt(second, 1).id, {
      done: false,
    });
    expect(reopened.progress.percent).toBeCloseTo(66.67, 1);
    expect(reopened.completedAt).toBeNull();

    const removed = service.removeMilestone(ctx, goal.id, milestoneAt(third, 2).id);
    expect(removed.progress.percent).toBe(50);
    expect(removed.completedAt).toBeNull();

    const completed = service.complete(ctx, goal.id);
    expect(completed.completedAt).not.toBeNull();
    expect(service.reopen(ctx, goal.id).completedAt).toBeNull();
  });

  it('só meta por marcos aceita marcos', () => {
    const goal = createNumeric();
    expect(() => service.addMilestone(ctx, goal.id, { title: 'Marco' })).toThrow(ValidationError);
  });
});

describe('fonte por hábito (I4)', () => {
  it('sum acompanha a soma dos registros do hábito', () => {
    const habitId = seedHabit({ target: 10, startDay: dayOffset(-10) });
    const goal = createNumeric({
      source: 'habit',
      habitId,
      habitMetric: 'sum',
      startDay: dayOffset(-10),
    });
    expect(goal.progress.currentValue).toBe(0);
    expect(goal.progress.percent).toBe(0);

    seedLog(habitId, dayOffset(-2), 3);
    seedLog(habitId, dayOffset(-1), 4);
    const detail = service.get(ctx, goal.id);
    expect(detail.progress.currentValue).toBe(7);
    expect(detail.progress.percent).toBeCloseTo(7, 10);

    const progress = service.progress(ctx, goal.id);
    expect(progress.real.at(-1)).toEqual({ day: dayOffset(-1), value: 7 });
    expect(progress.currentValue).toBe(7);
  });

  it('days conta dias cumpridos e muda quando um registro entra', () => {
    const habitId = seedHabit({ target: 10, startDay: dayOffset(-10) });
    const goal = createNumeric({
      source: 'habit',
      habitId,
      habitMetric: 'days',
      startValue: 0,
      targetValue: 5,
      startDay: dayOffset(-10),
    });
    seedLog(habitId, dayOffset(-2), 3);
    expect(service.get(ctx, goal.id).progress.currentValue).toBe(0);

    seedLog(habitId, dayOffset(-1), 10);
    expect(service.get(ctx, goal.id).progress.currentValue).toBe(1);

    env.clock.advance(1_000);
    seedLog(habitId, today(), 12);
    expect(service.get(ctx, goal.id).progress.currentValue).toBe(2);
  });

  it('hábito removido limita os registros e a meta converte para manual', () => {
    const habitId = seedHabit({ startDay: dayOffset(-10) });
    const goal = createNumeric({
      source: 'habit',
      habitId,
      habitMetric: 'sum',
      startDay: dayOffset(-10),
    });
    seedLog(habitId, dayOffset(-1), 4);
    seedLog(habitId, today(), 5);
    handle.db
      .update(habits)
      .set({ deletedAt: env.clock.now(), updatedAt: env.clock.now() })
      .where(and(eq(habits.userId, ctx.userId), eq(habits.id, habitId)))
      .run();
    // Registro depois da exclusão não conta mais.
    seedLog(habitId, dayOffset(1), 50);

    let detail = service.get(ctx, goal.id);
    expect(detail.progress.currentValue).toBe(9);
    expect(detail.habitRemoved).toBe(true);
    expect(
      service.list(ctx, { archived: false }).items.find((item) => item.id === goal.id)
        ?.habitRemoved,
    ).toBe(true);
    expect(service.progress(ctx, goal.id).habitRemoved).toBe(true);

    const source = createGoalSourceRegistry().get('habit').read({
      db: core.db,
      userId: ctx.userId,
      goal: detail,
      today: today(),
      timeZone: TIME_ZONE,
    });
    expect(source.habitRemoved).toBe(true);
    expect(source.currentValue).toBe(9);

    // Editar a meta com a referência antiga ao hábito excluído continua permitido.
    detail = service.update(ctx, goal.id, { baseRevision: detail.revision, title: 'Meta antiga' });
    expect(detail.title).toBe('Meta antiga');

    const converted = service.update(ctx, goal.id, {
      baseRevision: detail.revision,
      source: 'manual',
      habitId: null,
      habitMetric: null,
    });
    expect(converted.source).toBe('manual');
    expect(converted.habitId).toBeNull();
    expect(converted.habitMetric).toBeNull();
    expect(converted.progress.currentValue).toBe(9);
    expect(converted.habitRemoved).toBe(false);
    expect(converted.checkins.at(-1)?.value).toBe(9);
    expect(converted.checkins.at(-1)?.day).toBe(today());
  });
});

describe('conversão para manual (REV-4-06 e I8)', () => {
  it('grava o check-in na mesma entrada e o desfazer devolve a meta e remove o registro', () => {
    const habitId = seedHabit({ target: 10, startDay: dayOffset(-10) });
    const goal = createNumeric({
      source: 'habit',
      habitId,
      habitMetric: 'sum',
      startValue: 0,
      targetValue: 100,
      startDay: dayOffset(-10),
    });
    seedLog(habitId, dayOffset(-1), 4);
    seedLog(habitId, today(), 5);

    const before = service.get(ctx, goal.id);
    expect(before.progress.currentValue).toBe(9);
    expect(before.checkins).toHaveLength(0);

    const converted = service.update(ctx, goal.id, {
      baseRevision: before.revision,
      source: 'manual',
      habitId: null,
      habitMetric: null,
    });
    expect(converted.source).toBe('manual');
    expect(converted.habitId).toBeNull();
    expect(converted.progress.currentValue).toBe(9);
    expect(converted.checkins).toHaveLength(1);
    expect(converted.checkins[0]).toMatchObject({ day: today(), value: 9, note: null });

    // Uma entrada só, com tipo próprio: o desfazer devolve a meta ao hábito **e** apaga o
    // registro que a conversão criou (I8).
    const entry = entryOf('goal_convert');
    expect(entry.action).toBe('update');
    activity.undo(ctx, entry.id);

    const restored = service.get(ctx, goal.id);
    expect(restored.source).toBe('habit');
    expect(restored.habitId).toBe(habitId);
    expect(restored.habitMetric).toBe('sum');
    expect(restored.checkins).toHaveLength(0);
    expect(restored.progress.currentValue).toBe(9);
    expect(
      handle.db.select().from(goalCheckins).where(eq(goalCheckins.goalId, goal.id)).all(),
    ).toHaveLength(1);
  });

  it('respeita o teto de 2 000 check-ins antes de converter', () => {
    const habitId = seedHabit({ startDay: dayOffset(-10) });
    const goal = createNumeric({
      source: 'habit',
      habitId,
      habitMetric: 'sum',
      startDay: dayOffset(-10),
    });
    seedLog(habitId, today(), 3);
    // A meta já foi manual um dia: os registros continuam guardados (2.6).
    const now = env.clock.now();
    const total = LIMITS.goalCheckins;
    for (let start = 0; start < total; start += 500) {
      const size = Math.min(500, total - start);
      const values: NewGoalCheckin[] = Array.from({ length: size }, (_, index) => ({
        id: newId(),
        userId: ctx.userId,
        createdAt: now + start + index,
        updatedAt: now + start + index,
        goalId: goal.id,
        day: dayOffset(-5),
        value: 1,
      }));
      handle.db.insert(goalCheckins).values(values).run();
    }

    const conflict = conflictOf(() =>
      service.update(ctx, goal.id, {
        baseRevision: goal.revision,
        source: 'manual',
        habitId: null,
        habitMetric: null,
      }),
    );
    expect(conflict.code).toBe('conflict');
    expect(conflict.message).toBe(
      `Uma meta vai até ${String(LIMITS.goalCheckins)} registros de progresso.`,
    );
    expect(service.get(ctx, goal.id).source).toBe('habit');
  });

  it('meta com início futuro converte sem criar registro antes do início', () => {
    const habitId = seedHabit({ startDay: dayOffset(-10) });
    const goal = createNumeric({
      source: 'habit',
      habitId,
      habitMetric: 'sum',
      startDay: dayOffset(2),
      dueDay: dayOffset(30),
    });
    const converted = service.update(ctx, goal.id, {
      baseRevision: goal.revision,
      source: 'manual',
      habitId: null,
      habitMetric: null,
    });
    expect(converted.source).toBe('manual');
    expect(converted.checkins).toHaveLength(0);
  });
});

describe('lista sem N+1 (REV-4-07)', () => {
  it('mantém a mesma quantidade de consultas com poucas ou muitas metas', () => {
    const habitId = seedHabit({ target: 10, startDay: dayOffset(-10) });
    seedLog(habitId, dayOffset(-1), 4);
    const first = createNumeric({ title: 'Manual', startDay: dayOffset(-10) });
    service.addCheckin(ctx, first.id, { day: dayOffset(-2), value: 10 });
    createNumeric({
      title: 'Por hábito',
      source: 'habit',
      habitId,
      habitMetric: 'sum',
      startDay: dayOffset(-10),
    });

    const small = countAllPrepared(() => service.list(ctx, { archived: false }));

    for (let index = 0; index < 5; index += 1) {
      const manual = createNumeric({ title: `Manual ${String(index)}`, startDay: dayOffset(-10) });
      service.addCheckin(ctx, manual.id, { day: dayOffset(-1), value: 5 });
      createNumeric({
        title: `Hábito ${String(index)}`,
        source: 'habit',
        habitId,
        habitMetric: 'days',
        startDay: dayOffset(-10),
      });
    }

    const large = countAllPrepared(() => service.list(ctx, { archived: false }));
    expect(large).toBe(small);
    // Uma consulta por família: metas, fuso, marcos, check-ins, hábitos e logs.
    expect(small).toBeLessThanOrEqual(6);
    expect(countPrepared('from "goals"', () => service.list(ctx, { archived: false }))).toBe(1);
    expect(
      countPrepared('from "goal_milestones"', () => service.list(ctx, { archived: false })),
    ).toBe(1);
    expect(countPrepared('from "users"', () => service.list(ctx, { archived: false }))).toBe(1);
    expect(
      countPrepared('from "goal_checkins"', () => service.list(ctx, { archived: false })),
    ).toBe(1);
    expect(countPrepared('from "habits"', () => service.list(ctx, { archived: false }))).toBe(1);
    expect(countPrepared('from "habit_logs"', () => service.list(ctx, { archived: false }))).toBe(
      1,
    );
  });
});

describe('completed_at da meta por hábito (REV-4-16)', () => {
  it('grava quando a leitura cruza o alvo e limpa quando volta abaixo', () => {
    const habitId = seedHabit({ target: 10, startDay: dayOffset(-10) });
    const goal = createNumeric({
      source: 'habit',
      habitId,
      habitMetric: 'sum',
      startValue: 0,
      targetValue: 20,
      startDay: dayOffset(-10),
    });
    seedLog(habitId, dayOffset(-1), 7);

    const open = service.list(ctx, { archived: false }).items.find((item) => item.id === goal.id);
    expect(open?.progress.percent).toBe(35);
    expect(open?.completedAt).toBeNull();

    // O registro do hábito fecha a meta sem nenhuma escrita da meta: a leitura da lista grava
    // a data (2.6).
    seedLog(habitId, today(), 13);
    const finished = service
      .list(ctx, { archived: false })
      .items.find((item) => item.id === goal.id);
    expect(finished?.progress.percent).toBe(100);
    expect(finished?.progress.status).toBe('completed');
    expect(finished?.completedAt).not.toBeNull();
    const row = handle.db.select().from(goals).where(eq(goals.id, goal.id)).get();
    expect(row?.completedAt).not.toBeNull();

    // Corrigir o registro para baixo reabre e limpa a data.
    handle.db
      .update(habitLogs)
      .set({ value: 3 })
      .where(
        and(
          eq(habitLogs.userId, ctx.userId),
          eq(habitLogs.habitId, habitId),
          eq(habitLogs.day, today()),
        ),
      )
      .run();
    const reopened = service.get(ctx, goal.id);
    expect(reopened.progress.percent).toBe(50);
    expect(reopened.completedAt).toBeNull();
    expect(
      handle.db.select().from(goals).where(eq(goals.id, goal.id)).get()?.completedAt,
    ).toBeNull();
  });

  it('o progresso também grava a data na leitura', () => {
    const habitId = seedHabit({ target: 5, startDay: dayOffset(-10) });
    const goal = createNumeric({
      source: 'habit',
      habitId,
      habitMetric: 'sum',
      startValue: 0,
      targetValue: 5,
      startDay: dayOffset(-10),
    });
    seedLog(habitId, today(), 5);
    expect(service.progress(ctx, goal.id).status).toBe('completed');
    expect(
      handle.db.select().from(goals).where(eq(goals.id, goal.id)).get()?.completedAt,
    ).not.toBeNull();
  });
});

describe('piso do início da meta (SEG-4-01)', () => {
  it('recusa início anterior a 2000-01-01 na criação e na edição', () => {
    expect(() => createNumeric({ startDay: '0100-01-01' })).toThrow(
      'O início da meta não pode ser anterior a 2000-01-01.',
    );
    const goal = createNumeric();
    expect(() =>
      service.update(ctx, goal.id, { baseRevision: goal.revision, startDay: '1999-12-31' }),
    ).toThrow(ValidationError);
    expect(service.get(ctx, goal.id).startDay).toBe(dayOffset(-10));
  });
});

describe('status e projeção (2.6 e 4.1)', () => {
  it('calcula atraso, ritmo, série real, reta ideal e projeção', () => {
    const behind = createNumeric({
      startValue: 0,
      targetValue: 100,
      startDay: dayOffset(-10),
      dueDay: dayOffset(10),
    });
    expect(behind.progress.status).toBe('behind');
    expect(service.list(ctx, { archived: false, status: 'behind' }).items.map((g) => g.id)).toEqual(
      [behind.id],
    );

    service.addCheckin(ctx, behind.id, { day: today(), value: 50 });
    const detail = service.get(ctx, behind.id);
    expect(detail.progress.status).toBe('on_track');

    const progress = service.progress(ctx, behind.id);
    expect(progress.real).toEqual([{ day: today(), value: 50 }]);
    expect(progress.ideal).toEqual([
      { day: dayOffset(-10), value: 0 },
      { day: dayOffset(10), value: 100 },
    ]);
    expect(progress.projection).not.toBeNull();
    expect(progress.projection?.value).toBe(100);
    expect(progress.projection?.day).toBe(dayOffset(10));

    const noDue = createNumeric({ title: 'Sem prazo', dueDay: null });
    expect(noDue.progress.status).toBe('no_due');
    expect(noDue.progress.percent).toBe(0);
  });

  it('meta de redução usa o alvo menor', () => {
    const goal = createNumeric({
      title: 'Peso',
      unit: 'kg',
      startValue: 100,
      targetValue: 90,
      startDay: dayOffset(-5),
      dueDay: dayOffset(5),
    });
    service.addCheckin(ctx, goal.id, { day: today(), value: 95 });
    expect(service.get(ctx, goal.id).progress.percent).toBe(50);
  });

  it('projeção além de 100 anos vira sem projeção (defeito do SEG-4)', () => {
    const goal = createNumeric({
      title: 'Alvo absurdo',
      unit: 'un',
      startValue: 0,
      targetValue: 1_000_000_000,
      startDay: dayOffset(-1),
    });
    service.addCheckin(ctx, goal.id, { day: today(), value: 1 });
    // Antes a data projetada saía do calendário e virava `0NaN-NaN-NaN`.
    expect(service.progress(ctx, goal.id).projection).toBeNull();
  });
});

describe('tetos (6.3 e REV-4-05)', () => {
  it('recusa a meta de número 201 com mensagem fechada', () => {
    const now = env.clock.now();
    const values: NewGoal[] = Array.from({ length: LIMITS.goals }, (_, index) => ({
      id: newId(),
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      title: `Meta ${String(index)}`,
      kind: 'numeric',
      source: 'manual',
      startValue: 0,
      targetValue: 100,
      startDay: today(),
      position: index,
    }));
    handle.db.insert(goals).values(values).run();
    const conflict = conflictOf(() => createNumeric());
    expect(conflict.code).toBe('conflict');
    expect(conflict.message).toBe('Limite de metas atingido.');
  });

  it('recusa o marco 51 com mensagem fechada', () => {
    const goal = createMilestones();
    const now = env.clock.now();
    const values: NewGoalMilestone[] = Array.from(
      { length: LIMITS.goalMilestones },
      (_, index) => ({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        goalId: goal.id,
        title: `Marco ${String(index)}`,
        position: index,
      }),
    );
    handle.db.insert(goalMilestones).values(values).run();
    const conflict = conflictOf(() => service.addMilestone(ctx, goal.id, { title: 'Mais um' }));
    expect(conflict.code).toBe('conflict');
    expect(conflict.message).toBe(`Uma meta vai até ${String(LIMITS.goalMilestones)} marcos.`);
  });

  it('recusa o check-in 2001 com mensagem fechada', () => {
    const goal = createNumeric();
    const now = env.clock.now();
    const total = LIMITS.goalCheckins;
    for (let start = 0; start < total; start += 500) {
      const size = Math.min(500, total - start);
      const values: NewGoalCheckin[] = Array.from({ length: size }, (_, index) => ({
        id: newId(),
        userId: ctx.userId,
        createdAt: now + start + index,
        updatedAt: now + start + index,
        goalId: goal.id,
        day: today(),
        value: 1,
      }));
      handle.db.insert(goalCheckins).values(values).run();
    }
    const conflict = conflictOf(() => service.addCheckin(ctx, goal.id, { day: today(), value: 2 }));
    expect(conflict.code).toBe('conflict');
    expect(conflict.message).toBe(
      `Uma meta vai até ${String(LIMITS.goalCheckins)} registros de progresso.`,
    );
  });
});

describe('isolamento e referências de outro usuário (6.2)', () => {
  it('não encontra área, hábito, meta, marco ou check-in de outra pessoa', () => {
    const other = seedUser('Outra pessoa');
    const otherArea = seedArea(other, 'Saúde', 0);
    const otherHabit = seedHabit({ title: 'Hábito alheio' }, other);
    const otherGoal = seedGoalRow(other, { title: 'Meta alheia' });
    const otherMilestone = seedMilestoneRow(otherGoal, other, 'Marco alheio', 0);
    const otherCheckin = seedCheckinRow(otherGoal, other, today(), 5);

    expect(() => createNumeric({ title: 'Área alheia', lifeAreaId: otherArea })).toThrow(
      NotFoundError,
    );
    expect(() =>
      createNumeric({
        title: 'Hábito alheio',
        source: 'habit',
        habitId: otherHabit,
        habitMetric: 'sum',
      }),
    ).toThrow(NotFoundError);
    expect(() => service.get(ctx, otherGoal)).toThrow(NotFoundError);
    expect(() => service.addCheckin(ctx, otherGoal, { day: today(), value: 1 })).toThrow(
      NotFoundError,
    );

    const own = createNumeric();
    expect(() => service.removeCheckin(ctx, own.id, otherCheckin)).toThrow(NotFoundError);

    const ownMilestones = createMilestones();
    expect(() =>
      service.updateMilestone(ctx, ownMilestones.id, otherMilestone, { done: true }),
    ).toThrow(NotFoundError);
  });

  it('reordenar com id alheio ou inexistente responde 404 (SEG-4-03)', () => {
    const other = seedUser('Outra pessoa');
    const own = createNumeric({ title: 'Minha' });
    const otherGoal = seedGoalRow(other, { title: 'Meta alheia' });
    const otherMilestone = seedMilestoneRow(otherGoal, other, 'Marco alheio', 0);

    // Meta alheia e id inexistente: 404, não 400 — não há oráculo de existência (6.2).
    expect(() => service.reorder(ctx, { ids: [otherGoal] })).toThrow(NotFoundError);
    expect(() => service.reorder(ctx, { ids: [MISSING_ID] })).toThrow(NotFoundError);
    // Lista incompleta de metas próprias continua sendo erro de validação (400).
    const second = createNumeric({ title: 'Segunda' });
    expect(() => service.reorder(ctx, { ids: [own.id, second.id, MISSING_ID] })).toThrow(
      NotFoundError,
    );

    const goal = createMilestones({ title: 'Com marcos' });
    service.addMilestone(ctx, goal.id, { title: 'Planta' });
    expect(() => service.reorderMilestones(ctx, goal.id, { ids: [otherMilestone] })).toThrow(
      NotFoundError,
    );
    expect(() => service.reorderMilestones(ctx, otherGoal, { ids: [otherMilestone] })).toThrow(
      NotFoundError,
    );
    expect(() => service.reorderMilestones(ctx, goal.id, { ids: [MISSING_ID] })).toThrow(
      NotFoundError,
    );
  });
});

describe('atividade e desfazer (I8)', () => {
  it('desfaz a criação e o check-in', () => {
    const goal = createNumeric();
    const created = entryOf('goal');
    expect(created.action).toBe('create');
    activity.undo(ctx, created.id);
    expect(() => service.get(ctx, goal.id)).toThrow(NotFoundError);

    const another = createNumeric({ title: 'Outra meta' });
    service.addCheckin(ctx, another.id, { day: today(), value: 10 });
    const checkinEntry = entryOf('goal_checkin');
    activity.undo(ctx, checkinEntry.id);
    expect(service.get(ctx, another.id).checkins).toHaveLength(0);
  });

  it('desfaz a reordenação devolvendo a ordem anterior', () => {
    const first = createNumeric({ title: 'Primeira' });
    const second = createNumeric({ title: 'Segunda' });
    service.reorder(ctx, { ids: [second.id, first.id] });
    expect(service.list(ctx, { archived: false }).items.map((goal) => goal.title)).toEqual([
      'Segunda',
      'Primeira',
    ]);

    activity.undo(ctx, entryOf('goal_order').id);
    expect(service.list(ctx, { archived: false }).items.map((goal) => goal.title)).toEqual([
      'Primeira',
      'Segunda',
    ]);
  });

  it('registra atividade de marco e de conversão', () => {
    const goal = createMilestones();
    service.addMilestone(ctx, goal.id, { title: 'Marco' });
    expect(entries().some((entry) => entry.entityType === 'goal_milestone')).toBe(true);

    const habitId = seedHabit();
    const habitGoal = createNumeric({
      source: 'habit',
      habitId,
      habitMetric: 'sum',
      startDay: dayOffset(-10),
    });
    seedLog(habitId, today(), 3);
    service.update(ctx, habitGoal.id, {
      baseRevision: habitGoal.revision,
      source: 'manual',
      habitId: null,
      habitMetric: null,
    });
    expect(service.get(ctx, habitGoal.id).checkins).toHaveLength(1);
  });
});

describe('meta financeira (contrato da fase 5, 2.7)', () => {
  function financeInput(): GoalCreateInput {
    return {
      title: 'Reserva de emergência',
      kind: 'numeric',
      unit: 'R$',
      startValue: 0,
      targetValue: 1_000_000,
      source: 'finance',
      financeMetric: 'balance',
      financeAccountIds: [],
      startDay: dayOffset(-10),
    };
  }

  it('cria e lê a métrica e as contas ligadas na linha, no detalhe e na lista', () => {
    const finance = createFinanceService();
    const checking = seedAccount({ name: 'Nubank' });
    const savings = seedAccount({ name: 'Poupança', kind: 'savings' });

    const detail = finance.create(ctx, {
      ...financeInput(),
      financeAccountIds: [checking, savings],
    });
    expect(detail.source).toBe('finance');
    expect(detail.financeMetric).toBe('balance');
    expect([...detail.financeAccountIds].sort()).toEqual([checking, savings].sort());
    expect(detail.financeAccountWarning).toBe(false);

    // A linha da meta guarda a métrica (2.7) e as contas ficam em `goal_finance_accounts`.
    const row = handle.db.select().from(goals).where(eq(goals.id, detail.id)).get();
    expect(row?.financeMetric).toBe('balance');
    expect(linkedAccounts(detail.id).sort()).toEqual([checking, savings].sort());

    const read = finance.get(ctx, detail.id);
    expect(read.financeMetric).toBe('balance');
    expect([...read.financeAccountIds].sort()).toEqual([checking, savings].sort());

    const listed = finance
      .list(ctx, { archived: false })
      .items.find((item) => item.id === detail.id);
    expect(listed?.financeMetric).toBe('balance');
    expect([...(listed?.financeAccountIds ?? [])].sort()).toEqual([checking, savings].sort());
    expect(listed?.financeAccountWarning).toBe(false);
  });

  it('editar troca métrica e contas; sair da fonte limpa as duas coisas', () => {
    const finance = createFinanceService();
    const first = seedAccount({ name: 'Corrente' });
    const second = seedAccount({ name: 'Poupança', kind: 'savings' });
    const detail = finance.create(ctx, { ...financeInput(), financeAccountIds: [first] });

    const updated = finance.update(ctx, detail.id, {
      baseRevision: detail.revision,
      financeMetric: 'saved',
      financeAccountIds: [second],
    });
    expect(updated.financeMetric).toBe('saved');
    expect(updated.financeAccountIds).toEqual([second]);
    // A ligação antiga sai de cena na mesma transação: nenhuma conta órfã.
    expect(linkedAccounts(detail.id)).toEqual([second]);

    // Editar só o título não mexe na lista de contas.
    const renamed = finance.update(ctx, detail.id, {
      baseRevision: updated.revision,
      title: 'Reserva',
    });
    expect(renamed.title).toBe('Reserva');
    expect(renamed.financeMetric).toBe('saved');
    expect(renamed.financeAccountIds).toEqual([second]);

    const manual = finance.update(ctx, detail.id, {
      baseRevision: renamed.revision,
      source: 'manual',
      financeMetric: null,
      financeAccountIds: null,
    });
    expect(manual.source).toBe('manual');
    expect(manual.financeMetric).toBeNull();
    expect(manual.financeAccountIds).toEqual([]);
    expect(linkedAccounts(detail.id)).toEqual([]);
    expect(handle.db.select().from(goals).where(eq(goals.id, detail.id)).get()?.financeMetric).toBe(
      null,
    );
  });

  it('conta de outro usuário responde 404 na criação e na edição', () => {
    const finance = createFinanceService();
    const own = seedAccount();
    const other = seedUser('Outra pessoa');
    const otherAccount = seedAccount({ name: 'Conta alheia' }, other);

    expect(() =>
      finance.create(ctx, { ...financeInput(), financeAccountIds: [otherAccount] }),
    ).toThrow(NotFoundError);

    const detail = finance.create(ctx, { ...financeInput(), financeAccountIds: [own] });
    expect(() =>
      finance.update(ctx, detail.id, {
        baseRevision: detail.revision,
        financeAccountIds: [otherAccount],
      }),
    ).toThrow(NotFoundError);
    // A meta continua com a conta dela: a troca recusada não gravou nada.
    expect(linkedAccounts(detail.id)).toEqual([own]);
    expect(handle.db.select().from(goals).where(eq(goals.id, detail.id)).get()?.revision).toBe(1);
  });

  it('conta arquivada ou removida ligada à meta vira aviso, sem derrubar a leitura', () => {
    const finance = createFinanceService();
    const account = seedAccount();
    const detail = finance.create(ctx, { ...financeInput(), financeAccountIds: [account] });

    handle.db
      .update(financeAccounts)
      .set({ archivedAt: env.clock.now(), updatedAt: env.clock.now() })
      .where(and(eq(financeAccounts.userId, ctx.userId), eq(financeAccounts.id, account)))
      .run();
    expect(finance.get(ctx, detail.id).financeAccountWarning).toBe(true);
    expect(
      finance.list(ctx, { archived: false }).items.find((item) => item.id === detail.id)
        ?.financeAccountWarning,
    ).toBe(true);

    handle.db
      .update(financeAccounts)
      .set({ archivedAt: null, deletedAt: env.clock.now(), updatedAt: env.clock.now() })
      .where(and(eq(financeAccounts.userId, ctx.userId), eq(financeAccounts.id, account)))
      .run();
    const removed = finance.get(ctx, detail.id);
    expect(removed.financeAccountWarning).toBe(true);
    // Editar o título com a conta removida continua permitido, como o hábito removido (2.7).
    const renamed = finance.update(ctx, detail.id, {
      baseRevision: removed.revision,
      title: 'Reserva antiga',
    });
    expect(renamed.title).toBe('Reserva antiga');
    expect(renamed.financeAccountWarning).toBe(true);
  });

  it('exige métrica, ao menos uma conta e a unidade fixa "R$"', () => {
    const finance = createFinanceService();
    const account = seedAccount();

    expect(() =>
      finance.create(ctx, { ...financeInput(), financeMetric: null, financeAccountIds: [account] }),
    ).toThrow('Meta financeira exige a métrica.');
    expect(() => finance.create(ctx, { ...financeInput(), financeAccountIds: [] })).toThrow(
      'Meta financeira exige ao menos uma conta.',
    );
    expect(() =>
      finance.create(ctx, { ...financeInput(), unit: 'km', financeAccountIds: [account] }),
    ).toThrow('A unidade da meta financeira é "R$".');
  });
});

describe('progresso da meta financeira muda com lançamento nas contas ligadas (I3)', () => {
  function incomeCategoryId(): string {
    const categories = createFinanceCategoriesService(core);
    const found = categories
      .list(ctx)
      .items.flatMap((item) => [item, ...item.children])
      .find((item) => item.kind === 'income');
    if (found === undefined) {
      throw new Error('faltou a categoria de receita');
    }
    return found.id;
  }

  it('depósito na conta ligada aumenta o saldo e o percentual da meta', () => {
    const finance = createGoalsService(core);
    const accounts = createFinanceAccountsService(core);
    const transactions = createFinanceTransactionsService(core);
    const account = accounts.create(ctx, {
      name: 'Poupança',
      kind: 'savings',
      openingBalanceCents: 100_000,
      openingDay: dayOffset(-20),
      color: '#7aa38a',
    });
    const goal = finance.create(ctx, {
      title: 'Reserva de emergência',
      kind: 'numeric',
      unit: 'R$',
      startValue: 0,
      targetValue: 10_000,
      source: 'finance',
      financeMetric: 'balance',
      financeAccountIds: [account.id],
      startDay: dayOffset(-10),
    });

    // R$ 1.000,00 de saldo inicial em R$ 10.000,00 de alvo.
    expect(goal.progress.currentValue).toBe(1000);
    expect(goal.progress.percent).toBe(10);

    transactions.create(ctx, {
      kind: 'income',
      day: today(),
      amountCents: 150_000,
      accountId: account.id,
      categoryId: incomeCategoryId(),
      description: 'Depósito',
    });

    const after = finance.get(ctx, goal.id);
    expect(after.financeAccountWarning).toBe(false);
    expect(after.progress.currentValue).toBe(2500);
    expect(after.progress.percent).toBe(25);
    expect(
      finance.list(ctx, { archived: false }).items.find((item) => item.id === goal.id)?.progress
        .percent,
    ).toBe(25);
  });

  it('a métrica saved mede só a entrada desde o início da meta', () => {
    const finance = createGoalsService(core);
    const accounts = createFinanceAccountsService(core);
    const transactions = createFinanceTransactionsService(core);
    const account = accounts.create(ctx, {
      name: 'Poupança',
      kind: 'savings',
      openingBalanceCents: 500_000,
      openingDay: dayOffset(-20),
      color: '#7aa38a',
    });
    const goal = finance.create(ctx, {
      title: 'Viagem',
      kind: 'numeric',
      unit: 'R$',
      startValue: 0,
      targetValue: 10_000,
      source: 'finance',
      financeMetric: 'saved',
      financeAccountIds: [account.id],
      startDay: dayOffset(-5),
    });
    expect(goal.progress.currentValue).toBe(0);

    transactions.create(ctx, {
      kind: 'income',
      day: today(),
      amountCents: 50_000,
      accountId: account.id,
      categoryId: incomeCategoryId(),
      description: 'Depósito',
    });
    expect(finance.get(ctx, goal.id).progress.percent).toBe(5);
  });
});

/* ------------------------------------------------------------------------------------------------
 * Meta de projeto (contrato da fase 6, 2.8 e I4)
 * ---------------------------------------------------------------------------------------------- */

interface ProjectGoalFixture {
  readonly cupolaId: string;
  readonly projectId: string;
  readonly cancelledStatusId: string;
}

/** Projeto "Reforma da cozinha" com os status padrão, criado pelo serviço de cúpulas (B2). */
function projectFixture(
  overrides: Partial<NewProject> = {},
  userId = ctx.userId,
): ProjectGoalFixture {
  const cupola = createCupolasService(core).create(userCtx(userId, 'req-teste', env.clock.now), {
    name: 'Casa',
  });
  const statuses = handle.db
    .select({ id: projectStatuses.id, name: projectStatuses.name })
    .from(projectStatuses)
    .where(eq(projectStatuses.cupolaId, cupola.id))
    .all();
  const statusId = (wanted: string): string => {
    const found = statuses.find((status) => status.name === wanted);
    if (found === undefined) throw new Error(`faltou o status ${wanted}`);
    return found.id;
  };
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(projectsTable)
    .values({
      id,
      userId,
      createdAt: now,
      updatedAt: now,
      cupolaId: cupola.id,
      statusId: statusId('Em andamento'),
      name: 'Reforma da cozinha',
      palette: 'amber',
      priority: 'none',
      remindEnabled: true,
      ...overrides,
    })
    .run();
  return { cupolaId: cupola.id, projectId: id, cancelledStatusId: statusId('Cancelado') };
}

function seedProjectTask(projectId: string, overrides: Partial<NewTask> = {}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(tasksTable)
    .values({
      id,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      title: 'Comprar tinta',
      projectId,
      position: 0,
      ...overrides,
    })
    .run();
  return id;
}

function seedCompletion(taskId: string, day: string): void {
  const at = zonedDateTimeToInstant(day, '10:00', TIME_ZONE);
  handle.db
    .insert(taskCompletions)
    .values({
      userId: ctx.userId,
      createdAt: at,
      updatedAt: at,
      taskId,
      occurrenceAt: at,
      completedAt: at,
    })
    .run();
}

describe('meta de projeto (contrato da fase 6, 2.8 e I4)', () => {
  it('cria com fonte project, unidade "tarefas" e sobe com as conclusões', () => {
    const { projectId } = projectFixture();
    const task = seedProjectTask(projectId);
    seedCompletion(task, dayOffset(-2));
    seedCompletion(task, dayOffset(-1));

    const goal = service.create(ctx, {
      title: 'Concluir 10 tarefas da Reforma',
      kind: 'numeric',
      source: 'project',
      projectId,
      unit: 'tarefas',
      startValue: 0,
      targetValue: 10,
      startDay: dayOffset(-5),
    });

    expect(goal).toMatchObject({
      source: 'project',
      projectId,
      unit: 'tarefas',
      projectRemoved: false,
      projectCancelled: false,
    });
    expect(goal.progress.currentValue).toBe(2);
    expect(goal.progress.percent).toBe(20);

    const listed = service.list(ctx, { archived: false }).items.find((item) => item.id === goal.id);
    expect(listed?.progress.currentValue).toBe(2);
    expect(service.get(ctx, goal.id).progress.currentValue).toBe(2);
  });

  it('exige projeto acessível, só numérica e unidade "tarefas"', () => {
    const { projectId } = projectFixture();
    const base = {
      title: 'Concluir tarefas',
      kind: 'numeric' as const,
      source: 'project' as const,
      startValue: 0,
      targetValue: 10,
      startDay: dayOffset(-1),
    };

    // Sem projeto, com unidade livre ou fora de `numeric`, o serviço recusa (2.8).
    expect(() => service.create(ctx, { ...base, unit: 'tarefas' })).toThrow(ValidationError);
    expect(() => service.create(ctx, { ...base, projectId, unit: 'itens' })).toThrow(
      ValidationError,
    );
    expect(() =>
      service.create(ctx, {
        title: 'Meta de projeto booleana',
        kind: 'boolean',
        source: 'project',
        projectId,
      }),
    ).toThrow(ValidationError);

    // Projeto de cúpula alheia responde 404, como toda referência de outro dono (6.2).
    const stranger = seedUser('Outra pessoa');
    const strangerProject = projectFixture({}, stranger);
    expect(() =>
      service.create(ctx, { ...base, projectId: strangerProject.projectId, unit: 'tarefas' }),
    ).toThrow(NotFoundError);
  });

  it('avisa projeto cancelado e removido, e a edição limpa o projeto ao sair da fonte', () => {
    const { projectId, cancelledStatusId } = projectFixture();
    const task = seedProjectTask(projectId);
    seedCompletion(task, dayOffset(-1));
    const goal = service.create(ctx, {
      title: 'Concluir tarefas',
      kind: 'numeric',
      source: 'project',
      projectId,
      unit: 'tarefas',
      startValue: 3,
      targetValue: 10,
      startDay: dayOffset(-3),
    });
    expect(goal.progress.currentValue).toBe(4);

    // Cancelado congela no `closed_at` e marca a flag (2.8).
    handle.db
      .update(projectsTable)
      .set({ statusId: cancelledStatusId, closedAt: env.clock.now() })
      .where(eq(projectsTable.id, projectId))
      .run();
    expect(service.get(ctx, goal.id)).toMatchObject({
      projectRemoved: false,
      projectCancelled: true,
      progress: { currentValue: 4 },
    });

    // Apagado logicamente: o valor volta ao inicial e a meta avisa para converter (2.8).
    handle.db
      .update(projectsTable)
      .set({ deletedAt: env.clock.now() })
      .where(eq(projectsTable.id, projectId))
      .run();
    expect(service.get(ctx, goal.id)).toMatchObject({
      projectRemoved: true,
      projectCancelled: false,
      progress: { currentValue: 3 },
    });

    // Sair da fonte `project` desliga o projeto na mesma escrita.
    const current = service.get(ctx, goal.id);
    const manual = service.update(ctx, goal.id, {
      baseRevision: current.revision,
      source: 'manual',
    });
    expect(manual.projectId).toBeNull();
    expect(manual.projectRemoved).toBe(false);
    expect(manual.projectCancelled).toBe(false);
  });

  it('editar mantendo o mesmo projeto não revalida projeto apagado nem sem acesso (2.8)', () => {
    const { projectId } = projectFixture();
    const goal = service.create(ctx, {
      title: 'Concluir tarefas',
      kind: 'numeric',
      source: 'project',
      projectId,
      unit: 'tarefas',
      startValue: 0,
      targetValue: 10,
      startDay: dayOffset(-3),
    });
    handle.db
      .update(projectsTable)
      .set({ deletedAt: env.clock.now() })
      .where(eq(projectsTable.id, projectId))
      .run();
    const afterDelete = service.get(ctx, goal.id);
    const edited = service.update(ctx, goal.id, {
      baseRevision: afterDelete.revision,
      title: 'Concluir 10 tarefas',
      projectId,
    });
    expect(edited).toMatchObject({
      title: 'Concluir 10 tarefas',
      projectId,
      projectRemoved: true,
    });

    const cupolas = createCupolasService(core);
    const owner = seedUser('Dona');
    const ownerCtx = userCtx(owner, 'req-dona', env.clock.now);
    const other = projectFixture({}, owner);
    cupolas.addMember(ownerCtx, other.cupolaId, ctx.userId, 'editor');
    const shared = service.create(ctx, {
      title: 'Concluir tarefas',
      kind: 'numeric',
      source: 'project',
      projectId: other.projectId,
      unit: 'tarefas',
      startValue: 0,
      targetValue: 10,
      startDay: dayOffset(-3),
    });
    cupolas.removeMember(ownerCtx, other.cupolaId, ctx.userId);
    const before = service.get(ctx, shared.id);
    const kept = service.update(ctx, shared.id, {
      baseRevision: before.revision,
      title: 'Concluir 10 tarefas',
      projectId: other.projectId,
    });
    expect(kept).toMatchObject({
      title: 'Concluir 10 tarefas',
      projectId: other.projectId,
      projectRemoved: true,
    });
  });

  it('converter para manual preserva o valor atual num check-in (2.8)', () => {
    const { projectId } = projectFixture();
    const task = seedProjectTask(projectId);
    seedCompletion(task, dayOffset(-2));
    seedCompletion(task, dayOffset(-1));
    const goal = service.create(ctx, {
      title: 'Concluir tarefas',
      kind: 'numeric',
      source: 'project',
      projectId,
      unit: 'tarefas',
      startValue: 0,
      targetValue: 10,
      startDay: dayOffset(-5),
    });
    expect(goal.progress.currentValue).toBe(2);

    // Projeto removido: a tela oferece converter para manual e o valor vira o registro.
    handle.db
      .update(projectsTable)
      .set({ deletedAt: env.clock.now() })
      .where(eq(projectsTable.id, projectId))
      .run();
    const before = service.get(ctx, goal.id);
    const manual = service.update(ctx, goal.id, {
      baseRevision: before.revision,
      source: 'manual',
    });

    expect(manual).toMatchObject({ source: 'manual', projectId: null, unit: 'tarefas' });
    expect(manual.progress.currentValue).toBe(0);
    expect(manual.checkins).toEqual([expect.objectContaining({ day: today(), value: 0 })]);

    // O desfazer devolve a fonte e o projeto, sem perder o check-in criado pela conversão.
    const entry = activity
      .list(ctx, { limit: 20, entityType: 'goal_convert', entityId: goal.id })
      .items.at(0);
    activity.undo(ctx, entry?.id ?? '');
    expect(service.get(ctx, goal.id)).toMatchObject({
      source: 'project',
      projectId,
      projectRemoved: true,
    });
  });
});
