import {
  AGENDA_SOURCE_IDS,
  DEFAULT_SETTINGS,
  type AgendaKind,
  type AgendaOccurrence,
  type AgendaSourceId,
  type CalendarPalette,
  type CalendarSummary,
  type EventDetail,
  type EventMoveInput,
} from '@cupula/contracts';
import { TIME_ZONE, type MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  AreaAtmosphere,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DrawerContent,
  EmptyState,
  IconButton,
  PageHeader,
  Skeleton,
  Tabs,
  TabsContent,
} from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarDays, X } from 'lucide-react';
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ComponentType,
} from 'react';
import { NavLink, Outlet, useNavigate, useSearchParams } from 'react-router';
import {
  agendaKeys,
  selectAgendaItems,
  useAgendaFeed,
  useCalendars,
  useMoveEvent,
  useUpdateCalendar,
  type AgendaWindow,
} from '../../api/agenda-hooks.ts';
import { getEvent, isEventConflict } from '../../api/calendar.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { usePatchSettings, useSettings } from '../../api/hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError } from '../query-state.tsx';
import { CALENDAR_VIEW_ORDER, CalendarToolbar } from './calendar-toolbar.tsx';
import { CalendarSidebar } from './calendar-sidebar.tsx';
import type { CalendarViewId } from './fullcalendar-adapter.tsx';
import type { MoveHandler, MoveRequest, MoveResult } from './use-calendar-drag.ts';

/*
 * Casca da área de Calendário (contrato da fase 2, seções 7.1, 7.2, 7.4, 7.5, 7.6 e 7.7).
 *
 * Três camadas, de fora para dentro:
 * 1. `CalendarArea` — a área azul (`AreaAtmosphere area="calendar"`), o cabeçalho e as abas
 *    Calendário / Tarefas / Rotinas (decisão 11 do dono). As telas filhas entram por `Outlet`.
 * 2. `CalendarPage` — a tela do calendário: período e visão no endereço (`?view=` e `?data=`),
 *    feed da janela visível pelos hooks da agenda, barra lateral com calendários e fontes,
 *    atalhos de teclado e os estados da 7.5.
 * 3. `CalendarViewFrame` — o ponto de encaixe das visões da pista D. As quatro visões chegam
 *    por import lazy: mês e agenda da D2, semana e dia da D3. O `router.tsx` pode substituir
 *    qualquer uma por `views`, sem tocar aqui.
 *
 * Nenhuma chamada de API mora nas visões: elas recebem `AgendaOccurrence[]`, o período já
 * resolvido e o callback de escrita (`onMove`) ligado aqui aos hooks da agenda.
 */

/* ------------------------------------------------------------------------------------------------
 * Datas de calendário em milissegundos UTC
 *
 * O dia do calendário (`AAAA-MM-DD`) é local no fuso do usuário; o feed fala em instantes UTC.
 * A conversão usa `Intl` (o mesmo caminho de `packages/domain/src/calendar-time.ts`) e NUNCA
 * `new Date(texto)`: texto do usuário só entra depois de validado como dia de verdade.
 * ---------------------------------------------------------------------------------------------- */

const DAY_MS = 86_400_000;
const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

interface DayParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

/** `Intl.DateTimeFormat` com cache por fuso; fuso inválido cai para UTC (6.2). */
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
    // Base tz restaurada de outra máquina: o app continua desenhando o dia em UTC.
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

/** Verdadeiro só para `AAAA-MM-DD` que existe no calendário. */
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

/** Soma dias de calendário sem passar por fuso: a conta é feita em UTC sobre a data. */
export function addDays(day: string, amount: number): string {
  const date = new Date(dayKeyToUtc(day) + amount * DAY_MS);
  return dayKeyOf({
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  });
}

/** Soma meses preservando o dia quando ele existe no mês de destino (31/01 + 1 = 28/02). */
export function addMonths(day: string, amount: number): string {
  const parts = parseDayKey(day);
  if (parts === null) return day;
  const index = parts.year * 12 + (parts.month - 1) + amount;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return dayKeyOf({ year, month, day: Math.min(parts.day, lastDay) });
}

/** Índice do dia da semana (0 = domingo) de uma data de calendário. */
function weekdayOf(day: string): number {
  return new Date(dayKeyToUtc(day)).getUTCDay();
}

/** Primeiro dia da semana que contém `day`, conforme `weekStartsOn` (3.6). */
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

/**
 * Início do dia local em UTC. Duas passadas acertam o deslocamento e o horário de verão;
 * hora que não existe (adiantamento) cai no primeiro instante válido depois do buraco.
 */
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

/** Dia local (`AAAA-MM-DD`) de um instante no fuso pedido. */
export function localDayKey(instant: number, timeZone: string): string {
  const formatter = cachedFormatter('en-CA', 'day-key', timeZone, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date(instant));
}

/** Hoje no fuso do usuário. */
export function todayInZone(timeZone: string): string {
  return localDayKey(Date.now(), timeZone);
}

/** Janela do feed para a visão, em UTC ms (mês = no máximo 42 dias, como na 6.4). */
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
      // A grade do mês tem seis semanas fixas (42 dias), mesmo no mês de 28 dias: a
      // janela cobre as células vizinhas e nunca passa do teto de 62 dias (6.4).
      const firstOfMonth = `${day.slice(0, 7)}-01`;
      const start = startOfWeek(firstOfMonth, weekStartsOn);
      return {
        from: dayStartInZone(start, timeZone),
        to: dayStartInZone(addDays(start, 42), timeZone),
      };
    }
  }
}

/** Data de referência do período seguinte/anterior, na unidade da visão. */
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

/** Data por extenso com o dia da semana, no fuso do usuário. */
export function formatDayLong(day: string, timeZone: string): string {
  return cachedFormatter('pt-BR', 'long-day', timeZone, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(dayStartInZone(day, timeZone)));
}

/** Rótulo do período visível: mês por extenso, semana, dia ou página da agenda. */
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

/* ------------------------------------------------------------------------------------------------
 * Tipos das visões (ponto de encaixe da pista D)
 * ---------------------------------------------------------------------------------------------- */

export interface CalendarViewProps {
  readonly view: CalendarViewId;
  /** Data de referência, `AAAA-MM-DD` no fuso do usuário. */
  readonly date: string;
  readonly window: AgendaWindow;
  readonly weekStartsOn: number;
  readonly timeZone: string;
  readonly items: readonly AgendaOccurrence[];
  readonly calendars: readonly CalendarSummary[];
  readonly hasMore: boolean;
  readonly onLoadMore: () => void;
  readonly onCreateEvent: (date: string) => void;
  /** Rótulo do período, para o anúncio próprio das visões que já o fazem (7.6). */
  readonly periodLabel?: string | undefined;
  /** Nomes dos calendários, para o nome acessível do evento (7.6). */
  readonly sourceLabels?: ReadonlyMap<string, string> | undefined;
  /** Abrir a ocorrência (evento, tarefa, rotina ou lembrete). */
  readonly onOpen?: ((occurrence: AgendaOccurrence) => void) | undefined;
  /** Abrir um dia na visão de dia (7.7: o toque no dia no celular). */
  readonly onOpenDay?: ((day: string) => void) | undefined;
  /**
   * Arrastar e redimensionar (2.8 e 2.10). Só as visões de horário usam; a casca liga o
   * gesto ao `useMoveEvent` e devolve o escopo aplicado para o toast.
   */
  readonly onMove?: MoveHandler | undefined;
}

export type CalendarViewComponent = ComponentType<CalendarViewProps>;
export type CalendarViews = Readonly<Record<CalendarViewId, CalendarViewComponent>>;

export interface CalendarCreateRequest {
  readonly date: string;
  readonly timeZone: string;
}

export interface CalendarCreateSlotProps {
  readonly request: CalendarCreateRequest;
  readonly onClose: () => void;
}

export type CalendarCreateSlotComponent = ComponentType<CalendarCreateSlotProps>;

const KIND_SOURCE: Readonly<Record<AgendaKind, AgendaSourceId>> = {
  event: 'events',
  task: 'tasks',
  routine: 'routines',
  reminder: 'reminders',
};

const COUNT_KEYS: readonly { kind: AgendaKind; key: MessageKey }[] = [
  { kind: 'event', key: 'calendar.shell.countEvents' },
  { kind: 'task', key: 'calendar.shell.countTasks' },
  { kind: 'routine', key: 'calendar.shell.countRoutines' },
  { kind: 'reminder', key: 'calendar.shell.countReminders' },
];

/* ------------------------------------------------------------------------------------------------
 * Estados da 7.5
 * ---------------------------------------------------------------------------------------------- */

/** Esqueleto da grade: o resto da tela continua utilizável (7.5). */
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

/*
 * Encaixe das visões da pista D (7.3). O import é lazy para a casca não arrastar o
 * FullCalendar para o primeiro desenho. Semana e dia (D3) reaproveitam a mesma política de
 * gesto da casca (`onMove`) e só desenham: nenhuma chamada de API mora na visão.
 */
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
    />
  );
}

const DEFAULT_VIEWS: CalendarViews = {
  month: MonthViewSlot,
  week: WeekViewSlot,
  day: DayViewSlot,
  agenda: AgendaViewSlot,
};

/** Visões que já anunciam o próprio período: a casca não anuncia duas vezes (7.6). */
const SELF_ANNOUNCING_VIEWS: ReadonlySet<CalendarViewId> = new Set([
  'month',
  'week',
  'day',
  'agenda',
]);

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

/**
 * Moldura da visão ativa: decide carregando, erro e truncado e delega o desenho do
 * período à visão (o vazio é de cada visão, 7.5). Exportada para o teste conferir os
 * estados sem montar o app todo.
 */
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
        <ActiveView view={view} items={items} {...viewProps} />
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

/* ------------------------------------------------------------------------------------------------
 * Página do calendário
 * ---------------------------------------------------------------------------------------------- */

const NO_CALENDARS: readonly CalendarSummary[] = [];
const MOBILE_QUERY = '(max-width: 639px)';

function isCalendarView(value: string | null): value is CalendarViewId {
  return value !== null && CALENDAR_VIEW_ORDER.some((id) => id === value);
}

/** Abaixo de 640 px a visão padrão é a agenda, não o mês (7.7). */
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

function CreateEventPlaceholder({ request, onClose }: CalendarCreateSlotProps) {
  const t = useT();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>{t('calendar.shell.createTitle')}</DialogTitle>
          <DialogDescription>
            {t('calendar.shell.createDescription', {
              date: formatDayLong(request.date, request.timeZone),
            })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="secondary">{t('common.close')}</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export interface CalendarPageProps {
  /**
   * Visões da pista D. O padrão já encaixa mês e agenda por import lazy; quem quiser
   * trocar (D3 publicando semana e dia) passa a visão aqui, sem mudar a casca.
   */
  readonly views?: Partial<CalendarViews>;
  /** Diálogo de evento (D4) no lugar do formulário provisório. */
  readonly createSlot?: CalendarCreateSlotComponent;
}

export function CalendarPage({ views, createSlot }: CalendarPageProps = {}) {
  const t = useT();
  const notifyError = useErrorToast();
  const [params, setParams] = useSearchParams();
  const narrow = useNarrowLayout();

  const settings = useSettings();
  const calendarSettings = settings.data?.calendar ?? DEFAULT_SETTINGS.calendar;
  const timeZone = calendarSettings.timeZone ?? TIME_ZONE;
  const weekStartsOn = calendarSettings.weekStartsOn;
  const hiddenSources = calendarSettings.hiddenSources;

  const today = useMemo(() => todayInZone(timeZone), [timeZone]);
  const requestedView = params.get('view');
  const view: CalendarViewId = isCalendarView(requestedView)
    ? requestedView
    : narrow
      ? 'agenda'
      : 'month';
  const requestedDate = params.get('data');
  const date = isDayKey(requestedDate) ? requestedDate : today;

  const agendaWindow = useMemo(
    () => periodWindow(view, date, timeZone, weekStartsOn),
    [view, date, timeZone, weekStartsOn],
  );
  const label = useMemo(
    () => periodLabel(view, date, timeZone, weekStartsOn),
    [view, date, timeZone, weekStartsOn],
  );

  const visibleSources = useMemo(
    () => AGENDA_SOURCE_IDS.filter((source) => !hiddenSources.includes(source)),
    [hiddenSources],
  );
  // Lista vazia de `sources` é "nenhuma", que o servidor recusa: sem fontes, o feed nem sai.
  const feedSources = hiddenSources.length === 0 ? undefined : visibleSources;
  const feedEnabled = visibleSources.length > 0;
  const feed = useAgendaFeed(agendaWindow, feedSources, feedEnabled);

  const calendarsQuery = useCalendars();
  const calendars = calendarsQuery.data?.items ?? NO_CALENDARS;
  const hiddenCalendarIds = useMemo(
    () =>
      new Set(calendars.filter((calendar) => !calendar.isVisible).map((calendar) => calendar.id)),
    [calendars],
  );

  // Fontes escondidas saem na hora, mesmo antes de o feed da janela nova chegar.
  const items = useMemo(
    () =>
      selectAgendaItems(feed.data).filter((occurrence) => {
        if (!visibleSources.includes(KIND_SOURCE[occurrence.kind])) return false;
        if (occurrence.kind !== 'event') return true;
        return occurrence.sourceId === null || !hiddenCalendarIds.has(occurrence.sourceId);
      }),
    [feed.data, visibleSources, hiddenCalendarIds],
  );

  const announcement = useMemo(() => {
    if (items.length === 0) return t('calendar.shell.announceEmpty', { period: label });
    const counts = COUNT_KEYS.map(({ kind, key }) => {
      const count = items.filter((occurrence) => occurrence.kind === kind).length;
      return count > 0 ? t(key, { count }) : '';
    })
      .filter((part) => part.length > 0)
      .join(', ');
    return t('calendar.shell.announce', { period: label, counts });
  }, [items, label, t]);

  const updateCalendar = useUpdateCalendar();
  const patchSettings = usePatchSettings();
  const busyCalendarId = updateCalendar.isPending ? updateCalendar.variables.id : null;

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

  /** Nomes dos calendários para o nome acessível do evento (7.6). */
  const sourceLabels = useMemo(
    () => new Map(calendars.map((calendar) => [calendar.id, calendar.name])),
    [calendars],
  );

  /**
   * Destinos da 2.14: tarefa e rotina abrem na aba delas com o id no endereço; o evento
   * abre o dia dele; lembrete de nota abre a nota (e o bloco, quando tem). O diálogo de
   * edição é da D4 e entra por `createSlot`; a casca aqui só navega.
   */
  const openOccurrence = useCallback(
    (occurrence: AgendaOccurrence) => {
      const day = localDayKey(occurrence.start, timeZone);
      switch (occurrence.kind) {
        case 'event':
          updateSearch({ view: 'day', data: day });
          return;
        case 'task':
          void navigate(`/calendario/tarefas?tarefa=${encodeURIComponent(occurrence.id)}`);
          return;
        case 'routine':
          void navigate(
            `/calendario/rotinas?rotina=${encodeURIComponent(occurrence.id)}&dia=${day}`,
          );
          return;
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
    [navigate, timeZone, updateSearch],
  );

  const openDay = useCallback(
    (day: string) => {
      updateSearch({ view: 'day', data: day });
    },
    [updateSearch],
  );

  /*
   * Arrastar e redimensionar (2.8 e 2.10). O feed não carrega `revision`, então cada gesto
   * relê a série antes de escrever: é essa leitura que também diz se a ocorrência é de uma
   * série e, portanto, se o escopo é **"só este"** (decisão 11 do dono, pergunta 8). O
   * retorno conta ao hook o escopo aplicado e como desfazer.
   */
  const queryClient = useQueryClient();
  const moveEvent = useMoveEvent();
  const refetchFeed = feed.refetch;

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
      // Dia inteiro anda por datas (`AAAA-MM-DD` inclusivas); com hora, por instantes (2.2).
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

      try {
        await moveEvent.mutateAsync({
          id: occurrence.id,
          input: inputFor(detail.revision, request.start, request.end),
          window: agendaWindow,
        });
      } catch (error) {
        // 2.8: o gesto é descartado e a janela volta ao que o servidor tem.
        if (isEventConflict(error)) {
          void refetchFeed();
          return { status: 'conflict' };
        }
        return { status: 'failed', error };
      }

      return {
        status: 'moved',
        scope,
        undo: async () => {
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

  const [createRequest, setCreateRequest] = useState<CalendarCreateRequest | null>(null);
  const closeCreate = useCallback(() => {
    setCreateRequest(null);
  }, []);
  const openCreate = useCallback(
    (day: string) => {
      setCreateRequest({ date: day, timeZone });
    },
    [timeZone],
  );

  const [drawerOpen, setDrawerOpen] = useState(false);

  // Atalhos da 7.6 fora de campos de texto: PageUp/PageDown andam o período, M/S/D/A
  // trocam a visão, T volta para hoje e N abre o novo evento.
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
      // Com um diálogo aberto (novo evento ou gaveta da barra lateral), as teclas são dele.
      if (createRequest !== null || drawerOpen) return;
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
  }, [changeView, createRequest, date, drawerOpen, goNext, goPrevious, goToday, openCreate]);

  const activeViews = useMemo<CalendarViews>(
    () => ({
      month: views?.month ?? DEFAULT_VIEWS.month,
      week: views?.week ?? DEFAULT_VIEWS.week,
      day: views?.day ?? DEFAULT_VIEWS.day,
      agenda: views?.agenda ?? DEFAULT_VIEWS.agenda,
    }),
    [views],
  );
  const CreateSlot = createSlot ?? CreateEventPlaceholder;

  const sidebar = (
    <CalendarSidebar
      calendars={calendars}
      calendarsLoading={calendarsQuery.isPending}
      calendarsError={calendarsQuery.isError}
      onRetryCalendars={() => {
        void calendarsQuery.refetch();
      }}
      busyCalendarId={busyCalendarId}
      onToggleCalendar={toggleCalendar}
      onChangePalette={changePalette}
      hiddenSources={hiddenSources}
      sourcesBusy={patchSettings.isPending}
      onToggleSource={toggleSource}
    />
  );

  return (
    <div className="grid min-w-0 gap-4">
      {/* Mês e agenda já anunciam o período dentro da visão (7.6): aqui só o placeholder. */}
      {SELF_ANNOUNCING_VIEWS.has(view) ? null : (
        <p aria-live="polite" aria-atomic="true" className="sr-only">
          {announcement}
        </p>
      )}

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
                hasMore={feed.hasNextPage}
                onLoadMore={() => {
                  if (feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage();
                }}
                onCreateEvent={openCreate}
                periodLabel={label}
                sourceLabels={sourceLabels}
                onOpen={openOccurrence}
                onOpenDay={openDay}
                onMove={moveOccurrence}
                loading={feedEnabled && feed.isPending}
                refreshing={feedEnabled && feed.isFetching && !feed.isPending}
                error={feedEnabled ? feed.error : null}
                onRetry={() => {
                  void feed.refetch();
                }}
                truncated={feed.data?.pages.some((page) => page.truncated) ?? false}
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

      {createRequest !== null ? <CreateSlot request={createRequest} onClose={closeCreate} /> : null}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Área: cabeçalho, abas e telas filhas
 * ---------------------------------------------------------------------------------------------- */

const AREA_TABS = [
  { to: '/calendario', labelKey: 'calendar.shell.tabCalendar', end: true },
  { to: '/calendario/tarefas', labelKey: 'calendar.shell.tabTasks', end: false },
  { to: '/calendario/rotinas', labelKey: 'calendar.shell.tabRoutines', end: false },
] as const satisfies readonly { to: string; labelKey: MessageKey; end: boolean }[];

const tabClass =
  '-mb-px inline-flex h-10 items-center border-b-2 border-transparent text-md font-medium whitespace-nowrap text-ink-3 ' +
  'transition-[color,border-color] duration-(--dur-1) ease-soft hover:text-ink ' +
  'aria-[current=page]:border-action aria-[current=page]:text-ink max-sm:h-11';

/** Casca da área de Calendário: atmosfera azul, cabeçalho e abas (7.1 e 7.4). */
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

      {/* O bloco lazy de `/calendario/*` cobre as três abas; a tela filha pode ser lazy. */}
      <Suspense fallback={<LoadingArea />}>{<Outlet />}</Suspense>
    </div>
  );
}

function LoadingArea() {
  const t = useT();
  return <CalendarGridSkeleton label={t('calendar.shell.loading')} />;
}

/** Ponto de encaixe da tela de Tarefas (E3). */
export function CalendarTasksPage() {
  const t = useT();
  useDocumentTitle(t('calendar.shell.tabTasks'));
  return (
    <div className="grid gap-4">
      <h2 className="font-display text-2xl leading-snug font-medium text-ink">
        {t('calendar.shell.tasksTitle')}
      </h2>
      <EmptyState
        size="md"
        illustration={null}
        title={t('calendar.shell.tasksSlotTitle')}
        description={t('calendar.shell.tasksSlotDescription')}
      />
    </div>
  );
}

/** Ponto de encaixe da tela de Rotinas (E4). */
export function CalendarRoutinesPage() {
  const t = useT();
  useDocumentTitle(t('calendar.shell.tabRoutines'));
  return (
    <div className="grid gap-4">
      <h2 className="font-display text-2xl leading-snug font-medium text-ink">
        {t('calendar.shell.routinesTitle')}
      </h2>
      <EmptyState
        size="md"
        illustration={null}
        title={t('calendar.shell.routinesSlotTitle')}
        description={t('calendar.shell.routinesSlotDescription')}
      />
    </div>
  );
}
