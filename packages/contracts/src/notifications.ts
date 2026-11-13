import { z } from 'zod';
import { cursorSchema, idSchema, pageLimitSchema, pageSchema, timestampSchema } from './common.ts';

// Query string chega como texto; chamada direta pode mandar booleano.
const booleanQuerySchema = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .transform((value) => value === true || value === 'true' || value === '1');

export const notificationListQuerySchema = z.strictObject({
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
  unreadOnly: booleanQuerySchema.default(false),
});
export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;

export const notificationSchema = z.object({
  id: idSchema,
  reminderId: idSchema.nullable(),
  title: z.string(),
  body: z.string().nullable(),
  link: z.string().nullable(),
  readAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
});
export type Notification = z.infer<typeof notificationSchema>;

export const notificationPageSchema = pageSchema(notificationSchema);
export type NotificationPage = z.infer<typeof notificationPageSchema>;
