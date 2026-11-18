import type { AgendaOccurrence } from '@cupula/contracts';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CalendarSurface } from './fullcalendar-adapter.tsx';
import { IntlTimeZone } from './fullcalendar-time-zone.ts';

/*
 * QA-2-09: a grade mostra a hora no fuso do usuário, nunca no do navegador.
 *
 * O defeito de origem: o adaptador não passava `timeZone` ao FullCalendar e o core só entende
 * `local` e `UTC`. Com o computador em UTC (o CI) e o fuso do usuário em São Paulo, o chip
 * dizia 06:00 e o bloco era desenhado às 09:00 — o rótulo e a posição discordavam. Aqui ficam
 * a conversão do fuso (`IntlTimeZone`, o gancho `namedTimeZonedImpl`) e a prova na grade: a
 * hora e a coluna do dia saem do fuso configurado mesmo quando o processo está em outro.
 */

const HOUR = 60 * 60 * 1_000;

/** Fuso do usuário nos testes, sempre diferente do fuso do processo (ver `otherZone`). */
function otherZone(): string {
  const processZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  // Kiritimati é UTC+14 e Pago Pago é UTC−11, sem horário de verão: a hora de parede nunca
  // coincide com a do processo, então o teste falha de verdade se a grade voltar ao `local`.
  return processZone === 'Pacific/Kiritimati' ? 'Pacific/Pago_Pago' : 'Pacific/Kiritimati';
}

interface WallClock {
  readonly day: string;
  readonly hour: string;
}

/** Relógio de parede esperado, calculado com o `Intl` direto (sem passar pelo adaptador). */
function wallClockOf(instant: number, timeZone: string): WallClock {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(instant));
  const value = (type: string): string => parts.find((part) => part.type === type)?.value ?? '';
  return {
    day: `${value('year')}-${value('month')}-${value('day')}`,
    hour: `${value('hour')}:${value('minute')}`,
  };
}

const CALENDAR_ID = '0199c0de-0000-7000-8000-0000000000aa';

/** 17/11/2026 02:00 UTC: 16h de 17/11 em UTC+14 e 15h de 16/11 em UTC−11. */
const instant = Date.UTC(2026, 10, 17, 2, 0);

const occurrence: AgendaOccurrence = {
  kind: 'event',
  id: '0199c0de-0000-7000-8000-0000000000b1',
  occurrenceAt: instant,
  title: 'Consulta',
  start: instant,
  end: instant + HOUR,
  allDay: false,
  timeZone: 'UTC',
  palette: 'blue',
  icon: 'calendar-days',
  sourceId: CALENDAR_ID,
  navigable: true,
  meta: { calendarId: CALENDAR_ID },
};

describe('IntlTimeZone: o fuso do usuário dentro do FullCalendar (QA-2-09)', () => {
  it('devolve o relógio de parede do fuso no instante pedido', () => {
    // 09:00 UTC é 06:00 em São Paulo (UTC−3, sem horário de verão em novembro).
    expect(
      new IntlTimeZone('America/Sao_Paulo').timestampToArray(Date.UTC(2026, 10, 16, 9)),
    ).toEqual([2026, 10, 16, 6, 0, 0, 0]);
    // Lisboa em novembro é UTC+0; em julho o horário de verão soma 1 h.
    expect(new IntlTimeZone('Europe/Lisbon').timestampToArray(Date.UTC(2026, 10, 16, 9))).toEqual([
      2026, 10, 16, 9, 0, 0, 0,
    ]);
    expect(new IntlTimeZone('Europe/Lisbon').timestampToArray(Date.UTC(2026, 6, 16, 9))).toEqual([
      2026, 6, 16, 10, 0, 0, 0,
    ]);
    // Tóquio é UTC+9 o ano inteiro.
    expect(new IntlTimeZone('Asia/Tokyo').timestampToArray(Date.UTC(2026, 10, 16, 9))).toEqual([
      2026, 10, 16, 18, 0, 0, 0,
    ]);
  });

  it('devolve o deslocamento em minutos, com o horário de verão de cada data', () => {
    expect(new IntlTimeZone('America/Sao_Paulo').offsetForArray([2026, 10, 16, 6, 0])).toBe(-180);
    expect(new IntlTimeZone('Europe/Lisbon').offsetForArray([2026, 10, 16, 9, 0])).toBe(0);
    expect(new IntlTimeZone('Europe/Lisbon').offsetForArray([2026, 6, 16, 10, 0])).toBe(60);
    expect(new IntlTimeZone('Asia/Tokyo').offsetForArray([2026, 10, 16, 18, 0])).toBe(540);
    expect(new IntlTimeZone('UTC').offsetForArray([2026, 10, 16, 9, 0])).toBe(0);
  });

  it('fuso inválido cai para UTC em vez de derrubar a grade (6.2)', () => {
    const impl = new IntlTimeZone('Fuso/Que/Nao/Existe');
    expect(impl.timestampToArray(Date.UTC(2026, 10, 16, 9))).toEqual([2026, 10, 16, 9, 0, 0, 0]);
    expect(impl.offsetForArray([2026, 10, 16, 9, 0])).toBe(0);
  });
});

describe('grade: hora e dia no fuso do usuário, não no do navegador (QA-2-09)', () => {
  it('o chip fica no dia e mostra a hora do fuso configurado, com o computador em outro', () => {
    const timeZone = otherZone();
    const expected = wallClockOf(instant, timeZone);
    const view = render(
      <CalendarSurface items={[occurrence]} view="month" date="2026-11-15" timeZone={timeZone} />,
    );

    const chip = view.container.querySelector<HTMLElement>('.fc-event');
    expect(chip).not.toBeNull();
    // Sem o fuso no FullCalendar, esta hora seria a do processo (02:00 em UTC).
    expect(chip?.querySelector('.fc-event-time')?.textContent).toBe(expected.hour);
    // A coluna do dia também é a do fuso do usuário: o bloco não "anda" de dia.
    expect(chip?.closest('td[data-date]')?.getAttribute('data-date')).toBe(expected.day);
  });

  it('o bloco da semana mostra a hora do fuso do usuário e fica na coluna do dia dele', () => {
    const timeZone = otherZone();
    const expected = wallClockOf(instant, timeZone);
    const view = render(
      <CalendarSurface items={[occurrence]} view="week" date="2026-11-15" timeZone={timeZone} />,
    );

    const chip = view.container.querySelector<HTMLElement>('.fc-event');
    expect(chip).not.toBeNull();
    // A hora que o FullCalendar desenha no bloco é a do fuso configurado, não a do processo.
    expect(chip?.textContent).toContain(expected.hour);

    // A coluna do bloco também é a do fuso do usuário: 02:00 UTC ainda é dia 16 em UTC−11 e
    // já é dia 17 em UTC+14. Sem o fuso na grade, o bloco cairia na coluna do dia do processo.
    const column = chip?.closest('.fc-timegrid-col') ?? null;
    expect(column?.getAttribute('data-date')).toBe(expected.day);
  });
});
