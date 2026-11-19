import { and, asc, eq, gte, inArray, isNull, lte, ne, sql } from 'drizzle-orm';
import type {
  Goal,
  GoalFinanceMetric,
  GoalSeriesPoint,
  Habit,
  ProjectStatusKind,
} from '@cupula/contracts';
import {
  cupolaMembers,
  financeAccounts,
  financeTransactions,
  goalCheckins,
  habitLogs,
  habits,
  projectStatuses,
  projects,
  scoped,
  taskCompletions,
  tasks,
} from '@cupula/db';
import type { CupulaDatabase, Habit as HabitRow } from '@cupula/db';
import { formatDay, parseDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';
import { addCents } from '../finance/money.ts';
import { isScheduledOn } from '../habits/schedule.ts';
import { isDone } from '../habits/stats.ts';
import { projectGoalFlags, projectGoalSeries } from '../projects/goal-source.ts';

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
 * desta fase e a `finance` da fase 5.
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
  /**
   * Flags da fonte `project` (fase 6, 2.8): projeto apagado/fora do acesso e projeto
   * cancelado. As outras fontes não preenchem (o serviço trata ausente como falso).
   */
  readonly projectRemoved?: boolean;
  readonly projectCancelled?: boolean;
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
 * Fonte `finance` (contrato da fase 5, 2.7 e I3)
 * ---------------------------------------------------------------------------------------------- */

/**
 * Conta ligada à meta, no mínimo que o cálculo de saldo precisa (2.2). `archivedDay` congela
 * o saldo no dia do arquivamento, como a tela de contas faz; a conta apagada logicamente fica
 * de fora do cálculo e o aviso é da meta (`financeAccountWarning`, em `GoalsService`).
 */
interface FinanceGoalAccount {
  readonly accountId: string;
  readonly openingBalanceCents: number;
  readonly openingDay: string;
  readonly archivedDay: string | null;
}

/** Contas ligadas e movimentos efetivados por conta e dia, em centavos com sinal. */
interface FinanceGoalData {
  readonly accounts: readonly FinanceGoalAccount[];
  readonly movements: ReadonlyMap<string, ReadonlyMap<string, number>>;
}

/** Centavos para a unidade da meta financeira, "R$" (2.7): a conversão mora na fonte. */
function centsToReais(cents: number): number {
  return cents / 100;
}

/** A conta existe e ainda não foi arquivada no dia? */
function financeActiveAt(account: FinanceGoalAccount, day: string): boolean {
  return account.openingDay <= day && (account.archivedDay === null || account.archivedDay >= day);
}

/** Dia do saldo mostrado: hoje, ou o dia do arquivamento quando ele já passou (2.2). */
function financeEffectiveDay(account: FinanceGoalAccount, today: string): string {
  return account.archivedDay !== null && account.archivedDay < today ? account.archivedDay : today;
}

/**
 * Movimentos **efetivados** por conta e dia, em centavos com sinal, numa consulta por lado da
 * transferência (índices `finance_transactions_account_idx` e `..._transfer_idx`). Receita
 * soma, despesa subtrai, transferência subtrai na origem e soma no destino, ajuste soma o
 * próprio sinal — a mesma regra de `finance/balances.ts` (2.2). O banco agrega por dia; a
 * fonte nunca lê lançamento por lançamento.
 */
function financeMovements(
  db: CupulaDatabase,
  userId: string,
  accountIds: readonly string[],
): Map<string, Map<string, number>> {
  const result = new Map<string, Map<string, number>>();
  if (accountIds.length === 0) {
    return result;
  }
  const ids = [...accountIds];
  const signedOnAccount = sql<number>`coalesce(sum(case
    when ${financeTransactions.kind} = 'income' then ${financeTransactions.amountCents}
    when ${financeTransactions.kind} = 'adjustment' then ${financeTransactions.amountCents}
    else -${financeTransactions.amountCents} end), 0)`;

  const outgoing = db
    .select({
      accountId: financeTransactions.accountId,
      day: financeTransactions.day,
      totalCents: signedOnAccount,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        eq(financeTransactions.status, 'cleared'),
        inArray(financeTransactions.accountId, ids),
      ),
    )
    .groupBy(financeTransactions.accountId, financeTransactions.day)
    .all();

  const incoming = db
    .select({
      accountId: financeTransactions.transferAccountId,
      day: financeTransactions.day,
      totalCents: sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        eq(financeTransactions.status, 'cleared'),
        eq(financeTransactions.kind, 'transfer'),
        inArray(financeTransactions.transferAccountId, ids),
      ),
    )
    .groupBy(financeTransactions.transferAccountId, financeTransactions.day)
    .all();

  const add = (accountId: string | null, day: string, cents: number): void => {
    if (accountId === null) {
      return;
    }
    const byDay = result.get(accountId) ?? new Map<string, number>();
    byDay.set(day, addCents(byDay.get(day) ?? 0, cents));
    result.set(accountId, byDay);
  };
  for (const row of outgoing) {
    add(row.accountId, row.day, row.totalCents);
  }
  for (const row of incoming) {
    add(row.accountId, row.day, row.totalCents);
  }
  return result;
}

/**
 * Carrega as contas ligadas e os movimentos das metas informadas com **uma** consulta de
 * contas e uma por lado de transferência, independentemente de quantas metas existam
 * (REV-4-07). A conta apagada logicamente não entra; a arquivada entra com o saldo congelado
 * e o aviso da meta é resolvido pelo serviço.
 */
function financeDataOf(
  db: CupulaDatabase,
  userId: string,
  goals: readonly Goal[],
  timeZone: string,
): FinanceGoalData {
  const ids = new Set<string>();
  for (const goal of goals) {
    for (const accountId of goal.financeAccountIds) {
      ids.add(accountId);
    }
  }
  if (ids.size === 0) {
    return { accounts: [], movements: new Map() };
  }
  const rows = db
    .select()
    .from(financeAccounts)
    .where(and(eq(financeAccounts.userId, userId), inArray(financeAccounts.id, [...ids])))
    .all();
  const accounts: FinanceGoalAccount[] = [];
  for (const row of rows) {
    if (row.deletedAt !== null) {
      continue;
    }
    accounts.push({
      accountId: row.id,
      openingBalanceCents: row.openingBalanceCents,
      openingDay: row.openingDay,
      archivedDay: row.archivedAt === null ? null : formatDay(row.archivedAt, timeZone),
    });
  }
  return {
    accounts,
    movements: financeMovements(
      db,
      userId,
      accounts.map((account) => account.accountId),
    ),
  };
}

/** Saldo de uma conta no dia: inicial mais os movimentos de `openingDay` até ali (2.2). */
function financeBalanceOf(
  account: FinanceGoalAccount,
  movements: FinanceGoalData['movements'],
  day: string,
): number {
  if (!financeActiveAt(account, day)) {
    return 0;
  }
  let total = account.openingBalanceCents;
  for (const [movementDay, cents] of movements.get(account.accountId) ?? []) {
    if (movementDay >= account.openingDay && movementDay <= day) {
      total = addCents(total, cents);
    }
  }
  return total;
}

/**
 * Série de **saldo** no fim de cada dia com movimento, de `startDay` a `today` (2.7). O
 * primeiro ponto é o do dia de início, para o gráfico começar no nível do saldo; depois disso
 * só os dias que mexeram nas contas, como o contrato pede. O saldo de uma conta arquivada
 * fica congelado no dia do arquivamento em vez de sumir, para a série não cair de repente.
 */
function financeBalanceSeries(
  accounts: readonly FinanceGoalAccount[],
  movements: FinanceGoalData['movements'],
  from: string,
  to: string,
): GoalSeriesPoint[] {
  const days = new Set<string>();
  for (const account of accounts) {
    for (const day of movements.get(account.accountId)?.keys() ?? []) {
      if (
        day >= from &&
        day <= to &&
        day >= account.openingDay &&
        (account.archivedDay === null || day <= account.archivedDay)
      ) {
        days.add(day);
      }
    }
  }
  const ordered = [...days].sort();
  const anchor = ordered[0] === from ? ordered : [from, ...ordered];

  // Saldo de cada conta no início da janela, já com o que aconteceu antes dela.
  const running = new Map<string, number>();
  for (const account of accounts) {
    let value = 0;
    if (account.openingDay <= from) {
      value = account.openingBalanceCents;
      for (const [movementDay, cents] of movements.get(account.accountId) ?? []) {
        if (movementDay >= account.openingDay && movementDay < from) {
          value = addCents(value, cents);
        }
      }
    }
    running.set(account.accountId, value);
  }

  const points: GoalSeriesPoint[] = [];
  for (const day of anchor) {
    for (const account of accounts) {
      if (account.openingDay === day) {
        running.set(account.accountId, account.openingBalanceCents);
      }
      const cents = movements.get(account.accountId)?.get(day);
      if (
        cents !== undefined &&
        day >= account.openingDay &&
        (account.archivedDay === null || day <= account.archivedDay)
      ) {
        running.set(account.accountId, (running.get(account.accountId) ?? 0) + cents);
      }
    }
    let total = 0;
    for (const account of accounts) {
      if (account.openingDay <= day) {
        total = addCents(total, running.get(account.accountId) ?? 0);
      }
    }
    points.push({ day, value: centsToReais(total) });
  }
  return points;
}

/** Série de **entrada líquida** acumulada desde `startDay`, um ponto por dia com movimento. */
function financeSavedSeries(
  accounts: readonly FinanceGoalAccount[],
  movements: FinanceGoalData['movements'],
  from: string,
  to: string,
): GoalSeriesPoint[] {
  const days = new Set<string>([from]);
  for (const account of accounts) {
    for (const day of movements.get(account.accountId)?.keys() ?? []) {
      if (
        day >= from &&
        day <= to &&
        day >= account.openingDay &&
        (account.archivedDay === null || day <= account.archivedDay)
      ) {
        days.add(day);
      }
    }
  }
  const ordered = [...days].sort();
  const points: GoalSeriesPoint[] = [];
  let cumulative = 0;
  for (const day of ordered) {
    for (const account of accounts) {
      if (!financeActiveAt(account, day)) {
        continue;
      }
      cumulative = addCents(cumulative, movements.get(account.accountId)?.get(day) ?? 0);
    }
    points.push({ day, value: centsToReais(cumulative) });
  }
  return points;
}

/**
 * Resultado de uma meta `finance` (2.7), em reais:
 *
 * - `balance`: saldo somado das contas ligadas hoje (conta arquivada no dia do arquivamento);
 * - `saved`: entrada líquida nas contas desde `startDay`, sem o saldo inicial.
 *
 * A série é a real, já resolvida; percentual, ritmo e projeção seguem em `goals/progress.ts`.
 */
function financeResultOf(goal: Goal, data: FinanceGoalData, today: string): GoalSourceResult {
  const metric: GoalFinanceMetric | null = goal.financeMetric;
  if (metric === null) {
    throw new ValidationError('Meta financeira sem métrica.');
  }
  parseDay(goal.startDay);
  parseDay(today);
  const from = goal.startDay;
  const to = today > from ? today : from;

  if (metric === 'saved') {
    let current = 0;
    for (const account of data.accounts) {
      const limit = financeEffectiveDay(account, today);
      if (limit < from) {
        continue;
      }
      for (const [day, cents] of data.movements.get(account.accountId) ?? []) {
        if (day >= from && day <= limit && day >= account.openingDay) {
          current = addCents(current, cents);
        }
      }
    }
    return {
      currentValue: centsToReais(current),
      series: financeSavedSeries(data.accounts, data.movements, from, to),
      habitRemoved: false,
    };
  }

  let current = 0;
  for (const account of data.accounts) {
    current = addCents(
      current,
      financeBalanceOf(account, data.movements, financeEffectiveDay(account, today)),
    );
  }
  return {
    currentValue: centsToReais(current),
    series: financeBalanceSeries(data.accounts, data.movements, from, to),
    habitRemoved: false,
  };
}

/** Resultado vazio de meta sem conta viva ligada: zero e o ponto de início (2.7). */
function financeEmptyResult(goal: Goal): GoalSourceResult {
  return {
    currentValue: 0,
    series: [{ day: goal.startDay, value: 0 }],
    habitRemoved: false,
  };
}

/**
 * Fonte `finance` (2.7 e I3): saldo somado das contas ligadas (`balance`) ou entrada líquida
 * desde o início da meta (`saved`), em reais. O dia de hoje entra por parâmetro
 * (`GoalSourceContext`), como nas outras fontes.
 *
 * **Leitura em lote (REV-4-07).** `readMany` resolve todas as metas financeiras com as
 * mesmas três consultas — contas, movimentos da conta e movimentos recebidos por
 * transferência —, independentemente da quantidade de metas. Conta apagada fica de fora e
 * conta arquivada congela o saldo; o aviso "conta removida/arquivada" é da meta
 * (`financeAccountWarning`), calculado pelo `GoalsService` a partir de `goal_finance_accounts`.
 */
export const financeGoalSource: GoalSource = {
  id: 'finance',
  read(context) {
    const data = financeDataOf(context.db, context.userId, [context.goal], context.timeZone);
    if (data.accounts.length === 0) {
      return financeEmptyResult(context.goal);
    }
    return financeResultOf(context.goal, data, context.today);
  },
  readMany(context) {
    const results = new Map<string, GoalSourceResult>();
    if (context.goals.length === 0) {
      return results;
    }
    const data = financeDataOf(context.db, context.userId, context.goals, context.timeZone);
    const accountsById = new Map(data.accounts.map((account) => [account.accountId, account]));
    for (const goal of context.goals) {
      const accounts: FinanceGoalAccount[] = [];
      for (const accountId of goal.financeAccountIds) {
        const account = accountsById.get(accountId);
        if (account !== undefined && !accounts.includes(account)) {
          accounts.push(account);
        }
      }
      results.set(
        goal.id,
        accounts.length === 0
          ? financeEmptyResult(goal)
          : financeResultOf(goal, { accounts, movements: data.movements }, context.today),
      );
    }
    return results;
  },
};

/* ------------------------------------------------------------------------------------------------
 * Fonte `project` (contrato da fase 6, 2.8 e I4)
 * ---------------------------------------------------------------------------------------------- */

/** Projeto ligado à meta, no mínimo que a série e as flags precisam. */
interface ProjectGoalRow {
  readonly id: string;
  readonly name: string;
  readonly statusKind: ProjectStatusKind;
  readonly closedAt: number | null;
  readonly deletedAt: number | null;
}

/** Dados das metas de projeto, carregados em três consultas independentes do número de metas. */
interface ProjectGoalData {
  /** Projetos acessíveis ao dono da meta; o que não estiver aqui é `projectRemoved`. */
  readonly projects: ReadonlyMap<string, ProjectGoalRow>;
  /** Tarefas de primeiro nível contáveis, por id (a chave do `task_completions`). */
  readonly tasks: ReadonlyMap<string, string>;
  /** Conclusões vivas das tarefas contáveis: id da tarefa e instante da conclusão. */
  readonly completions: readonly {
    readonly taskId: string;
    readonly completedAt: number;
  }[];
}

/**
 * Carrega os projetos das metas informadas com acesso conferido pela cúpula (6.2): o dono
 * da meta só vê o projeto de cúpula de que participa. Projeto apagado continua vindo (para
 * a meta avisar `projectRemoved` em vez de sumir), mas projeto de cúpula alheia não.
 *
 * Depois vêm as tarefas contáveis (primeiro nível, vivas, fora de `cancelled`) e as
 * conclusões dessas tarefas — a recorrente entra por ocorrência; a subtarefa e a cancelada
 * ficam de fora (2.8).
 */
function projectGoalDataOf(
  db: CupulaDatabase,
  userId: string,
  projectIds: readonly string[],
): ProjectGoalData {
  const projectsById = new Map<string, ProjectGoalRow>();
  if (projectIds.length === 0) {
    return { projects: projectsById, tasks: new Map(), completions: [] };
  }
  const ids = [...new Set(projectIds)];

  const projectRows = db
    .select({
      id: projects.id,
      name: projects.name,
      closedAt: projects.closedAt,
      deletedAt: projects.deletedAt,
      statusKind: projectStatuses.kind,
    })
    .from(projects)
    .innerJoin(projectStatuses, eq(projectStatuses.id, projects.statusId))
    .innerJoin(
      cupolaMembers,
      and(
        eq(cupolaMembers.cupolaId, projects.cupolaId),
        eq(cupolaMembers.userId, userId),
        isNull(cupolaMembers.deletedAt),
      ),
    )
    .where(inArray(projects.id, ids))
    .all();
  for (const row of projectRows) {
    projectsById.set(row.id, row);
  }

  const taskRows = db
    .select({ id: tasks.id, projectId: tasks.projectId })
    .from(tasks)
    .where(
      and(
        inArray(tasks.projectId, ids),
        isNull(tasks.parentId),
        isNull(tasks.deletedAt),
        ne(tasks.status, 'cancelled'),
      ),
    )
    .all();
  const tasksById = new Map<string, string>();
  for (const row of taskRows) {
    if (row.projectId !== null) {
      tasksById.set(row.id, row.projectId);
    }
  }

  const completionRows = db
    .select({ taskId: taskCompletions.taskId, completedAt: taskCompletions.completedAt })
    .from(taskCompletions)
    .innerJoin(tasks, eq(tasks.id, taskCompletions.taskId))
    .where(
      and(
        inArray(tasks.projectId, ids),
        isNull(tasks.parentId),
        isNull(tasks.deletedAt),
        ne(tasks.status, 'cancelled'),
        isNull(taskCompletions.deletedAt),
      ),
    )
    .all();

  return { projects: projectsById, tasks: tasksById, completions: completionRows };
}

/**
 * Resultado de uma meta `project` (2.8): `start_value` mais as conclusões registradas das
 * tarefas do projeto, acumuladas por dia local de `start_day` até hoje — ou até o dia do
 * `closed_at`, quando o projeto está fechado (concluído continua contando; cancelado
 * congela). Projeto apagado, fora do acesso ou inexistente devolve o valor inicial e a
 * flag `projectRemoved`.
 */
function projectResultOf(
  goal: Goal,
  data: ProjectGoalData,
  today: string,
  timeZone: string,
): GoalSourceResult {
  const startValue = startValueOf(goal);
  const project = goal.projectId === null ? undefined : data.projects.get(goal.projectId);
  const flags = projectGoalFlags(project ?? null);
  const points: GoalSeriesPoint[] = [startPoint(goal, startValue)];
  if (flags.projectRemoved || project === undefined) {
    return { currentValue: startValue, series: points, habitRemoved: false, ...flags };
  }

  const closedDay = project.closedAt === null ? null : formatDay(project.closedAt, timeZone);
  const endDay = closedDay !== null && closedDay < today ? closedDay : today;
  if (endDay < goal.startDay) {
    return { currentValue: startValue, series: points, habitRemoved: false, ...flags };
  }

  const days: string[] = [];
  for (const completion of data.completions) {
    if (data.tasks.get(completion.taskId) !== project.id) {
      continue;
    }
    days.push(formatDay(completion.completedAt, timeZone));
  }
  const series = projectGoalSeries(days, goal.startDay, endDay, startValue);
  const last = series[series.length - 1];
  return {
    currentValue: last === undefined ? startValue : assertFinite(last.value),
    series,
    habitRemoved: false,
    ...flags,
  };
}

/**
 * Fonte `project` (2.8 e I4): a série sobe com as conclusões das tarefas do projeto, que é
 * pessoal mesmo quando o projeto mora numa cúpula compartilhada. A leitura em lote é feita
 * pela mesma carga de dados, com três consultas para todas as metas da lista.
 */
export const projectGoalSource: GoalSource = {
  id: 'project',
  read(context) {
    const { goal } = context;
    if (goal.projectId === null) {
      throw new ValidationError('Meta alimentada por projeto sem projeto ligado.');
    }
    const data = projectGoalDataOf(context.db, context.userId, [goal.projectId]);
    return projectResultOf(goal, data, context.today, context.timeZone);
  },

  /**
   * Todas as metas de projeto da lista com as mesmas três consultas (projetos com acesso,
   * tarefas contáveis e conclusões), sem N+1 (2.8 e 6.5).
   */
  readMany(context) {
    const results = new Map<string, GoalSourceResult>();
    if (context.goals.length === 0) {
      return results;
    }
    const projectIds: string[] = [];
    for (const goal of context.goals) {
      if (goal.projectId === null) {
        throw new ValidationError('Meta alimentada por projeto sem projeto ligado.');
      }
      projectIds.push(goal.projectId);
    }
    const data = projectGoalDataOf(context.db, context.userId, projectIds);
    for (const goal of context.goals) {
      results.set(goal.id, projectResultOf(goal, data, context.today, context.timeZone));
    }
    return results;
  },
};

/** Registro pronto para a fase 4 e as fontes `finance` e `project` das fases 5 e 6. */
export function createGoalSourceRegistry(): GoalSourceRegistry {
  const registry = new GoalSourceRegistry();
  registry.register(manualGoalSource);
  registry.register(habitGoalSource);
  registry.register(financeGoalSource);
  registry.register(projectGoalSource);
  return registry;
}
