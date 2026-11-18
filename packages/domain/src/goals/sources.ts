import { and, asc, eq, gte, inArray, lte } from 'drizzle-orm';
import type { Goal, GoalSeriesPoint, Habit } from '@cupula/contracts';
import { goalCheckins, habitLogs, habits, scoped } from '@cupula/db';
import type { CupulaDatabase, Habit as HabitRow } from '@cupula/db';
import { formatDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';
import { isScheduledOn } from '../habits/schedule.ts';
import { isDone } from '../habits/stats.ts';

/**
 * Fontes de progresso da meta (contrato da fase 4, seções 2.6, 4.3 e I10).
 *
 * Cada fonte lê o banco e devolve duas coisas: o valor atual e a série real do gráfico.
 * O cálculo de percentual, ritmo, projeção e status **não** mora aqui: fica em
 * `goals/progress.ts`, que recebe o valor já resolvido (mesma divisão de responsabilidade
 * do módulo puro).
 *
 * O registro é aberto de propósito (I10): as fases 5 e 6 registram `finance` e `project`
 * sem que `GoalsService`, rota ou tela mudem. `createGoalSourceRegistry()` devolve as fontes
 * desta fase e a `finance` da fase 5 (esqueleto até a B4); o serviço aceita um registro
 * injetado para o teste de fonte nova.
 *
 * **Leitura em lote (REV-4-07).** A lista de metas não pode pagar uma consulta por meta:
 * `readMany` resolve todas as metas de uma fonte com uma consulta por família (check-ins,
 * hábitos, logs) e devolve um resultado por id. `read` continua existindo para o detalhe, o
 * progresso e uma fonte nova que ainda não precise de lote — o serviço cai nele quando o
 * `readMany` não está implementado.
 *
 * Regras que valem para as duas fontes:
 *
 * - o dia é texto local `AAAA-MM-DD` no fuso do usuário (2.2); o fuso entra no contexto;
 * - a janela começa em `goal.start_day`, nunca antes;
 * - a meta por hábito é sempre `start_value + métrica` (2.6): `sum` soma as quantidades do
 *   dia e `days` conta os dias agendados cumpridos por `isDone`;
 * - hábito excluído logicamente continua alimentando a meta só até o dia da exclusão
 *   (resolvido no fuso do usuário) e a fonte marca `habitRemoved` para a tela avisar.
 */

/** Intervalo mínimo que a fonte precisa: dono, meta, dia de hoje e fuso. */
export interface GoalSourceContext {
  readonly db: CupulaDatabase;
  readonly userId: string;
  readonly goal: Goal;
  /** Dia local `AAAA-MM-DD` de hoje, no fuso do usuário. */
  readonly today: string;
  readonly timeZone: string;
}

/** Leitura em lote: as metas de uma fonte, resolvidas num só passo (REV-4-07). */
export interface GoalSourceBatchContext {
  readonly db: CupulaDatabase;
  readonly userId: string;
  /** Metas numéricas que leem esta fonte, na ordem da lista. */
  readonly goals: readonly Goal[];
  /** Dia local `AAAA-MM-DD` de hoje, no fuso do usuário. */
  readonly today: string;
  readonly timeZone: string;
}

/** O que toda fonte devolve. */
export interface GoalSourceResult {
  /** Valor atual já resolvido pela fonte (a entrada de `goals/progress.ts`). */
  readonly currentValue: number;
  /** Série real do gráfico, em ordem crescente de dia. */
  readonly series: readonly GoalSeriesPoint[];
  /**
   * Verdadeiro quando a fonte depende de um registro excluído logicamente (hoje só a
   * `habit`). O contrato de saída ainda não tem o campo; a informação existe aqui para
   * quem for exibir o aviso "hábito removido".
   */
  readonly habitRemoved: boolean;
}

/** Uma fonte registrada. `id` é o valor gravado em `goals.source`. */
export interface GoalSource {
  readonly id: string;
  read(context: GoalSourceContext): GoalSourceResult;
  /**
   * Opcional: todas as metas da fonte numa consulta por família. Sem ele, o serviço lê
   * meta a meta (uma fonte nova das fases 5 e 6 pode começar assim).
   */
  readMany?(context: GoalSourceBatchContext): Map<string, GoalSourceResult>;
}

/** Registro de fontes por id. Duplicata é erro de construção, como no registro de entidades. */
export class GoalSourceRegistry {
  readonly #sources = new Map<string, GoalSource>();

  register(source: GoalSource): void {
    if (this.#sources.has(source.id)) {
      throw new Error(`Fonte de meta registrada duas vezes: ${source.id}`);
    }
    this.#sources.set(source.id, source);
  }

  /** Fonte registrada; id desconhecido é erro de validação, não de servidor. */
  get(id: string): GoalSource {
    const source = this.#sources.get(id);
    if (source === undefined) {
      throw new ValidationError('Fonte de meta desconhecida.');
    }
    return source;
  }

  has(id: string): boolean {
    return this.#sources.has(id);
  }

  ids(): string[] {
    return [...this.#sources.keys()];
  }
}

/** Soma de valores de meta com até três casas: evita `0.30000000000000004` na saída. */
function roundValue(value: number): number {
  return Math.round(value * 1_000) / 1_000;
}

function assertFinite(value: number): number {
  if (!Number.isFinite(value)) {
    throw new ValidationError('Valor de progresso inválido.');
  }
  return value;
}

/** Linha de `goals` como a fonte manual precisa: só o valor inicial interessa aqui. */
function startValueOf(goal: Goal): number {
  return goal.startValue ?? 0;
}

/** Um dia com valor, na forma mínima que as duas fontes usam. */
interface DayValue {
  readonly day: string;
  readonly value: number;
}

function byDay(left: DayValue, right: DayValue): number {
  return left.day < right.day ? -1 : left.day > right.day ? 1 : 0;
}

/* ------------------------------------------------------------------------------------------------
 * Fonte `manual`
 * ---------------------------------------------------------------------------------------------- */

/**
 * Fonte `manual` (2.6): o valor atual é o **último check-in por `day` e depois por
 * `created_at`** — vários registros no mesmo dia são permitidos e vale o último. Sem
 * nenhum check-in, vale `start_value`. A série é um ponto por dia, já com o último valor
 * do dia.
 */
function manualResultOf(goal: Goal, rows: readonly DayValue[]): GoalSourceResult {
  const byDayValue = new Map<string, number>();
  let current = startValueOf(goal);
  for (const row of rows) {
    current = assertFinite(row.value);
    byDayValue.set(row.day, current);
  }

  const series = [...byDayValue.entries()]
    .sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0))
    .map(([day, value]) => ({ day, value }));

  return { currentValue: current, series, habitRemoved: false };
}

export const manualGoalSource: GoalSource = {
  id: 'manual',
  read(context) {
    const rows = context.db
      .select({
        day: goalCheckins.day,
        value: goalCheckins.value,
        createdAt: goalCheckins.createdAt,
        id: goalCheckins.id,
      })
      .from(goalCheckins)
      .where(and(scoped(goalCheckins, context.userId), eq(goalCheckins.goalId, context.goal.id)))
      .orderBy(asc(goalCheckins.day), asc(goalCheckins.createdAt), asc(goalCheckins.id))
      .all();

    return manualResultOf(context.goal, rows);
  },
  readMany(context) {
    const results = new Map<string, GoalSourceResult>();
    if (context.goals.length === 0) {
      return results;
    }
    const ids = context.goals.map((goal) => goal.id);
    const rows = context.db
      .select({
        goalId: goalCheckins.goalId,
        day: goalCheckins.day,
        value: goalCheckins.value,
        createdAt: goalCheckins.createdAt,
        id: goalCheckins.id,
      })
      .from(goalCheckins)
      .where(and(scoped(goalCheckins, context.userId), inArray(goalCheckins.goalId, ids)))
      .orderBy(
        asc(goalCheckins.goalId),
        asc(goalCheckins.day),
        asc(goalCheckins.createdAt),
        asc(goalCheckins.id),
      )
      .all();

    const byGoal = new Map<string, DayValue[]>();
    for (const row of rows) {
      const list = byGoal.get(row.goalId);
      const entry = { day: row.day, value: row.value };
      if (list === undefined) {
        byGoal.set(row.goalId, [entry]);
      } else {
        list.push(entry);
      }
    }
    for (const goal of context.goals) {
      results.set(goal.id, manualResultOf(goal, byGoal.get(goal.id) ?? []));
    }
    return results;
  },
};

/* ------------------------------------------------------------------------------------------------
 * Fonte `habit`
 * ---------------------------------------------------------------------------------------------- */

/** `days_of_week` gravado como texto (`0,1,2`) no formato que a agenda do hábito espera. */
function storedDaysOfWeek(raw: string | null): number[] | null {
  if (raw === null) {
    return null;
  }
  const days = new Set<number>();
  for (const token of raw.split(',')) {
    if (/^[0-6]$/.test(token)) {
      days.add(Number(token));
    }
  }
  if (days.size === 0) {
    return null;
  }
  return [...days].sort((left, right) => left - right);
}

/**
 * Linha de `habits` no formato que `habits/schedule.ts` e `habits/stats.ts` entendem. A
 * conversão mora aqui porque estas funções são puras e recebem o contrato; o serviço de
 * hábitos (B2) tem o próprio mapeador para a API.
 */
function habitContractOf(row: HabitRow): Habit {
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
    daysOfWeek: storedDaysOfWeek(row.daysOfWeek),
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

/** Primeiro ponto da série: o valor inicial no dia de início da meta. */
function startPoint(goal: Goal, value: number): GoalSeriesPoint {
  return { day: goal.startDay, value };
}

/** A meta não tem histórico a somar: devolve só o valor inicial. */
function emptyResult(goal: Goal, habitRemoved: boolean): GoalSourceResult {
  const startValue = startValueOf(goal);
  return { currentValue: startValue, series: [startPoint(goal, startValue)], habitRemoved };
}

/** Intervalo fechado da janela do hábito para uma meta; nulo quando não há o que somar. */
interface HabitWindow {
  readonly from: string;
  readonly to: string;
}

/**
 * Janela da fonte para uma meta (2.6): começa no dia de início mais recente entre a meta e
 * o hábito e termina hoje, ou no dia da exclusão lógica (inclusive, porque os registros
 * daquele dia aconteceram antes).
 */
function windowOf(goal: Goal, row: HabitRow, timeZone: string, today: string): HabitWindow | null {
  const from = goal.startDay > row.startDay ? goal.startDay : row.startDay;
  const deletedDay = row.deletedAt === null ? null : formatDay(row.deletedAt, timeZone);
  const to = deletedDay !== null && deletedDay < today ? deletedDay : today;
  return from > to ? null : { from, to };
}

/**
 * Resultado de uma meta a partir dos registros do hábito **já dentro da janela**. `sum`
 * soma as quantidades; `days` conta os dias agendados cumpridos, percorrendo só os dias
 * com registro (SEG-4-01): sem registro não há como estar cumprido, porque a meta do
 * hábito é sempre maior que zero.
 */
function habitResultOf(
  goal: Goal,
  row: HabitRow,
  timeZone: string,
  logs: readonly DayValue[],
): GoalSourceResult {
  const habit = habitContractOf(row);
  const habitRemoved = row.deletedAt !== null;
  const startValue = startValueOf(goal);

  // Uma linha viva por dia: o mapa só protege contra base adulterada (duas linhas no dia).
  const values = new Map<string, number>();
  for (const log of logs) {
    values.set(log.day, log.value);
  }
  const days = [...values.entries()].map(([day, value]) => ({ day, value })).sort(byDay);

  const points = new Map<string, number>();
  points.set(goal.startDay, startValue);

  if (goal.habitMetric === 'days') {
    const archived = row.archivedAt === null ? null : formatDay(row.archivedAt, timeZone);
    let doneDays = 0;
    for (const entry of days) {
      if (!isScheduledOn(habit, entry.day, archived)) {
        continue;
      }
      if (isDone(habit, entry.value)) {
        doneDays += 1;
        points.set(entry.day, startValue + doneDays);
      }
    }
    return {
      currentValue: assertFinite(startValue + doneDays),
      series: sortedPoints(points),
      habitRemoved,
    };
  }

  // `sum`: a soma não depende da meta diária (R5), então basta percorrer os registros.
  let total = startValue;
  for (const entry of days) {
    if (!Number.isFinite(entry.value) || entry.value <= 0) {
      continue;
    }
    total = roundValue(total + entry.value);
    points.set(entry.day, total);
  }
  return { currentValue: assertFinite(total), series: sortedPoints(points), habitRemoved };
}

/** Registros do hábito na janela, em ordem de dia (uma consulta indexada). */
function logsOfHabits(
  context: GoalSourceContext | GoalSourceBatchContext,
  habitIds: readonly string[],
  from: string,
  to: string,
): readonly (DayValue & { readonly habitId: string })[] {
  return context.db
    .select({
      habitId: habitLogs.habitId,
      day: habitLogs.day,
      value: habitLogs.value,
      createdAt: habitLogs.createdAt,
      id: habitLogs.id,
    })
    .from(habitLogs)
    .where(
      and(
        scoped(habitLogs, context.userId),
        inArray(habitLogs.habitId, [...habitIds]),
        gte(habitLogs.day, from),
        lte(habitLogs.day, to),
      ),
    )
    .orderBy(
      asc(habitLogs.habitId),
      asc(habitLogs.day),
      asc(habitLogs.createdAt),
      asc(habitLogs.id),
    )
    .all();
}

/**
 * Fonte `habit` (2.6): `start_value` mais a métrica do hábito, contada de `start_day` da
 * meta até hoje. `sum` soma `habit_logs.value`; `days` conta os dias **agendados**
 * cumpridos por `isDone` (a mesma regra da fase 4 para "cumprido").
 *
 * O hábito excluído logicamente não derruba a meta: a janela para no dia da exclusão
 * (inclusive, porque os registros daquele dia aconteceram antes) e o resultado sinaliza
 * `habitRemoved`. Desfazer a exclusão volta a contar tudo naturalmente.
 */
export const habitGoalSource: GoalSource = {
  id: 'habit',
  read(context) {
    const { goal } = context;
    if (goal.habitId === null) {
      throw new ValidationError('Meta alimentada por hábito sem hábito ligado.');
    }
    if (goal.habitMetric === null) {
      throw new ValidationError('Meta alimentada por hábito sem métrica.');
    }
    const row = context.db
      .select()
      .from(habits)
      .where(and(eq(habits.userId, context.userId), eq(habits.id, goal.habitId)))
      .get();
    // A FK impede exclusão definitiva; a ausência só acontece em base adulterada, e a meta
    // continua legível com o valor inicial em vez de derrubar a lista.
    if (row === undefined) {
      return emptyResult(goal, true);
    }

    const window = windowOf(goal, row, context.timeZone, context.today);
    if (window === null) {
      return emptyResult(goal, row.deletedAt !== null);
    }

    const logs = logsOfHabits(context, [row.id], window.from, window.to);
    return habitResultOf(goal, row, context.timeZone, logs);
  },

  /**
   * Uma consulta de hábitos e uma de logs para todas as metas de hábito da lista. A janela
   * da consulta é a união das janelas (mínimo do início, máximo do fim) e cada meta filtra
   * a sua em memória — sem N+1 e sem ler o histórico duas vezes para o mesmo hábito.
   */
  readMany(context) {
    const results = new Map<string, GoalSourceResult>();
    if (context.goals.length === 0) {
      return results;
    }

    const habitIds = new Set<string>();
    for (const goal of context.goals) {
      if (goal.habitId === null) {
        throw new ValidationError('Meta alimentada por hábito sem hábito ligado.');
      }
      if (goal.habitMetric === null) {
        throw new ValidationError('Meta alimentada por hábito sem métrica.');
      }
      habitIds.add(goal.habitId);
    }

    const rows = context.db
      .select()
      .from(habits)
      .where(and(eq(habits.userId, context.userId), inArray(habits.id, [...habitIds])))
      .all();
    const rowsById = new Map(rows.map((row) => [row.id, row]));

    interface PendingGoal {
      readonly goal: Goal;
      readonly row: HabitRow;
      readonly window: HabitWindow;
    }
    const pending: PendingGoal[] = [];
    let queryFrom: string | null = null;
    let queryTo: string | null = null;

    for (const goal of context.goals) {
      const row = goal.habitId === null ? undefined : rowsById.get(goal.habitId);
      if (row === undefined) {
        results.set(goal.id, emptyResult(goal, true));
        continue;
      }
      const window = windowOf(goal, row, context.timeZone, context.today);
      if (window === null) {
        results.set(goal.id, emptyResult(goal, row.deletedAt !== null));
        continue;
      }
      pending.push({ goal, row, window });
      if (queryFrom === null || window.from < queryFrom) {
        queryFrom = window.from;
      }
      if (queryTo === null || window.to > queryTo) {
        queryTo = window.to;
      }
    }

    if (pending.length === 0 || queryFrom === null || queryTo === null) {
      return results;
    }

    const logs = logsOfHabits(context, [...habitIds], queryFrom, queryTo);
    const byHabit = new Map<string, DayValue[]>();
    for (const log of logs) {
      const list = byHabit.get(log.habitId);
      const entry = { day: log.day, value: log.value };
      if (list === undefined) {
        byHabit.set(log.habitId, [entry]);
      } else {
        list.push(entry);
      }
    }

    for (const entry of pending) {
      const inWindow = (byHabit.get(entry.row.id) ?? []).filter(
        (log) => log.day >= entry.window.from && log.day <= entry.window.to,
      );
      results.set(entry.goal.id, habitResultOf(entry.goal, entry.row, context.timeZone, inWindow));
    }
    return results;
  },
};

function sortedPoints(points: ReadonlyMap<string, number>): GoalSeriesPoint[] {
  return [...points.entries()]
    .sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0))
    .map(([day, value]) => ({ day, value }));
}

/* ------------------------------------------------------------------------------------------------
 * Fonte `finance` (contrato da fase 5, 2.7)
 * ---------------------------------------------------------------------------------------------- */

/**
 * Fonte `finance`: **esqueleto** desta entrega (A3). A leitura do saldo das contas ligadas e
 * da série chega na B4; até lá a fonte lança erro claro em vez de devolver zero, para uma
 * meta financeira não aparecer vazia no gráfico como se o cálculo tivesse funcionado.
 */
export const financeGoalSource: GoalSource = {
  id: 'finance',
  read() {
    throw new ValidationError('A fonte finance ainda não foi implementada.');
  },
};

/** Registro pronto para a fase 4 e a fonte `finance` da fase 5. */
export function createGoalSourceRegistry(): GoalSourceRegistry {
  const registry = new GoalSourceRegistry();
  registry.register(manualGoalSource);
  registry.register(habitGoalSource);
  registry.register(financeGoalSource);
  return registry;
}
