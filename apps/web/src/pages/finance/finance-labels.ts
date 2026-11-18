import type {
  FinanceAccountKind,
  FinanceCategoryKind,
  FinancePaymentMethod,
  FinanceStatus,
  FinanceTransactionKind,
} from '@cupula/contracts';
import type { Translate } from '@cupula/i18n';

/**
 * Vocabulário das telas de Finanças (contrato da fase 5, 2.2 a 2.4).
 *
 * Listas fechadas do contrato viram rótulo traduzido num lugar só: tipo de conta, tipo de
 * lançamento, situação e forma de pagamento. Nenhum texto chega ao JSX sem passar por aqui ou
 * por uma chave de i18n própria.
 */

export const ACCOUNT_KINDS: readonly FinanceAccountKind[] = [
  'checking',
  'savings',
  'cash',
  'investment',
  'credit_card',
];

export const CATEGORY_KINDS: readonly FinanceCategoryKind[] = ['expense', 'income'];

/** Tipos de lançamento que a tela cria — ajuste só nasce de "Atualizar saldo" (2.2). */
export const QUICK_TRANSACTION_KINDS: readonly FinanceTransactionKind[] = [
  'income',
  'expense',
  'transfer',
];

export function accountKindLabel(kind: FinanceAccountKind, t: Translate): string {
  return t(`finance.accounts.kinds.${kind}`);
}

export function transactionKindLabel(kind: FinanceTransactionKind, t: Translate): string {
  return t(`finance.transactions.kinds.${kind}`);
}

export function statusLabel(status: FinanceStatus, t: Translate): string {
  return t(`finance.transactions.status.${status}`);
}

export function paymentMethodLabel(method: FinancePaymentMethod, t: Translate): string {
  // `other` não pode ser nome de chave: qualquer objeto com `other` vira forma plural no tipo
  // `Dictionary` (o `Widen` de `translate.ts`). O rótulo mora em `otherMethod`.
  return method === 'other'
    ? t('finance.transactions.payment.otherMethod')
    : t(`finance.transactions.payment.${method}`);
}

/** Sinal do valor por tipo: receita soma; despesa e transferência saem. */
export function amountSign(kind: FinanceTransactionKind): 1 | -1 {
  return kind === 'income' ? 1 : -1;
}

/** Valor com o sinal da tela; o ajuste carrega o próprio sinal (2.2 e 2.3). */
export function signedAmountCents(kind: FinanceTransactionKind, amountCents: number): number {
  if (kind === 'adjustment') return amountCents;
  return amountSign(kind) * Math.abs(amountCents);
}
