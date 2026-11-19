import {
  and,
  asc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notExists,
  or,
  sql,
} from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type { Habit } from '@cupula/contracts';
import {
  cupolaMembers,
  eventExceptions,
  events,
  financeAccounts,
  financeRecurrences,
  financeTransactions,
  habitLogs,
  habits,
  goals,
  jobs,
  projectMilestones,
  projects,
  projectStatuses,
  reminders,
  routineChecks,
  routines,
  scoped,
  taskCompletions,
  tasks,
  touch,
} from '@cupula/db';
import type { JsonObject } from '@cupula/db';
import {
  addDays,
  dayStartMs,
  formatDay,
  resolveTimeZone,
  weekdayOfDay,
  zonedDateTimeToInstant,
} from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { IntegrityError, ValidationError } from '../errors.ts';
import { statementDates, statementState } from '../finance/card.ts';
import { monthFromIndex, monthIndex, monthOfDay } from '../finance/months.ts';
import { reminderDays } from '../finance/recurrences.ts';
import { archivedDay, isScheduledOn, scheduledDays, weekOf } from '../habits/schedule.ts';
import { isDone } from '../habits/stats.ts';
import { createRecurrenceWork, defaultRecurrenceLimits, expandSeries } from '../recurrence.ts';
import type { RecurrenceWork, SeriesException, SeriesInput } from '../recurrence.ts';
import type { JobHandler } from '../scheduler.ts';
import { listExceptionRowsForEvents } from './events-occurrences.ts';
import { toHabit } from './habits.ts';
import { createRemindersService } from './reminders.ts';
import type { ReminderItemType } from './reminders.ts';
import { cachedSettings, userTimeZone } from './settings.ts';

/**
 * Horizonte de lembretes e poda do histórico da agenda (contrato da fase 2, seções 2.9, 2.11,
 * 2.12, 4.8 e 6.4).
 *
 * O job `agenda.reminder_horizon` garante **uma linha em `reminders` por ocorrência futura
 * dentro de 30 dias** (decisão 6 do dono) — 7 dias para hábito, que o job recria de hora em
 * hora (`HABIT_REMINDER_HORIZON_DAYS`, divergência registrada da 2.9). Ele é idempotente pelo
 * índice único parcial
 * `(user_id, entity_type, entity_id, occurrence_at, due_at)` e reconciliador: o que deixou de
 * existir — item apagado, ocorrência cancelada, horário ou offset alterado — é apagado
 * (`deleted_at`) e recriado no ciclo seguinte. Linha já disparada nunca volta (senão a pessoa
 * receberia o aviso duas vezes).
 *
 * A geração é **estado derivado**: nenhuma das operações é desfazível (2.9). O único caminho
 * que cria notificação continua sendo `reminders.fire` (2.11), e é por isso que este arquivo
 * não escreve em `notifications`.
 */

/** Horizonte do job: 30 dias à frente (2.11 e decisão 6 do dono). */
export const REMINDER_HORIZON_DAYS = 30;

/**
 * Horizonte **curto** dos lembretes de hábito: 7 dias (decisão do orquestrador na FIX-H).
 *
 * Divergência registrada do contrato 2.9, que fala do mesmo horizonte de 30 dias das rotinas:
 * o job roda de hora em hora e **recria** a janela a cada rodada, então um hábito diário não
 * precisa de 30 dias à frente. Com 100 hábitos diários e 30 dias o desejado passa de 3 000
 * ocorrências, estoura o teto de 2 000 pendentes e o job falha a cada hora (SEG-4-06); com
 * 7 dias o pior caso é 700 — folga para eventos e rotinas no mesmo teto.
 */
export const HABIT_REMINDER_HORIZON_DAYS = 7;

/** Teto de linhas pendentes por usuário (2.11 e 6.4). */
export const MAX_PENDING_OCCURRENCE_REMINDERS = 2_000;

/** Histórico de conclusão e de marcação de passo fica guardado por 2 anos (6.4). */
export const AGENDA_HISTORY_RETENTION_MS = 2 * 365 * 24 * 60 * 60_000;

/** Exceção de série excluída some depois de 30 dias (4.8). */
export const DELETED_SERIES_EXCEPTION_RETENTION_MS = 30 * 24 * 60 * 60_000;

/** Teto de séries lidas por rodada do horizonte (mesmo desenho do provedor do feed). */
export const EVENT_SCAN_LIMIT = 1_000;

/**
 * Orçamento agregado de candidatos por rodada do horizonte (SEG-2-01, item 2 da correção).
 *
 * O job expande toda série com lembrete a cada hora: mil séries `FREQ=DAILY` de 1970 custam
 * ~30 000 candidatos (~2 s de CPU) por rodada, mesmo sem ninguém usando o app. Com o teto, a
 * rodada gasta no máximo 2 000 candidatos e guarda o ponto de retomada para a rodada seguinte
 * — nenhuma série fica sem lembrete, só entra no ciclo seguinte. Precisa ser maior que
 * `LIMITS.occurrencesPerSeries` (400), senão uma única série nunca cabe numa rodada.
 */
export const HORIZON_ITERATION_BUDGET = 2_000;

const DAY_MS = 24 * 60 * 60_000;
const HOUR_MS = 60 * 60_000;
const MINUTE_MS = 60_000;

/** Tipos de item que geram lembrete por ocorrência. */
const ITEM_TYPES: readonly string[] = [
  'event',
  'task',
  'routine',
  'habit',
  'finance',
  'project',
  'project_milestone',
];

/** Aviso do vencimento da fatura: 2 dias antes (contrato da fase 5, 2.5 e I2). */
const FINANCE_STATEMENT_REMIND_DAYS = 2;

/** Janela máxima do aviso de recorrência (0 a 30 dias antes). */
const FINANCE_REMIND_DAYS_MAX = 30;

/** Prazo e marco de projeto avisam 1 dia antes, às 09:00 locais (fase 6, 2.9 e I5). */
const PROJECT_REMIND_DAYS_BEFORE = 1;
const PROJECT_REMIND_TIME = '09:00';

/** `HH:MM` do banco; o serviço valida na escrita, mas leitura tolera dado antigo. */
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Uma linha que deveria existir em `reminders` para a ocorrência de um item. */
interface DesiredReminder {
  /**
   * Tipo do item. `project` e `project_milestone` são da fase 6 e ainda não estão no tipo
   * fechado de `reminders.ts` (arquivo de outra pista); o banco é texto e a leitura da lista
   * os aceita pelo registro de entidades. Ver a nota no `createForOccurrence` abaixo.
   */
  readonly entityType: ReminderItemType | 'project' | 'project_milestone';
  readonly entityId: string;
  readonly occurrenceAt: number;
  readonly dueAt: number;
  readonly title: string;
}

/**
 * Lê o estado mutável do orçamento. A chamada de função evita o estreitamento do TypeScript:
 * `expandSeries` altera o mesmo objeto, e o compilador não vê a mutação de fora.
 */
function workExhausted(work: RecurrenceWork): boolean {
  return work.exhausted;
}

/**
 * Ponto de retomada da varredura de eventos do horizonte (SEG-2-01): a última série
 * **totalmente** expandida numa rodada. A rodada seguinte continua depois dela; ao chegar ao
 * fim da lista, o cursor volta a `null` e o próximo ciclo começa do início.
 */
export interface HorizonCursor {
  readonly startAt: number;
  readonly id: string;
}

export interface ReminderHorizonOptions {
  /** Só para teste: baixa o teto para não criar 2 000 linhas na verificação. */
  readonly maxPending?: number;
  /** Só para teste: candidatos por rodada (padrão `HORIZON_ITERATION_BUDGET`). */
  readonly iterationBudget?: number;
  /** Retomada da rodada anterior; ausente começa do início da lista. */
  readonly after?: HorizonCursor | null;
}

export interface ReminderHorizonResult {
  readonly created: number;
  readonly removed: number;
  /** Pendentes de ocorrência que sobraram depois da rodada. */
  readonly pending: number;
  /** `true` quando o teto impediu criar alguma linha. */
  readonly capped: boolean;
  /** Candidatos de expansão consumidos nesta rodada (SEG-2-01). */
  readonly iterations: number;
  /** Onde a rodada seguinte retoma; `null` quando o ciclo foi percorrido inteiro. */
  readonly nextCursor: HorizonCursor | null;
}

export interface AgendaPruneOptions {
  /** Só para teste: encurta a retenção do histórico (o padrão é 2 anos). */
  readonly retentionMs?: number;
}

export interface AgendaPruneResult {
  readonly taskCompletions: number;
  readonly routineChecks: number;
  readonly eventExceptions: number;
}

function keyOf(row: {
  readonly entityType: string | null;
  readonly entityId: string | null;
  readonly occurrenceAt: number | null;
  readonly dueAt: number;
}): string {
  return `${row.entityType ?? ''}:${row.entityId ?? ''}:${row.occurrenceAt ?? ''}:${row.dueAt}`;
}

/**
 * Ocorrências do evento na janela. Regra corrompida no banco não derruba a rodada: o log
 * registra o id do evento (nunca o texto da regra) e o item fica sem lembrete até ser editado.
 *
 * As exceções de **todas** as séries da rodada vêm em uma consulta só (REV-2-09): uma
 * consulta por evento era o N+1 do caminho de fundo. A leitura também já filtra a janela no
 * SQL, em vez de carregar toda série do cofre para expandir e descartar.
 *
 * Orçamento por rodada (SEG-2-01): a varredura para quando a fatia de candidatos acaba e
 * devolve o ponto de retomada. A série cortada no meio **não** entra em `scanned`, então as
 * pendências dela não são reconciliadas nesta rodada — e nada é apagado antes de ser recriado.
 */
function collectEventReminders(
  core: Core,
  ctx: Ctx,
  now: number,
  horizonEnd: number,
  desired: Map<string, DesiredReminder>,
  options: { readonly iterationBudget: number; readonly after: HorizonCursor | null },
): {
  readonly scanned: Set<string>;
  readonly nextCursor: HorizonCursor | null;
  readonly iterations: number;
} {
  const after = options.after;
  const rows = core.db
    .select()
    .from(events)
    .where(
      and(
        scoped(events, ctx.userId),
        isNotNull(events.reminderMinutes),
        // Evento cancelado não avisa; `tentative` ainda é compromisso (3.1).
        ne(events.status, 'cancelled'),
        // Nenhuma ocorrência antes do fim do horizonte pode existir para série que começa
        // depois dele, nem para evento único que já terminou.
        lt(events.startAt, horizonEnd),
        or(isNotNull(events.rrule), gt(events.endAt, now)),
        // Retomada da rodada anterior, na mesma ordem de leitura (SEG-2-01).
        after === null
          ? undefined
          : or(
              gt(events.startAt, after.startAt),
              and(eq(events.startAt, after.startAt), gt(events.id, after.id)),
            ),
      ),
    )
    .orderBy(asc(events.startAt), asc(events.id))
    .limit(EVENT_SCAN_LIMIT)
    .all();

  // Página cheia: o teto de leitura barrou o resto da lista desta rodada. O log leva só a
  // contagem, nunca título ou regra.
  if (rows.length === EVENT_SCAN_LIMIT) {
    core.logger.warn('Horizonte de lembretes limitou as séries lidas nesta rodada.', {
      requestId: ctx.requestId,
      scanned: EVENT_SCAN_LIMIT,
    });
  }
  const exceptionsByEvent = listExceptionRowsForEvents(
    core.db,
    ctx.userId,
    rows.map((row) => row.id),
  );
  const budget = createRecurrenceWork(options.iterationBudget);
  const scanned = new Set<string>();
  let lastCompleted: HorizonCursor | null = after;
  let completed = 0;

  for (const row of rows) {
    if (workExhausted(budget)) {
      break;
    }
    const minutes = row.reminderMinutes === null ? [] : [...row.reminderMinutes];
    if (minutes.length === 0) {
      // Não consome orçamento: conta como processada para o cursor avançar.
      scanned.add(row.id);
      lastCompleted = { startAt: row.startAt, id: row.id };
      completed += 1;
      continue;
    }
    const exceptions: SeriesException[] = (exceptionsByEvent.get(row.id) ?? []).map(
      (exception) => ({
        recurrenceAt: exception.recurrenceAt,
        kind: exception.kind,
        startAt: exception.startAt,
        endAt: exception.endAt,
        allDay: exception.allDay,
      }),
    );
    const series: SeriesInput = {
      startAt: row.startAt,
      endAt: row.endAt,
      allDay: row.allDay,
      timeZone: row.timeZone,
      rrule: row.rrule,
      exceptions,
    };
    let occurrences;
    try {
      occurrences = expandSeries(
        series,
        { from: now, to: horizonEnd },
        defaultRecurrenceLimits(now),
        budget,
      );
    } catch {
      core.logger.warn('Evento com regra de repetição inválida; lembretes não gerados.', {
        requestId: ctx.requestId,
        eventId: row.id,
      });
      // A regra é inválida de vez: nada a retomar nesta série.
      scanned.add(row.id);
      lastCompleted = { startAt: row.startAt, id: row.id };
      completed += 1;
      continue;
    }
    if (workExhausted(budget)) {
      // Série cortada no meio: não avança o cursor nem reconcilia, para a rodada seguinte
      // recomeçar exatamente nela com orçamento inteiro (SEG-2-01).
      break;
    }
    for (const occurrence of occurrences) {
      // Só ocorrência futura (2.11); a janela do expansor ainda inclui evento em andamento.
      if (occurrence.startAt < now) {
        continue;
      }
      for (const offset of minutes) {
        const dueAt = occurrence.startAt - offset * MINUTE_MS;
        const want: DesiredReminder = {
          entityType: 'event',
          entityId: row.id,
          occurrenceAt: occurrence.startAt,
          dueAt,
          title: row.title,
        };
        desired.set(keyOf(want), want);
      }
    }
    scanned.add(row.id);
    lastCompleted = { startAt: row.startAt, id: row.id };
    completed += 1;
  }

  const pageFull = rows.length === EVENT_SCAN_LIMIT;
  const nextCursor = completed < rows.length || pageFull ? lastCompleted : null;
  return {
    scanned,
    nextCursor,
    iterations: Math.max(0, options.iterationBudget - budget.remaining),
  };
}

/**
 * Ocorrência futura de tarefa com data (2.11). A tarefa tem **um** prazo, e a ocorrência é
 * esse prazo: com hora, o próprio instante; por dia, a meia-noite local do dia — a mesma
 * chave que a conclusão grava em `task_completions` (3.1). Tarefa sem data não avisa, e a
 * recorrência rolante (2.4) só anda depois de concluir, quando este job já recolheu a
 * pendente antiga.
 */
function collectTaskReminders(
  core: Core,
  ctx: Ctx,
  now: number,
  horizonEnd: number,
  timeZone: string,
  desired: Map<string, DesiredReminder>,
  scanned: Set<string>,
): void {
  const rows = core.db
    .select()
    .from(tasks)
    .where(
      and(
        scoped(tasks, ctx.userId),
        eq(tasks.status, 'open'),
        isNotNull(tasks.reminderOffsetMinutes),
      ),
    )
    .all();

  for (const row of rows) {
    // Toda tarefa é lida em toda rodada: é consulta barata, sem expansão de regra.
    scanned.add(`task:${row.id}`);
    const offset = row.reminderOffsetMinutes;
    if (offset === null) {
      continue;
    }
    let occurrenceAt: number;
    if (row.dueAt !== null) {
      occurrenceAt = row.dueAt;
    } else if (row.dueDate !== null) {
      try {
        occurrenceAt = dayStartMs(row.dueDate, timeZone);
      } catch {
        core.logger.warn('Tarefa com data inválida; lembretes não gerados.', {
          requestId: ctx.requestId,
          taskId: row.id,
        });
        continue;
      }
    } else {
      continue;
    }
    if (occurrenceAt < now || occurrenceAt >= horizonEnd) {
      continue;
    }
    const want: DesiredReminder = {
      entityType: 'task',
      entityId: row.id,
      occurrenceAt,
      dueAt: occurrenceAt - offset * MINUTE_MS,
      title: row.title,
    };
    desired.set(keyOf(want), want);
  }
}

/** Ocorrências futuras de rotina na janela: um bloco por dia marcado em `days_of_week`. */
function collectRoutineReminders(
  core: Core,
  ctx: Ctx,
  now: number,
  horizonEnd: number,
  timeZone: string,
  desired: Map<string, DesiredReminder>,
  scanned: Set<string>,
): void {
  const rows = core.db
    .select()
    .from(routines)
    .where(
      and(
        scoped(routines, ctx.userId),
        eq(routines.isActive, true),
        isNotNull(routines.reminderOffsetMinutes),
      ),
    )
    .all();

  const zone = resolveTimeZone(timeZone);
  const lastDay = formatDay(horizonEnd, zone);
  for (const row of rows) {
    // Rotina também é lida inteira em toda rodada: o laço de dias é barato e não expande regra.
    scanned.add(`routine:${row.id}`);
    const offset = row.reminderOffsetMinutes;
    if (offset === null) {
      continue;
    }
    const days = new Set(
      row.daysOfWeek
        .split(',')
        .map((part) => Number(part))
        .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6),
    );
    let day = formatDay(now, zone);
    while (day <= lastDay) {
      if (days.has(weekdayOfDay(day))) {
        let startAt: number;
        try {
          startAt = zonedDateTimeToInstant(day, row.startTime, zone);
        } catch {
          core.logger.warn('Rotina com horário inválido; lembretes não gerados.', {
            requestId: ctx.requestId,
            routineId: row.id,
          });
          break;
        }
        if (startAt >= now && startAt < horizonEnd) {
          const want: DesiredReminder = {
            entityType: 'routine',
            entityId: row.id,
            occurrenceAt: startAt,
            dueAt: startAt - offset * MINUTE_MS,
            title: row.title,
          };
          desired.set(keyOf(want), want);
        }
      }
      day = addDays(day, 1);
    }
  }
}

/**
 * Ocorrências futuras de hábito na janela (fase 4, 2.9 e I3): um lembrete por dia **agendado**
 * nos próximos `HABIT_REMINDER_HORIZON_DAYS` dias (7, divergência registrada da 2.9), no
 * horário de `reminder_time`. Dia já cumprido não avisa (REV-4-01); em `weekly`, a semana que
 * chegou a `times_per_week` também não avisa, e o resto da semana continua valendo.
 *
 * Cada hábito custa **um** candidato do orçamento agregado (SEG-2-01): o laço interno é de no
 * máximo 7 dias por construção, então o custo desta fonte é o número de hábitos com lembrete
 * (≤ 100). Os valores do dia vêm em uma consulta só, incluindo os dias da semana corrente que
 * ficaram antes de hoje, para a meta semanal ser contada inteira.
 */
function collectHabitReminders(
  core: Core,
  ctx: Ctx,
  now: number,
  habitHorizonEnd: number,
  timeZone: string,
  weekStartsOn: number,
  desired: Map<string, DesiredReminder>,
  scanned: Set<string>,
  iterationBudget: number,
): number {
  const rows = core.db
    .select()
    .from(habits)
    .where(and(scoped(habits, ctx.userId), isNotNull(habits.reminderTime)))
    .orderBy(asc(habits.position), asc(habits.id))
    .limit(LIMITS.habits)
    .all();
  if (rows.length === 0) {
    return 0;
  }

  const zone = resolveTimeZone(timeZone);
  const firstDay = formatDay(now, zone);
  const lastDay = formatDay(habitHorizonEnd, zone);
  const week = weekOf(firstDay, weekStartsOn);
  const logsFrom = week.from < firstDay ? week.from : firstDay;

  const values = new Map<string, number>();
  const logs = core.db
    .select({ habitId: habitLogs.habitId, day: habitLogs.day, value: habitLogs.value })
    .from(habitLogs)
    .where(
      and(scoped(habitLogs, ctx.userId), gte(habitLogs.day, logsFrom), lte(habitLogs.day, lastDay)),
    )
    .all();
  for (const log of logs) {
    values.set(`${log.habitId}|${log.day}`, log.value);
  }

  let iterations = 0;
  for (const row of rows) {
    if (iterations >= iterationBudget) {
      break;
    }
    iterations += 1;
    // Toda hábito lido entra em `scanned`: só o que foi lido pode ser reconciliado (6.4).
    scanned.add(`habit:${row.id}`);
    const time = row.reminderTime;
    if (time === null) {
      continue;
    }
    if (!TIME_PATTERN.test(time)) {
      core.logger.warn('Hábito com horário de lembrete inválido; lembretes não gerados.', {
        requestId: ctx.requestId,
        habitId: row.id,
      });
      continue;
    }
    const habit = toHabit(row);
    const archived = archivedDay(habit, zone);
    const doneWeeks = new Map<string, number>();

    for (const day of scheduledDays(habit, firstDay, lastDay, zone)) {
      // Dia já cumprido não avisa mais (I3 e REV-4-01): sem esta checagem, a rodada seguinte
      // do horizonte recriava o lembrete que o registro do dia havia cancelado. Dia futuro
      // tem valor 0 e continua agendado.
      if (isDone(habit, values.get(`${habit.id}|${day}`) ?? 0)) {
        continue;
      }
      if (habit.frequency === 'weekly') {
        const weekStart = weekOf(day, weekStartsOn).from;
        let done = doneWeeks.get(weekStart);
        if (done === undefined) {
          done = doneDaysOfWeek(habit, weekStart, archived, values);
          doneWeeks.set(weekStart, done);
        }
        if (done >= (habit.timesPerWeek ?? 7)) {
          continue;
        }
      }
      let at: number;
      try {
        at = zonedDateTimeToInstant(day, time, zone);
      } catch {
        core.logger.warn('Hábito com horário de lembrete inválido; lembretes não gerados.', {
          requestId: ctx.requestId,
          habitId: row.id,
        });
        break;
      }
      if (at < now || at >= habitHorizonEnd) {
        continue;
      }
      const want: DesiredReminder = {
        entityType: 'habit',
        entityId: row.id,
        occurrenceAt: at,
        dueAt: at,
        title: habit.title,
      };
      desired.set(keyOf(want), want);
    }
  }
  return iterations;
}

/** Dias cumpridos da semana que contém `weekStart`, para a meta de `weekly` (2.5 e 2.9). */
function doneDaysOfWeek(
  habit: Habit,
  weekStart: string,
  archived: string | null,
  values: ReadonlyMap<string, number>,
): number {
  let done = 0;
  for (let day = weekStart; day <= addDays(weekStart, 6); day = addDays(day, 1)) {
    if (!isScheduledOn(habit, day, archived)) {
      continue;
    }
    if (isDone(habit, values.get(`${habit.id}|${day}`) ?? 0)) {
      done += 1;
    }
  }
  return done;
}

/**
 * Vencimentos de Finanças na janela (fase 5, I2): o aviso de cada ocorrência de recorrência
 * `remindDaysBefore` dias antes e o da fatura aberta 2 dias antes do vencimento.
 *
 * A ocorrência já **efetivada** não avisa: o aviso daquele dia é cancelado pela reconciliação
 * normal, porque o par `(recurrence_id, occurrence_day)` com `status = 'cleared'` deixa de
 * entrar no desejado (I2). Fatura paga (ou coberta por pagamentos) também sai. A regra é
 * estado derivado, como o resto do horizonte: nada é desfazível e o job recria o que valer.
 *
 * Cada recorrência e cada cartão com fatura consomem **um** candidato do orçamento agregado
 * (SEG-2-01); a janela de 30 dias limita a expansão de cada série. O log leva só o id.
 */
function collectFinanceReminders(
  core: Core,
  ctx: Ctx,
  now: number,
  horizonEnd: number,
  timeZone: string,
  desired: Map<string, DesiredReminder>,
  scanned: Set<string>,
  iterationBudget: number,
): number {
  const { db } = core;
  const firstDay = formatDay(now, timeZone);
  const lastDay = formatDay(horizonEnd, timeZone);
  let iterations = 0;

  const recurrences = db
    .select()
    .from(financeRecurrences)
    .where(scoped(financeRecurrences, ctx.userId))
    .orderBy(asc(financeRecurrences.createdAt), asc(financeRecurrences.id))
    .limit(LIMITS.financeRecurrences)
    .all();

  if (recurrences.length > 0) {
    // Qual ocorrência já foi efetivada: o aviso daquele dia não existe mais (I2).
    const cleared = new Set<string>();
    const clearedRows = db
      .select({
        recurrenceId: financeTransactions.recurrenceId,
        occurrenceDay: financeTransactions.occurrenceDay,
      })
      .from(financeTransactions)
      .where(
        and(
          scoped(financeTransactions, ctx.userId),
          eq(financeTransactions.status, 'cleared'),
          isNotNull(financeTransactions.recurrenceId),
          isNotNull(financeTransactions.occurrenceDay),
          gte(financeTransactions.occurrenceDay, firstDay),
          lte(financeTransactions.occurrenceDay, addDays(lastDay, FINANCE_REMIND_DAYS_MAX)),
        ),
      )
      .all();
    for (const row of clearedRows) {
      if (row.recurrenceId !== null && row.occurrenceDay !== null) {
        cleared.add(`${row.recurrenceId}|${row.occurrenceDay}`);
      }
    }

    for (const row of recurrences) {
      if (iterations >= iterationBudget) {
        break;
      }
      iterations += 1;
      scanned.add(`finance:${row.id}`);
      if (row.kind !== 'income' && row.kind !== 'expense') {
        continue;
      }
      let pairs;
      try {
        pairs = reminderDays(
          {
            rrule: row.rrule,
            startDay: row.startDay,
            endDay: row.endDay,
            exceptions: row.exceptions ?? [],
            pausedFrom: row.pausedAt === null ? null : formatDay(row.pausedAt, timeZone),
            timeZone,
          },
          firstDay,
          lastDay,
          row.remindDaysBefore,
        );
      } catch (error) {
        if (!(error instanceof ValidationError)) {
          throw error;
        }
        core.logger.warn('Recorrência com aviso inválido; lembretes não gerados.', {
          requestId: ctx.requestId,
          recurrenceId: row.id,
        });
        continue;
      }
      for (const pair of pairs) {
        if (cleared.has(`${row.id}|${pair.occurrenceDay}`)) {
          continue;
        }
        const occurrenceAt = dayStartMs(pair.occurrenceDay, timeZone);
        if (occurrenceAt < now) {
          continue;
        }
        const want: DesiredReminder = {
          entityType: 'finance',
          entityId: row.id,
          occurrenceAt,
          dueAt: dayStartMs(pair.remindDay, timeZone),
          title: row.description,
        };
        desired.set(keyOf(want), want);
      }
    }
  }

  const cards = db
    .select()
    .from(financeAccounts)
    .where(
      and(
        scoped(financeAccounts, ctx.userId),
        eq(financeAccounts.kind, 'credit_card'),
        isNull(financeAccounts.archivedAt),
      ),
    )
    .orderBy(asc(financeAccounts.position), asc(financeAccounts.id))
    .limit(LIMITS.financeAccounts)
    .all();
  if (cards.length === 0 || iterations >= iterationBudget) {
    return iterations;
  }

  const months: string[] = [];
  for (
    let index = monthIndex(monthOfDay(firstDay));
    index <= monthIndex(monthOfDay(lastDay));
    index += 1
  ) {
    months.push(monthFromIndex(index));
  }
  const cardIds = cards.map((card) => card.id);
  const totals = new Map<string, number>();
  const paidTotals = new Map<string, number>();
  if (months.length > 0) {
    const movements = db
      .select({
        accountId: financeTransactions.accountId,
        month: financeTransactions.statementMonth,
        total: sql<number>`coalesce(sum(case when ${financeTransactions.kind} = 'expense' then ${financeTransactions.amountCents} else -${financeTransactions.amountCents} end), 0)`,
      })
      .from(financeTransactions)
      .where(
        and(
          scoped(financeTransactions, ctx.userId),
          inArray(financeTransactions.kind, ['expense', 'income']),
          inArray(financeTransactions.accountId, cardIds),
          inArray(financeTransactions.statementMonth, months),
        ),
      )
      .groupBy(financeTransactions.accountId, financeTransactions.statementMonth)
      .all();
    for (const row of movements) {
      // Total **líquido**: o estorno no cartão abate a fatura do mês dele, com piso zero
      // (2.4, REV-5-22), como no total da fatura e no provedor da agenda.
      totals.set(`${row.accountId}|${row.month}`, Math.max(0, row.total));
    }
    const payments = db
      .select({
        accountId: financeTransactions.transferAccountId,
        month: financeTransactions.statementMonth,
        total: sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`,
      })
      .from(financeTransactions)
      .where(
        and(
          scoped(financeTransactions, ctx.userId),
          eq(financeTransactions.kind, 'transfer'),
          eq(financeTransactions.status, 'cleared'),
          inArray(financeTransactions.transferAccountId, cardIds),
          inArray(financeTransactions.statementMonth, months),
        ),
      )
      .groupBy(financeTransactions.transferAccountId, financeTransactions.statementMonth)
      .all();
    for (const row of payments) {
      if (row.accountId !== null && row.month !== null) {
        paidTotals.set(`${row.accountId}|${row.month}`, row.total);
      }
    }
  }

  const today = firstDay;
  for (const card of cards) {
    if (iterations >= iterationBudget) {
      break;
    }
    iterations += 1;
    scanned.add(`finance:${card.id}`);
    if (card.closingDay === null || card.dueDay === null) {
      continue;
    }
    for (const month of months) {
      const key = `${card.id}|${month}`;
      const total = totals.get(key) ?? 0;
      if (total <= 0) {
        continue;
      }
      const paid = paidTotals.get(key) ?? 0;
      if (paid >= total) {
        continue;
      }
      const dates = statementDates(month, card.closingDay, card.dueDay);
      if (dates.dueDate < firstDay || dates.dueDate > lastDay) {
        continue;
      }
      const state = statementState({
        totalCents: total,
        paidCents: paid,
        closingDate: dates.closingDate,
        dueDate: dates.dueDate,
        today,
      });
      if (state === 'paid') {
        continue;
      }
      const remindDay = addDays(dates.dueDate, -FINANCE_STATEMENT_REMIND_DAYS);
      if (remindDay < firstDay) {
        continue;
      }
      const occurrenceAt = dayStartMs(dates.dueDate, timeZone);
      if (occurrenceAt < now) {
        continue;
      }
      const want: DesiredReminder = {
        entityType: 'finance',
        entityId: card.id,
        occurrenceAt,
        dueAt: dayStartMs(remindDay, timeZone),
        title: `Fatura · ${card.name}`,
      };
      desired.set(keyOf(want), want);
    }
  }
  return iterations;
}

/**
 * Avisos de projeto (fase 6, 2.9 e I5): prazo final e cada marco avisam **1 dia antes**, às
 * 09:00 locais. O projeto desligado (`remind_enabled = 0`), concluído ou cancelado não gera
 * aviso — e as pendentes dele saem na reconciliação, porque o projeto continua sendo lido
 * (`scanned`) mesmo sem desejar item. Só entram projetos de cúpula de que a pessoa participa
 * (6.2). Cada projeto e cada marco consomem um candidato do orçamento agregado (SEG-2-01).
 */
function collectProjectReminders(
  core: Core,
  ctx: Ctx,
  now: number,
  horizonEnd: number,
  timeZone: string,
  desired: Map<string, DesiredReminder>,
  scanned: Set<string>,
  iterationBudget: number,
): number {
  const { db } = core;
  const firstDay = formatDay(now, timeZone);
  const lastDay = formatDay(horizonEnd, timeZone);
  let iterations = 0;

  const projectRows = db
    .select({
      id: projects.id,
      name: projects.name,
      dueDay: projects.dueDay,
      remindEnabled: projects.remindEnabled,
      closedAt: projects.closedAt,
      statusKind: projectStatuses.kind,
    })
    .from(projects)
    .innerJoin(projectStatuses, eq(projectStatuses.id, projects.statusId))
    .innerJoin(
      cupolaMembers,
      and(
        eq(cupolaMembers.cupolaId, projects.cupolaId),
        eq(cupolaMembers.userId, ctx.userId),
        isNull(cupolaMembers.deletedAt),
      ),
    )
    .where(isNull(projects.deletedAt))
    .orderBy(asc(projects.id))
    .limit(LIMITS.projects)
    .all();

  const remindable = (row: (typeof projectRows)[number]): boolean =>
    row.remindEnabled &&
    row.closedAt === null &&
    row.statusKind !== 'done' &&
    row.statusKind !== 'cancelled';

  for (const row of projectRows) {
    if (iterations >= iterationBudget) {
      return iterations;
    }
    iterations += 1;
    scanned.add(`project:${row.id}`);
    if (!remindable(row) || row.dueDay === null) {
      continue;
    }
    if (row.dueDay < firstDay || row.dueDay > lastDay) {
      continue;
    }
    let dueAt: number;
    try {
      dueAt = zonedDateTimeToInstant(
        addDays(row.dueDay, -PROJECT_REMIND_DAYS_BEFORE),
        PROJECT_REMIND_TIME,
        timeZone,
      );
    } catch {
      core.logger.warn('Projeto com prazo inválido; lembretes não gerados.', {
        requestId: ctx.requestId,
        projectId: row.id,
      });
      continue;
    }
    if (dueAt < now || dueAt >= horizonEnd) {
      continue;
    }
    const want: DesiredReminder = {
      entityType: 'project',
      entityId: row.id,
      occurrenceAt: dayStartMs(row.dueDay, timeZone),
      dueAt,
      title: row.name,
    };
    desired.set(keyOf(want), want);
  }

  if (iterations >= iterationBudget) {
    return iterations;
  }

  const milestones = db
    .select({
      id: projectMilestones.id,
      title: projectMilestones.title,
      day: projectMilestones.day,
      projectId: projects.id,
      projectName: projects.name,
      remindEnabled: projects.remindEnabled,
      closedAt: projects.closedAt,
      statusKind: projectStatuses.kind,
    })
    .from(projectMilestones)
    .innerJoin(projects, eq(projects.id, projectMilestones.projectId))
    .innerJoin(projectStatuses, eq(projectStatuses.id, projects.statusId))
    .innerJoin(
      cupolaMembers,
      and(
        eq(cupolaMembers.cupolaId, projects.cupolaId),
        eq(cupolaMembers.userId, ctx.userId),
        isNull(cupolaMembers.deletedAt),
      ),
    )
    .where(
      and(
        isNull(projectMilestones.deletedAt),
        isNull(projects.deletedAt),
        gte(projectMilestones.day, firstDay),
        lte(projectMilestones.day, lastDay),
      ),
    )
    .orderBy(asc(projectMilestones.day), asc(projectMilestones.id))
    .limit(Math.max(1, iterationBudget - iterations))
    .all();

  for (const row of milestones) {
    if (iterations >= iterationBudget) {
      break;
    }
    iterations += 1;
    scanned.add(`project_milestone:${row.id}`);
    if (
      !row.remindEnabled ||
      row.closedAt !== null ||
      row.statusKind === 'done' ||
      row.statusKind === 'cancelled'
    ) {
      continue;
    }
    let dueAt: number;
    try {
      dueAt = zonedDateTimeToInstant(
        addDays(row.day, -PROJECT_REMIND_DAYS_BEFORE),
        PROJECT_REMIND_TIME,
        timeZone,
      );
    } catch {
      core.logger.warn('Marco com data inválida; lembretes não gerados.', {
        requestId: ctx.requestId,
        milestoneId: row.id,
      });
      continue;
    }
    if (dueAt < now || dueAt >= horizonEnd) {
      continue;
    }
    const want: DesiredReminder = {
      entityType: 'project_milestone',
      entityId: row.id,
      occurrenceAt: dayStartMs(row.day, timeZone),
      dueAt,
      title: `${row.projectName} · ${row.title}`,
    };
    desired.set(keyOf(want), want);
  }
  return iterations;
}

/**
 * Reconcilia as linhas de lembrete por ocorrência: 30 dias para eventos, tarefas e rotinas
 * (2.11), 7 para hábitos (`HABIT_REMINDER_HORIZON_DAYS`, divergência registrada da 2.9) e o
 * aviso de vencimento de Finanças (fase 5, I2).
 *
 * Devolve quantas criou, quantas apagou, quantas pendentes sobraram, quantos candidatos
 * gastou e onde a rodada seguinte retoma; `capped` quando o teto barrou criação.
 */
export function refreshReminderHorizon(
  core: Core,
  ctx: Ctx,
  options: ReminderHorizonOptions = {},
): ReminderHorizonResult {
  const now = ctx.now();
  const horizonEnd = now + REMINDER_HORIZON_DAYS * DAY_MS;
  const habitHorizonEnd = now + HABIT_REMINDER_HORIZON_DAYS * DAY_MS;
  const maxPending = options.maxPending ?? MAX_PENDING_OCCURRENCE_REMINDERS;
  const iterationBudget = options.iterationBudget ?? HORIZON_ITERATION_BUDGET;
  const timeZone = userTimeZone(core.db, ctx.userId);
  const desired = new Map<string, DesiredReminder>();
  // Quem esta rodada realmente leu. Só o que foi lido pode ser reconciliado (apagado):
  // com orçamento, uma rodada não cobre todas as séries (SEG-2-01).
  const scanned = new Set<string>();

  // Os hábitos entram primeiro e o evento fica com o que sobrou: a fonte nova nunca deixa a
  // fase 2 sem rodada, e o total continua dentro do orçamento agregado (SEG-2-01).
  const habitIterations = collectHabitReminders(
    core,
    ctx,
    now,
    habitHorizonEnd,
    timeZone,
    cachedSettings(core, ctx.userId).calendar.weekStartsOn,
    desired,
    scanned,
    iterationBudget,
  );
  // Finanças entra depois dos hábitos e antes dos eventos: o aviso de vencimento é curto
  // (uma ocorrência por mês, em regra) e não pode ficar sem rodada por causa de um calendário
  // grande; o evento continua com o que sobrou (SEG-2-01).
  // Projetos entra entre hábitos e finanças (fase 6): prazo e marcos são poucos e não podem
  // ficar sem rodada por causa de um calendário grande.
  const projectIterations = collectProjectReminders(
    core,
    ctx,
    now,
    horizonEnd,
    timeZone,
    desired,
    scanned,
    Math.max(0, iterationBudget - habitIterations),
  );
  const financeIterations = collectFinanceReminders(
    core,
    ctx,
    now,
    horizonEnd,
    timeZone,
    desired,
    scanned,
    Math.max(0, iterationBudget - habitIterations - projectIterations),
  );
  const eventScan = collectEventReminders(core, ctx, now, horizonEnd, desired, {
    iterationBudget: Math.max(
      0,
      iterationBudget - habitIterations - projectIterations - financeIterations,
    ),
    after: options.after ?? null,
  });
  for (const id of eventScan.scanned) {
    scanned.add(`event:${id}`);
  }
  // A tarefa entra pelo offset próprio (2.11): a ocorrência é o prazo dela.
  collectTaskReminders(core, ctx, now, horizonEnd, timeZone, desired, scanned);
  collectRoutineReminders(core, ctx, now, horizonEnd, timeZone, desired, scanned);

  const existing = core.db
    .select()
    .from(reminders)
    .where(
      and(
        scoped(reminders, ctx.userId),
        eq(reminders.status, 'pending'),
        isNotNull(reminders.occurrenceAt),
        inArray(reminders.entityType, [...ITEM_TYPES]),
      ),
    )
    .all();

  const remindersService = createRemindersService(core);
  let removed = 0;
  const kept = new Set<string>();
  for (const row of existing) {
    const key = keyOf(row);
    if (desired.has(key)) {
      kept.add(key);
      continue;
    }
    // Só a ocorrência **futura** sai daqui (2.11). Uma pendente já vencida e ainda não
    // disparada é do `reminders.fire`: apagá-la faria a pessoa perder o aviso atrasado.
    if (row.occurrenceAt === null || row.occurrenceAt <= now) {
      continue;
    }
    // Fonte não lida nesta rodada não é reconciliada: apagar aqui tiraria o lembrete até a
    // rodada seguinte, que é justamente o que o orçamento não pode causar (SEG-2-01).
    if (
      row.entityType === null ||
      row.entityId === null ||
      !scanned.has(`${row.entityType}:${row.entityId}`)
    ) {
      continue;
    }
    // Item editado ou apagado: a pendente sai; o job recria o que continuar valendo.
    remindersService.discardPending(ctx, row.id);
    removed += 1;
  }

  let pending = existing.length - removed;
  let created = 0;
  let capped = false;
  // A ordem de criação é a do relógio, não a da inserção no mapa: o mais próximo primeiro,
  // qualquer fonte. Sem isso, 100 hábitos × 30 dias tomariam as vagas do teto e um evento de
  // amanhã ficaria sem aviso. `dueAt` e a chave fecham a ordem para a rodada ser determinística.
  const missing = [...desired.entries()]
    .filter(([key]) => !kept.has(key))
    .sort(
      ([leftKey, left], [rightKey, right]) =>
        left.occurrenceAt - right.occurrenceAt ||
        left.dueAt - right.dueAt ||
        (leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0),
    );
  for (const [, want] of missing) {
    if (pending >= maxPending) {
      capped = true;
      break;
    }
    // `project` e `project_milestone` ainda não estão no tipo fechado de `reminders.ts`
    // (arquivo de outra pista). O banco é texto e a leitura os aceita pelo registro de
    // entidades; a ampliação do tipo é a única mudança pendente lá.
    remindersService.createForOccurrence(ctx, {
      title: want.title,
      dueAt: want.dueAt,
      occurrenceAt: want.occurrenceAt,
      entityType: want.entityType as ReminderItemType,
      entityId: want.entityId,
    });
    pending += 1;
    created += 1;
  }

  return {
    created,
    removed,
    pending,
    capped,
    iterations: habitIterations + projectIterations + financeIterations + eventScan.iterations,
    nextCursor: eventScan.nextCursor,
  };
}

/**
 * Poda o histórico da agenda (4.8): conclusões de tarefa e marcações de rotina com mais de
 * 2 anos; exceções de séries excluídas há mais de 30 dias. Não é desfazível (2.9).
 */
export function pruneAgendaHistory(
  core: Core,
  ctx: Ctx,
  options: AgendaPruneOptions = {},
): AgendaPruneResult {
  const now = ctx.now();
  const historyCutoff = now - (options.retentionMs ?? AGENDA_HISTORY_RETENTION_MS);
  const seriesCutoff = now - DELETED_SERIES_EXCEPTION_RETENTION_MS;
  return core.mutate(
    ctx,
    {
      action: 'delete',
      entityType: 'agenda_prune',
      entityId: ctx.userId,
      summary: 'Histórico da agenda podado',
      snapshot: () => null,
      undoable: false,
    },
    () => {
      const taskCompletionsDeleted = core.db
        .delete(taskCompletions)
        .where(
          and(
            eq(taskCompletions.userId, ctx.userId),
            lt(taskCompletions.completedAt, historyCutoff),
            // Poda preserva a conclusão de tarefa de projeto com meta viva de fonte
            // `project` (2.8 e R9): sem isso uma meta de três anos perderia as primeiras
            // conclusões. Meta arquivada continua valendo; só a apagada libera a poda.
            notExists(
              core.db
                .select({ one: sql`1` })
                .from(tasks)
                .innerJoin(
                  goals,
                  and(
                    eq(goals.projectId, tasks.projectId),
                    eq(goals.userId, ctx.userId),
                    eq(goals.source, 'project'),
                    isNull(goals.deletedAt),
                  ),
                )
                .where(eq(tasks.id, taskCompletions.taskId)),
            ),
          ),
        )
        .run().changes;
      const routineChecksDeleted = core.db
        .delete(routineChecks)
        .where(
          and(eq(routineChecks.userId, ctx.userId), lt(routineChecks.checkedAt, historyCutoff)),
        )
        .run().changes;
      const deadSeries = core.db
        .select({ id: events.id })
        .from(events)
        .where(
          and(
            eq(events.userId, ctx.userId),
            isNotNull(events.deletedAt),
            lt(events.deletedAt, seriesCutoff),
          ),
        )
        .all()
        .map((row) => row.id);
      const eventExceptionsDeleted =
        deadSeries.length === 0
          ? 0
          : core.db
              .delete(eventExceptions)
              .where(
                and(
                  eq(eventExceptions.userId, ctx.userId),
                  inArray(eventExceptions.eventId, deadSeries),
                ),
              )
              .run().changes;
      return {
        taskCompletions: taskCompletionsDeleted,
        routineChecks: routineChecksDeleted,
        eventExceptions: eventExceptionsDeleted,
      };
    },
  );
}

/** Lê o ponto de retomada gravado no `payload_json` da tarefa (SEG-2-01). */
function readHorizonCursor(payload: JsonObject | null): HorizonCursor | null {
  if (payload === null) {
    return null;
  }
  const startAt = payload['horizonStartAt'];
  const id = payload['horizonEventId'];
  if (typeof startAt !== 'number' || !Number.isSafeInteger(startAt) || typeof id !== 'string') {
    return null;
  }
  return { startAt, id };
}

/**
 * Grava o ponto de retomada no `payload_json` da própria tarefa — o agendador não reescreve
 * esse campo, então o cursor sobrevive à rodada e a reinícios do processo. `null` volta para
 * o início do ciclo.
 */
function saveHorizonCursor(core: Core, jobId: string, cursor: HorizonCursor | null): void {
  const now = core.now();
  core.db
    .update(jobs)
    .set({
      payloadJson:
        cursor === null ? null : { horizonStartAt: cursor.startAt, horizonEventId: cursor.id },
      ...touch(now),
    })
    .where(eq(jobs.id, jobId))
    .run();
}

/**
 * Job `agenda.reminder_horizon`: 1×/hora (4.8). Teto estourado grava `jobs.last_error`.
 *
 * A varredura das séries de evento tem orçamento por rodada e retoma na seguinte
 * (SEG-2-01): quando a rodada é parcial, o cursor **não** avança no teto de pendentes, para
 * que a próxima tentativa refaça a mesma página em vez de perder o lembrete.
 */
export function createReminderHorizonJob(
  core: Core,
  options: ReminderHorizonOptions = {},
): JobHandler {
  return (job, ctx) => {
    const result = refreshReminderHorizon(core, ctx, {
      ...options,
      after: options.after ?? readHorizonCursor(job.payload),
    });
    if (result.capped) {
      // A mensagem leva só a contagem: nunca título, local ou descrição do item (2.11).
      throw new IntegrityError(
        `Horizonte de lembretes atingiu ${result.pending} pendentes; criação interrompida.`,
      );
    }
    // Só grava o cursor depois de a rodada concluir: teto de pendentes repete a página.
    saveHorizonCursor(core, job.id, result.nextCursor);
    return { nextRunAt: ctx.now() + HOUR_MS };
  };
}

/** Job `agenda.prune`: 1×/dia (4.8). */
export function createAgendaPruneJob(core: Core): JobHandler {
  return (_job, ctx) => {
    pruneAgendaHistory(core, ctx);
    return { nextRunAt: ctx.now() + DAY_MS };
  };
}
