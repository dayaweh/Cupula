import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import {
  addMonths,
  dayOfMonth,
  daysInMonth,
  endOfMonth,
  monthFromIndex,
  monthIndex,
  monthOfDay,
  monthsBetween,
} from './months.ts';

/** Tabela de casos do calendário de meses (contrato da fase 5, 2.4, 2.6 e 2.8). */

describe('meses: daysInMonth e endOfMonth', () => {
  const cases: readonly {
    readonly month: string;
    readonly days: number;
    readonly lastDay: string;
  }[] = [
    { month: '2026-01', days: 31, lastDay: '2026-01-31' },
    { month: '2026-02', days: 28, lastDay: '2026-02-28' },
    { month: '2024-02', days: 29, lastDay: '2024-02-29' },
    { month: '2100-02', days: 28, lastDay: '2100-02-28' },
    { month: '2026-04', days: 30, lastDay: '2026-04-30' },
    { month: '2026-12', days: 31, lastDay: '2026-12-31' },
  ];

  it.each(cases)('$month tem $days dias e termina em $lastDay', ({ month, days, lastDay }) => {
    expect(daysInMonth(month)).toBe(days);
    expect(endOfMonth(month)).toBe(lastDay);
  });
});

describe('meses: monthIndex e monthFromIndex', () => {
  const cases: readonly { readonly month: string; readonly index: number }[] = [
    { month: '2026-01', index: 2026 * 12 },
    { month: '2026-12', index: 2026 * 12 + 11 },
    { month: '2027-01', index: 2027 * 12 },
    { month: '1000-01', index: 1000 * 12 },
    { month: '9999-12', index: 9999 * 12 + 11 },
  ];

  it.each(cases)('$month é o índice $index e volta igual', ({ month, index }) => {
    expect(monthIndex(month)).toBe(index);
    expect(monthFromIndex(index)).toBe(month);
  });
});

describe('meses: addMonths', () => {
  const cases: readonly {
    readonly name: string;
    readonly month: string;
    readonly delta: number;
    readonly expected: string;
  }[] = [
    { name: 'mês seguinte', month: '2026-01', delta: 1, expected: '2026-02' },
    { name: 'virada de ano', month: '2026-12', delta: 1, expected: '2027-01' },
    { name: 'mês anterior', month: '2026-01', delta: -1, expected: '2025-12' },
    { name: 'dois anos', month: '2026-05', delta: 24, expected: '2028-05' },
    { name: 'treze meses atrás', month: '2026-02', delta: -13, expected: '2025-01' },
    { name: 'mesmo mês', month: '2026-07', delta: 0, expected: '2026-07' },
    {
      name: 'fevereiro bissexto não muda o dia do mês',
      month: '2024-01',
      delta: 1,
      expected: '2024-02',
    },
  ];

  it.each(cases)('$name', ({ month, delta, expected }) => {
    expect(addMonths(month, delta)).toBe(expected);
  });

  it('recusa incremento fracionário', () => {
    expect(() => addMonths('2026-01', 1.5)).toThrow(ValidationError);
  });
});

describe('meses: monthOfDay e dayOfMonth', () => {
  const cases: readonly {
    readonly day: string;
    readonly month: string;
    readonly date: number;
  }[] = [
    { day: '2026-01-01', month: '2026-01', date: 1 },
    { day: '2026-12-31', month: '2026-12', date: 31 },
    { day: '2026-02-28', month: '2026-02', date: 28 },
    { day: '2024-02-29', month: '2024-02', date: 29 },
  ];

  it.each(cases)('$day pertence a $month no dia $date', ({ day, month, date }) => {
    expect(monthOfDay(day)).toBe(month);
    expect(dayOfMonth(day)).toBe(date);
  });
});

describe('meses: monthsBetween', () => {
  it('mesmo mês devolve um item', () => {
    expect(monthsBetween('2026-03', '2026-03')).toEqual(['2026-03']);
  });

  it('atravessa a virada de ano', () => {
    expect(monthsBetween('2026-11', '2027-02')).toEqual([
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
    ]);
  });

  it('janela de sessenta meses tem sessenta itens', () => {
    expect(monthsBetween('2026-01', '2030-12')).toHaveLength(60);
  });

  it('recusa fim antes do início', () => {
    expect(() => monthsBetween('2026-03', '2026-02')).toThrow(ValidationError);
  });
});

describe('meses: recusas', () => {
  const invalid: readonly { readonly name: string; readonly month: string }[] = [
    { name: 'mês treze', month: '2026-13' },
    { name: 'mês zero', month: '2026-00' },
    { name: 'mês com um dígito', month: '2026-1' },
    { name: 'ano com dois dígitos', month: '26-01' },
    { name: 'texto', month: 'abc' },
    { name: 'vazio', month: '' },
    { name: 'dia em vez de mês', month: '2026-01-01' },
  ];

  it.each(invalid)('recusa $name: "$month"', ({ month }) => {
    expect(() => monthIndex(month)).toThrow(ValidationError);
    expect(() => daysInMonth(month)).toThrow(ValidationError);
  });

  it('recusa índice fora da faixa de ano', () => {
    expect(() => monthFromIndex(999 * 12)).toThrow(ValidationError);
    expect(() => monthFromIndex(10_000 * 12)).toThrow(ValidationError);
  });
});
