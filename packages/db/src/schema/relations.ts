import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { baseColumns } from './base.ts';
import { notDeletedSql } from './columns.ts';
import type { JsonObject, JsonValue } from './columns.ts';

export const links = sqliteTable(
  'links',
  {
    ...baseColumns(),
    sourceType: text('source_type').notNull(),
    sourceId: text('source_id').notNull(),
    targetType: text('target_type').notNull(),
    // Nulo = referência `[[ ]]` pendente: o alvo ainda não existe ou o título é ambíguo.
    targetId: text('target_id'),
    // Título normalizado guardado enquanto o alvo está pendente; resolver depois é um
    // `UPDATE` indexado pelo título, sem varrer as notas.
    targetTitleKey: text('target_title_key'),
    relation: text('relation').notNull(),
    metaJson: text('meta_json', { mode: 'json' }).$type<JsonObject>(),
  },
  (t) => [
    // Também atende às consultas por usuário e por origem. Em SQLite, `NULL` não colide
    // com `NULL`, então as linhas pendentes ficam fora deste índice.
    uniqueIndex('links_source_target_relation_uq')
      .on(t.userId, t.sourceType, t.sourceId, t.targetType, t.targetId, t.relation)
      .where(notDeletedSql),
    index('links_target_idx').on(t.userId, t.targetType, t.targetId),
    // Pendentes: o mesmo título normalizado só aparece uma vez por origem e relação.
    uniqueIndex('links_pending_uq')
      .on(t.userId, t.sourceType, t.sourceId, t.relation, t.targetTitleKey)
      .where(sql`"target_id" is null and "deleted_at" is null`),
  ],
);

export const tags = sqliteTable(
  'tags',
  {
    ...baseColumns(),
    name: text('name').notNull(),
    // Nome normalizado por `tagNameKey` (sem acento, sem diferença de maiúsculas). Quem
    // grava ou renomeia a tag preenche junto com `name`. Existe porque o `lower()` do
    // SQLite só converte ASCII: "Ação" e "AÇÃO" não colidiriam em um índice com ele.
    nameKey: text('name_key').notNull(),
    color: text('color'),
  },
  (t) => [uniqueIndex('tags_user_name_key_uq').on(t.userId, t.nameKey).where(notDeletedSql)],
);

export const taggings = sqliteTable(
  'taggings',
  {
    ...baseColumns(),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
  },
  (t) => [
    // A mesma tag só entra uma vez em cada entidade.
    uniqueIndex('taggings_tag_entity_uq')
      .on(t.userId, t.tagId, t.entityType, t.entityId)
      .where(notDeletedSql),
    index('taggings_entity_idx').on(t.userId, t.entityType, t.entityId),
    index('taggings_tag_idx').on(t.tagId),
  ],
);

export const files = sqliteTable(
  'files',
  {
    ...baseColumns(),
    storageKey: text('storage_key').notNull(),
    sha256: text('sha256').notNull(),
    mime: text('mime').notNull(),
    size: integer('size').notNull(),
    originalName: text('original_name').notNull(),
    extractedText: text('extracted_text'),
    width: integer('width'),
    height: integer('height'),
  },
  (t) => [index('files_user_idx').on(t.userId)],
);

export const attachments = sqliteTable(
  'attachments',
  {
    ...baseColumns(),
    fileId: text('file_id')
      .notNull()
      .references(() => files.id),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    position: integer('position').notNull().default(0),
  },
  (t) => [
    index('attachments_entity_idx').on(t.userId, t.entityType, t.entityId),
    index('attachments_file_idx').on(t.fileId),
  ],
);

export const customFieldDefs = sqliteTable(
  'custom_field_defs',
  {
    ...baseColumns(),
    entityType: text('entity_type').notNull(),
    key: text('key').notNull(),
    label: text('label').notNull(),
    fieldType: text('field_type').notNull(),
    optionsJson: text('options_json', { mode: 'json' }).$type<JsonValue>(),
    position: integer('position').notNull().default(0),
  },
  (t) => [index('custom_field_defs_entity_type_idx').on(t.userId, t.entityType)],
);

export const customFieldValues = sqliteTable(
  'custom_field_values',
  {
    ...baseColumns(),
    defId: text('def_id')
      .notNull()
      .references(() => customFieldDefs.id),
    entityId: text('entity_id').notNull(),
    valueJson: text('value_json', { mode: 'json' }).$type<JsonValue>().notNull(),
  },
  (t) => [
    index('custom_field_values_entity_idx').on(t.userId, t.entityId),
    index('custom_field_values_def_idx').on(t.defId),
  ],
);

export const lifeAreas = sqliteTable(
  'life_areas',
  {
    ...baseColumns(),
    name: text('name').notNull(),
    color: text('color'),
    icon: text('icon'),
    position: integer('position').notNull().default(0),
  },
  (t) => [index('life_areas_user_idx').on(t.userId)],
);

export type Link = typeof links.$inferSelect;
export type NewLink = typeof links.$inferInsert;
export type Tag = typeof tags.$inferSelect;
export type NewTag = typeof tags.$inferInsert;
export type Tagging = typeof taggings.$inferSelect;
export type NewTagging = typeof taggings.$inferInsert;
export type FileRecord = typeof files.$inferSelect;
export type NewFileRecord = typeof files.$inferInsert;
export type Attachment = typeof attachments.$inferSelect;
export type NewAttachment = typeof attachments.$inferInsert;
export type CustomFieldDef = typeof customFieldDefs.$inferSelect;
export type NewCustomFieldDef = typeof customFieldDefs.$inferInsert;
export type CustomFieldValue = typeof customFieldValues.$inferSelect;
export type NewCustomFieldValue = typeof customFieldValues.$inferInsert;
export type LifeArea = typeof lifeAreas.$inferSelect;
export type NewLifeArea = typeof lifeAreas.$inferInsert;
