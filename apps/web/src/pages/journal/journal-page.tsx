import type { JournalDay } from '@cupula/contracts';
import { formatNumber, type MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button, Card } from '@cupula/ui';
import { BookHeart, ChevronLeft, ChevronRight, Star } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useJournalMonth } from '../../api/journal-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { todayInZone } from '../goals/habit-date.ts';
import { useUserTimeZone } from '../goals/habit-time-zone.ts';
import { useSettings } from '../../api/hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { MoodFace, moodLabelKey, isMood } from './mood-picker.tsx';
import { longDay, plusDays } from './journal-date.ts';

const WEEKDAY_LABELS: readonly MessageKey[] = [
  'journal.weekday.sun',
  'journal.weekday.mon',
  'journal.weekday.tue',
  'journal.weekday.wed',
  'journal.weekday.thu',
  'journal.weekday.fri',
  'journal.weekday.sat',
];

function monthLabel(month: string): string {
  const [year, index] = month.split('-');
  const instant = new Date(Date.UTC(Number(year), Number(index) - 1, 15, 12));
  const text = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(instant);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function shiftMonth(month: string, delta: number): string {
  const [year, index] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year ?? 2000, (index ?? 1) - 1 + delta, 1));
  return date.toISOString().slice(0, 7);
}

function daysInMonth(month: string): number {
  const [year, index] = month.split('-').map(Number);
  return new Date(Date.UTC(year ?? 2000, index ?? 1, 0)).getUTCDate();
}

function firstWeekday(month: string): number {
  const [year, index] = month.split('-').map(Number);
  return new Date(Date.UTC(year ?? 2000, (index ?? 1) - 1, 1)).getUTCDay();
}

function dayKey(month: string, date: number): string {
  return `${month}-${String(date).padStart(2, '0')}`;
}

export function JournalPage() {
  const t = useT();
  useDocumentTitle(t('journal.title'));
  const timeZone = useUserTimeZone();
  const settings = useSettings();
  const today = todayInZone(timeZone);
  const [month, setMonth] = useState(today.slice(0, 7));
  const query = useJournalMonth(month);

  const byDay = new Map((query.data?.items ?? []).map((item) => [item.day, item]));
  const total = daysInMonth(month);
  const entries = [...byDay.values()].filter((item) => item.day.startsWith(month));
  const notes = entries.filter((item) => item.pageId !== null).length;
  const moods = entries.flatMap((item) => (item.mood === null ? [] : [item.mood]));
  const average =
    moods.length === 0 ? null : moods.reduce((sum, mood) => sum + mood, 0) / moods.length;
  const stars = entries.filter((item) => item.starred).length;
  const weekStartsOn = settings.data?.calendar.weekStartsOn ?? 0;
  const leading = (firstWeekday(month) - weekStartsOn + 7) % 7;
  const cells: number = leading + total;
  const trailing = (7 - (cells % 7)) % 7;

  const marksOf = (day: string, entry: JournalDay | undefined): string => {
    const marks: string[] = [];
    if (day === today) marks.push(t('journal.calendar.todayMark'));
    marks.push(
      t(
        entry?.pageId === null || entry?.pageId === undefined
          ? 'journal.calendar.noJournal'
          : 'journal.calendar.hasJournal',
      ),
    );
    if (isMood(entry?.mood)) {
      marks.push(t('journal.calendar.moodMark', { mood: t(moodLabelKey(entry.mood)) }));
    }
    if (entry?.starred === true) marks.push(t('journal.calendar.starMark'));
    return marks.join(', ');
  };

  const labelOf = (day: string, entry: JournalDay | undefined): string =>
    t('journal.calendar.dayLabel', { date: longDay(day, timeZone), marks: marksOf(day, entry) });

  const moveFocus = (day: string, days: number): void => {
    const target = plusDays(day, days);
    if (!target.startsWith(month)) return;
    const element = document.querySelector<HTMLElement>(`[data-journal-day="${target}"]`);
    element?.focus();
  };

  return (
    <div data-area="notes" className="grid min-w-0 gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid min-w-0 gap-2">
          <h1 className="font-display text-3xl font-normal tracking-snug text-ink sm:text-4xl">
            {t('journal.title')}
          </h1>
          <p className="max-w-[60ch] text-base text-pretty text-ink-2">
            {t('journal.description')}
          </p>
        </div>
        <Button asChild iconStart={<BookHeart aria-hidden="true" />}>
          <Link to={`/diario/${today}`}>{t('journal.today')}</Link>
        </Button>
      </header>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <Link
          to="/revisao"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-sm text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
        >
          <BookHeart aria-hidden="true" className="size-4" />
          {t('journal.links.review')}
        </Link>
        <Link
          to={`/meu-ano/${today.slice(0, 4)}`}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-sm text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
        >
          {t('journal.links.year', { year: today.slice(0, 4) })}
        </Link>
      </div>

      <Card padding="lg" className="grid min-w-0 gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-2xl font-normal text-ink">{monthLabel(month)}</h2>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              aria-label={t('journal.calendar.previous')}
              iconStart={<ChevronLeft aria-hidden="true" />}
              onClick={() => {
                setMonth(shiftMonth(month, -1));
              }}
            />
            <Button
              variant="secondary"
              size="sm"
              aria-label={t('journal.calendar.next')}
              iconStart={<ChevronRight aria-hidden="true" />}
              onClick={() => {
                setMonth(shiftMonth(month, 1));
              }}
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setMonth(today.slice(0, 7));
              }}
            >
              {t('journal.calendar.today')}
            </Button>
          </div>
        </div>

        {query.isPending ? (
          <LoadingRows label={t('journal.loading')} rows={3} />
        ) : query.isError ? (
          <LoadError
            title={t('journal.errorTitle')}
            error={query.error}
            onRetry={() => {
              void query.refetch();
            }}
          />
        ) : (
          <div role="group" aria-label={t('journal.calendar.label')} className="grid min-w-0 gap-2">
            <ol className="grid grid-cols-7 gap-1.5" aria-hidden="true">
              {Array.from({ length: 7 }, (_, index) => (
                <li key={index} className="px-2 text-center text-2xs text-ink-3">
                  {t(WEEKDAY_LABELS[(index + weekStartsOn) % 7] ?? 'journal.weekday.sun')}
                </li>
              ))}
            </ol>
            <ol className="grid grid-cols-7 gap-1.5">
              {Array.from({ length: leading }, (_, index) => (
                <li key={`blank-${String(index)}`} aria-hidden="true" />
              ))}
              {Array.from({ length: total }, (_, index) => {
                const date = index + 1;
                const day = dayKey(month, date);
                const entry = byDay.get(day);
                const future = day > today;
                const classes =
                  'flex min-h-19 w-full flex-col items-start gap-1 rounded-md border border-line p-2 text-left';
                const content = (
                  <>
                    <span className="text-sm tabular-nums text-ink">{date}</span>
                    <span className="flex items-center gap-1">
                      {isMood(entry?.mood) ? (
                        <MoodFace mood={entry.mood} className="size-6" />
                      ) : null}
                      {entry?.starred === true ? (
                        <Star
                          aria-hidden="true"
                          className="size-3.5 fill-area-mid text-area-deep"
                        />
                      ) : null}
                    </span>
                  </>
                );
                return (
                  <li key={day} className="min-w-0">
                    {future ? (
                      <span
                        aria-disabled="true"
                        aria-label={labelOf(day, entry)}
                        data-journal-day={day}
                        className={`${classes} bg-surface-2 text-ink-3`}
                      >
                        {content}
                      </span>
                    ) : (
                      <Link
                        to={`/diario/${day}`}
                        aria-label={labelOf(day, entry)}
                        data-journal-day={day}
                        onKeyDown={(event) => {
                          const step =
                            event.key === 'ArrowRight'
                              ? 1
                              : event.key === 'ArrowLeft'
                                ? -1
                                : event.key === 'ArrowDown'
                                  ? 7
                                  : event.key === 'ArrowUp'
                                    ? -7
                                    : 0;
                          if (step === 0) return;
                          event.preventDefault();
                          moveFocus(day, step);
                        }}
                        className={`${classes} ${
                          entry?.pageId !== null && entry?.pageId !== undefined
                            ? 'bg-area-soft/50'
                            : 'bg-surface'
                        } ${day === today ? 'outline-2 outline-action' : ''} hover:bg-surface-3 focus-visible:outline-2 focus-visible:outline-focus`}
                      >
                        {content}
                      </Link>
                    )}
                  </li>
                );
              })}
              {Array.from({ length: trailing }, (_, index) => {
                const day = plusDays(dayKey(month, total), index + 1);
                return (
                  <li key={`next-${day}`} className="min-w-0">
                    <span
                      aria-disabled="true"
                      aria-label={longDay(day, timeZone)}
                      className="flex min-h-19 w-full flex-col rounded-md border border-line/60 p-2 text-sm text-ink-3"
                    >
                      {Number(day.slice(8, 10))}
                    </span>
                  </li>
                );
              })}
            </ol>
            <p className="text-xs text-ink-3">{t('journal.calendar.legend')}</p>
          </div>
        )}
      </Card>

      <div
        role="group"
        aria-label={t('journal.calendar.summary')}
        className="rounded-xl border border-line"
      >
        <dl className="grid grid-cols-1 divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="grid gap-1 p-4">
            <dt className="text-sm text-ink-3">{t('journal.calendar.daysWithJournal')}</dt>
            <dd className="font-display text-2xl text-ink">
              {t('journal.calendar.daysWithJournalValue', { count: notes, total })}
            </dd>
          </div>
          <div className="grid gap-1 p-4">
            <dt className="text-sm text-ink-3">{t('journal.calendar.averageMood')}</dt>
            <dd className="font-display text-2xl text-ink">
              {average === null
                ? '—'
                : t('journal.calendar.averageMoodValue', {
                    average: formatNumber(average, { maximumFractionDigits: 1 }),
                  })}
            </dd>
          </div>
          <div className="grid gap-1 p-4">
            <dt className="text-sm text-ink-3">{t('journal.calendar.stars')}</dt>
            <dd className="font-display text-2xl text-ink">
              {t('journal.calendar.starsValue', { count: stars })}
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
