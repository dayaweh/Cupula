import { describe, expect, it } from 'vitest';
import {
  dayPeriod,
  formatCurrency,
  formatDate,
  formatDateLong,
  formatDayLabel,
  formatNumber,
  formatPercent,
  formatRelativeDate,
  formatTime,
} from './format.ts';

// 12/11/2026 às 14:05 em São Paulo (UTC-3).
const NOW = Date.UTC(2026, 10, 12, 17, 5);
const DAY = 86_400_000;

describe('datas', () => {
  it('formata dd/mm/aaaa', () => {
    expect(formatDate(NOW)).toBe('12/11/2026');
    expect(formatDate(new Date(NOW))).toBe('12/11/2026');
  });

  it('usa o fuso de São Paulo, não o da máquina', () => {
    // 01:00 UTC de 1º de janeiro ainda é 31 de dezembro, 22:00, em São Paulo.
    const instant = Date.UTC(2026, 0, 1, 1, 0);
    expect(formatDate(instant)).toBe('31/12/2025');
    expect(formatTime(instant)).toBe('22:00');
  });

  it('formata a data longa, com e sem dia da semana', () => {
    expect(formatDateLong(NOW)).toBe('12 de novembro de 2026');
    expect(formatDateLong(NOW, { weekday: true })).toBe('quinta-feira, 12 de novembro de 2026');
  });

  it('formata a hora em 24 horas', () => {
    expect(formatTime(NOW)).toBe('14:05');
    expect(formatTime(Date.UTC(2026, 0, 1, 3, 0))).toBe('00:00');
  });

  it('recusa data inválida', () => {
    expect(() => formatDate(Number.NaN)).toThrow(RangeError);
  });
});

describe('data relativa', () => {
  it.each([
    [0, 'hoje'],
    [-1, 'ontem'],
    [1, 'amanhã'],
    [-2, 'anteontem'],
    [-3, 'há 3 dias'],
    [5, 'em 5 dias'],
    [14, 'em 2 semanas'],
    [-45, 'mês passado'],
    [60, 'em 2 meses'],
    [800, 'em 2 anos'],
  ])('%i dias → %s', (days, expected) => {
    expect(formatRelativeDate(NOW + days * DAY, NOW)).toBe(expected);
  });

  it('conta dias de calendário, não blocos de 24 horas', () => {
    // 23:30 de ontem e 00:30 de hoje (São Paulo): uma hora de distância, dias diferentes.
    const lateYesterday = Date.UTC(2026, 10, 12, 2, 30);
    const earlyToday = Date.UTC(2026, 10, 12, 3, 30);
    expect(formatRelativeDate(lateYesterday, earlyToday)).toBe('ontem');
  });
});

describe('moeda', () => {
  it('parte de centavos inteiros', () => {
    expect(formatCurrency(123456)).toBe('R$ 1.234,56');
    expect(formatCurrency(0)).toBe('R$ 0,00');
    expect(formatCurrency(5)).toBe('R$ 0,05');
    expect(formatCurrency(-5)).toBe('-R$ 0,05');
    expect(formatCurrency(100000000)).toBe('R$ 1.000.000,00');
  });

  it('recusa valor quebrado', () => {
    expect(() => formatCurrency(12.5)).toThrow(RangeError);
    expect(() => formatCurrency(Number.NaN)).toThrow(RangeError);
  });
});

describe('números', () => {
  it('formata número e percentual em pt-BR', () => {
    expect(formatNumber(18400.5)).toBe('18.400,5');
    expect(formatNumber(3.14159, { maximumFractionDigits: 2 })).toBe('3,14');
    expect(formatPercent(0.256)).toBe('25,6%');
    expect(formatPercent(1)).toBe('100%');
    expect(formatPercent(0.3333, { maximumFractionDigits: 0 })).toBe('33%');
  });
});

describe('período do dia', () => {
  it('segue a hora de São Paulo', () => {
    expect(dayPeriod(Date.UTC(2026, 10, 12, 8, 0))).toBe('morning'); // 05:00
    expect(dayPeriod(Date.UTC(2026, 10, 12, 14, 59))).toBe('morning'); // 11:59
    expect(dayPeriod(Date.UTC(2026, 10, 12, 15, 0))).toBe('afternoon'); // 12:00
    expect(dayPeriod(Date.UTC(2026, 10, 12, 21, 0))).toBe('evening'); // 18:00
    expect(dayPeriod(Date.UTC(2026, 10, 12, 7, 59))).toBe('evening'); // 04:59
  });
});

describe('formatDayLabel', () => {
  it('perto de hoje, relativo', () => {
    expect(formatDayLabel(NOW, NOW)).toBe('hoje');
    expect(formatDayLabel(NOW + DAY, NOW)).toBe('amanhã');
    expect(formatDayLabel(NOW - DAY, NOW)).toBe('ontem');
  });

  it('nos próximos dias, o dia da semana', () => {
    // 12/11/2026 é quinta-feira.
    expect(formatDayLabel(NOW + 2 * DAY, NOW)).toBe('sábado');
    expect(formatDayLabel(NOW + 6 * DAY, NOW)).toBe('quarta-feira');
  });

  it('mais longe ou no passado, a data; o ano só quando muda', () => {
    expect(formatDayLabel(NOW + 8 * DAY, NOW)).toBe('20 de nov.');
    expect(formatDayLabel(NOW - 3 * DAY, NOW)).toBe('9 de nov.');
    expect(formatDayLabel(NOW + 60 * DAY, NOW)).toBe('11 de jan. de 2027');
  });
});
