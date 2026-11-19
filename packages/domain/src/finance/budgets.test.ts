import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import type { BudgetRule } from './budgets.ts';
import {
  budgetBreakdown,
  budgetMonth,
  budgetProgress,
  crossedThreshold,
  effectiveBudget,
  thresholdReached,
} from './budgets.ts';
import type { CategoryNode, CategoryTotal } from './categories.ts';

/** Tabela de casos do orçamento mensal (contrato da fase 5, 2.6). */

const categories: readonly CategoryNode[] = [
  { categoryId: 'food', name: 'Alimentação', parentId: null },
  { categoryId: 'market', name: 'Mercado', parentId: 'food' },
  { categoryId: 'transport', name: 'Transporte', parentId: null },
  { categoryId: 'fuel', name: 'Combustível', parentId: 'transport' },
  { categoryId: 'health', name: 'Saúde', parentId: null },
];

const rules: readonly BudgetRule[] = [
  { categoryId: 'food', month: null, startMonth: '2026-01', amountCents: 80_000 },
  { categoryId: 'food', month: null, startMonth: '2026-06', amountCents: 100_000 },
  { categoryId: 'food', month: '2026-03', startMonth: '2026-01', amountCents: 50_000 },
  { categoryId: 'transport', month: null, startMonth: '2026-01', amountCents: 20_000 },
];

const totals: readonly CategoryTotal[] = [
  { categoryId: 'market', totalCents: 30_000 },
  { categoryId: 'food', totalCents: 1_000 },
  { categoryId: 'fuel', totalCents: 15_000 },
  { categoryId: 'transport', totalCents: 5_000 },
];

describe('orçamento: effectiveBudget', () => {
  const cases: readonly {
    readonly name: string;
    readonly categoryId: string;
    readonly month: string;
    readonly expected: number | null;
  }[] = [
    { name: 'padrão no primeiro mês', categoryId: 'food', month: '2026-01', expected: 80_000 },
    {
      name: 'padrão vale nos meses seguintes',
      categoryId: 'food',
      month: '2026-02',
      expected: 80_000,
    },
    {
      name: 'ajuste do mês vence o padrão',
      categoryId: 'food',
      month: '2026-03',
      expected: 50_000,
    },
    {
      name: 'mês depois do ajuste volta ao padrão',
      categoryId: 'food',
      month: '2026-04',
      expected: 80_000,
    },
    {
      name: 'padrão novo com startMonth posterior',
      categoryId: 'food',
      month: '2026-06',
      expected: 100_000,
    },
    {
      name: 'antes do startMonth não há orçamento',
      categoryId: 'food',
      month: '2025-12',
      expected: null,
    },
    { name: 'outra categoria', categoryId: 'transport', month: '2026-02', expected: 20_000 },
    { name: 'categoria sem regra', categoryId: 'health', month: '2026-02', expected: null },
  ];

  it.each(cases)('$name', ({ categoryId, month, expected }) => {
    expect(effectiveBudget(rules, categoryId, month)).toBe(expected);
  });

  it('recusa dois ajustes para a mesma categoria no mês', () => {
    const duplicated: readonly BudgetRule[] = [
      ...rules,
      { categoryId: 'food', month: '2026-03', startMonth: '2026-01', amountCents: 45_000 },
    ];
    expect(() => effectiveBudget(duplicated, 'food', '2026-03')).toThrow(ValidationError);
  });

  it('recusa mês e valor inválidos', () => {
    expect(() => effectiveBudget(rules, 'food', '2026-13')).toThrow(ValidationError);
    expect(() =>
      effectiveBudget(
        [{ categoryId: 'food', month: null, startMonth: '2026-01', amountCents: -1 }],
        'food',
        '2026-01',
      ),
    ).toThrow(ValidationError);
  });
});

describe('orçamento: budgetBreakdown (regra única, REV-5-21)', () => {
  const versions: readonly BudgetRule[] = [
    { categoryId: 'food', month: null, startMonth: '2026-01', amountCents: 80_000 },
    { categoryId: 'food', month: null, startMonth: '2026-03', amountCents: 90_000 },
    { categoryId: 'food', month: '2026-05', startMonth: '2026-05', amountCents: 60_000 },
  ];

  const cases: readonly {
    readonly name: string;
    readonly month: string;
    readonly expected: {
      readonly budgetCents: number;
      readonly defaultCents: number | null;
      readonly monthCents: number | null;
    } | null;
  }[] = [
    { name: 'antes do primeiro padrão não há orçado', month: '2025-12', expected: null },
    {
      name: 'vale a versão que já começou',
      month: '2026-02',
      expected: { budgetCents: 80_000, defaultCents: 80_000, monthCents: null },
    },
    {
      name: 'a versão nova vale do mês dela em diante',
      month: '2026-03',
      expected: { budgetCents: 90_000, defaultCents: 90_000, monthCents: null },
    },
    {
      name: 'não reescreve os meses anteriores',
      month: '2026-01',
      expected: { budgetCents: 80_000, defaultCents: 80_000, monthCents: null },
    },
    {
      name: 'o ajuste do mês vence o padrão e vem separado',
      month: '2026-05',
      expected: { budgetCents: 60_000, defaultCents: 90_000, monthCents: 60_000 },
    },
    {
      name: 'depois do ajuste volta ao padrão',
      month: '2026-06',
      expected: { budgetCents: 90_000, defaultCents: 90_000, monthCents: null },
    },
  ];

  it.each(cases)('$name', ({ month, expected }) => {
    expect(budgetBreakdown(versions, 'food', month)).toEqual(expected);
  });

  it('categoria sem regra devolve nulo', () => {
    expect(budgetBreakdown(versions, 'health', '2026-03')).toBeNull();
  });

  it('effectiveBudget é o budgetCents da quebra', () => {
    for (const month of ['2026-01', '2026-03', '2026-05', '2026-06']) {
      expect(effectiveBudget(versions, 'food', month)).toBe(
        budgetBreakdown(versions, 'food', month)?.budgetCents,
      );
    }
  });
});

describe('orçamento: thresholdReached', () => {
  const cases: readonly {
    readonly name: string;
    readonly spent: number;
    readonly budget: number;
    readonly expected: 80 | 100 | null;
  }[] = [
    { name: 'sem gasto', spent: 0, budget: 100_000, expected: null },
    { name: 'abaixo de oitenta por cento', spent: 79_999, budget: 100_000, expected: null },
    { name: 'exatamente oitenta por cento', spent: 80_000, budget: 100_000, expected: 80 },
    { name: 'entre oitenta e cem', spent: 99_999, budget: 100_000, expected: 80 },
    { name: 'exatamente cem por cento', spent: 100_000, budget: 100_000, expected: 100 },
    { name: 'acima de cem por cento', spent: 150_000, budget: 100_000, expected: 100 },
    { name: 'orçamento zero com gasto', spent: 1, budget: 0, expected: 100 },
    { name: 'orçamento zero sem gasto', spent: 0, budget: 0, expected: null },
  ];

  it.each(cases)('$name', ({ spent, budget, expected }) => {
    expect(thresholdReached(spent, budget)).toBe(expected);
  });
});

describe('orçamento: budgetProgress', () => {
  const cases: readonly {
    readonly name: string;
    readonly budget: number;
    readonly spent: number;
    readonly percent: number;
    readonly threshold: 80 | 100 | null;
  }[] = [
    { name: 'quase metade', budget: 100_000, spent: 45_000, percent: 45, threshold: null },
    { name: 'passou de oitenta', budget: 100_000, spent: 90_000, percent: 90, threshold: 80 },
    { name: 'estourou', budget: 100_000, spent: 110_000, percent: 110, threshold: 100 },
    { name: 'duas casas', budget: 80_000, spent: 31_000, percent: 38.75, threshold: null },
    { name: 'orçamento zero com gasto', budget: 0, spent: 5, percent: 100, threshold: 100 },
    { name: 'orçamento zero sem gasto', budget: 0, spent: 0, percent: 0, threshold: null },
  ];

  it.each(cases)('$name', ({ budget, spent, percent, threshold }) => {
    expect(budgetProgress(budget, spent)).toEqual({ percent, thresholdReached: threshold });
  });
});

describe('orçamento: crossedThreshold', () => {
  const cases: readonly {
    readonly name: string;
    readonly before: number;
    readonly after: number;
    readonly budget: number;
    readonly expected: 80 | 100 | null;
  }[] = [
    { name: 'cruzou os oitenta', before: 79_000, after: 81_000, budget: 100_000, expected: 80 },
    {
      name: 'cruzou só os oitenta numa vez',
      before: 0,
      after: 80_000,
      budget: 100_000,
      expected: 80,
    },
    { name: 'cruzou os cem', before: 81_000, after: 101_000, budget: 100_000, expected: 100 },
    {
      name: 'cruzou os dois de uma vez devolve o maior',
      before: 79_000,
      after: 101_000,
      budget: 100_000,
      expected: 100,
    },
    {
      name: 'já estava acima de tudo',
      before: 101_000,
      after: 120_000,
      budget: 100_000,
      expected: null,
    },
    { name: 'gasto caiu', before: 90_000, after: 85_000, budget: 100_000, expected: null },
    { name: 'orçamento zero com o primeiro gasto', before: 0, after: 1, budget: 0, expected: 100 },
  ];

  it.each(cases)('$name', ({ before, after, budget, expected }) => {
    expect(crossedThreshold(before, after, budget)).toBe(expected);
  });
});

describe('orçamento: budgetMonth', () => {
  it('monta o painel com orçado, gasto, progresso e limiar', () => {
    expect(budgetMonth({ month: '2026-01', categories, rules, totals })).toEqual({
      month: '2026-01',
      items: [
        {
          categoryId: 'food',
          categoryName: 'Alimentação',
          budgetCents: 80_000,
          defaultCents: 80_000,
          monthCents: null,
          spentCents: 31_000,
          percent: 38.75,
          thresholdReached: null,
        },
        {
          categoryId: 'transport',
          categoryName: 'Transporte',
          budgetCents: 20_000,
          defaultCents: 20_000,
          monthCents: null,
          spentCents: 20_000,
          percent: 100,
          thresholdReached: 100,
        },
      ],
      totalBudgetCents: 100_000,
      totalSpentCents: 51_000,
    });
  });

  it('usa o ajuste do mês', () => {
    const month = budgetMonth({ month: '2026-03', categories, rules, totals });
    const food = month.items.find((item) => item.categoryId === 'food');
    expect(food).toMatchObject({
      budgetCents: 50_000,
      defaultCents: 80_000,
      monthCents: 50_000,
    });
    expect(food?.percent).toBe(62);
    expect(month.totalBudgetCents).toBe(70_000);
  });

  it('categoria com orçamento e sem gasto aparece zerada', () => {
    const withHealth: readonly BudgetRule[] = [
      ...rules,
      { categoryId: 'health', month: null, startMonth: '2026-01', amountCents: 10_000 },
    ];
    const month = budgetMonth({ month: '2026-01', categories, rules: withHealth, totals });
    const health = month.items.find((item) => item.categoryId === 'health');
    expect(health).toEqual({
      categoryId: 'health',
      categoryName: 'Saúde',
      budgetCents: 10_000,
      defaultCents: 10_000,
      monthCents: null,
      spentCents: 0,
      percent: 0,
      thresholdReached: null,
    });
  });

  it('orçamento na subcategoria usa o gasto dela, sem herdar o da mãe', () => {
    const childRule: readonly BudgetRule[] = [
      { categoryId: 'market', month: null, startMonth: '2026-01', amountCents: 40_000 },
    ];
    const month = budgetMonth({ month: '2026-01', categories, rules: childRule, totals });
    expect(month.items).toEqual([
      {
        categoryId: 'market',
        categoryName: 'Mercado',
        budgetCents: 40_000,
        defaultCents: 40_000,
        monthCents: null,
        spentCents: 30_000,
        percent: 75,
        thresholdReached: null,
      },
    ]);
  });

  it('o total não conta duas vezes a subcategoria que já está dentro da mãe orçada', () => {
    // Alimentação R$ 1.000 e Restaurantes R$ 300; R$ 200 gastos em restaurantes.
    const withChild: readonly BudgetRule[] = [
      { categoryId: 'food', month: null, startMonth: '2026-01', amountCents: 100_000 },
      { categoryId: 'market', month: null, startMonth: '2026-01', amountCents: 30_000 },
    ];
    const month = budgetMonth({
      month: '2026-01',
      categories,
      rules: withChild,
      totals: [{ categoryId: 'market', totalCents: 20_000 }],
    });

    // Cada linha continua mostrando o próprio gasto: o da mãe já inclui a filha.
    expect(month.items).toMatchObject([
      { categoryId: 'food', budgetCents: 100_000, spentCents: 20_000 },
      { categoryId: 'market', budgetCents: 30_000, spentCents: 20_000 },
    ]);
    // Nos totais, a filha que já está dentro da mãe não soma de novo.
    expect(month.totalBudgetCents).toBe(100_000);
    expect(month.totalSpentCents).toBe(20_000);
  });

  it('a filha orçada conta no total quando a mãe não tem orçamento', () => {
    const childOnly: readonly BudgetRule[] = [
      { categoryId: 'market', month: null, startMonth: '2026-01', amountCents: 30_000 },
      { categoryId: 'fuel', month: null, startMonth: '2026-01', amountCents: 10_000 },
    ];
    const month = budgetMonth({
      month: '2026-01',
      categories,
      rules: childOnly,
      totals: [
        { categoryId: 'market', totalCents: 20_000 },
        { categoryId: 'transport', totalCents: 5_000 },
      ],
    });
    expect(month.totalBudgetCents).toBe(40_000);
    expect(month.totalSpentCents).toBe(20_000);
  });

  it('categoria sem regra no mês não entra', () => {
    const month = budgetMonth({ month: '2025-12', categories, rules, totals });
    expect(month.items).toEqual([]);
    expect(month.totalBudgetCents).toBe(0);
    expect(month.totalSpentCents).toBe(0);
  });

  it('recusa orçamento de categoria desconhecida', () => {
    expect(() =>
      budgetMonth({
        month: '2026-01',
        categories,
        rules: [{ categoryId: 'ghost', month: null, startMonth: '2026-01', amountCents: 1_000 }],
        totals: [],
      }),
    ).toThrow(ValidationError);
  });

  it('recusa mês inválido', () => {
    expect(() => budgetMonth({ month: '2026-13', categories, rules, totals })).toThrow(
      ValidationError,
    );
  });
});
