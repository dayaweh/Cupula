import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Goal } from '@cupula/contracts';
import {
  financeAccounts,
  financeCategories,
  financeTransactions,
  goalCheckins,
  goals as goalsTable,
  habitLogs,
  habits,
  newId,
  projectStatuses,
  projects as projectsTable,
  taskCompletions,
  tasks as tasksTable,
} from '@cupula/db';
import type {
  DatabaseHandle,
  NewFinanceAccount,
  NewFinanceCategory,
  NewFinanceTransaction,
  NewGoal,
  NewHabit,
  NewProject,
  NewTask,
} from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { addDays, formatDay, zonedDateTimeToInstant } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createCupolasService } from '../services/cupolas.ts';
import {
  createGoalSourceRegistry,
  financeGoalSource,
  habitGoalSource,
  manualGoalSource,
  projectGoalSource,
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

function seedFinanceAccount(overrides: Partial<NewFinanceAccount> = {}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(financeAccounts)
    .values({
      id,
      userId: ctx.userId,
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

function seedFinanceCategory(overrides: Partial<NewFinanceCategory> = {}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(financeCategories)
    .values({
      id,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      name: 'Categoria',
      kind: 'expense',
      color: '#7aa38a',
      position: 0,
      ...overrides,
    })
    .run();
  return id;
}

function seedFinanceTransaction(
  accountId: string,
  overrides: Partial<NewFinanceTransaction> = {},
): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(financeTransactions)
    .values({
      id,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      kind: 'income',
      day: dayOffset(-1),
      amountCents: 1_000,
      accountId,
      description: 'Lançamento',
      status: 'cleared',
      ...overrides,
    })
    .run();
  return id;
}

/** Todas as instruções SQL preparadas durante `run` (padrão de `goals.test.ts`). */
function countPrepared(needle: string, run: () => void): number {
  const spy = vi.spyOn(handle.sqlite, 'prepare');
  try {
    run();
    return spy.mock.calls.filter(([source]) => source.includes(needle)).length;
  } finally {
    spy.mockRestore();
  }
}

function countAllPrepared(run: () => void): number {
  const spy = vi.spyOn(handle.sqlite, 'prepare');
  try {
    run();
    return spy.mock.calls.length;
  } finally {
    spy.mockRestore();
  }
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
    projectId: null,
    projectRemoved: false,
    projectCancelled: false,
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

/* ------------------------------------------------------------------------------------------------
 * Fixtures de projeto (fase 6, 2.8)
 * ---------------------------------------------------------------------------------------------- */

/** Cúpula com os seis status padrão; os ids saem por nome, como a leitura do tipo exige. */
function projectFixture(name = 'Casa'): {
  readonly cupolaId: string;
  readonly activeStatusId: string;
  readonly doneStatusId: string;
  readonly cancelledStatusId: string;
} {
  const cupola = createCupolasService(core).create(ctx, { name });
  const statuses = handle.db
    .select({ id: projectStatuses.id, name: projectStatuses.name })
    .from(projectStatuses)
    .where(eq(projectStatuses.cupolaId, cupola.id))
    .all();
  const statusId = (wanted: string): string => {
    const found = statuses.find((status) => status.name === wanted);
    if (found === undefined) {
      throw new Error(`faltou o status ${wanted}`);
    }
    return found.id;
  };
  return {
    cupolaId: cupola.id,
    activeStatusId: statusId('Em andamento'),
    doneStatusId: statusId('Concluído'),
    cancelledStatusId: statusId('Cancelado'),
  };
}

function seedProjectRow(
  cupolaId: string,
  statusId: string,
  overrides: Partial<NewProject> = {},
): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(projectsTable)
    .values({
      id,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      cupolaId,
      statusId,
      name: 'Reforma da cozinha',
      palette: 'amber',
      priority: 'none',
      remindEnabled: true,
      ...overrides,
    })
    .run();
  return id;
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

/** Conclusão registrada no dia local pedido (o dia é o que a série lê); hora opcional. */
function seedCompletion(taskId: string, day: string, time = '10:00'): void {
  const at = zonedDateTimeToInstant(day, time, TIME_ZONE);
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

describe('fonte project (contrato da fase 6, 2.8 e I4)', () => {
  it('sobe com as conclusões das tarefas de primeiro nível do projeto', () => {
    const { cupolaId, activeStatusId } = projectFixture();
    const projectId = seedProjectRow(cupolaId, activeStatusId);
    const first = seedProjectTask(projectId);
    const second = seedProjectTask(projectId);
    seedCompletion(first, dayOffset(-2));
    // A mesma tarefa concluída duas vezes conta as duas ocorrências (recorrente, 2.8).
    seedCompletion(first, dayOffset(-1));
    seedCompletion(second, dayOffset(-1));

    const goal = makeGoal({
      source: 'project',
      projectId,
      startValue: 2,
      startDay: dayOffset(-3),
    });
    const result = projectGoalSource.read(context(goal));

    expect(result.currentValue).toBe(5);
    expect(result.series).toEqual([
      { day: dayOffset(-3), value: 2 },
      { day: dayOffset(-2), value: 3 },
      { day: dayOffset(-1), value: 5 },
    ]);
    expect(result.projectRemoved).toBe(false);
    expect(result.projectCancelled).toBe(false);
  });

  it('deixa de fora subtarefa, tarefa cancelada, apagada e de outro projeto', () => {
    const { cupolaId, activeStatusId } = projectFixture();
    const projectId = seedProjectRow(cupolaId, activeStatusId);
    const otherProjectId = seedProjectRow(cupolaId, activeStatusId, { name: 'Outro' });
    const counted = seedProjectTask(projectId);
    seedCompletion(counted, dayOffset(-1));

    const cancelled = seedProjectTask(projectId, { status: 'cancelled' });
    seedCompletion(cancelled, dayOffset(-1));
    const parent = seedProjectTask(projectId);
    const subtask = seedProjectTask(projectId, { parentId: parent, title: 'Subtarefa' });
    seedCompletion(subtask, dayOffset(-1));
    const deleted = seedProjectTask(projectId, { deletedAt: env.clock.now() });
    seedCompletion(deleted, dayOffset(-1));
    const other = seedProjectTask(otherProjectId);
    seedCompletion(other, dayOffset(-1));
    // Conclusão antes do início da meta fica fora da janela.
    seedCompletion(counted, dayOffset(-5));

    const goal = makeGoal({ source: 'project', projectId, startDay: dayOffset(-2) });
    const result = projectGoalSource.read(context(goal));

    expect(result.currentValue).toBe(1);
    expect(result.series).toEqual([
      { day: dayOffset(-2), value: 0 },
      { day: dayOffset(-1), value: 1 },
    ]);
  });

  it('congela no closed_at do projeto', () => {
    const { cupolaId, activeStatusId, doneStatusId } = projectFixture();
    const projectId = seedProjectRow(cupolaId, activeStatusId);
    const task = seedProjectTask(projectId);
    seedCompletion(task, dayOffset(-2));

    // O projeto concluiu ontem; o `closed_at` é o corte da série (2.8).
    handle.db
      .update(projectsTable)
      .set({
        statusId: doneStatusId,
        closedAt: zonedDateTimeToInstant(dayOffset(-1), '10:00', TIME_ZONE),
      })
      .where(eq(projectsTable.id, projectId))
      .run();
    // Conclusão registrada hoje, depois do fechamento: não entra.
    seedCompletion(task, today());

    const goal = makeGoal({ source: 'project', projectId, startDay: dayOffset(-4) });
    const result = projectGoalSource.read(context(goal));

    expect(result.currentValue).toBe(1);
    expect(result.series).toEqual([
      { day: dayOffset(-4), value: 0 },
      { day: dayOffset(-2), value: 1 },
    ]);
    expect(result.projectCancelled).toBe(false);
  });

  it('avisa projeto removido ou cancelado', () => {
    const { cupolaId, activeStatusId, cancelledStatusId } = projectFixture();
    const projectId = seedProjectRow(cupolaId, activeStatusId);
    const task = seedProjectTask(projectId);
    seedCompletion(task, dayOffset(-1));
    const startDay = dayOffset(-2);

    const removedId = seedProjectRow(cupolaId, activeStatusId, {
      name: 'Apagado',
      deletedAt: env.clock.now(),
    });
    const removed = projectGoalSource.read(
      context(makeGoal({ source: 'project', projectId: removedId, startValue: 4, startDay })),
    );
    expect(removed).toMatchObject({
      currentValue: 4,
      projectRemoved: true,
      projectCancelled: false,
    });
    expect(removed.series).toEqual([{ day: startDay, value: 4 }]);

    // Id de projeto que não existe (ou de cúpula alheia) é o mesmo aviso.
    const missing = projectGoalSource.read(
      context(
        makeGoal({
          source: 'project',
          projectId: '01234567-89ab-7def-8123-456789abcdef',
          startDay,
        }),
      ),
    );
    expect(missing.projectRemoved).toBe(true);

    // Cancelado congela no `closed_at` e marca a flag; a conclusão anterior conta.
    handle.db
      .update(projectsTable)
      .set({ statusId: cancelledStatusId, closedAt: env.clock.now() })
      .where(eq(projectsTable.id, projectId))
      .run();
    const cancelled = projectGoalSource.read(
      context(makeGoal({ source: 'project', projectId, startDay })),
    );
    expect(cancelled).toMatchObject({
      currentValue: 1,
      projectRemoved: false,
      projectCancelled: true,
    });
  });
});

describe('fonte finance (contrato da fase 5, 2.7 e I3)', () => {
  it('balance soma o saldo das contas ligadas hoje e a série por dia com movimento', () => {
    const bank = seedFinanceAccount({ openingBalanceCents: 100_000, openingDay: dayOffset(-10) });
    const wallet = seedFinanceAccount({
      kind: 'cash',
      openingBalanceCents: 50_000,
      openingDay: dayOffset(-10),
    });
    const income = seedFinanceCategory({ kind: 'income' });
    const expense = seedFinanceCategory({ kind: 'expense' });
    seedFinanceTransaction(bank, {
      kind: 'income',
      day: dayOffset(-2),
      amountCents: 20_000,
      categoryId: income,
    });
    seedFinanceTransaction(bank, {
      kind: 'expense',
      day: dayOffset(-1),
      amountCents: 5_000,
      categoryId: expense,
    });
    seedFinanceTransaction(bank, {
      kind: 'transfer',
      day: dayOffset(-1),
      amountCents: 10_000,
      transferAccountId: wallet,
    });

    const goal = makeGoal({
      source: 'finance',
      financeMetric: 'balance',
      financeAccountIds: [bank, wallet],
      startDay: dayOffset(-5),
    });
    const result = financeGoalSource.read(context(goal));

    // R$ 1.050,00 na corrente + R$ 600,00 na carteira.
    expect(result.currentValue).toBe(1650);
    expect(result.series).toEqual([
      { day: dayOffset(-5), value: 1500 },
      { day: dayOffset(-2), value: 1700 },
      { day: dayOffset(-1), value: 1650 },
    ]);
    expect(result.habitRemoved).toBe(false);
  });

  it('saved conta só a entrada líquida desde o início da meta', () => {
    const bank = seedFinanceAccount({ openingBalanceCents: 100_000, openingDay: dayOffset(-20) });
    const income = seedFinanceCategory({ kind: 'income' });
    const expense = seedFinanceCategory({ kind: 'expense' });
    // Entrada anterior ao início da meta: fica de fora do `saved`.
    seedFinanceTransaction(bank, {
      kind: 'income',
      day: dayOffset(-8),
      amountCents: 30_000,
      categoryId: income,
    });
    seedFinanceTransaction(bank, {
      kind: 'income',
      day: dayOffset(-2),
      amountCents: 20_000,
      categoryId: income,
    });
    seedFinanceTransaction(bank, {
      kind: 'expense',
      day: dayOffset(-1),
      amountCents: 5_000,
      categoryId: expense,
    });

    const goal = makeGoal({
      source: 'finance',
      financeMetric: 'saved',
      financeAccountIds: [bank],
      startDay: dayOffset(-5),
    });
    const result = financeGoalSource.read(context(goal));

    // R$ 200,00 entraram e R$ 50,00 saíram: R$ 150,00 líquidos.
    expect(result.currentValue).toBe(150);
    expect(result.series).toEqual([
      { day: dayOffset(-5), value: 0 },
      { day: dayOffset(-2), value: 200 },
      { day: dayOffset(-1), value: 150 },
    ]);
  });

  it('conta arquivada congela o saldo e conta removida sai do cálculo', () => {
    const bank = seedFinanceAccount({ openingBalanceCents: 10_000, openingDay: dayOffset(-10) });
    const income = seedFinanceCategory({ kind: 'income' });
    seedFinanceTransaction(bank, {
      kind: 'income',
      day: dayOffset(-2),
      amountCents: 5_000,
      categoryId: income,
    });
    seedFinanceTransaction(bank, {
      kind: 'income',
      day: today(),
      amountCents: 99_900,
      categoryId: income,
    });
    // Arquivada ontem: o saldo é o do dia do arquivamento, sem o lançamento de hoje.
    handle.db
      .update(financeAccounts)
      .set({ archivedAt: env.clock.now() - 24 * 60 * 60_000 })
      .where(and(eq(financeAccounts.userId, ctx.userId), eq(financeAccounts.id, bank)))
      .run();

    const goal = makeGoal({
      source: 'finance',
      financeMetric: 'balance',
      financeAccountIds: [bank],
      startDay: dayOffset(-5),
    });
    const archived = financeGoalSource.read(context(goal));
    expect(archived.currentValue).toBe(150);
    expect(archived.series.at(-1)).toEqual({ day: dayOffset(-2), value: 150 });

    // Apagada logicamente: sai do cálculo sem derrubar a leitura (o aviso é da meta).
    handle.db
      .update(financeAccounts)
      .set({ deletedAt: env.clock.now() })
      .where(and(eq(financeAccounts.userId, ctx.userId), eq(financeAccounts.id, bank)))
      .run();
    expect(financeGoalSource.read(context(goal))).toEqual({
      currentValue: 0,
      series: [{ day: goal.startDay, value: 0 }],
      habitRemoved: false,
    });
  });

  it('readMany devolve o mesmo resultado do read com uma consulta por família (REV-4-07)', () => {
    const first = seedFinanceAccount({ openingBalanceCents: 20_000, openingDay: dayOffset(-10) });
    const second = seedFinanceAccount({ openingBalanceCents: 5_000, openingDay: dayOffset(-10) });
    const income = seedFinanceCategory({ kind: 'income' });
    seedFinanceTransaction(first, {
      kind: 'income',
      day: dayOffset(-1),
      amountCents: 1_500,
      categoryId: income,
    });

    const early = makeGoal({
      id: 'early',
      source: 'finance',
      financeMetric: 'balance',
      financeAccountIds: [first],
      startDay: dayOffset(-4),
    });
    const late = makeGoal({
      id: 'late',
      source: 'finance',
      financeMetric: 'saved',
      financeAccountIds: [first, second],
      startDay: dayOffset(-2),
    });

    const many = financeGoalSource.readMany?.({
      db: core.db,
      userId: ctx.userId,
      goals: [early, late],
      today: today(),
      timeZone: TIME_ZONE,
    });
    if (many === undefined) throw new Error('a fonte finance precisa de readMany');
    expect(many.get('early')).toEqual(financeGoalSource.read(context(early)));
    expect(many.get('late')).toEqual(financeGoalSource.read(context(late)));
    expect(many.get('early')?.currentValue).toBe(215);
    expect(many.get('late')?.currentValue).toBe(15);

    // Uma consulta de contas e uma por lado da transferência, sem N+1.
    const single = countAllPrepared(() => financeGoalSource.read(context(early)));
    const batch = countAllPrepared(() =>
      financeGoalSource.readMany?.({
        db: core.db,
        userId: ctx.userId,
        goals: [early, late],
        today: today(),
        timeZone: TIME_ZONE,
      }),
    );
    expect(batch).toBe(single);
    expect(
      countPrepared('from "finance_accounts"', () => financeGoalSource.read(context(early))),
    ).toBe(1);
    expect(
      countPrepared('from "finance_transactions"', () => financeGoalSource.read(context(early))),
    ).toBe(2);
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

  it('project resolve todas as metas com as mesmas três consultas', () => {
    const { cupolaId, activeStatusId } = projectFixture();
    const firstProject = seedProjectRow(cupolaId, activeStatusId, { name: 'Primeiro' });
    const secondProject = seedProjectRow(cupolaId, activeStatusId, { name: 'Segundo' });
    const firstTask = seedProjectTask(firstProject);
    const secondTask = seedProjectTask(secondProject);
    seedCompletion(firstTask, dayOffset(-2));
    seedCompletion(secondTask, dayOffset(-1));
    const removedProject = seedProjectRow(cupolaId, activeStatusId, {
      name: 'Removido',
      deletedAt: env.clock.now(),
    });

    const first = makeGoal({
      id: 'first',
      source: 'project',
      projectId: firstProject,
      startValue: 1,
      startDay: dayOffset(-3),
    });
    const second = makeGoal({
      id: 'second',
      source: 'project',
      projectId: secondProject,
      startDay: dayOffset(-3),
    });
    const removed = makeGoal({
      id: 'removed',
      source: 'project',
      projectId: removedProject,
      startValue: 9,
      startDay: dayOffset(-3),
    });

    const many = projectGoalSource.readMany?.({
      db: core.db,
      userId: ctx.userId,
      goals: [first, second, removed],
      today: today(),
      timeZone: TIME_ZONE,
    });
    if (many === undefined) throw new Error('a fonte project precisa de readMany');
    for (const goal of [first, second, removed]) {
      expect(many.get(goal.id)).toEqual(projectGoalSource.read(context(goal)));
    }
    expect(many.get('first')?.currentValue).toBe(2);
    expect(many.get('second')?.currentValue).toBe(1);
    expect(many.get('removed')).toMatchObject({ currentValue: 9, projectRemoved: true });

    // Uma consulta de projetos com acesso e uma de conclusões (com o projeto da tarefa), sem N+1.
    const batch = countAllPrepared(() =>
      projectGoalSource.readMany?.({
        db: core.db,
        userId: ctx.userId,
        goals: [first, second, removed],
        today: today(),
        timeZone: TIME_ZONE,
      }),
    );
    const single = countAllPrepared(() => projectGoalSource.read(context(first)));
    expect(batch).toBe(single);
    expect(countPrepared('from "projects"', () => projectGoalSource.read(context(first)))).toBe(1);
    expect(
      countPrepared('from "task_completions"', () => projectGoalSource.read(context(first))),
    ).toBe(1);
  });

  it('project usa o dia local de cada conclusão e não mistura os projetos no lote', () => {
    const { cupolaId, activeStatusId } = projectFixture();
    const firstProject = seedProjectRow(cupolaId, activeStatusId, { name: 'Primeiro' });
    const secondProject = seedProjectRow(cupolaId, activeStatusId, { name: 'Segundo' });
    const firstTask = seedProjectTask(firstProject);
    const secondTask = seedProjectTask(secondProject);
    // 23:30 local: em UTC já é o dia seguinte, e o dia local é o do contrato (2.8).
    seedCompletion(firstTask, dayOffset(-1), '23:30');
    seedCompletion(secondTask, dayOffset(-2));

    const first = makeGoal({
      id: 'first',
      source: 'project',
      projectId: firstProject,
      startDay: dayOffset(-3),
    });
    const second = makeGoal({
      id: 'second',
      source: 'project',
      projectId: secondProject,
      startDay: dayOffset(-3),
    });
    const many = projectGoalSource.readMany?.({
      db: core.db,
      userId: ctx.userId,
      goals: [second, first],
      today: today(),
      timeZone: TIME_ZONE,
    });
    if (many === undefined) throw new Error('a fonte project precisa de readMany');

    expect(many.get(first.id)).toEqual(projectGoalSource.read(context(first)));
    expect(many.get(second.id)).toEqual(projectGoalSource.read(context(second)));
    expect(many.get(first.id)?.series).toEqual([
      { day: dayOffset(-3), value: 0 },
      { day: dayOffset(-1), value: 1 },
    ]);
    expect(many.get(second.id)?.series).toEqual([
      { day: dayOffset(-3), value: 0 },
      { day: dayOffset(-2), value: 1 },
    ]);
  });
});

describe('registro de fontes (I10)', () => {
  it('nasce com manual, habit, finance e project', () => {
    const registry = createGoalSourceRegistry();
    expect(registry.ids()).toEqual(['manual', 'habit', 'finance', 'project']);
    expect(registry.get('manual')).toBe(manualGoalSource);
    expect(registry.get('habit')).toBe(habitGoalSource);
    expect(registry.get('finance')).toBe(financeGoalSource);
    expect(registry.get('project')).toBe(projectGoalSource);
  });

  it('a fonte finance devolve zero e o ponto de início sem conta ligada', () => {
    const registry = createGoalSourceRegistry();
    const goal = makeGoal({ source: 'finance', financeMetric: 'balance' });
    expect(registry.get('finance').read(context(goal))).toEqual({
      currentValue: 0,
      series: [{ day: goal.startDay, value: 0 }],
      habitRemoved: false,
    });
  });

  it('recusa fonte desconhecida e registrada duas vezes', () => {
    const registry = createGoalSourceRegistry();
    expect(() => registry.get('desconhecida')).toThrow(ValidationError);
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
