import { z } from 'zod';
import { entityTypeSchema, idSchema, LIMITS, singleLineText, timestampSchema } from './common.ts';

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

export const reminderListQuerySchema = z.strictObject({
  status: reminderStatusSchema.optional(),
  entityType: entityTypeSchema.optional(),
  entityId: idSchema.optional(),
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

export const reminderListSchema = z.object({ items: z.array(reminderSchema) });
export type ReminderList = z.infer<typeof reminderListSchema>;
