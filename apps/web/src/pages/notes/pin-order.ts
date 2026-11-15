/**
 * Ordenação das listas que mostram o “Fixar no topo” (QA-1-10).
 *
 * O servidor ordena a árvore por `position` e os Recentes por `contentUpdatedAt`; nenhum dos
 * dois conhece `isPinned`. Como a ação promete “no topo”, o cliente puxa as fixadas para cima
 * dentro do recorte que já veio, preservando a ordem original entre as demais (ordenação
 * estável: nada muda de lugar além das fixadas).
 */
export function pinnedFirst<T extends { readonly isPinned: boolean }>(pages: readonly T[]): T[] {
  return pages
    .map((page, index) => ({ page, index }))
    .sort((a, b) => {
      if (a.page.isPinned !== b.page.isPinned) return a.page.isPinned ? -1 : 1;
      return a.index - b.index;
    })
    .map((entry) => entry.page);
}
