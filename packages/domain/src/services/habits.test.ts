import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIMITS, MIN_START_DAY } from '@cupula/contracts';
import type { AgendaOccurrence } from '@cupula/contracts';
import { habitLogs, habits, newId, pages, tagNameKey, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { AGENDA_ITERATION_BUDGET } from '../agenda/registry.ts';
import { createHabitsProvider } from '../agenda/providers/habits.ts';
import {
  addDays,
  daysBetween,
  formatDay,
  weekdayOfDay,
  zonedDateTimeToInstant,
} from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { createRecurrenceWork } from '../recurrence.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createHabitsService, habitOrderUndo } from './habits.ts';
import type { HabitsService } from './habits.ts';

/**
 * `HabitsService` e o provedor da agenda (contrato da fase 4, tarefas B2 e seções 2.1 a 2.5,
 * 2.8 a 2.10, 4.2, 6.2 a 6.4; I1, I3 e I8): CRUD com revisão otimista, arquivamento, ordem,
 * registro retroativo, incremento somado no banco, tetos, isolamento por usuário, dia com no
 * máximo três consultas, estatística e o item de dia inteiro no feed.
 */

const TZ = 'America/Sao_Paulo';
const DAY_MS = 24 * 60 * 60_000;

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let service: HabitsService;
let activity: ActivityService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-habitos-teste')),
    filesKey: Buffer.alloc(32, 11),
    dbKey: Buffer.alloc(32, 12),
    logger: silentLogger,
    now: env.clock.now,
  });
  core.registry.registerUndoHandler(habitOrderUndo);
  service = createHabitsService(core);
  activity = createActivityService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

function today(): string {
  return formatDay(env.clock.now(), TZ);
}

function yesterday(): string {
  return addDays(today(), -1);
}

/** Semeia um hábito pelo serviço, com os padrões de um hábito de quantidade. */
function createHabit(overrides: Partial<Parameters<HabitsService['create']>[1]> = {}) {
  const kind = overrides.kind ?? 'quantity';
  const base: Parameters<HabitsService['create']>[1] =
    kind === 'check'
      ? { title: 'Beber água', kind: 'check', frequency: 'daily' }
      : {
          title: 'Beber água',
          kind: 'quantity',
          target: 3,
          unit: 'L',
          step: 0.25,
          frequency: 'daily',
        };
  return service.create(ctx, { ...base, ...overrides });
}

function entries() {
  return activity.list(ctx, { limit: 100 }).items;
}

function entryOf(entityType: string, action: string) {
  const found = entries().find(
    (entry) => entry.entityType === entityType && entry.action === action,
  );
  if (found === undefined) {
    throw new Error(`nenhuma entrada de atividade ${entityType}/${action}`);
  }
  return found;
}

function conflictOf(run: () => unknown): ConflictError {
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

/** Semeia um usuário sem sessão, para o isolamento por dono (6.2). */
function seedUser(name: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db.insert(users).values({ id, displayName: name, createdAt: now, updatedAt: now }).run();
  return id;
}

function seedPage(userId: string, title: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(pages)
    .values({ id, userId, title, titleKey: tagNameKey(title), createdAt: now, updatedAt: now })
    .run();
  return id;
}

/** Semeia hábitos direto na tabela, para teto, isolamento e ordem sem passar pelo serviço. */
function seedHabits(
  userId: string,
  count: number,
  options: { readonly archived?: boolean; readonly startPosition?: number } = {},
): string[] {
  const now = env.clock.now();
  const first = options.startPosition ?? 0;
  const rows = Array.from({ length: count }, (_, index) => ({
    id: newId(),
    userId,
    createdAt: now,
    updatedAt: now,
    title: `Hábito ${String(first + index)}`,
    kind: 'check' as const,
    frequency: 'daily' as const,
    startDay: today(),
    archivedAt: options.archived === true ? now : null,
    position: first + index,
    revision: 1,
  }));
  for (let start = 0; start < rows.length; start += 100) {
    handle.db
      .insert(habits)
      .values(rows.slice(start, start + 100))
      .run();
  }
  return rows.map((row) => row.id);
}

/** Contagem usada pelo teste de teto, com a mesma regra do serviço. */
function countLive(userId: string, onlyActive: boolean): number {
  return handle.db
    .select()
    .from(habits)
    .where(and(eq(habits.userId, userId)))
    .all()
    .filter((row) => row.deletedAt === null && (!onlyActive || row.archivedAt === null)).length;
}

/** Linhas de `habit_logs` do hábito, vivas e apagadas, para provar exclusão lógica. */
function logRows(habitId: string) {
  return handle.db.select().from(habitLogs).where(eq(habitLogs.habitId, habitId)).all();
}

function liveLogRows(habitId: string) {
  return logRows(habitId).filter((row) => row.deletedAt === null);
}

/** Conta as instruções SQL preparadas durante `run` que contêm `needle` (6.4). */
function countPrepared(needle: string, run: () => void): number {
  const spy = vi.spyOn(handle.sqlite, 'prepare');
  try {
    run();
    return spy.mock.calls.filter(([source]) => source.includes(needle)).length;
  } finally {
    spy.mockRestore();
  }
}

function expandHabits(from: number, to: number, limit = 100): AgendaOccurrence[] {
  return createHabitsProvider(core).expand(
    ctx,
    { from, to },
    {
      limit,
      remaining: 1_000,
      work: createRecurrenceWork(AGENDA_ITERATION_BUDGET),
    },
  );
}

function startOf(day: string): number {
  return zonedDateTimeToInstant(day, '00:00', TZ);
}

/* ------------------------------------------------------------------------------------------------
 * CRUD, revisão e validação
 * ---------------------------------------------------------------------------------------------- */

describe('hábito: criação, edição e lista', () => {
  it('cria com os padrões do contrato e entra no fim da lista', () => {
    const first = service.create(ctx, {
      title: 'Beber água',
      kind: 'quantity',
      target: 3,
      unit: 'L',
      frequency: 'daily',
    });
    const second = createHabit({ title: 'Ler', kind: 'check' });

    // Padrão do contrato: o incremento do toque é a própria meta (3.1).
    expect(first).toMatchObject({
      title: 'Beber água',
      kind: 'quantity',
      target: 3,
      unit: 'L',
      step: 3,
      frequency: 'daily',
      daysOfWeek: null,
      timesPerWeek: null,
      startDay: today(),
      archivedAt: null,
      position: 0,
      revision: 1,
    });
    expect(second).toMatchObject({
      kind: 'check',
      target: null,
      unit: null,
      step: null,
      position: 1,
    });
    expect(service.list(ctx).items.map((item) => item.id)).toEqual([first.id, second.id]);
    expect(service.get(ctx, first.id).title).toBe('Beber água');
  });

  it('edita com revisão otimista e recusa a revisão velha (2.8)', () => {
    const habit = createHabit();
    const updated = service.update(ctx, habit.id, { baseRevision: 1, title: 'Água com limão' });
    expect(updated).toMatchObject({ title: 'Água com limão', revision: 2 });

    const conflict = conflictOf(() =>
      service.update(ctx, habit.id, { baseRevision: 1, title: 'Outra coisa' }),
    );
    expect(conflict.code).toBe('conflict');
    expect(conflict.details?.['currentRevision']).toBe(2);
    expect(typeof conflict.details?.['updatedAt']).toBe('number');
    // Divergência não grava nada.
    expect(service.get(ctx, habit.id).title).toBe('Água com limão');

    activity.undo(ctx, entryOf('habit', 'update').id);
    expect(service.get(ctx, habit.id)).toMatchObject({ title: 'Beber água', revision: 1 });
  });

  it('recusa a incoerência entre tipo, meta, incremento e frequência (2.3 e 2.4)', () => {
    expect(() => createHabit({ kind: 'check', target: 3, unit: null })).toThrow(ValidationError);
    expect(() => createHabit({ kind: 'quantity', target: null, unit: null })).toThrow(
      ValidationError,
    );
    expect(() => createHabit({ frequency: 'weekdays' })).toThrow(ValidationError);
    expect(() => createHabit({ frequency: 'weekdays', daysOfWeek: [] })).toThrow(ValidationError);
    expect(() => createHabit({ frequency: 'weekly', timesPerWeek: 8 })).toThrow(ValidationError);
    expect(() => createHabit({ target: 1, step: 11 })).toThrow(ValidationError);
    expect(() => createHabit({ startDay: addDays(today(), 1) })).toThrow(ValidationError);

    // Trocar caixa por quantidade exige a meta nova, não herda a antiga.
    const check = createHabit({ kind: 'check' });
    expect(() => service.update(ctx, check.id, { baseRevision: 1, kind: 'quantity' })).toThrow(
      ValidationError,
    );
    const quantity = service.update(ctx, check.id, {
      baseRevision: 1,
      kind: 'quantity',
      target: 2,
      unit: 'L',
    });
    expect(quantity).toMatchObject({ kind: 'quantity', target: 2, step: 2 });
    // Voltar para caixa limpa meta, unidade e incremento.
    expect(service.update(ctx, check.id, { baseRevision: 2, kind: 'check' })).toMatchObject({
      kind: 'check',
      target: null,
      unit: null,
      step: null,
    });
  });

  it('arquiva sem perder o histórico e o desfazer da exclusão devolve o hábito', () => {
    const habit = createHabit();
    service.setLog(ctx, habit.id, today(), 3);

    const archived = service.archive(ctx, habit.id);
    expect(archived.archivedAt).toBe(env.clock.now());
    expect(service.list(ctx).items).toEqual([]);
    expect(service.list(ctx, { archived: true }).items.map((item) => item.id)).toEqual([habit.id]);

    const back = service.unarchive(ctx, habit.id);
    expect(back.archivedAt).toBeNull();
    expect(service.list(ctx).items.map((item) => item.id)).toEqual([habit.id]);
    // O registro continua onde estava.
    expect(service.today(ctx).items[0]?.value).toBe(3);

    service.remove(ctx, habit.id);
    expect(() => service.get(ctx, habit.id)).toThrow(NotFoundError);
    activity.undo(ctx, entryOf('habit', 'delete').id);
    expect(service.get(ctx, habit.id).title).toBe('Beber água');
    expect(service.today(ctx).items[0]?.value).toBe(3);
  });

  it('reordena a lista e o desfazer devolve a ordem anterior (I8)', () => {
    const a = createHabit({ title: 'A' });
    const b = createHabit({ title: 'B' });
    const c = createHabit({ title: 'C' });

    const reordered = service.reorder(ctx, [c.id, a.id, b.id]);
    expect(reordered.items.map((item) => item.title)).toEqual(['C', 'A', 'B']);

    activity.undo(ctx, entryOf('habit_order', 'update').id);
    expect(service.list(ctx).items.map((item) => item.title)).toEqual(['A', 'B', 'C']);

    // Id que não é hábito vivo do usuário não entra na ordem.
    expect(() => service.reorder(ctx, [a.id, newId()])).toThrow(NotFoundError);
    expect(() => service.reorder(ctx, [a.id, a.id])).toThrow(ValidationError);
  });
});

/* ------------------------------------------------------------------------------------------------
 * Registro do dia (2.3 e 4.2)
 * ---------------------------------------------------------------------------------------------- */

describe('hábito: registro do dia', () => {
  it('define o valor absoluto, zera apagando a linha e desfaz para o valor anterior', () => {
    const habit = createHabit({ startDay: addDays(today(), -20) });
    const set = service.setLog(ctx, habit.id, today(), 1.5);
    expect(set).toMatchObject({
      habitId: habit.id,
      day: today(),
      value: 1.5,
      target: 3,
      done: false,
    });
    expect(set.week).toEqual({ target: 7, done: 0 });

    expect(service.setLog(ctx, habit.id, today(), 3)).toMatchObject({ value: 3, done: true });

    // Valor 0 é "sem linha": a linha viva sai (2.3).
    expect(service.setLog(ctx, habit.id, today(), 0)).toMatchObject({ value: 0, done: false });
    expect(liveLogRows(habit.id)).toEqual([]);
    expect(logRows(habit.id)).toHaveLength(1);

    // Desfazer o zero devolve o 3 anterior.
    activity.undo(ctx, entryOf('habit_log', 'delete').id);
    expect(liveLogRows(habit.id).map((row) => row.value)).toEqual([3]);

    // Definir de novo a mesma coisa não é escrita.
    const before = entries().length;
    service.setLog(ctx, habit.id, today(), 3);
    expect(entries()).toHaveLength(before);

    // Zero sem linha nenhuma também não escreve.
    service.clearLog(ctx, habit.id, yesterday());
    expect(logRows(habit.id)).toHaveLength(1);
  });

  it('incrementa somando no banco, inclusive duas chamadas seguidas (2.3)', () => {
    const habit = createHabit({ startDay: addDays(today(), -5) });

    // Duas chamadas sem esperar por nada entre elas: o valor é o dobro do passo.
    service.incrementLog(ctx, habit.id, today(), 0.25);
    const second = service.incrementLog(ctx, habit.id, today(), 0.25);
    expect(second.value).toBe(0.5);
    expect(service.incrementLog(ctx, habit.id, today(), 2.5).value).toBe(3);
    expect(service.incrementLog(ctx, habit.id, today(), 0.25)).toMatchObject({
      value: 3.25,
      done: true,
    });

    // Desfazer o último incremento devolve 3, não 0.
    activity.undo(ctx, entryOf('habit_log', 'update').id);
    expect(liveLogRows(habit.id).map((row) => row.value)).toEqual([3]);

    // O botão − nunca passa de zero e a linha some quando chega lá.
    expect(service.incrementLog(ctx, habit.id, today(), -10)).toMatchObject({ value: 0 });
    expect(liveLogRows(habit.id)).toEqual([]);

    // Incremento negativo sem linha também não cria linha.
    service.incrementLog(ctx, habit.id, yesterday(), -1);
    expect(liveLogRows(habit.id)).toEqual([]);

    // Depois de apagada, a linha volta com o valor somado (não duplica).
    service.incrementLog(ctx, habit.id, today(), 0.5);
    expect(liveLogRows(habit.id).map((row) => row.value)).toEqual([0.5]);
  });

  it('desfazer o incremento que zera o dia devolve o valor anterior (REV-4-04)', () => {
    const habit = createHabit({ startDay: addDays(today(), -1) });
    service.incrementLog(ctx, habit.id, today(), 1);
    service.incrementLog(ctx, habit.id, today(), 0.5);

    // O passo que zera apaga a linha viva dentro de uma entrada `update`.
    expect(service.incrementLog(ctx, habit.id, today(), -1.5)).toMatchObject({
      value: 0,
      done: false,
    });
    expect(liveLogRows(habit.id)).toEqual([]);

    const zeroing = entries().find(
      (item) =>
        item.entityType === 'habit_log' &&
        item.action === 'update' &&
        item.after !== null &&
        item.after['value'] === 0,
    );
    if (zeroing === undefined) {
      throw new Error('faltou a entrada do incremento que zerou o dia');
    }
    activity.undo(ctx, zeroing.id);

    // A linha volta viva com o valor de antes (1,5), não com zero.
    expect(liveLogRows(habit.id).map((row) => row.value)).toEqual([1.5]);
    expect(service.today(ctx).items[0]).toMatchObject({ value: 1.5, done: false });
  });

  it('hábito de caixa só aceita 0 ou 1 e o incremento é interruptor (REV-4-09)', () => {
    const habit = createHabit({ kind: 'check', title: 'Alongar' });

    // 2 e 0,5 não são estados de caixa (2.3).
    expect(() => service.setLog(ctx, habit.id, today(), 2)).toThrow(ValidationError);
    expect(() => service.setLog(ctx, habit.id, today(), 0.5)).toThrow(ValidationError);
    expect(() => service.setLog(ctx, habit.id, today(), -1)).toThrow(ValidationError);
    expect(liveLogRows(habit.id)).toEqual([]);

    // Incremento é interruptor: positivo marca 1 (não acumula), negativo desmarca 0.
    expect(service.incrementLog(ctx, habit.id, today(), 0.25)).toMatchObject({
      value: 1,
      done: true,
    });
    expect(service.incrementLog(ctx, habit.id, today(), 3)).toMatchObject({
      value: 1,
      done: true,
    });
    expect(service.incrementLog(ctx, habit.id, today(), -0.5)).toMatchObject({
      value: 0,
      done: false,
    });
    expect(liveLogRows(habit.id)).toEqual([]);

    // Um passo positivo depois do zero volta a marcar o dia com 1.
    expect(service.incrementLog(ctx, habit.id, today(), 0.5)).toMatchObject({ value: 1 });

    // Desmarcar pelo `setLog(0)` continua desfazível como antes.
    service.setLog(ctx, habit.id, today(), 0);
    const removed = entries().find(
      (item) => item.entityType === 'habit_log' && item.action === 'delete',
    );
    if (removed === undefined) {
      throw new Error('faltou a entrada de exclusão do registro');
    }
    activity.undo(ctx, removed.id);
    expect(liveLogRows(habit.id).map((row) => row.value)).toEqual([1]);
  });

  it('recusa dia futuro e dia anterior ao início; retroativo é aceito (2.2 e 4.2)', () => {
    const habit = createHabit({ startDay: addDays(today(), -5) });

    expect(() => service.setLog(ctx, habit.id, addDays(today(), 1), 1)).toThrow(ValidationError);
    expect(() => service.setLog(ctx, habit.id, addDays(today(), -6), 1)).toThrow(ValidationError);
    expect(() => service.setLog(ctx, habit.id, '2026-02-30', 1)).toThrow(ValidationError);
    expect(() => service.setLog(ctx, habit.id, today(), -1)).toThrow(ValidationError);
    expect(() => service.setLog(ctx, habit.id, today(), Number.POSITIVE_INFINITY)).toThrow(
      ValidationError,
    );

    // Retroativo de qualquer dia desde o início, e a sequência enxerga o passado.
    const back = service.setLog(ctx, habit.id, addDays(today(), -3), 3);
    expect(back.done).toBe(true);
    // Hoje ainda não está cumprido (e hoje não quebra): a sequência é 0, o recorde é 1.
    expect(
      service.stats(ctx, habit.id, { from: addDays(today(), -5), to: today(), bucket: 'day' }),
    ).toMatchObject({ streak: { unit: 'day', current: 0, best: 1 } });
  });

  it('em hábito arquivado só aceita dias até o dia do arquivamento (2.4)', () => {
    const habit = createHabit({ startDay: addDays(today(), -5) });
    service.archive(ctx, habit.id);
    const archivedDay = today();

    // O dia do arquivamento ainda vale.
    expect(service.setLog(ctx, habit.id, archivedDay, 1).value).toBe(1);

    // Dois dias depois, o dia seguinte ao arquivamento já é recusado.
    env.clock.advance(2 * DAY_MS);
    expect(() => service.setLog(ctx, habit.id, addDays(archivedDay, 1), 1)).toThrow(
      ValidationError,
    );
    expect(service.setLog(ctx, habit.id, archivedDay, 2).value).toBe(2);
  });

  it('conta a semana corrente no resultado do registro (weekly e daily)', () => {
    const weekly = createHabit({
      title: 'Correr',
      kind: 'quantity',
      target: 1,
      unit: 'vez',
      step: 1,
      frequency: 'weekly',
      timesPerWeek: 3,
    });
    expect(service.incrementLog(ctx, weekly.id, today(), 1).week).toEqual({ target: 3, done: 1 });

    const daily = createHabit({
      title: 'Ler',
      kind: 'check',
      startDay: addDays(today(), -20),
    });
    expect(service.setLog(ctx, daily.id, today(), 1).week).toEqual({ target: 7, done: 1 });
  });
});

/* ------------------------------------------------------------------------------------------------
 * Tetos e isolamento (6.2 e 6.3)
 * ---------------------------------------------------------------------------------------------- */

describe('hábito: tetos e isolamento', () => {
  it(`recusa o ${String(LIMITS.activeHabits)}º hábito ativo e o ${String(LIMITS.habits)}º no total`, () => {
    seedHabits(ctx.userId, LIMITS.activeHabits - 1);
    createHabit({ title: 'O último que cabe' });
    expect(service.list(ctx).items).toHaveLength(LIMITS.activeHabits);

    const active = conflictOf(() => createHabit({ title: 'Um a mais' }));
    expect(active.code).toBe('conflict');
    expect(active.message).toContain(String(LIMITS.activeHabits));

    // Arquivar libera a vaga de ativo; o teto total continua valendo.
    const habitsList = service.list(ctx).items;
    const first = habitsList[0];
    if (first === undefined) {
      throw new Error('faltou hábito semeado');
    }
    service.archive(ctx, first.id);
    createHabit({ title: 'Depois de arquivar' });
    expect(service.list(ctx).items).toHaveLength(LIMITS.activeHabits);

    seedHabits(ctx.userId, LIMITS.habits - countLive(ctx.userId, false), {
      archived: true,
      startPosition: 1_000,
    });
    const total = conflictOf(() => createHabit({ title: 'Passa do total' }));
    expect(total.message).toContain(String(LIMITS.habits));
  });

  it('S6: hábito, registro e nota de outro usuário não são lidos nem tocados (6.2)', () => {
    const otherUser = seedUser('Outra pessoa');
    const theirHabit = seedHabits(otherUser, 1)[0];
    const theirPage = seedPage(otherUser, 'Nota alheia');
    if (theirHabit === undefined) {
      throw new Error('faltou hábito semeado');
    }
    const mine = createHabit();

    expect(service.list(ctx).items.map((item) => item.id)).toEqual([mine.id]);
    expect(service.today(ctx).items.map((item) => item.habitId)).toEqual([mine.id]);
    expect(() => service.get(ctx, theirHabit)).toThrow(NotFoundError);
    expect(() => service.update(ctx, theirHabit, { baseRevision: 1, title: 'x' })).toThrow(
      NotFoundError,
    );
    expect(() => service.setLog(ctx, theirHabit, today(), 1)).toThrow(NotFoundError);
    expect(() => service.archive(ctx, theirHabit)).toThrow(NotFoundError);
    expect(() => {
      service.remove(ctx, theirHabit);
    }).toThrow(NotFoundError);
    expect(() => {
      service.stats(ctx, theirHabit, { from: today(), to: today(), bucket: 'day' });
    }).toThrow(NotFoundError);
    // Referência alheia na escrita é 404, nunca 403.
    expect(() => createHabit({ pageId: theirPage })).toThrow(NotFoundError);
    expect(() => service.update(ctx, mine.id, { baseRevision: 1, pageId: theirPage })).toThrow(
      NotFoundError,
    );

    // Nada do outro usuário mudou.
    expect(handle.db.select().from(habitLogs).where(eq(habitLogs.userId, otherUser)).all()).toEqual(
      [],
    );
    expect(handle.db.select().from(habits).where(eq(habits.userId, otherUser)).all()).toHaveLength(
      1,
    );
  });
});

/* ------------------------------------------------------------------------------------------------
 * Hoje e estatística (5.1, 6.3 e 6.4)
 * ---------------------------------------------------------------------------------------------- */

describe('hábito: hoje', () => {
  it('lista só os agendados do dia, com valor, meta e semana, em três consultas (6.4)', () => {
    const daily = createHabit({ title: 'Água', startDay: addDays(today(), -20) });
    const weekly = createHabit({
      title: 'Correr',
      kind: 'check',
      frequency: 'weekly',
      timesPerWeek: 2,
      startDay: addDays(today(), -20),
    });
    createHabit({
      title: 'Só no outro dia',
      kind: 'check',
      frequency: 'weekdays',
      daysOfWeek: [(weekdayOfDay(today()) + 1) % 7],
      startDay: addDays(today(), -20),
    });
    service.setLog(ctx, daily.id, today(), 1.5);
    service.setLog(ctx, weekly.id, today(), 1);

    const result = service.today(ctx);
    expect(result.day).toBe(today());
    expect(result.items.map((item) => item.title)).toEqual(['Água', 'Correr']);
    expect(result.items[0]).toMatchObject({ value: 1.5, target: 3, done: false, step: 0.25 });
    expect(result.items[0]?.week).toEqual({ target: 7, done: 0 });
    expect(result.items[1]).toMatchObject({ value: 1, target: null, done: true });
    expect(result.items[1]?.week).toEqual({ target: 2, done: 1 });

    // 6.4: hábitos, logs do dia e logs da semana — nem uma consulta por hábito.
    expect(countPrepared('from "habits"', () => service.today(ctx))).toBe(1);
    expect(countPrepared('from "habit_logs"', () => service.today(ctx))).toBe(2);
  });

  it('é o mesmo estado que Início e tela de hábitos leem, com dia retroativo', () => {
    const habit = createHabit({ startDay: addDays(today(), -10) });
    service.setLog(ctx, habit.id, addDays(today(), -2), 3);

    expect(service.today(ctx, addDays(today(), -2)).items[0]).toMatchObject({
      day: addDays(today(), -2),
      value: 3,
      done: true,
    });
    expect(service.today(ctx, today()).items[0]).toMatchObject({ value: 0, done: false });
    expect(() => service.today(ctx, '2026-02-30')).toThrow(ValidationError);
    // Leitura também recusa dia futuro (SEG-4-05), como a escrita.
    expect(() => service.today(ctx, addDays(today(), 1))).toThrow(ValidationError);
  });

  it('lê o fuso pelo cache de preferências, sem consulta extra (SEG-4-07)', () => {
    createHabit({ startDay: addDays(today(), -1) });
    // A primeira chamada aquece o cache; depois dele, `today` não volta a `users`.
    expect(service.today(ctx).items).toHaveLength(1);
    expect(countPrepared('from "users"', () => service.today(ctx))).toBe(0);
    // As três consultas do contrato continuam as mesmas.
    expect(countPrepared('from "habits"', () => service.today(ctx))).toBe(1);
    expect(countPrepared('from "habit_logs"', () => service.today(ctx))).toBe(2);
  });
});

describe('hábito: piso do dia de início (SEG-4-01)', () => {
  it('recusa início antes de MIN_START_DAY na criação e na edição', () => {
    expect(() => createHabit({ startDay: '0100-01-01' })).toThrow(ValidationError);
    expect(() => createHabit({ startDay: addDays(MIN_START_DAY, -1) })).toThrow(ValidationError);

    const habit = createHabit({ startDay: MIN_START_DAY });
    expect(habit.startDay).toBe(MIN_START_DAY);
    expect(() =>
      service.update(ctx, habit.id, { baseRevision: 1, startDay: addDays(MIN_START_DAY, -1) }),
    ).toThrow(ValidationError);
    expect(service.get(ctx, habit.id).startDay).toBe(MIN_START_DAY);
  });

  it('estatística com início em 2000 é barata: 9 800 dias, não 700 mil', () => {
    const habit = createHabit({ startDay: MIN_START_DAY });
    const query = {
      from: addDays(today(), -LIMITS.habitStatsWindowDays),
      to: today(),
      bucket: 'day' as const,
    };
    service.stats(ctx, habit.id, query);
    const timings = [0, 1, 2].map(() => {
      const started = performance.now();
      service.stats(ctx, habit.id, query);
      return performance.now() - started;
    });
    // O melhor de três: o clique que travava ~900 ms com `0100-01-01` fica na casa de 1 ms.
    expect(Math.min(...timings)).toBeLessThan(300);
  });
});

describe('hábito: estatística', () => {
  it('devolve calor de 12 meses, sequência, taxa, série e comparação (4.1)', () => {
    const habit = createHabit({ startDay: addDays(today(), -9) });
    for (let offset = 9; offset >= 0; offset -= 1) {
      service.setLog(ctx, habit.id, addDays(today(), -offset), 3);
    }

    const stats = service.stats(ctx, habit.id, {
      from: addDays(today(), -9),
      to: today(),
      bucket: 'day',
    });
    expect(stats.heatmap).toHaveLength(371);
    expect(stats.heatmap.at(-1)).toMatchObject({ day: today(), value: 3, level: 4 });
    expect(stats.streak).toEqual({ unit: 'day', current: 10, best: 10 });
    expect(stats.period).toMatchObject({ scheduled: 10, done: 10, rate: 1, value: 30 });
    expect(stats.series).toHaveLength(10);
    expect(stats.series.at(-1)).toMatchObject({
      key: today(),
      value: 3,
      scheduled: 1,
      done: 1,
      rate: 1,
    });
    // 6.4: calor, sequência, taxa, série e comparação saem de uma consulta indexada só.
    expect(
      countPrepared('from "habit_logs"', () => {
        service.stats(ctx, habit.id, {
          from: addDays(today(), -9),
          to: today(),
          bucket: 'day',
        });
      }),
    ).toBe(1);
    // O período anterior começa antes do início do hábito: não há comparação.
    expect(stats.comparison).toBeNull();

    // Janela menor depois do início: agora existe período anterior completo, com a mesma
    // taxa (a pessoa cumpriu os dois períodos).
    const compared = service.stats(ctx, habit.id, {
      from: addDays(today(), -4),
      to: today(),
      bucket: 'week',
    });
    expect(compared.comparison?.current).toMatchObject({ rate: 1, value: 15 });
    expect(compared.comparison?.previous).toMatchObject({ rate: 1 });
    expect(compared.comparison?.rateDelta).toBe(0);

    // Janela de três anos é o teto (6.3).
    expect(() =>
      service.stats(ctx, habit.id, {
        from: addDays(today(), -LIMITS.habitStatsWindowDays - 1),
        to: today(),
        bucket: 'month',
      }),
    ).toThrow(ValidationError);
    expect(() =>
      service.stats(ctx, habit.id, { from: today(), to: yesterday(), bucket: 'day' }),
    ).toThrow(ValidationError);
  });

  it('o recorde olha todo o histórico, não só os três anos (REV-4-19)', () => {
    const habit = createHabit({ startDay: addDays(today(), -5 * 365) });
    // Uma sequência de quatro dias há ~4 anos: fora da janela de três anos da estatística.
    const oldRun = addDays(today(), -4 * 365);
    for (let offset = 0; offset < 4; offset += 1) {
      service.setLog(ctx, habit.id, addDays(oldRun, offset), 3);
    }

    const stats = service.stats(ctx, habit.id, {
      from: addDays(today(), -30),
      to: today(),
      bucket: 'day',
    });
    // A sequência atual é 0 (nada recente), mas o recorde continua sendo 4.
    expect(stats.streak).toEqual({ unit: 'day', current: 0, best: 4 });
    // A janela pedida continua pequena: 30 dias de janela dão 31 pontos, não o histórico.
    expect(stats.series).toHaveLength(31);
  });

  it('traz as taxas de semana, mês e ano correntes pela regra única (2.5 e 5.1)', () => {
    // Semana do usuário começando no domingo, meta de 3 dias por semana. Dois dias cumpridos
    // até hoje: em `weekly` a taxa é Σ min(cumpridos, meta proporcional) ÷ Σ meta proporcional
    // — a soma dos pontos diários da série daria outro número, porque a regra é por semana.
    const weekStart = addDays(today(), -weekdayOfDay(today()));
    const habit = createHabit({
      kind: 'check',
      frequency: 'weekly',
      timesPerWeek: 3,
      startDay: weekStart,
    });
    service.setLog(ctx, habit.id, weekStart, 1);
    service.setLog(ctx, habit.id, addDays(weekStart, 1), 1);

    const stats = service.stats(ctx, habit.id, {
      from: weekStart,
      to: today(),
      bucket: 'day',
    });
    const covered = daysBetween(weekStart, today()) + 1;
    const proportionalTarget = (3 * covered) / 7;
    expect(stats.rates.week.from).toBe(weekStart);
    expect(stats.rates.week.to).toBe(today());
    expect(stats.rates.week.done).toBe(2);
    expect(stats.rates.week.scheduled).toBe(Math.round(proportionalTarget));
    expect(stats.rates.week.rate).toBeCloseTo(2 / proportionalTarget, 10);
    // Mês e ano correntes: o hábito começou nesta semana, então cobrem os mesmos dias.
    expect(stats.rates.month.from).toBe(`${today().slice(0, 7)}-01`);
    expect(stats.rates.month.to).toBe(today());
    expect(stats.rates.month.rate).toBeCloseTo(stats.rates.week.rate, 10);
    expect(stats.rates.year.from).toBe(`${today().slice(0, 4)}-01-01`);
    expect(stats.rates.year.to).toBe(today());
    expect(stats.rates.year.rate).toBeCloseTo(stats.rates.week.rate, 10);
  });

  it('as taxas seguem o fim da janela pedida e só contam até ele (5.1)', () => {
    const habit = createHabit({ kind: 'check', startDay: addDays(today(), -6) });
    for (let offset = 6; offset >= 0; offset -= 1) {
      service.setLog(ctx, habit.id, addDays(today(), -offset), 1);
    }

    // Janela no passado: as taxas são as da semana, do mês e do ano daquele fim, sem olhar os
    // dias posteriores (a tela pede `to = hoje`, onde elas são as correntes).
    const pastTo = addDays(today(), -2);
    const stats = service.stats(ctx, habit.id, {
      from: addDays(today(), -6),
      to: pastTo,
      bucket: 'day',
    });
    expect(stats.rates.week).toMatchObject({
      from: addDays(pastTo, -weekdayOfDay(pastTo)),
      to: pastTo,
      done: 4,
      rate: 1,
    });
    expect(stats.rates.month.from).toBe(`${pastTo.slice(0, 7)}-01`);
    expect(stats.rates.month.to).toBe(pastTo);
    expect(stats.rates.year.done).toBe(5);
    expect(stats.rates.year.rate).toBe(1);
  });

  it('balde diário de três anos monta o mapa uma vez (REV-4-08)', () => {
    const startDay = addDays(today(), -LIMITS.habitStatsWindowDays);
    const habit = createHabit({ startDay });
    // Semeia direto na tabela: 1 096 registros são dados, não o caminho sob teste.
    const now = env.clock.now();
    const rows = Array.from({ length: LIMITS.habitStatsWindowDays + 1 }, (_, offset) => ({
      id: newId(),
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      habitId: habit.id,
      day: addDays(startDay, offset),
      value: 3,
    }));
    for (let start = 0; start < rows.length; start += 200) {
      handle.db
        .insert(habitLogs)
        .values(rows.slice(start, start + 200))
        .run();
    }

    const query = { from: startDay, to: today(), bucket: 'day' as const };
    expect(service.stats(ctx, habit.id, query).series).toHaveLength(1_096);

    // Antes da correção, `completionRate` remontava o mapa em cada um dos 1 096 baldes:
    // ~1,2 milhão de `set`. Agora o mapa é montado uma vez (~1 096). Contar as inserções é
    // determinístico — cronometrar media a máquina, não o algoritmo (medido no bench de F3).
    const counter = vi.spyOn(Map.prototype, 'set');
    try {
      service.stats(ctx, habit.id, query);
      expect(counter.mock.calls.length).toBeLessThan(10_000);
    } finally {
      counter.mockRestore();
    }
  });
});

/* ------------------------------------------------------------------------------------------------
 * Provedor da agenda (I1 e 2.8)
 * ---------------------------------------------------------------------------------------------- */

describe('hábitos no feed da agenda (I1)', () => {
  it('um item por hábito agendado, de dia inteiro, com valor, meta, unidade e cumprido', () => {
    const daily = createHabit({ title: 'Água', startDay: addDays(today(), -1) });
    service.setLog(ctx, daily.id, today(), 1.5);

    const day = today();
    const items = expandHabits(startOf(day), startOf(addDays(day, 1)));
    expect(items).toHaveLength(1);
    const item = items[0];
    expect(item).toMatchObject({
      kind: 'habit',
      id: daily.id,
      title: 'Água',
      allDay: true,
      palette: 'orange',
      icon: 'list-checks',
      sourceId: null,
      navigable: true,
      timeZone: TZ,
    });
    expect(item?.start).toBe(startOf(day));
    expect(item?.end).toBe(startOf(addDays(day, 1)));
    expect(item?.meta).toEqual({
      habitId: daily.id,
      value: 1.5,
      target: 3,
      unit: 'L',
      done: false,
    });

    service.setLog(ctx, daily.id, day, 4);
    expect(expandHabits(startOf(day), startOf(addDays(day, 1)))[0]?.meta).toMatchObject({
      value: 4,
      done: true,
    });
  });

  it('respeita weekdays, weekly e o arquivamento (2.4)', () => {
    const todayWeekday = weekdayOfDay(today());
    const onOtherDay = createHabit({
      title: 'Só quarta',
      kind: 'check',
      frequency: 'weekdays',
      daysOfWeek: [(todayWeekday + 1) % 7],
      startDay: addDays(today(), -1),
    });
    const weekly = createHabit({
      title: 'Correr',
      kind: 'check',
      frequency: 'weekly',
      timesPerWeek: 3,
      startDay: addDays(today(), -1),
    });
    const archived = createHabit({
      title: 'Arquivado',
      kind: 'check',
      startDay: addDays(today(), -2),
    });
    service.archive(ctx, archived.id);

    const from = startOf(today());
    const to = startOf(addDays(today(), 1));
    const titles = expandHabits(from, to).map((item) => item.title);
    // Hoje: o weekly aparece todo dia, o de dias marcados só no dia dele, o arquivado some no
    // dia seguinte ao arquivamento (o dia do arquivamento ainda é agendado, 2.4).
    expect(titles).toContain('Correr');
    expect(titles).toContain('Arquivado');
    expect(titles).not.toContain('Só quarta');
    expect(expandHabits(from, to).find((item) => item.id === weekly.id)?.title).toBe('Correr');

    const nextDay = addDays(today(), 1);
    const tomorrow = expandHabits(startOf(nextDay), startOf(addDays(nextDay, 1)));
    expect(tomorrow.map((item) => item.title)).toContain('Só quarta');
    expect(tomorrow.map((item) => item.title)).toContain('Correr');
    expect(tomorrow.map((item) => item.title)).not.toContain('Arquivado');
    expect(onOtherDay.id).toBe(tomorrow.find((item) => item.title === 'Só quarta')?.id);
  });

  it('corta no orçamento da fonte e devolve a sonda de truncamento', () => {
    for (let index = 0; index < 5; index += 1) {
      createHabit({
        title: `Hábito ${String(index)}`,
        kind: 'check',
      });
    }
    const items = expandHabits(startOf(today()), startOf(addDays(today(), 1)), 2);
    // `limit + 1` é a sonda: o serviço corta e marca `truncated`.
    expect(items).toHaveLength(3);
  });
});
