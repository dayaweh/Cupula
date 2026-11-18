import type { FinanceAccount, FinanceTransaction } from '@cupula/contracts';
import { formatCurrency, formatDate } from '@cupula/i18n';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge, Button, Card, EmptyState } from '@cupula/ui';
import { ReceiptText } from 'lucide-react';
import { useMemo } from 'react';
import { useFinanceCategories, useFinanceTransactions } from '../../api/finance-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { dayInstant, lastDayOfMonth, monthOf, shiftMonth, useTodayKey } from './finance-format.ts';

/**
 * Extrato da conta (contrato da fase 5, seções 2.2 e 7.1).
 *
 * A lista vem paginada por cursor do hook de lançamentos, filtrada por `accountId`; o saldo
 * da tela é o que o servidor calculou (`balanceCents`), nunca uma soma feita aqui. Cada linha
 * diz o tipo por texto e o valor leva sinal (receita soma, despesa sai), além da cor do token:
 * previsto aparece marcado e não entra no saldo. Transferência é uma linha só, com a conta de
 * destino escrita quando ela existe na lista carregada.
 */

const KIND_KEY = {
  income: 'finance.accountDetail.kinds.income',
  expense: 'finance.accountDetail.kinds.expense',
  transfer: 'finance.accountDetail.kinds.transfer',
  adjustment: 'finance.accountDetail.kinds.adjustment',
} as const satisfies Record<FinanceTransaction['kind'], MessageKey>;

interface SignedAmount {
  readonly text: string;
  readonly tone: 'income' | 'expense' | 'neutral';
}

function signedAmount(transaction: FinanceTransaction, accountId: string): SignedAmount {
  const incomingTransfer =
    transaction.kind === 'transfer' && transaction.transferAccountId === accountId;
  if (incomingTransfer) {
    return { text: `+ ${formatCurrency(transaction.amountCents)}`, tone: 'income' };
  }
  switch (transaction.kind) {
    case 'income':
      return { text: `+ ${formatCurrency(transaction.amountCents)}`, tone: 'income' };
    case 'expense':
      return { text: `− ${formatCurrency(transaction.amountCents)}`, tone: 'expense' };
    case 'transfer':
      return { text: `− ${formatCurrency(transaction.amountCents)}`, tone: 'expense' };
    case 'adjustment':
      return transaction.amountCents < 0
        ? { text: `− ${formatCurrency(Math.abs(transaction.amountCents))}`, tone: 'expense' }
        : { text: `+ ${formatCurrency(transaction.amountCents)}`, tone: 'income' };
  }
}

const AMOUNT_TONE = {
  income: 'text-success-ink',
  expense: 'text-danger-ink',
  neutral: 'text-ink',
} as const;

export interface AccountStatementListProps {
  readonly account: FinanceAccount;
  /** Contas vivas, para escrever o destino da transferência. */
  readonly accounts: readonly FinanceAccount[];
}

export function AccountStatementList({ account, accounts }: AccountStatementListProps) {
  const t = useT();
  const today = useTodayKey();
  const to = lastDayOfMonth(shiftMonth(monthOf(today), 6));
  const from = account.openingDay <= to ? account.openingDay : today;

  const query = useFinanceTransactions({ from, to, accountId: account.id });
  const categories = useFinanceCategories();

  const categoryNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const category of categories.data?.items ?? []) {
      names.set(category.id, category.name);
      for (const child of category.children) {
        names.set(child.id, child.name);
      }
    }
    return names;
  }, [categories.data]);

  const accountNames = useMemo(
    () => new Map(accounts.map((item) => [item.id, item.name])),
    [accounts],
  );

  if (query.isPending) {
    return <LoadingRows label={t('finance.accountDetail.statement.loading')} rows={5} />;
  }

  if (query.isError) {
    return (
      <LoadError
        title={t('finance.accountDetail.statement.loadFailed')}
        error={query.error}
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  }

  const transactions = query.data.pages.flatMap((page) => page.items);
  const hasMore = query.hasNextPage;

  return (
    <Card
      padding="md"
      className="grid min-w-0 gap-4"
      role="region"
      aria-labelledby="finance-account-statement"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="grid gap-0.5">
          <h2
            id="finance-account-statement"
            className="font-display text-lg leading-snug font-medium text-ink"
          >
            {t('finance.accountDetail.statement.title')}
          </h2>
          <p className="text-sm text-ink-3">{t('finance.accountDetail.statement.description')}</p>
        </div>
      </div>

      {transactions.length === 0 ? (
        <EmptyState
          size="sm"
          illustration={<ReceiptText className="illustration" aria-hidden="true" />}
          title={t('finance.accountDetail.statement.empty.title')}
          description={t('finance.accountDetail.statement.empty.description')}
        />
      ) : (
        <ul
          aria-label={t('finance.accountDetail.statement.listLabel', { account: account.name })}
          className="grid min-w-0 divide-y divide-line rounded-md border border-line"
        >
          {transactions.map((transaction) => {
            const incoming = transaction.transferAccountId === account.id;
            const destination =
              transaction.kind === 'transfer' && !incoming
                ? (accountNames.get(transaction.transferAccountId ?? '') ?? '')
                : '';
            const amount = signedAmount(transaction, account.id);
            const categoryName =
              transaction.categoryId === null
                ? ''
                : (categoryNames.get(transaction.categoryId) ?? '');
            return (
              <li
                key={transaction.id}
                className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-1 px-3 py-2.5"
              >
                <div className="grid min-w-0 flex-1 basis-48 gap-0.5">
                  <p className="min-w-0 text-md text-ink">
                    <bdi>{transaction.description}</bdi>
                  </p>
                  <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-ink-3">
                    <span className="tabular-nums">{formatDate(dayInstant(transaction.day))}</span>
                    <span aria-hidden="true">·</span>
                    <span>{t(KIND_KEY[transaction.kind])}</span>
                    {categoryName.length === 0 ? null : (
                      <>
                        <span aria-hidden="true">·</span>
                        <bdi>{categoryName}</bdi>
                      </>
                    )}
                    {destination.length === 0 ? null : (
                      <>
                        <span aria-hidden="true">·</span>
                        <bdi>
                          {t('finance.accountDetail.statement.transferTo', {
                            account: destination,
                          })}
                        </bdi>
                      </>
                    )}
                    {transaction.installmentIndex !== null &&
                    transaction.installmentCount !== null ? (
                      <Badge tone="outline" size="sm">
                        {t('finance.accountDetail.statement.installment', {
                          index: transaction.installmentIndex,
                          count: transaction.installmentCount,
                        })}
                      </Badge>
                    ) : null}
                    {transaction.status === 'planned' ? (
                      <Badge tone="warning" size="sm">
                        {t('finance.accountDetail.statement.planned')}
                      </Badge>
                    ) : null}
                  </p>
                </div>
                <span
                  className={`text-md font-medium tabular-nums ${AMOUNT_TONE[amount.tone]}`}
                  aria-label={t('finance.accountDetail.statement.amountLabel', {
                    kind: t(KIND_KEY[transaction.kind]),
                    amount: amount.text,
                  })}
                >
                  {amount.text}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {hasMore ? (
        <div className="justify-self-center">
          <Button
            variant="secondary"
            className="max-sm:min-h-11"
            loading={query.isFetchingNextPage}
            onClick={() => {
              void query.fetchNextPage();
            }}
          >
            {t('finance.accountDetail.statement.loadMore')}
          </Button>
        </div>
      ) : null}

      {hasMore || query.isFetchingNextPage ? (
        <p className="text-xs text-ink-3">{t('finance.accountDetail.statement.partial')}</p>
      ) : null}
    </Card>
  );
}
