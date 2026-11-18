import type { FinanceCategory, FinanceCategoryChild, FinanceCategoryKind } from '@cupula/contracts';

/**
 * Árvore de categorias de um nível (contrato da fase 5, seção 2.3).
 *
 * A API devolve as mães já com as filhas. Lista e formulários só precisam de duas leituras:
 * o **caminho** de uma categoria (`Alimentação › Mercado`) e as opções de um seletor na ordem
 * da árvore. As duas saem daqui, sem duplicar a regra em cada tela.
 */

export type FinanceCategoryNode = FinanceCategoryChild | FinanceCategory;

export function categoriesOf(
  items: readonly FinanceCategory[],
  kind: FinanceCategoryKind,
): FinanceCategory[] {
  return items.filter((item) => item.kind === kind);
}

/** `id` → caminho legível; a filha leva o nome da mãe na frente. */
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

/**
 * Opções do seletor de categoria: mães na ordem e, logo abaixo de cada uma, as filhas.
 * `excludeId` tira a própria categoria e as filhas dela — ninguém move lançamentos para
 * dentro de si mesmo.
 */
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
