import type { Habit } from '@cupula/contracts';
import { addDays, daysBetween, formatDay, weekdayOfDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';

/**
 * Agenda do hábito (contrato da fase 4, seções 2.2, 2.4 e 4.1).
 *
 * Módulo **puro**: não lê banco, relógio nem ambiente. O dia é sempre texto local
 * `AAAA-MM-DD` (2.2) e a semana começa conforme `weekStartsOn` (0 = domingo, o padrão
 * da fase 2), que entra por parâmetro.
 *
 * Frequências (2.4):
 *
 * - `daily`: todo dia desde `start_day`;
 * - `weekdays`: só os dias de `days_of_week` (0 = domingo);
 * - `weekly`: todo dia é elegível; a meta é por semana (`times_per_week`).
 *
 * Hábito arquivado não é agendado depois do dia do arquivamento; o histórico continua
 * visível. `archived_at` é um instante, então o dia do arquivamento é resolvido no fuso
 * do usuário (2.2) por `formatDay`, o mesmo caminho do resto do produto: em
 * America/Sao_Paulo, arquivar às 22h ainda é o dia local anterior. O fuso entra por
 * parâmetro; o módulo continua puro.
 */

/** Intervalo fechado de dias locais. */
export interface DayRange {
  readonly from: string;
  readonly to: string;
}

function assertWeekStartsOn(weekStartsOn: number): void {
  if (!Number.isInteger(weekStartsOn) || weekStartsOn < 0 || weekStartsOn > 6) {
    throw new ValidationError('A semana precisa começar em um dia entre domingo e sábado.');
  }
}

/** Dia local em que o hábito foi arquivado, no fuso do usuário, ou nulo enquanto estiver ativo. */
export function archivedDay(habit: Habit, timeZone: string): string | null {
  if (habit.archivedAt === null) {
    return null;
  }
  return formatDay(habit.archivedAt, timeZone);
}

/** Primeiro e último dia da semana que contém `day` (semana fechada em sete dias). */
export function weekOf(day: string, weekStartsOn: number): DayRange {
  assertWeekStartsOn(weekStartsOn);
  const offset = (weekdayOfDay(day) - weekStartsOn + 7) % 7;
  const from = addDays(day, -offset);
  return { from, to: addDays(from, 6) };
}

/**
 * O hábito está agendado no dia, com o dia do arquivamento já resolvido? Uso interno dos
 * módulos de agenda e estatística, que resolvem o fuso uma vez por chamada em vez de a
 * cada dia da janela.
 */
export function isScheduledOn(habit: Habit, day: string, archived: string | null): boolean {
  // `weekdayOfDay` valida o formato do dia antes de qualquer resposta.
  const weekday = weekdayOfDay(day);
  if (day < habit.startDay) {
    return false;
  }
  if (archived !== null && day > archived) {
    return false;
  }
  switch (habit.frequency) {
    case 'daily':
    case 'weekly':
      return true;
    case 'weekdays':
      return (habit.daysOfWeek ?? []).includes(weekday);
    default:
      return false;
  }
}

/**
 * O hábito está agendado no dia? Respeita `start_day`, o dia do arquivamento (resolvido
 * no fuso do usuário) e a frequência. `weekly` agenda todo dia (a meta é semanal), 2.4.
 */
export function isScheduled(habit: Habit, day: string, timeZone: string): boolean {
  return isScheduledOn(habit, day, archivedDay(habit, timeZone));
}

/**
 * Dias agendados entre `from` e `to`, inclusive, em ordem crescente. A janela é
 * recortada por `start_day` e pelo arquivamento; fora disso devolve lista vazia.
 */
export function scheduledDays(habit: Habit, from: string, to: string, timeZone: string): string[] {
  // Valida as duas pontas e a ordem; datas inexistentes são recusadas (2.2).
  if (daysBetween(from, to) < 0) {
    throw new ValidationError('O fim da janela precisa ser no mesmo dia do início ou depois.');
  }

  const archived = archivedDay(habit, timeZone);
  const windowFrom = from > habit.startDay ? from : habit.startDay;
  const windowTo = archived !== null && archived < to ? archived : to;
  const days: string[] = [];
  for (let day = windowFrom; day <= windowTo; day = addDays(day, 1)) {
    if (isScheduledOn(habit, day, archived)) {
      days.push(day);
    }
  }
  return days;
}
