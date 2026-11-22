import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import { daysOutside, daysUntil, effectiveRange, tripDays, tripDurationDays } from './dates.ts';

const LISBOA = { startDay: '2027-03-03', endDay: '2027-03-06' };
const PORTO = { startDay: '2027-03-06', endDay: '2027-03-09' };

describe('datas: effectiveRange', () => {
  it('usa a primeira e a última parada quando há paradas', () => {
    expect(effectiveRange({ startDay: null, endDay: null }, [LISBOA, PORTO])).toEqual({
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
  });

  it('sem paradas vale a ida e a volta', () => {
    expect(effectiveRange({ startDay: '2027-03-03', endDay: '2027-03-09' }, [])).toEqual({
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
  });

  it('sonho não tem datas efetivas', () => {
    expect(effectiveRange({ startDay: null, endDay: null }, [])).toBeNull();
  });
});

describe('datas: tripDays', () => {
  it('enumera um dia por dia, das pontas', () => {
    expect(tripDays({ startDay: '2027-03-03', endDay: '2027-03-06' }, 'Europe/Lisbon')).toEqual([
      '2027-03-03',
      '2027-03-04',
      '2027-03-05',
      '2027-03-06',
    ]);
  });

  it('sem datas não há dias de roteiro', () => {
    expect(tripDays(null, 'Europe/Lisbon')).toEqual([]);
  });

  it('recusa fuso desconhecido', () => {
    expect(() =>
      tripDays({ startDay: '2027-03-03', endDay: '2027-03-04' }, 'Marte/Olympus'),
    ).toThrow(ValidationError);
  });
});

describe('datas: daysOutside', () => {
  it('devolve os itens que saíram do intervalo e ignora os sem dia', () => {
    const items = [
      { id: 'a', day: '2027-03-04' },
      { id: 'b', day: '2027-03-05' },
      { id: 'c', day: '2027-03-08' },
      { id: 'd', day: '2027-03-09' },
      { id: 'e', day: null },
    ];
    expect(daysOutside({ startDay: '2027-03-03', endDay: '2027-03-07' }, items)).toEqual([
      { id: 'c', day: '2027-03-08' },
      { id: 'd', day: '2027-03-09' },
    ]);
  });

  it('viagem sem datas manda todo item datado para Sem dia', () => {
    expect(
      daysOutside(null, [
        { id: 'a', day: '2027-03-04' },
        { id: 'e', day: null },
      ]),
    ).toEqual([{ id: 'a', day: '2027-03-04' }]);
  });
});

describe('datas: duração e contagem', () => {
  it('conta os dias das duas pontas', () => {
    expect(tripDurationDays({ startDay: '2027-03-03', endDay: '2027-03-06' })).toBe(4);
    expect(tripDurationDays({ startDay: '2027-03-03', endDay: '2027-03-03' })).toBe(1);
    expect(tripDurationDays(null)).toBe(0);
  });

  it('conta quantos dias faltam para a ida', () => {
    const range = { startDay: '2027-03-03', endDay: '2027-03-09' };
    expect(daysUntil(range, '2027-02-28')).toBe(3);
    expect(daysUntil(range, '2027-03-03')).toBe(0);
    expect(daysUntil(range, '2027-03-04')).toBe(-1);
    expect(daysUntil(null, '2027-03-04')).toBeNull();
  });
});
