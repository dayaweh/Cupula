import type {
  FinanceAccount,
  FinanceStatement,
  FinanceStatementSummary,
  FinanceStatementState,
} from '@cupula/contracts';
import { formatCurrency, formatDate } from '@cupula/i18n';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge, Button, Card, EmptyState, IconButton } from '@cupula/ui';
import { ChevronLeft, ChevronRight, CreditCard, ReceiptText } from 'lucide-react';
import { useState } from 'react';
import { useCardStatement, useCardStatements } from '../../api/finance-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { dayInstant, monthShortLabel, monthOf, shiftMonth, useTodayKey } from './finance-format.ts';
import { StatementPayDialog } from './statement-pay-dialog.tsx';

/**
 * Faturas do cartão (contrato da fase 5, seções 2.4 e 7.1).
 *
 * A fatura é identificada pelo mês do vencimento (`AAAA-MM`). A lista de resumos vem de
 * `GET /cards/:id/statements?from&to`; o detalhe (itens) vem da fatura escolhida. O **estado**
 * (aberta, fechada, paga, parcial, vencida) é calculado pelo servidor e mostrado por texto e
 * cor de token, nunca só por cor (7.3). A navegação de mês fica entre o intervalo consultado;
 * os meses com movimento ganham atalho, e a fatura aberta é marcada como atual.
 *
 * Pagar é transferência da conta pagadora para o cartão, com pagamento parcial permitido
 * (2.4); o diálogo de `statement-pay-dialog.tsx` cuida disso.
 */

const STATEMENT_BADGE_TONE = {
  open: 'info',
  closed: 'neutral',
  paid: 'success',
  partial: 'warning',
  overdue: 'danger',
} as const satisfies Record<
  FinanceStatementState,
  'info' | 'neutral' | 'success' | 'warning' | 'danger'
>;

const STATE_KEY = {
  open: 'finance.statements.state.open',
  closed: 'finance.statements.state.closed',
  paid: 'finance.statements.state.paid',
  partial: 'finance.statements.state.partial',
  overdue: 'finance.statements.state.overdue',
} as const satisfies Record<FinanceStatementState, MessageKey>;

/** Meses para trás e para frente consultados de uma vez (o teto do servidor é 24). */
const MONTHS_BACK = 12;
const MONTHS_AHEAD = 6;

function hasMovement(statement: FinanceStatementSummary): boolean {
  return statement.totalCents > 0 || statement.paidCents > 0;
}

export interface StatementStateBadgeProps {
  readonly state: FinanceStatementState;
}

export function StatementStateBadge({ state }: StatementStateBadgeProps) {
  const t = useT();
  return (
    <Badge tone={STATEMENT_BADGE_TONE[state]} size="sm">
      {t(STATE_KEY[state])}
    </Badge>
  );
}

export interface StatementPanelProps {
  readonly account: FinanceAccount;
  /** Mês pedido no endereço (`?mes=AAAA-MM`); nulo usa a fatura atual. */
  readonly month: string | null;
  readonly accounts: readonly FinanceAccount[];
  readonly onMonthChange: (month: string) => void;
}

export function StatementPanel({ account, month, accounts, onMonthChange }: StatementPanelProps) {
  const t = useT();
  /*
   * A fatura em pagamento fica **congelada** no estado (QA-5-02). Depois do sucesso, a lista
   * atualiza e a fatura "atual" passa para a seguinte; se o diálogo lesse a seleção nova, ele
   * continuaria aberto já apontando para outra fatura e um segundo clique pagaria a errada.
   */
  const [paying, setPaying] = useState<FinanceStatement | null>(null);

  const today = useTodayKey();
  const thisMonth = monthOf(today);
  const from = shiftMonth(thisMonth, -MONTHS_BACK);
  const to = shiftMonth(thisMonth, MONTHS_AHEAD);

  const list = useCardStatements(account.id, from, to);
  const items = list.data?.items ?? [];

  // A "fatura atual" é a primeira ainda aberta com movimento; sem ela, o mês corrente; sem
  // ele, a última. Assim uma fatura vazia de um mês futuro não esconde a que está formando.
  const currentMonth =
    items.find((item) => item.state === 'open' && item.totalCents > 0)?.month ??
    (items.some((item) => item.month === thisMonth)
      ? thisMonth
      : (items.at(-1)?.month ?? thisMonth));
  const requested = month !== null && /^\d{4}-\d{2}$/.test(month) ? month : null;
  const selected =
    requested !== null && requested >= from && requested <= to ? requested : currentMonth;

  const statement = useCardStatement(account.id, selected, list.isSuccess);

  if (list.isPending) {
    return <LoadingRows label={t('finance.statements.loading')} rows={5} />;
  }

  if (list.isError) {
    return (
      <LoadError
        title={t('finance.statements.loadFailed')}
        error={list.error}
        onRetry={() => {
          void list.refetch();
        }}
      />
    );
  }

  const withMovement = items.filter(hasMovement).slice(-8);

  if (withMovement.length === 0) {
    return (
      <Card padding="md">
        <EmptyState
          size="sm"
          illustration={<ReceiptText className="illustration" aria-hidden="true" />}
          title={t('finance.statements.empty.title')}
          description={t('finance.statements.empty.description')}
        />
      </Card>
    );
  }

  const statementData = statement.data;
  const remaining =
    statementData === undefined
      ? 0
      : Math.max(0, statementData.totalCents - statementData.paidCents);
  const canGoBack = selected > from;
  const canGoForward = selected < to;

  return (
    <Card
      padding="md"
      className="grid min-w-0 gap-4"
      role="region"
      aria-labelledby="finance-statement-title"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-area-soft text-area-deep">
          <CreditCard aria-hidden="true" className="size-5" />
        </span>
        <h2
          id="finance-statement-title"
          className="min-w-0 flex-1 font-display text-lg leading-snug font-medium text-ink"
        >
          {t('finance.statements.title')}
        </h2>
        {statementData === undefined ? null : <StatementStateBadge state={statementData.state} />}
      </div>

      <div className="flex items-center justify-between gap-2">
        <IconButton
          label={t('finance.statements.previous')}
          size="sm"
          variant="secondary"
          disabled={!canGoBack}
          className="max-sm:size-11"
          onClick={() => {
            onMonthChange(shiftMonth(selected, -1));
          }}
        >
          <ChevronLeft aria-hidden="true" />
        </IconButton>
        <p className="min-w-0 text-center text-md font-medium text-ink tabular-nums">
          {monthShortLabel(selected)}
        </p>
        <IconButton
          label={t('finance.statements.next')}
          size="sm"
          variant="secondary"
          disabled={!canGoForward}
          className="max-sm:size-11"
          onClick={() => {
            onMonthChange(shiftMonth(selected, 1));
          }}
        >
          <ChevronRight aria-hidden="true" />
        </IconButton>
      </div>

      {withMovement.length > 0 ? (
        <ul
          aria-label={t('finance.statements.jumpLabel')}
          className="flex snap-x gap-1.5 overflow-x-auto pb-1"
        >
          {withMovement.map((item) => {
            const isSelected = item.month === selected;
            return (
              <li key={item.month} className="shrink-0">
                <button
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={t('finance.statements.stateLabel', {
                    month: monthShortLabel(item.month),
                    state: t(STATE_KEY[item.state]),
                  })}
                  onClick={() => {
                    onMonthChange(item.month);
                  }}
                  className="flex min-h-11 items-center gap-2 rounded-md border border-line bg-surface px-2.5 py-1.5 text-left text-sm text-ink transition-colors duration-(--dur-1) ease-soft hover:border-line-strong hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action aria-pressed:border-action aria-pressed:bg-surface-2"
                >
                  <bdi className="tabular-nums">{monthShortLabel(item.month)}</bdi>
                  <StatementStateBadge state={item.state} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {statement.isPending && statementData === undefined ? (
        <LoadingRows label={t('finance.statements.detailLoading')} rows={3} />
      ) : statement.isError || statementData === undefined ? (
        <LoadError
          size="sm"
          title={t('finance.statements.detailFailed')}
          error={statement.error}
          onRetry={() => {
            void statement.refetch();
          }}
        />
      ) : (
        <>
          <p aria-live="polite" className="sr-only">
            {t('finance.statements.stateLabel', {
              month: monthShortLabel(statementData.month),
              state: t(STATE_KEY[statementData.state]),
            })}
          </p>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg bg-surface-2 p-4 sm:grid-cols-4">
            <div className="grid gap-0.5">
              <dt className="text-xs text-ink-3 uppercase">{t('finance.statements.total')}</dt>
              <dd className="text-md font-medium text-ink tabular-nums">
                {formatCurrency(statementData.totalCents)}
              </dd>
            </div>
            <div className="grid gap-0.5">
              <dt className="text-xs text-ink-3 uppercase">{t('finance.statements.paid')}</dt>
              <dd className="text-md text-ink tabular-nums">
                {formatCurrency(statementData.paidCents)}
              </dd>
            </div>
            <div className="grid gap-0.5">
              <dt className="text-xs text-ink-3 uppercase">{t('finance.statements.closing')}</dt>
              <dd className="text-md text-ink tabular-nums">
                {formatDate(dayInstant(statementData.closingDate))}
              </dd>
            </div>
            <div className="grid gap-0.5">
              <dt className="text-xs text-ink-3 uppercase">{t('finance.statements.due')}</dt>
              <dd className="text-md text-ink tabular-nums">
                {formatDate(dayInstant(statementData.dueDate))}
              </dd>
            </div>
          </dl>

          <div className="grid min-w-0 gap-2">
            <h3 className="text-sm font-medium text-ink-2">
              {t('finance.statements.items.title')}
            </h3>
            {statementData.items.length === 0 ? (
              <p className="text-sm text-ink-3">{t('finance.statements.items.empty')}</p>
            ) : (
              <ul
                aria-label={t('finance.statements.items.label', {
                  month: monthShortLabel(statementData.month),
                })}
                className="grid min-w-0 divide-y divide-line rounded-md border border-line"
              >
                {statementData.items.map((item) => (
                  <li
                    key={item.transactionId}
                    className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2"
                  >
                    <span className="grid min-w-0 gap-0.5">
                      <span className="min-w-0 text-md text-ink">
                        <bdi>{item.description}</bdi>
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5 text-xs text-ink-3">
                        <span className="tabular-nums">{formatDate(dayInstant(item.day))}</span>
                        {item.installmentIndex === null || item.installmentCount === null ? null : (
                          <Badge tone="outline" size="sm">
                            {t('finance.statements.items.installment', {
                              index: item.installmentIndex,
                              count: item.installmentCount,
                            })}
                          </Badge>
                        )}
                      </span>
                    </span>
                    <span className="text-md text-ink tabular-nums">
                      {formatCurrency(item.amountCents)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-ink-2">
              {t('finance.statements.remainingLine', { amount: formatCurrency(remaining) })}
            </p>
            <Button
              className="max-sm:min-h-11"
              disabled={remaining === 0}
              onClick={() => {
                setPaying(statementData);
              }}
            >
              {t('finance.statements.pay')}
            </Button>
          </div>

          {paying === null ? null : (
            <StatementPayDialog
              open
              card={account}
              statement={paying}
              accounts={accounts}
              onOpenChange={(open) => {
                if (!open) setPaying(null);
              }}
            />
          )}
        </>
      )}
    </Card>
  );
}
