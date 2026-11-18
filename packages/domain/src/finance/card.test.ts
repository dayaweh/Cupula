import { addDays, daysBetween, parseDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';
import { describe, expect, it } from 'vitest';
import { installmentMonths, statementDates, statementFor, statementState } from './card.ts';

/** Tabela de casos da fatura do cartão (contrato da fase 5, 2.4). */

describe('cartão: statementFor', () => {
  const cases: readonly {
    readonly name: string;
    readonly day: string;
    readonly closingDay: number;
    readonly dueDay: number;
    readonly expected: string;
  }[] = [
    {
      name: 'compra antes do fechamento',
      day: '2026-01-02',
      closingDay: 3,
      dueDay: 10,
      expected: '2026-01',
    },
    {
      name: 'compra no dia exato do fechamento fica na fatura do mês',
      day: '2026-01-03',
      closingDay: 3,
      dueDay: 10,
      expected: '2026-01',
    },
    {
      name: 'compra no dia seguinte ao fechamento vai para a fatura seguinte',
      day: '2026-01-04',
      closingDay: 3,
      dueDay: 10,
      expected: '2026-02',
    },
    {
      name: 'virada de ano em dezembro antes do fechamento',
      day: '2026-12-03',
      closingDay: 3,
      dueDay: 10,
      expected: '2026-12',
    },
    {
      name: 'virada de ano em dezembro depois do fechamento',
      day: '2026-12-04',
      closingDay: 3,
      dueDay: 10,
      expected: '2027-01',
    },
    {
      name: 'fevereiro com fechamento no dia 28',
      day: '2026-02-28',
      closingDay: 28,
      dueDay: 5,
      expected: '2026-03',
    },
    {
      name: 'primeiro dia de março já é a fatura seguinte',
      day: '2026-03-01',
      closingDay: 28,
      dueDay: 5,
      expected: '2026-04',
    },
    {
      name: 'vencimento antes do fechamento vence no mês seguinte',
      day: '2026-01-05',
      closingDay: 20,
      dueDay: 10,
      expected: '2026-02',
    },
    {
      name: 'vencimento antes do fechamento no dia exato',
      day: '2026-01-20',
      closingDay: 20,
      dueDay: 10,
      expected: '2026-02',
    },
    {
      name: 'vencimento antes do fechamento depois do dia 20',
      day: '2026-01-21',
      closingDay: 20,
      dueDay: 10,
      expected: '2026-03',
    },
    {
      name: 'vencimento antes do fechamento na virada de ano',
      day: '2026-12-21',
      closingDay: 20,
      dueDay: 10,
      expected: '2027-02',
    },
    {
      name: 'fechamento no dia 1 e vencimento no dia 2',
      day: '2026-01-01',
      closingDay: 1,
      dueDay: 2,
      expected: '2026-01',
    },
    {
      name: 'vencimento um dia antes do fechamento',
      day: '2026-02-27',
      closingDay: 28,
      dueDay: 27,
      expected: '2026-03',
    },
    {
      name: 'vencimento igual ao fechamento',
      day: '2026-02-28',
      closingDay: 28,
      dueDay: 28,
      expected: '2026-03',
    },
  ];

  it.each(cases)('$name', ({ day, closingDay, dueDay, expected }) => {
    expect(statementFor(day, closingDay, dueDay)).toBe(expected);
  });

  const invalidDays: readonly {
    readonly name: string;
    readonly closingDay: number;
    readonly dueDay: number;
  }[] = [
    { name: 'fechamento zero', closingDay: 0, dueDay: 10 },
    { name: 'fechamento 29', closingDay: 29, dueDay: 10 },
    { name: 'vencimento 29', closingDay: 3, dueDay: 29 },
    { name: 'fechamento fracionário', closingDay: 3.5, dueDay: 10 },
    { name: 'vencimento zero', closingDay: 3, dueDay: 0 },
  ];

  it.each(invalidDays)('recusa $name', ({ closingDay, dueDay }) => {
    expect(() => statementFor('2026-01-10', closingDay, dueDay)).toThrow(ValidationError);
  });

  it('recusa dia de compra inválido', () => {
    expect(() => statementFor('2026-02-30', 3, 10)).toThrow(ValidationError);
  });
});

describe('cartão: statementDates', () => {
  const cases: readonly {
    readonly name: string;
    readonly month: string;
    readonly closingDay: number;
    readonly dueDay: number;
    readonly closingDate: string;
    readonly dueDate: string;
  }[] = [
    {
      name: 'fechamento antes do vencimento',
      month: '2026-01',
      closingDay: 3,
      dueDay: 10,
      closingDate: '2026-01-03',
      dueDate: '2026-01-10',
    },
    {
      name: 'virada de ano no mês da fatura',
      month: '2027-01',
      closingDay: 3,
      dueDay: 10,
      closingDate: '2027-01-03',
      dueDate: '2027-01-10',
    },
    {
      name: 'vencimento antes do fechamento fecha no mês anterior',
      month: '2026-02',
      closingDay: 28,
      dueDay: 5,
      closingDate: '2026-01-28',
      dueDate: '2026-02-05',
    },
    {
      name: 'virada de ano para trás',
      month: '2026-01',
      closingDay: 20,
      dueDay: 10,
      closingDate: '2025-12-20',
      dueDate: '2026-01-10',
    },
    {
      name: 'fevereiro bissexto com fechamento 28',
      month: '2024-03',
      closingDay: 28,
      dueDay: 5,
      closingDate: '2024-02-28',
      dueDate: '2024-03-05',
    },
    {
      name: 'fechamento e vencimento iguais',
      month: '2026-03',
      closingDay: 28,
      dueDay: 28,
      closingDate: '2026-02-28',
      dueDate: '2026-03-28',
    },
    {
      name: 'fechamento no dia 1',
      month: '2026-01',
      closingDay: 1,
      dueDay: 2,
      closingDate: '2026-01-01',
      dueDate: '2026-01-02',
    },
  ];

  it.each(cases)('$name', ({ month, closingDay, dueDay, closingDate, dueDate }) => {
    expect(statementDates(month, closingDay, dueDay)).toEqual({ closingDate, dueDate });
  });

  it('propriedade: toda compra do ano cai na fatura cujas datas a contêm', () => {
    for (const closingDay of [1, 3, 10, 20, 28]) {
      for (const dueDay of [1, 5, 10, 20, 28]) {
        let day = '2026-01-01';
        while (day <= '2026-12-31') {
          const statementMonth = statementFor(day, closingDay, dueDay);
          const dates = statementDates(statementMonth, closingDay, dueDay);
          // O fechamento é sempre depois do dia da compra (inclusive no mesmo dia).
          expect(dates.closingDate >= day).toBe(true);
          // O vencimento é sempre depois do fechamento, e no mês da fatura.
          expect(dates.dueDate > dates.closingDate).toBe(true);
          expect(dates.dueDate.slice(0, 7)).toBe(statementMonth);
          // Comprar no dia do fechamento pertence à mesma fatura.
          expect(statementFor(dates.closingDate, closingDay, dueDay)).toBe(statementMonth);
          // Comprar no dia seguinte ao fechamento pertence à fatura seguinte.
          expect(statementFor(addDays(dates.closingDate, 1), closingDay, dueDay)).not.toBe(
            statementMonth,
          );
          expect(daysBetween(day, dates.dueDate)).toBeGreaterThanOrEqual(0);
          day = addDays(day, 1);
        }
      }
    }
  });

  it('round-trip mantém o mês do vencimento', () => {
    const day = '2026-06-15';
    const month = statementFor(day, 10, 20);
    const dates = statementDates(month, 10, 20);
    expect(parseDay(dates.dueDate).month).toBe(parseDay(`${month}-01`).month);
    expect(dates.closingDate.slice(0, 7)).toBe(month);
  });
});

describe('cartão: statementState', () => {
  const base = {
    totalCents: 10_000,
    paidCents: 0,
    closingDate: '2026-01-10',
    dueDate: '2026-01-20',
  };

  const cases: readonly {
    readonly name: string;
    readonly totalCents: number;
    readonly paidCents: number;
    readonly today: string;
    readonly expected: string;
  }[] = [
    {
      name: 'aberta antes do fechamento',
      totalCents: 10_000,
      paidCents: 0,
      today: '2026-01-05',
      expected: 'open',
    },
    {
      name: 'aberta no próprio dia do fechamento',
      totalCents: 10_000,
      paidCents: 0,
      today: '2026-01-10',
      expected: 'open',
    },
    {
      name: 'fechada no dia seguinte ao fechamento',
      totalCents: 10_000,
      paidCents: 0,
      today: '2026-01-11',
      expected: 'closed',
    },
    {
      name: 'paga integralmente',
      totalCents: 10_000,
      paidCents: 10_000,
      today: '2026-01-05',
      expected: 'paid',
    },
    {
      name: 'paga com sobra',
      totalCents: 10_000,
      paidCents: 12_000,
      today: '2026-01-25',
      expected: 'paid',
    },
    {
      name: 'parcialmente paga',
      totalCents: 10_000,
      paidCents: 4_000,
      today: '2026-01-15',
      expected: 'partial',
    },
    {
      name: 'parcialmente paga no dia do vencimento',
      totalCents: 10_000,
      paidCents: 4_000,
      today: '2026-01-20',
      expected: 'partial',
    },
    {
      name: 'vencida sem pagamento',
      totalCents: 10_000,
      paidCents: 0,
      today: '2026-01-21',
      expected: 'overdue',
    },
    {
      name: 'vencida com pagamento parcial',
      totalCents: 10_000,
      paidCents: 4_000,
      today: '2026-01-21',
      expected: 'overdue',
    },
    {
      name: 'fatura sem compras depois do fechamento não vence',
      totalCents: 0,
      paidCents: 0,
      today: '2026-02-01',
      expected: 'closed',
    },
    {
      name: 'fatura sem compras antes do fechamento',
      totalCents: 0,
      paidCents: 0,
      today: '2026-01-05',
      expected: 'open',
    },
  ];

  it.each(cases)('$name', ({ totalCents, paidCents, today, expected }) => {
    expect(statementState({ ...base, totalCents, paidCents, today })).toBe(expected);
  });

  it('recusa valores negativos ou fracionários', () => {
    expect(() =>
      statementState({ ...base, totalCents: -1, paidCents: 0, today: '2026-01-05' }),
    ).toThrow(ValidationError);
    expect(() =>
      statementState({ ...base, totalCents: 10.5, paidCents: 0, today: '2026-01-05' }),
    ).toThrow(ValidationError);
  });

  it('recusa vencimento antes do fechamento', () => {
    expect(() =>
      statementState({
        totalCents: 10_000,
        paidCents: 0,
        closingDate: '2026-01-20',
        dueDate: '2026-01-10',
        today: '2026-01-05',
      }),
    ).toThrow(ValidationError);
  });
});

describe('cartão: installmentMonths', () => {
  const cases: readonly {
    readonly name: string;
    readonly firstMonth: string;
    readonly count: number;
    readonly expected: readonly string[];
  }[] = [
    {
      name: 'três parcelas na virada do ano',
      firstMonth: '2026-11',
      count: 3,
      expected: ['2026-11', '2026-12', '2027-01'],
    },
    { name: 'uma parcela', firstMonth: '2026-01', count: 1, expected: ['2026-01'] },
    {
      name: 'dez parcelas',
      firstMonth: '2026-05',
      count: 10,
      expected: [
        '2026-05',
        '2026-06',
        '2026-07',
        '2026-08',
        '2026-09',
        '2026-10',
        '2026-11',
        '2026-12',
        '2027-01',
        '2027-02',
      ],
    },
  ];

  it.each(cases)('$name', ({ firstMonth, count, expected }) => {
    expect(installmentMonths(firstMonth, count)).toEqual([...expected]);
  });

  it('recusa quantidade zero, fracionária, acima de 48 ou mês inválido', () => {
    expect(() => installmentMonths('2026-01', 0)).toThrow(ValidationError);
    expect(() => installmentMonths('2026-01', 1.5)).toThrow(ValidationError);
    expect(() => installmentMonths('2026-01', 49)).toThrow(ValidationError);
    expect(() => installmentMonths('2026-13', 2)).toThrow(ValidationError);
  });

  it('compra de 600 reais em 3× tem três parcelas iguais', () => {
    expect(installmentMonths('2026-02', 3)).toEqual(['2026-02', '2026-03', '2026-04']);
  });
});
