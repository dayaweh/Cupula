import type { FinanceOverview } from '@cupula/contracts';
import { formatCurrency } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge, Button, Card, EmptyState, Progress } from '@cupula/ui';
import { ArrowRight, CalendarDays, CreditCard } from 'lucide-react';
import { Link } from 'react-router';
import { useFinanceOverview } from '../../api/finance-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { dayText, monthLabel } from './finance-format.ts';
import {
  Amount,
  budgetProgressTone,
  budgetStatus,
  budgetStatusLabel,
  budgetStatusTone,
  percentLabel,
  statementStateLabel,
  statementStateTone,
} from './overview-shared.tsx';

/*
 * Visão geral de Finanças (contrato da fase 5, seções 7.1 e 2.8).
 *
 * Uma chamada (`GET /finance/overview?month=`) traz tudo o que a tela mostra: saldo de cada
 * conta, patrimônio, receita e despesa efetivadas do mês, orçamento por categoria, próximos
 * vencimentos e faturas. A tela não calcula nem soma nada; só ordena o que já veio pronto e
 * formata (7.3). Sem conta nenhuma, o vazio convida a criar a primeira — o caminho para as
 * contas é da pista D2.
 *
 * Cor nunca é o único sinal (7.3): cada valor tem seta ou sinal de menos e um rótulo, e cada
 * progresso de orçamento tem a situação escrita.
 */

const ACCOUNTS_PATH = '/financas/contas';
const BUDGET_PATH = '/financas/orcamento';
const AGENDA_PATH = '/calendario';

/** Categorias mais perto do limite que a visão geral resume (2.6). */
const BUDGET_PREVIEW = 3;
/** Vencimentos e faturas que cabem na visão geral antes do "ver tudo". */
const BILLS_PREVIEW = 6;
const STATEMENTS_PREVIEW = 4;

/** Cabeçalho de seção: título e a explicação curta do que a seção mostra. */
function SectionHeader({
  id,
  title,
  description,
}: {
  readonly id: string;
  readonly title: string;
  readonly description: string;
}) {
  return (
    <header className="grid min-w-0 gap-1.5">
      <h2 id={id} className="font-display text-xl font-medium text-ink">
        {title}
      </h2>
      <p className="max-w-[65ch] text-sm text-pretty text-ink-2">{description}</p>
    </header>
  );
}

/** Categorias com orçamento definido, da mais apertada para a mais folgada. */
function nearLimit(overview: FinanceOverview): FinanceOverview['budgets'] {
  return [...overview.budgets]
    .filter((item) => item.budgetCents > 0)
    .sort((a, b) => b.percent - a.percent || a.categoryName.localeCompare(b.categoryName, 'pt-BR'))
    .slice(0, BUDGET_PREVIEW);
}

/** Faturas que ainda pedem dinheiro, por vencimento. */
function openStatements(overview: FinanceOverview): FinanceOverview['statements'] {
  return [...overview.statements]
    .filter((item) => item.totalCents > 0 && item.state !== 'paid')
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export function FinanceOverviewPage() {
  const t = useT();
  useDocumentTitle(t('finance.overview.title'));
  const query = useFinanceOverview();

  if (query.isPending) {
    return (
      <div data-area="finance" className="grid min-w-0 gap-6">
        <LoadingRows label={t('finance.overview.loading')} rows={5} />
      </div>
    );
  }

  if (!query.isSuccess) {
    return (
      <div data-area="finance" className="grid min-w-0 gap-6">
        <Card data-area="finance">
          <LoadError
            title={t('finance.overview.loadFailed')}
            error={query.error}
            onRetry={() => {
              void query.refetch();
            }}
          />
        </Card>
      </div>
    );
  }

  const overview = query.data;

  if (overview.accounts.length === 0) {
    return (
      <div data-area="finance" className="grid min-w-0 gap-6">
        <Card data-area="finance">
          <EmptyState
            title={t('finance.overview.empty.title')}
            description={t('finance.overview.empty.description')}
            action={
              <Button asChild>
                <Link to={ACCOUNTS_PATH}>{t('finance.overview.empty.action')}</Link>
              </Button>
            }
          />
        </Card>
      </div>
    );
  }

  const month = monthLabel(overview.month, t);
  const budgets = nearLimit(overview);
  const statements = openStatements(overview);
  const bills = overview.upcomingBills.slice(0, BILLS_PREVIEW);

  return (
    <div data-area="finance" className="grid min-w-0 gap-6">
      <div className="grid min-w-0 gap-6 xl:grid-cols-2">
        <Card
          role="region"
          aria-labelledby="finance-overview-accounts"
          className="grid min-w-0 content-start gap-5"
          data-area="finance"
        >
          <SectionHeader
            id="finance-overview-accounts"
            title={t('finance.overview.accounts.title')}
            description={t('finance.overview.accounts.description')}
          />

          <div className="grid min-w-0 gap-1 rounded-lg bg-surface-2 p-4">
            <p className="text-sm font-medium text-ink-2">
              {t('finance.overview.accounts.netWorth')}
            </p>
            <p className="min-w-0 text-2xl font-semibold text-ink">
              <Amount cents={overview.netWorthCents} />
            </p>
            <p className="text-xs text-ink-3">
              {t('finance.overview.summary.accounts', { count: overview.accounts.length })}
            </p>
          </div>

          <ul aria-label={t('finance.overview.accounts.listLabel')} className="grid gap-1.5">
            {overview.accounts.map((account) => (
              <li key={account.id} className="min-w-0">
                <Link
                  to={`${ACCOUNTS_PATH}/${account.id}`}
                  className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md px-2 py-2 text-md text-ink transition-colors duration-(--dur-1) ease-soft hover:bg-surface-2 focus-visible:bg-surface-2"
                >
                  <span className="grid min-w-0 gap-0.5">
                    <span className="truncate font-medium">
                      <bdi>{account.name}</bdi>
                    </span>
                    <span className="text-xs text-ink-3">
                      {t(`finance.overview.accounts.kind.${account.kind}`)}
                    </span>
                  </span>
                  <Amount cents={account.balanceCents} />
                </Link>
              </li>
            ))}
          </ul>

          <div>
            <Button asChild variant="secondary" size="sm">
              <Link to={ACCOUNTS_PATH}>
                {t('finance.overview.accounts.viewAll')}
                <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </Card>

        <Card
          role="region"
          aria-labelledby="finance-overview-month"
          className="grid min-w-0 content-start gap-5"
          data-area="finance"
        >
          <SectionHeader
            id="finance-overview-month"
            title={t('finance.overview.month.title')}
            description={t('finance.overview.month.description', { month })}
          />

          <dl className="grid min-w-0 gap-4 sm:grid-cols-2">
            <div className="grid min-w-0 gap-1 rounded-lg bg-surface-2 p-4">
              <dt className="text-sm font-medium text-ink-2">
                {t('finance.overview.month.income')}
              </dt>
              <dd className="text-xl font-semibold text-ink">
                <Amount cents={overview.incomeCents} sign="income" />
              </dd>
            </div>
            <div className="grid min-w-0 gap-1 rounded-lg bg-surface-2 p-4">
              <dt className="text-sm font-medium text-ink-2">
                {t('finance.overview.month.expense')}
              </dt>
              <dd className="text-xl font-semibold text-ink">
                <Amount cents={overview.expenseCents} sign="expense" />
              </dd>
            </div>
          </dl>

          <div className="grid min-w-0 gap-3">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-lg font-medium text-ink">
                {t('finance.overview.budget.title')}
              </h3>
              <Link
                to={BUDGET_PATH}
                className="text-sm font-medium text-action-ink underline-offset-4 hover:underline"
              >
                {t('finance.overview.budget.viewAll')}
              </Link>
            </div>
            <p className="text-sm text-ink-2">
              {t('finance.overview.budget.description', { month })}
            </p>

            {budgets.length === 0 ? (
              <p className="rounded-md border border-dashed border-line-strong px-3 py-4 text-center text-sm text-ink-3">
                {t('finance.overview.budget.empty')}
              </p>
            ) : (
              <ul className="grid min-w-0 gap-3">
                {budgets.map((item) => {
                  const status = budgetStatus(item);
                  return (
                    <li key={item.categoryId} className="grid min-w-0 gap-1.5">
                      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <span className="min-w-0 truncate text-sm font-medium text-ink">
                          <bdi>{item.categoryName}</bdi>
                        </span>
                        <Badge tone={budgetStatusTone(status)} size="sm">
                          {budgetStatusLabel(status, t)}
                        </Badge>
                      </div>
                      <Progress
                        value={Math.min(100, item.percent)}
                        tone={budgetProgressTone(status)}
                        size="sm"
                        label={t('finance.budget.progressLabel', {
                          category: item.categoryName,
                          percent: percentLabel(item.percent),
                        })}
                      />
                      <p className="text-xs text-ink-3">
                        {t('finance.overview.budget.of', {
                          spent: formatCurrency(item.spentCents),
                          budget: formatCurrency(item.budgetCents),
                        })}
                        {' · '}
                        {t('finance.budget.percentOf', {
                          percent: percentLabel(item.percent),
                        })}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Card>
      </div>

      <div className="grid min-w-0 gap-6 xl:grid-cols-2">
        <Card
          role="region"
          aria-labelledby="finance-overview-bills"
          className="grid min-w-0 content-start gap-4"
          data-area="finance"
        >
          <SectionHeader
            id="finance-overview-bills"
            title={t('finance.overview.bills.title')}
            description={t('finance.overview.bills.description')}
          />

          {bills.length === 0 ? (
            <p className="rounded-md border border-dashed border-line-strong px-3 py-6 text-center text-sm text-ink-3">
              {t('finance.overview.bills.empty')}
            </p>
          ) : (
            <ul className="grid min-w-0 gap-1">
              {bills.map((bill, index) => (
                <li
                  key={`${String(index)}-${bill.day}-${bill.accountId}-${bill.description}`}
                  className="min-w-0"
                >
                  <Link
                    to={`${ACCOUNTS_PATH}/${bill.accountId}`}
                    className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-2 py-2 transition-colors duration-(--dur-1) ease-soft hover:bg-surface-2 focus-visible:bg-surface-2"
                  >
                    <span className="text-xs font-medium whitespace-nowrap text-ink-3 tabular-nums">
                      {dayText(bill.day)}
                    </span>
                    <span className="grid min-w-0 gap-0.5">
                      <span className="truncate text-md text-ink">
                        <bdi>{bill.description}</bdi>
                      </span>
                      <span className="text-xs text-ink-3">
                        {t(
                          bill.kind === 'income'
                            ? 'finance.overview.bills.income'
                            : 'finance.overview.bills.expense',
                        )}
                      </span>
                    </span>
                    <Amount cents={bill.amountCents} sign={bill.kind} />
                  </Link>
                </li>
              ))}
            </ul>
          )}

          <div>
            <Button asChild variant="ghost" size="sm">
              <Link to={AGENDA_PATH}>
                <CalendarDays aria-hidden="true" />
                {t('finance.overview.bills.agenda')}
              </Link>
            </Button>
          </div>
        </Card>

        <Card
          role="region"
          aria-labelledby="finance-overview-statements"
          className="grid min-w-0 content-start gap-4"
          data-area="finance"
        >
          <SectionHeader
            id="finance-overview-statements"
            title={t('finance.overview.statements.title')}
            description={t('finance.overview.statements.description')}
          />

          {statements.length === 0 ? (
            <p className="rounded-md border border-dashed border-line-strong px-3 py-6 text-center text-sm text-ink-3">
              {t('finance.overview.statements.empty')}
            </p>
          ) : (
            <ul className="grid min-w-0 gap-2">
              {statements.slice(0, STATEMENTS_PREVIEW).map((statement) => (
                <li key={`${statement.accountId}-${statement.month}`} className="min-w-0">
                  <Link
                    to={`${ACCOUNTS_PATH}/${statement.accountId}`}
                    className="grid min-w-0 gap-2 rounded-lg border border-line bg-surface-2 p-3 transition-colors duration-(--dur-1) ease-soft hover:bg-surface-3 focus-visible:bg-surface-3"
                  >
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                      <span className="grid min-w-0 gap-0.5">
                        <span className="inline-flex items-center gap-2 text-sm font-medium text-ink">
                          <CreditCard aria-hidden="true" className="size-4 text-ink-3" />
                          {t('finance.overview.statements.month', {
                            month: monthLabel(statement.month, t),
                          })}
                        </span>
                        <span className="text-xs text-ink-3">
                          {t('finance.overview.statements.cardLabel')}{' '}
                          <bdi>{statement.accountName}</bdi>
                        </span>
                      </span>
                      <Badge tone={statementStateTone(statement.state)} size="sm">
                        {statementStateLabel(statement.state, t)}
                      </Badge>
                    </div>
                    <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
                      <span className="text-ink-3">
                        {t('finance.overview.statements.due', {
                          date: dayText(statement.dueDate),
                        })}
                      </span>
                      <Amount cents={statement.totalCents} sign="expense" />
                    </div>
                    {statement.paidCents > 0 ? (
                      <p className="text-xs text-ink-3">
                        {t('finance.overview.statements.paidOf', {
                          paid: formatCurrency(statement.paidCents),
                          total: formatCurrency(statement.totalCents),
                        })}
                      </p>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          )}

          <div>
            <Button asChild variant="secondary" size="sm">
              <Link to={ACCOUNTS_PATH}>
                {t('finance.overview.statements.viewCards')}
                <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
