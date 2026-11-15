import { z } from 'zod';
import { agendaOriginSchema } from './calendar.ts';
import {
  cursorSchema,
  daySchema,
  idSchema,
  LIMITS,
  pageLimitSchema,
  pageSchema,
  timestampSchema,
  timeZoneSchema,
} from './common.ts';

/**
 * Eventos e séries (contrato da fase 2, seções 2.1, 2.2, 2.10, 5.2, 6.1 e 6.3).
 *
 * A entrada nunca leva a forma canônica: o schema confere a forma e a lista fechada de
 * partes de 6.1 e o serviço grava `rrule.toString()` canônico. A comparação de regras
 * fica trivial e o caminho de leitura nunca interpreta texto do usuário (6.1).
 */

const DAY_MS = 24 * 60 * 60 * 1_000;

// ---------------------------------------------------------------------------------------
// Regra de repetição (6.1)
// ---------------------------------------------------------------------------------------

const RRULE_PRINTABLE_ASCII = /^[\x20-\x7e]+$/;
const RRULE_ALLOWED_CHARACTERS = /^[A-Z0-9=;:,\-]+$/;
const RRULE_PART_NAME = /^([A-Z]+)=(.+)$/;
const RRULE_UNTIL = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/;
const RRULE_BYDAY_ITEM = /^(-?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$/;

const RRULE_PARTS: ReadonlySet<string> = new Set([
  'FREQ',
  'INTERVAL',
  'COUNT',
  'UNTIL',
  'BYDAY',
  'BYMONTHDAY',
  'BYMONTH',
  'BYSETPOS',
  'WKST',
]);

export const RRULE_FREQUENCIES = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const;
const RRULE_FREQUENCIES_SET: ReadonlySet<string> = new Set(RRULE_FREQUENCIES);
const WEEKDAY_NAMES: ReadonlySet<string> = new Set(['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']);

function parseRuleInteger(value: string): number | null {
  if (!/^-?\d{1,6}$/.test(value)) {
    return null;
  }
  return Number(value);
}

function parseRuleUntil(value: string): number | null {
  const match = RRULE_UNTIL.exec(value);
  if (match === null) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (year < 1000 || month < 1 || month > 12 || date < 1 || date > 31) {
    return null;
  }
  if (hour > 23 || minute > 59 || second > 59) {
    return null;
  }
  const instant = Date.UTC(year, month - 1, date, hour, minute, second);
  const check = new Date(instant);
  const real =
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === date &&
    check.getUTCHours() === hour &&
    check.getUTCMinutes() === minute &&
    check.getUTCSeconds() === second;
  return real ? instant : null;
}

/** Mesma janela de `UNTIL` do módulo de recorrência: hoje − 5 anos a hoje + 50 anos. */
function shiftYears(instant: number, years: number): number {
  const date = new Date(instant);
  date.setUTCFullYear(date.getUTCFullYear() + years);
  return date.getTime();
}

function withinUntilWindow(instant: number): boolean {
  const now = Date.now();
  return instant >= shiftYears(now, -5) && instant <= shiftYears(now, 50);
}

function inRange(value: number, min: number, max: number, allowZero: boolean): boolean {
  return value >= min && value <= max && (allowZero || value !== 0);
}

function validNumberList(
  value: string,
  maxItems: number,
  min: number,
  max: number,
  allowZero: boolean,
): boolean {
  const items = value.split(',');
  if (items.length === 0 || items.length > maxItems) {
    return false;
  }
  const seen = new Set<number>();
  for (const item of items) {
    const number = parseRuleInteger(item);
    if (number === null || !inRange(number, min, max, allowZero) || seen.has(number)) {
      return false;
    }
    seen.add(number);
  }
  return true;
}

function validByDay(value: string): boolean {
  const items = value.split(',');
  if (items.length === 0 || items.length > 7) {
    return false;
  }
  const seen = new Set<string>();
  for (const item of items) {
    const match = RRULE_BYDAY_ITEM.exec(item);
    if (match === null) {
      return false;
    }
    const ordinal = match[1];
    if (ordinal !== undefined) {
      const number = parseRuleInteger(ordinal);
      if (number === null || number === 0 || Math.abs(number) > 53) {
        return false;
      }
    }
    if (seen.has(item)) {
      return false;
    }
    seen.add(item);
  }
  return true;
}

/**
 * Forma e lista fechada de partes da regra (6.1). Não interpreta datas de `UNTIL`
 * contra "hoje" — essa janela (hoje − 5 anos a hoje + 50 anos) depende do relógio do
 * servidor e fica no módulo de recorrência do domínio, junto da forma canônica.
 *
 * A forma canônica do A1 (`parseAndCanonicalize`) não tem o prefixo `RRULE:`; por isso
 * a entrada aqui também não aceita o prefixo.
 */
export function isValidRrule(input: string): boolean {
  if (input.length === 0 || input.length > LIMITS.rrule) {
    return false;
  }
  if (!RRULE_PRINTABLE_ASCII.test(input) || !RRULE_ALLOWED_CHARACTERS.test(input)) {
    return false;
  }

  let hasFrequency = false;
  let hasCount = false;
  let hasUntil = false;
  const seen = new Set<string>();

  for (const segment of input.split(';')) {
    const match = RRULE_PART_NAME.exec(segment);
    if (match === null) {
      return false;
    }
    const key = match[1];
    const value = match[2];
    if (key === undefined || value === undefined || !RRULE_PARTS.has(key) || seen.has(key)) {
      return false;
    }
    seen.add(key);

    switch (key) {
      case 'FREQ': {
        if (!RRULE_FREQUENCIES_SET.has(value)) {
          return false;
        }
        hasFrequency = true;
        break;
      }
      case 'INTERVAL': {
        const interval = parseRuleInteger(value);
        if (interval === null || !inRange(interval, 1, 366, true)) {
          return false;
        }
        break;
      }
      case 'COUNT': {
        const count = parseRuleInteger(value);
        if (count === null || !inRange(count, 1, LIMITS.rruleCount, true)) {
          return false;
        }
        hasCount = true;
        break;
      }
      case 'UNTIL': {
        const until = parseRuleUntil(value);
        if (until === null || !withinUntilWindow(until)) {
          return false;
        }
        hasUntil = true;
        break;
      }
      case 'BYDAY': {
        if (!validByDay(value)) {
          return false;
        }
        break;
      }
      case 'BYMONTHDAY': {
        if (!validNumberList(value, 31, -31, 31, false)) {
          return false;
        }
        break;
      }
      case 'BYMONTH': {
        if (!validNumberList(value, 12, 1, 12, false)) {
          return false;
        }
        break;
      }
      case 'BYSETPOS': {
        if (!validNumberList(value, 5, -366, 366, false)) {
          return false;
        }
        break;
      }
      case 'WKST': {
        if (!WEEKDAY_NAMES.has(value)) {
          return false;
        }
        break;
      }
      default: {
        return false;
      }
    }
  }

  // `COUNT` e `UNTIL` juntos são ambíguos e recusados (6.1).
  return hasFrequency && !(hasCount && hasUntil);
}

/**
 * Regra de repetição na escrita (`POST /events`, `POST /tasks` e `POST /reminders`).
 * A mensagem é genérica e não ecoa o texto recebido.
 */
export const rruleInputSchema = z
  .string()
  .min(1)
  .max(LIMITS.rrule)
  .refine(isValidRrule, 'Regra de recorrência inválida.');

// ---------------------------------------------------------------------------------------
// Link do evento (6.3)
// ---------------------------------------------------------------------------------------

const LINK_SCHEME = /^https?:\/\//i;
const LINK_FORBIDDEN_CHARACTER = /\s|[\u0000-\u001f\u007f]/;

/**
 * Normaliza e valida o link de um evento (6.3). Aceita só `http:` e `https:` com `//`
 * explícito, sem usuário/senha na URL, sem espaço e sem caractere de controle.
 * Devolve o link aparado ou `null` quando recusa — nunca lança e nunca ecoa o valor.
 */
export function safeEventLink(value: string): string | null {
  if (value.length > LIMITS.eventLink) {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > LIMITS.eventLink) {
    return null;
  }
  if (LINK_FORBIDDEN_CHARACTER.test(trimmed) || !LINK_SCHEME.test(trimmed)) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return null;
  }
  if (parsed.hostname === '') {
    return null;
  }
  return trimmed;
}

const linkUrlSchema = z
  .string()
  .trim()
  .max(LIMITS.eventLink)
  .refine((value) => safeEventLink(value) !== null, 'Link inválido: use http ou https.');

// ---------------------------------------------------------------------------------------
// Campos comuns de evento
// ---------------------------------------------------------------------------------------

export const EVENT_STATUSES = ['confirmed', 'tentative', 'cancelled'] as const;
export const eventStatusSchema = z.enum(EVENT_STATUSES);
export type EventStatus = z.infer<typeof eventStatusSchema>;

export const EVENT_SCOPES = ['this', 'following', 'all'] as const;
export const eventScopeSchema = z.enum(EVENT_SCOPES);
export type EventScope = z.infer<typeof eventScopeSchema>;

const revisionSchema = z.int().min(1);

const eventTitleSchema = z
  .string()
  .trim()
  .max(LIMITS.eventTitle)
  .refine((value) => !/\p{Cc}/u.test(value), 'Caracteres de controle não são aceitos.');

/** Descrição aceita quebras de linha e tabulação; recusa o resto dos controles. */
const eventDescriptionSchema = z
  .string()
  .max(LIMITS.eventDescription)
  .refine(
    (value) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value),
    'Caracteres de controle não são aceitos.',
  );

const eventLocationSchema = z
  .string()
  .trim()
  .max(LIMITS.eventLocation)
  .refine((value) => !/\p{Cc}/u.test(value), 'Caracteres de controle não são aceitos.');

/**
 * Offsets de lembrete do evento (2.11): até três inteiros de 0 a 10 080. O serviço
 * ordena e remove repetição; por isso o schema recusa repetido, mas não exige ordem.
 */
const reminderMinutesListSchema = z
  .array(z.int().min(0).max(LIMITS.eventReminderMinutes))
  .max(LIMITS.eventReminders)
  .refine(
    (list) => new Set(list).size === list.length,
    'Lembretes repetidos: informe cada offset uma vez.',
  );

const travelMinutesSchema = z.int().min(0).max(LIMITS.eventTravelMinutes).nullable();

function daysBetweenDays(startDate: string, endDate: string): number {
  const start = Date.parse(`${startDate}T00:00:00.000Z`);
  const end = Date.parse(`${endDate}T00:00:00.000Z`);
  return Math.round((end - start) / DAY_MS);
}

/** Mensagens de coerência de dia inteiro × com horário (2.2), usadas na escrita. */
function allDayIssues(value: {
  allDay?: boolean | undefined;
  startAt?: number | undefined;
  endAt?: number | undefined;
  startDate?: string | undefined;
  endDate?: string | undefined;
}): string[] {
  const issues: string[] = [];

  if (value.allDay === true) {
    if (value.startAt !== undefined || value.endAt !== undefined) {
      issues.push('Evento de dia inteiro usa datas, não instantes.');
    }
    if (value.startDate === undefined || value.endDate === undefined) {
      issues.push('Evento de dia inteiro exige startDate e endDate.');
    }
  } else if (value.allDay === false) {
    if (value.startDate !== undefined || value.endDate !== undefined) {
      issues.push('Evento com horário usa instantes, não datas.');
    }
    if (value.startAt === undefined || value.endAt === undefined) {
      issues.push('Evento com horário exige startAt e endAt.');
    }
  } else if (
    (value.startAt === undefined) !== (value.endAt === undefined) ||
    (value.startDate === undefined) !== (value.endDate === undefined)
  ) {
    issues.push('Informe início e fim juntos.');
  }

  if (value.startAt !== undefined && value.endAt !== undefined) {
    if (value.endAt <= value.startAt) {
      issues.push('O fim precisa ser depois do início.');
    } else if (value.endAt - value.startAt > LIMITS.eventDurationDays * DAY_MS) {
      issues.push('A duração do evento passa de 365 dias.');
    }
  }
  if (value.startDate !== undefined && value.endDate !== undefined) {
    const span = daysBetweenDays(value.startDate, value.endDate);
    if (span < 0) {
      issues.push('O fim precisa ser no mesmo dia do início ou depois.');
    } else if (span + 1 > LIMITS.eventDurationDays) {
      issues.push('A duração do evento passa de 365 dias.');
    }
  }
  return issues;
}

// ---------------------------------------------------------------------------------------
// Respostas
// ---------------------------------------------------------------------------------------

/** Ocorrência alterada ou cancelada de uma série (2.1). */
export const eventExceptionSchema = z.object({
  id: idSchema,
  eventId: idSchema,
  recurrenceAt: timestampSchema,
  kind: z.enum(['override', 'cancelled']),
  startAt: timestampSchema.nullable(),
  endAt: timestampSchema.nullable(),
  allDay: z.boolean().nullable(),
  startDate: daySchema.nullable(),
  endDate: daySchema.nullable(),
  title: z.string().nullable(),
  description: z.string().nullable(),
  location: z.string().nullable(),
  linkUrl: z.string().nullable(),
  timeZone: z.string().nullable(),
  travelMinutes: z.int().nullable(),
  status: eventStatusSchema.nullable(),
});
export type EventException = z.infer<typeof eventExceptionSchema>;

/** Evento como a lista devolve: a série, sem descrição nem exceções. */
export const eventSummarySchema = z.object({
  id: idSchema,
  calendarId: idSchema,
  title: z.string(),
  allDay: z.boolean(),
  startAt: timestampSchema,
  endAt: timestampSchema,
  startDate: daySchema.nullable(),
  endDate: daySchema.nullable(),
  timeZone: z.string(),
  /** Nulo em evento único; a lista mostra que a série se repete. */
  rrule: z.string().nullable(),
  status: eventStatusSchema,
  revision: z.int(),
  origin: agendaOriginSchema,
  pageId: idSchema.nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type EventSummary = z.infer<typeof eventSummarySchema>;

/** `GET /events/:id`: a série mais as exceções da janela pedida. */
export const eventDetailSchema = eventSummarySchema.extend({
  description: z.string().nullable(),
  location: z.string().nullable(),
  linkUrl: z.string().nullable(),
  travelMinutes: z.int().nullable(),
  reminderMinutes: z.array(z.int()).max(LIMITS.eventReminders).nullable(),
  exceptions: z.array(eventExceptionSchema).max(LIMITS.eventExceptions),
});
export type EventDetail = z.infer<typeof eventDetailSchema>;

export const eventListSchema = pageSchema(eventSummarySchema);
export type EventList = z.infer<typeof eventListSchema>;

/** Resultado de toda escrita em evento (2.8 e 2.10). */
export const eventWriteResultSchema = z.object({
  eventId: idSchema,
  revision: z.int().min(1),
  /** Preenchido só em `scope=following`; o front recarrega as duas séries. */
  split: z
    .object({
      oldEventId: idSchema,
      newEventId: idSchema,
    })
    .nullable(),
});
export type EventWriteResult = z.infer<typeof eventWriteResultSchema>;

// ---------------------------------------------------------------------------------------
// Entradas
// ---------------------------------------------------------------------------------------

export const eventCreateInputSchema = z
  .strictObject({
    calendarId: idSchema,
    title: eventTitleSchema,
    description: eventDescriptionSchema.nullable().optional(),
    location: eventLocationSchema.nullable().optional(),
    linkUrl: linkUrlSchema.nullable().optional(),
    allDay: z.boolean().default(false),
    startAt: timestampSchema.optional(),
    endAt: timestampSchema.optional(),
    startDate: daySchema.optional(),
    endDate: daySchema.optional(),
    timeZone: timeZoneSchema,
    travelMinutes: travelMinutesSchema.optional(),
    rrule: rruleInputSchema.nullable().optional(),
    reminderMinutes: reminderMinutesListSchema.nullable().optional(),
    pageId: idSchema.nullable().optional(),
    status: eventStatusSchema.optional(),
  })
  .superRefine((value, ctx) => {
    for (const message of allDayIssues(value)) {
      ctx.addIssue({ code: 'custom', message });
    }
  });
export type EventCreateInput = z.infer<typeof eventCreateInputSchema>;

export const eventUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    scope: eventScopeSchema.optional(),
    /** Instante da ocorrência; obrigatório em `scope=this` e `scope=following`. */
    occurrence: timestampSchema.optional(),
    calendarId: idSchema.optional(),
    title: eventTitleSchema.optional(),
    description: eventDescriptionSchema.nullable().optional(),
    location: eventLocationSchema.nullable().optional(),
    linkUrl: linkUrlSchema.nullable().optional(),
    allDay: z.boolean().optional(),
    startAt: timestampSchema.optional(),
    endAt: timestampSchema.optional(),
    startDate: daySchema.optional(),
    endDate: daySchema.optional(),
    timeZone: timeZoneSchema.optional(),
    travelMinutes: travelMinutesSchema.optional(),
    rrule: rruleInputSchema.nullable().optional(),
    reminderMinutes: reminderMinutesListSchema.nullable().optional(),
    pageId: idSchema.nullable().optional(),
    status: eventStatusSchema.optional(),
  })
  .superRefine((value, ctx) => {
    const fields: Record<string, unknown> = { ...value };
    delete fields.baseRevision;
    delete fields.scope;
    delete fields.occurrence;
    if (Object.keys(fields).length === 0) {
      ctx.addIssue({ code: 'custom', message: 'Informe ao menos um campo.' });
    }
    if ((value.scope === 'this' || value.scope === 'following') && value.occurrence === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'Escopo por ocorrência exige occurrence.',
      });
    }
    for (const message of allDayIssues(value)) {
      ctx.addIssue({ code: 'custom', message });
    }
  });
export type EventUpdateInput = z.infer<typeof eventUpdateInputSchema>;

/** `POST /events/:id/move`: arrastar ou redimensionar na grade (4.3). */
export const eventMoveInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    scope: eventScopeSchema.optional(),
    occurrence: timestampSchema.optional(),
    start: timestampSchema.optional(),
    end: timestampSchema.optional(),
    startDate: daySchema.optional(),
    endDate: daySchema.optional(),
    allDay: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    const hasInstants = value.start !== undefined || value.end !== undefined;
    const hasDates = value.startDate !== undefined || value.endDate !== undefined;
    if (hasInstants === hasDates) {
      ctx.addIssue({ code: 'custom', message: 'Informe start e end ou startDate e endDate.' });
    }
    if ((value.scope === 'this' || value.scope === 'following') && value.occurrence === undefined) {
      ctx.addIssue({ code: 'custom', message: 'Escopo por ocorrência exige occurrence.' });
    }
    for (const message of allDayIssues({
      allDay: value.allDay,
      startAt: value.start,
      endAt: value.end,
      startDate: value.startDate,
      endDate: value.endDate,
    })) {
      ctx.addIssue({ code: 'custom', message });
    }
  });
export type EventMoveInput = z.infer<typeof eventMoveInputSchema>;

/** `DELETE /events/:id`: escopo explícito; `occurrence` obrigatório fora de `all`. */
export const eventScopeQuerySchema = z
  .strictObject({
    scope: eventScopeSchema,
    occurrence: timestampSchema.optional(),
  })
  .refine(
    (value) => value.scope === 'all' || value.occurrence !== undefined,
    'Escopo por ocorrência exige occurrence.',
  );
export type EventScopeQuery = z.infer<typeof eventScopeQuerySchema>;

/** `PUT /events/:id/reminders`: lista vazia remove todos os lembretes. */
export const eventRemindersInputSchema = z.strictObject({
  minutes: reminderMinutesListSchema,
});
export type EventRemindersInput = z.infer<typeof eventRemindersInputSchema>;

/** `PUT /events/:id/page`: liga ou desliga a nota do evento (2.13). */
export const eventLinkPageInputSchema = z.strictObject({
  pageId: idSchema.nullable(),
});
export type EventLinkPageInput = z.infer<typeof eventLinkPageInputSchema>;

/** `POST /events/:id/duplicate`: duplica a ocorrência como evento único (4.3). */
export const eventDuplicateInputSchema = z.strictObject({
  occurrence: timestampSchema,
});
export type EventDuplicateInput = z.infer<typeof eventDuplicateInputSchema>;

/** `GET /events`: faixa por calendário, com cursor. */
export const eventListQuerySchema = z.strictObject({
  from: timestampSchema,
  to: timestampSchema,
  calendarId: idSchema.optional(),
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
});
export type EventListQuery = z.infer<typeof eventListQuerySchema>;
