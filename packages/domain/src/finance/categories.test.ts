import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import type { CategoryNode, CategoryTotal } from './categories.ts';
import { parentTotals, rollUpCategories } from './categories.ts';

const categories: readonly CategoryNode[] = [
  { categoryId: 'food', name: 'Alimentação', parentId: null },
  { categoryId: 'market', name: 'Mercado', parentId: 'food' },
  { categoryId: 'restaurant', name: 'Restaurante', parentId: 'food' },
  { categoryId: 'transport', name: 'Transporte', parentId: null },
  { categoryId: 'fuel', name: 'Combustível', parentId: 'transport' },
  { categoryId: 'health', name: 'Saúde', parentId: null },
];

describe('categorias: parentTotals', () => {
  it('soma a subcategoria na mãe e mantém a categoria direta', () => {
    const totals: readonly CategoryTotal[] = [
      { categoryId: 'market', totalCents: 30_000 },
      { categoryId: 'restaurant', totalCents: 20_000 },
      { categoryId: 'food', totalCents: 1_000 },
      { categoryId: 'fuel', totalCents: 15_000 },
      { categoryId: 'transport', totalCents: 5_000 },
      { categoryId: 'health', totalCents: 0 },
    ];
    const sums = parentTotals(categories, totals);
    expect(sums.get('food')).toBe(51_000);
    expect(sums.get('transport')).toBe(20_000);
    expect(sums.get('health')).toBe(0);
    expect(sums.has('market')).toBe(false);
  });

  it('mãe sem filha com gasto não aparece', () => {
    expect(parentTotals(categories, []).size).toBe(0);
  });

  it('recusa categoria desconhecida e total negativo', () => {
    expect(() => parentTotals(categories, [{ categoryId: 'ghost', totalCents: 10 }])).toThrow(
      ValidationError,
    );
    expect(() => parentTotals(categories, [{ categoryId: 'food', totalCents: -1 }])).toThrow(
      ValidationError,
    );
    expect(() => parentTotals(categories, [{ categoryId: 'food', totalCents: 1.5 }])).toThrow(
      ValidationError,
    );
  });

  it('recusa categoria repetida e subcategoria sem mãe', () => {
    expect(() =>
      parentTotals(
        [...categories, categories[0] ?? { categoryId: 'x', name: 'x', parentId: null }],
        [],
      ),
    ).toThrow(ValidationError);
    expect(() =>
      parentTotals([{ categoryId: 'orphan', name: 'Órfã', parentId: 'missing' }], []),
    ).toThrow(ValidationError);
  });
});

describe('categorias: rollUpCategories', () => {
  const totals: readonly CategoryTotal[] = [
    { categoryId: 'market', totalCents: 30_000 },
    { categoryId: 'restaurant', totalCents: 20_000 },
    { categoryId: 'food', totalCents: 1_000 },
    { categoryId: 'fuel', totalCents: 15_000 },
    { categoryId: 'transport', totalCents: 5_000 },
    { categoryId: 'health', totalCents: 0 },
  ];

  it('agrupa as subcategorias na mãe, maior primeiro', () => {
    expect(rollUpCategories(categories, totals)).toEqual([
      {
        categoryId: 'food',
        name: 'Alimentação',
        totalCents: 51_000,
        children: [
          { categoryId: 'market', name: 'Mercado', totalCents: 30_000 },
          { categoryId: 'restaurant', name: 'Restaurante', totalCents: 20_000 },
        ],
      },
      {
        categoryId: 'transport',
        name: 'Transporte',
        totalCents: 20_000,
        children: [{ categoryId: 'fuel', name: 'Combustível', totalCents: 15_000 }],
      },
    ]);
  });

  it('ordem estável no empate de valor', () => {
    const tied = rollUpCategories(categories, [
      { categoryId: 'transport', totalCents: 10_000 },
      { categoryId: 'food', totalCents: 10_000 },
    ]);
    expect(tied.map((item) => item.name)).toEqual(['Alimentação', 'Transporte']);
  });

  it('categoria mãe sem gasto e sem filha com gasto fica fora', () => {
    expect(rollUpCategories(categories, [{ categoryId: 'health', totalCents: 0 }])).toEqual([]);
  });

  it('subcategoria sozinha não vira linha própria', () => {
    const rolled = rollUpCategories(categories, [{ categoryId: 'fuel', totalCents: 5_000 }]);
    expect(rolled).toHaveLength(1);
    expect(rolled[0]?.categoryId).toBe('transport');
  });
});

describe('categorias: somas e ordem nas bordas', () => {
  it('acumula totais repetidos da mesma categoria e da mesma filha', () => {
    const sums = parentTotals(categories, [
      { categoryId: 'market', totalCents: 1_000 },
      { categoryId: 'market', totalCents: 2_000 },
      { categoryId: 'food', totalCents: 500 },
    ]);
    expect(sums.get('food')).toBe(3_500);
  });

  it('filha de filha sobe apenas um nível', () => {
    const three: readonly CategoryNode[] = [
      { categoryId: 'food', name: 'Alimentação', parentId: null },
      { categoryId: 'market', name: 'Mercado', parentId: 'food' },
      { categoryId: 'organic', name: 'Orgânicos', parentId: 'market' },
    ];
    expect(parentTotals(three, [{ categoryId: 'organic', totalCents: 700 }]).get('market')).toBe(
      700,
    );
    expect(rollUpCategories(three, [{ categoryId: 'organic', totalCents: 700 }])).toEqual([
      {
        categoryId: 'market',
        name: 'Mercado',
        totalCents: 700,
        children: [{ categoryId: 'organic', name: 'Orgânicos', totalCents: 700 }],
      },
    ]);
  });

  it('mensagens de erro de categoria são as que o usuário lê', () => {
    expect(() => parentTotals([{ categoryId: '', name: 'Vazia', parentId: null }], [])).toThrow(
      'Categoria sem identificador.',
    );
    expect(() =>
      parentTotals(
        [
          { categoryId: 'food', name: 'Alimentação', parentId: null },
          { categoryId: 'food', name: 'Outra', parentId: null },
        ],
        [],
      ),
    ).toThrow('Categoria repetida na lista.');
    expect(() =>
      parentTotals([{ categoryId: 'orphan', name: 'Órfã', parentId: 'missing' }], []),
    ).toThrow('Subcategoria sem a categoria mãe.');
    expect(() => parentTotals(categories, [{ categoryId: 'food', totalCents: 2 ** 53 }])).toThrow(
      'Total de categoria inválido.',
    );
    expect(() => parentTotals(categories, [{ categoryId: 'ghost', totalCents: 1 }])).toThrow(
      'Total de categoria desconhecida.',
    );
    expect(() =>
      rollUpCategories(categories, [{ categoryId: 'food', totalCents: Number.NaN }]),
    ).toThrow('Total de categoria inválido.');
  });

  it('ordena por valor decrescente e desempata pelo nome', () => {
    const rolled = rollUpCategories(categories, [
      { categoryId: 'food', totalCents: 1_000 },
      { categoryId: 'transport', totalCents: 3_000 },
    ]);
    expect(rolled.map((item) => item.categoryId)).toEqual(['transport', 'food']);
  });

  it('mesmo nome e mesmo valor desempata pelo identificador', () => {
    const sameName: readonly CategoryNode[] = [
      { categoryId: 'food', name: 'Alimentação', parentId: null },
      { categoryId: 'transport', name: 'Alimentação', parentId: null },
      { categoryId: 'health', name: 'Saúde', parentId: null },
    ];
    expect(
      rollUpCategories(sameName, [
        { categoryId: 'transport', totalCents: 1_000 },
        { categoryId: 'health', totalCents: 1_000 },
        { categoryId: 'food', totalCents: 1_000 },
      ]).map((item) => item.categoryId),
    ).toEqual(['food', 'transport', 'health']);
  });

  it('filha zerada some da lista de filhas', () => {
    const rolled = rollUpCategories(categories, [
      { categoryId: 'food', totalCents: 5_000 },
      { categoryId: 'market', totalCents: 0 },
    ]);
    expect(rolled).toEqual([
      { categoryId: 'food', name: 'Alimentação', totalCents: 5_000, children: [] },
    ]);
  });

  it('filhas são ordenadas por valor e depois por nome', () => {
    const rolled = rollUpCategories(categories, [
      { categoryId: 'market', totalCents: 100 },
      { categoryId: 'restaurant', totalCents: 300 },
    ]);
    expect(rolled[0]?.children.map((child) => child.categoryId)).toEqual(['restaurant', 'market']);
  });
});
