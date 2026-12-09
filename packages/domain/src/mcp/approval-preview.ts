import { and, eq } from 'drizzle-orm';
import type { McpApprovalPreview, McpApprovalPreviewFieldKey } from '@cupula/contracts';
import { calendars, events, scoped } from '@cupula/db';
import type { CupulaDatabase, JsonObject } from '@cupula/db';
import { formatDay } from '../calendar-time.ts';
import { applyExceptionRow, findLiveException } from '../services/events-occurrences.ts';
import { userTimeZone } from '../services/settings.ts';
import { visibleText } from './hidden-text.ts';

type PreviewField = McpApprovalPreview['fields'][number];

interface CalendarRef {
  readonly id: string;
  readonly name: string;
  readonly google: boolean;
}

interface EventState {
  readonly title: string;
  readonly calendarId: string;
  readonly allDay: boolean;
  readonly startAt: number;
  readonly endAt: number;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly timeZone: string;
  readonly location: string | null;
  readonly description: string | null;
  readonly rrule: string | null;
  readonly reminderMinutes: readonly number[] | null;
}

type ValueKey = Exclude<McpApprovalPreviewFieldKey, 'calendario' | 'ocorrencia'>;

type Values = Partial<Record<ValueKey, string>>;

const VALUE_ORDER: readonly ValueKey[] = [
  'titulo',
  'inicio',
  'fim',
  'diaInteiro',
  'fuso',
  'local',
  'descricao',
  'repeticao',
  'lembretes',
];

const SEM_LEMBRETES = 'Sem lembretes';

export function dateTimeLabel(at: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((candidate) => candidate.type === type)?.value ?? '';
  return `${part('day')}/${part('month')}/${part('year')} ${part('hour')}:${part('minute')}`;
}

export function dayLabel(day: string): string {
  const [year, month, date] = day.split('-');
  return `${date ?? ''}/${month ?? ''}/${year ?? ''}`;
}

function textArg(args: JsonObject, key: string): string | undefined {
  const value = args[key];
  return typeof value === 'string' ? visibleText(value) : undefined;
}

function numberArg(args: JsonObject, key: string): number | undefined {
  const value = args[key];
  return typeof value === 'number' ? value : undefined;
}

function booleanArg(args: JsonObject, key: string): boolean | undefined {
  const value = args[key];
  return typeof value === 'boolean' ? value : undefined;
}

function reminderArg(args: JsonObject): number[] | undefined {
  const value = args['lembretes'];
  if (!Array.isArray(value)) {
    return undefined;
  }
  const minutes = value.filter((item): item is number => typeof item === 'number');
  return [...new Set(minutes)].sort((left, right) => left - right);
}

function lembretesTexto(minutes: readonly number[]): string {
  return minutes.length === 0
    ? SEM_LEMBRETES
    : minutes.map((item) => `${item} min antes`).join(', ');
}

function calendarOf(db: CupulaDatabase, userId: string, id: string): CalendarRef | null {
  const row = db
    .select({ id: calendars.id, name: calendars.name, origin: calendars.origin })
    .from(calendars)
    .where(and(scoped(calendars, userId), eq(calendars.id, id)))
    .get();
  return row === undefined
    ? null
    : { id: row.id, name: visibleText(row.name), google: row.origin === 'google' };
}

function calendarText(calendar: CalendarRef): string {
  return `${calendar.name}${calendar.google ? ' (Google)' : ''}`;
}

function eventStateOf(db: CupulaDatabase, userId: string, id: string): EventState | null {
  const row = db
    .select({
      title: events.title,
      calendarId: events.calendarId,
      allDay: events.allDay,
      startAt: events.startAt,
      endAt: events.endAt,
      startDate: events.startDate,
      endDate: events.endDate,
      timeZone: events.timeZone,
      location: events.location,
      description: events.description,
      rrule: events.rrule,
      reminderMinutes: events.reminderMinutes,
    })
    .from(events)
    .where(and(scoped(events, userId), eq(events.id, id)))
    .get();
  if (row === undefined) {
    return null;
  }
  return {
    ...row,
    title: visibleText(row.title),
    location: row.location === null ? null : visibleText(row.location),
    description: row.description === null ? null : visibleText(row.description),
    rrule: row.rrule === null ? null : visibleText(row.rrule),
  };
}

function optionalTextOr(value: string | null | undefined, fallback: string | null): string | null {
  return value === null || value === undefined ? fallback : visibleText(value);
}

function textOr(value: string | null | undefined, fallback: string): string {
  return value === null || value === undefined ? fallback : visibleText(value);
}

function occurrenceStateOf(
  db: CupulaDatabase,
  userId: string,
  id: string,
  series: EventState,
  occurrence: number,
): EventState {
  const existing = findLiveException(db, userId, id, occurrence);
  const live = existing === undefined || existing.kind === 'cancelled' ? undefined : existing;
  const base = {
    startAt: occurrence,
    endAt: occurrence + (series.endAt - series.startAt),
    recurrenceAt: occurrence,
    allDay: series.allDay,
  };
  const timed =
    live === undefined ? base : (applyExceptionRow(base, live, series.timeZone) ?? base);
  const zone = live?.timeZone ?? series.timeZone;
  return {
    title: textOr(live?.title, series.title),
    calendarId: series.calendarId,
    allDay: timed.allDay,
    startAt: timed.startAt,
    endAt: timed.endAt,
    startDate: timed.allDay ? (live?.startDate ?? formatDay(timed.startAt, zone)) : null,
    endDate: timed.allDay ? (live?.endDate ?? formatDay(timed.endAt - 1, zone)) : null,
    timeZone: zone,
    location: optionalTextOr(live?.location, series.location),
    description: optionalTextOr(live?.description, series.description),
    rrule: null,
    reminderMinutes: series.reminderMinutes,
  };
}

function resultingValues(state: EventState, args: JsonObject): Values {
  const timeZone = textArg(args, 'fuso') ?? state.timeZone;
  const allDay = booleanArg(args, 'diaInteiro') ?? state.allDay;
  const repeat =
    args['recorrencia'] === null ? null : (textArg(args, 'recorrencia') ?? state.rrule);
  const requested = reminderArg(args);
  const reminders = requested ?? state.reminderMinutes ?? [];
  const location = textArg(args, 'local') ?? state.location ?? '';
  const description = textArg(args, 'descricao') ?? state.description ?? '';
  const values: Values = {
    titulo: textArg(args, 'titulo') ?? state.title,
    inicio: allDay
      ? dayLabel(
          textArg(args, 'diaInicio') ?? state.startDate ?? formatDay(state.startAt, timeZone),
        )
      : dateTimeLabel(numberArg(args, 'inicio') ?? state.startAt, timeZone),
    fim: allDay
      ? dayLabel(textArg(args, 'diaFim') ?? state.endDate ?? formatDay(state.endAt - 1, timeZone))
      : dateTimeLabel(numberArg(args, 'fim') ?? state.endAt, timeZone),
    diaInteiro: allDay ? 'Sim' : 'Não',
    fuso: timeZone,
  };
  if (location !== '') {
    values.local = location;
  }
  if (description !== '') {
    values.descricao = description;
  }
  if (repeat === null) {
    if (state.rrule !== null) {
      values.repeticao = 'Sem repetição';
    }
  } else {
    values.repeticao = repeat;
  }
  if (reminders.length > 0) {
    values.lembretes = lembretesTexto(reminders);
  } else if ((state.reminderMinutes ?? []).length > 0) {
    values.lembretes = SEM_LEMBRETES;
  }
  return values;
}

function requestedValues(args: JsonObject, timeZone: string): Values {
  const values: Values = { fuso: timeZone };
  const title = textArg(args, 'titulo');
  const startAt = numberArg(args, 'inicio');
  const startDay = textArg(args, 'diaInicio');
  const endAt = numberArg(args, 'fim');
  const endDay = textArg(args, 'diaFim');
  const location = textArg(args, 'local');
  const description = textArg(args, 'descricao');
  const reminders = reminderArg(args);
  if (title !== undefined) {
    values.titulo = title;
  }
  if (startAt !== undefined) {
    values.inicio = dateTimeLabel(startAt, timeZone);
  } else if (startDay !== undefined) {
    values.inicio = dayLabel(startDay);
  }
  if (endAt !== undefined) {
    values.fim = dateTimeLabel(endAt, timeZone);
  } else if (endDay !== undefined) {
    values.fim = dayLabel(endDay);
  }
  if (booleanArg(args, 'diaInteiro') === true) {
    values.diaInteiro = 'Sim';
  }
  if (location !== undefined) {
    values.local = location;
  }
  if (description !== undefined) {
    values.descricao = description;
  }
  const repeat = args['recorrencia'] === null ? undefined : textArg(args, 'recorrencia');
  if (repeat !== undefined) {
    values.repeticao = repeat;
  }
  if (reminders !== undefined) {
    values.lembretes = lembretesTexto(reminders);
  }
  return values;
}

function assemble(
  values: Values,
  base: Values | null,
  calendar: PreviewField | undefined,
  occurrence: PreviewField | undefined,
): PreviewField[] {
  const fields: PreviewField[] = [];
  const push = (key: ValueKey, value: string | undefined): void => {
    if (value === undefined) {
      return;
    }
    fields.push(base === null ? { key, value } : { key, value, changed: base[key] !== value });
  };
  push('titulo', values.titulo);
  if (calendar !== undefined) {
    fields.push(calendar);
  }
  if (occurrence !== undefined) {
    fields.push(occurrence);
  }
  for (const key of VALUE_ORDER.slice(1)) {
    push(key, values[key]);
  }
  return fields;
}

function timeZoneOf(db: CupulaDatabase, userId: string, args: JsonObject): string {
  return textArg(args, 'fuso') ?? userTimeZone(db, userId);
}

function occurrenceFieldOf(
  occurrence: number | undefined,
  timeZone: string,
  allDay: boolean,
): PreviewField | undefined {
  if (occurrence === undefined) {
    return undefined;
  }
  return {
    key: 'ocorrencia',
    value: allDay ? dayLabel(formatDay(occurrence, timeZone)) : dateTimeLabel(occurrence, timeZone),
  };
}

export function approvalPreview(
  db: CupulaDatabase,
  userId: string,
  tool: string,
  args: JsonObject,
): McpApprovalPreview | undefined {
  if (tool !== 'criar_evento' && tool !== 'editar_evento') {
    return undefined;
  }
  const occurrence = numberArg(args, 'ocorrencia');
  const targetId = textArg(args, 'calendarioId');
  const target = targetId === undefined ? null : calendarOf(db, userId, targetId);
  const targetField = (): PreviewField | undefined =>
    target === null ? undefined : { key: 'calendario', value: calendarText(target) };

  if (tool === 'criar_evento') {
    const timeZone = timeZoneOf(db, userId, args);
    return {
      fields: assemble(
        requestedValues(args, timeZone),
        null,
        targetField(),
        occurrenceFieldOf(occurrence, timeZone, false),
      ),
    };
  }

  const eventId = textArg(args, 'id');
  const found = eventId === undefined ? null : eventStateOf(db, userId, eventId);
  if (eventId === undefined || found === null) {
    const timeZone = timeZoneOf(db, userId, args);
    return {
      fields: assemble(
        requestedValues(args, timeZone),
        null,
        targetField(),
        occurrenceFieldOf(occurrence, timeZone, false),
      ),
    };
  }

  const state =
    occurrence === undefined || found.rrule === null
      ? found
      : occurrenceStateOf(db, userId, eventId, found, occurrence);
  const timeZone = textArg(args, 'fuso') ?? state.timeZone;
  const source = calendarOf(db, userId, state.calendarId);
  const destination = target ?? source;
  let calendarField: PreviewField | undefined;
  if (destination !== null) {
    const same = source !== null && source.id === destination.id;
    const value =
      source === null || same
        ? calendarText(destination)
        : `${calendarText(source)} → ${calendarText(destination)}`;
    calendarField = { key: 'calendario', value, changed: !same };
  }
  return {
    fields: assemble(
      resultingValues(state, args),
      resultingValues(state, {}),
      calendarField,
      occurrenceFieldOf(occurrence, timeZone, state.allDay),
    ),
  };
}
