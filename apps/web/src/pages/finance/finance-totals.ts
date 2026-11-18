import type { FinanceTransaction } from '@cupula/contracts';

/**
 * Totais do filtro da lista de lançamentos (contrato da fase 5, 7.1).
 *
 * Receita soma, despesa subtrai; transferência e ajuste não entram no total, como nos painéis
 * (2.8) — mover dinheiro entre contas não é receita nem despesa. A conta é feita nos itens já
 * carregados porque a lista é paginada por cursor e a rota não devolve agregado; quando há
 * mais páginas, a tela avisa que o total cobre só o que está na mão.
 */

export interface FinanceFilterTotals {
  readonly incomeCents: number;
  readonly expenseCents: number;
  readonly balanceCents: number;
}

export function filterTotals(items: readonly FinanceTransaction[]): FinanceFilterTotals {
  let incomeCents = 0;
  let expenseCents = 0;
  for (const item of items) {
    if (item.kind === 'income') incomeCents += item.amountCents;
    else if (item.kind === 'expense') expenseCents += item.amountCents;
  }
  return { incomeCents, expenseCents, balanceCents: incomeCents - expenseCents };
}
