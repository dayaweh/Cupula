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
import { CALENDAR_VIEW_ORDER, CalendarToolbar } from './calendar-toolbar.tsx';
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
import type { CalendarViewId, ExternalDrop } from './fullcalendar-adapter.tsx';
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
 *
 * Fase 3 (7.4 e 7.5): a casca também é dona do status do Google e do `POST …/sync` — o botão
 * da barra lateral e o foco da janela (com o intervalo mínimo de 30 s do 2.5). O diálogo recebe
 * a marca de espelhado do `origin` do evento, nunca de uma consulta extra.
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
 * Evento: do formulário para o cliente, e do detalhe para o formulário
 *
 * O `EventDialog` fala `EventFormValues` e não conhece HTTP; a casca traduz para as entradas
 * do contrato (5.2). Dia inteiro manda datas inclusivas; com horário manda instantes UTC (2.2).
 * ---------------------------------------------------------------------------------------------- */

/** Um novo evento começa às 9h e termina às 10h do dia clicado, no fuso do usuário. */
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

/**
 * Valores do formulário para a ocorrência de `occurrence` (2.1). Campo nulo da exceção herda
 * da série; a exceção só sobrescreve o que ela realmente guardou.
 */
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

/**
 * Calendário que o "novo evento" abre escolhido (QA-3-05): o padrão das Configurações quando
 * ele ainda existe na lista; senão o primeiro gravável. Um `defaultCalendarId` de calendário
 * apagado não pode virar `404` no `POST /events`.
 */
function preferredCalendarId(
  calendars: readonly CalendarSummary[],
  preferred: string | null,
): string | null {
  if (preferred !== null && calendars.some((calendar) => calendar.id === preferred)) {
    return preferred;
  }
  return calendars.find((calendar) => calendar.isVisible)?.id ?? calendars[0]?.id ?? null;
}

/** `POST /events` (5.2): o calendário escolhido pela casca, o resto vem do formulário. */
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

/**
 * `PATCH /events/:id` (2.8 e 2.10). `scope` só vai em evento de série; `occurrence` só em
 * `this`/`following`. `page` indefinido significa "não mexe na nota" (a nota do servidor não
 * pôde ser lida), e nesse caso `pageId` fica de fora.
 *
 * Em `scope=this` a escrita é uma **exceção** (2.1), que não guarda calendário, nota,
 * lembretes nem regra: `calendarId`, `pageId`, `reminderMinutes` e `rrule` são campos da
 * série e o serviço responde `400` se aparecerem (`buildThisValues`). Note e lembretes
 * seguem pelas rotas dedicadas depois do `PATCH` (REV-2-01 e REV-2-17).
 */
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
    // Calendário (QA-3-05): campo da série, como `rrule`/`pageId` — a exceção de "só este"
    // não guarda calendário e o serviço recusaria o envio (buildThisValues).
    ...(seriesFields && values.calendarId !== null ? { calendarId: values.calendarId } : {}),
    title: values.title,
    description: values.description,
    location: values.location,
    linkUrl: values.linkUrl,
    ...when,
    timeZone: values.timeZone,
    travelMinutes: values.travelMinutes,
    // Regra só muda na série inteira; em "só este" e "este e os próximos" o servidor manda.
    ...(scope === 'this' || scope === 'following' ? {} : { rrule: values.rrule }),
    ...(seriesFields
      ? {
          reminderMinutes: values.reminderMinutes.length === 0 ? null : [...values.reminderMinutes],
        }
      : {}),
    ...(seriesFields && page !== undefined ? { pageId: page === null ? null : page.id } : {}),
  };
}

/** Mesma lista de minutos (a ordem já vem da tela e do servidor, ambos ordenados). */
function sameMinutes(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((minutes, index) => minutes === right[index]);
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
   * Atalho para a visão de agenda acessível (7.6). A grade do FullCalendar não tem setas por
   * célula nem `tabindex` nas células (spike P1); o atalho é o caminho de teclado declarado.
   */
  readonly onShowAgenda?: (() => void) | undefined;
  /**
   * Arrastar e redimensionar (2.8 e 2.10). Só as visões de horário usam; a casca liga o
   * gesto ao `useMoveEvent` e devolve o escopo aplicado para o toast.
   */
  readonly onMove?: MoveHandler | undefined;
  /**
   * Tarefa solta na grade vinda do painel "Tarefas para agendar" (fase 6, 2.7): a casca abre o
   * diálogo do bloco com a duração padrão. As visões só repassam o gesto ao adaptador.
   */
  readonly onDropTask?: ((drop: ExternalDrop) => void) | undefined;
}

export type CalendarViewComponent = ComponentType<CalendarViewProps>;
export type CalendarViews = Readonly<Record<CalendarViewId, CalendarViewComponent>>;

export interface CalendarCreateRequest {
  readonly date: string;
  readonly timeZone: string;
}

/**
 * Pedido de diálogo de evento: criação a partir de um dia da grade ou edição de uma ocorrência.
 * `day` é o dia do endereço (`?data=`), usado para achar a ocorrência de um link `?evento=`.
 */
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
  // Fase 5, I1: vencimento (recorrência, previsto ou fatura) é da fonte `finance`.
  bill: 'finance',
  // Fase 6, I2: prazo e marco de projeto moram na fonte `projects` (2.7).
  project: 'projects',
};

/*
 * O anúncio do período é **de cada visão** (7.6): mês, semana, dia e agenda montam o próprio
 * `aria-live` com `calendar.views.announce`. A casca não anuncia de novo — o bloco que existia
 * aqui era inalcançável, porque o conjunto de visões que anunciam cobria todas (REV-2-16).
 */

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

/* ------------------------------------------------------------------------------------------------
 * Página do calendário
 * ---------------------------------------------------------------------------------------------- */

const NO_CALENDARS: readonly CalendarSummary[] = [];
const MOBILE_QUERY = '(max-width: 639px)';

/**
 * Intervalo mínimo entre a sincronização automática do foco e a última rodada (contrato da
 * fase 3, 2.5): voltar para a janela várias vezes não pode virar rajada no Google. É diferente
 * da trava de 10 s do botão (`GOOGLE_LIMITS.manualSyncGapMs`), que é do servidor.
 */
const FOCUS_SYNC_MIN_GAP_MS = 30_000;

/** O que a decisão do foco precisa saber (contrato da fase 3, 2.5). */
export interface FocusSyncInput {
  readonly connected: boolean;
  readonly syncing: boolean;
  readonly lastSyncAt: number | null;
  readonly now: number;
}

/**
 * Regra do foco da janela (2.5): só sincroniza conectado, sem rodada em andamento e com a
 * última sincronização mais velha que o intervalo mínimo. Função pura para o teste não
 * depender de relógio.
 */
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

/** Fuso do sistema (o navegador); sem `Intl` quebrado, cai no fuso do produto. */
function systemTimeZoneOf(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone.length > 0 ? zone : TIME_ZONE;
  } catch {
    return TIME_ZONE;
  }
}

/* ------------------------------------------------------------------------------------------------
 * Diálogo de evento ligado à API (2.2, 2.8, 2.10, 2.13 e 5.2)
 *
 * O `EventDialog` é só formulário; aqui ficam as três portas de entrada (clique na grade,
 * clique no item, link `?evento=`) e as três saídas (criar, editar com escopo, apagar),
 * sempre pelos hooks de `apps/web/src/api`. Nenhum `fetch` solto nesta tela.
 * ---------------------------------------------------------------------------------------------- */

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
  /** Itens do feed do período: resolvem a ocorrência de um link `?evento=` (2.14). */
  readonly items: readonly AgendaOccurrence[];
  readonly calendars: readonly CalendarSummary[];
  readonly defaultCalendarId: string | null;
  readonly systemTimeZone: string;
  readonly onClose: () => void;
}

/**
 * Diálogo de evento com a API real. Em edição ele carrega a série (e a exceção da ocorrência
 * em foco, quando há), salva com o escopo escolhido e, no `409`, oferece as duas saídas da 2.8.
 * Também é o dono do seletor de nota, que devolve a escolha ao formulário sem fechá-lo.
 */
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
  // Só remonta o formulário depois de "usar a do servidor" (2.8); não é revisão de escrita.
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

  /* 7.4: a marca de espelhado sai do `origin` do evento; evento local não tem marca. */
  const mirror = detail === undefined ? null : googleMirrorOf(detail);

  /**
   * Ocorrência em foco: a do item clicado ou, num link `?evento=<id>&data=`, a que começa
   * naquele dia — pelo feed, pela exceção movida ou pela primeira ocorrência da série.
   */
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

  // A nota do evento vem do servidor com id e sem título: o título é lido da página (2.13).
  const pageId = detail?.pageId ?? null;
  const pageQuery = usePage(pageId ?? '');
  // Erro ao ler a página não pode desvincular a nota: monta o formulário, mas omite `pageId`.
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

  /**
   * Nota e lembretes de "só este" (2.11, 2.13 e REV-2-17). A exceção não guarda esses
   * campos, então eles vão pelas rotas dedicadas, depois do `PATCH`: só o que mudou, para
   * não escrever duas vezes o que já está no servidor. `undefined` = nada a fazer.
   */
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
          // O evento já foi gravado: se a nota ou o lembrete falharem, a pessoa é avisada e o
          // diálogo fecha — o que ficou para trás aparece ao reabrir o evento.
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
      // QA-3-05: o calendário vem do campo do diálogo; sem ele, o padrão das Configurações e,
      // por último, o primeiro gravável — a ordem da fase 2 continua valendo como reserva.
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

  /** "Manter a minha": reenvia o mesmo texto com a revisão que o servidor informou (2.8). */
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

  /** "Usar a do servidor": descarta o texto local e relê a série (2.8). */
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

  /** "Duplicar este" (4.3 e 5.2): a ocorrência em foco vira um evento único no mesmo horário. */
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
  /**
   * Visões da pista D. O padrão já encaixa mês e agenda por import lazy; quem quiser
   * trocar (D3 publicando semana e dia) passa a visão aqui, sem mudar a casca.
   */
  readonly views?: Partial<CalendarViews>;
}

export function CalendarPage({ views }: CalendarPageProps = {}) {
  const t = useT();
  const notifyError = useErrorToast();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const narrow = useNarrowLayout();
  /*
   * Fase 6, 2.7: pedido de bloco de tempo, vindo do painel (menu "Agendar bloco…") ou da
   * tarefa solta na grade. Guarda a tarefa e a janela já presa à duração de 5–480 min.
   */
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

  /*
   * Hábitos na grade (fase 4, decisão 14, pergunta 1): fora da grade de mês/semana/dia por
   * padrão, sempre na visão Agenda (lista) e na Agenda de hoje da Início. É preferência
   * própria (`calendar.habitsInGrid`), não `hiddenSources`: esconder a fonte apagaria o
   * hábito de todas as visões.
   */
  const habitsInGrid = calendarSettings.habitsInGrid;
  const showHabits = view === 'agenda' || habitsInGrid;

  const visibleSources = useMemo(
    () =>
      AGENDA_SOURCE_IDS.filter(
        (source) => !hiddenSources.includes(source) && (source !== 'habits' || showHabits),
      ),
    [hiddenSources, showHabits],
  );
  // Lista vazia de `sources` é "nenhuma", que o servidor recusa: sem fontes, o feed nem sai.
  // Sem fonte escondida e com hábitos à vista, o padrão do servidor (todas) serve.
  const feedSources = hiddenSources.length === 0 && showHabits ? undefined : visibleSources;
  const feedEnabled = visibleSources.length > 0;

  /*
   * `?evento=<id>` sem `data` (2.14 e REV-2-15): o `SearchHit` não carrega data, então a casca
   * resolve a **próxima ocorrência a partir de hoje** — a janela de 31 dias da agenda, dentro
   * do teto de 62 dias (6.4). É o que faz a paleta abrir o dia certo (e a grade atrás do
   * diálogo) em vez da série com a janela de hoje. Só sai quando o link pede.
   */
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

  const feed = useAgendaFeed(agendaWindow, feedSources, feedEnabled);

  const calendarsQuery = useCalendars();
  const calendars = calendarsQuery.data?.items ?? NO_CALENDARS;
  const hiddenCalendarIds = useMemo(
    () =>
      new Set(calendars.filter((calendar) => !calendar.isVisible).map((calendar) => calendar.id)),
    [calendars],
  );

  /*
   * Fase 6, 7.7: as tarefas abertas do painel "Tarefas para agendar". A consulta é pessoal,
   * como a fonte `tasks` do calendário (2.4); o painel filtra as abertas de primeiro nível.
   */
  const tasksQuery = useTasks({ view: 'all', limit: AGENDA_PAGE_SIZE });
  const scheduleTasks = useMemo(() => selectTaskItems(tasksQuery.data), [tasksQuery.data]);
  const createTimeBlock = useCreateTimeBlock();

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

  /*
   * `?evento=<id>&data=<dia>` (2.14): o link da notificação e da busca abre o diálogo no dia
   * certo. O pedido é derivado do endereço e do feed — sem efeito e sem estado paralelo;
   * quando o feed chega, a ocorrência daquele dia é resolvida. Sem `data`, `date` já é o dia
   * da próxima ocorrência resolvida acima (REV-2-15).
   */
  const linkedRequest = useMemo<EventDialogRequest | null>(() => {
    if (linkedEventId === null) return null;
    if (feedEnabled && feed.isPending) return null;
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
    feed.isPending,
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

  /*
   * Google Calendar (fase 3, 7.4 e 7.5). O status vem do servidor e não tem token; o botão
   * "sincronizar agora" e o foco da janela chamam `POST …/sync`, e o hook invalida
   * `['google']`, `['agenda']` e `['events']` — a grade e o status mudam sem recarregar (I18).
   */
  const googleStatus = useGoogleStatus();
  const syncGoogle = useSyncNow();
  const googleData = googleStatus.data;
  const googleConnected = googleData?.status === 'connected';
  const lastSyncAt = googleData?.lastSyncAt ?? null;
  // REV-3-10 e 2.6: a barra lateral conta os conflitos resolvidos com o título do evento.
  const googleConflicts = useGoogleConflictItems(20, googleConnected);

  const syncNow = useCallback(() => {
    if (syncGoogle.isPending) return;
    syncGoogle.mutate(undefined, {
      onError: (error) => {
        notifyError(error, t('calendar.google.status.failed'));
      },
    });
  }, [notifyError, syncGoogle, t]);

  /*
   * Ao voltar o foco (ou a aba), o app sincroniza sozinho — mas só quando o contrato deixa
   * (2.5): a conta precisa estar conectada e a última rodada precisa ter mais de 30 s. A
   * checagem é feita na hora do evento, não no render, para o `Date.now()` valer de verdade.
   */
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

  // Sem conta (ou desconectada) a barra lateral fica só local, como na fase 2 (7.4).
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

  /** "Hábitos" na barra lateral liga a fonte **na grade**, sem mexer em `hiddenSources`. */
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

  /*
   * Fase 6, 2.7: o menu do painel abre o diálogo com o dia escolhido às 09:00; a tarefa solta
   * na grade abre no horário do gesto. Os dois caminhos passam pela mesma janela de 5–480 min.
   */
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
            // O diálogo continua aberto com os valores preenchidos para tentar de novo.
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

  /*
   * Diálogo de evento: criação a partir de um dia da grade, edição de uma ocorrência ou o
   * link `?evento=<id>&data=` das notificações e da busca (2.14). Um estado só para as três
   * portas de entrada; o host do diálogo cuida da API.
   */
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
    // Fechar o diálogo tira o `?evento=` para o link não reabrir no próximo render.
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

  // O diálogo manual (clique/atalho) manda; sem ele, o do link `?evento=` responde.
  const activeDialog = eventDialog ?? linkedRequest;

  // Fechado o diálogo (Escape, botão, salvar), o foco volta a quem o abriu.
  useEffect(() => {
    if (activeDialog !== null) return;
    const target = openerRef.current;
    if (target === null) return;
    openerRef.current = null;
    if (target.isConnected) target.focus();
  }, [activeDialog]);

  /** Nomes dos calendários para o nome acessível do evento (7.6). */
  const sourceLabels = useMemo(
    () => new Map(calendars.map((calendar) => [calendar.id, calendar.name])),
    [calendars],
  );

  /**
   * Destinos da 2.14: o destino interno que o servidor montou em `meta.link` manda — lembrete
   * avulso abre o cartão de lembretes da Início (`/?lembrete=<id>`) e o de nota abre a nota no
   * bloco (QA-2-08). Sem ele: evento abre o diálogo de edição (7.3); tarefa e rotina abrem na
   * aba delas com o id no endereço.
   */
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
          // Fase 6, 2.10: a tarefa mora na visão "Tarefas" de Projetos; o router redireciona o
          // endereço antigo, mas o link novo já nasce certo.
          void navigate(`/projetos/tarefas?tarefa=${encodeURIComponent(occurrence.id)}`);
          return;
        case 'routine':
          void navigate(
            `/calendario/rotinas?rotina=${encodeURIComponent(occurrence.id)}&dia=${day}`,
          );
          return;
        // Fase 4 (I1, QA-4-02): o hábito da agenda abre o detalhe, como na Início. O provedor
        // não monta `meta.link`, então o destino é o id do próprio hábito.
        case 'habit':
          void navigate(`/metas/habitos/${encodeURIComponent(occurrence.id)}`);
          return;
        // Fase 6, I2: prazo e marco abrem o detalhe do projeto; o marco rola até ele (2.7).
        case 'project': {
          const projectId = occurrence.meta.projectId ?? occurrence.id;
          const milestoneId = occurrence.meta.milestoneId;
          const hash = milestoneId === undefined ? '' : `#marco-${encodeURIComponent(milestoneId)}`;
          void navigate(`/projetos/${encodeURIComponent(projectId)}${hash}`);
          return;
        }
        // Fase 5 (I1, QA-5-03): o vencimento da grade abre o mesmo destino que a linha da
        // Agenda (`billDestination`): a fatura no cartão e no mês, a recorrência ou a conta.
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

      let written: EventWriteResult;
      try {
        written = await moveEvent.mutateAsync({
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

      // QA-2-15: desfazer pelo histórico. O retrato da ocorrência devolve o estado anterior
      // exato — sem a exceção criada pelo gesto — em vez de gravar uma segunda mudança que
      // deixaria um `override` idêntico à série prendendo aquela data no "todos".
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
          // Servidor antigo, sem `activityId` na escrita: a segunda escrita é o caminho.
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
      // Com um diálogo aberto (evento ou gaveta da barra lateral), as teclas são dele.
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
        // `409` quando o calendário ainda tem evento (4.2): a mensagem do servidor já diz a
        // contagem, e nada é apagado.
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
                onDropTask={dropTask}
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

/* ------------------------------------------------------------------------------------------------
 * Área: cabeçalho, abas e telas filhas
 * ---------------------------------------------------------------------------------------------- */

const AREA_TABS = [
  { to: '/calendario', labelKey: 'calendar.shell.tabCalendar', end: true },
  // Fase 6, 2.10: Tarefas saiu do calendário e mora em Projetos; a aba aponta para a rota nova
  // (o endereço antigo só redireciona no router).
  { to: '/projetos/tarefas', labelKey: 'calendar.shell.tabTasks', end: false },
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
