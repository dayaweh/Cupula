import { describe, expect, it } from 'vitest';
import { MONEY_MAX_CENTS } from './finance.ts';
import { parseBrl } from './money.ts';

/*
 * Tabela de casos do `parseBrl` único (contrato da fase 5, seções 2.1 e 6.1).
 *
 * É a mesma tabela usada pelos dois consumidores — o domínio (`finance/money.ts`) e o
 * formulário do front (`money-input.ts`) —, para a regra não divergir entre servidor e tela.
 * Vírgula decimal, milhar com ponto, `R$`, sinal, teto e as recusas de texto malformado.
 */

function centsOf(text: string, allowZero = false, allowNegative = true): number | null {
  const result = parseBrl(text, { allowZero, allowNegative });
  return result.ok ? result.cents : null;
}

describe('parseBrl: casos aceitos', () => {
  it.each([
    ['45,90', 4_590],
    ['45,9', 4_590],
    ['1.500', 150_000],
    ['1.234,56', 123_456],
    ['1.500,5', 150_050],
    ['R$ 3,00', 300],
    ['R$1.000,00', 100_000],
    ['R$1,00', 100],
    [' 12 ', 1_200],
    ['-2,10', -210],
    ['R$ -2,10', -210],
    ['-R$ 2,10', -210],
    ['\u22123,00', -300],
    ['  R$ 1.234.567,89  ', 123_456_789],
    ['R$\u00a010,00', 1_000],
    ['0,01', 1],
    ['5,5', 550],
    ['1.500,05', 150_005],
    ['999.999.999,99', MONEY_MAX_CENTS],
    ['1.000.000', 100_000_000],
    ['+7,25', 725],
  ])('lê %s como %i centavos', (text, cents) => {
    expect(centsOf(text)).toBe(cents);
  });
});

describe('parseBrl: casos recusados', () => {
  it.each([
    '1,234',
    'abc',
    '',
    '   ',
    'R$',
    '-',
    '1.23',
    '45.90',
    '1,',
    ',50',
    '1,2,3',
    '1..500',
    '.500',
    '1.2.3',
    '0',
    '0,00',
    '1.000.000.000,00',
    '999.999.999,999',
    '1 500',
    '12a',
    '1.2345,00',
    '++5',
    '+-5',
    '--5',
    'R$R$5',
    'R$ R$ 5',
    '000.000.001',
    '00.500',
    '0.500',
  ])('recusa %s', (text) => {
    expect(centsOf(text)).toBeNull();
  });

  it('zero e negativo só passam com a opção do formulário (2.1 e 2.2)', () => {
    expect(centsOf('0,00', true, true)).toBe(0);
    expect(centsOf('-123,45', true, true)).toBe(-12_345);
    expect(centsOf('-123,45', true, false)).toBeNull();
    expect(centsOf('0,00')).toBeNull();
  });

  it('devolve a mensagem fechada quando recusa', () => {
    const result = parseBrl('abc');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toBe('Valor inválido.');
    }
  });
});
