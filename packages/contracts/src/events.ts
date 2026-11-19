import { z } from 'zod';
import { agendaOriginSchema } from './calendar.ts';
import {
  cursorSchema,
  daySchema,
  idSchema,
  LIMITS,
  pageLimitSchema,
  pageSchema,
  timestampQuerySchema,
  timestampSchema,
  timeZoneSchema,
} from './common.ts';
import { defaultRruleGrammarLimits, parseRruleGrammar } from './rrule.ts';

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

/**
 * Forma da regra, sem interpretar contra o relógio do serviço. É só o atalho booleano da
 * gramática compartilhada de `rrule.ts` — a mesma que o domínio usa na escrita, para a rota
 * e o serviço nunca discordarem (REV-2-11).
 *
 * A janela de `UNTIL` (hoje − 5 anos a hoje + 50 anos) é medida aqui contra `Date.now()`;
 * o serviço mede contra o relógio do `ctx`. A gramática é uma só; o instante de referência
 * continua sendo o de cada lado, como manda o contrato.
 */
export function isValidRrule(input: string): boolean {
  return parseRruleGrammar(input, defaultRruleGrammarLimits(Date.now())).ok;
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

/**
 * `GET /events/:id`: a série mais as exceções da janela pedida.
 *
 * Os dois campos do Google são opcionais para a fase 2 não mudar: `externalUpdatedAt` é a
 * data da última alteração remota (7.4, "Espelhado do Google") e `googleRecurringEventId`
 * marca a ocorrência materializada de série espelho (2.8).
 */
export const eventDetailSchema = eventSummarySchema.extend({
  description: z.string().nullable(),
  location: z.string().nullable(),
  linkUrl: z.string().nullable(),
  travelMinutes: z.int().nullable(),
  reminderMinutes: z.array(z.int()).max(LIMITS.eventReminders).nullable(),
  exceptions: z.array(eventExceptionSchema).max(LIMITS.eventExceptions),
  /** `updated` do Google em ms; nulo em evento local (fase 3, 7.4). */
  externalUpdatedAt: timestampSchema.nullable().optional(),
  /** Id da série-mãe quando a linha é instância espelhada (fase 3, 2.8). */
  googleRecurringEventId: z.string().max(320).nullable().optional(),
  /**
   * Bloco de tempo de tarefa (fase 6, 2.7 e 5.4): `taskId` só aparece na saída — a entrada
   * genérica nunca cria o vínculo — e `taskOccurrenceAt` é a ocorrência da tarefa no momento
   * da criação. Opcionais para a resposta da fase 2 continuar válida.
   */
  taskId: idSchema.nullable().optional(),
  taskOccurrenceAt: timestampSchema.nullable().optional(),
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
  /**
   * Entrada do histórico que desfaz esta escrita (2.9 e QA-2-15). A tela usa
   * `POST /activity/:id/undo`, e não uma segunda escrita, para o desfazer de um arrasto
   * remover a exceção criada em vez de gravar outra idêntica à série.
   */
  activityId: idSchema.optional(),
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

/**
 * `DELETE /events/:id`: escopo explícito; `occurrence` obrigatório fora de `all`.
 *
 * As consultas são montadas por uma fábrica que só troca o schema do instante (inteiro no
 * contrato, com coerção na entrada da rota), para a rota não redefinir a query (REV-2-13).
 */
function eventScopeQuery(withTimestamp: z.ZodType<number>) {
  return z
    .strictObject({
      scope: eventScopeSchema,
      occurrence: withTimestamp.optional(),
    })
    .refine(
      (value) => value.scope === 'all' || value.occurrence !== undefined,
      'Escopo por ocorrência exige occurrence.',
    );
}

export const eventScopeQuerySchema = eventScopeQuery(timestampSchema);
export type EventScopeQuery = z.infer<typeof eventScopeQuerySchema>;

/** Entrada de `DELETE /events/:id` na rota: os instantes chegam como texto na query. */
export const eventScopeQueryInputSchema = eventScopeQuery(timestampQuerySchema);
export type EventScopeQueryInput = z.infer<typeof eventScopeQueryInputSchema>;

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
function eventListQuery(withTimestamp: z.ZodType<number>) {
  return z.strictObject({
    from: withTimestamp,
    to: withTimestamp,
    calendarId: idSchema.optional(),
    cursor: cursorSchema.optional(),
    limit: pageLimitSchema,
  });
}

export const eventListQuerySchema = eventListQuery(timestampSchema);
export type EventListQuery = z.infer<typeof eventListQuerySchema>;

/** Entrada de `GET /events` na rota: `from` e `to` chegam como texto na query. */
export const eventListQueryInputSchema = eventListQuery(timestampQuerySchema);
export type EventListQueryInput = z.infer<typeof eventListQueryInputSchema>;

/** `GET /events/:id`: janela opcional e uma ocorrência específica (5.2). */
function eventGetQuery(withTimestamp: z.ZodType<number>) {
  return z.strictObject({
    occurrence: withTimestamp.optional(),
    from: withTimestamp.optional(),
    to: withTimestamp.optional(),
  });
}

export const eventGetQuerySchema = eventGetQuery(timestampSchema);
export type EventGetQuery = z.infer<typeof eventGetQuerySchema>;

/** Entrada de `GET /events/:id` na rota: instantes como texto na query. */
export const eventGetQueryInputSchema = eventGetQuery(timestampQuerySchema);
export type EventGetQueryInput = z.infer<typeof eventGetQueryInputSchema>;
