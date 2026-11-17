import { and, asc, eq, gte, inArray, isNull, lte, max, sql } from 'drizzle-orm';
import { HABIT_HEATMAP_DAYS, LIMITS, MIN_START_DAY } from '@cupula/contracts';
import type {
  Habit,
  HabitCreateInput,
  HabitDetail,
  HabitFrequency,
  HabitKind,
  HabitList,
  HabitListQuery,
  HabitLogResult,
  HabitSeriesPoint,
  HabitStats,
  HabitStatsQuery,
  HabitToday,
  HabitTodayItem,
  HabitUpdateInput,
  HabitWeekProgress,
} from '@cupula/contracts';
import {
  habitLogs,
  habits,
  lifeAreas,
  newId,
  restore as restoreRow,
  scoped,
  softDelete,
  touch,
} from '@cupula/db';
import type {
  CupulaDatabase,
  Habit as HabitRow,
  HabitLog as HabitLogRow,
  JsonObject,
} from '@cupula/db';
import { addDays, daysBetween, DEFAULT_TIME_ZONE, formatDay, parseDay } from '../calendar-time.ts';
import { archivedDay, isScheduled, weekOf } from '../habits/schedule.ts';
import {
  compare,
  completionRate,
  dayValues,
  heatmap,
  isDone,
  series,
  streaks,
} from '../habits/stats.ts';
import type { HabitDayValues, HabitLogLike } from '../habits/stats.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import type { UndoHandler } from '../registry.ts';
import { findLive } from './pages-tree.ts';
import { createRemindersService } from './reminders.ts';
import { cachedSettings, userTimeZone } from './settings.ts';

/**
 * `HabitsService` (contrato da fase 4, seções 2.1 a 2.5, 2.8 a 2.10, 4.2, 6.2 a 6.4 e I1, I3,
 * I8).
 *
 * Hábito é modelo próprio (ADR 0010): definição em `habits`, valor de cada dia em
 * `habit_logs`, **uma linha por hábito por dia** com a soma do dia. O dia é texto local
 * `AAAA-MM-DD` no fuso do usuário (2.2): mudar de fuso não reescreve histórico.
 *
 * Toda escrita passa por `Core.mutate` (I8): hábito, registro e reordenação entram no
 * `activity_log`, e o desfazer genérico devolve cada um ao estado anterior. O incremento é
 * uma **soma no banco** (`value = value + delta`, 2.3), nunca lê-e-grava no cliente: dois
 * toques em duas abas somam os dois. O valor 0 apaga a linha logicamente, para "sem linha" e
 * "zero" significarem a mesma coisa.
 *
 * As regras puras de agenda e de estatística vivem em `habits/schedule.ts` e
 * `habits/stats.ts`, com o fuso, o dia de hoje e a semana do usuário entrando por parâmetro.
 * O serviço não recalcula sequência, taxa ou calor por conta própria (2.5).
 */

const MISSING_MESSAGE = 'Hábito não encontrado.';
const CONFLICT_MESSAGE = 'O hábito mudou em outra aba. Recarregue antes de salvar.';
const TOO_MANY_HABITS_MESSAGE = `Você já tem ${String(LIMITS.habits)} hábitos.`;
const TOO_MANY_ACTIVE_HABITS_MESSAGE = `Você já tem ${String(LIMITS.activeHabits)} hábitos ativos. Arquive um antes de criar outro.`;
const FUTURE_DAY_MESSAGE = 'Não dá para registrar um hábito em dia futuro.';
const FUTURE_READ_DAY_MESSAGE = 'Não dá para consultar os hábitos de um dia futuro.';
const BEFORE_START_MESSAGE = 'O dia é anterior ao início do hábito.';
const AFTER_ARCHIVE_MESSAGE = 'O hábito foi arquivado antes desse dia.';
const START_BEFORE_FLOOR_MESSAGE = `O início do hábito não pode ser anterior a ${MIN_START_DAY}.`;
const CHECK_VALUE_MESSAGE = 'Hábito de caixa só aceita 0 (não feito) ou 1 (feito).';
const TOO_LONG_TITLE_MESSAGE = `O título vai até ${String(LIMITS.habitTitle)} caracteres.`;
const TOO_LONG_UNIT_MESSAGE = `A unidade vai até ${String(LIMITS.unit)} caracteres.`;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const LIFE_AREA_MISSING_MESSAGE = 'Área da vida não encontrada.';

/** Tipos de entidade da reordenação: a ordem inteira, não um hábito (como em `life_areas`). */
export const HABIT_ORDER_TYPE = 'habit_order';

/* ------------------------------------------------------------------------------------------------
 * Helpers de coluna e de contrato
 * ---------------------------------------------------------------------------------------------- */

/**
 * `days_of_week` (`1,2,3`) como lista de inteiros. Valor corrompido é ignorado em vez de
 * derrubar a leitura: o hábito continua abrindo, só perde o dia estranho.
 */
function parseDaysOfWeek(value: string): number[] {
  const days = new Set<number>();
  for (const token of value.split(',')) {
    if (/^[0-6]$/.test(token)) {
      days.add(Number(token));
    }
  }
  return [...days].sort((left, right) => left - right);
}

function storedDaysOfWeek(row: HabitRow): number[] | null {
  if (row.daysOfWeek === null) {
    return null;
  }
  const days = parseDaysOfWeek(row.daysOfWeek);
  // Lista vazia não é um estado válido do contrato; vale nulo, como "não se aplica".
  return days.length === 0 ? null : days;
}

/** Linha do banco como o contrato devolve. O provedor da agenda usa o mesmo mapeador. */
export function toHabit(row: HabitRow): Habit {
  return {
    id: row.id,
    title: row.title,
    icon: row.icon,
    lifeAreaId: row.lifeAreaId,
    kind: row.kind,
    target: row.target,
    unit: row.unit,
    step: row.step,
    frequency: row.frequency,
    daysOfWeek: storedDaysOfWeek(row),
    timesPerWeek: row.timesPerWeek,
    reminderTime: row.reminderTime,
    startDay: row.startDay,
    archivedAt: row.archivedAt,
    pageId: row.pageId,
    position: row.position,
    revision: row.revision,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/* ------------------------------------------------------------------------------------------------
 * Leitura de linhas
 * ---------------------------------------------------------------------------------------------- */

function findHabit(db: CupulaDatabase, userId: string, id: string): HabitRow {
  const row = db
    .select()
    .from(habits)
    .where(and(scoped(habits, userId), eq(habits.id, id)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(MISSING_MESSAGE);
  }
  return row;
}

function liveHabitsInOrder(db: CupulaDatabase, userId: string): HabitRow[] {
  return db
    .select()
    .from(habits)
    .where(scoped(habits, userId))
    .orderBy(asc(habits.position), asc(habits.id))
    .limit(LIMITS.habits)
    .all();
}

function countLive(db: CupulaDatabase, userId: string, onlyActive: boolean): number {
  const row = db
    .select({ n: sql<number>`count(*)` })
    .from(habits)
    .where(and(scoped(habits, userId), onlyActive ? isNull(habits.archivedAt) : undefined))
    .get();
  return row?.n ?? 0;
}

/** Linha de log do dia, viva **ou** excluída logicamente: a exclusão é restaurada, não duplicada. */
function logRowsOfDay(
  db: CupulaDatabase,
  userId: string,
  habitId: string,
  day: string,
): HabitLogRow[] {
  return db
    .select()
    .from(habitLogs)
    .where(
      and(eq(habitLogs.userId, userId), eq(habitLogs.habitId, habitId), eq(habitLogs.day, day)),
    )
    .orderBy(asc(habitLogs.createdAt), asc(habitLogs.id))
    .all();
}

/** A linha viva do dia, se houver; a exclusão lógica fica para o caminho de restauração. */
function liveLogOfDay(rows: readonly HabitLogRow[]): HabitLogRow | undefined {
  return rows.find((row) => row.deletedAt === null);
}

function deletedLogOfDay(rows: readonly HabitLogRow[]): HabitLogRow | undefined {
  return rows.filter((row) => row.deletedAt !== null).at(-1);
}

/** Valores de `habit_logs` por `(hábito, dia)`, em **uma** consulta (6.4). */
function logValues(
  db: CupulaDatabase,
  userId: string,
  habitIds: readonly string[],
  from: string,
  to: string,
): Map<string, number> {
  const result = new Map<string, number>();
  if (habitIds.length === 0) {
    return result;
  }
  const rows = db
    .select({ habitId: habitLogs.habitId, day: habitLogs.day, value: habitLogs.value })
    .from(habitLogs)
    .where(
      and(
        scoped(habitLogs, userId),
        inArray(habitLogs.habitId, [...habitIds]),
        gte(habitLogs.day, from),
        lte(habitLogs.day, to),
      ),
    )
    .all();
  for (const row of rows) {
    result.set(`${row.habitId}|${row.day}`, row.value);
  }
  return result;
}

function valueOn(values: ReadonlyMap<string, number>, habitId: string, day: string): number {
  return values.get(`${habitId}|${day}`) ?? 0;
}

/* ------------------------------------------------------------------------------------------------
 * Hoje, semana e validações de dia
 * ---------------------------------------------------------------------------------------------- */

function todayOf(db: CupulaDatabase, userId: string, now: number): string {
  return formatDay(now, userTimeZone(db, userId));
}

function weekStartsOnOf(core: Core, userId: string): number {
  return cachedSettings(core, userId).calendar.weekStartsOn;
}

/**
 * Fuso e semana do usuário numa leitura só (SEG-4-07): o cache de preferências já guarda os
 * dois, e `readSettings` preenche o fuso a partir de `users.timezone` (3.6). Assim a
 * consulta do dia não paga uma ida ao banco só para saber o fuso.
 */
interface UserCalendar {
  readonly timeZone: string;
  readonly weekStartsOn: number;
}

function calendarOf(core: Core, userId: string): UserCalendar {
  const calendar = cachedSettings(core, userId).calendar;
  return {
    timeZone: calendar.timeZone ?? DEFAULT_TIME_ZONE,
    weekStartsOn: calendar.weekStartsOn,
  };
}

/**
 * Progresso da semana corrente (2.5 e 5.1): dias cumpridos e a meta da semana.
 *
 * `daily`/`weekdays` contam dias **agendados** dentro da semana (fora de `start_day` e
 * depois do arquivamento não entram); `weekly` usa `times_per_week` como meta. A semana é a
 * do dia pedido, mesmo que ele seja passado. Semana sem dia agendado (hábito arquivado antes
 * dela) devolve meta 1, o piso do contrato.
 */
function weekProgressOf(
  habit: Habit,
  day: string,
  valueOf: (day: string) => number,
  weekStartsOn: number,
  timeZone: string,
): HabitWeekProgress {
  const week = weekOf(day, weekStartsOn);
  if (habit.frequency === 'weekly') {
    const target = habit.timesPerWeek ?? 7;
    let done = 0;
    for (let cursor = week.from; cursor <= week.to; cursor = addDays(cursor, 1)) {
      if (isScheduled(habit, cursor, timeZone) && isDone(habit, valueOf(cursor))) {
        done += 1;
      }
    }
    return { target, done: Math.min(done, 7) };
  }

  let target = 0;
  let done = 0;
  for (let cursor = week.from; cursor <= week.to; cursor = addDays(cursor, 1)) {
    if (!isScheduled(habit, cursor, timeZone)) {
      continue;
    }
    target += 1;
    if (isDone(habit, valueOf(cursor))) {
      done += 1;
    }
  }
  return { target: Math.max(1, target), done };
}

/**
 * Dia de início aceitável (SEG-4-01): existe no calendário e não antecede `MIN_START_DAY`.
 * Sem o piso, `0100-01-01` faria a sequência, o recorde e a métrica `days` das metas
 * varrerem ~700 mil dias por chamada — quase um segundo no thread único.
 */
function assertStartDay(startDay: string): void {
  parseDay(startDay);
  if (startDay < MIN_START_DAY) {
    throw new ValidationError(START_BEFORE_FLOOR_MESSAGE);
  }
}

/**
 * Dia aceitável para registrar (4.2): existe no calendário, não é futuro no fuso do usuário,
 * não antecede `start_day` e, em hábito arquivado, não passa do dia do arquivamento (2.4).
 */
function assertLoggableDay(habit: Habit, day: string, today: string, timeZone: string): void {
  parseDay(day);
  if (day > today) {
    throw new ValidationError(FUTURE_DAY_MESSAGE);
  }
  if (day < habit.startDay) {
    throw new ValidationError(BEFORE_START_MESSAGE);
  }
  const archived = archivedDay(habit, timeZone);
  if (archived !== null && day > archived) {
    throw new ValidationError(AFTER_ARCHIVE_MESSAGE);
  }
}

/* ------------------------------------------------------------------------------------------------
 * Revisão otimista e referências (2.8 e 6.2)
 * ---------------------------------------------------------------------------------------------- */

function assertRevision(row: HabitRow, baseRevision: number): void {
  if (row.revision !== baseRevision) {
    throw new ConflictError(CONFLICT_MESSAGE, {
      currentRevision: row.revision,
      updatedAt: row.updatedAt,
    });
  }
}

/** Área da vida do **mesmo** usuário; de outro usuário ou apagada é 404 (6.2). */
function assertLifeArea(db: CupulaDatabase, userId: string, id: string | null): void {
  if (id === null) {
    return;
  }
  const row = db
    .select({ id: lifeAreas.id })
    .from(lifeAreas)
    .where(and(scoped(lifeAreas, userId), eq(lifeAreas.id, id)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(LIFE_AREA_MISSING_MESSAGE);
  }
}

function assertBelowHabitLimits(db: CupulaDatabase, userId: string): void {
  if (countLive(db, userId, false) >= LIMITS.habits) {
    throw new ConflictError(TOO_MANY_HABITS_MESSAGE);
  }
  if (countLive(db, userId, true) >= LIMITS.activeHabits) {
    throw new ConflictError(TOO_MANY_ACTIVE_HABITS_MESSAGE);
  }
}

/* ------------------------------------------------------------------------------------------------
 * Estado normalizado e regras cruzadas (2.3, 2.4, 3.1 e 6.1)
 * ---------------------------------------------------------------------------------------------- */

/** Estado final do hábito: o que a criação monta e o que a edição mescla com o gravado. */
interface HabitState {
  readonly kind: HabitKind;
  readonly target: number | null;
  readonly unit: string | null;
  readonly step: number | null;
  readonly frequency: HabitFrequency;
  readonly daysOfWeek: readonly number[] | null;
  readonly timesPerWeek: number | null;
}

function assertNumber(value: number, message: string): void {
  if (!Number.isFinite(value)) {
    throw new ValidationError(message);
  }
}

function normalizeDaysOfWeek(days: readonly number[]): number[] {
  const unique = new Set<number>();
  for (const day of days) {
    if (!Number.isInteger(day) || day < 0 || day > 6) {
      throw new ValidationError('Dia da semana inválido.');
    }
    unique.add(day);
  }
  if (unique.size === 0) {
    throw new ValidationError('Escolha ao menos um dia da semana.');
  }
  return [...unique].sort((left, right) => left - right);
}

/**
 * Confere o estado inteiro e devolve o que vai para as colunas. A coerência entre `kind`,
 * `target`, `step` e `frequency` é do serviço porque ele é o único que vê o hábito gravado
 * junto do patch (o contrato só confere o que veio, 2.4).
 */
function normalizeState(state: HabitState): HabitState {
  if (state.kind === 'check') {
    if (state.target !== null || state.unit !== null || state.step !== null) {
      throw new ValidationError('Hábito de caixa não tem meta, unidade nem incremento.');
    }
    if (state.frequency === 'weekdays' && (state.daysOfWeek ?? []).length === 0) {
      throw new ValidationError('Escolha ao menos um dia da semana.');
    }
    return { ...state, target: null, unit: null, step: null };
  }

  const target = state.target;
  if (target === null) {
    throw new ValidationError('Hábito de quantidade exige a meta do dia.');
  }
  assertNumber(target, 'Meta inválida.');
  if (target <= 0 || target > LIMITS.habitValue) {
    throw new ValidationError('A meta precisa ser maior que zero e ter no máximo 1 000 000.');
  }
  const step = state.step ?? target;
  assertNumber(step, 'Incremento inválido.');
  if (step <= 0 || step > target * 10) {
    throw new ValidationError('O incremento precisa ser maior que zero e caber em dez toques.');
  }
  if (state.unit !== null && state.unit.length > LIMITS.unit) {
    throw new ValidationError(TOO_LONG_UNIT_MESSAGE);
  }
  return { ...state, target, step };
}

/** Aplica as regras da frequência: só o campo dela fica preenchido, os outros dois ficam nulos. */
function stateOf(params: {
  readonly kind: HabitKind;
  readonly target: number | null;
  readonly unit: string | null;
  readonly step: number | null;
  readonly frequency: HabitFrequency;
  readonly daysOfWeek: readonly number[] | null;
  readonly timesPerWeek: number | null;
}): HabitState {
  let daysOfWeek: readonly number[] | null = null;
  let timesPerWeek: number | null = null;
  if (params.frequency === 'weekdays') {
    if (params.daysOfWeek === null) {
      throw new ValidationError('Escolha ao menos um dia da semana.');
    }
    daysOfWeek = normalizeDaysOfWeek(params.daysOfWeek);
  } else if (params.frequency === 'weekly') {
    if (params.timesPerWeek === null || !Number.isInteger(params.timesPerWeek)) {
      throw new ValidationError('Informe quantas vezes por semana.');
    }
    if (params.timesPerWeek < 1 || params.timesPerWeek > 7) {
      throw new ValidationError('Vezes por semana vai de 1 a 7.');
    }
    timesPerWeek = params.timesPerWeek;
  }
  return normalizeState({
    kind: params.kind,
    target: params.target,
    unit: params.unit,
    step: params.step,
    frequency: params.frequency,
    daysOfWeek,
    timesPerWeek,
  });
}

function assertTitle(title: string): void {
  if (title.trim().length === 0) {
    throw new ValidationError('O hábito precisa de um título.');
  }
  if (title.length > LIMITS.habitTitle) {
    throw new ValidationError(TOO_LONG_TITLE_MESSAGE);
  }
}

function assertIcon(icon: string | null): void {
  if (icon !== null && icon.length > LIMITS.iconName) {
    throw new ValidationError('Ícone inválido.');
  }
}

function assertReminderTime(time: string | null): void {
  if (time !== null && !TIME_PATTERN.test(time)) {
    throw new ValidationError('Horário do lembrete inválido.');
  }
}

/* ------------------------------------------------------------------------------------------------
 * Reordenação (desfazer da ordem inteira, como em `life_areas`)
 * ---------------------------------------------------------------------------------------------- */

function liveHabitIdsInOrder(db: CupulaDatabase, userId: string): string[] {
  return liveHabitsInOrder(db, userId).map((row) => row.id);
}

function readIds(snapshot: JsonObject): string[] {
  const { ids } = snapshot;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
    throw new ValidationError('Retrato da ordem dos hábitos inválido.');
  }
  return ids.filter((id) => typeof id === 'string');
}

/** Grava `position = índice` nos hábitos cuja posição mudou. */
function applyOrder(db: CupulaDatabase, userId: string, ids: readonly string[], now: number): void {
  const positions = new Map(liveHabitsInOrder(db, userId).map((row) => [row.id, row.position]));
  ids.forEach((id, position) => {
    if (positions.get(id) !== position) {
      db.update(habits)
        .set({ position, ...touch(now) })
        .where(and(scoped(habits, userId), eq(habits.id, id)))
        .run();
    }
  });
}

/**
 * Desfazer da reordenação: o retrato é a lista de ids dos hábitos vivos na ordem da tela.
 * Como no desfazer das áreas da vida, hábito criado, excluído ou movido depois faz o
 * desfazer recusar em vez de embaralhar a ordem.
 */
export const habitOrderUndo: UndoHandler = {
  type: HABIT_ORDER_TYPE,
  snapshot(db, userId) {
    return { ids: liveHabitIdsInOrder(db, userId) };
  },
  restore(db, userId, _entityId, snapshot, now) {
    applyOrder(db, userId, readIds(snapshot), now);
  },
};

/* ------------------------------------------------------------------------------------------------
 * Serviço
 * ---------------------------------------------------------------------------------------------- */

export interface HabitsService {
  /** `GET /habits`: lista curta na ordem da tela; arquivados só quando pedidos (5.1). */
  list(ctx: Ctx, query?: HabitListQuery): HabitList;
  get(ctx: Ctx, id: string): HabitDetail;
  create(ctx: Ctx, input: HabitCreateInput): HabitDetail;
  /** Edição com revisão otimista: `baseRevision` divergente responde 409 (2.8). */
  update(ctx: Ctx, id: string, input: HabitUpdateInput): HabitDetail;
  archive(ctx: Ctx, id: string): HabitDetail;
  unarchive(ctx: Ctx, id: string): HabitDetail;
  /** Exclusão lógica. O histórico fica para o desfazer; os lembretes pendentes saem. */
  remove(ctx: Ctx, id: string): void;
  /** `PUT /habits/order`: a ordem final dos hábitos vivos, numa transação só. */
  reorder(ctx: Ctx, ids: readonly string[]): HabitList;
  /** `GET /habits/today`: hábitos agendados no dia com valor, meta, cumprido e a semana. */
  today(ctx: Ctx, day?: string): HabitToday;
  /** `PUT /habits/:id/logs/:day`: valor absoluto do dia; 0 apaga a linha (2.3). */
  setLog(ctx: Ctx, id: string, day: string, value: number): HabitLogResult;
  /** `POST /habits/:id/logs/:day/increment`: soma no banco, resultado nunca abaixo de 0. */
  incrementLog(ctx: Ctx, id: string, day: string, delta: number): HabitLogResult;
  /** `DELETE /habits/:id/logs/:day`: zera o dia, como `setLog` com 0. */
  clearLog(ctx: Ctx, id: string, day: string): HabitLogResult;
  /** `GET /habits/:id/stats`: calor, sequências, taxas de semana/mês/ano, série e comparação. */
  stats(ctx: Ctx, id: string, query: HabitStatsQuery): HabitStats;
}

/**
 * Serviço de hábitos. A leitura da estatística é limitada à janela pedida mais o calor de 12
 * meses (que sempre acompanha a resposta) e, quando existe, o período anterior de comparação
 * — nunca mais que isso (6.3, 6.4 e SEG-4-08). O recorde completo pode custar uma segunda
 * consulta curta, só com os dias cumpridos (2.5 e REV-4-19).
 */
export function createHabitsService(core: Core): HabitsService {
  const { db } = core;
  const reminders = createRemindersService(core);

  function detailOf(userId: string, id: string): HabitDetail {
    return toHabit(findHabit(db, userId, id));
  }

  /**
   * Cancela o lembrete **daquele dia** quando o hábito fica cumprido antes do horário (I3 e
   * 2.9). Lembrete já vencido (ou disparado) fica como está; o horizonte não recria o que
   * deixou de caber. Desfazer o registro não o traz de volta na hora: a rodada seguinte do
   * horizonte recria, se o horário ainda estiver no futuro.
   */
  function cancelDayReminder(ctx: Ctx, habitId: string, day: string, timeZone: string): void {
    const now = ctx.now();
    const pending = reminders.list(ctx, {
      limit: LIMITS.habits,
      entityType: 'habit',
      entityId: habitId,
      status: 'pending',
      source: 'habit',
    }).items;
    for (const item of pending) {
      const at = item.occurrenceAt;
      // Já vencido (ou já disparado) fica como está: o aviso não foi perdido, foi entregue.
      if (at === null || at === undefined || at <= now) {
        continue;
      }
      if (formatDay(at, timeZone) !== day) {
        continue;
      }
      reminders.discardPending(ctx, item.id);
    }
  }

  /** Estado do dia depois da escrita, com a semana recalculada na leitura (sem denormalizar). */
  function logResult(ctx: Ctx, habitRow: HabitRow, day: string, value: number): HabitLogResult {
    const timeZone = userTimeZone(db, ctx.userId);
    const weekStartsOn = weekStartsOnOf(core, ctx.userId);
    const habit = toHabit(habitRow);
    const week = weekOf(day, weekStartsOn);
    const values = logValues(db, ctx.userId, [habit.id], week.from, week.to);
    return {
      habitId: habit.id,
      day,
      value,
      target: habit.target,
      done: isDone(habit, value),
      week: weekProgressOf(
        habit,
        day,
        (cursor) => valueOn(values, habit.id, cursor),
        weekStartsOn,
        timeZone,
      ),
    };
  }

  /** Define o valor absoluto do dia: 0 apaga a linha; 0 < valor restaura ou atualiza. */
  function writeAbsolute(ctx: Ctx, habit: HabitRow, day: string, value: number): void {
    const rows = logRowsOfDay(db, ctx.userId, habit.id, day);
    const live = liveLogOfDay(rows);
    if (value === 0) {
      if (live === undefined) {
        return;
      }
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: 'habit_log',
          entityId: live.id,
          summary: 'Registro do hábito apagado',
        },
        () => {
          db.update(habitLogs)
            .set(softDelete(ctx.now()))
            .where(and(eq(habitLogs.userId, ctx.userId), eq(habitLogs.id, live.id)))
            .run();
        },
      );
      return;
    }

    if (live !== undefined) {
      if (live.value === value) {
        return;
      }
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'habit_log',
          entityId: live.id,
          summary: 'Registro do hábito alterado',
        },
        () => {
          db.update(habitLogs)
            .set({ value, ...touch(ctx.now()) })
            .where(and(eq(habitLogs.userId, ctx.userId), eq(habitLogs.id, live.id)))
            .run();
        },
      );
      return;
    }

    // Linha apagada volta em vez de duplicar: o índice único é parcial (só as vivas).
    const deleted = deletedLogOfDay(rows);
    if (deleted !== undefined) {
      core.mutate(
        ctx,
        {
          action: 'restore',
          entityType: 'habit_log',
          entityId: deleted.id,
          summary: 'Registro do hábito definido',
        },
        () => {
          db.update(habitLogs)
            .set({ value, ...restoreRow(ctx.now()) })
            .where(and(eq(habitLogs.userId, ctx.userId), eq(habitLogs.id, deleted.id)))
            .run();
        },
      );
      return;
    }

    const logId = newId();
    const now = ctx.now();
    core.mutate(
      ctx,
      {
        action: 'create',
        entityType: 'habit_log',
        entityId: logId,
        summary: 'Registro do hábito criado',
      },
      () => {
        db.insert(habitLogs)
          .values({
            id: logId,
            userId: ctx.userId,
            createdAt: now,
            updatedAt: now,
            habitId: habit.id,
            day,
            value,
          })
          .run();
      },
    );
  }

  /**
   * Soma `delta` no valor do dia **no banco** (2.3): a linha é atualizada com
   * `value = value + delta`, então dois toques simultâneos somam os dois. O resultado abaixo
   * de zero vira 0 e o teto de valor do contrato é respeitado.
   *
   * Em hábito de caixa a soma não faz sentido (2.3 diz 0 ou 1, REV-4-09): o incremento é um
   * interruptor — passo positivo marca o dia (1), negativo desmarca (0) e zero não escreve.
   * É a regra mais simples que mantém o dia sempre em [0, 1].
   */
  function addToDay(ctx: Ctx, habit: HabitRow, day: string, delta: number): number {
    const rows = logRowsOfDay(db, ctx.userId, habit.id, day);
    const live = liveLogOfDay(rows);
    const switchValue = habit.kind === 'check' ? (delta > 0 ? 1 : delta < 0 ? 0 : null) : null;
    if (live === undefined) {
      const value = switchValue ?? clampValue(delta);
      if (value === 0) {
        return 0;
      }
      const deleted = deletedLogOfDay(rows);
      if (deleted !== undefined) {
        core.mutate(
          ctx,
          {
            action: 'restore',
            entityType: 'habit_log',
            entityId: deleted.id,
            summary: 'Registro do hábito restaurado',
          },
          () => {
            db.update(habitLogs)
              .set({ value, ...restoreRow(ctx.now()) })
              .where(and(eq(habitLogs.userId, ctx.userId), eq(habitLogs.id, deleted.id)))
              .run();
          },
        );
        return value;
      }
      const logId = newId();
      const now = ctx.now();
      core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'habit_log',
          entityId: logId,
          summary: 'Registro do hábito criado',
        },
        () => {
          db.insert(habitLogs)
            .values({
              id: logId,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              habitId: habit.id,
              day,
              value,
            })
            .run();
        },
      );
      return value;
    }

    // Incremento zero num caixa vivo não muda o dia nem grava atividade.
    if (switchValue === null && habit.kind === 'check') {
      return live.value;
    }

    // A conta é do SQLite: o serviço nunca lê o valor para depois gravar (2.3).
    let result = 0;
    core.mutate(
      ctx,
      {
        action: 'update',
        entityType: 'habit_log',
        entityId: live.id,
        summary: 'Registro do hábito incrementado',
      },
      () => {
        const value =
          switchValue === null
            ? sql<number>`round(min(${LIMITS.habitValue}, max(0, ${habitLogs.value} + ${delta})), 3)`
            : switchValue;
        db.update(habitLogs)
          .set({ value, ...touch(ctx.now()) })
          .where(and(eq(habitLogs.userId, ctx.userId), eq(habitLogs.id, live.id)))
          .run();
        const after = db
          .select({ value: habitLogs.value })
          .from(habitLogs)
          .where(and(eq(habitLogs.userId, ctx.userId), eq(habitLogs.id, live.id)))
          .get();
        result = after?.value ?? 0;
        // Chegar em zero é "sem linha": a linha viva sai, como no `setLog` com 0 (2.3).
        if (result === 0) {
          db.update(habitLogs)
            .set(softDelete(ctx.now()))
            .where(and(eq(habitLogs.userId, ctx.userId), eq(habitLogs.id, live.id)))
            .run();
        }
      },
    );
    return result;
  }

  return {
    list(ctx, query) {
      const includeArchived = query?.archived ?? false;
      const rows = liveHabitsInOrder(db, ctx.userId).filter(
        (row) => includeArchived || row.archivedAt === null,
      );
      return { items: rows.map(toHabit) };
    },

    get(ctx, id) {
      return detailOf(ctx.userId, id);
    },

    create(ctx, input) {
      const id = newId();
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'habit', entityId: id, summary: 'Hábito criado' },
        () => {
          // Tetos de 6.3 conferidos dentro da transação: dois cliques não passam do limite.
          assertBelowHabitLimits(db, ctx.userId);
          assertTitle(input.title);
          assertIcon(input.icon ?? null);
          assertReminderTime(input.reminderTime ?? null);
          assertLifeArea(db, ctx.userId, input.lifeAreaId ?? null);
          if (input.pageId !== undefined && input.pageId !== null) {
            findLive(db, ctx.userId, input.pageId);
          }

          const today = todayOf(db, ctx.userId, ctx.now());
          const startDay = input.startDay ?? today;
          assertStartDay(startDay);
          if (startDay > today) {
            throw new ValidationError('O início do hábito não pode ser no futuro.');
          }

          const state = stateOf({
            kind: input.kind,
            target: input.target ?? null,
            unit: input.unit ?? null,
            step: input.step ?? null,
            frequency: input.frequency,
            daysOfWeek: input.daysOfWeek ?? null,
            timesPerWeek: input.timesPerWeek ?? null,
          });

          const last = db
            .select({ value: max(habits.position) })
            .from(habits)
            .where(scoped(habits, ctx.userId))
            .get();
          const position = input.position ?? (last?.value ?? -1) + 1;
          const now = ctx.now();

          db.insert(habits)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              title: input.title,
              icon: input.icon ?? null,
              lifeAreaId: input.lifeAreaId ?? null,
              kind: state.kind,
              target: state.target,
              unit: state.unit,
              step: state.step,
              frequency: state.frequency,
              daysOfWeek: state.daysOfWeek === null ? null : state.daysOfWeek.join(','),
              timesPerWeek: state.timesPerWeek,
              reminderTime: input.reminderTime ?? null,
              startDay,
              pageId: input.pageId ?? null,
              position,
              revision: 1,
            })
            .run();
          return detailOf(ctx.userId, id);
        },
      );
    },

    update(ctx, id, input) {
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'habit', entityId: id, summary: 'Hábito alterado' },
        () => {
          const row = findHabit(db, ctx.userId, id);
          // A revisão é conferida antes de qualquer `set`: divergência não grava nada (2.8).
          assertRevision(row, input.baseRevision);
          if (input.title !== undefined) {
            assertTitle(input.title);
          }
          if (input.icon !== undefined) {
            assertIcon(input.icon);
          }
          if (input.reminderTime !== undefined) {
            assertReminderTime(input.reminderTime);
          }
          if (input.lifeAreaId !== undefined) {
            assertLifeArea(db, ctx.userId, input.lifeAreaId);
          }
          if (input.pageId !== undefined && input.pageId !== null) {
            findLive(db, ctx.userId, input.pageId);
          }

          const today = todayOf(db, ctx.userId, ctx.now());
          const startDay = input.startDay ?? row.startDay;
          assertStartDay(startDay);
          if (startDay > today) {
            throw new ValidationError('O início do hábito não pode ser no futuro.');
          }

          const kind = input.kind ?? row.kind;
          const frequency = input.frequency ?? row.frequency;
          // Trocar a frequência zera o campo da anterior; sem troca, o patch decide.
          const daysSource =
            input.daysOfWeek !== undefined
              ? input.daysOfWeek
              : input.frequency !== undefined
                ? null
                : storedDaysOfWeek(row);
          const timesSource =
            input.timesPerWeek !== undefined
              ? input.timesPerWeek
              : input.frequency !== undefined
                ? null
                : row.timesPerWeek;
          const state = stateOf({
            kind,
            // `null` explícito em quantidade é recusado, não silenciosamente ignorado.
            target:
              kind === 'check' ? null : input.target === undefined ? row.target : input.target,
            unit: kind === 'check' ? null : input.unit !== undefined ? input.unit : row.unit,
            step: kind === 'check' ? null : input.step !== undefined ? input.step : row.step,
            frequency,
            daysOfWeek: daysSource,
            timesPerWeek: timesSource,
          });

          db.update(habits)
            .set({
              ...(input.title === undefined ? {} : { title: input.title }),
              ...(input.icon === undefined ? {} : { icon: input.icon }),
              ...(input.lifeAreaId === undefined ? {} : { lifeAreaId: input.lifeAreaId }),
              kind: state.kind,
              target: state.target,
              unit: state.unit,
              step: state.step,
              frequency: state.frequency,
              daysOfWeek: state.daysOfWeek === null ? null : state.daysOfWeek.join(','),
              timesPerWeek: state.timesPerWeek,
              ...(input.reminderTime === undefined ? {} : { reminderTime: input.reminderTime }),
              startDay,
              ...(input.pageId === undefined ? {} : { pageId: input.pageId }),
              ...(input.position === undefined ? {} : { position: input.position }),
              revision: row.revision + 1,
              ...touch(ctx.now()),
            })
            .where(and(eq(habits.userId, ctx.userId), eq(habits.id, id)))
            .run();
          return detailOf(ctx.userId, id);
        },
      );
    },

    archive(ctx, id) {
      const row = findHabit(db, ctx.userId, id);
      if (row.archivedAt !== null) {
        return toHabit(row);
      }
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'habit', entityId: id, summary: 'Hábito arquivado' },
        () => {
          const now = ctx.now();
          db.update(habits)
            .set({ archivedAt: now, revision: row.revision + 1, ...touch(now) })
            .where(and(eq(habits.userId, ctx.userId), eq(habits.id, id)))
            .run();
          // Só os dias **depois** do arquivamento deixam de ser agendados; o lembrete de hoje
          // continua valendo. O horizonte recolhe o resto na próxima rodada (2.9).
          return detailOf(ctx.userId, id);
        },
      );
    },

    unarchive(ctx, id) {
      const row = findHabit(db, ctx.userId, id);
      if (row.archivedAt === null) {
        return toHabit(row);
      }
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'habit',
          entityId: id,
          summary: 'Hábito desarquivado',
        },
        () => {
          if (countLive(db, ctx.userId, true) >= LIMITS.activeHabits) {
            throw new ConflictError(TOO_MANY_ACTIVE_HABITS_MESSAGE);
          }
          const now = ctx.now();
          db.update(habits)
            .set({ archivedAt: null, revision: row.revision + 1, ...touch(now) })
            .where(and(eq(habits.userId, ctx.userId), eq(habits.id, id)))
            .run();
          return detailOf(ctx.userId, id);
        },
      );
    },

    remove(ctx, id) {
      core.mutate(
        ctx,
        { action: 'delete', entityType: 'habit', entityId: id, summary: 'Hábito excluído' },
        () => {
          findHabit(db, ctx.userId, id);
          db.update(habits)
            .set(softDelete(ctx.now()))
            .where(and(eq(habits.userId, ctx.userId), eq(habits.id, id)))
            .run();
          // Item apagado não avisa mais: as pendentes futuras saem na mesma transação.
          reminders.clearPendingForItem(ctx, 'habit', id);
        },
      );
    },

    reorder(ctx, input) {
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: HABIT_ORDER_TYPE,
          entityId: ctx.userId,
          summary: 'Hábitos reordenados',
          snapshot: () => habitOrderUndo.snapshot(db, ctx.userId, ctx.userId),
        },
        () => {
          const live = liveHabitIdsInOrder(db, ctx.userId);
          const liveSet = new Set(live);
          const given = new Set(input);
          if (given.size !== input.length) {
            throw new ValidationError('A lista tem hábitos repetidos.');
          }
          // Id que não é hábito vivo do usuário: 404, como toda referência alheia (6.2).
          for (const id of input) {
            if (!liveSet.has(id)) {
              throw new NotFoundError(MISSING_MESSAGE);
            }
          }
          // A ordem pedida vai para a frente; o que não veio (arquivados, por exemplo) fica
          // depois, na ordem relativa que já tinha.
          const ordered = [...input, ...live.filter((id) => !given.has(id))];
          applyOrder(db, ctx.userId, ordered, ctx.now());
          return { items: liveHabitsInOrder(db, ctx.userId).map(toHabit) };
        },
      );
    },

    today(ctx, day) {
      // Fuso e semana saem do cache de preferências, sem consulta extra (SEG-4-07).
      const calendar = calendarOf(core, ctx.userId);
      const timeZone = calendar.timeZone;
      const today = formatDay(ctx.now(), timeZone);
      const target = day ?? today;
      parseDay(target);
      // Leitura também recusa dia futuro, como a escrita (SEG-4-05 e 4.2).
      if (target > today) {
        throw new ValidationError(FUTURE_READ_DAY_MESSAGE);
      }
      const weekStartsOn = calendar.weekStartsOn;

      // 6.4: no máximo três consultas — hábitos, logs do dia e logs da semana.
      const rows = liveHabitsInOrder(db, ctx.userId);
      const scheduled = rows.filter((row) => isScheduled(toHabit(row), target, timeZone));
      if (scheduled.length === 0) {
        return { day: target, items: [] };
      }
      const ids = scheduled.map((row) => row.id);
      const week = weekOf(target, weekStartsOn);
      const dayValues = logValues(db, ctx.userId, ids, target, target);
      const weekValues = logValues(db, ctx.userId, ids, week.from, week.to);

      const items: HabitTodayItem[] = scheduled.map((row) => {
        const habit = toHabit(row);
        const value = valueOn(dayValues, habit.id, target);
        return {
          habitId: habit.id,
          title: habit.title,
          icon: habit.icon,
          lifeAreaId: habit.lifeAreaId,
          kind: habit.kind,
          unit: habit.unit,
          step: habit.step,
          frequency: habit.frequency,
          day: target,
          value,
          target: habit.target,
          done: isDone(habit, value),
          week: weekProgressOf(
            habit,
            target,
            (cursor) => valueOn(weekValues, habit.id, cursor),
            weekStartsOn,
            timeZone,
          ),
          position: habit.position,
          revision: habit.revision,
        };
      });
      return { day: target, items };
    },

    setLog(ctx, id, day, value) {
      const row = findHabit(db, ctx.userId, id);
      const timeZone = userTimeZone(db, ctx.userId);
      const today = formatDay(ctx.now(), timeZone);
      assertLoggableDay(toHabit(row), day, today, timeZone);
      assertNumber(value, 'Valor inválido.');
      if (value < 0 || value > LIMITS.habitValue) {
        throw new ValidationError('O valor do dia vai de 0 a 1 000 000.');
      }
      // Caixa é 0 ou 1 (2.3 e REV-4-09). O contrato genérico não conhece o tipo do hábito,
      // então o serviço é a defesa que vale para rota, importação e cliente.
      if (row.kind === 'check' && value !== 0 && value !== 1) {
        throw new ValidationError(CHECK_VALUE_MESSAGE);
      }

      writeAbsolute(ctx, row, day, value);
      const habit = toHabit(row);
      if (isDone(habit, value)) {
        cancelDayReminder(ctx, row.id, day, timeZone);
      }
      return logResult(ctx, findHabit(db, ctx.userId, id), day, value);
    },

    incrementLog(ctx, id, day, delta) {
      const row = findHabit(db, ctx.userId, id);
      const timeZone = userTimeZone(db, ctx.userId);
      const today = formatDay(ctx.now(), timeZone);
      assertLoggableDay(toHabit(row), day, today, timeZone);
      assertNumber(delta, 'Incremento inválido.');
      if (Math.abs(delta) > LIMITS.habitValue) {
        throw new ValidationError('O incremento passa do limite do valor do dia.');
      }

      const value = addToDay(ctx, row, day, delta);
      const habit = toHabit(row);
      if (isDone(habit, value)) {
        cancelDayReminder(ctx, row.id, day, timeZone);
      }
      return logResult(ctx, findHabit(db, ctx.userId, id), day, value);
    },

    clearLog(ctx, id, day) {
      const row = findHabit(db, ctx.userId, id);
      const timeZone = userTimeZone(db, ctx.userId);
      const today = formatDay(ctx.now(), timeZone);
      assertLoggableDay(toHabit(row), day, today, timeZone);
      writeAbsolute(ctx, row, day, 0);
      return logResult(ctx, findHabit(db, ctx.userId, id), day, 0);
    },

    stats(ctx, id, query) {
      const row = findHabit(db, ctx.userId, id);
      const habit = toHabit(row);
      // Fuso e semana pelo cache de preferências (SEG-4-07), sem consulta de fuso extra.
      const calendar = calendarOf(core, ctx.userId);
      const timeZone = calendar.timeZone;
      const weekStartsOn = calendar.weekStartsOn;
      const today = formatDay(ctx.now(), timeZone);

      const span = daysBetween(query.from, query.to);
      if (span < 0) {
        throw new ValidationError('O fim da janela precisa ser no mesmo dia do início ou depois.');
      }
      if (span > LIMITS.habitStatsWindowDays) {
        throw new ValidationError(
          `A janela de estatística passa de ${String(LIMITS.habitStatsWindowDays)} dias.`,
        );
      }

      // O calor é sempre 12 meses, terminando no fim da janela (ou em hoje, se ele é futuro).
      const windowTo = query.to < today ? query.to : today;
      const heatFrom = addDays(windowTo, -(HABIT_HEATMAP_DAYS - 1));
      // As taxas de 2.5 acompanham o **fim da janela pedida** — a tela pede `to = hoje`, então
      // são a semana, o mês e o ano correntes —, no fuso e no `weekStartsOn` do usuário.
      // Ancorar no fim da janela deixa a resposta determinística para um recorte passado, e o
      // calor de 12 meses garante que a leitura principal já cobre o ano dessas taxas.
      const rateTo = windowTo;
      const rateWeekStart = weekOf(rateTo, weekStartsOn).from;
      const rateMonthStart = `${rateTo.slice(0, 7)}-01`;
      const rateYearStart = `${rateTo.slice(0, 4)}-01-01`;
      // A comparação é o período anterior de mesmo tamanho; ela só existe quando cabe
      // inteiro depois de `start_day`. Decidir antes da consulta evita ler ~1 100 dias que
      // seriam descartados (SEG-4-08 e REV-4-08).
      const previousTo = addDays(query.from, -1);
      const previousFrom = addDays(previousTo, -span);
      const comparable = previousFrom >= habit.startDay;
      let first = query.from;
      for (const candidate of comparable ? [heatFrom, previousFrom] : [heatFrom]) {
        if (candidate < first) {
          first = candidate;
        }
      }
      const queryFrom = first > habit.startDay ? first : habit.startDay;

      // Uma consulta indexada por hábito para a janela pedida, o calor e a comparação (6.4):
      // o índice único (usuário, hábito, dia) cobre o intervalo.
      const logs: HabitLogLike[] = db
        .select({ day: habitLogs.day, value: habitLogs.value })
        .from(habitLogs)
        .where(
          and(
            scoped(habitLogs, ctx.userId),
            eq(habitLogs.habitId, habit.id),
            gte(habitLogs.day, queryFrom),
            lte(habitLogs.day, windowTo),
          ),
        )
        .orderBy(asc(habitLogs.day))
        .all();
      // O mapa é montado **uma** vez e reutilizado por série, taxa, calor e sequência: o
      // custo é O(dias + registros), não O(baldes × registros) (medição de F3, 4.1).
      const values: HabitDayValues = dayValues(logs);

      // O recorde olha **todo o histórico** (2.5 e REV-4-19). Quando a janela lida já vai de
      // `start_day` até hoje, o mapa acima cobre o histórico; senão uma segunda consulta —
      // só os dias **cumpridos**, de `start_day` (com piso, SEG-4-01) a hoje — completa. Dias
      // abaixo da meta nunca entram na sequência, então não precisam ser lidos.
      const coversHistory = queryFrom <= habit.startDay && windowTo >= today;
      const doneFrom = habit.kind === 'check' ? 1 : habit.target;
      let streakValues: HabitDayValues;
      if (coversHistory) {
        streakValues = values;
      } else if (doneFrom === null) {
        streakValues = dayValues([]);
      } else {
        streakValues = dayValues(
          db
            .select({ day: habitLogs.day, value: habitLogs.value })
            .from(habitLogs)
            .where(
              and(
                scoped(habitLogs, ctx.userId),
                eq(habitLogs.habitId, habit.id),
                gte(habitLogs.day, habit.startDay),
                lte(habitLogs.day, today),
                gte(habitLogs.value, doneFrom),
              ),
            )
            .orderBy(asc(habitLogs.day))
            .all(),
        );
      }

      const period = completionRate(
        habit,
        values,
        query.from,
        query.to,
        today,
        weekStartsOn,
        timeZone,
      );
      const points: HabitSeriesPoint[] = series(
        values,
        query.from,
        query.to,
        query.bucket,
        weekStartsOn,
      ).map((bucket) => {
        const rate = completionRate(
          habit,
          values,
          bucket.from,
          bucket.to,
          today,
          weekStartsOn,
          timeZone,
        );
        return {
          key: bucket.key,
          from: bucket.from,
          to: bucket.to,
          value: bucket.value,
          scheduled: rate.scheduled,
          done: rate.done,
          rate: rate.rate,
        };
      });

      const previous = comparable
        ? completionRate(habit, values, previousFrom, previousTo, today, weekStartsOn, timeZone)
        : null;

      // Taxas de semana, mês e ano do fim da janela pedida pela regra única (2.5); para a tela,
      // que consulta até hoje, são as janelas correntes. `completionRate` já exclui dia futuro
      // e dia anterior a `start_day`.
      const rates = {
        week: completionRate(habit, values, rateWeekStart, rateTo, today, weekStartsOn, timeZone),
        month: completionRate(habit, values, rateMonthStart, rateTo, today, weekStartsOn, timeZone),
        year: completionRate(habit, values, rateYearStart, rateTo, today, weekStartsOn, timeZone),
      };

      return {
        habitId: habit.id,
        from: query.from,
        to: query.to,
        bucket: query.bucket,
        heatmap: heatmap(habit, values, heatFrom, windowTo),
        streak: streaks(habit, streakValues, today, weekStartsOn, timeZone),
        period,
        rates,
        series: points,
        comparison: previous === null ? null : compare(period, previous),
      };
    },
  };
}

/** Valor do dia dentro do contrato: de 0 a 1 000 000, com três casas no máximo. */
function clampValue(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  const capped = Math.min(value, LIMITS.habitValue);
  return Math.round(capped * 1_000) / 1_000;
}
