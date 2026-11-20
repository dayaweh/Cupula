import type { FinanceCategory, FinanceCategoryChild, FinanceCategoryKind } from '@cupula/contracts';

export type FinanceCategoryNode = FinanceCategoryChild | FinanceCategory;

export function categoriesOf(
  items: readonly FinanceCategory[],
  kind: FinanceCategoryKind,
): FinanceCategory[] {
  return items.filter((item) => item.kind === kind);
}

export function categoryLabels(items: readonly FinanceCategory[]): Map<string, string> {
  const labels = new Map<string, string>();
  for (const root of items) {
    labels.set(root.id, root.name);
    for (const child of root.children) {
      labels.set(child.id, `${root.name} › ${child.name}`);
    }
  }
  return labels;
}

export interface CategoryOption {
  readonly id: string;
  readonly name: string;
  readonly parentName: string | null;
}

export function categoryOptions(
  items: readonly FinanceCategory[],
  kind: FinanceCategoryKind,
  excludeId?: string,
): CategoryOption[] {
  const options: CategoryOption[] = [];
  for (const root of categoriesOf(items, kind)) {
    if (root.id !== excludeId) {
      options.push({ id: root.id, name: root.name, parentName: null });
    }
    for (const child of root.children) {
      if (child.id === excludeId || root.id === excludeId) continue;
      options.push({ id: child.id, name: child.name, parentName: root.name });
    }
  }
  return options;
}
