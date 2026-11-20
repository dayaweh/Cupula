import type { AgendaOccurrence } from '@cupula/contracts';
import { formatDateLong } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button, EmptyState, Skeleton } from '@cupula/ui';
import { useId } from 'react';
import { LoadError } from '../../query-state.tsx';
import { AgendaItem, agendaSummary, occurrenceSourceLabel } from '../agenda-item.tsx';
import { localDay } from '../fullcalendar-adapter.tsx';

export interface AgendaDayGroup {
  readonly day: string;
  readonly items: readonly AgendaOccurrence[];
}

export function dayInstant(day: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (match === null) return Date.now();
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
}

export function groupByDay(
  items: readonly AgendaOccurrence[],
  displayTimeZone: string,
): AgendaDayGroup[] {
  const groups = new Map<string, AgendaOccurrence[]>();
  for (const item of items) {
    const zone = item.allDay ? item.timeZone : displayTimeZone;
    const day = localDay(item.start, zone);
    const bucket = groups.get(day);
    if (bucket === undefined) groups.set(day, [item]);
    else bucket.push(item);
  }
  return [...groups.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([day, groupItems]) => ({
      day,
      items: [...groupItems].sort((left, right) =>
        left.start === right.start
          ? left.title.localeCompare(right.title)
          : left.start - right.start,
      ),
    }));
}

export interface AgendaViewProps {
  readonly items: readonly AgendaOccurrence[];
  readonly timeZone: string;
  readonly periodLabel?: string | undefined;
  readonly loading?: boolean | undefined;
  readonly error?: unknown;
  readonly onRetry?: (() => void) | undefined;
  readonly truncated?: boolean | undefined;
  readonly onOpenAgenda?: (() => void) | undefined;
  readonly onLoadMore?: (() => void) | undefined;
  readonly loadingMore?: boolean | undefined;
  readonly onCreate?: (() => void) | undefined;
  readonly onOpen?: ((occurrence: AgendaOccurrence) => void) | undefined;
  readonly onToggle?: ((occurrence: AgendaOccurrence) => void) | undefined;
  readonly onDelete?: ((occurrence: AgendaOccurrence) => void) | undefined;
  readonly sourceLabels?: ReadonlyMap<string, string> | undefined;
}

function sourceLabelOf(
  occurrence: AgendaOccurrence,
  sourceLabels: ReadonlyMap<string, string> | undefined,
): string | null {
  return occurrenceSourceLabel(occurrence, sourceLabels);
}

export function AgendaView({
  items,
  timeZone,
  periodLabel,
  loading = false,
  error,
  onRetry,
  truncated = false,
  onOpenAgenda,
  onLoadMore,
  loadingMore = false,
  onCreate,
  onOpen,
  onToggle,
  onDelete,
  sourceLabels,
}: AgendaViewProps) {
  const t = useT();
  const headingId = useId();
  const groups = groupByDay(items, timeZone);
  const summary = agendaSummary(items, t);
  const announcement =
    periodLabel === undefined
      ? summary
      : t('calendar.views.announce', { period: periodLabel, summary });

  return (
    <section
      aria-labelledby={headingId}
      aria-busy={loading || undefined}
      className="grid min-w-0 gap-4"
    >
      <h2 id={headingId} className="sr-only">
        {t('calendar.views.agenda.label')}
      </h2>

      <p aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>

      {error !== undefined ? (
        <LoadError
          title={t('calendar.views.errorTitle')}
          error={error}
          onRetry={() => {
            onRetry?.();
          }}
        />
      ) : loading && items.length === 0 ? (
        <div role="status" aria-label={t('calendar.views.loading')} className="grid gap-3">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="grid gap-2">
              <Skeleton className="h-4 w-40" />
              <Skeleton shape="block" className="h-11 w-full" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          size="sm"
          title={t('calendar.views.emptyTitle')}
          description={t('calendar.views.emptyDescription')}
          {...(onCreate === undefined
            ? {}
            : {
                action: (
                  <Button
                    onClick={() => {
                      onCreate();
                    }}
                  >
                    {t('calendar.views.emptyAction')}
                  </Button>
                ),
              })}
        />
      ) : (
        <>
          {loading ? (
            <span role="status" className="text-sm text-ink-3">
              {t('calendar.views.loading')}
            </span>
          ) : null}

          <div className="grid min-w-0 gap-6">
            {groups.map((group) => (
              <section
                key={group.day}
                aria-labelledby={`${headingId}-${group.day}`}
                className="grid min-w-0 gap-2"
              >
                <h3
                  id={`${headingId}-${group.day}`}
                  className="text-sm font-medium tracking-wide text-ink-3 uppercase"
                >
                  {formatDateLong(dayInstant(group.day), { weekday: true })}
                </h3>
                <ul className="grid min-w-0 gap-1.5">
                  {group.items.map((occurrence) => (
                    <li
                      key={`${occurrence.kind}:${occurrence.id}:${occurrence.occurrenceAt}`}
                      className="min-w-0"
                    >
                      <AgendaItem
                        occurrence={occurrence}
                        displayTimeZone={timeZone}
                        sourceLabel={sourceLabelOf(occurrence, sourceLabels)}
                        onOpen={onOpen}
                        onToggle={onToggle}
                        onDelete={onDelete}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>

          {truncated ? (
            <p className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-surface-2 px-3 py-2 text-sm text-ink-2">
              <span className="min-w-0 flex-1">{t('calendar.views.truncated')}</span>
              {onOpenAgenda === undefined ? null : (
                <Button variant="ghost" size="sm" onClick={onOpenAgenda}>
                  {t('calendar.views.truncatedAction')}
                </Button>
              )}
            </p>
          ) : null}

          {onLoadMore === undefined ? null : (
            <Button
              variant="secondary"
              className="justify-self-center"
              loading={loadingMore}
              onClick={onLoadMore}
            >
              {t('calendar.views.loadMore')}
            </Button>
          )}
        </>
      )}
    </section>
  );
}
