import {
  AGENDA_SOURCE_IDS,
  DEFAULT_SETTINGS,
  type AgendaKind,
  type AgendaOccurrence,
  type AgendaSourceId,
  type CalendarPalette,
  type CalendarSummary,
  type EventCreateInput,
  type EventDetail,
  type EventMoveInput,
  type EventScope,
  type EventUpdateInput,
  type EventWriteResult,
  type TaskSummary,
  type TaskTimeBlockInput,
} from '@cupula/contracts';
import { TIME_ZONE, type MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  AreaAtmosphere,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DrawerContent,
  IconButton,
  PageHeader,
  Skeleton,
  Tabs,
  TabsContent,
  useToast,
} from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarDays, X } from 'lucide-react';
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
} from 'react';
import { NavLink, Outlet, useNavigate, useSearchParams } from 'react-router';
import {
  AGENDA_PAGE_SIZE,
  agendaKeys,
  selectAgendaItems,
  selectTaskItems,
  useAgendaFeed,
  useAgendaGridFeed,
  useCalendars,
  useCreateCalendar,
  useCreateEvent,
  useDeleteCalendar,
  useDeleteEvent,
  useDuplicateEvent,
  useEvent,
  useLinkEventPage,
  useMoveEvent,
  useSetEventReminders,
  useTasks,
  useUpdateCalendar,
  useUpdateEvent,
  type AgendaWindow,
} from '../../api/agenda-hooks.ts';
import { getEvent, isEventConflict } from '../../api/calendar.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { useGoogleConflictItems, useGoogleStatus, useSyncNow } from '../../api/google-hooks.ts';
import { usePatchSettings, useSettings } from '../../api/hooks.ts';
import { usePage } from '../../api/notes-hooks.ts';
import { useCreateTimeBlock } from '../../api/projects-hooks.ts';
import { undoActivity } from '../../api/resources.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError } from '../query-state.tsx';
import { billDestination, internalOccurrenceLink } from './agenda-item.tsx';
import { CalendarToolbar } from './calendar-toolbar.tsx';
import {
  CalendarFormDialog,
  CalendarSidebar,
  type CalendarFormValues,
  type CalendarGoogleSidebar,
} from './calendar-sidebar.tsx';
import {
  EventDialog,
  type EventDialogConflict,
  type EventFormValues,
  type EventLinkedPage,
  type EventSaveInput,
} from './event-dialog.tsx';
import type { ExternalDrop } from './fullcalendar-adapter.tsx';
import { googleMirrorOf } from './google-mirror-mark.tsx';
import { NotePickerDialog } from './note-picker.tsx';
import {
  TaskSchedulePanel,
  TimeBlockDialog,
  blockWindowFromDrop,
  blockWindowFromMenu,
  type TaskBlockWindow,
} from './task-schedule.tsx';
import { parseZonedDateTimeInput } from './timezone-select.tsx';
import type { MoveHandler, MoveRequest, MoveResult } from './use-calendar-drag.ts';
import { CALENDAR_VIEW_IDS, type CalendarViewId } from './views.ts';

const DAY_MS = 86_400_000;
const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

interface DayParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function cachedFormatter(
  locale: string,
  key: string,
  timeZone: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const cacheKey = `${locale}|${key}|${timeZone}`;
  const cached = formatterCache.get(cacheKey);
  if (cached !== undefined) return cached;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat(locale, { ...options, timeZone });
  } catch {
    formatter = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
  }
  formatterCache.set(cacheKey, formatter);
  return formatter;
}

function parseDayKey(value: string): DayParts | null {
  const match = DAY_KEY.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1_000 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function isDayKey(value: string | null): value is string {
  return value !== null && parseDayKey(value) !== null;
}

function pad(value: number): string {
  return value.toString().padStart(2, '0');
}

function dayKeyOf(parts: DayParts): string {
  return `${parts.year.toString().padStart(4, '0')}-${pad(parts.month)}-${pad(parts.day)}`;
}

function dayKeyToUtc(day: string): number {
  const parts = parseDayKey(day);
  if (parts === null) throw new RangeError(`Dia inválido: ${day}`);
  return Date.UTC(parts.year, parts.month - 1, parts.day);
}

export function addDays(day: string, amount: number): string {
  const date = new Date(dayKeyToUtc(day) + amount * DAY_MS);
  return dayKeyOf({
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  });
}

export function addMonths(day: string, amount: number): string {
  const parts = parseDayKey(day);
  if (parts === null) return day;
  const index = parts.year * 12 + (parts.month - 1) + amount;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return dayKeyOf({ year, month, day: Math.min(parts.day, lastDay) });
}

function weekdayOf(day: string): number {
  return new Date(dayKeyToUtc(day)).getUTCDay();
}

export function startOfWeek(day: string, weekStartsOn: number): string {
  const difference = (weekdayOf(day) - weekStartsOn + 7) % 7;
  return addDays(day, -difference);
}

function wallClockAsUtc(instant: number, timeZone: string): number {
  const formatter = cachedFormatter('en-US', 'wall-clock', timeZone, {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
  });
  const parts = { year: 0, month: 1, day: 1, hour: 0, minute: 0, second: 0 };
  for (const part of formatter.formatToParts(new Date(instant))) {
    if (
      part.type === 'year' ||
      part.type === 'month' ||
      part.type === 'day' ||
      part.type === 'hour' ||
      part.type === 'minute' ||
      part.type === 'second'
    ) {
      parts[part.type] = Number(part.value);
    }
  }
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

export function dayStartInZone(day: string, timeZone: string): number {
  const parts = parseDayKey(day);
  if (parts === null) return Number.NaN;
  const target = Date.UTC(parts.year, parts.month - 1, parts.day);
  let guess = target;
  for (let pass = 0; pass < 3; pass += 1) {
    const offset = target - wallClockAsUtc(guess, timeZone);
    if (offset === 0) break;
    guess += offset;
  }
  return guess;
}

export function localDayKey(instant: number, timeZone: string): string {
  const formatter = cachedFormatter('en-CA', 'day-key', timeZone, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date(instant));
}

export function todayInZone(timeZone: string): string {
  return localDayKey(Date.now(), timeZone);
}

export function periodWindow(
  view: CalendarViewId,
  day: string,
  timeZone: string,
  weekStartsOn: number,
): AgendaWindow {
  switch (view) {
    case 'day':
      return {
        from: dayStartInZone(day, timeZone),
        to: dayStartInZone(addDays(day, 1), timeZone),
      };
    case 'week': {
      const start = startOfWeek(day, weekStartsOn);
      return {
        from: dayStartInZone(start, timeZone),
        to: dayStartInZone(addDays(start, 7), timeZone),
      };
    }
    case 'agenda':
      return {
        from: dayStartInZone(day, timeZone),
        to: dayStartInZone(addDays(day, 31), timeZone),
      };
    case 'month': {
      const firstOfMonth = `${day.slice(0, 7)}-01`;
      const start = startOfWeek(firstOfMonth, weekStartsOn);
      return {
        from: dayStartInZone(start, timeZone),
        to: dayStartInZone(addDays(start, 42), timeZone),
      };
    }
  }
}

export function shiftPeriod(view: CalendarViewId, day: string, direction: 1 | -1): string {
  switch (view) {
    case 'day':
      return addDays(day, direction);
    case 'week':
      return addDays(day, 7 * direction);
    case 'month':
      return addMonths(day, direction);
    case 'agenda':
      return addDays(day, 31 * direction);
  }
}

function shortDate(day: string, timeZone: string): string {
  return cachedFormatter('pt-BR', 'short-date', timeZone, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(dayStartInZone(day, timeZone)));
}

export function formatDayLong(day: string, timeZone: string): string {
  return cachedFormatter('pt-BR', 'long-day', timeZone, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(dayStartInZone(day, timeZone)));
}

export function periodLabel(
  view: CalendarViewId,
  day: string,
  timeZone: string,
  weekStartsOn = 0,
): string {
  switch (view) {
    case 'month': {
      const first = `${day.slice(0, 7)}-01`;
      return cachedFormatter('pt-BR', 'month-year', timeZone, {
        month: 'long',
        year: 'numeric',
      }).format(new Date(dayStartInZone(first, timeZone)));
    }
    case 'day':
      return formatDayLong(day, timeZone);
    case 'week': {
      const start = startOfWeek(day, weekStartsOn);
      return `${shortDate(start, timeZone)} – ${shortDate(addDays(start, 6), timeZone)}`;
    }
    case 'agenda':
      return `${shortDate(day, timeZone)} – ${shortDate(addDays(day, 30), timeZone)}`;
  }
}

export function createEventValues(
  date: string,
  timeZone: string,
  calendarId: string | null = null,
): EventFormValues {
  return {
    calendarId,
    title: '',
    allDay: false,
    startAt: parseZonedDateTimeInput(`${date}T09:00`, timeZone),
    endAt: parseZonedDateTimeInput(`${date}T10:00`, timeZone),
    startDate: null,
    endDate: null,
    timeZone,
    description: null,
    location: null,
    linkUrl: null,
    travelMinutes: null,
    reminderMinutes: [],
    rrule: null,
    page: null,
  };
}

export function eventValuesFromDetail(
  detail: EventDetail,
  occurrence: number | null,
  page: EventLinkedPage | null,
): EventFormValues {
  const exception =
    occurrence === null
      ? undefined
      : detail.exceptions.find(
          (item) => item.kind === 'override' && item.recurrenceAt === occurrence,
        );
  const seriesSpan = Math.max(1, detail.endAt - detail.startAt);
  const startAt = exception?.startAt ?? occurrence ?? detail.startAt;
  const endAt = exception?.endAt ?? (occurrence === null ? detail.endAt : startAt + seriesSpan);
  const allDay = exception?.allDay ?? detail.allDay;
  return {
    calendarId: detail.calendarId,
    title: exception?.title ?? detail.title,
    allDay,
    startAt: allDay ? null : startAt,
    endAt: allDay ? null : endAt,
    startDate: allDay ? (exception?.startDate ?? localDayKey(startAt, detail.timeZone)) : null,
    endDate: allDay
      ? (exception?.endDate ?? localDayKey(Math.max(startAt, endAt - 1), detail.timeZone))
      : null,
    timeZone: exception?.timeZone ?? detail.timeZone,
    description: exception?.description ?? detail.description,
    location: exception?.location ?? detail.location,
    linkUrl: exception?.linkUrl ?? detail.linkUrl,
    travelMinutes: exception?.travelMinutes ?? detail.travelMinutes,
    reminderMinutes: detail.reminderMinutes ?? [],
    rrule: detail.rrule,
    page,
  };
}

function preferredCalendarId(
  calendars: readonly CalendarSummary[],
  preferred: string | null,
): string | null {
  if (preferred !== null && calendars.some((calendar) => calendar.id === preferred)) {
    return preferred;
  }
  return calendars.find((calendar) => calendar.isVisible)?.id ?? calendars[0]?.id ?? null;
}

export function eventCreateInputFrom(
  values: EventFormValues,
  calendarId: string,
): EventCreateInput {
  const when =
    values.allDay && values.startDate !== null && values.endDate !== null
      ? { allDay: true, startDate: values.startDate, endDate: values.endDate }
      : values.startAt !== null && values.endAt !== null
        ? { allDay: false, startAt: values.startAt, endAt: values.endAt }
        : { allDay: false };
  return {
    calendarId,
    title: values.title,
    description: values.description,
    location: values.location,
    linkUrl: values.linkUrl,
    ...when,
    timeZone: values.timeZone,
    travelMinutes: values.travelMinutes,
    rrule: values.rrule,
    reminderMinutes: values.reminderMinutes.length === 0 ? null : [...values.reminderMinutes],
    pageId: values.page === null ? null : values.page.id,
  };
}

export function eventUpdateInputFrom(
  values: EventFormValues,
  baseRevision: number,
  scope: EventScope | null,
  occurrence: number | null,
  page: EventLinkedPage | null | undefined,
): EventUpdateInput {
  const when =
    values.allDay && values.startDate !== null && values.endDate !== null
      ? { allDay: true, startDate: values.startDate, endDate: values.endDate }
      : values.startAt !== null && values.endAt !== null
        ? { allDay: false, startAt: values.startAt, endAt: values.endAt }
        : { allDay: false };
  const seriesFields = scope !== 'this';
  return {
    baseRevision,
    ...(scope === null ? {} : { scope }),
    ...(scope === null || scope === 'all' || occurrence === null ? {} : { occurrence }),
    ...(seriesFields && values.calendarId !== null ? { calendarId: values.calendarId } : {}),
    title: values.title,
    description: values.description,
    location: values.location,
    linkUrl: values.linkUrl,
    ...when,
    timeZone: values.timeZone,
    travelMinutes: values.travelMinutes,
    ...(scope === 'this' || scope === 'following' ? {} : { rrule: values.rrule }),
    ...(seriesFields
      ? {
          reminderMinutes: values.reminderMinutes.length === 0 ? null : [...values.reminderMinutes],
        }
      : {}),
    ...(seriesFields && page !== undefined ? { pageId: page === null ? null : page.id } : {}),
  };
}

function sameMinutes(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((minutes, index) => minutes === right[index]);
}

export interface CalendarViewProps {
  readonly view: CalendarViewId;
  readonly date: string;
  readonly window: AgendaWindow;
  readonly weekStartsOn: number;
  readonly timeZone: string;
  readonly items: readonly AgendaOccurrence[];
  readonly calendars: readonly CalendarSummary[];
  readonly hasMore: boolean;
  readonly onLoadMore: () => void;
  readonly onCreateEvent: (date: string) => void;
  readonly periodLabel?: string | undefined;
  readonly sourceLabels?: ReadonlyMap<string, string> | undefined;
  readonly onOpen?: ((occurrence: AgendaOccurrence) => void) | undefined;
  readonly onOpenDay?: ((day: string) => void) | undefined;
  readonly onShowAgenda?: (() => void) | undefined;
  readonly onMove?: MoveHandler | undefined;
  readonly onDropTask?: ((drop: ExternalDrop) => void) | undefined;
}

export type CalendarViewComponent = ComponentType<CalendarViewProps>;
export type CalendarViews = Readonly<Record<CalendarViewId, CalendarViewComponent>>;

export interface CalendarCreateRequest {
  readonly date: string;
  readonly timeZone: string;
}

export type EventDialogRequest =
  | ({ readonly mode: 'create' } & CalendarCreateRequest)
  | {
      readonly mode: 'edit';
      readonly eventId: string;
      readonly occurrence: number | null;
      readonly day: string | null;
    };

const KIND_SOURCE: Readonly<Record<AgendaKind, AgendaSourceId>> = {
  event: 'events',
  task: 'tasks',
  routine: 'routines',
  reminder: 'reminders',
  habit: 'habits',
  bill: 'finance',
  project: 'projects',
  person: 'people',
};

export function CalendarGridSkeleton({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-label={label}
      className="grid gap-2 rounded-xl border border-line bg-surface p-3"
    >
      <div className="flex gap-2">
        {Array.from({ length: 7 }, (_, index) => (
          <Skeleton key={index} className="h-3 flex-1" />
        ))}
      </div>
      <div className="grid grid-cols-7 gap-2">
        {Array.from({ length: 35 }, (_, index) => (
          <Skeleton key={index} shape="block" className="h-16 max-sm:h-10" />
        ))}
      </div>
    </div>
  );
}

const LazyMonthView = lazy(async () => {
  const module = await import('./views/month-view.tsx');
  return { default: module.MonthView };
});
const LazyAgendaView = lazy(async () => {
  const module = await import('./views/agenda-view.tsx');
  return { default: module.AgendaView };
});
const LazyWeekView = lazy(async () => {
  const module = await import('./views/week-view.tsx');
  return { default: module.WeekView };
});
const LazyDayView = lazy(async () => {
  const module = await import('./views/day-view.tsx');
  return { default: module.DayView };
});

function MonthViewSlot({
  items,
  date,
  timeZone,
  weekStartsOn,
  periodLabel: label,
  sourceLabels,
  onOpen,
  onOpenDay,
  onCreateEvent,
  onDropTask,
  onShowAgenda,
}: CalendarViewProps) {
  return (
    <LazyMonthView
      items={items}
      date={date}
      timeZone={timeZone}
      weekStartsOn={weekStartsOn}
      onCreate={onCreateEvent}
      {...(label === undefined ? {} : { periodLabel: label })}
      {...(sourceLabels === undefined ? {} : { sourceLabels })}
      {...(onOpen === undefined ? {} : { onOpen })}
      {...(onOpenDay === undefined ? {} : { onOpenDay })}
      {...(onDropTask === undefined ? {} : { onDropTask })}
      {...(onShowAgenda === undefined ? {} : { onOpenAgenda: onShowAgenda })}
    />
  );
}

function AgendaViewSlot({
  items,
  date,
  timeZone,
  periodLabel: label,
  sourceLabels,
  onOpen,
  onCreateEvent,
}: CalendarViewProps) {
  return (
    <LazyAgendaView
      items={items}
      timeZone={timeZone}
      onOpen={onOpen}
      onCreate={() => {
        onCreateEvent(date);
      }}
      {...(label === undefined ? {} : { periodLabel: label })}
      {...(sourceLabels === undefined ? {} : { sourceLabels })}
    />
  );
}

function WeekViewSlot({
  items,
  date,
  timeZone,
  weekStartsOn,
  periodLabel: label,
  sourceLabels,
  onOpen,
  onOpenDay,
  onCreateEvent,
  onMove,
  onDropTask,
  onShowAgenda,
}: CalendarViewProps) {
  return (
    <LazyWeekView
      items={items}
      date={date}
      timeZone={timeZone}
      weekStartsOn={weekStartsOn}
      onCreate={onCreateEvent}
      {...(label === undefined ? {} : { periodLabel: label })}
      {...(sourceLabels === undefined ? {} : { sourceLabels })}
      {...(onOpen === undefined ? {} : { onOpen })}
      {...(onOpenDay === undefined ? {} : { onOpenDay })}
      {...(onMove === undefined ? {} : { onMove })}
      {...(onDropTask === undefined ? {} : { onDropTask })}
      {...(onShowAgenda === undefined ? {} : { onOpenAgenda: onShowAgenda })}
    />
  );
}

function DayViewSlot({
  items,
  date,
  timeZone,
  periodLabel: label,
  sourceLabels,
  onOpen,
  onCreateEvent,
  onMove,
  onDropTask,
  onShowAgenda,
}: CalendarViewProps) {
  return (
    <LazyDayView
      items={items}
      date={date}
      timeZone={timeZone}
      onCreate={onCreateEvent}
      {...(label === undefined ? {} : { periodLabel: label })}
      {...(sourceLabels === undefined ? {} : { sourceLabels })}
      {...(onOpen === undefined ? {} : { onOpen })}
      {...(onMove === undefined ? {} : { onMove })}
      {...(onDropTask === undefined ? {} : { onDropTask })}
      {...(onShowAgenda === undefined ? {} : { onOpenAgenda: onShowAgenda })}
    />
  );
}

const DEFAULT_VIEWS: CalendarViews = {
  month: MonthViewSlot,
  week: WeekViewSlot,
  day: DayViewSlot,
  agenda: AgendaViewSlot,
};

export interface CalendarViewFrameProps extends Omit<CalendarViewProps, 'view'> {
  readonly view: CalendarViewId;
  readonly views: CalendarViews;
  readonly loading: boolean;
  readonly refreshing: boolean;
  readonly error: unknown;
  readonly onRetry: () => void;
  readonly truncated: boolean;
  readonly onShowAgenda: () => void;
}

export function CalendarViewFrame({
  view,
  views,
  loading,
  refreshing,
  error,
  onRetry,
  truncated,
  onShowAgenda,
  items,
  ...viewProps
}: CalendarViewFrameProps) {
  const t = useT();

  if (error) {
    return (
      <div className="grid min-h-80 items-center rounded-xl border border-line bg-surface p-4">
        <LoadError
          title={t('calendar.shell.errorTitle')}
          error={error}
          onRetry={onRetry}
          size="sm"
        />
      </div>
    );
  }

  if (loading) return <CalendarGridSkeleton label={t('calendar.shell.loading')} />;

  const ActiveView = views[view];

  return (
    <div className="grid min-w-0 gap-3" aria-busy={refreshing || undefined}>
      {refreshing ? (
        <p role="status" className="text-xs text-ink-3">
          {t('calendar.shell.refreshing')}
        </p>
      ) : null}

      {truncated && view !== 'agenda' ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-line bg-surface-2 px-3 py-2 text-sm text-ink-2">
          <span>{t('calendar.shell.truncated')}</span>
          <Button variant="ghost" size="sm" onClick={onShowAgenda} className="text-action-ink">
            {t('calendar.shell.truncatedAction')}
          </Button>
        </div>
      ) : null}

      <Suspense fallback={<CalendarGridSkeleton label={t('calendar.shell.loading')} />}>
        <ActiveView view={view} items={items} onShowAgenda={onShowAgenda} {...viewProps} />
      </Suspense>

      {viewProps.hasMore ? (
        <div className="justify-self-center">
          <Button variant="secondary" size="sm" onClick={viewProps.onLoadMore}>
            {t('calendar.shell.loadMore')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

const NO_CALENDARS: readonly CalendarSummary[] = [];
const NO_ITEMS: readonly AgendaOccurrence[] = [];
const MOBILE_QUERY = '(max-width: 639px)';

const FOCUS_SYNC_MIN_GAP_MS = 30_000;

export interface FocusSyncInput {
  readonly connected: boolean;
  readonly syncing: boolean;
  readonly lastSyncAt: number | null;
  readonly now: number;
}

export function shouldSyncOnFocus({
  connected,
  syncing,
  lastSyncAt,
  now,
}: FocusSyncInput): boolean {
  if (!connected || syncing) return false;
  if (lastSyncAt === null) return true;
  return now - lastSyncAt >= FOCUS_SYNC_MIN_GAP_MS;
}

function isCalendarView(value: string | null): value is CalendarViewId {
  return value !== null && CALENDAR_VIEW_IDS.some((id) => id === value);
}

function useNarrowLayout(): boolean {
  const [narrow, setNarrow] = useState(() => matchesMobile());
  useEffect(() => {
    // Ambiente sem `matchMedia` (jsdom antigo, renderização no servidor): fica o mês.
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(MOBILE_QUERY);
    const update = () => {
      setNarrow(query.matches);
    };
    update();
    query.addEventListener('change', update);
    return () => {
      query.removeEventListener('change', update);
    };
  }, []);
  return narrow;
}

function matchesMobile(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia(MOBILE_QUERY).matches
  );
}

function systemTimeZoneOf(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone.length > 0 ? zone : TIME_ZONE;
  } catch {
    return TIME_ZONE;
  }
}

function EventDialogLoading({ onClose }: { readonly onClose: () => void }) {
  const t = useT();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent closeLabel={t('common.close')}>
        <p role="status" className="py-6 text-sm text-ink-3">
          {t('calendar.shell.loadingEvent')}
        </p>
      </DialogContent>
    </Dialog>
  );
}

interface EventDialogErrorProps {
  readonly error: unknown;
  readonly onRetry: () => void;
  readonly onClose: () => void;
}

function EventDialogError({ error, onRetry, onClose }: EventDialogErrorProps) {
  const t = useT();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent closeLabel={t('common.close')}>
        <LoadError
          title={t('calendar.shell.eventErrorTitle')}
          error={error}
          onRetry={onRetry}
          size="sm"
        />
      </DialogContent>
    </Dialog>
  );
}

export interface EventDialogHostProps {
  readonly request: EventDialogRequest;
  readonly agendaWindow: AgendaWindow;
  readonly items: readonly AgendaOccurrence[];
  readonly calendars: readonly CalendarSummary[];
  readonly defaultCalendarId: string | null;
  readonly systemTimeZone: string;
  readonly onClose: () => void;
}

export function EventDialogHost({
  request,
  agendaWindow,
  items,
  calendars,
  defaultCalendarId,
  systemTimeZone,
  onClose,
}: EventDialogHostProps) {
  const t = useT();
  const notifyError = useErrorToast();
  const { toast } = useToast();
  const client = useQueryClient();

  const create = useCreateEvent();
  const update = useUpdateEvent();
  const remove = useDeleteEvent();
  const setReminders = useSetEventReminders();
  const linkPage = useLinkEventPage();
  const duplicateEvent = useDuplicateEvent();

  const editing = request.mode === 'edit';
  const eventId = editing ? request.eventId : '';
  const detailQuery = useEvent(eventId, { from: agendaWindow.from, to: agendaWindow.to });
  const [serverDetail, setServerDetail] = useState<EventDetail | null>(null);
  const [conflict, setConflict] = useState<EventDialogConflict | null>(null);
  const [formVersion, setFormVersion] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const lastSave = useRef<EventSaveInput | null>(null);
  const pickerResolve = useRef<((page: EventLinkedPage | null) => void) | null>(null);

  const detail =
    serverDetail !== null && serverDetail.id === eventId
      ? serverDetail
      : detailQuery.data !== undefined && detailQuery.data.id === eventId
        ? detailQuery.data
        : undefined;

  const mirror = detail === undefined ? null : googleMirrorOf(detail);

  const occurrence = useMemo(() => {
    if (!editing || detail === undefined || detail.rrule === null) return null;
    if (request.occurrence !== null) return request.occurrence;
    const day = request.day;
    if (day === null) return null;
    const inFeed = items.find(
      (item) =>
        item.kind === 'event' &&
        item.id === detail.id &&
        localDayKey(item.occurrenceAt, item.timeZone) === day,
    );
    if (inFeed !== undefined) return inFeed.occurrenceAt;
    const exception = detail.exceptions.find(
      (item) => localDayKey(item.recurrenceAt, detail.timeZone) === day,
    );
    if (exception !== undefined) return exception.recurrenceAt;
    return localDayKey(detail.startAt, detail.timeZone) === day ? detail.startAt : null;
  }, [detail, editing, items, request]);

  const pageId = detail?.pageId ?? null;
  const pageQuery = usePage(pageId ?? '');
  const pageResolved = pageId === null || pageQuery.data !== undefined;
  const pageReady = pageResolved || pageQuery.isError;
  const page: EventLinkedPage | null =
    pageId !== null && pageQuery.data !== undefined
      ? { id: pageQuery.data.id, title: pageQuery.data.title }
      : null;

  const closePicker = useCallback((chosen: EventLinkedPage | null) => {
    setPickerOpen(false);
    const resolve = pickerResolve.current;
    pickerResolve.current = null;
    resolve?.(chosen);
  }, []);

  const pickPage = useCallback((): Promise<EventLinkedPage | null> => {
    setPickerOpen(true);
    return new Promise<EventLinkedPage | null>((resolve) => {
      pickerResolve.current = resolve;
    });
  }, []);

  const finishSaved = (title: string, key: MessageKey) => {
    toast({ tone: 'success', title: t(key), description: title });
    onClose();
  };

  const saveOccurrenceExtras = useCallback(
    (
      values: EventFormValues,
      pageArg: EventLinkedPage | null | undefined,
    ): Promise<unknown> | undefined => {
      if (detail === undefined) return undefined;
      const writes: Promise<unknown>[] = [];
      const currentReminders = detail.reminderMinutes ?? [];
      if (!sameMinutes(values.reminderMinutes, currentReminders)) {
        writes.push(
          setReminders.mutateAsync({
            id: detail.id,
            minutes: [...values.reminderMinutes],
          }),
        );
      }
      if (pageArg !== undefined) {
        const nextPageId = pageArg === null ? null : pageArg.id;
        if (nextPageId !== detail.pageId) {
          writes.push(linkPage.mutateAsync({ id: detail.id, pageId: nextPageId }));
        }
      }
      return writes.length === 0 ? undefined : Promise.all(writes);
    },
    [detail, linkPage, setReminders],
  );

  const saveUpdate = (
    input: EventSaveInput,
    values: EventFormValues,
    baseRevision: number,
    pageArg: EventLinkedPage | null | undefined,
  ) => {
    if (detail === undefined) return;
    update.mutate(
      {
        id: detail.id,
        input: eventUpdateInputFrom(values, baseRevision, input.scope, input.occurrence, pageArg),
        window: agendaWindow,
      },
      {
        onSuccess: () => {
          const extras = input.scope === 'this' ? saveOccurrenceExtras(values, pageArg) : undefined;
          if (extras === undefined) {
            finishSaved(values.title, 'calendar.shell.eventSaved');
            return;
          }
          void extras.then(
            () => {
              finishSaved(values.title, 'calendar.shell.eventSaved');
            },
            (error: unknown) => {
              notifyError(error, t('calendar.shell.eventExtrasFailed'));
              onClose();
            },
          );
        },
        onError: (error) => {
          if (isEventConflict(error)) {
            setConflict({
              currentRevision: error.currentRevision,
              updatedAt: error.updatedAt,
              busy: null,
            });
            return;
          }
          notifyError(error, t('calendar.shell.eventSaveFailed'));
        },
      },
    );
  };

  const submit = (input: EventSaveInput) => {
    lastSave.current = input;
    if (request.mode === 'create') {
      const calendarId =
        input.values.calendarId ?? preferredCalendarId(calendars, defaultCalendarId);
      if (calendarId === null) {
        toast({ tone: 'warning', title: t('calendar.shell.noCalendar') });
        return;
      }
      create.mutate(
        { input: eventCreateInputFrom(input.values, calendarId), window: agendaWindow },
        {
          onSuccess: (event) => {
            finishSaved(event.title, 'calendar.shell.eventCreated');
          },
          onError: (error) => {
            notifyError(error, t('calendar.shell.eventSaveFailed'));
          },
        },
      );
      return;
    }
    setConflict(null);
    saveUpdate(
      input,
      input.values,
      detail?.revision ?? 1,
      pageResolved ? input.values.page : undefined,
    );
  };

  const keepMine = () => {
    const pending = lastSave.current;
    if (pending === null || conflict === null) return;
    setConflict({ ...conflict, busy: 'keep' });
    saveUpdate(
      pending,
      pending.values,
      conflict.currentRevision,
      pageResolved ? pending.values.page : undefined,
    );
  };

  const useServer = () => {
    if (detail === undefined || conflict === null) return;
    setConflict({ ...conflict, busy: 'server' });
    void (async () => {
      try {
        const fresh = await getEvent(detail.id, {
          from: agendaWindow.from,
          to: agendaWindow.to,
        });
        client.setQueryData(agendaKeys.event(fresh.id), fresh);
        setServerDetail(fresh);
        setFormVersion((value) => value + 1);
        setConflict(null);
      } catch (error) {
        setConflict(null);
        notifyError(error, t('calendar.shell.eventSaveFailed'));
      }
    })();
  };

  const removeEvent = (scope: EventScope) => {
    if (detail === undefined) return;
    const occurrenceForDelete = scope === 'all' ? null : (occurrence ?? detail.startAt);
    remove.mutate(
      {
        id: detail.id,
        query:
          occurrenceForDelete === null ? { scope } : { scope, occurrence: occurrenceForDelete },
        window: agendaWindow,
      },
      {
        onSuccess: () => {
          finishSaved(detail.title, 'calendar.shell.eventDeleted');
        },
        onError: (error) => {
          notifyError(error, t('calendar.shell.eventDeleteFailed'));
        },
      },
    );
  };

  const duplicateOnce = () => {
    if (detail === undefined) return;
    duplicateEvent.mutate(
      {
        id: detail.id,
        occurrence: occurrence ?? detail.startAt,
        window: agendaWindow,
      },
      {
        onSuccess: (copy) => {
          toast({
            tone: 'success',
            title: t('calendar.shell.eventDuplicated'),
            description: copy.title,
          });
          onClose();
        },
        onError: (error) => {
          notifyError(error, t('calendar.shell.eventDuplicateFailed'));
        },
      },
    );
  };

  const picker = pickerOpen ? (
    <NotePickerDialog
      onOpenChange={(open) => {
        if (!open) closePicker(null);
      }}
      onSelect={closePicker}
    />
  ) : null;

  if (request.mode === 'create') {
    return (
      <>
        <EventDialog
          open
          mode="create"
          initial={createEventValues(
            request.date,
            request.timeZone,
            preferredCalendarId(calendars, defaultCalendarId),
          )}
          occurrence={null}
          systemTimeZone={systemTimeZone}
          calendars={calendars}
          submitting={create.isPending}
          onOpenChange={(open) => {
            if (!open) onClose();
          }}
          onSubmit={submit}
          onPickPage={pickPage}
        />
        {picker}
      </>
    );
  }

  if (detailQuery.isError && detail === undefined) {
    return (
      <EventDialogError
        error={detailQuery.error}
        onRetry={() => {
          void detailQuery.refetch();
        }}
        onClose={onClose}
      />
    );
  }

  if (detail === undefined || !pageReady) return <EventDialogLoading onClose={onClose} />;

  return (
    <>
      <EventDialog
        open
        mode="edit"
        initial={eventValuesFromDetail(detail, occurrence, page)}
        occurrence={occurrence}
        revision={formVersion}
        systemTimeZone={systemTimeZone}
        calendars={calendars}
        submitting={update.isPending || setReminders.isPending || linkPage.isPending}
        conflict={conflict}
        mirror={mirror}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        onSubmit={submit}
        onDelete={removeEvent}
        onDuplicate={duplicateOnce}
        onKeepMine={keepMine}
        onUseServer={useServer}
        onPickPage={pickPage}
      />
      {picker}
    </>
  );
}

export interface CalendarPageProps {
  readonly views?: Partial<CalendarViews>;
}

export function CalendarPage({ views }: CalendarPageProps = {}) {
  const t = useT();
  const notifyError = useErrorToast();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const narrow = useNarrowLayout();
  const [blockRequest, setBlockRequest] = useState<{
    readonly task: TaskSummary;
    readonly window: TaskBlockWindow;
  } | null>(null);

  const settings = useSettings();
  const calendarSettings = settings.data?.calendar ?? DEFAULT_SETTINGS.calendar;
  const timeZone = calendarSettings.timeZone ?? TIME_ZONE;
  const weekStartsOn = calendarSettings.weekStartsOn;
  const hiddenSources = calendarSettings.hiddenSources;
  const systemTimeZone = useMemo(() => systemTimeZoneOf(), []);

  const today = useMemo(() => todayInZone(timeZone), [timeZone]);
  const requestedView = params.get('view');
  const linkedEventId = params.get('evento');
  const view: CalendarViewId = isCalendarView(requestedView)
    ? requestedView
    : narrow
      ? 'agenda'
      : 'month';
  const requestedDate = params.get('data');
  const requestedDay = isDayKey(requestedDate) ? requestedDate : null;

  const habitsInGrid = calendarSettings.habitsInGrid;
  const showHabits = view === 'agenda' || habitsInGrid;

  const visibleSources = useMemo(
    () =>
      AGENDA_SOURCE_IDS.filter(
        (source) => !hiddenSources.includes(source) && (source !== 'habits' || showHabits),
      ),
    [hiddenSources, showHabits],
  );
  const feedSources = hiddenSources.length === 0 && showHabits ? undefined : visibleSources;
  const feedEnabled = visibleSources.length > 0;

  const linkedWithoutDay = linkedEventId !== null && requestedDay === null;
  const nextOccurrenceWindow = useMemo<AgendaWindow>(
    () => ({
      from: dayStartInZone(today, timeZone),
      to: dayStartInZone(addDays(today, 31), timeZone),
    }),
    [today, timeZone],
  );
  const nextOccurrenceFeed = useAgendaFeed(
    nextOccurrenceWindow,
    feedSources,
    feedEnabled && linkedWithoutDay,
  );
  const nextOccurrence = useMemo(
    () =>
      linkedWithoutDay
        ? selectAgendaItems(nextOccurrenceFeed.data).find(
            (item) => item.kind === 'event' && item.id === linkedEventId,
          )
        : undefined,
    [linkedEventId, linkedWithoutDay, nextOccurrenceFeed.data],
  );
  const resolvedLinkedDay =
    nextOccurrence === undefined ? null : localDayKey(nextOccurrence.occurrenceAt, timeZone);
  const date = requestedDay ?? resolvedLinkedDay ?? today;

  const agendaWindow = useMemo(
    () => periodWindow(view, date, timeZone, weekStartsOn),
    [view, date, timeZone, weekStartsOn],
  );
  const label = useMemo(
    () => periodLabel(view, date, timeZone, weekStartsOn),
    [view, date, timeZone, weekStartsOn],
  );

  const gridMode = view !== 'agenda';
  const gridFeed = useAgendaGridFeed(agendaWindow, feedSources, feedEnabled && gridMode);
  const pageFeed = useAgendaFeed(agendaWindow, feedSources, feedEnabled && !gridMode);
  const feedItems = gridMode
    ? (gridFeed.data?.items ?? NO_ITEMS)
    : selectAgendaItems(pageFeed.data);
  const feedPending = gridMode ? gridFeed.isPending : pageFeed.isPending;
  const feedFetching = gridMode ? gridFeed.isFetching : pageFeed.isFetching;
  const feedError = gridMode ? gridFeed.error : pageFeed.error;
  const feedTruncated = gridMode
    ? (gridFeed.data?.truncated ?? false)
    : (pageFeed.data?.pages.some((page) => page.truncated) ?? false);
  const feedHasMore = !gridMode && pageFeed.hasNextPage;
  const loadMoreFeed = useCallback(() => {
    if (gridMode) return;
    if (pageFeed.hasNextPage && !pageFeed.isFetchingNextPage) void pageFeed.fetchNextPage();
  }, [gridMode, pageFeed]);

  const calendarsQuery = useCalendars();
  const calendars = calendarsQuery.data?.items ?? NO_CALENDARS;
  const hiddenCalendarIds = useMemo(
    () =>
      new Set(calendars.filter((calendar) => !calendar.isVisible).map((calendar) => calendar.id)),
    [calendars],
  );

  const tasksQuery = useTasks({ view: 'all', limit: AGENDA_PAGE_SIZE });
  const scheduleTasks = useMemo(() => selectTaskItems(tasksQuery.data), [tasksQuery.data]);
  const createTimeBlock = useCreateTimeBlock();

  const items = useMemo(
    () =>
      feedItems.filter((occurrence) => {
        if (!visibleSources.includes(KIND_SOURCE[occurrence.kind])) return false;
        if (occurrence.kind !== 'event') return true;
        return occurrence.sourceId === null || !hiddenCalendarIds.has(occurrence.sourceId);
      }),
    [feedItems, visibleSources, hiddenCalendarIds],
  );

  const linkedRequest = useMemo<EventDialogRequest | null>(() => {
    if (linkedEventId === null) return null;
    if (feedEnabled && feedPending) return null;
    const day = requestedDay ?? resolvedLinkedDay;
    const inFeed =
      day === null
        ? undefined
        : items.find(
            (item) =>
              item.kind === 'event' &&
              item.id === linkedEventId &&
              localDayKey(item.occurrenceAt, item.timeZone) === day,
          );
    return {
      mode: 'edit',
      eventId: linkedEventId,
      occurrence: inFeed?.occurrenceAt ?? nextOccurrence?.occurrenceAt ?? null,
      day,
    };
  }, [
    feedPending,
    feedEnabled,
    items,
    linkedEventId,
    nextOccurrence,
    requestedDay,
    resolvedLinkedDay,
  ]);

  const updateCalendar = useUpdateCalendar();
  const createCalendar = useCreateCalendar();
  const deleteCalendar = useDeleteCalendar();
  const patchSettings = usePatchSettings();
  const busyCalendarId = updateCalendar.isPending ? updateCalendar.variables.id : null;

  const googleStatus = useGoogleStatus();
  const syncGoogle = useSyncNow();
  const googleData = googleStatus.data;
  const googleConnected = googleData?.status === 'connected';
  const lastSyncAt = googleData?.lastSyncAt ?? null;
  const googleConflicts = useGoogleConflictItems(20, googleConnected);

  const syncNow = useCallback(() => {
    if (syncGoogle.isPending) return;
    syncGoogle.mutate(undefined, {
      onError: (error) => {
        notifyError(error, t('calendar.google.status.failed'));
      },
    });
  }, [notifyError, syncGoogle, t]);

  useEffect(() => {
    if (!googleConnected) return;
    const maybeSync = () => {
      if (document.visibilityState !== 'visible') return;
      if (
        !shouldSyncOnFocus({
          connected: googleConnected,
          syncing: syncGoogle.isPending,
          lastSyncAt,
          now: Date.now(),
        })
      ) {
        return;
      }
      syncNow();
    };
    window.addEventListener('focus', maybeSync);
    document.addEventListener('visibilitychange', maybeSync);
    return () => {
      window.removeEventListener('focus', maybeSync);
      document.removeEventListener('visibilitychange', maybeSync);
    };
  }, [googleConnected, lastSyncAt, syncGoogle.isPending, syncNow]);

  const googleSidebar: CalendarGoogleSidebar | null =
    googleData === undefined || googleData.status === 'disconnected'
      ? null
      : {
          status: googleData,
          syncing: syncGoogle.isPending,
          onSyncNow: syncNow,
          conflicts: googleConflicts.items,
        };

  const toggleCalendar = useCallback(
    (calendar: CalendarSummary, visible: boolean) => {
      updateCalendar.mutate(
        { id: calendar.id, input: { isVisible: visible } },
        {
          onError: (error) => {
            notifyError(error, t('calendar.shell.calendarUpdateFailed'));
          },
        },
      );
    },
    [notifyError, t, updateCalendar],
  );

  const changePalette = useCallback(
    (calendar: CalendarSummary, palette: CalendarPalette) => {
      updateCalendar.mutate(
        { id: calendar.id, input: { palette } },
        {
          onError: (error) => {
            notifyError(error, t('calendar.shell.calendarUpdateFailed'));
          },
        },
      );
    },
    [notifyError, t, updateCalendar],
  );

  const toggleSource = useCallback(
    (source: AgendaSourceId) => {
      const next = AGENDA_SOURCE_IDS.filter((id) =>
        id === source ? !hiddenSources.includes(id) : hiddenSources.includes(id),
      );
      patchSettings.mutate(
        { calendar: { hiddenSources: next } },
        {
          onError: (error) => {
            notifyError(error, t('calendar.shell.sourceUpdateFailed'));
          },
        },
      );
    },
    [hiddenSources, notifyError, patchSettings, t],
  );

  const toggleHabitsInGrid = useCallback(() => {
    patchSettings.mutate(
      { calendar: { habitsInGrid: !habitsInGrid } },
      {
        onError: (error) => {
          notifyError(error, t('calendar.shell.sourceUpdateFailed'));
        },
      },
    );
  }, [habitsInGrid, notifyError, patchSettings, t]);

  const openBlock = useCallback(
    (task: TaskSummary) => {
      setBlockRequest({ task, window: blockWindowFromMenu(task, date, timeZone) });
    },
    [date, timeZone],
  );

  const dropTask = useCallback(
    (drop: ExternalDrop) => {
      const task = scheduleTasks.find((item) => item.id === drop.taskId);
      if (task === undefined) return;
      setBlockRequest({ task, window: blockWindowFromDrop(drop, task, timeZone) });
    },
    [scheduleTasks, timeZone],
  );

  const submitBlock = useCallback(
    (input: TaskTimeBlockInput) => {
      if (blockRequest === null) return;
      const { task } = blockRequest;
      createTimeBlock.mutate(
        {
          taskId: task.id,
          input,
          ...(task.projectId === null ? {} : { projectId: task.projectId }),
        },
        {
          onSuccess: () => {
            setBlockRequest(null);
            toast({
              tone: 'success',
              title: t('projetosCalendario.block.created'),
              description: task.title,
            });
          },
          onError: (error) => {
            notifyError(error, t('projetosCalendario.block.failed'));
          },
        },
      );
    },
    [blockRequest, createTimeBlock, notifyError, t, toast],
  );

  const updateSearch = useCallback(
    (next: { view?: CalendarViewId; data?: string }) => {
      setParams(
        (current) => {
          const search = new URLSearchParams(current);
          if (next.view !== undefined) search.set('view', next.view);
          if (next.data !== undefined) search.set('data', next.data);
          return search;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const goPrevious = useCallback(() => {
    updateSearch({ data: shiftPeriod(view, date, -1) });
  }, [date, updateSearch, view]);

  const goNext = useCallback(() => {
    updateSearch({ data: shiftPeriod(view, date, 1) });
  }, [date, updateSearch, view]);

  const goToday = useCallback(() => {
    updateSearch({ data: today });
  }, [today, updateSearch]);

  const changeView = useCallback(
    (next: CalendarViewId) => {
      updateSearch({ view: next });
    },
    [updateSearch],
  );

  const showAgenda = useCallback(() => {
    updateSearch({ view: 'agenda' });
  }, [updateSearch]);

  const navigate = useNavigate();

  const [eventDialog, setEventDialog] = useState<EventDialogRequest | null>(null);
  /*
   * Foco de volta ao item que abriu o diálogo (7.6 e QA-2-11). O Radix restaura o foco sozinho
   * quando o gatilho é um `DialogTrigger`, mas aqui o diálogo abre por clique/atalho/link: o
   * elemento em foco é guardado na abertura e devolvido quando o diálogo fecha.
   */
  const openerRef = useRef<HTMLElement | null>(null);

  const rememberOpener = useCallback(() => {
    const active = document.activeElement;
    openerRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
  }, []);

  const closeEventDialog = useCallback(() => {
    setEventDialog(null);
    setParams(
      (current) => {
        if (!current.has('evento')) return current;
        const search = new URLSearchParams(current);
        search.delete('evento');
        return search;
      },
      { replace: true },
    );
  }, [setParams]);

  const openCreate = useCallback(
    (day: string) => {
      rememberOpener();
      setEventDialog({ mode: 'create', date: day, timeZone });
    },
    [rememberOpener, timeZone],
  );

  const activeDialog = eventDialog ?? linkedRequest;

  useEffect(() => {
    if (activeDialog !== null) return;
    const target = openerRef.current;
    if (target === null) return;
    openerRef.current = null;
    if (target.isConnected) target.focus();
  }, [activeDialog]);

  const sourceLabels = useMemo(
    () => new Map(calendars.map((calendar) => [calendar.id, calendar.name])),
    [calendars],
  );

  const openOccurrence = useCallback(
    (occurrence: AgendaOccurrence) => {
      const fromServer = internalOccurrenceLink(occurrence);
      if (fromServer !== null) {
        void navigate(fromServer);
        return;
      }
      const day = localDayKey(occurrence.start, timeZone);
      switch (occurrence.kind) {
        case 'event':
          rememberOpener();
          setEventDialog({
            mode: 'edit',
            eventId: occurrence.id,
            occurrence: occurrence.occurrenceAt,
            day,
          });
          return;
        case 'task':
          void navigate(`/projetos/tarefas?tarefa=${encodeURIComponent(occurrence.id)}`);
          return;
        case 'routine':
          void navigate(
            `/calendario/rotinas?rotina=${encodeURIComponent(occurrence.id)}&dia=${day}`,
          );
          return;
        case 'habit':
          void navigate(`/metas/habitos/${encodeURIComponent(occurrence.id)}`);
          return;
        case 'project': {
          const projectId = occurrence.meta.projectId ?? occurrence.id;
          const milestoneId = occurrence.meta.milestoneId;
          const hash = milestoneId === undefined ? '' : `#marco-${encodeURIComponent(milestoneId)}`;
          void navigate(`/projetos/${encodeURIComponent(projectId)}${hash}`);
          return;
        }
        case 'person': {
          const personId = occurrence.meta.personId ?? occurrence.id;
          void navigate(`/pessoas/${encodeURIComponent(personId)}?aba=datas`);
          return;
        }
        case 'bill': {
          const destination = billDestination(occurrence);
          if (destination !== null) void navigate(destination);
          return;
        }
        case 'reminder': {
          const pageId = occurrence.meta.pageId;
          if (pageId === null || pageId === undefined) return;
          const blockId = occurrence.meta.blockId;
          const hash =
            blockId === null || blockId === undefined ? '' : `#b-${encodeURIComponent(blockId)}`;
          void navigate(`/anotacoes/${encodeURIComponent(pageId)}${hash}`);
        }
      }
    },
    [navigate, rememberOpener, timeZone],
  );

  const openDay = useCallback(
    (day: string) => {
      updateSearch({ view: 'day', data: day });
    },
    [updateSearch],
  );

  const queryClient = useQueryClient();
  const moveEvent = useMoveEvent();
  const refetchFeed = gridMode ? gridFeed.refetch : pageFeed.refetch;

  const moveOccurrence = useCallback(
    async (request: MoveRequest): Promise<MoveResult> => {
      const occurrence = request.occurrence;
      const readEvent = () =>
        queryClient.query({
          queryKey: agendaKeys.event(occurrence.id),
          queryFn: ({ signal }) => getEvent(occurrence.id, {}, signal),
          staleTime: 0,
        });

      let detail: EventDetail;
      try {
        detail = await readEvent();
      } catch (error) {
        return { status: 'failed', error };
      }

      const series = detail.rrule !== null;
      const scope = series ? 'this' : 'all';
      const inputFor = (baseRevision: number, start: number, end: number): EventMoveInput =>
        request.allDay
          ? {
              baseRevision,
              scope,
              allDay: true,
              startDate: localDayKey(start, occurrence.timeZone),
              endDate: localDayKey(Math.max(start, end - 1), occurrence.timeZone),
              ...(series ? { occurrence: occurrence.occurrenceAt } : {}),
            }
          : {
              baseRevision,
              scope,
              start,
              end: Math.max(start + 1, end),
              ...(series ? { occurrence: occurrence.occurrenceAt } : {}),
            };

      let written: EventWriteResult;
      try {
        written = await moveEvent.mutateAsync({
          id: occurrence.id,
          input: inputFor(detail.revision, request.start, request.end),
          window: agendaWindow,
        });
      } catch (error) {
        if (isEventConflict(error)) {
          void refetchFeed();
          return { status: 'conflict' };
        }
        return { status: 'failed', error };
      }

      const activityId = written.activityId ?? null;
      return {
        status: 'moved',
        scope,
        undo: async () => {
          if (activityId !== null) {
            await undoActivity(activityId);
            queryClient.removeQueries({ queryKey: agendaKeys.event(occurrence.id), exact: true });
            await refetchFeed();
            return;
          }
          const fresh = await readEvent();
          await moveEvent.mutateAsync({
            id: occurrence.id,
            input: inputFor(fresh.revision, occurrence.start, occurrence.end),
            window: agendaWindow,
          });
        },
      };
    },
    [agendaWindow, moveEvent, queryClient, refetchFeed],
  );

  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (target.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
          return;
        }
      }
      if (activeDialog !== null || drawerOpen) return;
      if (event.key === 'PageUp') {
        event.preventDefault();
        goPrevious();
        return;
      }
      if (event.key === 'PageDown') {
        event.preventDefault();
        goNext();
        return;
      }
      switch (event.key.toLowerCase()) {
        case 't':
          event.preventDefault();
          goToday();
          break;
        case 'm':
          event.preventDefault();
          changeView('month');
          break;
        case 's':
          event.preventDefault();
          changeView('week');
          break;
        case 'd':
          event.preventDefault();
          changeView('day');
          break;
        case 'a':
          event.preventDefault();
          changeView('agenda');
          break;
        case 'n':
          event.preventDefault();
          openCreate(date);
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [activeDialog, changeView, date, drawerOpen, goNext, goPrevious, goToday, openCreate]);

  const activeViews = useMemo<CalendarViews>(
    () => ({
      month: views?.month ?? DEFAULT_VIEWS.month,
      week: views?.week ?? DEFAULT_VIEWS.week,
      day: views?.day ?? DEFAULT_VIEWS.day,
      agenda: views?.agenda ?? DEFAULT_VIEWS.agenda,
    }),
    [views],
  );

  const [calendarForm, setCalendarForm] = useState<
    | { readonly mode: 'create' }
    | { readonly mode: 'rename'; readonly calendar: CalendarSummary }
    | null
  >(null);
  const calendarFormBusy = createCalendar.isPending || updateCalendar.isPending;

  const closeCalendarForm = useCallback(() => {
    setCalendarForm(null);
  }, []);

  const submitCalendar = (values: CalendarFormValues) => {
    if (calendarForm === null) return;
    if (calendarForm.mode === 'create') {
      createCalendar.mutate(values, {
        onSuccess: (calendar) => {
          toast({
            tone: 'success',
            title: t('calendar.shell.calendarCreated'),
            description: calendar.name,
          });
          setCalendarForm(null);
        },
        onError: (error) => {
          notifyError(error, t('calendar.shell.calendarCreateFailed'));
        },
      });
      return;
    }
    updateCalendar.mutate(
      { id: calendarForm.calendar.id, input: values },
      {
        onSuccess: (calendar) => {
          toast({
            tone: 'success',
            title: t('calendar.shell.calendarUpdated'),
            description: calendar.name,
          });
          setCalendarForm(null);
        },
        onError: (error) => {
          notifyError(error, t('calendar.shell.calendarUpdateFailed'));
        },
      },
    );
  };

  const [calendarToDelete, setCalendarToDelete] = useState<CalendarSummary | null>(null);

  const confirmDeleteCalendar = () => {
    if (calendarToDelete === null) return;
    const target = calendarToDelete;
    deleteCalendar.mutate(target.id, {
      onSuccess: () => {
        toast({
          tone: 'success',
          title: t('calendar.shell.calendarDeleted'),
          description: target.name,
        });
        setCalendarToDelete(null);
      },
      onError: (error) => {
        notifyError(error, t('calendar.shell.calendarDeleteFailed'));
        setCalendarToDelete(null);
      },
    });
  };

  const sidebar = (
    <CalendarSidebar
      calendars={calendars}
      calendarsLoading={calendarsQuery.isPending}
      calendarsError={calendarsQuery.isError}
      onRetryCalendars={() => {
        void calendarsQuery.refetch();
      }}
      onCreateCalendar={() => {
        setCalendarForm({ mode: 'create' });
      }}
      onEditCalendar={(calendar) => {
        setCalendarForm({ mode: 'rename', calendar });
      }}
      onDeleteCalendar={(calendar) => {
        setCalendarToDelete(calendar);
      }}
      busyCalendarId={busyCalendarId}
      onToggleCalendar={toggleCalendar}
      onChangePalette={changePalette}
      hiddenSources={hiddenSources}
      sourcesBusy={patchSettings.isPending}
      onToggleSource={toggleSource}
      habitsInGrid={habitsInGrid}
      onToggleHabitsInGrid={toggleHabitsInGrid}
      google={googleSidebar}
      schedulePanel={
        <TaskSchedulePanel
          tasks={scheduleTasks}
          loading={tasksQuery.isPending}
          error={tasksQuery.error}
          onRetry={() => {
            void tasksQuery.refetch();
          }}
          onSchedule={openBlock}
        />
      }
    />
  );

  return (
    <div className="grid min-w-0 gap-4">
      <Tabs
        value={view}
        onValueChange={(value) => {
          if (isCalendarView(value)) changeView(value);
        }}
      >
        <CalendarToolbar
          periodLabel={label}
          onPrevious={goPrevious}
          onToday={goToday}
          onNext={goNext}
          onCreateEvent={() => {
            openCreate(date);
          }}
          onOpenSidebar={() => {
            setDrawerOpen(true);
          }}
        />

        <div className="grid min-w-0 grid-cols-1 gap-x-8 gap-y-4 lg:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[17rem_minmax(0,1fr)]">
          <aside className="hidden min-w-0 lg:block">
            <div className="sticky top-[calc(var(--header-height)+1.5rem)] max-h-[calc(100dvh-var(--header-height)-3rem)] overflow-y-auto pr-1">
              {sidebar}
            </div>
          </aside>

          <div className="min-w-0">
            <TabsContent value={view} className="min-w-0">
              <CalendarViewFrame
                view={view}
                views={activeViews}
                date={date}
                window={agendaWindow}
                weekStartsOn={weekStartsOn}
                timeZone={timeZone}
                items={items}
                calendars={calendars}
                hasMore={feedHasMore}
                onLoadMore={loadMoreFeed}
                onCreateEvent={openCreate}
                periodLabel={label}
                sourceLabels={sourceLabels}
                onOpen={openOccurrence}
                onOpenDay={openDay}
                onMove={moveOccurrence}
                onDropTask={dropTask}
                loading={feedEnabled && feedPending}
                refreshing={feedEnabled && feedFetching && !feedPending}
                error={feedEnabled ? feedError : null}
                onRetry={() => {
                  void refetchFeed();
                }}
                truncated={feedTruncated}
                onShowAgenda={showAgenda}
              />
            </TabsContent>
          </div>
        </div>
      </Tabs>

      <Dialog open={drawerOpen} onOpenChange={setDrawerOpen}>
        <DrawerContent title={t('calendar.shell.sidebarTitle')} size="lg">
          <div className="flex items-center justify-between gap-2 px-4 pt-4">
            <p aria-hidden="true" className="font-display text-lg font-medium text-ink">
              {t('calendar.shell.sidebarTitle')}
            </p>
            <DialogClose asChild>
              <IconButton
                label={t('calendar.shell.closeSidebar')}
                size="sm"
                className="max-sm:size-11"
              >
                <X aria-hidden="true" />
              </IconButton>
            </DialogClose>
          </div>
          <div className="scroll-area min-h-0 flex-1 overflow-y-auto p-4 pt-2">{sidebar}</div>
        </DrawerContent>
      </Dialog>

      {activeDialog === null ? null : (
        <EventDialogHost
          key={
            activeDialog.mode === 'create'
              ? `create:${activeDialog.date}`
              : `edit:${activeDialog.eventId}:${activeDialog.occurrence ?? 'serie'}`
          }
          request={activeDialog}
          agendaWindow={agendaWindow}
          items={items}
          calendars={calendars}
          defaultCalendarId={calendarSettings.defaultCalendarId}
          systemTimeZone={systemTimeZone}
          onClose={closeEventDialog}
        />
      )}

      {blockRequest === null ? null : (
        <TimeBlockDialog
          key={`${blockRequest.task.id}:${blockRequest.window.startAt}`}
          task={blockRequest.task}
          timeZone={timeZone}
          calendars={calendars}
          defaultCalendarId={calendarSettings.defaultCalendarId}
          initial={blockRequest.window}
          busy={createTimeBlock.isPending}
          onOpenChange={(open) => {
            if (!open) setBlockRequest(null);
          }}
          onSubmit={submitBlock}
        />
      )}

      {calendarForm === null ? null : (
        <CalendarFormDialog
          key={calendarForm.mode === 'create' ? 'create' : `rename:${calendarForm.calendar.id}`}
          mode={calendarForm.mode}
          initial={
            calendarForm.mode === 'create'
              ? { name: '', palette: 'blue' }
              : { name: calendarForm.calendar.name, palette: calendarForm.calendar.palette }
          }
          busy={calendarFormBusy}
          onOpenChange={(open) => {
            if (!open) closeCalendarForm();
          }}
          onSubmit={submitCalendar}
        />
      )}

      <AlertDialog
        open={calendarToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setCalendarToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle>{t('calendar.shell.calendarDeleteTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('calendar.shell.calendarDeleteDescription', {
              name: calendarToDelete?.name ?? '',
            })}
          </AlertDialogDescription>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button
                variant="danger"
                loading={deleteCalendar.isPending}
                onClick={confirmDeleteCalendar}
              >
                {t('common.delete')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

const AREA_TABS = [
  { to: '/calendario', labelKey: 'calendar.shell.tabCalendar', end: true },
  { to: '/projetos/tarefas', labelKey: 'calendar.shell.tabTasks', end: false },
  { to: '/calendario/rotinas', labelKey: 'calendar.shell.tabRoutines', end: false },
] as const satisfies readonly { to: string; labelKey: MessageKey; end: boolean }[];

const tabClass =
  '-mb-px inline-flex h-10 items-center border-b-2 border-transparent text-md font-medium whitespace-nowrap text-ink-3 ' +
  'transition-[color,border-color] duration-(--dur-1) ease-soft hover:text-ink ' +
  'aria-[current=page]:border-action aria-[current=page]:text-ink max-sm:h-11';

export function CalendarArea() {
  const t = useT();
  useDocumentTitle(t('nav.areas.calendar'));

  return (
    <div className="relative isolate">
      <AreaAtmosphere area="calendar" intensity="whisper" reach="short" />
      <PageHeader
        title={t('nav.areas.calendar')}
        description={t('areas.calendar.description')}
        icon={<CalendarDays aria-hidden="true" />}
      />

      <nav aria-label={t('calendar.shell.tabsLabel')} className="mb-6 border-b border-line">
        <ul className="scroll-area -mx-4 flex gap-5 overflow-x-auto px-4 sm:-mx-page sm:px-page">
          {AREA_TABS.map((tab) => (
            <li key={tab.to}>
              <NavLink to={tab.to} end={tab.end} className={tabClass}>
                {t(tab.labelKey)}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <Suspense fallback={<LoadingArea />}>{<Outlet />}</Suspense>
    </div>
  );
}

function LoadingArea() {
  const t = useT();
  return <CalendarGridSkeleton label={t('calendar.shell.loading')} />;
}
