import type {
  FinanceBudgetMonthItem,
  FinanceStatementState,
  FinanceTransactionKind,
} from '@cupula/contracts';
import { formatCurrency, formatPercent, type Translate } from '@cupula/i18n';
import { cn } from '@cupula/ui';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';

export function chartCurrency(cents: number): string {
  return formatCurrency(Math.round(cents));
}

export function percentLabel(percent: number): string {
  return formatPercent(percent / 100, { maximumFractionDigits: 0 });
}

export type AmountSign = 'income' | 'expense' | 'neutral';

export interface AmountProps {
  cents: number;
  sign?: AmountSign;
  className?: string;
}

export function Amount({ cents, sign = 'neutral', className }: AmountProps) {
  const negative = cents < 0;
  const tone =
    sign === 'income'
      ? 'text-success-ink'
      : sign === 'expense'
        ? 'text-danger-ink'
        : negative
          ? 'text-danger-ink'
          : 'text-ink';
  const Icon =
    sign === 'income' ? ArrowUpRight : sign === 'expense' || negative ? ArrowDownRight : null;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap tabular-nums',
        tone,
        className,
      )}
    >
      {Icon === null ? null : <Icon aria-hidden="true" className="size-3.5 shrink-0" />}
      <span>{formatCurrency(cents)}</span>
    </span>
  );
}

export function signOfKind(kind: FinanceTransactionKind): AmountSign {
  if (kind === 'income') return 'income';
  if (kind === 'expense') return 'expense';
  return 'neutral';
}

export type BudgetStatus = 'not_set' | 'under' | 'near' | 'over';

export function budgetStatus(item: FinanceBudgetMonthItem): BudgetStatus {
  if (item.budgetCents === 0) return 'not_set';
  if (item.thresholdReached === 100) return 'over';
  if (item.thresholdReached === 80) return 'near';
  return 'under';
}

export function budgetStatusLabel(status: BudgetStatus, t: Translate): string {
  return t(`finance.budget.state.${status}`);
}

export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger';

export function budgetStatusTone(status: BudgetStatus): StatusTone {
  if (status === 'under') return 'success';
  if (status === 'near') return 'warning';
  if (status === 'over') return 'danger';
  return 'neutral';
}

export type ProgressTone = 'action' | 'success' | 'warning' | 'danger';

export function budgetProgressTone(status: BudgetStatus): ProgressTone {
  if (status === 'under') return 'success';
  if (status === 'near') return 'warning';
  if (status === 'over') return 'danger';
  return 'action';
}

export function statementStateLabel(state: FinanceStatementState, t: Translate): string {
  return t(`finance.overview.statements.state.${state}`);
}

export function statementStateTone(state: FinanceStatementState): StatusTone {
  if (state === 'paid') return 'success';
  if (state === 'partial') return 'warning';
  if (state === 'overdue') return 'danger';
  return 'neutral';
}
