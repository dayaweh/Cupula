import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { baseColumns } from './base.ts';
import { enumCheck } from './columns.ts';
import type { JsonObject } from './columns.ts';

export const ACTOR_TYPES = ['user', 'agent', 'mcp', 'system', 'sync'] as const;
export type ActorType = (typeof ACTOR_TYPES)[number];

export const ACTIVITY_ACTIONS = ['create', 'update', 'delete', 'restore', 'custom'] as const;
export type ActivityAction = (typeof ACTIVITY_ACTIONS)[number];

export const activityLog = sqliteTable(
  'activity_log',
  {
    ...baseColumns(),
    actorType: text('actor_type', { enum: ACTOR_TYPES }).notNull(),
    actorId: text('actor_id'),
    action: text('action', { enum: ACTIVITY_ACTIONS }).notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    summary: text('summary').notNull(),
    beforeJson: text('before_json', { mode: 'json' }).$type<JsonObject>(),
    afterJson: text('after_json', { mode: 'json' }).$type<JsonObject>(),
    requestId: text('request_id'),
    undoneAt: integer('undone_at'),
    undoOfId: text('undo_of_id').references((): AnySQLiteColumn => activityLog.id),
    // Falso para efeitos do sistema (disparo de lembrete pelo agendador): desfazê-los só
    // repetiria o efeito.
    undoable: integer('undoable', { mode: 'boolean' }).notNull().default(true),
  },
  (t) => [
    // Os dois índices começam por `user_id` e também atendem às consultas por usuário.
    index('activity_log_entity_idx').on(t.userId, t.entityType, t.entityId),
    index('activity_log_user_created_idx').on(t.userId, t.createdAt),
    enumCheck('activity_log_actor_type_ck', 'actor_type', ACTOR_TYPES),
    enumCheck('activity_log_action_ck', 'action', ACTIVITY_ACTIONS),
  ],
);

export type ActivityLogEntry = typeof activityLog.$inferSelect;
export type NewActivityLogEntry = typeof activityLog.$inferInsert;
