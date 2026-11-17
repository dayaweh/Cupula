import type { Habit } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import { archivedDay, isScheduled, scheduledDays, weekOf } from './schedule.ts';

interface HabitOverrides {
  readonly kind?: Habit['kind'];
  readonly target?: number | null;
  readonly unit?: string | null;
  readonly step?: number | null;
  readonly frequency?: Habit['frequency'];
  readonly daysOfWeek?: readonly number[] | null;
  readonly timesPerWeek?: number | null;
  readonly startDay?: string;
  readonly archivedAt?: number | null;
}

function makeHabit(overrides: HabitOverrides = {}): Habit {
  const kind = overrides.kind ?? 'check';
  const quantity = kind === 'quantity';
  return {
    id: 'habit-1',
    title: 'Hábito de teste',
    icon: null,
    lifeAreaId: null,
    kind,
    target: overrides.target === undefined ? (quantity ? 1 : null) : overrides.target,
    unit: overrides.unit === undefined ? (quantity ? 'un' : null) : overrides.unit,
    step: overrides.step === undefined ? (quantity ? 1 : null) : overrides.step,
    frequency: overrides.frequency ?? 'daily',
    daysOfWeek: overrides.daysOfWeek === undefined ? null : [...(overrides.daysOfWeek ?? [])],
    timesPerWeek: overrides.timesPerWeek === undefined ? null : overrides.timesPerWeek,
    reminderTime: null,
    startDay: overrides.startDay ?? '2026-01-01',
    archivedAt: overrides.archivedAt === undefined ? null : overrides.archivedAt,
    pageId: null,
    position: 0,
    revision: 1,
    createdAt: 0,
    updatedAt: 0,
  };
}

describe('agenda do hábito: archivedDay', () => {
  interface ArchivedDayCase {
    readonly name: string;
    readonly archivedAt: number | null;
    readonly timeZone: string;
    readonly expected: string | null;
  }

  const cases: readonly ArchivedDayCase[] = [
    {
      name: 'arquivamento no meio do dia UTC fica no mesmo dia',
      archivedAt: Date.UTC(2026, 2, 9, 12),
      timeZone: 'UTC',
      expected: '2026-03-09',
    },
    {
      name: 'arquivamento às 01:30 UTC em São Paulo conta como o dia anterior local',
      archivedAt: Date.UTC(2026, 2, 9, 1, 30),
      timeZone: 'America/Sao_Paulo',
      expected: '2026-03-08',
    },
    {
      name: 'hábito ativo não tem dia de arquivamento',
      archivedAt: null,
      timeZone: 'America/Sao_Paulo',
      expected: null,
    },
  ];

  it.each(cases)('$name', ({ archivedAt, timeZone, expected }) => {
    expect(archivedDay(makeHabit({ archivedAt }), timeZone)).toBe(expected);
  });
});

describe('agenda do hábito: isScheduled', () => {
  interface ScheduleCase {
    readonly name: string;
    readonly overrides: HabitOverrides;
    readonly day: string;
    readonly timeZone?: string;
    readonly expected: boolean;
  }

  const cases: readonly ScheduleCase[] = [
    {
      name: 'daily no dia de início',
      overrides: { startDay: '2026-03-09' },
      day: '2026-03-09',
      expected: true,
    },
    {
      name: 'daily antes do início',
      overrides: { startDay: '2026-03-09' },
      day: '2026-03-08',
      expected: false,
    },
    {
      name: 'daily depois do início',
      overrides: { startDay: '2026-03-09' },
      day: '2026-03-15',
      expected: true,
    },
    {
      name: 'weekdays no dia marcado (segunda)',
      overrides: { frequency: 'weekdays', daysOfWeek: [1, 3], startDay: '2026-03-01' },
      day: '2026-03-09',
      expected: true,
    },
    {
      name: 'weekdays em dia não marcado (terça)',
      overrides: { frequency: 'weekdays', daysOfWeek: [1, 3], startDay: '2026-03-01' },
      day: '2026-03-10',
      expected: false,
    },
    {
      name: 'weekly agenda qualquer dia da semana',
      overrides: { frequency: 'weekly', timesPerWeek: 3, startDay: '2026-03-09' },
      day: '2026-03-11',
      expected: true,
    },
    {
      name: 'arquivado no próprio dia do arquivamento ainda está agendado',
      overrides: { archivedAt: Date.UTC(2026, 2, 9, 12) },
      day: '2026-03-09',
      expected: true,
    },
    {
      name: 'arquivado no dia seguinte não está agendado',
      overrides: { archivedAt: Date.UTC(2026, 2, 9, 12) },
      day: '2026-03-10',
      expected: false,
    },
    {
      name: 'arquivado antes do arquivamento segue agendado',
      overrides: { archivedAt: Date.UTC(2026, 2, 9, 12) },
      day: '2026-03-08',
      expected: true,
    },
    {
      name: 'arquivamento às 01:30 UTC em São Paulo ainda agenda o dia anterior local',
      overrides: { archivedAt: Date.UTC(2026, 2, 9, 1, 30) },
      day: '2026-03-08',
      timeZone: 'America/Sao_Paulo',
      expected: true,
    },
    {
      name: 'arquivamento às 01:30 UTC em São Paulo já desagenda o dia seguinte local',
      overrides: { archivedAt: Date.UTC(2026, 2, 9, 1, 30) },
      day: '2026-03-09',
      timeZone: 'America/Sao_Paulo',
      expected: false,
    },
  ];

  it.each(cases)('$name', ({ overrides, day, timeZone, expected }) => {
    expect(isScheduled(makeHabit(overrides), day, timeZone ?? 'UTC')).toBe(expected);
  });

  it('recusa dia inexistente', () => {
    expect(() => isScheduled(makeHabit(), '2026-02-30', 'UTC')).toThrow(ValidationError);
  });
});

describe('agenda do hábito: weekOf', () => {
  interface WeekCase {
    readonly name: string;
    readonly day: string;
    readonly weekStartsOn: number;
    readonly from: string;
    readonly to: string;
  }

  const cases: readonly WeekCase[] = [
    {
      name: 'semana no domingo em torno de uma quarta',
      day: '2026-03-11',
      weekStartsOn: 0,
      from: '2026-03-08',
      to: '2026-03-14',
    },
    {
      name: 'semana na segunda em torno de uma quarta',
      day: '2026-03-11',
      weekStartsOn: 1,
      from: '2026-03-09',
      to: '2026-03-15',
    },
    {
      name: 'domingo é o primeiro dia da semana no domingo',
      day: '2026-03-08',
      weekStartsOn: 0,
      from: '2026-03-08',
      to: '2026-03-14',
    },
    {
      name: 'domingo é o último dia da semana na segunda',
      day: '2026-03-08',
      weekStartsOn: 1,
      from: '2026-03-02',
      to: '2026-03-08',
    },
    {
      name: 'semana que cruza o ano',
      day: '2027-01-01',
      weekStartsOn: 0,
      from: '2026-12-27',
      to: '2027-01-02',
    },
  ];

  it.each(cases)('$name', ({ day, weekStartsOn, from, to }) => {
    expect(weekOf(day, weekStartsOn)).toEqual({ from, to });
  });

  it('recusa início de semana fora de domingo a sábado', () => {
    expect(() => weekOf('2026-03-11', 7)).toThrow(ValidationError);
  });
});

describe('agenda do hábito: scheduledDays', () => {
  it('recorta pelo início do hábito', () => {
    const habit = makeHabit({ startDay: '2026-03-09' });
    expect(scheduledDays(habit, '2026-03-07', '2026-03-11', 'UTC')).toEqual([
      '2026-03-09',
      '2026-03-10',
      '2026-03-11',
    ]);
  });

  it('recorta pelo arquivamento', () => {
    const habit = makeHabit({
      startDay: '2026-03-01',
      archivedAt: Date.UTC(2026, 2, 9, 12),
    });
    expect(scheduledDays(habit, '2026-03-07', '2026-03-12', 'UTC')).toEqual([
      '2026-03-07',
      '2026-03-08',
      '2026-03-09',
    ]);
  });

  it('devolve só os dias marcados em weekdays', () => {
    const habit = makeHabit({
      frequency: 'weekdays',
      daysOfWeek: [1, 3, 5],
      startDay: '2026-03-01',
    });
    expect(scheduledDays(habit, '2026-03-02', '2026-03-08', 'UTC')).toEqual([
      '2026-03-02',
      '2026-03-04',
      '2026-03-06',
    ]);
  });

  it('weekly agenda todos os dias', () => {
    const habit = makeHabit({ frequency: 'weekly', timesPerWeek: 2, startDay: '2026-03-01' });
    expect(scheduledDays(habit, '2026-03-02', '2026-03-04', 'UTC')).toEqual([
      '2026-03-02',
      '2026-03-03',
      '2026-03-04',
    ]);
  });

  it('devolve vazio quando a janela inteira está depois do arquivamento', () => {
    const habit = makeHabit({ archivedAt: Date.UTC(2026, 2, 9, 12) });
    expect(scheduledDays(habit, '2026-03-10', '2026-03-12', 'UTC')).toEqual([]);
  });

  it('devolve vazio quando a janela inteira está antes do início', () => {
    const habit = makeHabit({ startDay: '2026-03-09' });
    expect(scheduledDays(habit, '2026-03-01', '2026-03-08', 'UTC')).toEqual([]);
  });

  it('resolve o arquivamento no fuso: 01:30 UTC em São Paulo é o dia anterior', () => {
    const habit = makeHabit({
      startDay: '2026-03-01',
      archivedAt: Date.UTC(2026, 2, 9, 1, 30),
    });
    expect(scheduledDays(habit, '2026-03-07', '2026-03-10', 'America/Sao_Paulo')).toEqual([
      '2026-03-07',
      '2026-03-08',
    ]);
  });

  it('recusa janela invertida', () => {
    expect(() => scheduledDays(makeHabit(), '2026-03-10', '2026-03-09', 'UTC')).toThrow(
      ValidationError,
    );
  });
});
