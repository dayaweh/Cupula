import type { AgendaOccurrence } from '@cupula/contracts';
import { formatDate, formatDateLong, type Translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button, Skeleton, cn } from '@cupula/ui';
import { useCallback, useId, useMemo, useState } from 'react';
import { LoadError } from '../../query-state.tsx';
import {
  AgendaItem,
  agendaItemLabel,
  agendaSummary,
  occurrenceSourceLabel,
  shortZoneLabel,
  timeInZone,
} from '../agenda-item.tsx';
import {
  CalendarSurface,
  localDay,
  type ExternalDrop,
  type OccurrenceRef,
  type SelectedRange,
} from '../fullcalendar-adapter.tsx';
import { occurrenceFromRef, useCalendarDrag, type MoveHandler } from '../use-calendar-drag.ts';
import { dayInstant, groupByDay } from './agenda-view.tsx';

const DAY_MS = 86_400_000;
const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function shiftDay(day: string, amount: number): string {
  const match = DAY_KEY.exec(day);
  if (match === null) return day;
  const date = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) + amount * DAY_MS,
  );
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function weekStart(day: string, weekStartsOn: number): string {
  const weekday = new Date(dayInstant(day)).getUTCDay();
  return shiftDay(day, -(((weekday - weekStartsOn + 7) % 7) + 7) % 7);
}

export function weekDays(day: string, weekStartsOn: number): string[] {
  const start = weekStart(day, weekStartsOn);
  return Array.from({ length: 7 }, (_, index) => shiftDay(start, index));
}

const TIME_GRID_THEME_CLASSES = [
  '[--fc-border-color:var(--line)]',
  '[--fc-page-bg-color:var(--surface)]',
  '[--fc-neutral-bg-color:var(--surface-2)]',
  '[--fc-today-bg-color:var(--area-calendar-wash)]',
  '[--fc-highlight-color:var(--area-calendar-wash)]',
  '[--fc-now-indicator-color:var(--area-calendar-deep)]',
  '[&_.fc-agenda-item]:bg-area-soft!',
  '[&_.fc-agenda-item]:[--fc-event-text-color:var(--area-deep)]',
  '[&_.fc-agenda-item]:[--fc-event-border-color:var(--area-deep)]',
  '[&_.fc-agenda-palette-blue]:[--area-soft:var(--area-calendar-soft)]',
  '[&_.fc-agenda-palette-blue]:[--area-deep:var(--area-calendar-deep)]',
  '[&_.fc-agenda-palette-amber]:[--area-soft:var(--area-notes-soft)]',
  '[&_.fc-agenda-palette-amber]:[--area-deep:var(--area-notes-deep)]',
  '[&_.fc-agenda-palette-orange]:[--area-soft:var(--area-goals-soft)]',
  '[&_.fc-agenda-palette-orange]:[--area-deep:var(--area-goals-deep)]',
  '[&_.fc-agenda-palette-green]:[--area-soft:var(--area-finance-soft)]',
  '[&_.fc-agenda-palette-green]:[--area-deep:var(--area-finance-deep)]',
  '[&_.fc-agenda-palette-violet]:[--area-soft:var(--area-projects-soft)]',
  '[&_.fc-agenda-palette-violet]:[--area-deep:var(--area-projects-deep)]',
  '[&_.fc-agenda-palette-red]:[--area-soft:var(--area-people-soft)]',
  '[&_.fc-agenda-palette-red]:[--area-deep:var(--area-people-deep)]',
  '[&_.fc-agenda-palette-teal]:[--area-soft:var(--area-travel-soft)]',
  '[&_.fc-agenda-palette-teal]:[--area-deep:var(--area-travel-deep)]',
  '[&_.fc-agenda-palette-magenta]:[--area-soft:var(--area-dreams-soft)]',
  '[&_.fc-agenda-palette-magenta]:[--area-deep:var(--area-dreams-deep)]',
  '[&_.fc-timegrid-slot-label-cushion]:px-1 [&_.fc-timegrid-slot-label-cushion]:text-2xs',
  '[&_.fc-timegrid-slot-label-cushion]:text-ink-3',
  '[&_.fc-col-header-cell-cushion]:py-1 [&_.fc-col-header-cell-cushion]:text-xs',
  '[&_.fc-col-header-cell-cushion]:font-medium [&_.fc-col-header-cell-cushion]:text-ink-3',
  '[&_.fc-event]:rounded-sm [&_.fc-event]:text-2xs',
  '[&_.fc-event-main]:px-1 [&_.fc-event-main]:py-0.5',
  '[&_.fc-event-time]:hidden',
].join(' ');

const MINUTE_MS = 60_000;

function occurrenceKey(occurrence: AgendaOccurrence): string {
  return `${occurrence.kind}:${occurrence.id}:${occurrence.occurrenceAt}`;
}

function travelMinutesOf(occurrence: AgendaOccurrence): number | null {
  if (occurrence.kind !== 'event' || occurrence.allDay) return null;
  const minutes = occurrence.meta.travelMinutes;
  return minutes === undefined || minutes <= 0 ? null : minutes;
}

export function travelOccurrences(
  items: readonly AgendaOccurrence[],
  t: Translate,
): AgendaOccurrence[] {
  const blocks: AgendaOccurrence[] = [];
  for (const occurrence of items) {
    const minutes = travelMinutesOf(occurrence);
    if (minutes === null) continue;
    const start = occurrence.start - minutes * MINUTE_MS;
    blocks.push({
      kind: 'event',
      id: occurrence.id,
      occurrenceAt: start,
      title: t('calendar.timeGrid.travelTitle', { minutes }),
      start,
      end: occurrence.start,
      allDay: false,
      timeZone: occurrence.timeZone,
      palette: 'teal',
      icon: occurrence.icon,
      sourceId: occurrence.sourceId,
      navigable: false,
      meta: {},
    });
  }
  return blocks;
}

export function timeGridItems(
  items: readonly AgendaOccurrence[],
  displayTimeZone: string,
  t: Translate,
): AgendaOccurrence[] {
  const timed = items
    .filter((occurrence) => !occurrence.allDay)
    .map((occurrence) => {
      const zone =
        occurrence.timeZone === displayTimeZone ? '' : ` · ${shortZoneLabel(occurrence.timeZone)}`;
      return {
        ...occurrence,
        title: `${timeInZone(occurrence.start, displayTimeZone)}–${timeInZone(
          occurrence.end,
          displayTimeZone,
        )} ${occurrence.title}${zone}`,
      };
    });
  const allDay = items.filter((occurrence) => occurrence.allDay);
  return [...travelOccurrences(items, t), ...allDay, ...timed];
}

export interface WeekViewProps {
  readonly items: readonly AgendaOccurrence[];
  readonly date: string;
  readonly timeZone: string;
  readonly weekStartsOn?: number | undefined;
  readonly periodLabel?: string | undefined;
  readonly loading?: boolean | undefined;
  readonly error?: unknown;
  readonly onRetry?: (() => void) | undefined;
  readonly truncated?: boolean | undefined;
  readonly onOpenAgenda?: (() => void) | undefined;
  readonly onCreate?: ((day: string) => void) | undefined;
  readonly onOpenDay?: ((day: string) => void) | undefined;
  readonly onOpen?: ((occurrence: AgendaOccurrence) => void) | undefined;
  readonly sourceLabels?: ReadonlyMap<string, string> | undefined;
  readonly onMove?: MoveHandler | undefined;
  readonly onDropTask?: ((drop: ExternalDrop) => void) | undefined;
}

export interface TimeGridViewProps extends WeekViewProps {
  readonly mode: 'week' | 'day';
  readonly weekStartsOn: number;
}

interface DayItemsProps {
  readonly items: readonly AgendaOccurrence[];
  readonly timeZone: string;
  readonly sourceLabels: ReadonlyMap<string, string> | undefined;
  readonly onOpen: ((occurrence: AgendaOccurrence) => void) | undefined;
  readonly withHours: boolean;
}

interface DayRow {
  readonly occurrence: AgendaOccurrence;
  readonly hour: string | null;
  readonly startsHour: boolean;
  readonly travel: string | null;
}

function buildRows(
  items: readonly AgendaOccurrence[],
  timeZone: string,
  withHours: boolean,
  t: Translate,
): DayRow[] {
  let previous: string | null = null;
  return items.map((occurrence) => {
    const minutes = travelMinutesOf(occurrence);
    const hour =
      withHours && !occurrence.allDay ? timeInZone(occurrence.start, timeZone).slice(0, 2) : null;
    const startsHour = hour !== null && hour !== previous;
    if (hour !== null) previous = hour;
    return {
      occurrence,
      hour,
      startsHour,
      travel:
        minutes === null
          ? null
          : t('calendar.timeGrid.travelBefore', { minutes, title: occurrence.title }),
    };
  });
}

function DayItems({ items, timeZone, sourceLabels, onOpen, withHours }: DayItemsProps) {
  const t = useT();
  if (items.length === 0) {
    return <p className="pl-1 text-2xs text-ink-3">{t('calendar.timeGrid.emptyDay')}</p>;
  }

  const rows = buildRows(items, timeZone, withHours, t);
  return (
    <ul className="grid min-w-0 gap-1.5">
      {rows.map((row) => (
        <li key={occurrenceKey(row.occurrence)} className="grid min-w-0 gap-0.5">
          {row.startsHour && row.hour !== null ? (
            <h4 className="text-2xs font-medium tracking-wide text-ink-3 tabular-nums uppercase">
              {t('calendar.timeGrid.hourHeading', { hour: Number(row.hour) })}
            </h4>
          ) : null}
          {row.travel === null ? null : <p className="pl-1 text-2xs text-ink-3">{row.travel}</p>}
          <AgendaItem
            occurrence={row.occurrence}
            displayTimeZone={timeZone}
            sourceLabel={occurrenceSourceLabel(row.occurrence, sourceLabels)}
            onOpen={onOpen}
          />
        </li>
      ))}
    </ul>
  );
}

function periodOf(days: readonly string[]): string {
  const first = days[0];
  const last = days[days.length - 1];
  if (first === undefined) return '';
  if (last === undefined || last === first) {
    return formatDateLong(dayInstant(first), { weekday: true });
  }
  return `${formatDate(dayInstant(first))} – ${formatDate(dayInstant(last))}`;
}

export function TimeGridView({
  mode,
  items,
  date,
  timeZone,
  weekStartsOn,
  periodLabel: label,
  loading = false,
  error,
  onRetry,
  truncated = false,
  onOpenAgenda,
  onCreate,
  onOpenDay,
  onOpen,
  sourceLabels,
  onMove,
  onDropTask,
}: TimeGridViewProps) {
  const t = useT();
  const days = useMemo(
    () => (mode === 'week' ? weekDays(date, weekStartsOn) : [date]),
    [mode, date, weekStartsOn],
  );
  const byDay = useMemo(() => {
    const map = new Map<string, readonly AgendaOccurrence[]>();
    for (const group of groupByDay(items, timeZone)) map.set(group.day, group.items);
    return map;
  }, [items, timeZone]);
  const gridInputs = useMemo(() => timeGridItems(items, timeZone, t), [items, timeZone, t]);
  const drag = useCalendarDrag({ items, timeZone, onMove });
  const gridHintId = useId();

  const eventLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const occurrence of items) {
      map.set(
        `${occurrence.kind}:${occurrence.id}:${occurrence.occurrenceAt}`,
        agendaItemLabel({
          occurrence,
          displayTimeZone: timeZone,
          sourceLabel: occurrenceSourceLabel(occurrence, sourceLabels),
          t,
        }),
      );
    }
    return map;
  }, [items, sourceLabels, t, timeZone]);
  const eventLabel = useCallback(
    (ref: OccurrenceRef) => eventLabels.get(`${ref.kind}:${ref.id}:${ref.occurrenceAt}`) ?? null,
    [eventLabels],
  );

  const [today] = useState(() => localDay(Date.now(), timeZone));

  const heading =
    mode === 'week' ? t('calendar.timeGrid.week.label') : t('calendar.timeGrid.day.label');
  const period = label ?? periodOf(days);
  const announcement = t('calendar.views.announce', {
    period,
    summary: agendaSummary(items, t),
  });
  const emptyHint =
    mode === 'week' ? t('calendar.timeGrid.week.emptyHint') : t('calendar.timeGrid.day.emptyHint');

  const handleEventClick = (ref: OccurrenceRef): void => {
    const found = occurrenceFromRef(ref, items);
    if (found !== null) {
      onOpen?.(found);
      return;
    }
    const ahead = items.find(
      (item) =>
        item.kind === ref.kind &&
        item.id === ref.id &&
        item.start - (item.meta.travelMinutes ?? 0) * MINUTE_MS === ref.occurrenceAt,
    );
    if (ahead !== undefined) onOpen?.(ahead);
  };

  const handleSelect = (range: SelectedRange): void => {
    onCreate?.(localDay(range.from, timeZone));
  };

  return (
    <section
      aria-label={heading}
      aria-busy={loading || drag.pending || undefined}
      aria-describedby={gridHintId}
      data-view={mode}
      className="grid min-w-0 gap-3"
    >
      <p aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>
      <p aria-live="polite" aria-atomic="true" className="sr-only" data-drag-announcement>
        {drag.announcement}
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
        <div role="status" aria-label={t('calendar.views.loading')} className="grid gap-1.5">
          {Array.from({ length: 6 }, (_, row) => (
            <Skeleton key={row} shape="block" className="h-12" />
          ))}
        </div>
      ) : (
        <>
          {items.length === 0 ? (
            <div className="flex flex-wrap items-center gap-3 rounded-md border border-dashed border-line-strong bg-surface-2 px-3 py-2">
              <span className="min-w-0 flex-1 text-sm text-ink-2">{emptyHint}</span>
              {onCreate === undefined ? null : (
                <Button
                  size="sm"
                  onClick={() => {
                    onCreate(date);
                  }}
                >
                  {t('calendar.views.emptyAction')}
                </Button>
              )}
            </div>
          ) : null}

          {loading ? (
            <span role="status" className="text-sm text-ink-3">
              {t('calendar.views.loading')}
            </span>
          ) : null}

          <div
            className={cn(
              'hidden min-w-0 rounded-lg border border-line bg-surface p-2 sm:block sm:min-h-96 sm:max-h-[75dvh] sm:overflow-y-auto',
              TIME_GRID_THEME_CLASSES,
            )}
          >
            <CalendarSurface
              items={gridInputs}
              view={mode}
              date={date}
              timeZone={timeZone}
              weekStartsOn={weekStartsOn}
              editable={drag.editable}
              selectable={onCreate !== undefined}
              eventLabel={eventLabel}
              {...(onOpen === undefined ? {} : { onEventClick: handleEventClick })}
              {...(drag.editable ? { onEventChange: drag.handleChange } : {})}
              {...(onCreate === undefined ? {} : { onSelect: handleSelect })}
              {...(onDropTask === undefined ? {} : { droppable: true, onDrop: onDropTask })}
            />
          </div>

          <div className="grid min-w-0 gap-4 sm:hidden">
            {days.map((day) => {
              const dayItems = byDay.get(day) ?? [];
              const dayLabel = formatDateLong(dayInstant(day), { weekday: true });
              const summary = agendaSummary(dayItems, t);
              return (
                <section
                  key={day}
                  aria-label={t('calendar.timeGrid.dayBlockLabel', { date: dayLabel, summary })}
                  data-day={day}
                  data-today={day === today ? 'true' : undefined}
                  className="grid min-w-0 gap-1.5 rounded-md border border-line bg-surface px-2 py-2 data-[today=true]:border-area-deep"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <h3 className="min-w-0 flex-1 basis-40 text-sm font-medium text-ink">
                      {dayLabel}
                    </h3>
                    <span className="text-2xs text-ink-3">{summary}</span>
                    {onOpenDay === undefined || mode === 'day' ? null : (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          onOpenDay(day);
                        }}
                      >
                        {t('calendar.timeGrid.openDay')}
                      </Button>
                    )}
                  </div>
                  <DayItems
                    items={dayItems}
                    timeZone={timeZone}
                    sourceLabels={sourceLabels}
                    onOpen={onOpen}
                    withHours={mode === 'day'}
                  />
                </section>
              );
            })}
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

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-ink-3">
            <p className="min-w-0 flex-1 max-sm:basis-full">
              {drag.editable ? t('calendar.timeGrid.dragHint') : t('calendar.timeGrid.touchHint')}
            </p>
            <p id={gridHintId} className="min-w-0">
              {t('calendar.timeGrid.gridHint')}
            </p>
            {onOpenAgenda === undefined ? null : (
              <Button variant="ghost" size="sm" onClick={onOpenAgenda}>
                {t('calendar.views.openAgenda')}
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

export function WeekView({ weekStartsOn = 0, ...rest }: WeekViewProps) {
  return <TimeGridView {...rest} mode="week" weekStartsOn={weekStartsOn} />;
}
