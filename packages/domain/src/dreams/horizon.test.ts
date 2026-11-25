import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import { assertHorizon, horizonLabel, horizonSortKey } from './horizon.ts';

describe('horizonte: horizonLabel', () => {
  it('mostra o ano', () => {
    expect(horizonLabel({ horizon: { kind: 'year', year: 2027, day: null } }, 'pt-BR')).toBe(
      '2027',
    );
  });

  it('mostra "Algum dia"', () => {
    expect(horizonLabel({ horizon: { kind: 'someday', year: null, day: null } }, 'pt-BR')).toBe(
      'Algum dia',
    );
  });

  it('mostra a data por extenso curto', () => {
    expect(
      horizonLabel({ horizon: { kind: 'date', year: null, day: '2027-03-15' } }, 'pt-BR'),
    ).toBe('15 mar 2027');
    expect(
      horizonLabel({ horizon: { kind: 'date', year: null, day: '2025-01-05' } }, 'pt-BR'),
    ).toBe('5 jan 2025');
  });

  it('segue o idioma pedido', () => {
    expect(horizonLabel({ horizon: { kind: 'someday', year: null, day: null } }, 'en-US')).toBe(
      'Someday',
    );
    expect(
      horizonLabel({ horizon: { kind: 'date', year: null, day: '2027-03-15' } }, 'en-US'),
    ).toBe('15 Mar 2027');
  });

  it('recusa horizonte incoerente', () => {
    expect(() =>
      horizonLabel({ horizon: { kind: 'year', year: null, day: null } }, 'pt-BR'),
    ).toThrow(ValidationError);
  });
});

describe('horizonte: assertHorizon', () => {
  it('aceita ano entre 2000 e 2200', () => {
    expect(assertHorizon({ kind: 'year', year: 2027 })).toEqual({
      kind: 'year',
      year: 2027,
      day: null,
    });
    expect(assertHorizon({ kind: 'year', year: 2000 })).toEqual({
      kind: 'year',
      year: 2000,
      day: null,
    });
    expect(assertHorizon({ kind: 'year', year: 2200 })).toEqual({
      kind: 'year',
      year: 2200,
      day: null,
    });
  });

  it('recusa ano fora da faixa', () => {
    expect(() => assertHorizon({ kind: 'year', year: 1999 })).toThrow(ValidationError);
    expect(() => assertHorizon({ kind: 'year', year: 2201 })).toThrow(ValidationError);
  });

  it('ano exige o ano', () => {
    expect(() => assertHorizon({ kind: 'year' })).toThrow(ValidationError);
  });

  it('"algum dia" não tem ano nem data', () => {
    expect(assertHorizon({ kind: 'someday' })).toEqual({ kind: 'someday', year: null, day: null });
    expect(() => assertHorizon({ kind: 'someday', year: 2027 })).toThrow(ValidationError);
    expect(() => assertHorizon({ kind: 'someday', day: '2027-03-15' })).toThrow(ValidationError);
  });

  it('data exige um dia real e aceita passado', () => {
    expect(assertHorizon({ kind: 'date', day: '2027-03-15' })).toEqual({
      kind: 'date',
      year: null,
      day: '2027-03-15',
    });
    expect(assertHorizon({ kind: 'date', day: '2020-01-01' })).toEqual({
      kind: 'date',
      year: null,
      day: '2020-01-01',
    });
    expect(() => assertHorizon({ kind: 'date', day: '2027-02-30' })).toThrow(ValidationError);
    expect(() => assertHorizon({ kind: 'date' })).toThrow(ValidationError);
    expect(() => assertHorizon({ kind: 'date', day: '2027-03-15', year: 2027 })).toThrow(
      ValidationError,
    );
  });
});

describe('horizonte: horizonSortKey', () => {
  it('cola o ano no começo do ano', () => {
    expect(horizonSortKey({ kind: 'year', year: 2027, day: null })).toBe('2027-01-01');
  });

  it('a data ordena pelo dia', () => {
    expect(horizonSortKey({ kind: 'date', year: null, day: '2027-03-15' })).toBe('2027-03-15');
  });

  it('"algum dia" vai para o fim', () => {
    expect(horizonSortKey({ kind: 'someday', year: null, day: null })).toBe('9999-12-31');
  });

  it('ordena ano, data e algum dia', () => {
    const keys = [
      horizonSortKey({ kind: 'someday', year: null, day: null }),
      horizonSortKey({ kind: 'date', year: null, day: '2027-03-15' }),
      horizonSortKey({ kind: 'year', year: 2027, day: null }),
    ];
    expect([...keys].sort()).toEqual(['2027-01-01', '2027-03-15', '9999-12-31']);
  });
});
