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
export const ACTIVITY_ENTITY_TYPES = [
  'tag',
  'tagging',
  'life_area',
  'life_area_order',
  'life_area_delete',
  'reminder',
  'link',
  'file',
  'notification',
  'session',
  'settings',
  'backup',
  'export',
  'vault',
  'page',
  'page_move',
  'page_trash',
  'note_template',
  'event',
  'event_series',
  'event_occurrence',
  'event_delete',
  'task',
  'task_move',
  'task_delete',
  'routine',
  'calendar',
  'calendar_order',
  'calendar_account',
  'calendar_account_calendar',
  'calendar_mirror_series',
  'habit',
  'habit_log',
  'habit_order',
  'goal',
  'goal_checkin',
  'goal_milestone',
  'goal_order',
  'goal_convert',
  'life_wheel_month',
  'life_wheel_score',
  'finance_account',
  'finance_account_order',
  'finance_category',
  'finance_category_delete',
  'finance_category_order',
  'finance_transaction',
  'finance_transaction_edit',
  'finance_recurrence',
  'finance_budget',
  'finance_import_batch',
  'finance_import_batch_edit',
  'cupola',
  'cupola_member',
  'project',
  'project_status',
  'project_milestone',
  'project_member_area',
  'project_delete',
  'project_status_delete',
  'project_milestone_delete',
  'project_status_order',
  'project_note',
  'project_area',
  'cupola_delete',
  'cupola_member_remove',
  'person_delete',
  'person_circles',
  'person_contact',
  'person_cadence',
  'person_interaction_delete',
  'person_date_delete',
  'person_photo',
  'circle_delete',
  'person_import',
  'person_import_undo',
  'person_import_batch',
  'travel_trip',
  'travel_trip_delete',
  'travel_itinerary_move',
  'travel_reservation_delete',
  'travel_expense',
  'travel_expense_delete',
  'travel_budget',
  'travel_rate_manual',
  'travel_checklist',
  'travel_checklist_apply',
  'travel_checklist_item_task',
  'travel_photo',
  'travel_cover',
  'travel_place',
  'travel_companion',
] as const;
export type ActivityEntityType = (typeof ACTIVITY_ENTITY_TYPES)[number];

export function isActivityEntityType(value: string): value is ActivityEntityType {
  return (ACTIVITY_ENTITY_TYPES as readonly string[]).includes(value);
}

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
  undoable: z.boolean(),
  createdAt: timestampSchema,
});
export type ActivityEntry = z.infer<typeof activityEntrySchema>;

export const activityPageSchema = pageSchema(activityEntrySchema);
export type ActivityPage = z.infer<typeof activityPageSchema>;
