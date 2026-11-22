import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { coreColumns } from './columns.ts';

const { id, ...timestamps } = coreColumns();

export const searchDocs = sqliteTable(
  'search_docs',
  {
    id,
    userId: text('user_id').notNull(),
    ...timestamps,
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    ftsRowid: integer('fts_rowid').notNull(),
  },
  (t) => [uniqueIndex('search_docs_entity_uq').on(t.userId, t.entityType, t.entityId)],
);

export type SearchDocRow = typeof searchDocs.$inferSelect;
