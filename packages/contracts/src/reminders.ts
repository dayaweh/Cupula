import { z } from 'zod';
import {
  cursorSchema,
  entityTypeSchema,
  idSchema,
  LIMITS,
  pageLimitSchema,
  pageSchema,
  singleLineText,
  timestampSchema,
} from './common.ts';

export const REMINDER_STATUSES = ['pending', 'fired', 'done', 'dismissed'] as const;
export const reminderStatusSchema = z.enum(REMINDER_STATUSES);
export type ReminderStatus = z.infer<typeof reminderStatusSchema>;

const titleSchema = singleLineText(LIMITS.title);
// A regra de recorrência é só guardada na fase 0; a expansão vem depois.
const rruleSchema = z
  .string()
  .min(1)
  .max(LIMITS.rrule)
  .regex(/^[\x20-\x7e]+$/, 'Regra de recorrência inválida.');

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
 * `status` aceita um estado ou vários separados por vírgula (`pending,fired`).
 */
export const reminderListQuerySchema = z.strictObject({
  status: z.string().max(64).regex(STATUS_LIST_PATTERN, 'Estado de lembrete inválido.').optional(),
  entityType: entityTypeSchema.optional(),
  entityId: idSchema.optional(),
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
});
export type ReminderListQuery = z.infer<typeof reminderListQuerySchema>;

export const reminderCreateInputSchema = z
  .strictObject({
    title: titleSchema,
    dueAt: timestampSchema,
    rrule: rruleSchema.nullable().optional(),
    entityType: entityTypeSchema.nullable().optional(),
    entityId: idSchema.nullable().optional(),
  })
  .refine(sameEntityPair, 'Informe entityType e entityId juntos.');
export type ReminderCreateInput = z.infer<typeof reminderCreateInputSchema>;

export const reminderUpdateInputSchema = z
  .strictObject({
    title: titleSchema.optional(),
    dueAt: timestampSchema.optional(),
    rrule: rruleSchema.nullable().optional(),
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
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type Reminder = z.infer<typeof reminderSchema>;

export const reminderListSchema = pageSchema(reminderSchema);
export type ReminderList = z.infer<typeof reminderListSchema>;

export function isReminderStatus(value: string): value is ReminderStatus {
  return (REMINDER_STATUSES as readonly string[]).includes(value);
}
