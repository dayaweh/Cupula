import { readStored, writeStored } from '@cupula/ui';
import type { FinanceCategoryKind } from '@cupula/contracts';

export const REMEMBERED_ACCOUNT_KEY = 'cupula.finance.last-account';

export function rememberedCategoryKey(kind: FinanceCategoryKind): string {
  return `cupula.finance.last-category.${kind}`;
}

export function readRemembered(key: string): string | null {
  const value = readStored(key);
  return value !== null && value.length > 0 ? value : null;
}

export function remember(key: string, value: string): void {
  if (value.length === 0) return;
  writeStored(key, value);
}
