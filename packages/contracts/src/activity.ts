import { z } from 'zod';
import {
  cursorSchema,
  entityTypeSchema,
  idSchema,
  pageLimitSchema,
  pageSchema,
  timestampSchema,
} from './common.ts';

export const ACTOR_TYPES = ['user', 'agent', 'mcp', 'system', 'sync'] as const;
export const ACTIVITY_ACTIONS = ['create', 'update', 'delete', 'restore', 'custom'] as const;

export const actorTypeSchema = z.enum(ACTOR_TYPES);
export const activityActionSchema = z.enum(ACTIVITY_ACTIONS);

export const activityListQuerySchema = z.strictObject({
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
  entityType: entityTypeSchema.optional(),
  entityId: idSchema.optional(),
});
export type ActivityListQuery = z.infer<typeof activityListQuerySchema>;

const snapshotSchema = z.record(z.string(), z.unknown()).nullable();

export const activityEntrySchema = z.object({
  id: idSchema,
  actorType: actorTypeSchema,
  actorId: z.string().nullable(),
  action: activityActionSchema,
  entityType: z.string(),
  entityId: z.string(),
  summary: z.string(),
  before: snapshotSchema,
  after: snapshotSchema,
  requestId: z.string().nullable(),
  undoneAt: timestampSchema.nullable(),
  undoOfId: idSchema.nullable(),
  /** Se `POST /activity/:id/undo` pode ser chamado para esta entrada. */
  undoable: z.boolean(),
  createdAt: timestampSchema,
});
export type ActivityEntry = z.infer<typeof activityEntrySchema>;

export const activityPageSchema = pageSchema(activityEntrySchema);
export type ActivityPage = z.infer<typeof activityPageSchema>;
