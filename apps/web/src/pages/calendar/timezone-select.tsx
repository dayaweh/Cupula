import { TIME_ZONE, type MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Field, Select } from '@cupula/ui';

/**
 * Fuso do evento (contrato da fase 2, seções 2.2, 6.2, 7.2 e 9.4/D4).
 *
 * O fuso é do **evento**, não do usuário: um voo marcado em Lisboa continua às 9h de
 * Lisboa. Este arquivo reúne o seletor de fuso e as conversões de hora de parede
 * (`AAAA-MM-DDTHH:MM`) para instante UTC, todas com `Intl` — sem dependência nova.
 *
 * A pista D não importa o domínio, então as conversões ficam aqui, com a mesma regra de
 * `packages/domain/src/calendar-time.ts`: hora que não existe (adiantamento) cai no
 * primeiro instante válido depois do buraco; hora que existe duas vezes usa a primeira.
 */

export const WEEKDAY_CODES = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;
export type WeekdayCode = (typeof WEEKDAY_CODES)[number];

const MS_PER_DAY = 86_400_000;
const DATE_TIME_INPUT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const DAY_INPUT = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Índice de `Date#getUTCDay()` (0 = domingo) para o código de dois caracteres. */
const WEEKDAY_BY_INDEX: readonly WeekdayCode[] = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

export interface ZonedClockParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const clockFormatters = new Map<string, Intl.DateTimeFormat>();
const offsetFormatters = new Map<string, Intl.DateTimeFormat>();
const invalidTimeZones = new Set<string>();

function clockFormatter(timeZone: string): Intl.DateTimeFormat | null {
  const cached = clockFormatters.get(timeZone);
  if (cached !== undefined) return cached;
  if (invalidTimeZones.has(timeZone)) return null;
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hourCycle: 'h23',
    });
    clockFormatters.set(timeZone, formatter);
    return formatter;
  } catch {
    invalidTimeZones.add(timeZone);
    return null;
  }
}

/** Fuso válido para `Intl` (6.2). `UTC` é aceito explicitamente. */
export function isValidTimeZone(timeZone: string): boolean {
  return clockFormatter(timeZone) !== null;
}

function utcClockParts(instant: number): ZonedClockParts {
  const date = new Date(instant);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
    second: date.getUTCSeconds(),
  };
}

/**
 * Relógio de parede do fuso no instante dado. Fuso que o `Intl` recusa cai no fuso do
 * app (6.2) e, no limite, em UTC — nunca lança.
 */
export function zonedClockParts(instant: number, timeZone: string): ZonedClockParts {
  const formatter = clockFormatter(timeZone) ?? clockFormatter(TIME_ZONE);
  if (formatter === null) return utcClockParts(instant);
  const parts: ZonedClockParts = {
    year: 0,
    month: 0,
    day: 0,
    hour: 0,
    minute: 0,
    second: 0,
  };
  for (const part of formatter.formatToParts(new Date(instant))) {
    if (
      part.type === 'year' ||
      part.type === 'month' ||
      part.type === 'day' ||
      part.type === 'hour' ||
      part.type === 'minute' ||
      part.type === 'second'
    ) {
      parts[part.type] = Number(part.value);
    }
  }
  return parts;
}

function pad(value: number, size = 2): string {
  return String(value).padStart(size, '0');
}

/** Instante → valor de `<input type="datetime-local">` no fuso pedido. */
export function zonedDateTimeInputValue(instant: number, timeZone: string): string {
  const parts = zonedClockParts(instant, timeZone);
  return `${pad(parts.year, 4)}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}`;
}

function wallClockAt(instant: number, timeZone: string): number {
  const parts = zonedClockParts(instant, timeZone);
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

/** Diferença, em ms, entre o relógio local do fuso e o UTC naquele instante. */
function zoneOffsetMs(instant: number, timeZone: string): number {
  return wallClockAt(instant, timeZone) - instant;
}

const TRANSITION_WINDOW_MS = 36 * 60 * 60 * 1_000;

/** Primeiro instante em que o deslocamento muda perto do relógio de parede. */
function findTransition(wallSeconds: number, timeZone: string): number | null {
  let low = wallSeconds - TRANSITION_WINDOW_MS;
  let high = wallSeconds + TRANSITION_WINDOW_MS;
  const before = zoneOffsetMs(low, timeZone);
  if (zoneOffsetMs(high, timeZone) === before) return null;
  while (high - low > 1_000) {
    const middle = low + Math.floor((high - low) / 2_000) * 1_000;
    if (zoneOffsetMs(middle, timeZone) === before) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return high;
}

/**
 * Relógio de parede (ms "como se UTC") → instante UTC, com a regra de 2.2:
 * hora inexistente vai para o primeiro instante válido depois do buraco; hora ambígua
 * usa a primeira ocorrência. É a mesma regra de `calendar-time.ts`, replicada aqui
 * porque a pista D não importa o domínio.
 */
function wallClockToInstant(wall: number, timeZone: string): number {
  const whole = Math.trunc(wall);
  const fraction = wall - whole;
  const seconds = Math.floor(whole / 1_000) * 1_000;

  const offsets = new Set<number>();
  for (const probe of [seconds - TRANSITION_WINDOW_MS, seconds, seconds + TRANSITION_WINDOW_MS]) {
    offsets.add(zoneOffsetMs(probe, timeZone));
  }
  const candidates: number[] = [];
  for (const offset of offsets) {
    const candidate = seconds - offset;
    if (wallClockAt(candidate, timeZone) === seconds) candidates.push(candidate);
  }
  if (candidates.length > 0) return Math.min(...candidates) + fraction;

  const transition = findTransition(seconds, timeZone);
  if (transition !== null) return transition + fraction;
  const after = zoneOffsetMs(seconds + TRANSITION_WINDOW_MS, timeZone);
  return seconds - after + fraction;
}

/** Valor de `<input type="datetime-local">` lido no fuso pedido, em milissegundos UTC. */
export function parseZonedDateTimeInput(value: string, timeZone: string): number | null {
  const match = DATE_TIME_INPUT.exec(value);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(wall);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return wallClockToInstant(wall, timeZone);
}

interface DayParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

/** Interpreta `AAAA-MM-DD` e recusa dia inexistente (30 de fevereiro, 31 de abril…). */
export function dayParts(day: string): DayParts | null {
  const match = DAY_INPUT.exec(day);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  if (month < 1 || month > 12 || date < 1 || date > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, date));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== date
  ) {
    return null;
  }
  return { year, month, day: date };
}

/** Último instante do dia local no fuso (23:59:59.999), em UTC ms. */
export function endOfDayInstant(day: string, timeZone: string): number | null {
  const parts = dayParts(day);
  if (parts === null) return null;
  const wall = Date.UTC(parts.year, parts.month - 1, parts.day, 23, 59, 59);
  return wallClockToInstant(wall, timeZone);
}

/** Dia da semana de uma data de calendário (`AAAA-MM-DD`), sem depender do fuso. */
export function dayOfWeekOf(day: string): WeekdayCode {
  const parts = dayParts(day);
  if (parts === null) return 'MO';
  const index = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
  return WEEKDAY_BY_INDEX[index] ?? 'MO';
}

/** Dia do mês (1–31) de uma data de calendário. */
export function dayOfMonthOf(day: string): number {
  return dayParts(day)?.day ?? 1;
}

/** Mês (1–12) de uma data de calendário. */
export function monthOfDay(day: string): number {
  return dayParts(day)?.month ?? 1;
}

/** Soma dias corridos a uma data de calendário. */
export function addDaysToDay(day: string, amount: number): string {
  const parts = dayParts(day);
  if (parts === null) return day;
  const shifted = new Date(Date.UTC(parts.year, parts.month - 1, parts.day) + amount * MS_PER_DAY);
  return `${pad(shifted.getUTCFullYear(), 4)}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
}

/** Deslocamento atual do fuso (`GMT-3`), para o rótulo das opções. */
export function zoneOffsetLabel(timeZone: string, instant: number = Date.now()): string {
  let formatter = offsetFormatters.get(timeZone);
  if (formatter === undefined) {
    if (!isValidTimeZone(timeZone)) return '';
    try {
      formatter = new Intl.DateTimeFormat('pt-BR', { timeZone, timeZoneName: 'shortOffset' });
    } catch {
      return '';
    }
    offsetFormatters.set(timeZone, formatter);
  }
  const part = formatter
    .formatToParts(new Date(instant))
    .find((item) => item.type === 'timeZoneName');
  return part?.value ?? '';
}

interface ZoneGroup {
  readonly id: string;
  readonly labelKey: MessageKey;
  readonly zones: readonly string[];
}

/** Lista curta e curada; quem abrir um fuso fora dela continua conseguindo salvar. */
const ZONE_GROUPS: readonly ZoneGroup[] = [
  {
    id: 'brazil',
    labelKey: 'calendar.timezone.groups.brazil',
    zones: [
      'America/Sao_Paulo',
      'America/Manaus',
      'America/Belem',
      'America/Fortaleza',
      'America/Recife',
      'America/Bahia',
      'America/Cuiaba',
      'America/Campo_Grande',
      'America/Porto_Velho',
      'America/Rio_Branco',
      'America/Noronha',
    ],
  },
  {
    id: 'americas',
    labelKey: 'calendar.timezone.groups.americas',
    zones: [
      'America/New_York',
      'America/Chicago',
      'America/Denver',
      'America/Los_Angeles',
      'America/Anchorage',
      'America/Mexico_City',
      'America/Bogota',
      'America/Lima',
      'America/Santiago',
      'America/Argentina/Buenos_Aires',
      'America/Montevideo',
      'America/Caracas',
      'America/Toronto',
      'America/Vancouver',
      'America/Panama',
    ],
  },
  {
    id: 'europe',
    labelKey: 'calendar.timezone.groups.europe',
    zones: [
      'Europe/Lisbon',
      'Europe/London',
      'Europe/Paris',
      'Europe/Madrid',
      'Europe/Rome',
      'Europe/Berlin',
      'Europe/Amsterdam',
      'Europe/Brussels',
      'Europe/Zurich',
      'Europe/Vienna',
      'Europe/Warsaw',
      'Europe/Athens',
      'Europe/Istanbul',
      'Europe/Moscow',
      'Europe/Kyiv',
    ],
  },
  {
    id: 'africa',
    labelKey: 'calendar.timezone.groups.africa',
    zones: [
      'Africa/Cairo',
      'Africa/Johannesburg',
      'Africa/Lagos',
      'Africa/Nairobi',
      'Africa/Casablanca',
    ],
  },
  {
    id: 'asia',
    labelKey: 'calendar.timezone.groups.asia',
    zones: [
      'Asia/Tokyo',
      'Asia/Shanghai',
      'Asia/Hong_Kong',
      'Asia/Singapore',
      'Asia/Seoul',
      'Asia/Bangkok',
      'Asia/Jakarta',
      'Asia/Kolkata',
      'Asia/Dubai',
      'Asia/Riyadh',
      'Asia/Jerusalem',
    ],
  },
  {
    id: 'oceania',
    labelKey: 'calendar.timezone.groups.oceania',
    zones: [
      'Australia/Sydney',
      'Australia/Melbourne',
      'Australia/Brisbane',
      'Australia/Perth',
      'Pacific/Auckland',
      'Pacific/Honolulu',
    ],
  },
  {
    id: 'other',
    labelKey: 'calendar.timezone.groups.others',
    zones: ['UTC'],
  },
];

const KNOWN_ZONES: ReadonlySet<string> = new Set(ZONE_GROUPS.flatMap((group) => group.zones));

function zoneOptionLabel(zone: string): string {
  const offset = zoneOffsetLabel(zone);
  return offset.length > 0 ? `${zone} (${offset})` : zone;
}

export interface TimezoneSelectProps {
  /** IANA do evento. */
  readonly value: string;
  readonly onChange: (timeZone: string) => void;
  /** Fuso do sistema, oferecido como primeira opção ("usar o fuso do sistema"). */
  readonly systemTimeZone: string;
  readonly disabled?: boolean | undefined;
  readonly label?: string | undefined;
  /** Texto de ajuda; o padrão é o do evento. Configurações passa o do usuário (QA-2-05). */
  readonly help?: string | undefined;
}

/** Seletor de fuso do evento (7.2): lista IANA curta + fuso do sistema. */
export function TimezoneSelect({
  value,
  onChange,
  systemTimeZone,
  disabled = false,
  label,
  help,
}: TimezoneSelectProps) {
  const t = useT();
  const extraZone =
    value !== '' && value !== systemTimeZone && !KNOWN_ZONES.has(value) ? value : null;

  return (
    <Field label={label ?? t('calendar.timezone.label')} help={help ?? t('calendar.timezone.help')}>
      <Select
        value={value}
        disabled={disabled}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      >
        <option value={systemTimeZone}>
          {t('calendar.timezone.system', { zone: systemTimeZone })}
        </option>
        {extraZone === null ? null : (
          <option value={extraZone}>
            {extraZone} — {t('calendar.timezone.current')}
          </option>
        )}
        {ZONE_GROUPS.map((group) => (
          <optgroup key={group.id} label={t(group.labelKey)}>
            {group.zones.map((zone) => (
              <option key={zone} value={zone}>
                {zoneOptionLabel(zone)}
              </option>
            ))}
          </optgroup>
        ))}
      </Select>
    </Field>
  );
}
