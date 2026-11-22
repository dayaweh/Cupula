import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import { pairOf, pickRate, rateDayFor } from './rates.ts';

const ROWS = [
  { day: '2027-03-01', rateScaled: 610_000_000 },
  { day: '2027-03-03', rateScaled: 612_000_000 },
  { day: '2027-03-06', rateScaled: 615_000_000 },
];

describe('taxas: pickRate', () => {
  it('usa a cotação do dia exato', () => {
    expect(pickRate(ROWS, '2027-03-03')).toEqual({
      day: '2027-03-03',
      rateScaled: 612_000_000,
    });
  });

  it('sem o dia exato, usa o dia anterior mais próximo', () => {
    expect(pickRate(ROWS, '2027-03-04')).toEqual({
      day: '2027-03-03',
      rateScaled: 612_000_000,
    });
  });

  it('sem dia anterior, usa o dia posterior mais próximo', () => {
    expect(pickRate(ROWS, '2027-02-20')).toEqual({
      day: '2027-03-01',
      rateScaled: 610_000_000,
    });
  });

  it('sem nenhuma cotação devolve nulo', () => {
    expect(pickRate([], '2027-03-04')).toBeNull();
  });
});

describe('taxas: rateDayFor', () => {
  it('dia passado ou de hoje pede a cotação do próprio dia', () => {
    expect(rateDayFor('2027-03-04', '2027-03-10')).toBe('2027-03-04');
    expect(rateDayFor('2027-03-10', '2027-03-10')).toBe('2027-03-10');
  });

  it('dia futuro pede a cotação de hoje', () => {
    expect(rateDayFor('2027-03-20', '2027-03-10')).toBe('2027-03-10');
  });
});

describe('taxas: pairOf', () => {
  it('monta o par com o real', () => {
    expect(pairOf('EUR')).toBe('EUR-BRL');
  });

  it('reais não têm par', () => {
    expect(pairOf('BRL')).toBeNull();
  });

  it('recusa moeda fora da lista', () => {
    expect(() => pairOf('XPT')).toThrow(ValidationError);
  });
});
