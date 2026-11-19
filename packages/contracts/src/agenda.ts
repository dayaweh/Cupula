import { z } from 'zod';
import { agendaOriginSchema, calendarPaletteSchema } from './calendar.ts';
import {
  blockIdSchema,
  cursorSchema,
  idSchema,
  LIMITS,
  pageLimitSchema,
  timestampQuerySchema,
  timestampSchema,
} from './common.ts';
import { financeCategoryKindSchema, positiveCentsSchema } from './finance.ts';
import { taskPrioritySchema } from './tasks.ts';

/**
 * Feed da agenda (contrato da fase 2, seções 2.6, 2.7, 5.1 e 6.4).
 *
 * `AgendaOccurrence` é o contrato fechado e estável de toda fonte: o front e todas as
 * visões leem só ele. A janela máxima é de 62 dias por consulta (6.4), conferida tanto
 * pelo schema quanto pelo serviço.
 */

const DAY_MS = 24 * 60 * 60 * 1_000;

export const AGENDA_SOURCE_IDS = [
  'events',
  'tasks',
  'routines',
  'reminders',
  'habits',
  'finance',
  'projects',
] as const;
export const agendaSourceIdSchema = z.enum(AGENDA_SOURCE_IDS);
export type AgendaSourceId = z.infer<typeof agendaSourceIdSchema>;

export const AGENDA_ICONS = [
  'calendar-days',
  'square-check',
  'list-checks',
  'alarm-clock',
  'wallet',
  'folder-kanban',
] as const;
export const agendaIconSchema = z.enum(AGENDA_ICONS);
export type AgendaIconName = z.infer<typeof agendaIconSchema>;

export const AGENDA_KINDS = [
  'event',
  'task',
  'routine',
  'reminder',
  'habit',
  'bill',
  'project',
] as const;
export const agendaKindSchema = z.enum(AGENDA_KINDS);
export type AgendaKind = z.infer<typeof agendaKindSchema>;

/** Tetos do feed (6.4). */
export const AGENDA_LIMITS = Object.freeze({
  /** Janela máxima de uma consulta, em dias e em milissegundos. */
  windowDays: LIMITS.agendaWindowDays,
  windowMs: LIMITS.agendaWindowDays * DAY_MS,
  /** Itens por consulta e por provedor. */
  items: LIMITS.agendaItems,
  itemsPerSource: LIMITS.agendaItemsPerSource,
});

const MAX_AGENDA_SOURCE_IDS = LIMITS.agendaSources;

/**
 * Maior instante aceito como fim de janela do feed (SEG-2-09). Fica um ano abaixo do teto de
 * `Date` para qualquer provedor poder somar dias e semanas ao redor do fim da janela sem
 * estourar o calendário (o `rrule` e `dayStartMs` recusariam com "Data inválida.").
 */
export const AGENDA_MAX_INSTANT = 8_640_000_000_000_000 - 366 * DAY_MS;

/** Resultado da conferência da janela pedida. */
export type AgendaRangeBounds =
  | { readonly ok: true; readonly from: number; readonly to: number }
  | { readonly ok: false; readonly reason: 'invalid' | 'window' | 'horizon' };

/** Mensagem única da janela recusada: schema da rota e serviço dizem a mesma coisa. */
export function agendaRangeErrorMessage(reason: 'invalid' | 'window' | 'horizon'): string {
  switch (reason) {
    case 'window':
      return `A janela do feed passa de ${String(AGENDA_LIMITS.windowDays)} dias.`;
    case 'horizon':
      return 'O fim do feed passa do limite de data aceito.';
    case 'invalid':
      return 'Intervalo do feed inválido.';
  }
}

/**
 * Confere a janela do feed (2.7 e 4.6): inteiros UTC, `from < to`, no máximo 62 dias e fim
 * dentro do calendário aceito. Função pura, usada pelo schema e pelo serviço.
 */
export function agendaRangeBounds(from: number, to: number): AgendaRangeBounds {
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 0 ||
    to < 0 ||
    to <= from ||
    from > 8_640_000_000_000_000
  ) {
    return { ok: false, reason: 'invalid' };
  }
  if (to - from > AGENDA_LIMITS.windowMs) {
    return { ok: false, reason: 'window' };
  }
  if (to > AGENDA_MAX_INSTANT) {
    return { ok: false, reason: 'horizon' };
  }
  return { ok: true, from, to };
}

/** Metadados opcionais por tipo de item; nunca carregam texto do usuário além do link válido. */
export const agendaOccurrenceMetaSchema = z.object({
  status: z.enum(['open', 'done']).optional(),
  priority: taskPrioritySchema.optional(),
  pageId: idSchema.nullable().optional(),
  blockId: blockIdSchema.nullable().optional(),
  eventId: idSchema.optional(),
  taskId: idSchema.optional(),
  routineId: idSchema.optional(),
  calendarId: idSchema.optional(),
  travelMinutes: z.int().optional(),
  checkedSteps: z.int().optional(),
  totalSteps: z.int().optional(),
  /**
   * Item de hábito (fase 4, 2.8): `value` é a soma do dia, `target` a meta atual, `unit` a
   * unidade e `done` o cumprido. Só o provedor de hábitos preenche.
   */
  habitId: idSchema.optional(),
  value: z.number().optional(),
  target: z.number().nullable().optional(),
  unit: z.string().max(LIMITS.unit).nullable().optional(),
  done: z.boolean().optional(),
  /** Só `http`/`https`, já validado na escrita do evento (6.3). */
  link: z.string().nullable().optional(),
  /**
   * Item de finanças (fase 5, I1): de onde vem o vencimento — ocorrência de recorrência,
   * lançamento previsto ou vencimento de fatura. O nome é `billOrigin`, e não `origin`,
   * porque `origin` já significa `local`/`google` desde a fase 3 (5.2) e não pode mudar de
   * sentido. Só o provedor de finanças preenche estes campos.
   */
  billOrigin: z.enum(['recurrence', 'planned', 'statement']).optional(),
  recurrenceId: idSchema.optional(),
  transactionId: idSchema.optional(),
  accountId: idSchema.optional(),
  /** Valor do vencimento, positivo, em centavos (2.1). */
  amountCents: positiveCentsSchema.optional(),
  /** Receita ou despesa do lançamento previsto; não é o `kind` da ocorrência. */
  kind: financeCategoryKindSchema.optional(),
  /**
   * Item de projeto (fase 6, I2): o marcador de prazo/marco leva o projeto, o nome, o marco
   * quando houver e qual dos dois itens é. A tarefa com projeto leva o nome e a paleta do
   * projeto para o chip mostrar a cor certa sem consultar outra fonte.
   */
  projectId: idSchema.optional(),
  projectName: z.string().max(LIMITS.projectName).optional(),
  milestoneId: idSchema.optional(),
  projectItem: z.enum(['deadline', 'milestone']).optional(),
  projectPalette: calendarPaletteSchema.optional(),
  /**
   * Quem manda no registro: `local` ou `google` (fase 3, 5.2). Só o provedor de eventos
   * preenche; o front trata ausente como `local`, então o feed da fase 2 não muda.
   */
  origin: agendaOriginSchema.optional(),
});
export type AgendaOccurrenceMeta = z.infer<typeof agendaOccurrenceMetaSchema>;

/** Ocorrência do feed: o mesmo contrato para evento, tarefa, rotina, lembrete, hábito e conta. */
export const agendaOccurrenceSchema = z.object({
  kind: agendaKindSchema,
  /** Id da entidade (não é id de ocorrência: a chave é `occurrenceAt`). */
  id: idSchema,
  /** Chave estável da ocorrência (2.1). */
  occurrenceAt: timestampSchema,
  title: z.string(),
  start: timestampSchema,
  end: timestampSchema,
  allDay: z.boolean(),
  timeZone: z.string(),
  palette: calendarPaletteSchema,
  icon: agendaIconSchema,
  /** Calendário, quando `kind = 'event'`. */
  sourceId: z.string().nullable(),
  /** Falso quando a origem não tem tela de detalhe. */
  navigable: z.boolean(),
  meta: agendaOccurrenceMetaSchema,
});
export type AgendaOccurrence = z.infer<typeof agendaOccurrenceSchema>;

export const agendaFeedSchema = z.object({
  items: z.array(agendaOccurrenceSchema).max(AGENDA_LIMITS.items),
  /** Verdadeiro quando o serviço cortou itens pelo orçamento ou pela janela cheia. */
  truncated: z.boolean(),
  nextCursor: cursorSchema.nullable(),
});
export type AgendaFeed = z.infer<typeof agendaFeedSchema>;

// Na query string as fontes chegam como `a,b`; em chamada direta, como lista.
const agendaSourcesInputSchema = z
  .union([z.string().max(LIMITS.entityType * MAX_AGENDA_SOURCE_IDS), z.array(z.string())])
  .transform((value) => (typeof value === 'string' ? value.split(',') : value))
  .pipe(z.array(agendaSourceIdSchema).min(1).max(MAX_AGENDA_SOURCE_IDS));

/** `GET /agenda/feed`: intervalo obrigatório, fontes opcionais, cursor. */
function agendaFeedQuery(withTimestamp: z.ZodType<number>) {
  return z
    .strictObject({
      from: withTimestamp,
      to: withTimestamp,
      sources: agendaSourcesInputSchema.optional(),
      cursor: cursorSchema.optional(),
      limit: pageLimitSchema,
    })
    .superRefine((value, ctx) => {
      const bounds = agendaRangeBounds(value.from, value.to);
      if (!bounds.ok) {
        ctx.addIssue({
          code: 'custom',
          path: ['to'],
          message: agendaRangeErrorMessage(bounds.reason),
        });
      }
    });
}

export const agendaFeedQuerySchema = agendaFeedQuery(timestampSchema);
export type AgendaFeedQuery = z.infer<typeof agendaFeedQuerySchema>;

/** Entrada de `GET /agenda/feed` na rota: os instantes chegam como texto na query. */
export const agendaFeedQueryInputSchema = agendaFeedQuery(timestampQuerySchema);
export type AgendaFeedQueryInput = z.infer<typeof agendaFeedQueryInputSchema>;

/** `GET /agenda/sources`: identidade visual de cada fonte (7.4). */
export const agendaSourceSchema = z.object({
  id: agendaSourceIdSchema,
  label: z.string(),
  icon: agendaIconSchema,
  palettes: z.array(calendarPaletteSchema).min(1).max(LIMITS.calendarPalettes),
});
export type AgendaSource = z.infer<typeof agendaSourceSchema>;

export const agendaSourceListSchema = z.object({
  items: z.array(agendaSourceSchema).max(LIMITS.agendaSources),
});
export type AgendaSourceList = z.infer<typeof agendaSourceListSchema>;
