import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { baseColumns } from './base.ts';
import { notDeletedSql } from './columns.ts';
import type { JsonValue } from './columns.ts';

export const sessions = sqliteTable(
  'sessions',
  {
    ...baseColumns(),
    tokenHash: text('token_hash').notNull(),
    expiresAt: integer('expires_at').notNull(),
    lastSeenAt: integer('last_seen_at').notNull(),
    lockedAt: integer('locked_at'),
    userAgent: text('user_agent'),
  },
  (t) => [
    uniqueIndex('sessions_token_hash_uq').on(t.tokenHash).where(notDeletedSql),
    index('sessions_user_idx').on(t.userId),
    index('sessions_expires_at_idx').on(t.expiresAt),
  ],
);

export const settings = sqliteTable(
  'settings',
  {
    ...baseColumns(),
    key: text('key').notNull(),
    valueJson: text('value_json', { mode: 'json' }).$type<JsonValue>().notNull(),
  },
  // O índice único começa por `user_id` e também atende às consultas por usuário.
  (t) => [uniqueIndex('settings_user_key_uq').on(t.userId, t.key).where(notDeletedSql)],
);

export type Session = typeof sessions.$inferSelect;
export type NewSession = typeof sessions.$inferInsert;
export type Setting = typeof settings.$inferSelect;
export type NewSetting = typeof settings.$inferInsert;
