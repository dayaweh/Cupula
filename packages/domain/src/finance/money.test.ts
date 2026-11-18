import { MONEY_MAX_CENTS } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import { ConflictError, ValidationError } from '../errors.ts';
import {
  addCents,
  averageCents,
  divideCents,
  parseBrl,
  percentOf,
  splitInstallments,
  SUM_OVERFLOW_MESSAGE,
  sumCents,
} from './money.ts';

/**
 * Tabela de casos de `money.ts` (contrato da fase 5, 2.1 e 6.6): texto para centavos sem
 * ponto flutuante, resto de centavos nas parcelas, soma segura e arredondamento de média.
 */

interface ParseCase {
  readonly name: string;
  readonly text: string;
  readonly expected: number;
}

describe('dinheiro: parseBrl', () => {
  const cases: readonly ParseCase[] = [
    { name: 'vírgula decimal', text: '45,90', expected: 4_590 },
    { name: 'milhar com ponto', text: '1.500', expected: 150_000 },
    { name: 'milhar e uma casa decimal', text: '1.500,5', expected: 150_050 },
    { name: 'prefixo R$', text: 'R$ 3,00', expected: 300 },
    { name: 'prefixo sem espaço', text: 'R$1,00', expected: 100 },
    { name: 'negativo', text: '-2,10', expected: -210 },
    { name: 'negativo com R$ antes do sinal', text: 'R$ -2,10', expected: -210 },
    { name: 'negativo com R$ depois do sinal', text: '-R$ 2,10', expected: -210 },
    { name: 'menos unicode do teclado do celular', text: '\u22123,00', expected: -300 },
    { name: 'espaços nas pontas', text: '  R$ 1.234.567,89  ', expected: 123_456_789 },
    { name: 'espaço não separável', text: 'R$\u00a010,00', expected: 1_000 },
    { name: 'um centavo', text: '0,01', expected: 1 },
    { name: 'cinco reais e meio', text: '5,5', expected: 550 },
    { name: 'milhar com dois dígitos decimais', text: '1.500,05', expected: 150_005 },
    { name: 'só reais', text: '12', expected: 1_200 },
    { name: 'teto exato', text: '999.999.999,99', expected: MONEY_MAX_CENTS },
    { name: 'um milhão com ponto de milhar', text: '1.000.000', expected: 100_000_000 },
    { name: 'sinal positivo explícito', text: '+7,25', expected: 725 },
  ];

  it.each(cases)('$name: "$text" vira $expected centavos', ({ text, expected }) => {
    expect(parseBrl(text)).toBe(expected);
  });

  const rejected: readonly { readonly name: string; readonly text: string }[] = [
    { name: 'três casas decimais', text: '1,234' },
    { name: 'texto que não é número', text: 'abc' },
    { name: 'vazio', text: '' },
    { name: 'só espaços', text: '   ' },
    { name: 'só o prefixo', text: 'R$' },
    { name: 'só o sinal', text: '-' },
    { name: 'milhar com grupo de dois dígitos', text: '1.23' },
    { name: 'ponto decimal em vez de vírgula', text: '45.90' },
    { name: 'vírgula sem casas', text: '1,' },
    { name: 'vírgula sem parte inteira', text: ',50' },
    { name: 'duas vírgulas', text: '1,2,3' },
    { name: 'milhar malformado', text: '1..500' },
    { name: 'milhar começando com ponto', text: '.500' },
    { name: 'grupo de milhar curto no meio', text: '1.2.3' },
    { name: 'zero', text: '0' },
    { name: 'zero com centavos', text: '0,00' },
    { name: 'acima do teto em reais', text: '1.000.000.000,00' },
    { name: 'acima do teto com centavos', text: '999.999.999,999' },
    { name: 'espaço como separador de milhar', text: '1 500' },
    { name: 'letra no meio', text: '12a' },
    { name: 'valor fracionário de três casas no milhar', text: '1.2345,00' },
    { name: 'sinal repetido', text: '++5' },
    { name: 'sinais opostos', text: '+-5' },
    { name: 'dois sinais negativos', text: '--5' },
    { name: 'prefixo repetido', text: 'R$R$5' },
    { name: 'prefixo repetido com espaço', text: 'R$ R$ 5' },
    { name: 'zero à esquerda com milhar', text: '000.000.001' },
    { name: 'zero à esquerda com milhar curto', text: '0.500' },
  ];

  it.each(rejected)('recusa $name: "$text"', ({ text }) => {
    expect(() => parseBrl(text)).toThrow(ValidationError);
  });
});

describe('dinheiro: splitInstallments', () => {
  const cases: readonly {
    readonly name: string;
    readonly totalCents: number;
    readonly count: number;
    readonly expected: readonly number[];
  }[] = [
    { name: 'resto de um centavo na primeira', totalCents: 100, count: 3, expected: [34, 33, 33] },
    {
      name: 'divisão exata',
      totalCents: 60_000,
      count: 3,
      expected: [20_000, 20_000, 20_000],
    },
    { name: 'total menor que a quantidade', totalCents: 1, count: 3, expected: [1, 0, 0] },
    { name: 'duas parcelas', totalCents: 10, count: 2, expected: [5, 5] },
    { name: 'uma parcela', totalCents: 4_590, count: 1, expected: [4_590] },
    {
      name: 'sete parcelas de sete centavos',
      totalCents: 7,
      count: 7,
      expected: [1, 1, 1, 1, 1, 1, 1],
    },
  ];

  it.each(cases)('$name', ({ totalCents, count, expected }) => {
    expect(splitInstallments(totalCents, count)).toEqual([...expected]);
  });

  it('total máximo em 48 parcelas ainda soma o total', () => {
    const parts = splitInstallments(MONEY_MAX_CENTS, 48);
    expect(parts).toHaveLength(48);
    expect(sumCents(parts)).toBe(MONEY_MAX_CENTS);
  });

  const rejected: readonly {
    readonly name: string;
    readonly totalCents: number;
    readonly count: number;
  }[] = [
    { name: 'total zero', totalCents: 0, count: 2 },
    { name: 'total negativo', totalCents: -100, count: 2 },
    { name: 'total fracionário', totalCents: 100.5, count: 2 },
    { name: 'total acima do teto', totalCents: MONEY_MAX_CENTS + 1, count: 2 },
    { name: 'zero parcelas', totalCents: 100, count: 0 },
    { name: 'quarenta e nove parcelas', totalCents: 100, count: 49 },
    { name: 'parcelas fracionárias', totalCents: 100, count: 2.5 },
  ];

  it.each(rejected)('recusa $name', ({ totalCents, count }) => {
    expect(() => splitInstallments(totalCents, count)).toThrow(ValidationError);
  });

  it('propriedade: 1 000 totais determinísticos dividem sem perder centavo', () => {
    // Gerador congruente linear determinístico: nada de relógio, o teste é reprodutível.
    let state = 20_260_505;
    const next = (): number => {
      state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
      return state;
    };
    for (let run = 0; run < 1_000; run += 1) {
      const totalCents = (next() % 999_999_999) + 1;
      const count = (next() % 48) + 1;
      const parts = splitInstallments(totalCents, count);
      expect(parts).toHaveLength(count);
      expect(sumCents(parts)).toBe(totalCents);
      const first = parts[0] ?? 0;
      // Todas as parcelas depois da primeira são iguais; o resto (menos de um centavo por
      // parcela) fica na primeira, que por isso é a maior.
      for (let index = 1; index < parts.length; index += 1) {
        expect(parts[index]).toBe(parts[1]);
      }
      const rest = parts.length > 1 ? (parts[1] ?? 0) : first;
      expect(first).toBeGreaterThanOrEqual(rest);
      expect(first - rest).toBeLessThan(count);
    }
  });
});

describe('dinheiro: sumCents', () => {
  it('lista vazia soma zero', () => {
    expect(sumCents([])).toBe(0);
  });

  it('soma valores com sinal', () => {
    expect(sumCents([100, 250, -40])).toBe(310);
  });

  it('recusa soma que passa do inteiro seguro (409, teto da fase)', () => {
    // SEG-5-09: a soma é agregado, e o teto da fase responde conflito (409), não validação
    // (400), com mensagem fechada. O valor gravado continua válido; a soma é que não cabe.
    expect(() => sumCents([Number.MAX_SAFE_INTEGER, 1])).toThrow(ConflictError);
    expect(() => sumCents([-Number.MAX_SAFE_INTEGER, -2])).toThrow(ConflictError);
    expect(() => sumCents([Number.MAX_SAFE_INTEGER, 1])).toThrow(SUM_OVERFLOW_MESSAGE);
  });

  it('recusa valor fracionário, NaN e infinito', () => {
    expect(() => sumCents([1.5])).toThrow(ValidationError);
    expect(() => sumCents([Number.NaN])).toThrow(ValidationError);
    expect(() => sumCents([Number.POSITIVE_INFINITY])).toThrow(ValidationError);
  });

  it('addCents confere os dois lados e o resultado', () => {
    expect(addCents(1, 2)).toBe(3);
    expect(() => addCents(1.5, 2)).toThrow(ValidationError);
    expect(() => addCents(Number.MAX_SAFE_INTEGER, 1)).toThrow(ConflictError);
    expect(() => addCents(MONEY_MAX_CENTS, MONEY_MAX_CENTS)).not.toThrow();
  });
});

describe('dinheiro: divideCents e averageCents', () => {
  const cases: readonly {
    readonly name: string;
    readonly value: number;
    readonly divisor: number;
    readonly expected: number;
  }[] = [
    { name: 'meio para cima', value: 5, divisor: 2, expected: 3 },
    { name: 'meio para cima no negativo', value: -5, divisor: 2, expected: -3 },
    { name: 'dízima para baixo', value: 10, divisor: 3, expected: 3 },
    { name: 'dízima para cima', value: 11, divisor: 3, expected: 4 },
    { name: 'zero dividido', value: 0, divisor: 5, expected: 0 },
    { name: 'negativo menor que meio', value: -1, divisor: 3, expected: 0 },
    { name: 'divisão exata negativa', value: -10, divisor: 5, expected: -2 },
    { name: 'exatamente meio no negativo', value: -3, divisor: 2, expected: -2 },
  ];

  it.each(cases)('$name: $value ÷ $divisor = $expected', ({ value, divisor, expected }) => {
    expect(divideCents(value, divisor)).toBe(expected);
  });

  const rejected: readonly {
    readonly name: string;
    readonly value: number;
    readonly divisor: number;
  }[] = [
    { name: 'divisor zero', value: 10, divisor: 0 },
    { name: 'divisor negativo', value: 10, divisor: -2 },
    { name: 'divisor fracionário', value: 10, divisor: 1.5 },
    { name: 'valor fracionário', value: 10.5, divisor: 2 },
  ];

  it.each(rejected)('recusa $name', ({ value, divisor }) => {
    expect(() => divideCents(value, divisor)).toThrow(ValidationError);
  });

  const averages: readonly {
    readonly name: string;
    readonly values: readonly number[];
    readonly expected: number;
  }[] = [
    { name: 'lista vazia', values: [], expected: 0 },
    { name: 'meio para cima', values: [1, 2], expected: 2 },
    { name: 'média exata', values: [1, 1], expected: 1 },
    { name: 'dízima para cima', values: [1, 2, 2], expected: 2 },
    { name: 'média negativa', values: [-1, -2], expected: -2 },
  ];

  it.each(averages)('averageCents: $name', ({ values, expected }) => {
    expect(averageCents([...values])).toBe(expected);
  });
});

describe('dinheiro: percentOf', () => {
  const cases: readonly {
    readonly name: string;
    readonly part: number;
    readonly whole: number;
    readonly expected: number;
  }[] = [
    { name: 'um terço', part: 1, whole: 3, expected: 33.33 },
    { name: 'dois terços', part: 2, whole: 3, expected: 66.67 },
    { name: 'todo zerado', part: 5, whole: 0, expected: 0 },
    { name: 'parte zero', part: 0, whole: 10, expected: 0 },
    { name: 'total', part: 10, whole: 10, expected: 100 },
    { name: 'quase oitenta por cento', part: 799, whole: 1_000, expected: 79.9 },
    { name: 'acima do todo', part: 120, whole: 100, expected: 120 },
  ];

  it.each(cases)('$name: $part de $whole = $expected%', ({ part, whole, expected }) => {
    expect(percentOf(part, whole)).toBe(expected);
  });
});
