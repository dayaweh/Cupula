import { FORMAT_LOCALE } from '@cupula/i18n';

/*
 * Aritmética de dia local para as telas de hábito (contrato da fase 4, seções 2.2 e 7.5).
 *
 * O dia é texto `AAAA-MM-DD` no fuso do usuário, como em `routine_checks` (fase 2): nunca um
 * instante. Estas funções são locais à área de Metas e Hábitos de propósito — importar a casca
 * do calendário arrastaria o bloco lazy inteiro de `/calendario/*` para `/metas` (mesma razão
 * que a Início documenta em `today-agenda.tsx`).
 */

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

interface DayParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

function parseDay(day: string): DayParts | null {
  const match = DAY_KEY.exec(day);
  if (match === null) return null;
  const [, year, month, date] = match;
  if (year === undefined || month === undefined || date === undefined) return null;
  const parts = { year: Number(year), month: Number(month), day: Number(date) };
  // Rejeita 2026-02-30 e afins: a data precisa voltar igual do calendário.
  const instant = Date.UTC(parts.year, parts.month - 1, parts.day);
  if (new Date(instant).toISOString().slice(0, 10) !== day) return null;
  return parts;
}

/** Dia de calendário que existe (`2026-02-30` não existe). */
export function isDayKey(day: string | null | undefined): day is string {
  return typeof day === 'string' && parseDay(day) !== null;
}

const dayKeyFormatters = new Map<string, Intl.DateTimeFormat>();

/** `AAAA-MM-DD` de um instante no fuso pedido; fuso inválido cai para UTC. */
export function dayKeyOf(instant: number, timeZone: string): string {
  let formatter = dayKeyFormatters.get(timeZone);
  if (formatter === undefined) {
    try {
      formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
    } catch {
      formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'UTC',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
    }
    dayKeyFormatters.set(timeZone, formatter);
  }
  return formatter.format(new Date(instant));
}

/** Hoje no fuso do usuário, como `AAAA-MM-DD` (2.2). */
export function todayInZone(timeZone: string): string {
  return dayKeyOf(Date.now(), timeZone);
}

/** Soma dias a uma chave `AAAA-MM-DD`, sem passar pelo fuso. */
export function addDays(day: string, days: number): string {
  const parts = parseDay(day);
  if (parts === null) return day;
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days))
    .toISOString()
    .slice(0, 10);
}

/** Dia da semana de uma chave (0 = domingo), como `days_of_week` do contrato (2.4). */
export function weekdayOf(day: string): number {
  const parts = parseDay(day);
  if (parts === null) return 0;
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
}

/** Primeiro dia da semana que contém `day`, na semana que começa em `weekStartsOn` (2.4). */
export function startOfWeek(day: string, weekStartsOn: number): string {
  const start = Number.isFinite(weekStartsOn) ? ((Math.round(weekStartsOn) % 7) + 7) % 7 : 0;
  return addDays(day, -((weekdayOf(day) - start + 7) % 7));
}

/** Primeiro dia do mês de `day`. */
export function startOfMonth(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

/** Primeiro dia do ano de `day`. */
export function startOfYear(day: string): string {
  return `${day.slice(0, 4)}-01-01`;
}

/** Mês da chave (0 = janeiro), para o rótulo curto do calendário de calor. */
export function monthOf(day: string): number {
  const parts = parseDay(day);
  return parts === null ? 0 : parts.month - 1;
}

/** `17/11` — rótulo curto de eixo e de tabela, sem depender do fuso do processo. */
export function formatDayShort(day: string): string {
  if (parseDay(day) === null) return day;
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

/** `sexta-feira, 13 de novembro de 2026`, no fuso do usuário. */
export function formatDayLong(day: string, timeZone: string): string {
  const parts = parseDay(day);
  const instant =
    parts === null ? Number.NaN : Date.UTC(parts.year, parts.month - 1, parts.day, 12);
  if (!Number.isFinite(instant)) return day;
  try {
    return new Intl.DateTimeFormat(FORMAT_LOCALE, { timeZone, dateStyle: 'full' }).format(
      new Date(instant),
    );
  } catch {
    return new Intl.DateTimeFormat(FORMAT_LOCALE, { timeZone: 'UTC', dateStyle: 'full' }).format(
      new Date(instant),
    );
  }
}
