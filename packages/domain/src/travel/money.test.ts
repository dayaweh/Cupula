import { describe, expect, it } from 'vitest';
import { ConflictError, ValidationError } from '../errors.ts';
import { SUM_OVERFLOW_MESSAGE } from '../finance/money.ts';
import { assertRateSafe, convertToBrl, formatOriginal, rateFromText } from './money.ts';

describe('dinheiro: convertToBrl', () => {
  it('converte € 45,00 a 6,12 em R$ 275,40', () => {
    expect(convertToBrl({ amountMinor: 4500, currency: 'EUR', rateScaled: 612_000_000 })).toBe(
      27_540,
    );
  });

  it('converte moeda de zero casas pela mesma fórmula', () => {
    expect(convertToBrl({ amountMinor: 4500, currency: 'JPY', rateScaled: 612_000_000 })).toBe(
      2_754_000,
    );
  });

  it('moeda em reais não muda o valor', () => {
    expect(convertToBrl({ amountMinor: 1234, currency: 'BRL', rateScaled: 100_000_000 })).toBe(
      1234,
    );
  });

  it('recusa moeda fora da lista, valor zero e taxa zero', () => {
    expect(() =>
      convertToBrl({ amountMinor: 100, currency: 'XPT', rateScaled: 612_000_000 }),
    ).toThrow(ValidationError);
    expect(() =>
      convertToBrl({ amountMinor: 0, currency: 'EUR', rateScaled: 612_000_000 }),
    ).toThrow(ValidationError);
    expect(() => convertToBrl({ amountMinor: 100, currency: 'EUR', rateScaled: 0 })).toThrow(
      ValidationError,
    );
  });

  it('estouro do teto de centavos responde conflito antes do banco', () => {
    expect(() =>
      convertToBrl({ amountMinor: 2_000_000_000, currency: 'EUR', rateScaled: 9_000_000_000 }),
    ).toThrow(ConflictError);
  });

  it('estouro responde conflito com a mensagem do ADR 0013', () => {
    const raised = (() => {
      try {
        convertToBrl({
          amountMinor: 99_999_999_999,
          currency: 'JPY',
          rateScaled: 9_000_000_000_000_000,
        });
        return null;
      } catch (error) {
        return error;
      }
    })();
    expect(raised).toBeInstanceOf(ConflictError);
    expect(raised).toMatchObject({ message: SUM_OVERFLOW_MESSAGE });
  });
});

describe('dinheiro: rateFromText', () => {
  it('lê a taxa com vírgula ou ponto e oito casas', () => {
    expect(rateFromText('6,12')).toBe(612_000_000);
    expect(rateFromText('6.12')).toBe(612_000_000);
    expect(rateFromText('6')).toBe(600_000_000);
    expect(rateFromText('0,00000001')).toBe(1);
    expect(rateFromText('6,12345678')).toBe(612_345_678);
  });

  it('recusa texto sem número, negativo, zero e mais de oito casas', () => {
    expect(() => rateFromText('')).toThrow(ValidationError);
    expect(() => rateFromText('abc')).toThrow(ValidationError);
    expect(() => rateFromText('-6,12')).toThrow(ValidationError);
    expect(() => rateFromText('0')).toThrow(ValidationError);
    expect(() => rateFromText('6,123456789')).toThrow(ValidationError);
  });
});

describe('dinheiro: assertRateSafe', () => {
  it('aceita inteiro positivo e recusa o resto', () => {
    expect(assertRateSafe(612_000_000)).toBe(612_000_000);
    expect(() => assertRateSafe(1.5)).toThrow(ValidationError);
    expect(() => assertRateSafe(Number.MAX_SAFE_INTEGER + 1)).toThrow(ValidationError);
    expect(() => assertRateSafe(-1)).toThrow(ValidationError);
  });
});

describe('dinheiro: formatOriginal', () => {
  it('escreve o valor original e a cotação', () => {
    expect(formatOriginal({ amountMinor: 4500, currency: 'EUR', rateScaled: 612_000_000 })).toBe(
      '€ 45,00 a R$ 6,12',
    );
  });

  it('moeda sem casas e reais com milhar', () => {
    expect(formatOriginal({ amountMinor: 4500, currency: 'JPY', rateScaled: 100_000_000 })).toBe(
      '¥ 4.500 a R$ 1',
    );
    expect(formatOriginal({ amountMinor: 123_456, currency: 'BRL', rateScaled: 100_000_000 })).toBe(
      'R$ 1.234,56 a R$ 1',
    );
  });
});
