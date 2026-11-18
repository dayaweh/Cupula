import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import type { CategoryNode, CategoryTotal } from './categories.ts';
import { parentTotals, rollUpCategories } from './categories.ts';

/** Tabela de casos da árvore de categorias (contrato da fase 5, 2.3, 2.6 e 2.8). */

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
