import type { ReviewSummary } from '@cupula/contracts';
import { formatNumber } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { CalendarDays, Check, Clock, Droplet, Smile } from 'lucide-react';
import type { ReactNode } from 'react';
import { MoodChart, REVIEW_MOOD_ICONS } from './mood-chart.tsx';

function deltaLabel(
  t: ReturnType<typeof useT>,
  current: number,
  previous: number | null,
): string | null {
  if (previous === null) return null;
  const difference = current - previous;
  if (difference === 0) return t('review.step1.previousSame');
  return difference > 0
    ? t('review.step1.previousUp', { count: difference })
    : t('review.step1.previousDown', { count: Math.abs(difference) });
}

function Counter({
  label,
  icon,
  value,
  detail,
  delta,
}: {
  readonly label: string;
  readonly icon: ReactNode;
  readonly value: ReactNode;
  readonly detail?: ReactNode;
  readonly delta: ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="grid content-start gap-1 border-line p-3 [&:not(:last-child)]:border-r"
    >
      <div className="flex items-center gap-1.5 text-xs text-ink-3">
        {icon}
        {label}
      </div>
      <div className="font-display text-3xl leading-none text-ink">{value}</div>
      {detail === undefined ? null : <div className="text-xs text-ink-3">{detail}</div>}
      {delta === null ? null : <div className="grid gap-0.5 text-2xs text-ink-3">{delta}</div>}
    </div>
  );
}

export interface StepNumbersProps {
  readonly summary: ReviewSummary;
}

export function StepNumbers({ summary }: StepNumbersProps) {
  const t = useT();
  const { numbers, previous } = summary;
  const days = Array.from({ length: 7 }, (_, index) => {
    const [year, month, date] = summary.weekStart.split('-').map(Number);
    return new Date(Date.UTC(year ?? 2000, (month ?? 1) - 1, (date ?? 1) + index))
      .toISOString()
      .slice(0, 10);
  });
  const recorded = summary.mood.filter((value) => value !== null).length;
  const MoodIcon = REVIEW_MOOD_ICONS[Math.round(numbers.moodAverage ?? 3)] ?? Smile;
  const habitPercent =
    numbers.habitExpected === 0
      ? null
      : Math.round((numbers.habitMarks / numbers.habitExpected) * 100);
  const habitDelta = deltaLabel(t, numbers.habitMarks, previous?.habitMarks ?? null);

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 overflow-hidden rounded-lg border border-line lg:grid-cols-4">
        <Counter
          label={t('review.step1.tasksDone')}
          icon={<Check aria-hidden="true" className="size-3.5" />}
          value={formatNumber(numbers.tasksDone)}
          delta={deltaLabel(t, numbers.tasksDone, previous?.tasksDone ?? null)}
        />
        <Counter
          label={t('review.step1.tasksOverdue')}
          icon={<Clock aria-hidden="true" className="size-3.5" />}
          value={formatNumber(numbers.tasksOverdue)}
          delta={deltaLabel(t, numbers.tasksOverdue, previous?.tasksOverdue ?? null)}
        />
        <Counter
          label={t('review.step1.habits')}
          icon={<Droplet aria-hidden="true" className="size-3.5" />}
          value={formatNumber(numbers.habitMarks)}
          detail={t('review.step1.habitsValue', {
            done: formatNumber(numbers.habitMarks),
            expected: formatNumber(numbers.habitExpected),
          })}
          delta={
            <>
              {habitPercent === null ? null : (
                <span>
                  {t('review.step1.habitsPercent', { percent: `${String(habitPercent)}%` })}
                </span>
              )}
              {habitDelta === null ? null : <span>{habitDelta}</span>}
            </>
          }
        />
        <Counter
          label={t('review.step1.events')}
          icon={<CalendarDays aria-hidden="true" className="size-3.5" />}
          value={formatNumber(numbers.events)}
          delta={deltaLabel(t, numbers.events, previous?.events ?? null)}
        />
      </div>

      <div className="grid gap-3 rounded-lg border border-line bg-surface-2 p-4 sm:grid-cols-[minmax(0,220px)_minmax(0,1fr)] sm:items-center">
        <div className="flex items-center gap-3">
          <MoodIcon aria-hidden="true" className="size-10 shrink-0 text-action-ink" />
          <div className="grid gap-0.5">
            <span className="font-display text-2xl leading-none text-ink">
              {numbers.moodAverage === null
                ? t('review.step1.moodEmpty')
                : t('review.step1.moodAverage', {
                    average: formatNumber(numbers.moodAverage, { maximumFractionDigits: 1 }),
                  })}
            </span>
            <span className="text-xs text-ink-3">{t('review.step1.moodTitle')}</span>
            {recorded === 0 ? null : (
              <span className="text-2xs text-ink-3">
                {t('review.step1.moodDays', { count: recorded })}
              </span>
            )}
          </div>
        </div>
        <div className="grid gap-1">
          <MoodChart days={days} mood={summary.mood} />
          <p className="text-2xs text-ink-3">{t('review.step1.moodLegend')}</p>
        </div>
      </div>
    </div>
  );
}
