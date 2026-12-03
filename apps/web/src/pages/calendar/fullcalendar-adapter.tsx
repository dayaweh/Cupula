import './fullcalendar-font-guard.tsx';
import type {
  CalendarOptions,
  DateSelectArg,
  DatesSetArg,
  DayCellMountArg,
  EventChangeArg,
  EventClickArg,
  EventContentArg,
  EventInput,
  EventMountArg,
  FormatterInput,
  ViewMountArg,
} from '@fullcalendar/core';
import ptBrLocale from '@fullcalendar/core/locales/pt-br';
import dayGridPlugin from '@fullcalendar/daygrid';
import interactionPlugin from '@fullcalendar/interaction';
import type { DropArg } from '@fullcalendar/interaction';
import listPlugin from '@fullcalendar/list';
import FullCalendar from '@fullcalendar/react';
import timeGridPlugin from '@fullcalendar/timegrid';
import type {
  AgendaIconName,
  AgendaKind,
  AgendaOccurrence,
  AgendaOrigin,
  CalendarPalette,
} from '@cupula/contracts';
import { AGENDA_KINDS } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { stripInjectedIconFont } from './fullcalendar-font-guard.tsx';
import { CALENDAR_TIME_ZONE_PLUGIN } from './fullcalendar-time-zone.ts';
import type { CalendarViewId } from './views.ts';

export {
  installIconFontRuleFilter,
  isIconFontRule,
  stripInjectedIconFont,
} from './fullcalendar-font-guard.tsx';

const FULLCALENDAR_VIEW: Readonly<Record<CalendarViewId, string>> = {
  month: 'dayGridMonth',
  week: 'timeGridWeek',
  day: 'timeGridDay',
  agenda: 'listMonth',
};

export const CALENDAR_PLUGINS = [
  dayGridPlugin,
  timeGridPlugin,
  listPlugin,
  interactionPlugin,
  CALENDAR_TIME_ZONE_PLUGIN,
] as const;

export const CALENDAR_LOCALE = ptBrLocale;

export const CALENDAR_HOUR_FORMAT: FormatterInput = {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  meridiem: false,
};

export function firstDayOf(weekStartsOn: number): number {
  return Number.isInteger(weekStartsOn) && weekStartsOn >= 0 && weekStartsOn <= 6
    ? weekStartsOn
    : 0;
}

/**
 * O FullCalendar mede o pai: com `height: '100%'` a grade fica com 0 px; `auto` deixa crescer.
 */
export const CALENDAR_GRID_HEIGHT: NonNullable<CalendarOptions['height']> = 'auto';

export interface OccurrenceRef {
  readonly kind: AgendaKind;
  readonly id: string;
  readonly occurrenceAt: number;
}

export interface AgendaEventProps {
  readonly kind: AgendaKind;
  readonly occurrenceAt: number;
  readonly palette: CalendarPalette;
  readonly icon: AgendaIconName;
  readonly navigable: boolean;
  readonly sourceId: string | null;
  readonly origin: AgendaOrigin;
  readonly taskBlock: boolean;
  readonly done: boolean;
  readonly projectName?: string | undefined;
}

export function occurrenceEventId(occurrence: AgendaOccurrence): string {
  return `${occurrence.kind}:${occurrence.id}:${occurrence.occurrenceAt}`;
}

const KIND_SET: ReadonlySet<string> = new Set(AGENDA_KINDS);

export function parseOccurrenceEventId(id: string): OccurrenceRef | null {
  const parts = id.split(':');
  if (parts.length !== 3) return null;

  const kind = parts[0] ?? '';
  const entityId = parts[1] ?? '';
  const rawOccurrenceAt = parts[2] ?? '';

  if (!KIND_SET.has(kind) || entityId === '' || rawOccurrenceAt === '') return null;
  if (!/^\d{1,16}$/.test(rawOccurrenceAt)) return null;

  const occurrenceAt = Number(rawOccurrenceAt);
  if (!Number.isSafeInteger(occurrenceAt)) return null;

  return { kind: kind as AgendaKind, id: entityId, occurrenceAt };
}

const dayFormatters = new Map<string, Intl.DateTimeFormat>();

export function localDay(instant: number, timeZone: string): string {
  let formatter = dayFormatters.get(timeZone);
  if (formatter === undefined) {
    try {
      formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
    } catch {
      formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'UTC',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
    }
    dayFormatters.set(timeZone, formatter);
  }
  return formatter.format(new Date(instant));
}

const CLASS_PREFIX = 'fc-agenda';

export function occurrenceClassNames(occurrence: AgendaOccurrence): string[] {
  const taskBlock = occurrence.kind === 'event' && occurrence.meta.taskId !== undefined;
  const done = taskBlock && occurrence.meta.status === 'done';
  return [
    `${CLASS_PREFIX}-item`,
    `${CLASS_PREFIX}-${occurrence.kind}`,
    `${CLASS_PREFIX}-palette-${occurrence.palette}`,
    ...(taskBlock ? [`${CLASS_PREFIX}-task-block`, `${CLASS_PREFIX}-block`] : []),
    ...(done ? [`${CLASS_PREFIX}-done`] : []),
    '[unicode-bidi:isolate]',
  ];
}

export function toEventInput(occurrence: AgendaOccurrence): EventInput {
  const taskBlock = occurrence.kind === 'event' && occurrence.meta.taskId !== undefined;
  const agenda: AgendaEventProps = {
    kind: occurrence.kind,
    occurrenceAt: occurrence.occurrenceAt,
    palette: occurrence.palette,
    icon: occurrence.icon,
    navigable: occurrence.navigable,
    sourceId: occurrence.sourceId,
    origin: occurrence.meta.origin ?? 'local',
    taskBlock,
    done: taskBlock && occurrence.meta.status === 'done',
    ...(occurrence.meta.projectName === undefined
      ? {}
      : { projectName: occurrence.meta.projectName }),
  };
  const allDay = occurrence.allDay;
  return {
    id: occurrenceEventId(occurrence),
    title: occurrence.title,
    start: allDay ? localDay(occurrence.start, occurrence.timeZone) : new Date(occurrence.start),
    end: allDay ? localDay(occurrence.end, occurrence.timeZone) : new Date(occurrence.end),
    allDay,
    backgroundColor: 'transparent',
    classNames: occurrenceClassNames(occurrence),
    extendedProps: { agenda },
  };
}

export function toEventInputs(items: readonly AgendaOccurrence[]): EventInput[] {
  return items.map(toEventInput);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function agendaPropsOf(input: EventInput): AgendaEventProps | null {
  const extended: unknown = input.extendedProps;
  if (!isRecord(extended)) return null;
  const agenda: unknown = extended.agenda;
  if (!isRecord(agenda)) return null;
  const {
    kind,
    occurrenceAt,
    palette,
    icon,
    navigable,
    sourceId,
    origin,
    taskBlock,
    done,
    projectName,
  } = agenda;
  if (typeof kind !== 'string' || !KIND_SET.has(kind)) return null;
  if (typeof occurrenceAt !== 'number' || !Number.isSafeInteger(occurrenceAt)) return null;
  if (typeof palette !== 'string' || typeof icon !== 'string') return null;
  if (typeof navigable !== 'boolean') return null;
  if (sourceId !== null && typeof sourceId !== 'string') return null;
  if (origin !== undefined && origin !== 'local' && origin !== 'google') return null;
  if (taskBlock !== undefined && typeof taskBlock !== 'boolean') return null;
  if (done !== undefined && typeof done !== 'boolean') return null;
  if (projectName !== undefined && typeof projectName !== 'string') return null;
  return {
    kind: kind as AgendaKind,
    occurrenceAt,
    palette: palette as CalendarPalette,
    icon: icon as AgendaIconName,
    navigable,
    sourceId,
    origin: origin ?? 'local',
    taskBlock: taskBlock === true,
    done: done === true,
    ...(projectName === undefined ? {} : { projectName }),
  };
}

export function fromEventInput(input: { readonly id?: string | undefined }): OccurrenceRef | null {
  return input.id === undefined ? null : parseOccurrenceEventId(input.id);
}

function cloudIcon(): SVGSVGElement {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', 'size-3.5 shrink-0');
  const path = document.createElementNS(namespace, 'path');
  path.setAttribute('d', 'M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z');
  svg.append(path);
  return svg;
}

function checkIcon(doneLabel: string): HTMLSpanElement {
  const namespace = 'http://www.w3.org/2000/svg';
  const mark = document.createElement('span');
  mark.setAttribute('data-done-mark', '');
  mark.setAttribute('role', 'img');
  mark.setAttribute('aria-label', doneLabel);
  mark.className = 'inline-flex shrink-0 items-center';
  const svg = document.createElementNS(namespace, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', 'size-3 shrink-0');
  const path = document.createElementNS(namespace, 'path');
  path.setAttribute('d', 'M20 6 9 17l-5-5');
  svg.append(path);
  mark.append(svg);
  return mark;
}

export type EventContentResult = true | { readonly domNodes: Node[] };

const TIME_GRID_TITLE = /^(\d{2}:\d{2}–\d{2}:\d{2}) (.+)$/;

interface TimeGridTitle {
  readonly time: string;
  readonly name: string;
}

function timeGridTitle(title: string): TimeGridTitle | null {
  const match = TIME_GRID_TITLE.exec(title);
  if (match === null) return null;
  return { time: match[1] ?? '', name: match[2] ?? '' };
}

function durationMinutes(arg: Pick<EventContentArg, 'event'>): number | null {
  const start = arg.event.start?.getTime();
  const end = arg.event.end?.getTime();
  if (start === undefined || end === undefined) return null;
  return (end - start) / 60_000;
}

function nameLinesClass(minutes: number | null): string {
  if (minutes === null || minutes <= 75) return 'min-w-0 truncate';
  if (minutes <= 180) return 'min-w-0 line-clamp-2';
  return 'min-w-0 line-clamp-3';
}

function googleMark(googleLabel: string): HTMLSpanElement {
  const mark = document.createElement('span');
  mark.setAttribute('data-google-mark', '');
  mark.setAttribute('role', 'img');
  mark.setAttribute('aria-label', googleLabel);
  mark.className = 'inline-flex shrink-0 items-center text-ink-3';
  mark.append(cloudIcon());
  return mark;
}

export function eventContentOf(
  arg: Pick<EventContentArg, 'event' | 'view'>,
  googleLabel: string,
  doneLabel = 'concluída',
): EventContentResult {
  const props = agendaPropsOf({ id: arg.event.id, extendedProps: arg.event.extendedProps });
  const google = props?.origin === 'google';
  const done = props?.done === true;
  const projectName = props?.projectName;
  const gridTitle = arg.view.type.startsWith('timeGrid') ? timeGridTitle(arg.event.title) : null;

  if (gridTitle === null && !google && !done && projectName === undefined) return true;

  if (gridTitle === null) {
    const row = document.createElement('div');
    row.className = 'flex min-w-0 items-center gap-1';
    if (google) row.append(googleMark(googleLabel));
    if (done) row.append(checkIcon(doneLabel));
    const text = document.createElement('span');
    text.className = 'min-w-0 truncate';
    text.textContent = arg.event.title;
    row.append(text);
    if (projectName !== undefined) {
      const project = document.createElement('span');
      project.setAttribute('data-project-name', '');
      project.className = 'min-w-0 shrink-0 text-ink-3';
      project.textContent = ` · ${projectName}`;
      row.append(project);
    }
    return { domNodes: [row] };
  }

  const minutes = durationMinutes(arg);
  const short = minutes !== null && minutes <= 30;
  const root = document.createElement('div');
  root.dataset.eventLayout = short ? 'row' : 'column';
  root.className = short
    ? 'flex h-full min-w-0 items-center gap-1 overflow-hidden text-2xs leading-tight'
    : 'flex h-full min-w-0 flex-col justify-center gap-0.5 overflow-hidden text-2xs leading-tight';

  const time = document.createElement('span');
  time.dataset.eventTime = '';
  time.className = 'shrink-0 tracking-display whitespace-nowrap';
  time.textContent = gridTitle.time;

  const name = document.createElement('span');
  name.dataset.eventTitle = '';
  name.className = short ? 'min-w-0 truncate' : nameLinesClass(minutes);
  name.textContent = gridTitle.name;
  if (projectName !== undefined) {
    const project = document.createElement('span');
    project.setAttribute('data-project-name', '');
    project.className = 'text-ink-3';
    project.textContent = ` · ${projectName}`;
    name.append(project);
  }

  if (short) {
    root.append(time, document.createTextNode(' '), name);
    if (google) root.append(googleMark(googleLabel));
    if (done) root.append(checkIcon(doneLabel));
    return { domNodes: [root] };
  }

  const header = document.createElement('span');
  header.className = 'flex min-w-0 items-center gap-1';
  header.append(time);
  if (google) header.append(googleMark(googleLabel));
  if (done) header.append(checkIcon(doneLabel));
  root.append(header, document.createTextNode(' '), name);
  return { domNodes: [root] };
}

export interface CalendarWindow {
  readonly from: number;
  readonly to: number;
}

export function feedWindow(arg: Pick<DatesSetArg, 'start' | 'end'>): CalendarWindow {
  return { from: arg.start.getTime(), to: arg.end.getTime() };
}

export interface OccurrenceChange {
  readonly ref: OccurrenceRef | null;
  readonly start: number;
  readonly end: number | null;
  readonly allDay: boolean;
  readonly revert: () => void;
}

function changeFromArg(arg: EventChangeArg): OccurrenceChange {
  const event: EventChangeArg['event'] = arg.event;
  return {
    ref: fromEventInput({ id: event.id }),
    start: event.start?.getTime() ?? 0,
    end: event.end?.getTime() ?? null,
    allDay: event.allDay,
    revert: arg.revert,
  };
}

export interface SelectedRange {
  readonly from: number;
  readonly to: number;
  readonly allDay: boolean;
}

export interface ExternalDrop {
  readonly taskId: string | null;
  readonly date: number;
  readonly allDay: boolean;
}

export function externalDropOf(arg: Pick<DropArg, 'draggedEl' | 'date' | 'allDay'>): ExternalDrop {
  const taskId = arg.draggedEl.dataset.taskDrag ?? null;
  return {
    taskId: taskId === '' ? null : taskId,
    date: arg.date.getTime(),
    allDay: arg.allDay,
  };
}

export interface CalendarSurfaceProps {
  readonly items: readonly AgendaOccurrence[];
  readonly view: CalendarViewId;
  readonly date: string;
  readonly timeZone: string;
  readonly weekStartsOn?: number;
  readonly editable?: boolean;
  readonly selectable?: boolean;
  readonly eventLabel?: (ref: OccurrenceRef) => string | null;
  readonly dayCellLabel?: (day: string) => string | null;
  readonly onWindowChange?: (window: CalendarWindow) => void;
  readonly onEventClick?: (ref: OccurrenceRef) => void;
  readonly onEventChange?: (change: OccurrenceChange) => void;
  readonly onSelect?: (range: SelectedRange) => void;
  readonly droppable?: boolean;
  readonly onDrop?: (drop: ExternalDrop) => void;
}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

function dateKeyOf(arg: Pick<DayCellMountArg, 'date' | 'el'>, timeZone: string): string {
  const attribute = arg.el.getAttribute('data-date');
  if (attribute !== null && DAY_KEY.test(attribute)) return attribute;
  const date = arg.date;
  const local = timeZone === 'local';
  const year = local ? date.getFullYear() : date.getUTCFullYear();
  const month = local ? date.getMonth() + 1 : date.getUTCMonth() + 1;
  const day = local ? date.getDate() : date.getUTCDate();
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function applyEventLabel(element: Element, label: string | null): void {
  if (label === null || label.length === 0) element.removeAttribute('aria-label');
  else element.setAttribute('aria-label', label);
}

export function CalendarSurface({
  items,
  view,
  date,
  timeZone,
  weekStartsOn = 0,
  editable = false,
  selectable = false,
  eventLabel,
  dayCellLabel,
  onWindowChange,
  onEventClick,
  onEventChange,
  onSelect,
  droppable = false,
  onDrop,
}: CalendarSurfaceProps) {
  const t = useT();
  const cellElements = useRef(new Map<string, HTMLElement[]>());
  const eventElements = useRef(new Map<string, HTMLElement[]>());

  const handleDatesSet = (arg: DatesSetArg): void => {
    onWindowChange?.(feedWindow(arg));
  };

  const handleEventClick = (arg: EventClickArg): void => {
    const ref = fromEventInput({ id: arg.event.id });
    if (ref !== null) onEventClick?.(ref);
  };

  const handleChange = (arg: EventChangeArg): void => {
    onEventChange?.(changeFromArg(arg));
  };

  const handleSelect = (arg: DateSelectArg): void => {
    onSelect?.({ from: arg.start.getTime(), to: arg.end.getTime(), allDay: arg.allDay });
  };

  const handleDrop = (arg: DropArg): void => {
    onDrop?.(externalDropOf(arg));
  };

  const handleEventMount = (arg: EventMountArg): void => {
    const ref = fromEventInput({ id: arg.event.id });
    const label = ref === null ? null : eventLabel?.(ref);
    arg.el.setAttribute('role', 'button');
    arg.el.setAttribute('tabindex', '0');
    arg.el.setAttribute('dir', 'auto');
    const elements = eventElements.current.get(arg.event.id) ?? [];
    elements.push(arg.el);
    eventElements.current.set(arg.event.id, elements);
    applyEventLabel(arg.el, label ?? null);
  };

  const handleDayCellMount = (arg: DayCellMountArg): void => {
    const day = dateKeyOf(arg, timeZone);
    arg.el.setAttribute('role', 'gridcell');
    const elements = cellElements.current.get(day) ?? [];
    elements.push(arg.el);
    cellElements.current.set(day, elements);
    const label = dayCellLabel?.(day);
    if (label !== null && label !== undefined && label.length > 0) {
      arg.el.setAttribute('aria-label', label);
    }
  };

  const handleViewMount = (arg: ViewMountArg): void => {
    const listTable = arg.el.querySelector<HTMLTableElement>('table.fc-list-table');
    const target = arg.el.querySelector<HTMLTableElement>('table.fc-scrollgrid') ?? listTable;
    if (target === null) return;
    const headerTable = arg.el.querySelector<HTMLTableElement>('table.fc-col-header');
    const headerRow = headerTable?.rows.item(0) ?? listTable?.rows.item(0) ?? null;
    const columns = headerRow?.cells.length ?? 0;
    const bodyTable =
      arg.el.querySelector<HTMLTableElement>('.fc-timegrid-slots table') ??
      arg.el.querySelector<HTMLTableElement>('.fc-daygrid-body table');
    const rowCount = bodyTable?.rows.length ?? target.rows.length;
    if (rowCount > 0) target.setAttribute('aria-rowcount', String(rowCount));
    if (columns > 0) target.setAttribute('aria-colcount', String(columns));
  };

  useLayoutEffect(() => {
    stripInjectedIconFont();
  }, [view]);

  useEffect(() => {
    if (dayCellLabel === undefined) return;
    for (const [day, elements] of cellElements.current) {
      const label = dayCellLabel(day);
      for (const element of elements) {
        if (label === null || label.length === 0) element.removeAttribute('aria-label');
        else element.setAttribute('aria-label', label);
      }
    }
  }, [dayCellLabel]);

  useEffect(() => {
    if (eventLabel === undefined) return;
    for (const [eventId, elements] of eventElements.current) {
      const ref = parseOccurrenceEventId(eventId);
      if (ref === null) continue;
      const label = eventLabel(ref);
      for (const element of elements) {
        if (element.isConnected) applyEventLabel(element, label ?? null);
      }
    }
  }, [eventLabel]);

  const options: CalendarOptions = {
    plugins: [...CALENDAR_PLUGINS],
    locale: CALENDAR_LOCALE,
    timeZone,
    initialView: FULLCALENDAR_VIEW[view],
    initialDate: date,
    firstDay: firstDayOf(weekStartsOn),
    headerToolbar: false,
    buttonIcons: false,
    height: CALENDAR_GRID_HEIGHT,
    slotLabelFormat: CALENDAR_HOUR_FORMAT,
    eventTimeFormat: CALENDAR_HOUR_FORMAT,
    events: toEventInputs(items),
    eventContent: (arg) =>
      eventContentOf(arg, t('calendar.google.mark'), t('calendar.views.taskDone')),
    datesSet: handleDatesSet,
    eventClick: handleEventClick,
    eventDidMount: handleEventMount,
    dayCellDidMount: handleDayCellMount,
    viewDidMount: handleViewMount,
    ...(editable ? { editable: true, eventDrop: handleChange, eventResize: handleChange } : {}),
    ...(selectable ? { selectable: true, select: handleSelect } : {}),
    ...(droppable ? { droppable: true, drop: handleDrop } : {}),
  };

  return <FullCalendar key={view} {...options} />;
}
