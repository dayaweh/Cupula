import type { AgendaOccurrence } from '@cupula/contracts';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CalendarSurface } from './fullcalendar-adapter.tsx';
import { IntlTimeZone } from './fullcalendar-time-zone.ts';

const HOUR = 60 * 60 * 1_000;

function otherZone(): string {
  const processZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return processZone === 'Pacific/Kiritimati' ? 'Pacific/Pago_Pago' : 'Pacific/Kiritimati';
}

interface WallClock {
  readonly day: string;
  readonly hour: string;
}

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
    expect(
      new IntlTimeZone('America/Sao_Paulo').timestampToArray(Date.UTC(2026, 10, 16, 9)),
    ).toEqual([2026, 10, 16, 6, 0, 0, 0]);
    expect(new IntlTimeZone('Europe/Lisbon').timestampToArray(Date.UTC(2026, 10, 16, 9))).toEqual([
      2026, 10, 16, 9, 0, 0, 0,
    ]);
    expect(new IntlTimeZone('Europe/Lisbon').timestampToArray(Date.UTC(2026, 6, 16, 9))).toEqual([
      2026, 6, 16, 10, 0, 0, 0,
    ]);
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
    expect(chip?.querySelector('.fc-event-time')?.textContent).toBe(expected.hour);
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
    expect(chip?.textContent).toContain(expected.hour);

    const column = chip?.closest('.fc-timegrid-col') ?? null;
    expect(column?.getAttribute('data-date')).toBe(expected.day);
  });
});
