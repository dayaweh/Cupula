import type {
  FinanceAccountKind,
  FinanceCategoryKind,
  FinancePaymentMethod,
  FinanceStatus,
  FinanceTransactionKind,
} from '@cupula/contracts';
import type { Translate } from '@cupula/i18n';

export const ACCOUNT_KINDS: readonly FinanceAccountKind[] = [
  'checking',
  'savings',
  'cash',
  'investment',
  'credit_card',
];

export const CATEGORY_KINDS: readonly FinanceCategoryKind[] = ['expense', 'income'];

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
  return method === 'other'
    ? t('finance.transactions.payment.otherMethod')
    : t(`finance.transactions.payment.${method}`);
}

export function amountSign(kind: FinanceTransactionKind): 1 | -1 {
  return kind === 'income' ? 1 : -1;
}

export function signedAmountCents(kind: FinanceTransactionKind, amountCents: number): number {
  if (kind === 'adjustment') return amountCents;
  return amountSign(kind) * Math.abs(amountCents);
}
