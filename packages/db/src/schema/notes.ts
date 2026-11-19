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

/** Quem produziu a versão. `sync` (do histórico geral) não versiona página nesta fase. */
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

/**
 * Metadados da página. O documento em si fica em `page_contents`: `Core.mutate` grava
 * o retrato da linha em `activity_log`, então renomear ou favoritar não pode arrastar
 * o payload grande da nota junto.
 */
export const pages = sqliteTable(
  'pages',
  {
    ...baseColumns(),
    // Nulo = raiz. A hierarquia é a "pasta": não existe tabela de pastas.
    parentId: text('parent_id').references((): AnySQLiteColumn => pages.id),
    title: text('title').notNull(),
    // Título normalizado por `tagNameKey`, usado para resolver `[[ ]]`.
    titleKey: text('title_key').notNull(),
    icon: text('icon'),
    // A capa é um anexo cifrado da fase 0.
    coverFileId: text('cover_file_id').references(() => files.id),
    coverColor: text('cover_color'),
    position: integer('position').notNull().default(0),
    isFavorite: integer('is_favorite', { mode: 'boolean' }).notNull().default(false),
    isPinned: integer('is_pinned', { mode: 'boolean' }).notNull().default(false),
    // Captura rápida ainda não organizada na árvore.
    inboxedAt: integer('inboxed_at'),
    // Última edição de conteúdo, independente dos metadados ("editado há").
    contentUpdatedAt: integer('content_updated_at'),
    // Fase 6 (3.2): nulo = página pessoal; preenchido = nota de cúpula, plana e
    // acessível pelo papel na cúpula. `user_id` continua o dono dos dados.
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
    // `GET /pages/recent` ordena por `content_updated_at DESC, id DESC` (REV-1-11). O id entra
    // no índice para o desempate não cair em B-tree temporária.
    index('pages_content_updated_idx')
      .on(t.userId, t.contentUpdatedAt, t.id)
      .where(sql`"content_updated_at" is not null and "deleted_at" is null`),
    index('pages_cupola_idx')
      .on(t.cupolaId, t.updatedAt)
      .where(sql`"cupola_id" is not null and "deleted_at" is null`),
  ],
);

/**
 * Documento do editor (1:1 com `pages`). `content_json` é a fonte da verdade;
 * `content_text` é o texto plano derivado, usado no FTS e em prévias.
 */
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
    // SHA-256 do JSON canônico: permite recusar gravação que não mudou nada.
    contentHash: text('content_hash').notNull(),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [uniqueIndex('page_contents_page_uq').on(t.userId, t.pageId).where(notDeletedSql)],
);

/** Retratos de conteúdo da página (`auto`, `manual`, `pre_restore`). */
export const pageVersions = sqliteTable(
  'page_versions',
  {
    ...baseColumns(),
    pageId: text('page_id')
      .notNull()
      .references(() => pages.id),
    title: text('title').notNull(),
    contentJson: text('content_json', { mode: 'json' }).$type<JsonObject>().notNull(),
    // Campos e linhas dos blocos de banco de dados, quando couberem em 64 KiB.
    dataJson: text('data_json', { mode: 'json' }).$type<JsonObject>(),
    kind: text('kind', { enum: PAGE_VERSION_KINDS }).notNull(),
    // Rótulo do usuário, só em versão manual.
    label: text('label'),
    actorType: text('actor_type', { enum: PAGE_VERSION_ACTOR_TYPES }).notNull(),
    revision: integer('revision').notNull(),
    size: integer('size').notNull(),
    // Verdadeiro quando `data_json` não coube e a restauração perde as linhas do bloco.
    partial: integer('partial', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [
    index('page_versions_page_idx').on(t.userId, t.pageId, t.createdAt).where(notDeletedSql),
    enumCheck('page_versions_kind_ck', 'kind', PAGE_VERSION_KINDS),
    enumCheck('page_versions_actor_type_ck', 'actor_type', PAGE_VERSION_ACTOR_TYPES),
  ],
);

/** Definição dos campos de um bloco `databaseBlock`. */
export const noteDbFields = sqliteTable(
  'note_db_fields',
  {
    ...baseColumns(),
    pageId: text('page_id')
      .notNull()
      .references(() => pages.id),
    // `blockId` do nó `databaseBlock` no documento.
    blockId: text('block_id').notNull(),
    key: text('key').notNull(),
    label: text('label').notNull(),
    fieldType: text('field_type', { enum: NOTE_DB_FIELD_TYPES }).notNull(),
    // `select`: `{ options: [{ id, label, color }] }` (contrato 3.1 depois do REV-1-21).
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

/** Linhas de um bloco `databaseBlock`; os valores são validados contra os campos. */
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

/** Modelos próprios do usuário. Os sete embutidos vivem em código, não no banco. */
export const noteTemplates = sqliteTable(
  'note_templates',
  {
    ...baseColumns(),
    name: text('name').notNull(),
    // Nome normalizado por `tagNameKey`, único por usuário.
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
