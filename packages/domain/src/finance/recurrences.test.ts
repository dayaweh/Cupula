import { describe, expect, it } from 'vitest';
import { MONEY_MAX_CENTS } from '@cupula/contracts';
import { ValidationError } from '../errors.ts';
import type { FinanceRecurrenceSeries } from './recurrences.ts';
import { nextOccurrence, occurrences, recurrenceCost, reminderDays } from './recurrences.ts';

function series(overrides: Partial<FinanceRecurrenceSeries> = {}): FinanceRecurrenceSeries {
  return {
    rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
    startDay: '2026-01-05',
    endDay: null,
    exceptions: [],
    pausedFrom: null,
    timeZone: 'America/Sao_Paulo',
    ...overrides,
  };
}

describe('recorrências: occurrences', () => {
  const cases: readonly {
    readonly name: string;
    readonly input: FinanceRecurrenceSeries;
    readonly from: string;
    readonly to: string;
    readonly expected: readonly string[];
  }[] = [
    {
      name: 'semanal de segunda-feira',
      input: series({ rrule: 'FREQ=WEEKLY', startDay: '2026-01-05' }),
      from: '2026-01-01',
      to: '2026-01-31',
      expected: ['2026-01-05', '2026-01-12', '2026-01-19', '2026-01-26'],
    },
    {
      name: 'semanal com intervalo de duas semanas',
      input: series({ rrule: 'FREQ=WEEKLY;INTERVAL=2', startDay: '2026-01-05' }),
      from: '2026-01-01',
      to: '2026-02-28',
      expected: ['2026-01-05', '2026-01-19', '2026-02-02', '2026-02-16'],
    },
    {
      name: 'mensal no dia 5',
      input: series(),
      from: '2026-01-01',
      to: '2026-03-31',
      expected: ['2026-01-05', '2026-02-05', '2026-03-05'],
    },
    {
      name: 'mensal no dia 31 cai no último dia do mês',
      input: series({ rrule: 'FREQ=MONTHLY;BYMONTHDAY=31', startDay: '2026-01-31' }),
      from: '2026-01-01',
      to: '2026-06-30',
      expected: [
        '2026-01-31',
        '2026-02-28',
        '2026-03-31',
        '2026-04-30',
        '2026-05-31',
        '2026-06-30',
      ],
    },
    {
      name: 'mensal sem BYMONTHDAY começando no dia 31 também cai no último dia',
      input: series({ rrule: 'FREQ=MONTHLY', startDay: '2026-01-31' }),
      from: '2026-01-01',
      to: '2026-04-30',
      expected: ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'],
    },
    {
      name: 'mensal no dia 31 com intervalo de dois meses',
      input: series({ rrule: 'FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=31', startDay: '2026-01-31' }),
      from: '2026-01-01',
      to: '2026-06-30',
      expected: ['2026-01-31', '2026-03-31', '2026-05-31'],
    },
    {
      name: 'mensal no dia 30 cai no último dia de fevereiro',
      input: series({ rrule: 'FREQ=MONTHLY;BYMONTHDAY=30', startDay: '2026-01-30' }),
      from: '2026-01-01',
      to: '2026-04-30',
      expected: ['2026-01-30', '2026-02-28', '2026-03-30', '2026-04-30'],
    },
    {
      name: 'mensal sem BYMONTHDAY começando no dia 30 também cai no último dia',
      input: series({ rrule: 'FREQ=MONTHLY', startDay: '2026-01-30' }),
      from: '2026-01-01',
      to: '2026-04-30',
      expected: ['2026-01-30', '2026-02-28', '2026-03-30', '2026-04-30'],
    },
    {
      name: 'mensal no dia 29 cai no dia 28 de fevereiro comum e no 29 de bissexto',
      input: series({ rrule: 'FREQ=MONTHLY;BYMONTHDAY=29', startDay: '2027-01-29' }),
      from: '2027-01-01',
      to: '2028-03-31',
      expected: [
        '2027-01-29',
        '2027-02-28',
        '2027-03-29',
        '2027-04-29',
        '2027-05-29',
        '2027-06-29',
        '2027-07-29',
        '2027-08-29',
        '2027-09-29',
        '2027-10-29',
        '2027-11-29',
        '2027-12-29',
        '2028-01-29',
        '2028-02-29',
        '2028-03-29',
      ],
    },
    {
      name: 'mensal no dia 30 não duplica a ocorrência de fevereiro',
      input: series({ rrule: 'FREQ=MONTHLY;BYMONTHDAY=30', startDay: '2026-01-30' }),
      from: '2026-01-01',
      to: '2027-12-31',
      expected: [
        '2026-01-30',
        '2026-02-28',
        '2026-03-30',
        '2026-04-30',
        '2026-05-30',
        '2026-06-30',
        '2026-07-30',
        '2026-08-30',
        '2026-09-30',
        '2026-10-30',
        '2026-11-30',
        '2026-12-30',
        '2027-01-30',
        '2027-02-28',
        '2027-03-30',
        '2027-04-30',
        '2027-05-30',
        '2027-06-30',
        '2027-07-30',
        '2027-08-30',
        '2027-09-30',
        '2027-10-30',
        '2027-11-30',
        '2027-12-30',
      ],
    },
    {
      name: 'anual em 29 de fevereiro cai no dia 28 do ano comum',
      input: series({ rrule: 'FREQ=YEARLY', startDay: '2024-02-29' }),
      from: '2024-01-01',
      to: '2028-12-31',
      expected: ['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29'],
    },
    {
      name: 'anual em 29 de fevereiro com BYMONTHDAY e BYMONTH explícitos',
      input: series({
        rrule: 'FREQ=YEARLY;BYMONTHDAY=29;BYMONTH=2',
        startDay: '2024-02-29',
      }),
      from: '2024-01-01',
      to: '2027-12-31',
      expected: ['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28'],
    },
    {
      name: 'anual na virada do ano',
      input: series({ rrule: 'FREQ=YEARLY', startDay: '2026-12-31' }),
      from: '2026-01-01',
      to: '2028-12-31',
      expected: ['2026-12-31', '2027-12-31', '2028-12-31'],
    },
    {
      name: 'exceção pula um dia',
      input: series({ exceptions: ['2026-02-05'] }),
      from: '2026-01-01',
      to: '2026-03-31',
      expected: ['2026-01-05', '2026-03-05'],
    },
    {
      name: 'fim da série recorta as ocorrências',
      input: series({ endDay: '2026-02-28' }),
      from: '2026-01-01',
      to: '2026-06-30',
      expected: ['2026-01-05', '2026-02-05'],
    },
    {
      name: 'pausa mantém o dia da pausa',
      input: series({ pausedFrom: '2026-02-05' }),
      from: '2026-01-01',
      to: '2026-06-30',
      expected: ['2026-01-05', '2026-02-05'],
    },
    {
      name: 'janela antes do início devolve vazio',
      input: series({ startDay: '2026-06-05' }),
      from: '2026-01-01',
      to: '2026-05-31',
      expected: [],
    },
    {
      name: 'janela recortada no meio do período',
      input: series(),
      from: '2026-02-06',
      to: '2026-03-05',
      expected: ['2026-03-05'],
    },
    {
      name: 'regra com COUNT',
      input: series({ rrule: 'FREQ=MONTHLY;COUNT=3;BYMONTHDAY=5' }),
      from: '2026-01-01',
      to: '2026-12-31',
      expected: ['2026-01-05', '2026-02-05', '2026-03-05'],
    },
    {
      name: 'regra com UNTIL',
      input: series({ rrule: 'FREQ=MONTHLY;UNTIL=20260331T000000Z;BYMONTHDAY=5' }),
      from: '2026-01-01',
      to: '2026-12-31',
      expected: ['2026-01-05', '2026-02-05', '2026-03-05'],
    },
  ];

  it.each(cases)('$name', ({ input, from, to, expected }) => {
    expect(occurrences(input, from, to)).toEqual([...expected]);
  });

  it('fuso não muda o dia da série de dia inteiro', () => {
    const saoPaulo = occurrences(series(), '2026-01-01', '2026-03-31');
    const utc = occurrences(series({ timeZone: 'UTC' }), '2026-01-01', '2026-03-31');
    expect(utc).toEqual(saoPaulo);
  });

  it('respeita o teto de ocorrências da janela', () => {
    const weekly = series({ rrule: 'FREQ=WEEKLY', startDay: '2026-01-05' });
    expect(occurrences(weekly, '2026-01-01', '2026-12-31', 3)).toHaveLength(3);
  });

  it('o candidato do fim do mês não consome o teto de ocorrências de uma série longa', () => {
    const long = series({ rrule: 'FREQ=MONTHLY;BYMONTHDAY=30', startDay: '2000-01-30' });
    expect(occurrences(long, '2000-01-01', '2026-12-31')).toHaveLength(27 * 12);
    expect(occurrences(long, '2000-01-01', '2026-12-31', 100)).toHaveLength(100);
  });

  const invalid: readonly { readonly name: string; readonly input: FinanceRecurrenceSeries }[] = [
    { name: 'regra diária não é de Finanças', input: series({ rrule: 'FREQ=DAILY' }) },
    { name: 'regra inválida', input: series({ rrule: 'FREQ=MONTHLY;BYMONTHDAY=40' }) },
    { name: 'regra sem FREQ', input: series({ rrule: 'BYMONTHDAY=5' }) },
    { name: 'fim antes do início', input: series({ endDay: '2025-12-31' }) },
    { name: 'dia de início inválido', input: series({ startDay: '2026-02-30' }) },
    { name: 'exceção inválida', input: series({ exceptions: ['2026-02-30'] }) },
  ];

  it.each(invalid)('recusa $name', ({ input }) => {
    expect(() => occurrences(input, '2026-01-01', '2026-12-31')).toThrow(ValidationError);
  });

  it('recusa janela invertida', () => {
    expect(() => occurrences(series(), '2026-03-01', '2026-02-01')).toThrow(ValidationError);
  });

  it('recusa mais de 500 exceções', () => {
    const exceptions = Array.from(
      { length: 501 },
      (_, index) => `2026-01-${String((index % 28) + 1).padStart(2, '0')}`,
    );
    expect(() => occurrences(series({ exceptions }), '2026-01-01', '2026-01-31')).toThrow(
      ValidationError,
    );
  });
});

describe('recorrências: nextOccurrence', () => {
  const cases: readonly {
    readonly name: string;
    readonly input: FinanceRecurrenceSeries;
    readonly after: string;
    readonly expected: string | null;
  }[] = [
    { name: 'próximo mês no dia 5', input: series(), after: '2026-01-05', expected: '2026-02-05' },
    {
      name: 'ainda não chegou no dia 5',
      input: series(),
      after: '2026-01-04',
      expected: '2026-01-05',
    },
    {
      name: 'pula a exceção',
      input: series({ exceptions: ['2026-02-05'] }),
      after: '2026-01-05',
      expected: '2026-03-05',
    },
    {
      name: 'termina no fim da série',
      input: series({ endDay: '2026-02-28' }),
      after: '2026-02-05',
      expected: null,
    },
    {
      name: 'pausada não tem próxima',
      input: series({ pausedFrom: '2026-01-31' }),
      after: '2026-01-31',
      expected: null,
    },
    {
      name: 'pausa depois da próxima ainda devolve a próxima',
      input: series({ pausedFrom: '2026-02-05' }),
      after: '2026-01-05',
      expected: '2026-02-05',
    },
    {
      name: 'semanal',
      input: series({ rrule: 'FREQ=WEEKLY', startDay: '2026-01-05' }),
      after: '2026-01-26',
      expected: '2026-02-02',
    },
    {
      name: 'regra com COUNT termina',
      input: series({ rrule: 'FREQ=MONTHLY;COUNT=2;BYMONTHDAY=5' }),
      after: '2026-02-05',
      expected: null,
    },
    {
      name: 'mensal no dia 30 tem a próxima em fevereiro no último dia',
      input: series({ rrule: 'FREQ=MONTHLY;BYMONTHDAY=30', startDay: '2026-01-30' }),
      after: '2026-01-30',
      expected: '2026-02-28',
    },
    {
      name: 'mensal no dia 30 volta ao dia 30 depois de fevereiro',
      input: series({ rrule: 'FREQ=MONTHLY;BYMONTHDAY=30', startDay: '2026-01-30' }),
      after: '2026-02-28',
      expected: '2026-03-30',
    },
    {
      name: 'anual em 29 de fevereiro tem a próxima em 28 no ano comum',
      input: series({ rrule: 'FREQ=YEARLY', startDay: '2024-02-29' }),
      after: '2024-02-29',
      expected: '2025-02-28',
    },
  ];

  it.each(cases)('$name', ({ input, after, expected }) => {
    expect(nextOccurrence(input, after)).toBe(expected);
  });
});

describe('recorrências: recurrenceCost', () => {
  const cases: readonly {
    readonly name: string;
    readonly amountCents: number;
    readonly rrule: string;
    readonly monthlyCents: number;
    readonly annualCents: number;
  }[] = [
    {
      name: 'mensal',
      amountCents: 1_500,
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
      monthlyCents: 1_500,
      annualCents: 18_000,
    },
    {
      name: 'mensal de três em três meses',
      amountCents: 1_000,
      rrule: 'FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=5',
      monthlyCents: 333,
      annualCents: 4_000,
    },
    {
      name: 'semanal',
      amountCents: 1_000,
      rrule: 'FREQ=WEEKLY',
      monthlyCents: 4_333,
      annualCents: 52_000,
    },
    {
      name: 'semanal de duas em duas semanas',
      amountCents: 1_000,
      rrule: 'FREQ=WEEKLY;INTERVAL=2',
      monthlyCents: 2_167,
      annualCents: 26_000,
    },
    {
      name: 'anual',
      amountCents: 12_000,
      rrule: 'FREQ=YEARLY',
      monthlyCents: 1_000,
      annualCents: 12_000,
    },
    {
      name: 'anual de dois em dois anos',
      amountCents: 12_000,
      rrule: 'FREQ=YEARLY;INTERVAL=2',
      monthlyCents: 500,
      annualCents: 6_000,
    },
    {
      name: 'média pequena arredonda meio para cima',
      amountCents: 1,
      rrule: 'FREQ=YEARLY',
      monthlyCents: 0,
      annualCents: 1,
    },
  ];

  it.each(cases)('$name', ({ amountCents, rrule, monthlyCents, annualCents }) => {
    expect(recurrenceCost(amountCents, rrule)).toEqual({ monthlyCents, annualCents });
  });

  it('recusa regra diária, valor zero e regra inválida', () => {
    expect(() => recurrenceCost(1_000, 'FREQ=DAILY')).toThrow(ValidationError);
    expect(() => recurrenceCost(0, 'FREQ=MONTHLY;BYMONTHDAY=5')).toThrow(ValidationError);
    expect(() => recurrenceCost(100_000_000_000, 'FREQ=MONTHLY;BYMONTHDAY=5')).toThrow(
      ValidationError,
    );
    expect(() => recurrenceCost(1_000, 'FREQ=MONTHLY;BYMONTHDAY=40')).toThrow(ValidationError);
  });
});

describe('recorrências: reminderDays', () => {
  it('aviso dois dias antes', () => {
    expect(reminderDays(series(), '2026-01-01', '2026-01-31', 2)).toEqual([
      { remindDay: '2026-01-03', occurrenceDay: '2026-01-05' },
    ]);
  });

  it('aviso de zero dia cai no próprio dia', () => {
    expect(reminderDays(series(), '2026-01-01', '2026-01-31', 0)).toEqual([
      { remindDay: '2026-01-05', occurrenceDay: '2026-01-05' },
    ]);
  });

  it('aviso trinta dias antes alcança a ocorrência do mês seguinte', () => {
    expect(reminderDays(series(), '2026-01-01', '2026-01-31', 30)).toEqual([
      { remindDay: '2026-01-06', occurrenceDay: '2026-02-05' },
    ]);
  });

  it('respeita exceção e pausa', () => {
    expect(
      reminderDays(
        series({ exceptions: ['2026-02-05'], pausedFrom: '2026-03-31' }),
        '2026-01-01',
        '2026-03-31',
        2,
      ),
    ).toEqual([
      { remindDay: '2026-01-03', occurrenceDay: '2026-01-05' },
      { remindDay: '2026-03-03', occurrenceDay: '2026-03-05' },
    ]);
  });

  it('aviso de fevereiro de uma recorrência do dia 30', () => {
    const dayThirty = series({ rrule: 'FREQ=MONTHLY;BYMONTHDAY=30', startDay: '2026-01-30' });
    expect(reminderDays(dayThirty, '2026-01-01', '2026-02-28', 2)).toEqual([
      { remindDay: '2026-01-28', occurrenceDay: '2026-01-30' },
      { remindDay: '2026-02-26', occurrenceDay: '2026-02-28' },
    ]);
  });

  it('recusa aviso fora de 0 a 30 dias', () => {
    expect(() => reminderDays(series(), '2026-01-01', '2026-01-31', 31)).toThrow(ValidationError);
    expect(() => reminderDays(series(), '2026-01-01', '2026-01-31', -1)).toThrow(ValidationError);
    expect(() => reminderDays(series(), '2026-01-01', '2026-01-31', 1.5)).toThrow(ValidationError);
  });
});

describe('recorrências: bordas de visibilidade', () => {
  it('a ocorrência no dia do fim da série entra', () => {
    expect(occurrences(series({ endDay: '2026-03-05' }), '2026-01-01', '2026-06-30')).toEqual([
      '2026-01-05',
      '2026-02-05',
      '2026-03-05',
    ]);
  });

  it('fim no próprio dia inicial mantém uma ocorrência', () => {
    expect(occurrences(series({ endDay: '2026-01-05' }), '2026-01-01', '2026-01-31')).toEqual([
      '2026-01-05',
    ]);
  });

  it('janela de um dia só devolve a ocorrência desse dia', () => {
    expect(occurrences(series(), '2026-01-05', '2026-01-05')).toEqual(['2026-01-05']);
    expect(occurrences(series(), '2026-01-06', '2026-01-06')).toEqual([]);
  });

  it('teto de uma ocorrência é válido', () => {
    expect(occurrences(series(), '2026-01-01', '2026-03-31', 1)).toEqual(['2026-01-05']);
  });

  it('sem pausa e sem fim, a série continua', () => {
    expect(
      occurrences(series({ pausedFrom: null, endDay: null }), '2026-01-01', '2026-02-28'),
    ).toEqual(['2026-01-05', '2026-02-05']);
  });

  it('pausa depois do fim da janela não recorta nada', () => {
    expect(occurrences(series({ pausedFrom: '2026-12-01' }), '2026-01-01', '2026-02-28')).toEqual([
      '2026-01-05',
      '2026-02-05',
    ]);
  });
});

describe('recorrências: fim de mês e 29 de fevereiro', () => {
  it('dia 28 não vira último dia em mês de 30 dias', () => {
    expect(
      occurrences(
        series({ rrule: 'FREQ=MONTHLY;BYMONTHDAY=28', startDay: '2026-01-28' }),
        '2026-01-01',
        '2026-04-30',
      ),
    ).toEqual(['2026-01-28', '2026-02-28', '2026-03-28', '2026-04-28']);
  });

  it('dia 31 em fevereiro cai no 28 mesmo junto com o dia 15', () => {
    expect(
      occurrences(
        series({ rrule: 'FREQ=MONTHLY;BYMONTHDAY=15,31', startDay: '2026-01-15' }),
        '2026-01-01',
        '2026-04-30',
      ),
    ).toEqual([
      '2026-01-15',
      '2026-01-31',
      '2026-02-15',
      '2026-02-28',
      '2026-03-15',
      '2026-03-31',
      '2026-04-15',
      '2026-04-30',
    ]);
  });

  it('dia 30 cai no 29 de fevereiro bissexto', () => {
    expect(
      occurrences(
        series({ rrule: 'FREQ=MONTHLY;BYMONTHDAY=30', startDay: '2028-01-30' }),
        '2028-01-01',
        '2028-03-31',
      ),
    ).toEqual(['2028-01-30', '2028-02-29', '2028-03-30']);
  });

  it('último dia e penúltimo dia do mês pelos números negativos', () => {
    const last = series({ rrule: 'FREQ=MONTHLY;BYMONTHDAY=-1', startDay: '2026-01-31' });
    expect(occurrences(last, '2026-01-01', '2026-04-30')).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
    ]);
    const penultimate = series({
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=-2',
      startDay: '2026-01-30',
    });
    expect(occurrences(penultimate, '2026-01-01', '2026-04-30')).toEqual([
      '2026-01-30',
      '2026-02-27',
      '2026-03-30',
      '2026-04-29',
    ]);
  });

  it('dia 31 explícito com início em outro dia usa o último dia do mês', () => {
    expect(
      occurrences(
        series({ rrule: 'FREQ=MONTHLY;BYMONTHDAY=31', startDay: '2026-01-05' }),
        '2026-01-01',
        '2026-04-30',
      ),
    ).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  });

  it('anual sem BYMONTHDAY mantém o mês e o dia do início', () => {
    expect(
      occurrences(
        series({ rrule: 'FREQ=YEARLY', startDay: '2026-01-31' }),
        '2026-01-01',
        '2029-12-31',
      ),
    ).toEqual(['2026-01-31', '2027-01-31', '2028-01-31', '2029-01-31']);
  });
});

describe('recorrências: exceções e validação', () => {
  it('duas exceções seguidas pulam dois meses', () => {
    expect(nextOccurrence(series({ exceptions: ['2026-02-05', '2026-03-05'] }), '2026-01-05')).toBe(
      '2026-04-05',
    );
  });

  it('exceção repetida não duplica nem remove duas ocorrências', () => {
    expect(
      occurrences(series({ exceptions: ['2026-02-05', '2026-02-05'] }), '2026-01-01', '2026-03-31'),
    ).toEqual(['2026-01-05', '2026-03-05']);
  });

  it('quinhentas exceções são aceitas e quinhentas e uma são recusadas', () => {
    const allowed = Array.from({ length: 500 }, () => '2026-02-05');
    expect(occurrences(series({ exceptions: allowed }), '2026-01-01', '2026-03-31')).toEqual([
      '2026-01-05',
      '2026-03-05',
    ]);
    const tooMany = [...allowed, '2026-02-06'];
    expect(() => occurrences(series({ exceptions: tooMany }), '2026-01-01', '2026-01-31')).toThrow(
      'A recorrência aceita no máximo 500 exceções.',
    );
  });

  it('próxima depois da pausa não existe', () => {
    expect(nextOccurrence(series({ pausedFrom: '2026-01-31' }), '2026-02-01')).toBeNull();
  });

  it('mensagens de erro da recorrência são as que o usuário lê', () => {
    expect(() =>
      occurrences(series({ rrule: 'FREQ=WEEKLY;BYMONTHDAY=40' }), '2026-01-01', '2026-01-31'),
    ).toThrow('Recorrência inválida.');
    expect(() => occurrences(series({ rrule: 'FREQ=DAILY' }), '2026-01-01', '2026-01-31')).toThrow(
      'A recorrência financeira só aceita regra semanal, mensal ou anual.',
    );
    expect(() => occurrences(series({ endDay: '2025-12-31' }), '2026-01-01', '2026-01-31')).toThrow(
      'O fim da recorrência precisa ser no dia inicial ou depois.',
    );
    expect(() => occurrences(series(), '2026-03-01', '2026-02-01')).toThrow(
      'O fim da janela precisa ser no mesmo dia do início ou depois.',
    );
    expect(() =>
      occurrences(series({ startDay: '2026-02-30' }), '2026-01-01', '2026-01-31'),
    ).toThrow('Data inválida.');
    expect(() => occurrences(series(), '2026-02-30', '2026-03-01')).toThrow('Data inválida.');
    expect(() => occurrences(series(), '2026-01-01', '2026-02-30')).toThrow('Data inválida.');
    expect(() =>
      occurrences(series({ pausedFrom: '2026-02-30' }), '2026-01-01', '2026-01-31'),
    ).toThrow('Data inválida.');
    expect(() => nextOccurrence(series(), '2026-02-30')).toThrow('Data inválida.');
    expect(() => occurrences(series(), '2026-01-01', '2026-01-31', 0)).toThrow(
      'Teto de ocorrências inválido.',
    );
    expect(() => occurrences(series(), '2026-01-01', '2026-01-31', 1.5)).toThrow(
      'Teto de ocorrências inválido.',
    );
    expect(() => reminderDays(series(), '2026-03-01', '2026-02-01', 2)).toThrow(
      'O fim da janela precisa ser no mesmo dia do início ou depois.',
    );
    expect(() => reminderDays(series(), '2026-01-01', '2026-01-31', 31)).toThrow(
      'O aviso antecede o vencimento em 0 a 30 dias.',
    );
    expect(() => recurrenceCost(0, 'FREQ=MONTHLY;BYMONTHDAY=5')).toThrow(
      'Valor da recorrência inválido.',
    );
  });
});

describe('recorrências: custo e aviso nas bordas', () => {
  it('custo semanal de três em três semanas', () => {
    expect(recurrenceCost(1_000, 'FREQ=WEEKLY;INTERVAL=3')).toEqual({
      monthlyCents: 1_444,
      annualCents: 17_333,
    });
  });

  it('custo mensal anualizado e anual trienal', () => {
    expect(recurrenceCost(1_000, 'FREQ=MONTHLY;INTERVAL=12')).toEqual({
      monthlyCents: 83,
      annualCents: 1_000,
    });
    expect(recurrenceCost(12_000, 'FREQ=YEARLY;INTERVAL=3')).toEqual({
      monthlyCents: 333,
      annualCents: 4_000,
    });
  });

  it('meio centavo arredonda para cima', () => {
    expect(recurrenceCost(18, 'FREQ=YEARLY')).toEqual({
      monthlyCents: 2,
      annualCents: 18,
    });
  });

  it('valor no teto é aceito e um centavo acima é recusado', () => {
    expect(recurrenceCost(MONEY_MAX_CENTS, 'FREQ=YEARLY')).toEqual({
      monthlyCents: 8_333_333_333,
      annualCents: 99_999_999_999,
    });
    expect(() => recurrenceCost(MONEY_MAX_CENTS + 1, 'FREQ=YEARLY')).toThrow(
      'Valor da recorrência inválido.',
    );
  });

  it('aviso na janela de um único dia', () => {
    expect(reminderDays(series(), '2026-01-03', '2026-01-03', 2)).toEqual([
      { remindDay: '2026-01-03', occurrenceDay: '2026-01-05' },
    ]);
  });

  it('aviso usa o dia da ocorrência como referência do fim da janela', () => {
    expect(reminderDays(series(), '2026-01-01', '2026-01-03', 2)).toEqual([
      { remindDay: '2026-01-03', occurrenceDay: '2026-01-05' },
    ]);
    expect(reminderDays(series(), '2026-01-01', '2026-01-02', 2)).toEqual([]);
  });
});
