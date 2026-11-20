import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { baseColumns } from './base.ts';
import { enumCheck, notDeletedSql } from './columns.ts';
import type { JsonObject } from './columns.ts';
import { cupolas } from './cupolas.ts';
import { files } from './relations.ts';

export const PAGE_VERSION_KINDS = ['auto', 'manual', 'pre_restore'] as const;
export type PageVersionKind = (typeof PAGE_VERSION_KINDS)[number];

export const PAGE_VERSION_ACTOR_TYPES = ['user', 'agent', 'mcp', 'system'] as const;
export type PageVersionActorType = (typeof PAGE_VERSION_ACTOR_TYPES)[number];

export const NOTE_DB_FIELD_TYPES = [
  'text',
  'number',
  'date',
  'checkbox',
  'select',
  'url',
  'file',
] as const;
export type NoteDbFieldType = (typeof NOTE_DB_FIELD_TYPES)[number];

export const pages = sqliteTable(
  'pages',
  {
    ...baseColumns(),
    parentId: text('parent_id').references((): AnySQLiteColumn => pages.id),
    title: text('title').notNull(),
    titleKey: text('title_key').notNull(),
    icon: text('icon'),
    coverFileId: text('cover_file_id').references(() => files.id),
    coverColor: text('cover_color'),
    position: integer('position').notNull().default(0),
    isFavorite: integer('is_favorite', { mode: 'boolean' }).notNull().default(false),
    isPinned: integer('is_pinned', { mode: 'boolean' }).notNull().default(false),
    inboxedAt: integer('inboxed_at'),
    contentUpdatedAt: integer('content_updated_at'),
    cupolaId: text('cupola_id').references(() => cupolas.id),
  },
  (t) => [
    index('pages_parent_idx').on(t.userId, t.parentId, t.position).where(notDeletedSql),
    index('pages_title_idx').on(t.userId, t.titleKey).where(notDeletedSql),
    index('pages_favorite_idx')
      .on(t.userId, t.isFavorite)
      .where(sql`"is_favorite" = 1 and "deleted_at" is null`),
    index('pages_inbox_idx')
      .on(t.userId, t.inboxedAt)
      .where(sql`"inboxed_at" is not null and "deleted_at" is null`),
    index('pages_updated_idx').on(t.userId, t.updatedAt).where(notDeletedSql),
    index('pages_content_updated_idx')
      .on(t.userId, t.contentUpdatedAt, t.id)
      .where(sql`"content_updated_at" is not null and "deleted_at" is null`),
    index('pages_cupola_idx')
      .on(t.cupolaId, t.updatedAt)
      .where(sql`"cupola_id" is not null and "deleted_at" is null`),
  ],
);

export const pageContents = sqliteTable(
  'page_contents',
  {
    ...baseColumns(),
    pageId: text('page_id')
      .notNull()
      .references(() => pages.id),
    contentJson: text('content_json', { mode: 'json' }).$type<JsonObject>().notNull(),
    contentText: text('content_text').notNull(),
    contentBytes: integer('content_bytes').notNull(),
    contentHash: text('content_hash').notNull(),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [uniqueIndex('page_contents_page_uq').on(t.userId, t.pageId).where(notDeletedSql)],
);

export const pageVersions = sqliteTable(
  'page_versions',
  {
    ...baseColumns(),
    pageId: text('page_id')
      .notNull()
      .references(() => pages.id),
    title: text('title').notNull(),
    contentJson: text('content_json', { mode: 'json' }).$type<JsonObject>().notNull(),
    dataJson: text('data_json', { mode: 'json' }).$type<JsonObject>(),
    kind: text('kind', { enum: PAGE_VERSION_KINDS }).notNull(),
    label: text('label'),
    actorType: text('actor_type', { enum: PAGE_VERSION_ACTOR_TYPES }).notNull(),
    revision: integer('revision').notNull(),
    size: integer('size').notNull(),
    partial: integer('partial', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [
    index('page_versions_page_idx').on(t.userId, t.pageId, t.createdAt).where(notDeletedSql),
    enumCheck('page_versions_kind_ck', 'kind', PAGE_VERSION_KINDS),
    enumCheck('page_versions_actor_type_ck', 'actor_type', PAGE_VERSION_ACTOR_TYPES),
  ],
);

export const noteDbFields = sqliteTable(
  'note_db_fields',
  {
    ...baseColumns(),
    pageId: text('page_id')
      .notNull()
      .references(() => pages.id),
    blockId: text('block_id').notNull(),
    key: text('key').notNull(),
    label: text('label').notNull(),
    fieldType: text('field_type', { enum: NOTE_DB_FIELD_TYPES }).notNull(),
    optionsJson: text('options_json', { mode: 'json' }).$type<JsonObject>(),
    position: integer('position').notNull().default(0),
  },
  (t) => [
    uniqueIndex('note_db_fields_uq').on(t.userId, t.pageId, t.blockId, t.key).where(notDeletedSql),
    index('note_db_fields_pos_idx')
      .on(t.userId, t.pageId, t.blockId, t.position)
      .where(notDeletedSql),
    enumCheck('note_db_fields_field_type_ck', 'field_type', NOTE_DB_FIELD_TYPES),
    // Chave da coluna: `^[a-z][a-z0-9_]{0,39}$` (GLOB não tem quantificador).
    check(
      'note_db_fields_key_ck',
      sql`"key" glob '[a-z]*' and length("key") <= 40 and "key" not glob '*[^a-z0-9_]*'`,
    ),
  ],
);

export const noteDbRows = sqliteTable(
  'note_db_rows',
  {
    ...baseColumns(),
    pageId: text('page_id')
      .notNull()
      .references(() => pages.id),
    blockId: text('block_id').notNull(),
    valuesJson: text('values_json', { mode: 'json' }).$type<JsonObject>().notNull(),
    position: integer('position').notNull().default(0),
  },
  (t) => [
    index('note_db_rows_pos_idx')
      .on(t.userId, t.pageId, t.blockId, t.position)
      .where(notDeletedSql),
  ],
);

export const noteTemplates = sqliteTable(
  'note_templates',
  {
    ...baseColumns(),
    name: text('name').notNull(),
    nameKey: text('name_key').notNull(),
    description: text('description').notNull().default(''),
    icon: text('icon'),
    contentJson: text('content_json', { mode: 'json' }).$type<JsonObject>().notNull(),
  },
  (t) => [uniqueIndex('note_templates_name_uq').on(t.userId, t.nameKey).where(notDeletedSql)],
);

export type Page = typeof pages.$inferSelect;
export type NewPage = typeof pages.$inferInsert;
export type PageContent = typeof pageContents.$inferSelect;
export type NewPageContent = typeof pageContents.$inferInsert;
export type PageVersion = typeof pageVersions.$inferSelect;
export type NewPageVersion = typeof pageVersions.$inferInsert;
export type NoteDbField = typeof noteDbFields.$inferSelect;
export type NewNoteDbField = typeof noteDbFields.$inferInsert;
export type NoteDbRow = typeof noteDbRows.$inferSelect;
export type NewNoteDbRow = typeof noteDbRows.$inferInsert;
export type NoteTemplate = typeof noteTemplates.$inferSelect;
export type NewNoteTemplate = typeof noteTemplates.$inferInsert;
