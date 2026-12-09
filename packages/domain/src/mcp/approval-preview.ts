import { and, eq } from 'drizzle-orm';
import type { McpApprovalPreview, McpApprovalPreviewFieldKey } from '@cupula/contracts';
import { calendars, events, scoped } from '@cupula/db';
import type { CupulaDatabase, JsonObject, JsonValue } from '@cupula/db';
import { formatDay } from '../calendar-time.ts';
import { userTimeZone } from '../services/settings.ts';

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

const previewText = (value: string): string =>
  value.replace(/\r\n?/gu, '\n').replace(/[\p{Cc}\p{Cf}]/gu, (char) => (char === '\n' ? char : ''));

function textArg(args: JsonObject, key: string): string | undefined {
  const value = args[key];
  return typeof value === 'string' ? previewText(value) : undefined;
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
  const value: JsonValue | undefined = args['lembretes'];
  if (!Array.isArray(value)) {
    return undefined;
  }
  const minutes = value.filter((item): item is number => typeof item === 'number');
  return minutes.length === 0 ? undefined : minutes;
}

function calendarOf(db: CupulaDatabase, userId: string, id: string): CalendarRef | null {
  const row = db
    .select({ id: calendars.id, name: calendars.name, origin: calendars.origin })
    .from(calendars)
    .where(and(scoped(calendars, userId), eq(calendars.id, id)))
    .get();
  return row === undefined
    ? null
    : { id: row.id, name: previewText(row.name), google: row.origin === 'google' };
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
  return row === undefined ? null : { ...row, title: previewText(row.title) };
}

function resultingValues(state: EventState, args: JsonObject): Values {
  const timeZone = textArg(args, 'fuso') ?? state.timeZone;
  const allDay = booleanArg(args, 'diaInteiro') ?? state.allDay;
  const repeat =
    args['recorrencia'] === null ? null : (textArg(args, 'recorrencia') ?? state.rrule);
  const reminders = reminderArg(args) ?? state.reminderMinutes ?? [];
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
    values.lembretes = reminders.map((minutes) => `${minutes} min antes`).join(', ');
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
    values.lembretes = reminders.map((minutes) => `${minutes} min antes`).join(', ');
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

export function approvalPreview(
  db: CupulaDatabase,
  userId: string,
  tool: string,
  args: JsonObject,
): McpApprovalPreview | undefined {
  if (tool !== 'criar_evento' && tool !== 'editar_evento') {
    return undefined;
  }
  const timeZone = timeZoneOf(db, userId, args);
  const occurrence = numberArg(args, 'ocorrencia');
  const occurrenceField: PreviewField | undefined =
    occurrence === undefined
      ? undefined
      : { key: 'ocorrencia', value: dateTimeLabel(occurrence, timeZone) };
  const targetId = textArg(args, 'calendarioId');
  const target = targetId === undefined ? null : calendarOf(db, userId, targetId);

  if (tool === 'criar_evento') {
    const calendarField: PreviewField | undefined =
      target === null ? undefined : { key: 'calendario', value: calendarText(target) };
    return {
      fields: assemble(requestedValues(args, timeZone), null, calendarField, occurrenceField),
    };
  }

  const eventId = textArg(args, 'id');
  const state = eventId === undefined ? null : eventStateOf(db, userId, eventId);
  if (state === null) {
    const calendarField: PreviewField | undefined =
      target === null ? undefined : { key: 'calendario', value: calendarText(target) };
    return {
      fields: assemble(requestedValues(args, timeZone), null, calendarField, occurrenceField),
    };
  }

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
      occurrenceField,
    ),
  };
}
