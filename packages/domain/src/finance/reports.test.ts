import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import type { AccountBalanceInput, AccountMovementTotal } from './balances.ts';
import type { CategoryNode, CategoryTotal } from './categories.ts';
import {
  cashFlow,
  incomeExpenseByMonth,
  monthProjection,
  netWorthReport,
  spendingByCategory,
  topExpenses,
} from './reports.ts';

/** Tabela de casos dos seis painéis (contrato da fase 5, 2.8). */

const categories: readonly CategoryNode[] = [
  { categoryId: 'food', name: 'Alimentação', parentId: null },
  { categoryId: 'market', name: 'Mercado', parentId: 'food' },
  { categoryId: 'transport', name: 'Transporte', parentId: null },
];

describe('painéis: gastos por categoria', () => {
  const totals: readonly CategoryTotal[] = [
    { categoryId: 'market', totalCents: 30_000 },
    { categoryId: 'food', totalCents: 21_000 },
    { categoryId: 'transport', totalCents: 20_000 },
  ];

  it('agrupa a subcategoria na mãe, maior primeiro, com fatia sobre o total', () => {
    expect(spendingByCategory({ month: '2026-01', categories, totals })).toEqual({
      month: '2026-01',
      totalCents: 71_000,
      items: [
        {
          categoryId: 'food',
          categoryName: 'Alimentação',
          totalCents: 51_000,
          percent: 71.83,
          children: [{ categoryId: 'market', categoryName: 'Mercado', totalCents: 30_000 }],
        },
        {
          categoryId: 'transport',
          categoryName: 'Transporte',
          totalCents: 20_000,
          percent: 28.17,
          children: [],
        },
      ],
    });
  });

  it('mês sem gasto devolve lista vazia e total zero', () => {
    expect(spendingByCategory({ month: '2026-02', categories, totals: [] })).toEqual({
      month: '2026-02',
      totalCents: 0,
      items: [],
    });
  });

  it('recusa mês inválido e total negativo', () => {
    expect(() => spendingByCategory({ month: '2026-13', categories, totals })).toThrow(
      ValidationError,
    );
    expect(() =>
      spendingByCategory({
        month: '2026-01',
        categories,
        totals: [{ categoryId: 'food', totalCents: -1 }],
      }),
    ).toThrow(ValidationError);
  });
});

describe('painéis: receita × despesa', () => {
  it('ignora transferência e ajuste e mantém os meses zerados', () => {
    const report = incomeExpenseByMonth({
      months: ['2026-03', '2026-01', '2026-02'],
      totals: [
        { month: '2026-01', kind: 'income', totalCents: 500_000 },
        { month: '2026-01', kind: 'expense', totalCents: 200_000 },
        { month: '2026-01', kind: 'transfer', totalCents: 100_000 },
        { month: '2026-01', kind: 'adjustment', totalCents: -50_000 },
        { month: '2026-02', kind: 'income', totalCents: 500_000 },
        { month: '2026-03', kind: 'expense', totalCents: 100_000 },
        { month: '2026-04', kind: 'income', totalCents: 999_999 },
      ],
    });
    expect(report.items).toEqual([
      { month: '2026-01', incomeCents: 500_000, expenseCents: 200_000, netCents: 300_000 },
      { month: '2026-02', incomeCents: 500_000, expenseCents: 0, netCents: 500_000 },
      { month: '2026-03', incomeCents: 0, expenseCents: 100_000, netCents: -100_000 },
    ]);
  });

  it('soma os agregados repetidos do mesmo mês e tipo', () => {
    const report = incomeExpenseByMonth({
      months: ['2026-01'],
      totals: [
        { month: '2026-01', kind: 'income', totalCents: 1_000 },
        { month: '2026-01', kind: 'income', totalCents: 2_000 },
        { month: '2026-01', kind: 'expense', totalCents: 500 },
      ],
    });
    expect(report.items[0]).toEqual({
      month: '2026-01',
      incomeCents: 3_000,
      expenseCents: 500,
      netCents: 2_500,
    });
  });

  it('recusa lista vazia, mais de doze meses, mês repetido e mês inválido', () => {
    expect(() => incomeExpenseByMonth({ months: [], totals: [] })).toThrow(ValidationError);
    const thirteen = Array.from(
      { length: 13 },
      (_, index) => `2026-${String(index + 1).padStart(2, '0')}`,
    );
    expect(() => incomeExpenseByMonth({ months: thirteen, totals: [] })).toThrow(ValidationError);
    expect(() => incomeExpenseByMonth({ months: ['2026-01', '2026-01'], totals: [] })).toThrow(
      ValidationError,
    );
    expect(() => incomeExpenseByMonth({ months: ['2026-13'], totals: [] })).toThrow(
      ValidationError,
    );
  });
});

describe('painéis: evolução do patrimônio', () => {
  const accounts: readonly AccountBalanceInput[] = [
    {
      accountId: 'checking',
      kind: 'checking',
      openingBalanceCents: 100_000,
      openingDay: '2026-01-01',
      archivedDay: null,
      creditLimitCents: null,
    },
  ];

  it('devolve o fim de cada mês (reaproveita balances)', () => {
    expect(
      netWorthReport({
        accounts,
        movements: [],
        fromMonth: '2026-01',
        toMonth: '2026-03',
      }),
    ).toEqual({
      items: [
        { month: '2026-01', balanceCents: 100_000 },
        { month: '2026-02', balanceCents: 100_000 },
        { month: '2026-03', balanceCents: 100_000 },
      ],
    });
  });
});

describe('painéis: projeção do mês', () => {
  const base = {
    month: '2026-03',
    today: '2026-03-18',
    incomeCents: 500_000,
    expenseCents: 200_000,
    plannedIncomeCents: 100_000,
    plannedExpenseCents: 50_000,
    variableExpenseByMonth: [
      { month: '2025-12', totalCents: 31_000 },
      { month: '2026-01', totalCents: 31_000 },
      { month: '2026-02', totalCents: 28_000 },
    ],
  };

  it('efetivado + previsto + média diária dos últimos meses × dias restantes', () => {
    // 90 000 centavos em 90 dias = 1 000 por dia; faltam 13 dias em março.
    expect(monthProjection(base)).toEqual({
      month: '2026-03',
      today: '2026-03-18',
      incomeCents: 500_000,
      expenseCents: 200_000,
      plannedIncomeCents: 100_000,
      plannedExpenseCents: 50_000,
      variableExpenseCents: 13_000,
      projectedExpenseCents: 263_000,
      projectedBalanceCents: 337_000,
    });
  });

  it('no último dia do mês não há dias restantes', () => {
    const projection = monthProjection({ ...base, today: '2026-03-31' });
    expect(projection.variableExpenseCents).toBe(0);
    expect(projection.projectedExpenseCents).toBe(250_000);
  });

  it('mês futuro projeta o mês inteiro', () => {
    const projection = monthProjection({
      ...base,
      month: '2026-04',
      today: '2026-03-31',
      incomeCents: 0,
      expenseCents: 0,
      plannedIncomeCents: 0,
      plannedExpenseCents: 0,
    });
    expect(projection.variableExpenseCents).toBe(30_000);
  });

  it('mês passado não projeta despesa variável', () => {
    const projection = monthProjection({
      ...base,
      month: '2026-02',
      today: '2026-03-18',
      incomeCents: 0,
      expenseCents: 0,
      plannedIncomeCents: 0,
      plannedExpenseCents: 0,
    });
    expect(projection.variableExpenseCents).toBe(0);
    expect(projection.projectedBalanceCents).toBe(0);
  });

  it('sem histórico a média é zero', () => {
    const projection = monthProjection({ ...base, variableExpenseByMonth: [] });
    expect(projection.variableExpenseCents).toBe(0);
    expect(projection.projectedExpenseCents).toBe(250_000);
  });

  it('média arredonda meio para cima', () => {
    // 3 000 centavos em 90 dias = 33,33 → 33 por dia × 13 dias = 429.
    const projection = monthProjection({
      ...base,
      variableExpenseByMonth: [
        { month: '2025-12', totalCents: 1_000 },
        { month: '2026-01', totalCents: 1_000 },
        { month: '2026-02', totalCents: 1_000 },
      ],
    });
    expect(projection.variableExpenseCents).toBe(429);
  });

  it('recusa valor negativo, mais de três meses e mês inválido', () => {
    expect(() => monthProjection({ ...base, expenseCents: -1 })).toThrow(ValidationError);
    expect(() =>
      monthProjection({
        ...base,
        variableExpenseByMonth: [
          { month: '2025-12', totalCents: 1 },
          { month: '2026-01', totalCents: 1 },
          { month: '2026-02', totalCents: 1 },
          { month: '2026-03', totalCents: 1 },
        ],
      }),
    ).toThrow(ValidationError);
    expect(() => monthProjection({ ...base, month: '2026-13' })).toThrow(ValidationError);
    expect(() => monthProjection({ ...base, today: '2026-02-30' })).toThrow(ValidationError);
  });
});

describe('painéis: maiores gastos', () => {
  const expenses = [
    {
      transactionId: 'tx-1',
      day: '2026-01-05',
      description: 'Mercado',
      amountCents: 30_000,
      categoryId: 'market',
      accountId: 'checking',
    },
    {
      transactionId: 'tx-2',
      day: '2026-01-10',
      description: 'Aluguel',
      amountCents: 150_000,
      categoryId: 'housing',
      accountId: 'checking',
    },
    {
      transactionId: 'tx-3',
      day: '2026-01-20',
      description: 'Restaurante',
      amountCents: 30_000,
      categoryId: 'food',
      accountId: 'card',
    },
    {
      transactionId: 'tx-4',
      day: '2026-02-01',
      description: 'Fora do período',
      amountCents: 999_999,
      categoryId: 'food',
      accountId: 'checking',
    },
  ];

  it('ordena por valor, depois pelo dia mais recente, e corta no limite', () => {
    const report = topExpenses({ from: '2026-01-01', to: '2026-01-31', expenses });
    expect(report.items.map((item) => item.transactionId)).toEqual(['tx-2', 'tx-3', 'tx-1']);
    expect(report.from).toBe('2026-01-01');
    expect(report.to).toBe('2026-01-31');
  });

  it('respeita o limite pedido', () => {
    const report = topExpenses({
      from: '2026-01-01',
      to: '2026-01-31',
      expenses,
      limit: 1,
    });
    expect(report.items.map((item) => item.transactionId)).toEqual(['tx-2']);
  });

  it('recusa período invertido, limite fora da faixa e valor inválido', () => {
    expect(() => topExpenses({ from: '2026-02-01', to: '2026-01-01', expenses })).toThrow(
      ValidationError,
    );
    expect(() =>
      topExpenses({ from: '2026-01-01', to: '2026-01-31', expenses, limit: 11 }),
    ).toThrow(ValidationError);
    expect(() =>
      topExpenses({
        from: '2026-01-01',
        to: '2026-01-31',
        expenses: [
          {
            transactionId: 'tx-zero',
            day: '2026-01-05',
            description: 'Zero',
            amountCents: 0,
            categoryId: null,
            accountId: 'checking',
          },
        ],
      }),
    ).toThrow(ValidationError);
  });
});

describe('painéis: fluxo de caixa futuro', () => {
  const accounts: readonly AccountBalanceInput[] = [
    {
      accountId: 'checking',
      kind: 'checking',
      openingBalanceCents: 100_000,
      openingDay: '2026-01-01',
      archivedDay: null,
      creditLimitCents: null,
    },
    {
      accountId: 'wallet',
      kind: 'cash',
      openingBalanceCents: 0,
      openingDay: '2026-01-01',
      archivedDay: null,
      creditLimitCents: null,
    },
    {
      accountId: 'card',
      kind: 'credit_card',
      openingBalanceCents: 0,
      openingDay: '2026-01-01',
      archivedDay: null,
      creditLimitCents: 500_000,
    },
  ];

  const accountTotals: readonly AccountMovementTotal[] = [
    {
      accountId: 'checking',
      kind: 'income',
      side: 'single',
      totalCents: 50_000,
    },
  ];

  it('saldo dia a dia com previstos, transferências e fatura', () => {
    const report = cashFlow({
      accounts,
      accountTotals,
      from: '2026-01-02',
      to: '2026-01-10',
      items: [
        {
          day: '2026-01-03',
          kind: 'income',
          amountCents: 20_000,
          accountId: 'checking',
          transferAccountId: null,
        },
        {
          day: '2026-01-04',
          kind: 'expense',
          amountCents: 10_000,
          accountId: 'checking',
          transferAccountId: null,
        },
        {
          day: '2026-01-05',
          kind: 'transfer',
          amountCents: 5_000,
          accountId: 'checking',
          transferAccountId: 'wallet',
        },
        {
          day: '2026-01-06',
          kind: 'expense',
          amountCents: 30_000,
          accountId: 'card',
          transferAccountId: null,
        },
        {
          day: '2026-01-07',
          kind: 'transfer',
          amountCents: 20_000,
          accountId: 'checking',
          transferAccountId: 'card',
        },
        {
          day: '2026-01-12',
          kind: 'expense',
          amountCents: 999_999,
          accountId: 'checking',
          transferAccountId: null,
        },
      ],
      statementDues: [{ day: '2026-01-08', amountCents: 15_000 }],
    });

    expect(report.from).toBe('2026-01-02');
    expect(report.to).toBe('2026-01-10');
    expect(report.initialBalanceCents).toBe(150_000);
    expect(report.items).toHaveLength(9);
    expect(report.items[0]).toEqual({
      day: '2026-01-02',
      balanceCents: 150_000,
      inflowCents: 0,
      outflowCents: 0,
    });
    expect(report.items[1]).toEqual({
      day: '2026-01-03',
      balanceCents: 170_000,
      inflowCents: 20_000,
      outflowCents: 0,
    });
    expect(report.items[2]).toEqual({
      day: '2026-01-04',
      balanceCents: 160_000,
      inflowCents: 0,
      outflowCents: 10_000,
    });
    // Transferência entre contas de dinheiro não muda o saldo total.
    expect(report.items[3]).toEqual({
      day: '2026-01-05',
      balanceCents: 160_000,
      inflowCents: 0,
      outflowCents: 0,
    });
    // Despesa no cartão não tira dinheiro.
    expect(report.items[4]?.balanceCents).toBe(160_000);
    // Pagamento de fatura e vencimento saem do caixa.
    expect(report.items[5]?.balanceCents).toBe(140_000);
    expect(report.items[6]?.balanceCents).toBe(125_000);
    expect(report.items[8]).toEqual({
      day: '2026-01-10',
      balanceCents: 125_000,
      inflowCents: 0,
      outflowCents: 0,
    });
  });

  it('recorrência entra pelas ocorrências do intervalo', () => {
    const report = cashFlow({
      accounts,
      accountTotals: [],
      from: '2026-01-02',
      to: '2026-01-10',
      recurrences: [
        {
          series: {
            rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
            startDay: '2026-01-05',
            endDay: null,
            exceptions: [],
            pausedFrom: null,
            timeZone: 'America/Sao_Paulo',
          },
          kind: 'expense',
          amountCents: 1_500,
          accountId: 'checking',
          transferAccountId: null,
        },
      ],
    });
    expect(report.items[3]).toEqual({
      day: '2026-01-05',
      balanceCents: 98_500,
      inflowCents: 0,
      outflowCents: 1_500,
    });
  });

  it('ajuste previsto entra com o próprio sinal', () => {
    const report = cashFlow({
      accounts,
      accountTotals: [],
      from: '2026-01-02',
      to: '2026-01-03',
      items: [
        {
          day: '2026-01-02',
          kind: 'adjustment',
          amountCents: -1_000,
          accountId: 'checking',
          transferAccountId: null,
        },
      ],
    });
    expect(report.items[0]?.outflowCents).toBe(1_000);
    expect(report.items[0]?.balanceCents).toBe(99_000);
  });

  /*
   * QA-5-05: com a janela começando no dia de abertura das contas, o dia anterior não tem
   * saldo — a conta ainda não existia. O saldo inicial dela entra no próprio dia de abertura;
   * o de quem já existia continua no saldo de partida.
   */
  it('conta aberta no primeiro dia da janela entra com o saldo inicial no próprio dia (QA-5-05)', () => {
    const report = cashFlow({
      accounts: [
        {
          accountId: 'old',
          kind: 'checking',
          openingBalanceCents: 10_000,
          openingDay: '2026-01-01',
          archivedDay: null,
          creditLimitCents: null,
        },
        {
          accountId: 'new',
          kind: 'cash',
          openingBalanceCents: 119_900,
          openingDay: '2026-01-02',
          archivedDay: null,
          creditLimitCents: null,
        },
        {
          accountId: 'card',
          kind: 'credit_card',
          openingBalanceCents: 500_000,
          openingDay: '2026-01-02',
          archivedDay: null,
          creditLimitCents: 500_000,
        },
      ],
      accountTotals: [],
      from: '2026-01-02',
      to: '2026-01-03',
      items: [
        {
          day: '2026-01-02',
          kind: 'expense',
          amountCents: 3_990,
          accountId: 'new',
          transferAccountId: null,
        },
      ],
    });

    // O saldo de partida é o das contas que já existiam no dia anterior.
    expect(report.initialBalanceCents).toBe(10_000);
    expect(report.items[0]).toEqual({
      day: '2026-01-02',
      balanceCents: 125_910,
      inflowCents: 0,
      outflowCents: 3_990,
    });
    // Cartão não entra no caixa, nem com o saldo inicial.
    expect(report.items[1]?.balanceCents).toBe(125_910);
  });

  it('conta aberta no meio da janela entra com o saldo inicial no dia dela (QA-5-05)', () => {
    const report = cashFlow({
      accounts: [
        {
          accountId: 'checking',
          kind: 'checking',
          openingBalanceCents: 0,
          openingDay: '2026-01-01',
          archivedDay: null,
          creditLimitCents: null,
        },
        {
          accountId: 'savings',
          kind: 'investment',
          openingBalanceCents: 50_000,
          openingDay: '2026-01-05',
          archivedDay: null,
          creditLimitCents: null,
        },
      ],
      accountTotals: [],
      from: '2026-01-02',
      to: '2026-01-06',
    });

    expect(report.items.map((item) => item.balanceCents)).toEqual([0, 0, 0, 50_000, 50_000]);
  });

  it('conta aberta depois da janela não antecipa o saldo inicial (QA-5-05)', () => {
    const report = cashFlow({
      accounts: [
        {
          accountId: 'late',
          kind: 'checking',
          openingBalanceCents: 99_900,
          openingDay: '2026-01-20',
          archivedDay: null,
          creditLimitCents: null,
        },
      ],
      accountTotals: [],
      from: '2026-01-02',
      to: '2026-01-03',
    });

    expect(report.initialBalanceCents).toBe(0);
    expect(report.items.map((item) => item.balanceCents)).toEqual([0, 0]);
  });

  it('recusa janela maior que 365 dias e janela invertida', () => {
    expect(() =>
      cashFlow({ accounts, accountTotals, from: '2026-01-01', to: '2027-01-01' }),
    ).toThrow(ValidationError);
    expect(() =>
      cashFlow({ accounts, accountTotals, from: '2026-02-01', to: '2026-01-01' }),
    ).toThrow(ValidationError);
  });

  it('recusa conta desconhecida e transferência para a mesma conta', () => {
    const item = {
      day: '2026-01-03',
      kind: 'expense' as const,
      amountCents: 100,
      accountId: 'ghost',
      transferAccountId: null,
    };
    expect(() =>
      cashFlow({ accounts, accountTotals, from: '2026-01-02', to: '2026-01-03', items: [item] }),
    ).toThrow(ValidationError);
    expect(() =>
      cashFlow({
        accounts,
        accountTotals,
        from: '2026-01-02',
        to: '2026-01-03',
        items: [
          {
            day: '2026-01-03',
            kind: 'transfer',
            amountCents: 100,
            accountId: 'checking',
            transferAccountId: 'checking',
          },
        ],
      }),
    ).toThrow(ValidationError);
  });
});
