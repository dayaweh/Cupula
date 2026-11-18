import { createPlugin, type PluginDef } from '@fullcalendar/core';

/**
 * Fuso do usuário dentro do FullCalendar (QA-2-09, contrato da fase 2, seções 2.2 e 7.5).
 *
 * O FullCalendar 6 só conhece `local` (fuso do navegador) e `UTC` sozinho: um nome IANA
 * passa pelo `DateEnv` como se fosse UTC, e a grade desenhava o evento na hora do relógio do
 * computador enquanto o título trazia a hora das Configurações (`views/month-view.tsx`). Em
 * máquina com o sistema em outro fuso, o chip dizia 06:00 e o bloco estava às 09:00 — o
 * defeito clássico de app de calendário.
 *
 * O gancho `namedTimeZonedImpl` é a via oficial da biblioteca para um fuso nomeado (é o que
 * os plugins de moment-timezone e luxon fazem). Aqui a conversão sai do `Intl` do próprio
 * navegador, sem dependência nova: `timestampToArray` devolve o relógio de parede do fuso no
 * instante pedido e `offsetForArray` devolve o deslocamento daquele relógio em minutos. Com
 * isso a grade posiciona, formata a hora do evento e nomeia o dia do mesmo fuso que o resto
 * do app já usa (`timeInZone`, `localDay`).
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
    // Fuso ausente na base tz desta máquina (6.2): cai para UTC, como `localDay` e
    // `timeInZone` fazem, em vez de derrubar a grade.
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

/**
 * Implementação mínima de `NamedTimeZoneImpl` sobre o `Intl` (o formato que o FullCalendar
 * chama). A classe é estrutural: a biblioteca não reexporta o tipo base no pacote público.
 */
export class IntlTimeZone {
  readonly timeZoneName: string;
  readonly formatter: Intl.DateTimeFormat;

  constructor(timeZoneName: string) {
    this.timeZoneName = timeZoneName;
    this.formatter = wallClockFormatter(timeZoneName);
  }

  /** Relógio de parede do fuso no instante `ms`, no formato de array do FullCalendar. */
  timestampToArray(ms: number): number[] {
    const parts = this.formatter.formatToParts(new Date(ms));
    return [
      partValue(parts, 'year'),
      // `Intl` conta o mês de 1 a 12; o FullCalendar conta de 0 a 11.
      partValue(parts, 'month') - 1,
      partValue(parts, 'day'),
      partValue(parts, 'hour'),
      partValue(parts, 'minute'),
      partValue(parts, 'second'),
      millisecondsOf(ms),
    ];
  }

  /**
   * Deslocamento do fuso em minutos para um relógio de parede (positivo a leste de UTC).
   * A conta compara o relógio pedido com o que o `Intl` devolve para o mesmo instante, então
   * o horário de verão de cada data sai certo.
   */
  offsetForArray(array: readonly number[]): number {
    const guess = asUtcMs(array);
    const wall = this.timestampToArray(guess);
    return Math.round((asUtcMs(wall) - guess) / 60_000);
  }
}

/** Plugin que ensina o fuso nomeado ao `DateEnv` do FullCalendar (QA-2-09). */
export const CALENDAR_TIME_ZONE_PLUGIN: PluginDef = createPlugin({
  name: 'cupula-intl-time-zone',
  namedTimeZonedImpl: IntlTimeZone,
});
