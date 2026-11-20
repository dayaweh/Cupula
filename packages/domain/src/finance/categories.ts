import { ValidationError } from '../errors.ts';
import { addCents } from './money.ts';

export interface CategoryNode {
  readonly categoryId: string;
  readonly name: string;
  readonly parentId: string | null;
}

export interface CategoryTotal {
  readonly categoryId: string;
  readonly totalCents: number;
}

export interface RolledCategoryTotal {
  readonly categoryId: string;
  readonly name: string;
  readonly totalCents: number;
  readonly children: readonly {
    readonly categoryId: string;
    readonly name: string;
    readonly totalCents: number;
  }[];
}

function indexCategories(categories: readonly CategoryNode[]): ReadonlyMap<string, CategoryNode> {
  const byId = new Map<string, CategoryNode>();
  for (const category of categories) {
    if (category.categoryId.length === 0) {
      throw new ValidationError('Categoria sem identificador.');
    }
    if (byId.has(category.categoryId)) {
      throw new ValidationError('Categoria repetida na lista.');
    }
    byId.set(category.categoryId, category);
  }
  for (const category of categories) {
    if (category.parentId !== null && !byId.has(category.parentId)) {
      throw new ValidationError('Subcategoria sem a categoria mãe.');
    }
  }
  return byId;
}

function assertTotal(total: CategoryTotal): void {
  if (!Number.isSafeInteger(total.totalCents) || total.totalCents < 0) {
    throw new ValidationError('Total de categoria inválido.');
  }
}

export function parentTotals(
  categories: readonly CategoryNode[],
  totals: readonly CategoryTotal[],
): ReadonlyMap<string, number> {
  const byId = indexCategories(categories);
  const sums = new Map<string, number>();
  for (const total of totals) {
    assertTotal(total);
    const category = byId.get(total.categoryId);
    if (category === undefined) {
      throw new ValidationError('Total de categoria desconhecida.');
    }
    const parentId = category.parentId ?? category.categoryId;
    const current = sums.get(parentId) ?? 0;
    sums.set(parentId, addCents(current, total.totalCents));
  }
  return sums;
}

function compareDescending(
  left: { readonly totalCents: number; readonly name: string; readonly categoryId: string },
  right: { readonly totalCents: number; readonly name: string; readonly categoryId: string },
): number {
  if (left.totalCents !== right.totalCents) {
    return right.totalCents - left.totalCents;
  }
  if (left.name !== right.name) {
    return left.name < right.name ? -1 : 1;
  }
  return left.categoryId < right.categoryId ? -1 : left.categoryId > right.categoryId ? 1 : 0;
}

export function rollUpCategories(
  categories: readonly CategoryNode[],
  totals: readonly CategoryTotal[],
): RolledCategoryTotal[] {
  const byId = indexCategories(categories);
  const sums = parentTotals(categories, totals);
  const childSums = new Map<string, Map<string, number>>();
  for (const total of totals) {
    assertTotal(total);
    const category = byId.get(total.categoryId);
    if (category === undefined || category.parentId === null) {
      continue;
    }
    const children = childSums.get(category.parentId) ?? new Map<string, number>();
    children.set(
      category.categoryId,
      addCents(children.get(category.categoryId) ?? 0, total.totalCents),
    );
    childSums.set(category.parentId, children);
  }

  const rolled: RolledCategoryTotal[] = [];
  for (const [categoryId, totalCents] of sums) {
    if (totalCents === 0) {
      continue;
    }
    const parent = byId.get(categoryId);
    if (parent === undefined) {
      throw new ValidationError('Total de categoria desconhecida.');
    }
    const childMap = childSums.get(categoryId) ?? new Map<string, number>();
    const children = [...childMap.entries()]
      .filter(([, value]) => value > 0)
      .map(([childId, value]) => {
        const child = byId.get(childId);
        return {
          categoryId: childId,
          name: child === undefined ? '' : child.name,
          totalCents: value,
        };
      })
      .sort(compareDescending);
    rolled.push({
      categoryId,
      name: parent.name,
      totalCents,
      children,
    });
  }
  return rolled.sort(compareDescending);
}
