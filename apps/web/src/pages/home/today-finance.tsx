import { formatCurrency } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Progress } from '@cupula/ui';
import { ChevronRight, Wallet } from 'lucide-react';
import { Link } from 'react-router';
import { useHomeFinance } from '../../api/home-hooks.ts';
import { formatDayShort } from '../goals/habit-date.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { HomeCardShell } from './home-card-shell.tsx';

function percentOf(part: number, total: number): number {
  return total <= 0 ? 0 : Math.round((part / total) * 100);
}

export function TodayFinance() {
  const t = useT();
  const finance = useHomeFinance();

  if (finance.isPending) {
    return (
      <HomeCardShell
        id="financas"
        title={t('home.finance.title')}
        icon={<Wallet aria-hidden="true" className="size-5" />}
        area="finance"
      >
        <LoadingRows label={t('home.finance.loading')} rows={2} />
      </HomeCardShell>
    );
  }

  if (finance.isError) {
    return (
      <HomeCardShell
        id="financas"
        title={t('home.finance.title')}
        icon={<Wallet aria-hidden="true" className="size-5" />}
        area="finance"
      >
        <LoadError
          size="sm"
          title={t('home.finance.errorTitle')}
          error={finance.error}
          onRetry={() => {
            void finance.refetch();
          }}
        />
      </HomeCardShell>
    );
  }

  if (finance.data === null) return null;

  const data = finance.data;

  return (
    <HomeCardShell
      id="financas"
      title={t('home.finance.title')}
      icon={<Wallet aria-hidden="true" className="size-5" />}
      area="finance"
      footer={
        <Link
          to="/financas"
          className="inline-flex min-h-11 items-center gap-1 rounded-sm text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          {t('home.finance.open')}
          <ChevronRight aria-hidden="true" className="size-4" />
        </Link>
      }
    >
      <div className="grid gap-2">
        {data.budgetCents === 0 ? (
          <p className="text-sm font-medium text-ink">
            {t('home.finance.spentOnly', { spent: formatCurrency(data.spentCents) })}
          </p>
        ) : (
          <>
            <p className="text-sm font-medium text-ink">
              {t('home.finance.spent', {
                spent: formatCurrency(data.spentCents),
                budget: formatCurrency(data.budgetCents),
              })}
            </p>
            <Progress
              label={t('home.finance.spentLabel')}
              value={data.spentCents}
              max={data.budgetCents}
              size="sm"
              tone={percentOf(data.spentCents, data.budgetCents) > 100 ? 'danger' : 'area'}
            />
          </>
        )}
      </div>

      {data.categories.length === 0 ? null : (
        <section aria-label={t('home.finance.categories')} className="grid gap-1.5">
          <h4 className="text-xs font-semibold text-ink-3">{t('home.finance.categories')}</h4>
          <ul className="grid gap-1.5">
            {data.categories.map((item) => (
              <li key={item.categoryId} className="grid gap-1">
                <div className="flex min-w-0 items-center gap-2 text-sm">
                  <bdi className="min-w-0 truncate text-ink-2">{item.categoryName}</bdi>
                  <span className="ml-auto shrink-0 text-ink-3 tabular-nums">
                    {Math.round(item.percent)}%
                  </span>
                </div>
                <Progress
                  label={item.categoryName}
                  value={item.percent}
                  max={100}
                  size="sm"
                  tone={item.percent >= 100 ? 'danger' : item.percent >= 80 ? 'warning' : 'area'}
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.upcoming.length === 0 ? null : (
        <section aria-label={t('home.finance.upcoming')} className="grid gap-1.5">
          <h4 className="text-xs font-semibold text-ink-3">{t('home.finance.upcoming')}</h4>
          <ul className="grid gap-1">
            {data.upcoming.map((bill) => (
              <li
                key={`${bill.day}-${bill.description}`}
                className="flex min-w-0 items-center gap-2 text-sm"
              >
                <span className="shrink-0 text-ink-3 tabular-nums">{formatDayShort(bill.day)}</span>
                <bdi className="min-w-0 flex-1 truncate text-ink-2">{bill.description}</bdi>
                <span className="shrink-0 text-ink-2 tabular-nums">
                  {formatCurrency(bill.amountCents)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </HomeCardShell>
  );
}
