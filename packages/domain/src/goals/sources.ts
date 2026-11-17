import { and, asc, eq, gte, lte } from 'drizzle-orm';
import type { Goal, GoalSeriesPoint, Habit } from '@cupula/contracts';
import { goalCheckins, habitLogs, habits, scoped } from '@cupula/db';
import type { CupulaDatabase, Habit as HabitRow } from '@cupula/db';
import { addDays, formatDay } from '../calendar-time.ts';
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
 * sem que `GoalsService`, rota ou tela mudem. `createGoalSourceRegistry()` devolve um
 * registro com as duas fontes desta fase; o serviço aceita um registro injetado para o
 * teste de fonte nova.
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

/* ------------------------------------------------------------------------------------------------
 * Fonte `manual`
 * ---------------------------------------------------------------------------------------------- */

/**
 * Fonte `manual` (2.6): o valor atual é o **último check-in por `day` e depois por
 * `created_at`** — vários registros no mesmo dia são permitidos e vale o último. Sem
 * nenhum check-in, vale `start_value`. A série é um ponto por dia, já com o último valor
 * do dia.
 */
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

    const byDay = new Map<string, number>();
    let current = startValueOf(context.goal);
    for (const row of rows) {
      current = assertFinite(row.value);
      byDay.set(row.day, current);
    }

    const series = [...byDay.entries()]
      .sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0))
      .map(([day, value]) => ({ day, value }));

    return { currentValue: current, series, habitRemoved: false };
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
    const startValue = startValueOf(goal);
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
      return {
        currentValue: startValue,
        series: [startPoint(goal, startValue)],
        habitRemoved: true,
      };
    }

    const habit = habitContractOf(row);
    const habitRemoved = row.deletedAt !== null;
    const deletedDay = row.deletedAt === null ? null : formatDay(row.deletedAt, context.timeZone);
    const from = goal.startDay > habit.startDay ? goal.startDay : habit.startDay;
    let to = context.today;
    if (deletedDay !== null && deletedDay < to) {
      to = deletedDay;
    }
    if (from > to) {
      return { currentValue: startValue, series: [startPoint(goal, startValue)], habitRemoved };
    }

    const logs = context.db
      .select({
        day: habitLogs.day,
        value: habitLogs.value,
        createdAt: habitLogs.createdAt,
        id: habitLogs.id,
      })
      .from(habitLogs)
      .where(
        and(
          scoped(habitLogs, context.userId),
          eq(habitLogs.habitId, habit.id),
          gte(habitLogs.day, from),
          lte(habitLogs.day, to),
        ),
      )
      .orderBy(asc(habitLogs.day), asc(habitLogs.createdAt), asc(habitLogs.id))
      .all();

    const values = new Map<string, number>();
    for (const log of logs) {
      values.set(log.day, log.value);
    }

    const points = new Map<string, number>();
    points.set(goal.startDay, startValue);

    if (goal.habitMetric === 'days') {
      const archived =
        habit.archivedAt === null ? null : formatDay(habit.archivedAt, context.timeZone);
      let doneDays = 0;
      for (let day = from; day <= to; day = addDays(day, 1)) {
        if (!isScheduledOn(habit, day, archived)) {
          continue;
        }
        if (isDone(habit, values.get(day) ?? 0)) {
          doneDays += 1;
          points.set(day, startValue + doneDays);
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
    for (const log of logs) {
      if (!Number.isFinite(log.value) || log.value <= 0) {
        continue;
      }
      total = roundValue(total + log.value);
      points.set(log.day, total);
    }
    return {
      currentValue: assertFinite(total),
      series: sortedPoints(points),
      habitRemoved,
    };
  },
};

function sortedPoints(points: ReadonlyMap<string, number>): GoalSeriesPoint[] {
  return [...points.entries()]
    .sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0))
    .map(([day, value]) => ({ day, value }));
}

/** Registro pronto para a fase 4. As fontes novas (fases 5 e 6) se registram por fora. */
export function createGoalSourceRegistry(): GoalSourceRegistry {
  const registry = new GoalSourceRegistry();
  registry.register(manualGoalSource);
  registry.register(habitGoalSource);
  return registry;
}
