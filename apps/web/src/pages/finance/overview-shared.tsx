import type {
  FinanceBudgetMonthItem,
  FinanceStatementState,
  FinanceTransactionKind,
} from '@cupula/contracts';
import { formatCurrency, formatPercent, type Translate } from '@cupula/i18n';
import { cn } from '@cupula/ui';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';

/*
 * Peças comuns às três telas da pista D4 (contrato da fase 5, seções 2.6, 2.8 e 7.3):
 * visão geral, orçamento e relatórios.
 *
 * Data, mês, fuso e leitura de reais vivem num módulo só — `finance-format.ts` e
 * `money-input.ts` (REV-5-10 e REV-5-11). Aqui ficam apenas sinais, tons e os selos de
 * orçamento e fatura. Os valores chegam do servidor em centavos inteiros e só são
 * formatados; nenhuma tela soma ou arredonda dinheiro.
 */

/**
 * Formata centavos para eixos de gráfico. As marcas do eixo caem em frações de centavo;
 * arredondar no último passo é a regra do contrato (2.1) e o `formatCurrency` exige inteiro.
 */
export function chartCurrency(cents: number): string {
  return formatCurrency(Math.round(cents));
}

/** Percentual pronto para a tela: `85%` (o servidor manda em pontos percentuais). */
export function percentLabel(percent: number): string {
  return formatPercent(percent / 100, { maximumFractionDigits: 0 });
}

/* ------------------------------------------------------------------------------------------------
 * Sinais e tons (7.3): cor **e** texto ou ícone, nunca só cor
 * ---------------------------------------------------------------------------------------------- */

export type AmountSign = 'income' | 'expense' | 'neutral';

export interface AmountProps {
  /** Valor em centavos; nunca fracionário (2.1). */
  cents: number;
  /** Semântica do valor: receita sobe, despesa desce. */
  sign?: AmountSign;
  className?: string;
}

/**
 * Valor em reais com o sinal visível: seta para receita/despesa e o próprio sinal de menos
 * do `formatCurrency` quando o saldo é negativo.
 */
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

/** `income`/`expense` do lançamento viram a seta do valor; transferência e ajuste, neutro. */
export function signOfKind(kind: FinanceTransactionKind): AmountSign {
  if (kind === 'income') return 'income';
  if (kind === 'expense') return 'expense';
  return 'neutral';
}

/* ------------------------------------------------------------------------------------------------
 * Orçamento (2.6)
 * ---------------------------------------------------------------------------------------------- */

export type BudgetStatus = 'not_set' | 'under' | 'near' | 'over';

/** Situação do orçamento pelo limiar que o servidor já calculou (2.6 e 2.8). */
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

/* ------------------------------------------------------------------------------------------------
 * Fatura (2.4)
 * ---------------------------------------------------------------------------------------------- */

export function statementStateLabel(state: FinanceStatementState, t: Translate): string {
  return t(`finance.overview.statements.state.${state}`);
}

export function statementStateTone(state: FinanceStatementState): StatusTone {
  if (state === 'paid') return 'success';
  if (state === 'partial') return 'warning';
  if (state === 'overdue') return 'danger';
  return 'neutral';
}
