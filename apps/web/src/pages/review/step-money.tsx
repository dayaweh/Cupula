import type { ReviewSummary } from '@cupula/contracts';
import { formatCurrency, formatPercent } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Progress } from '@cupula/ui';
import { CalendarDays, Coins } from 'lucide-react';
import { monthNameOf, weekEndOf } from './week.ts';

export interface StepMoneyProps {
  readonly summary: ReviewSummary;
}

export function StepMoney({ summary }: StepMoneyProps) {
  const t = useT();
  const { money, previous } = summary;
  const budget = money.monthBudgetCents;
  const percent =
    budget === null || budget === 0
      ? null
      : Math.min(100, Math.round((money.monthSpentCents / budget) * 100));
  let difference: string | null = null;
  if (previous !== null && previous.weekSpentCents > 0) {
    const ratio = (money.weekSpentCents - previous.weekSpentCents) / previous.weekSpentCents;
    if (ratio === 0) {
      difference = t('review.step2.same');
    } else {
      const value = formatPercent(Math.abs(ratio), { maximumFractionDigits: 1 });
      difference = t(ratio > 0 ? 'review.step2.up' : 'review.step2.down', { percent: value });
    }
  }

  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1 rounded-lg border border-line p-4">
          <div className="flex items-center gap-1.5 text-xs text-ink-3">
            <Coins aria-hidden="true" className="size-3.5" />
            {t('review.step2.week')}
          </div>
          <div className="font-display text-2xl text-ink">
            {formatCurrency(money.weekSpentCents)}
          </div>
          {difference === null ? null : <p className="text-xs text-ink-3">{difference}</p>}
        </div>

        <div className="grid gap-1 rounded-lg border border-line p-4">
          <div className="flex items-center gap-1.5 text-xs text-ink-3">
            <CalendarDays aria-hidden="true" className="size-3.5" />
            {t('review.step2.month')}
          </div>
          <div className="font-display text-2xl text-ink">
            {budget === null
              ? formatCurrency(money.monthSpentCents)
              : t('review.step2.monthValue', {
                  spent: formatCurrency(money.monthSpentCents),
                  budget: formatCurrency(budget),
                })}
          </div>
          {percent === null ? (
            <p className="text-xs text-ink-3">{t('review.step2.noBudget')}</p>
          ) : (
            <>
              <Progress
                value={percent}
                max={100}
                label={t('review.step2.progressLabel', {
                  month: monthNameOf(weekEndOf(summary.weekStart)),
                })}
              />
              <p className="text-xs text-ink-3">
                {t('review.step2.used', { percent: `${String(percent)}%` })}
              </p>
            </>
          )}
        </div>
      </div>

      <div className="grid gap-2">
        <h3 className="text-sm font-semibold text-ink">{t('review.step2.topExpenses')}</h3>
        {money.topExpenses.length === 0 ? (
          <p className="text-sm text-ink-3">{t('review.step2.none')}</p>
        ) : (
          <ul aria-label={t('review.step2.topExpenses')} className="grid gap-1.5">
            {money.topExpenses.map((expense) => (
              <li
                key={expense.transactionId}
                className="flex items-baseline justify-between gap-3 border-b border-line pb-1.5 text-sm last:border-0"
              >
                <span className="min-w-0 truncate text-ink">{expense.description}</span>
                <span className="text-xs text-ink-3">{shortDate(expense.day)}</span>
                <b className="text-ink">{formatCurrency(expense.amountCents)}</b>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function shortDate(day: string): string {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
}
