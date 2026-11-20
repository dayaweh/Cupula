export function pinnedFirst<T extends { readonly isPinned: boolean }>(pages: readonly T[]): T[] {
  return pages
    .map((page, index) => ({ page, index }))
    .sort((a, b) => {
      if (a.page.isPinned !== b.page.isPinned) return a.page.isPinned ? -1 : 1;
      return a.index - b.index;
    })
    .map((entry) => entry.page);
}
