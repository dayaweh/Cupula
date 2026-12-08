import { and, eq } from 'drizzle-orm';
import type { McpApprovalPreview, McpApprovalPreviewFieldKey } from '@cupula/contracts';
import { calendars, events, scoped } from '@cupula/db';
import type { CupulaDatabase, JsonObject, JsonValue } from '@cupula/db';
import { userTimeZone } from '../services/settings.ts';

type PreviewField = McpApprovalPreview['fields'][number];

interface CalendarRef {
  readonly id: string;
  readonly name: string;
  readonly google: boolean;
}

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

function calendarOfEvent(db: CupulaDatabase, userId: string, id: string): string | null {
  const row = db
    .select({ calendarId: events.calendarId })
    .from(events)
    .where(and(scoped(events, userId), eq(events.id, id)))
    .get();
  return row?.calendarId ?? null;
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
  const editing = tool === 'editar_evento';
  const timeZone = textArg(args, 'fuso') ?? userTimeZone(db, userId);
  const fields: PreviewField[] = [];
  const add = (key: McpApprovalPreviewFieldKey, value: string | undefined): void => {
    if (value !== undefined) {
      fields.push({ key, value });
    }
  };

  add('titulo', textArg(args, 'titulo'));

  const targetId = textArg(args, 'calendarioId');
  const target = targetId === undefined ? null : calendarOf(db, userId, targetId);
  if (editing) {
    const eventId = textArg(args, 'id');
    const sourceId = eventId === undefined ? null : calendarOfEvent(db, userId, eventId);
    const source = sourceId === null ? null : calendarOf(db, userId, sourceId);
    if (source !== null && target !== null && source.id !== target.id) {
      add('calendario', `${calendarText(source)} → ${calendarText(target)}`);
    }
  } else if (target !== null) {
    add('calendario', calendarText(target));
  }

  const occurrence = numberArg(args, 'ocorrencia');
  add('ocorrencia', occurrence === undefined ? undefined : dateTimeLabel(occurrence, timeZone));

  const startAt = numberArg(args, 'inicio');
  const startDay = textArg(args, 'diaInicio');
  add(
    'inicio',
    startAt !== undefined
      ? dateTimeLabel(startAt, timeZone)
      : startDay !== undefined
        ? dayLabel(startDay)
        : undefined,
  );
  const endAt = numberArg(args, 'fim');
  const endDay = textArg(args, 'diaFim');
  add(
    'fim',
    endAt !== undefined
      ? dateTimeLabel(endAt, timeZone)
      : endDay !== undefined
        ? dayLabel(endDay)
        : undefined,
  );

  const allDay = booleanArg(args, 'diaInteiro');
  if (allDay !== undefined && (allDay || editing)) {
    add('diaInteiro', allDay ? 'Sim' : 'Não');
  }
  add('fuso', textArg(args, 'fuso'));
  add('local', textArg(args, 'local'));
  add('descricao', textArg(args, 'descricao'));

  if (args['recorrencia'] === null) {
    add('repeticao', editing ? 'Sem repetição' : undefined);
  } else {
    add('repeticao', textArg(args, 'recorrencia'));
  }

  const reminders = reminderArg(args);
  add(
    'lembretes',
    reminders === undefined
      ? undefined
      : reminders.map((minutes) => `${minutes} min antes`).join(', '),
  );

  return { fields };
}
