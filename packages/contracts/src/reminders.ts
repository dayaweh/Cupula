import { z } from 'zod';
import {
  blockIdSchema,
  cursorSchema,
  entityTypeSchema,
  idSchema,
  LIMITS,
  pageLimitSchema,
  pageSchema,
  singleLineText,
  timestampSchema,
} from './common.ts';
import { rruleInputSchema } from './events.ts';

export const REMINDER_STATUSES = ['pending', 'fired', 'done', 'dismissed'] as const;
export const reminderStatusSchema = z.enum(REMINDER_STATUSES);
export type ReminderStatus = z.infer<typeof reminderStatusSchema>;

/**
 * Origem do lembrete na tela da fase 0 (5.5): avulso, de bloco de nota ou de item da
 * agenda. É um filtro derivado de `entityType`, não uma coluna. `finance` entrou na fase 5
 * para o aviso antes do vencimento de conta, recorrência e fatura (I2).
 */
export const REMINDER_SOURCES = [
  'standalone',
  'page',
  'event',
  'task',
  'routine',
  'habit',
  'finance',
  'project',
] as const;
export const reminderSourceSchema = z.enum(REMINDER_SOURCES);
export type ReminderSource = z.infer<typeof reminderSourceSchema>;

const titleSchema = singleLineText(LIMITS.title);

function sameEntityPair(value: { entityType?: unknown; entityId?: unknown }): boolean {
  return (
    (value.entityType === undefined || value.entityType === null) ===
    (value.entityId === undefined || value.entityId === null)
  );
}

const STATUS_LIST_PATTERN = new RegExp(
  `^(${REMINDER_STATUSES.join('|')})(,(${REMINDER_STATUSES.join('|')}))*$`,
);

/**
 * `GET /reminders`: paginado por cursor na ordem do vencimento (`limit` padrão 50, teto 100).
 * `status` aceita um estado ou vários separados por vírgula (`pending,fired`). `blockId`
 * filtra os lembretes presos a um bloco de nota (seção 2.11); `source` é a conveniência
 * `standalone`/`page`/`event`/`task`/`routine` da fase 2 e `habit` da fase 4 (5.5).
 */
export const reminderListQuerySchema = z.strictObject({
  status: z.string().max(64).regex(STATUS_LIST_PATTERN, 'Estado de lembrete inválido.').optional(),
  entityType: entityTypeSchema.optional(),
  entityId: idSchema.optional(),
  blockId: blockIdSchema.optional(),
  source: reminderSourceSchema.optional(),
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
});
export type ReminderListQuery = z.infer<typeof reminderListQuerySchema>;

export const reminderCreateInputSchema = z
  .strictObject({
    title: titleSchema,
    dueAt: timestampSchema,
    /** Regra de 6.1: lista fechada de partes, `COUNT` ≤ 500 e sem prefixo `RRULE:`. */
    rrule: rruleInputSchema.nullable().optional(),
    entityType: entityTypeSchema.nullable().optional(),
    entityId: idSchema.nullable().optional(),
    /** Bloco da nota ao qual o lembrete está preso; só vale para `entityType: 'page'`. */
    blockId: blockIdSchema.nullable().optional(),
  })
  .refine(sameEntityPair, 'Informe entityType e entityId juntos.')
  .refine(
    (value) => value.blockId === undefined || value.blockId === null || value.entityType === 'page',
    'blockId só vale para lembrete de página.',
  );
export type ReminderCreateInput = z.infer<typeof reminderCreateInputSchema>;

export const reminderUpdateInputSchema = z
  .strictObject({
    title: titleSchema.optional(),
    dueAt: timestampSchema.optional(),
    rrule: rruleInputSchema.nullable().optional(),
    status: reminderStatusSchema.optional(),
    snoozedUntil: timestampSchema.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Informe ao menos um campo.');
export type ReminderUpdateInput = z.infer<typeof reminderUpdateInputSchema>;

export const reminderSchema = z.object({
  id: idSchema,
  title: z.string(),
  dueAt: timestampSchema,
  rrule: z.string().nullable(),
  status: reminderStatusSchema,
  snoozedUntil: timestampSchema.nullable(),
  entityType: z.string().nullable(),
  entityId: z.string().nullable(),
  /** Opcional para que as respostas da fase 0 (sem a coluna preenchida) continuem válidas. */
  blockId: blockIdSchema.nullable().optional(),
  /** Ocorrência do item que gerou o lembrete (2.11); nulo em lembrete avulso antigo. */
  occurrenceAt: timestampSchema.nullable().optional(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type Reminder = z.infer<typeof reminderSchema>;

export const reminderListSchema = pageSchema(reminderSchema);
export type ReminderList = z.infer<typeof reminderListSchema>;

export function isReminderStatus(value: string): value is ReminderStatus {
  return (REMINDER_STATUSES as readonly string[]).includes(value);
}
