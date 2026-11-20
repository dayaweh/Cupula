import { describe, expect, it } from 'vitest';
import { formatBrlInput, parseBrl } from './money-input.ts';

describe('parseBrl', () => {
  it.each([
    ['45,90', 4_590],
    ['45,9', 4_590],
    ['1.500', 150_000],
    ['1.234,56', 123_456],
    ['R$ 3,00', 300],
    ['R$1.000,00', 100_000],
    [' 12 ', 1_200],
  ])('lê %s como %i centavos', (text, cents) => {
    expect(parseBrl(text)).toBe(cents);
  });

  it('aceita sinal só quando o formulário pede (2.2 e 2.3)', () => {
    expect(parseBrl('-2,10', { allowNegative: true })).toBe(-210);
    expect(parseBrl('R$ -2,10', { allowNegative: true })).toBe(-210);
    expect(parseBrl('\u22123,00', { allowNegative: true })).toBe(-300);
  });

  it('recusa ponto decimal, zero, fração longa e texto solto', () => {
    for (const text of [
      '45.90',
      '1,999',
      '1.23,45',
      'abc',
      '',
      ',50',
      '1.',
      '1,',
      '1.23',
      '1..500',
      '.500',
      '1.2.3',
      '1 500',
      '12a',
      '1.2345,00',
    ]) {
      expect(parseBrl(text), text).toBeNull();
    }
    expect(parseBrl('0')).toBeNull();
    expect(parseBrl('0,00')).toBeNull();
  });

  it('aceita zero e negativo só onde o formulário pede', () => {
    expect(parseBrl('0,00', { allowZero: true, allowNegative: true })).toBe(0);
    expect(parseBrl('-123,45', { allowZero: true, allowNegative: true })).toBe(-12_345);
    expect(parseBrl('-123,45')).toBeNull();
  });

  it('recusa valor acima do teto', () => {
    expect(parseBrl('999.999.999,99')).toBe(99_999_999_999);
    expect(parseBrl('1.000.000.000,00')).toBeNull();
  });

  it('formata para o formulário e volta ao mesmo valor', () => {
    for (const cents of [0, 5, 45_90, 123_456, 99_999_999_999, -12_345]) {
      expect(parseBrl(formatBrlInput(cents), { allowZero: true, allowNegative: true })).toBe(cents);
    }
    expect(formatBrlInput(123_456)).toBe('1.234,56');
    expect(formatBrlInput(-12_345)).toBe('-123,45');
  });
});
