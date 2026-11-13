// Formatadores fixados em português do Brasil e no fuso de São Paulo.
// A Cúpula é de uma pessoa, num lugar: o resultado não pode depender da
// configuração da máquina nem do fuso do processo.

export const FORMAT_LOCALE = 'pt-BR';
export const TIME_ZONE = 'America/Sao_Paulo';

export type DateInput = Date | number;

const MS_PER_DAY = 86_400_000;

const dateFormat = new Intl.DateTimeFormat(FORMAT_LOCALE, {
  timeZone: TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
const dateLongFormat = new Intl.DateTimeFormat(FORMAT_LOCALE, {
  timeZone: TIME_ZONE,
  dateStyle: 'long',
});
const dateFullFormat = new Intl.DateTimeFormat(FORMAT_LOCALE, {
  timeZone: TIME_ZONE,
  dateStyle: 'full',
});
const timeFormat = new Intl.DateTimeFormat(FORMAT_LOCALE, {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const partsFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  hourCycle: 'h23',
});
const relativeFormat = new Intl.RelativeTimeFormat(FORMAT_LOCALE, { numeric: 'auto' });
const currencyFormat = new Intl.NumberFormat(FORMAT_LOCALE, { style: 'currency', currency: 'BRL' });
const numberFormat = new Intl.NumberFormat(FORMAT_LOCALE);

function toDate(input: DateInput): Date {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) throw new RangeError('Data inválida.');
  return date;
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
}

/** Ano, mês, dia e hora da data como vistos em São Paulo. */
export function zonedParts(input: DateInput): ZonedParts {
  const parts: ZonedParts = { year: 0, month: 0, day: 0, hour: 0 };
  for (const part of partsFormat.formatToParts(toDate(input))) {
    if (
      part.type === 'year' ||
      part.type === 'month' ||
      part.type === 'day' ||
      part.type === 'hour'
    ) {
      parts[part.type] = Number(part.value);
    }
  }
  return parts;
}

/** `12/11/2026` */
export function formatDate(input: DateInput): string {
  return dateFormat.format(toDate(input));
}

/** `12 de novembro de 2026`; com `weekday`, `quinta-feira, 12 de novembro de 2026`. */
export function formatDateLong(input: DateInput, options: { weekday?: boolean } = {}): string {
  return (options.weekday ? dateFullFormat : dateLongFormat).format(toDate(input));
}

/** `14:05` (24 horas) */
export function formatTime(input: DateInput): string {
  return timeFormat.format(toDate(input));
}

/** Dias de calendário (em São Paulo) de `now` até `input`. Negativo = passado. */
function calendarDaysBetween(input: DateInput, now: DateInput): number {
  const a = zonedParts(input);
  const b = zonedParts(now);
  return Math.round(
    (Date.UTC(a.year, a.month - 1, a.day) - Date.UTC(b.year, b.month - 1, b.day)) / MS_PER_DAY,
  );
}

/**
 * Data relativa por dia de calendário: `hoje`, `ontem`, `amanhã`,
 * `há 3 dias`, `em 2 semanas`, `há 4 meses`, `em 2 anos`.
 */
export function formatRelativeDate(input: DateInput, now: DateInput = Date.now()): string {
  const days = calendarDaysBetween(input, now);
  const distance = Math.abs(days);
  if (distance < 7) return relativeFormat.format(days, 'day');
  if (distance < 30) return relativeFormat.format(Math.round(days / 7), 'week');
  if (distance < 365) return relativeFormat.format(Math.round(days / 30), 'month');
  return relativeFormat.format(Math.round(days / 365), 'year');
}

/**
 * Moeda a partir de CENTAVOS inteiros: `formatCurrency(123456)` → `R$ 1.234,56`.
 * Dinheiro nunca circula como número quebrado; valor não inteiro é erro de quem chamou.
 */
export function formatCurrency(cents: number): string {
  if (!Number.isSafeInteger(cents)) {
    throw new RangeError('formatCurrency espera centavos inteiros.');
  }
  // O Intl separa "R$" do valor com espaço não separável; normalizamos para
  // espaço comum, que é o que se digita e o que se compara em busca e teste.
  return currencyFormat.format(cents / 100).replace(/ /g, ' ');
}

/** `1.234,5` */
export function formatNumber(
  value: number,
  options: { maximumFractionDigits?: number } = {},
): string {
  if (options.maximumFractionDigits === undefined) return numberFormat.format(value);
  return new Intl.NumberFormat(FORMAT_LOCALE, options).format(value);
}

/** Percentual a partir de uma razão: `formatPercent(0.256)` → `25,6%`. */
export function formatPercent(
  ratio: number,
  options: { maximumFractionDigits?: number } = {},
): string {
  return new Intl.NumberFormat(FORMAT_LOCALE, {
    style: 'percent',
    maximumFractionDigits: options.maximumFractionDigits ?? 1,
  }).format(ratio);
}

export type DayPeriod = 'morning' | 'afternoon' | 'evening';

/** Período do dia em São Paulo, para a saudação. */
export function dayPeriod(input: DateInput = Date.now()): DayPeriod {
  const { hour } = zonedParts(input);
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 18) return 'afternoon';
  return 'evening';
}
