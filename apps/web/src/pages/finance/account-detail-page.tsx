import type { FinanceAccountKind } from '@cupula/contracts';
import { formatCurrency } from '@cupula/i18n';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge, Card } from '@cupula/ui';
import { ArrowLeft, TriangleAlert, Wallet } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useFinanceAccount, useFinanceAccounts } from '../../api/finance-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { AccountStatementList } from './statement-list.tsx';
import { StatementPanel } from './statement-panel.tsx';

/**
 * Detalhe da conta (contrato da fase 5, seções 2.2, 2.4 e 7.1).
 *
 * Conta comum mostra o saldo do servidor e o **extrato** paginado da conta. Cartão mostra as
 * faturas: a atual, a navegação de mês, o total, o pago, o estado (aberta, fechada, paga,
 * parcial, vencida) por texto e cor, as datas de fechamento e vencimento, os itens com selo de
 * parcela, o limite usado e o disponível, e "Pagar fatura".
 *
 * O saldo nunca é somado aqui (2.2): `balanceCents`, `debtCents` e `availableCents` chegam
 * prontos. Conta arquivada mostra o aviso e continua legível, como o histórico manda.
 */

const ACCOUNT_KIND_KEY = {
  checking: 'finance.accountDetail.accountKinds.checking',
  savings: 'finance.accountDetail.accountKinds.savings',
  cash: 'finance.accountDetail.accountKinds.cash',
  investment: 'finance.accountDetail.accountKinds.investment',
  credit_card: 'finance.accountDetail.accountKinds.credit_card',
} as const satisfies Record<FinanceAccountKind, MessageKey>;

/** Rota da lista de contas (a tela de contas é da pista D2). */
const ACCOUNTS_PATH = '/financas/contas';

export function FinanceAccountDetailPage() {
  const t = useT();
  const params = useParams();
  const accountId = params.accountId ?? '';
  const [search, setSearch] = useSearchParams();
  const query = useFinanceAccount(accountId);
  const accounts = useFinanceAccounts();
  const account = query.data ?? null;
  useDocumentTitle(account?.name ?? t('finance.accountDetail.title'));

  if (query.isPending) {
    return (
      <div data-area="finance" className="grid min-w-0 gap-6">
        <LoadingRows label={t('finance.accountDetail.loading')} rows={5} />
      </div>
    );
  }

  if (query.isError || account === null) {
    return (
      <div data-area="finance" className="grid min-w-0 gap-6">
        <LoadError
          title={t('finance.accountDetail.loadFailed')}
          error={query.error}
          onRetry={() => {
            void query.refetch();
          }}
        />
      </div>
    );
  }

  const isCard = account.kind === 'credit_card';
  const month = search.get('mes');
  const setMonth = (next: string) => {
    const search2 = new URLSearchParams(search);
    search2.set('mes', next);
    setSearch(search2, { replace: true });
  };
  const allAccounts = accounts.data?.items ?? [];

  return (
    <div data-area="finance" className="grid min-w-0 gap-6">
      <div>
        <Link
          to={ACCOUNTS_PATH}
          className="inline-flex items-center gap-1.5 text-sm text-ink-2 underline-offset-4 hover:text-ink hover:underline focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {t('finance.accountDetail.back')}
        </Link>
      </div>

      <header className="flex flex-wrap items-start gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-1 basis-80 items-start gap-4">
          <span
            aria-hidden="true"
            className="mt-0.5 inline-grid size-12 shrink-0 place-items-center rounded-lg bg-area-soft text-area-deep"
          >
            <Wallet className="size-6" />
          </span>
          <div className="grid min-w-0 gap-2">
            <h1 className="font-display text-3xl leading-snug font-normal break-words text-ink sm:text-4xl">
              <bdi>{account.name}</bdi>
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="area">{t(ACCOUNT_KIND_KEY[account.kind])}</Badge>
              {account.archivedAt === null ? null : (
                <Badge tone="outline">{t('finance.accountDetail.archived.badge')}</Badge>
              )}
            </div>
          </div>
        </div>
      </header>

      {account.archivedAt === null ? null : (
        <section
          role="status"
          aria-label={t('finance.accountDetail.archived.title')}
          className="grid gap-2 rounded-lg border border-warning-mid bg-warning-soft p-4 text-warning-ink sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start"
        >
          <TriangleAlert aria-hidden="true" className="mt-0.5 hidden size-5 shrink-0 sm:block" />
          <div className="grid min-w-0 gap-1">
            <p className="text-md font-semibold">{t('finance.accountDetail.archived.title')}</p>
            <p className="text-sm break-words text-ink-2">
              {t('finance.accountDetail.archived.description')}
            </p>
          </div>
        </section>
      )}

      <Card padding="md" className="grid min-w-0 gap-4">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
          <div className="grid gap-0.5">
            <dt className="text-xs text-ink-3 uppercase">
              {isCard ? t('finance.accountDetail.debt') : t('finance.accountDetail.currentBalance')}
            </dt>
            <dd className="text-2xl font-semibold text-ink tabular-nums">
              {isCard
                ? formatCurrency(account.debtCents ?? 0)
                : formatCurrency(account.balanceCents)}
            </dd>
          </div>
          <div className="grid gap-0.5">
            <dt className="text-xs text-ink-3 uppercase">
              {t('finance.accountDetail.openingBalance')}
            </dt>
            <dd className="text-md text-ink tabular-nums">
              {formatCurrency(account.openingBalanceCents)}
            </dd>
          </div>
          {isCard ? (
            <>
              <div className="grid gap-0.5">
                <dt className="text-xs text-ink-3 uppercase">
                  {t('finance.accountDetail.limit.used')}
                </dt>
                <dd className="text-md text-ink tabular-nums">
                  {account.creditLimitCents === null
                    ? t('finance.accountDetail.limit.none')
                    : formatCurrency(account.debtCents ?? 0)}
                </dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-ink-3 uppercase">
                  {t('finance.accountDetail.limit.available')}
                </dt>
                <dd className="text-md text-ink tabular-nums">
                  {account.availableCents === null
                    ? t('finance.accountDetail.limit.none')
                    : formatCurrency(account.availableCents)}
                </dd>
              </div>
            </>
          ) : null}
        </dl>

        {isCard ? (
          <p className="text-sm text-ink-3">
            {t('finance.accountDetail.cardCycle', {
              closing: account.closingDay ?? 0,
              due: account.dueDay ?? 0,
            })}
          </p>
        ) : null}
      </Card>

      {isCard ? (
        <StatementPanel
          account={account}
          month={month}
          accounts={allAccounts}
          onMonthChange={setMonth}
        />
      ) : (
        <AccountStatementList account={account} accounts={allAccounts} />
      )}
    </div>
  );
}
