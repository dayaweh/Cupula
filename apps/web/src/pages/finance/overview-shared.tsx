import type {
  FinanceBudgetMonthItem,
  FinanceStatementState,
  FinanceTransactionKind,
} from '@cupula/contracts';
import {
  TIME_ZONE,
  formatCurrency,
  formatDate,
  formatPercent,
  type MessageKey,
  type Translate,
} from '@cupula/i18n';
import { cn } from '@cupula/ui';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { useState } from 'react';
import { useSettings } from '../../api/hooks.ts';

/*
 * Peças comuns às três telas da pista D4 (contrato da fase 5, seções 2.6, 2.8 e 7.3):
 * visão geral, orçamento e relatórios.
 *
 * O mês é sempre o texto `AAAA-MM`, sem `Date` no meio: a comparação de dois textos já é a
 * ordem cronológica. O fuso é o do usuário (2.2 e 7.3), como nas telas de hábito; sem
 * preferência gravada, vale o fuso do produto. Os valores chegam do servidor em centavos
 * inteiros e só são formatados aqui — nenhuma tela soma ou arredonda dinheiro.
 */

const MONTH_KEYS = [
  'finance.overview.months.jan',
  'finance.overview.months.feb',
  'finance.overview.months.mar',
  'finance.overview.months.apr',
  'finance.overview.months.may',
  'finance.overview.months.jun',
  'finance.overview.months.jul',
  'finance.overview.months.aug',
  'finance.overview.months.sep',
  'finance.overview.months.oct',
  'finance.overview.months.nov',
  'finance.overview.months.dec',
] as const satisfies readonly MessageKey[];

const MONTHS_IN_YEAR = 12;

/** Maior valor absoluto aceito pelo contrato (2.1), em centavos. */
const MAX_CENTS = 99_999_999_999;

/** Índice absoluto do mês (`AAAA-MM`), para medir distância sem `Date`. */
export function monthIndex(month: string): number {
  return Number(month.slice(0, 4)) * MONTHS_IN_YEAR + Number(month.slice(5, 7)) - 1;
}

function monthOfIndex(index: number): string {
  const year = Math.floor(index / MONTHS_IN_YEAR);
  const number = (index % MONTHS_IN_YEAR) + 1;
  return `${String(year).padStart(4, '0')}-${String(number).padStart(2, '0')}`;
}

/** Mês deslocado por `delta`, formatado de volta em `AAAA-MM`. */
export function shiftMonth(month: string, delta: number): string {
  return monthOfIndex(monthIndex(month) + delta);
}

/** Os `count` meses a partir de `from`, inclusive. */
export function monthSpan(from: string, count: number): string[] {
  return Array.from({ length: Math.max(0, count) }, (_, index) => shiftMonth(from, index));
}

/** O mês (`AAAA-MM`) de um instante no fuso pedido. */
export function monthOfInstant(instant: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date(instant));
  const year = parts.find((part) => part.type === 'year')?.value ?? '1970';
  const month = parts.find((part) => part.type === 'month')?.value ?? '01';
  return `${year}-${month}`;
}

/** O dia (`AAAA-MM-DD`) de um instante no fuso pedido. */
export function dayOfInstant(instant: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(instant));
  const year = parts.find((part) => part.type === 'year')?.value ?? '1970';
  const month = parts.find((part) => part.type === 'month')?.value ?? '01';
  const day = parts.find((part) => part.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/** Dia deslocado por `delta`, em `AAAA-MM-DD` (aritmética em UTC, sem horário). */
export function shiftDay(day: string, delta: number): string {
  const base = Date.parse(`${day}T00:00:00.000Z`);
  if (Number.isNaN(base)) return day;
  return new Date(base + delta * 86_400_000).toISOString().slice(0, 10);
}

/** Fuso do usuário (2.2); sem preferência gravada, o do produto. */
export function useFinanceTimeZone(): string {
  const settings = useSettings();
  return settings.data?.calendar.timeZone ?? TIME_ZONE;
}

/** O mês corrente no fuso do usuário, como `AAAA-MM`. */
export function useCurrentMonth(): string {
  const timeZone = useFinanceTimeZone();
  // Fixado na abertura da tela: ler o relógio no render quebraria a pureza do componente.
  const [openedAt] = useState(() => Date.now());
  return monthOfInstant(openedAt, timeZone);
}

/** O dia corrente no fuso do usuário, como `AAAA-MM-DD`. */
export function useTodayKey(): string {
  const timeZone = useFinanceTimeZone();
  const [openedAt] = useState(() => Date.now());
  return dayOfInstant(openedAt, timeZone);
}

/** Nome do mês por extenso, no idioma da tela. */
export function monthName(month: string, t: Translate): string {
  const index = Number(month.slice(5, 7)) - 1;
  return t(MONTH_KEYS[index] ?? MONTH_KEYS[0]);
}

/** `novembro de 2026`, para títulos, seletores e tabelas. */
export function monthLabel(month: string, t: Translate): string {
  return t('finance.overview.monthOf', { month: monthName(month, t), year: month.slice(0, 4) });
}

/** Marca curta do eixo: `11/26`. */
export function monthTick(month: string): string {
  return `${month.slice(5, 7)}/${month.slice(2, 4)}`;
}

/** Dia em `AAAA-MM-DD` como data curta (`05/11/2026`), no fuso do produto. */
export function dayText(day: string): string {
  const instant = Date.parse(`${day}T12:00:00.000Z`);
  return Number.isNaN(instant) ? day : formatDate(instant);
}

/** Dia como marca curta de gráfico: `05/11`. */
export function dayTick(day: string): string {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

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

/**
 * Valor em reais digitado ("800", "1.500,00") para centavos inteiros, por texto e sem
 * `parseFloat` (2.1). `null` quando não é valor válido ou passa do teto.
 */
export function parseBrlInput(text: string): number | null {
  const clean = text
    .trim()
    .replace(/^R\$\s?/u, '')
    .replace(/\s+/gu, '');
  if (clean.length === 0) return null;
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$/.test(clean) && !/^\d+(,\d{1,2})?$/.test(clean)) {
    return null;
  }
  const [reais = '', decimals = ''] = clean.split(',');
  const digits = reais.replace(/\./gu, '');
  const cents = Number(digits) * 100 + Number(decimals.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents < 0 || cents > MAX_CENTS) return null;
  return cents;
}

/** Centavos (inclusive zero) no formato do campo de valor, para abrir o editor. */
export function centsToInput(cents: number): string {
  const reais = Math.floor(cents / 100);
  const rest = String(cents % 100).padStart(2, '0');
  return `${String(reais)},${rest}`;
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
