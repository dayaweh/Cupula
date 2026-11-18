import { readStored, writeStored } from '@cupula/ui';
import type { FinanceCategoryKind } from '@cupula/contracts';

/**
 * Lembrança do último uso no lançamento rápido (contrato da fase 5, 7.2).
 *
 * Conta e categoria vêm do último lançamento salvo, para a fatura inteira ser lançada sem
 * repetir a escolha. É preferência de tela, não dado do cofre: mora no `localStorage`, com
 * leitura que nunca derruba o app (modo privado, cota).
 */

export const REMEMBERED_ACCOUNT_KEY = 'cupula.finance.last-account';

export function rememberedCategoryKey(kind: FinanceCategoryKind): string {
  return `cupula.finance.last-category.${kind}`;
}

/** Id lembrado, ou `null` quando não há nada salvo. */
export function readRemembered(key: string): string | null {
  const value = readStored(key);
  return value !== null && value.length > 0 ? value : null;
}

export function remember(key: string, value: string): void {
  if (value.length === 0) return;
  writeStored(key, value);
}
