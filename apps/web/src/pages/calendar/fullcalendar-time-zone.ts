import { createPlugin, type PluginDef } from '@fullcalendar/core';

/**
 * O FullCalendar 6 só conhece `local` e `UTC`; um nome IANA passa pelo `DateEnv` como UTC. O
 * gancho `namedTimeZonedImpl` é a via oficial da biblioteca, aqui sobre o `Intl` do navegador.
 */

const WALL_CLOCK_PARTS = {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
} as const;

const formatters = new Map<string, Intl.DateTimeFormat>();

function wallClockFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = formatters.get(timeZone);
  if (cached !== undefined) return cached;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-US', { ...WALL_CLOCK_PARTS, timeZone });
  } catch {
    formatter = new Intl.DateTimeFormat('en-US', { ...WALL_CLOCK_PARTS, timeZone: 'UTC' });
  }
  formatters.set(timeZone, formatter);
  return formatter;
}

function partValue(parts: readonly Intl.DateTimeFormatPart[], type: string): number {
  const found = parts.find((part) => part.type === type);
  return found === undefined ? 0 : Number(found.value);
}

function millisecondsOf(ms: number): number {
  return ((ms % 1_000) + 1_000) % 1_000;
}

function asUtcMs(array: readonly number[]): number {
  return Date.UTC(
    array[0] ?? 0,
    array[1] ?? 0,
    array[2] ?? 0,
    array[3] ?? 0,
    array[4] ?? 0,
    array[5] ?? 0,
    array[6] ?? 0,
  );
}

export class IntlTimeZone {
  readonly timeZoneName: string;
  readonly formatter: Intl.DateTimeFormat;

  constructor(timeZoneName: string) {
    this.timeZoneName = timeZoneName;
    this.formatter = wallClockFormatter(timeZoneName);
  }

  timestampToArray(ms: number): number[] {
    const parts = this.formatter.formatToParts(new Date(ms));
    return [
      partValue(parts, 'year'),
      partValue(parts, 'month') - 1,
      partValue(parts, 'day'),
      partValue(parts, 'hour'),
      partValue(parts, 'minute'),
      partValue(parts, 'second'),
      millisecondsOf(ms),
    ];
  }

  offsetForArray(array: readonly number[]): number {
    const guess = asUtcMs(array);
    const wall = this.timestampToArray(guess);
    return Math.round((asUtcMs(wall) - guess) / 60_000);
  }
}

export const CALENDAR_TIME_ZONE_PLUGIN: PluginDef = createPlugin({
  name: 'cupula-intl-time-zone',
  namedTimeZonedImpl: IntlTimeZone,
});
