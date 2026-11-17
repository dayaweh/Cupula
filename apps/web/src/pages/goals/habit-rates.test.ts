import type { HabitSeriesPoint } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import { rateOfDailySeries } from './habit-rates.ts';

/*
 * Taxas do detalhe do hábito (REV-4-21): a mesma série diária serve semana, mês e ano.
 */

function point(day: string, scheduled: number, done: number): HabitSeriesPoint {
  return {
    key: day,
    from: day,
    to: day,
    value: done,
    scheduled,
    done,
    rate: scheduled === 0 ? 0 : done / scheduled,
  };
}

const SERIES: HabitSeriesPoint[] = [
  point('2026-01-01', 0, 0),
  point('2026-11-09', 1, 1),
  point('2026-11-10', 1, 0),
  point('2026-11-11', 1, 1),
  point('2026-11-12', 1, 1),
  point('2026-11-13', 1, 1),
  point('2026-11-14', 0, 0),
  point('2026-11-15', 1, 1),
  point('2026-11-16', 1, 1),
  point('2026-11-17', 1, 0),
];

describe('taxa de um recorte da série diária', () => {
  it('soma cumpridos e agendados do recorte', () => {
    expect(rateOfDailySeries(SERIES, '2026-11-15', '2026-11-17')).toEqual({
      scheduled: 3,
      done: 2,
      rate: 2 / 3,
    });
    expect(rateOfDailySeries(SERIES, '2026-11-09', '2026-11-17')).toMatchObject({
      scheduled: 8,
      done: 6,
    });
  });

  it('sem dia agendado no recorte, a taxa é 0', () => {
    expect(rateOfDailySeries(SERIES, '2026-11-14', '2026-11-14')).toEqual({
      scheduled: 0,
      done: 0,
      rate: 0,
    });
    expect(rateOfDailySeries([], '2026-11-01', '2026-11-17')).toEqual({
      scheduled: 0,
      done: 0,
      rate: 0,
    });
  });

  it('não conta ponto que cobre dias fora do recorte', () => {
    const weekly: HabitSeriesPoint = {
      key: '2026-W46',
      from: '2026-11-09',
      to: '2026-11-15',
      value: 5,
      scheduled: 7,
      done: 5,
      rate: 5 / 7,
    };
    expect(rateOfDailySeries([weekly], '2026-11-15', '2026-11-17')).toEqual({
      scheduled: 0,
      done: 0,
      rate: 0,
    });
  });
});
