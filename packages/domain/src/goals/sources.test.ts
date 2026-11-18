import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Goal } from '@cupula/contracts';
import { goalCheckins, goals as goalsTable, habitLogs, habits, newId } from '@cupula/db';
import type { DatabaseHandle, NewGoal, NewHabit } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { addDays, formatDay } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import {
  createGoalSourceRegistry,
  financeGoalSource,
  habitGoalSource,
  manualGoalSource,
  GoalSourceRegistry,
} from './sources.ts';
import type { GoalSourceContext } from './sources.ts';

/**
 * Fontes de progresso da meta (contrato da fase 4, seções 2.6 e 4.3; I4 e I10):
 * `manual` vale o último check-in por dia, `habit` soma quantidades ou conta dias
 * cumpridos, o hábito removido limita a janela e o registro aceita fonte nova.
 */

const TIME_ZONE = 'America/Sao_Paulo';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-goal-sources-teste')),
    filesKey: Buffer.alloc(32, 21),
    dbKey: Buffer.alloc(32, 22),
    logger: silentLogger,
    now: env.clock.now,
  });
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

function seedGoal(overrides: Partial<NewGoal> = {}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(goalsTable)
    .values({
      id,
      userId: ctx.userId,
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

function seedCheckin(goalId: string, day: string, value: number, at: number): string {
  const id = newId();
  handle.db
    .insert(goalCheckins)
    .values({
      id,
      userId: ctx.userId,
      createdAt: at,
      updatedAt: at,
      goalId,
      day,
      value,
    })
    .run();
  return id;
}

function seedHabit(overrides: Partial<NewHabit> = {}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(habits)
    .values({
      id,
      userId: ctx.userId,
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

function makeGoal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: 'meta-teste',
    title: 'Meta de teste',
    description: null,
    lifeAreaId: null,
    kind: 'numeric',
    unit: 'páginas',
    startValue: 0,
    targetValue: 100,
    source: 'manual',
    habitId: null,
    habitMetric: null,
    financeMetric: null,
    financeAccountIds: [],
    startDay: dayOffset(-10),
    dueDay: null,
    completedAt: null,
    archivedAt: null,
    pageId: null,
    position: 0,
    revision: 1,
    createdAt: 0,
    updatedAt: 0,
    progress: { currentValue: 0, percent: 0, status: 'on_track' },
    financeAccountWarning: false,
    ...overrides,
    habitRemoved: overrides.habitRemoved ?? false,
  };
}

function context(goal: Goal): GoalSourceContext {
  return { db: core.db, userId: ctx.userId, goal, today: today(), timeZone: TIME_ZONE };
}

describe('fonte manual (2.6)', () => {
  it('vale o último check-in por dia e depois por created_at', () => {
    const goalId = seedGoal();
    seedCheckin(goalId, dayOffset(-2), 10, 1_000);
    seedCheckin(goalId, dayOffset(-2), 20, 2_000);
    seedCheckin(goalId, dayOffset(-1), 15, 3_000);

    const result = manualGoalSource.read(context(makeGoal({ id: goalId })));
    expect(result.currentValue).toBe(15);
    expect(result.series).toEqual([
      { day: dayOffset(-2), value: 20 },
      { day: dayOffset(-1), value: 15 },
    ]);
    expect(result.habitRemoved).toBe(false);
  });

  it('sem registro devolve o valor inicial', () => {
    const goalId = seedGoal({ startValue: 7 });
    const result = manualGoalSource.read(context(makeGoal({ id: goalId, startValue: 7 })));
    expect(result.currentValue).toBe(7);
    expect(result.series).toEqual([]);
  });
});

describe('fonte habit (2.6 e I4)', () => {
  it('sum soma as quantidades desde o início da meta', () => {
    const habitId = seedHabit();
    seedLog(habitId, dayOffset(-2), 3);
    seedLog(habitId, dayOffset(-1), 4);
    // Registro futuro, feito direto na tabela: fica fora da janela até hoje.
    seedLog(habitId, dayOffset(1), 9);

    const goal = makeGoal({
      source: 'habit',
      habitId,
      habitMetric: 'sum',
      startDay: dayOffset(-3),
    });
    const result = habitGoalSource.read(context(goal));
    expect(result.currentValue).toBe(7);
    expect(result.series).toEqual([
      { day: dayOffset(-3), value: 0 },
      { day: dayOffset(-2), value: 3 },
      { day: dayOffset(-1), value: 7 },
    ]);
    expect(result.habitRemoved).toBe(false);
  });

  it('days conta os dias agendados cumpridos por isDone', () => {
    const habitId = seedHabit({ target: 10 });
    seedLog(habitId, dayOffset(-2), 3);
    seedLog(habitId, dayOffset(-1), 4);
    seedLog(habitId, today(), 10);

    const goal = makeGoal({
      source: 'habit',
      habitId,
      habitMetric: 'days',
      startDay: dayOffset(-3),
    });
    expect(habitGoalSource.read(context(goal)).currentValue).toBe(1);

    // O mesmo dia passa a cumprir a meta: a leitura seguinte já conta dois dias.
    handle.db
      .update(habitLogs)
      .set({ value: 10 })
      .where(
        and(
          eq(habitLogs.userId, ctx.userId),
          eq(habitLogs.habitId, habitId),
          eq(habitLogs.day, dayOffset(-2)),
        ),
      )
      .run();
    const result = habitGoalSource.read(context(goal));
    expect(result.currentValue).toBe(2);
    expect(result.series).toEqual([
      { day: dayOffset(-3), value: 0 },
      { day: dayOffset(-2), value: 1 },
      { day: today(), value: 2 },
    ]);
  });

  it('hábito removido conta só até a exclusão e sinaliza habitRemoved', () => {
    const habitId = seedHabit();
    seedLog(habitId, dayOffset(-1), 4);
    seedLog(habitId, today(), 5);
    seedLog(habitId, dayOffset(1), 100);
    handle.db
      .update(habits)
      .set({ deletedAt: env.clock.now(), updatedAt: env.clock.now() })
      .where(and(eq(habits.userId, ctx.userId), eq(habits.id, habitId)))
      .run();

    const goal = makeGoal({
      source: 'habit',
      habitId,
      habitMetric: 'sum',
      startDay: dayOffset(-3),
    });
    const result = habitGoalSource.read(context(goal));
    expect(result.currentValue).toBe(9);
    expect(result.habitRemoved).toBe(true);
    expect(result.series).toEqual([
      { day: dayOffset(-3), value: 0 },
      { day: dayOffset(-1), value: 4 },
      { day: today(), value: 9 },
    ]);
  });
});

describe('leitura em lote (REV-4-07)', () => {
  it('manual devolve o mesmo resultado do read, meta a meta', () => {
    const first = seedGoal({ startValue: 7 });
    const second = seedGoal();
    seedCheckin(first, dayOffset(-2), 10, 1_000);
    seedCheckin(first, dayOffset(-1), 20, 2_000);
    seedCheckin(second, dayOffset(-1), 5, 1_000);
    const goals = [makeGoal({ id: first, startValue: 7 }), makeGoal({ id: second })];

    const many = manualGoalSource.readMany?.({
      db: core.db,
      userId: ctx.userId,
      goals,
      today: today(),
      timeZone: TIME_ZONE,
    });
    if (many === undefined) throw new Error('a fonte manual precisa de readMany');
    for (const goal of goals) {
      expect(many.get(goal.id)).toEqual(manualGoalSource.read(context(goal)));
    }
    expect(many.get(first)?.currentValue).toBe(20);
    expect(many.get(second)?.currentValue).toBe(5);
  });

  it('habit respeita a janela de cada meta com uma consulta de logs', () => {
    const habitId = seedHabit({ target: 10, startDay: dayOffset(-10) });
    seedLog(habitId, dayOffset(-6), 10);
    seedLog(habitId, dayOffset(-2), 10);
    const early = makeGoal({
      id: 'early',
      source: 'habit',
      habitId,
      habitMetric: 'days',
      startDay: dayOffset(-8),
    });
    const late = makeGoal({
      id: 'late',
      source: 'habit',
      habitId,
      habitMetric: 'days',
      startDay: dayOffset(-4),
    });

    const many = habitGoalSource.readMany?.({
      db: core.db,
      userId: ctx.userId,
      goals: [early, late],
      today: today(),
      timeZone: TIME_ZONE,
    });
    if (many === undefined) throw new Error('a fonte de hábito precisa de readMany');
    // A meta que começou depois não conta o dia anterior ao início dela.
    expect(many.get('early')?.currentValue).toBe(2);
    expect(many.get('late')?.currentValue).toBe(1);
    expect(many.get('early')).toEqual(habitGoalSource.read(context(early)));
    expect(many.get('late')).toEqual(habitGoalSource.read(context(late)));
  });

  it('habit pulou o hábito inexistente e o intervalo vazio sem quebrar a lista', () => {
    const habitId = seedHabit({ startDay: dayOffset(-2) });
    const missing = makeGoal({
      id: 'missing',
      source: 'habit',
      habitId: '01234567-89ab-7def-8123-456789abcdef',
      habitMetric: 'sum',
    });
    const future = makeGoal({
      id: 'future',
      source: 'habit',
      habitId,
      habitMetric: 'sum',
      startDay: dayOffset(2),
    });
    const many = habitGoalSource.readMany?.({
      db: core.db,
      userId: ctx.userId,
      goals: [missing, future],
      today: today(),
      timeZone: TIME_ZONE,
    });
    if (many === undefined) throw new Error('a fonte de hábito precisa de readMany');
    expect(many.get('missing')).toEqual({
      currentValue: 0,
      series: [{ day: missing.startDay, value: 0 }],
      habitRemoved: true,
    });
    expect(many.get('future')?.currentValue).toBe(0);
    expect(many.get('future')?.series).toEqual([{ day: dayOffset(2), value: 0 }]);
  });
});

describe('registro de fontes (I10)', () => {
  it('nasce com manual, habit e a fonte finance (esqueleto da fase 5)', () => {
    const registry = createGoalSourceRegistry();
    expect(registry.ids()).toEqual(['manual', 'habit', 'finance']);
    expect(registry.get('manual')).toBe(manualGoalSource);
    expect(registry.get('habit')).toBe(habitGoalSource);
    expect(registry.get('finance')).toBe(financeGoalSource);
  });

  it('a fonte finance lança erro claro enquanto a B4 não implementa a leitura', () => {
    const registry = createGoalSourceRegistry();
    expect(() => registry.get('finance').read(context(makeGoal({ source: 'finance' })))).toThrow(
      'A fonte finance ainda não foi implementada.',
    );
  });

  it('recusa fonte desconhecida e registrada duas vezes', () => {
    const registry = createGoalSourceRegistry();
    expect(() => registry.get('project')).toThrow(ValidationError);
    expect(() => {
      registry.register(manualGoalSource);
    }).toThrow(/registrada duas vezes/u);
  });

  it('aceita a fonte de teste das fases seguintes sem tocar no serviço', () => {
    const registry = new GoalSourceRegistry();
    registry.register({
      id: 'test',
      read: (sourceContext) => ({
        currentValue: 42,
        series: [{ day: sourceContext.today, value: 42 }],
        habitRemoved: false,
      }),
    });
    const result = registry.get('test').read(context(makeGoal()));
    expect(result.currentValue).toBe(42);
    expect(result.series).toEqual([{ day: today(), value: 42 }]);
    expect(registry.has('test')).toBe(true);
  });
});
