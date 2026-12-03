import type { MessageKey } from '@cupula/i18n';
import { formatCurrency, formatNumber, formatPercent, zonedParts } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button, Card, EmptyState, Field, Input, PageHeader, useToast } from '@cupula/ui';
import { BookHeart, CalendarRange, Star, Target } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { usePatchSettings, useSettings } from '../../api/hooks.ts';
import { useReviews } from '../../api/reviews-hooks.ts';
import { useYearSummary } from '../../api/year-hooks.ts';
import type { YearSummary } from '../../api/year.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { YearExport } from './year-export.tsx';

const MIN_YEAR = 2000;
const OPENING_MAX = 120;
const MONTH_SHORT = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' });
const MONTH_LONG = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' });
const MOOD_FORMAT = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const MOOD_LABELS: Readonly<Record<number, MessageKey>> = {
  1: 'year.mood.label.1',
  2: 'year.mood.label.2',
  3: 'year.mood.label.3',
  4: 'year.mood.label.4',
  5: 'year.mood.label.5',
};

function instantOfDay(day: string): number {
  const [year, month, date] = day.split('-').map(Number);
  return Date.UTC(year ?? MIN_YEAR, (month ?? 1) - 1, date ?? 1, 12);
}

function longDay(day: string, withYear = true): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
    ...(withYear ? { year: 'numeric' as const } : {}),
  }).format(new Date(instantOfDay(day)));
}

function shortDay(day: string): string {
  const [, month, date] = day.split('-');
  return `${date ?? '01'}/${month ?? '01'}`;
}

function shortRange(start: string | null, end: string | null): string {
  if (start === null || end === null) return '';
  const [, startMonth, startDate] = start.split('-');
  const [, endMonth, endDate] = end.split('-');
  if (startMonth === endMonth) return `${startDate}–${endDate}/${endMonth}`;
  return `${startDate}/${startMonth}–${endDate}/${endMonth}`;
}

function monthShort(month: number): string {
  return MONTH_SHORT.format(new Date(Date.UTC(2026, month - 1, 2))).replace('.', '');
}

function monthLong(month: number): string {
  return MONTH_LONG.format(new Date(Date.UTC(2026, month - 1, 2)));
}

function moodText(value: number): string {
  return MOOD_FORMAT.format(value);
}

function isoWeek(day: string): number {
  const date = new Date(instantOfDay(day));
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const weekday = (target.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - weekday + 3);
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const firstWeekday = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstWeekday + 3);
  return 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * 86_400_000));
}

function currentYear(): number {
  return zonedParts(Date.now()).year;
}

function OpeningField({ year, saved }: { year: number; saved: string | undefined }) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const patch = usePatchSettings();
  const [draft, setDraft] = useState(saved ?? '');

  const save = () => {
    const text = draft.trim();
    if (text === (saved ?? '').trim()) return;
    patch.mutate(
      { year: { titles: { [String(year)]: text === '' ? null : text } } },
      {
        onSuccess: () => {
          toast({
            tone: 'success',
            title: text === '' ? t('year.opening.removed') : t('year.opening.saved'),
          });
        },
        onError: (error) => {
          notifyError(error, t('year.opening.failed'));
        },
      },
    );
  };

  return (
    <form
      noValidate
      className="grid gap-2 sm:max-w-xl"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <Field label={t('year.opening.label')} hint={t('year.opening.hint')}>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={draft}
            maxLength={OPENING_MAX}
            placeholder={t('year.opening.placeholder', { year: String(year) })}
            onChange={(event) => {
              setDraft(event.target.value);
            }}
          />
          <span className="text-sm text-ink-3 tabular-nums">
            {t('year.opening.count', { count: draft.length })}
          </span>
          <Button type="submit" size="sm" variant="secondary" loading={patch.isPending}>
            {t('year.opening.save')}
          </Button>
        </div>
      </Field>
    </form>
  );
}

function MoodChart({ monthly }: { monthly: readonly (number | null)[] }) {
  const t = useT();
  const values = monthly
    .map((value, index) =>
      value === null
        ? `${monthLong(index + 1)} ${t('year.mood.emptyMonth')}`
        : `${monthLong(index + 1)} ${moodText(value)}`,
    )
    .join('; ');
  return (
    <svg
      role="img"
      aria-label={t('year.mood.chart', { values })}
      viewBox="0 0 400 170"
      className="h-auto w-full max-w-lg text-action"
      preserveAspectRatio="none"
    >
      {monthly.map((value, index) => {
        if (value === null) return null;
        const height = (value / 5) * 120;
        return (
          <rect
            key={index}
            x={index * 32 + 6}
            y={140 - height}
            width={22}
            height={height}
            rx={3}
            className="fill-current"
          />
        );
      })}
      {monthly.map((_value, index) => (
        <text
          key={index}
          x={index * 32 + 17}
          y={158}
          textAnchor="middle"
          className="fill-ink-3"
          fontSize="9"
        >
          {monthShort(index + 1)}
        </text>
      ))}
    </svg>
  );
}

function AreaTable({ summary }: { summary: YearSummary }) {
  const t = useT();
  const columns = ['tasks', 'goals', 'habits', 'dreams', 'trips', 'projects', 'wheel'] as const;
  return (
    <div
      role="region"
      aria-label={t('year.areas.tableCaption', { year: String(summary.year) })}
      tabIndex={0}
      className="scroll-area overflow-x-auto"
    >
      <table className="w-full min-w-[42rem] border-collapse text-base">
        <caption className="sr-only">
          {t('year.areas.tableCaption', { year: String(summary.year) })}
        </caption>
        <thead>
          <tr className="border-b border-line text-left text-xs text-ink-3">
            <th scope="col" className="px-3 py-2 font-medium">
              {t('year.areas.columns.area')}
            </th>
            {columns.map((column) => (
              <th key={column} scope="col" className="px-3 py-2 text-right font-medium">
                {t(`year.areas.columns.${column}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {summary.areas.map((area) => {
            const cells: Record<(typeof columns)[number], number | null> = {
              tasks: area.tasksDone,
              goals: area.goalsDone,
              habits: area.habitDays,
              dreams: area.dreamsRealized,
              trips: area.tripsDone,
              projects: area.projectsClosed,
              wheel: area.wheelAverage,
            };
            return (
              <tr key={area.lifeAreaId} className="border-b border-line last:border-0">
                <th scope="row" className="px-3 py-2 text-left font-medium text-ink">
                  {area.lifeAreaName}
                </th>
                {columns.map((column) => {
                  const value = cells[column];
                  return (
                    <td key={column} className="px-3 py-2 text-right text-ink-2 tabular-nums">
                      {value === null || value === 0
                        ? t('year.areas.none')
                        : formatNumber(value, { maximumFractionDigits: 1 })}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <Card role="region" aria-label={title} className="grid min-w-0 gap-4">
      <div className="grid gap-0.5">
        <h2 className="font-display text-xl font-medium text-ink">{title}</h2>
        {hint === undefined ? null : <p className="text-sm text-ink-3">{hint}</p>}
      </div>
      {children}
    </Card>
  );
}

export function YearPage() {
  const t = useT();
  const params = useParams();
  const parsed = Number(params.ano ?? '');
  const year = Number.isInteger(parsed) ? parsed : MIN_YEAR;
  const invalid = !Number.isInteger(parsed) || parsed < MIN_YEAR;
  const future = !invalid && year > currentYear();
  const ready = !invalid && !future;
  const settings = useSettings();
  const summaryQuery = useYearSummary(year, ready);
  const reviews = useReviews(String(year), ready);
  useDocumentTitle(ready ? `${t('year.title')} de ${year}` : t('year.title'));

  const opening = settings.data?.year.titles[String(year)];
  const reviewHighlights = new Set(
    (reviews.data?.items ?? []).flatMap((review) =>
      review.highlight === null ? [] : [`${review.weekStart}|${review.highlight}`],
    ),
  );

  if (invalid) {
    return (
      <div className="grid gap-6">
        <PageHeader title={t('year.invalidTitle')} description={t('year.invalidDescription')} />
      </div>
    );
  }

  if (future) {
    return (
      <div className="grid gap-6">
        <PageHeader
          title={t('year.futureTitle')}
          description={t('year.futureDescription')}
          icon={<CalendarRange aria-hidden="true" />}
        />
      </div>
    );
  }

  if (summaryQuery.isPending) {
    return <LoadingRows label={t('year.loading')} rows={5} />;
  }

  if (summaryQuery.isError) {
    return (
      <LoadError
        title={t('year.errorTitle')}
        error={summaryQuery.error}
        onRetry={() => {
          void summaryQuery.refetch();
        }}
      />
    );
  }

  const data = summaryQuery.data;

  const tasksDone = data.areas.reduce((total, area) => total + area.tasksDone, 0);
  const tripCount = data.trips.length;
  const journalCount = data.notes.journalDays;
  const moodDays = data.mood.distribution.reduce((total, item) => total + item.count, 0);

  return (
    <div className="grid min-w-0 gap-6">
      <Card padding="lg">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-6">
          <div className="grid min-w-0 gap-3">
            <p className="font-display text-xl text-ink-2">{t('year.title')}</p>
            <p className="font-display text-6xl leading-none text-ink tabular-nums sm:text-7xl">
              {data.year}
            </p>
            <h1 className="sr-only">{t('year.title')}</h1>
            <p className="text-md text-ink-2">
              {t('year.period', { from: longDay(data.from, false), to: longDay(data.to) })}
            </p>
            {opening === undefined ? null : (
              <p className="max-w-[45ch] font-display text-lg text-pretty text-ink italic">
                {opening}
              </p>
            )}
            <OpeningField key={opening ?? ''} year={data.year} saved={opening} />
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-3 tabular-nums">
              <span>{t('year.tasksDone', { count: tasksDone })}</span>
              <span>{t('year.journalDays', { count: journalCount })}</span>
              <span>{t('year.tripDone', { count: tripCount })}</span>
            </div>
          </div>
          <YearExport summary={data} opening={opening ?? ''} />
        </div>
      </Card>

      <Section
        title={t('year.areas.title')}
        hint={t('year.areas.hint', {
          from: shortDay(data.from),
          to: shortDay(data.to),
          areas: data.areas.length,
        })}
      >
        {data.areas.length === 0 ? (
          <EmptyState size="sm" title={t('year.areas.empty')} />
        ) : (
          <AreaTable summary={data} />
        )}
      </Section>

      <div className="grid gap-6 lg:grid-cols-3">
        <section
          aria-labelledby="ano-sonhos"
          className="min-w-0 rounded-xl border border-line bg-surface p-card shadow-card"
        >
          <h2 id="ano-sonhos" className="font-display text-lg text-ink">
            {t('year.dreams.title')}
          </h2>
          {data.dreams.length === 0 ? (
            <p className="mt-3 text-sm text-ink-3">{t('year.dreams.empty')}</p>
          ) : (
            <ul className="mt-3 grid grid-cols-1 gap-2">
              {data.dreams.map((dream) => (
                <li key={dream.id} className="flex items-center gap-3 text-sm">
                  <span className="min-w-0 flex-1 truncate text-ink">{dream.title}</span>
                  <span className="text-ink-3 tabular-nums">{shortDay(dream.day)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section
          aria-labelledby="ano-viagens"
          className="min-w-0 rounded-xl border border-line bg-surface p-card shadow-card"
        >
          <h2 id="ano-viagens" className="font-display text-lg text-ink">
            {t('year.trips.title')}
          </h2>
          {data.trips.length === 0 ? (
            <p className="mt-3 text-sm text-ink-3">{t('year.trips.empty')}</p>
          ) : (
            <ul className="mt-3 grid grid-cols-1 gap-2">
              {data.trips.map((trip) => (
                <li key={trip.id} className="flex items-center gap-3 text-sm">
                  <span className="min-w-0 flex-1 truncate text-ink">{trip.name}</span>
                  <span className="text-ink-3 tabular-nums">
                    {shortRange(trip.startDay, trip.endDay)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section
          aria-labelledby="ano-metas"
          className="min-w-0 rounded-xl border border-line bg-surface p-card shadow-card"
        >
          <h2 id="ano-metas" className="font-display text-lg text-ink">
            {t('year.goals.title')}
          </h2>
          {data.goals.length === 0 ? (
            <p className="mt-3 text-sm text-ink-3">{t('year.goals.empty')}</p>
          ) : (
            <ul className="mt-3 grid grid-cols-1 gap-2">
              {data.goals.map((goal) => (
                <li key={goal.id} className="flex items-center gap-3 text-sm">
                  <Target aria-hidden="true" className="size-4 shrink-0 text-success-ink" />
                  <span className="min-w-0 flex-1 truncate text-ink">{goal.title}</span>
                  <span className="text-ink-3 tabular-nums">{shortDay(goal.day)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title={t('year.streaks.title')} hint={t('year.streaks.hint')}>
          {data.habitStreaks.length === 0 ? (
            <p className="text-sm text-ink-3">{t('year.streaks.empty')}</p>
          ) : (
            <ul className="grid gap-3">
              {data.habitStreaks.map((streak) => (
                <li key={streak.habitId} className="flex items-baseline gap-3">
                  <span className="font-display text-2xl text-ink tabular-nums">{streak.days}</span>
                  <span className="min-w-0 flex-1 text-sm text-ink-2">
                    {streak.title}
                    <span className="ml-2 text-ink-3">
                      {t('year.streaks.days', { count: streak.days })}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title={t('year.finance.title')} hint={t('year.finance.hint')}>
          <dl className="grid grid-cols-3 gap-3 text-sm">
            <div>
              <dt className="text-ink-3">{t('year.finance.income')}</dt>
              <dd className="text-ink tabular-nums">{formatCurrency(data.finance.incomeCents)}</dd>
            </div>
            <div>
              <dt className="text-ink-3">{t('year.finance.expenses')}</dt>
              <dd className="text-ink tabular-nums">{formatCurrency(data.finance.expenseCents)}</dd>
            </div>
            <div>
              <dt className="text-ink-3">{t('year.finance.balance')}</dt>
              <dd className="text-ink tabular-nums">{formatCurrency(data.finance.balanceCents)}</dd>
            </div>
          </dl>
          <ul aria-label={t('year.finance.topCategories')} className="grid gap-2 text-sm">
            {data.finance.topCategories.map((category) => (
              <li key={category.categoryId ?? category.name} className="flex justify-between gap-3">
                <span className="text-ink-2">{category.name}</span>
                <span className="text-ink tabular-nums">
                  {formatCurrency(category.amountCents)}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      </div>

      <Section title={t('year.mood.title')} hint={t('year.mood.hint')}>
        <div className="grid gap-6 lg:grid-cols-2">
          <section aria-label={t('year.mood.monthly')} className="grid gap-2">
            <h3 id="ano-humor-mes" className="text-sm font-medium text-ink">
              {t('year.mood.monthly')}{' '}
              <span className="font-normal text-ink-3 tabular-nums">
                {t('year.mood.count', { count: moodDays })}
              </span>
            </h3>
            {moodDays === 0 ? (
              <p className="text-sm text-ink-3">{t('year.mood.empty')}</p>
            ) : (
              <MoodChart monthly={data.mood.monthly} />
            )}
          </section>
          <section aria-label={t('year.mood.distribution')} className="grid gap-2">
            <h3 id="ano-humor-dist" className="text-sm font-medium text-ink">
              {t('year.mood.distribution')}{' '}
              <span className="font-normal text-ink-3">
                {t('year.mood.distributionHint', { count: moodDays })}
              </span>
            </h3>
            <ul aria-label={t('year.mood.distribution')} className="grid gap-2 text-sm">
              {data.mood.distribution.map((entry) => (
                <li key={entry.mood} className="flex items-center gap-3">
                  <span className="w-16 text-ink-2">
                    {t(MOOD_LABELS[entry.mood] ?? 'year.mood.label.3')}
                  </span>
                  <span className="h-1.5 flex-1 rounded-full bg-surface-3">
                    <span
                      className="block h-full rounded-full bg-action"
                      style={{
                        width: moodDays === 0 ? '0%' : `${String((entry.count / moodDays) * 100)}%`,
                      }}
                    />
                  </span>
                  <span className="w-20 text-right text-ink-3 tabular-nums">
                    {t('year.mood.entry', {
                      count: entry.count,
                      percent: formatPercent(moodDays === 0 ? 0 : entry.count / moodDays, {
                        maximumFractionDigits: 0,
                      }),
                    })}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </Section>

      <Section title={t('year.written.title')} hint={t('year.written.hint')}>
        <div className="grid grid-cols-3 gap-3">
          <div className="grid gap-1">
            <span className="font-display text-3xl text-ink tabular-nums">
              {data.notes.journalDays}
            </span>
            <span className="text-sm text-ink-3">{t('year.written.journal')}</span>
          </div>
          <div className="grid gap-1">
            <span className="font-display text-3xl text-ink tabular-nums">
              {data.notes.reviews}
            </span>
            <span className="text-sm text-ink-3">{t('year.written.reviews')}</span>
          </div>
          <div className="grid gap-1">
            <span className="font-display text-3xl text-ink tabular-nums">
              {data.notes.written}
            </span>
            <span className="text-sm text-ink-3">
              {t('year.written.notes')}{' '}
              <span className="text-xs">{t('year.written.notesHint')}</span>
            </span>
          </div>
        </div>
      </Section>

      <section aria-labelledby="ano-destaques" className="grid gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="ano-destaques" className="font-display text-xl font-medium text-ink">
            {t('year.highlights.title')}
          </h2>
          <p className="text-sm text-ink-3">
            {t('year.highlights.hint', { count: data.highlights.length })}
          </p>
        </div>
        {data.highlights.length === 0 ? (
          <p className="text-sm text-ink-3">{t('year.highlights.empty')}</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {data.highlights.map((highlight, index) => {
              const review = reviewHighlights.has(`${highlight.day}|${highlight.text}`);
              return (
                <article
                  key={`${highlight.day}-${String(index)}`}
                  className="grid gap-1 rounded-lg border border-line bg-surface p-card"
                >
                  <p className="flex items-center gap-1.5 text-xs text-ink-3">
                    {review ? (
                      <>
                        <BookHeart aria-hidden="true" className="size-3.5" />
                        {longDayBelow(highlight.day)} ·{' '}
                        {t('year.highlights.review', { week: isoWeek(highlight.day) })}
                      </>
                    ) : (
                      <>
                        <Star aria-hidden="true" className="size-3.5" />
                        {longDayBelow(highlight.day)} · {t('year.highlights.journal')}
                      </>
                    )}
                  </p>
                  <p className="font-display text-base text-pretty text-ink italic">
                    {highlight.text}
                  </p>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function longDayBelow(day: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
  }).format(new Date(instantOfDay(day)));
}
