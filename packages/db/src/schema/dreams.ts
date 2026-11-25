import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { baseColumns } from './base.ts';
import { enumCheck, notDeletedSql } from './columns.ts';
import { cupolas } from './cupolas.ts';
import { pages } from './notes.ts';
import { files, lifeAreas } from './relations.ts';

export const DREAM_BOARD_BACKGROUNDS = ['paper', 'lavender', 'night', 'mist', 'image'] as const;
export type DreamBoardBackground = (typeof DREAM_BOARD_BACKGROUNDS)[number];

export const DREAM_STATUSES = ['dreaming', 'on_the_way', 'realized'] as const;
export type DreamStatus = (typeof DREAM_STATUSES)[number];

export const DREAM_HORIZON_KINDS = ['year', 'someday', 'date'] as const;
export type DreamHorizonKind = (typeof DREAM_HORIZON_KINDS)[number];

export const DREAM_IMAGE_SOURCES = ['upload', 'app', 'openverse'] as const;
export type DreamImageSource = (typeof DREAM_IMAGE_SOURCES)[number];

export const DREAM_LICENSES = ['cc0', 'by', 'by-sa'] as const;
export type DreamLicense = (typeof DREAM_LICENSES)[number];

export const DREAM_ITEM_KINDS = ['dream', 'text', 'image'] as const;
export type DreamItemKind = (typeof DREAM_ITEM_KINDS)[number];

export const DREAM_TEXT_STYLES = ['title', 'phrase'] as const;
export type DreamTextStyle = (typeof DREAM_TEXT_STYLES)[number];

export const DREAM_LINK_TARGETS = ['goal', 'project', 'travel_trip', 'travel_place'] as const;
export type DreamLinkTarget = (typeof DREAM_LINK_TARGETS)[number];

export const dreamBoards = sqliteTable(
  'dream_boards',
  {
    ...baseColumns(),
    cupolaId: text('cupola_id').references(() => cupolas.id),
    name: text('name').notNull(),
    isMain: integer('is_main', { mode: 'boolean' }).notNull().default(false),
    background: text('background', { enum: DREAM_BOARD_BACKGROUNDS }).notNull().default('paper'),
    backgroundFileId: text('background_file_id').references(() => files.id),
    backgroundThumbFileId: text('background_thumb_file_id').references(() => files.id),
    layoutRevision: integer('layout_revision').notNull().default(1),
    position: integer('position').notNull().default(0),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('dream_boards_pos_idx')
      .on(t.userId, t.position)
      .where(sql`"cupola_id" is null and "deleted_at" is null`),
    index('dream_boards_cupola_idx')
      .on(t.cupolaId, t.position)
      .where(sql`"cupola_id" is not null and "deleted_at" is null`),
    uniqueIndex('dream_boards_main_personal_uq')
      .on(t.userId)
      .where(sql`"cupola_id" is null and "is_main" = 1 and "deleted_at" is null`),
    uniqueIndex('dream_boards_main_cupola_uq')
      .on(t.cupolaId)
      .where(sql`"cupola_id" is not null and "is_main" = 1 and "deleted_at" is null`),
    enumCheck('dream_boards_background_ck', 'background', DREAM_BOARD_BACKGROUNDS),
    check('dream_boards_main_ck', sql`"is_main" in (0, 1)`),
    check(
      'dream_boards_image_ck',
      sql`"background" <> 'image' or "background_file_id" is not null`,
    ),
  ],
);

export const dreams = sqliteTable(
  'dreams',
  {
    ...baseColumns(),
    cupolaId: text('cupola_id').references(() => cupolas.id),
    title: text('title').notNull(),
    phrase: text('phrase'),
    imageFileId: text('image_file_id').references(() => files.id),
    imageThumbFileId: text('image_thumb_file_id').references(() => files.id),
    imageSource: text('image_source', { enum: DREAM_IMAGE_SOURCES }),
    creditCreator: text('credit_creator'),
    creditCreatorUrl: text('credit_creator_url'),
    creditLicense: text('credit_license', { enum: DREAM_LICENSES }),
    creditLicenseVersion: text('credit_license_version'),
    creditLicenseUrl: text('credit_license_url'),
    creditLandingUrl: text('credit_landing_url'),
    creditSourceId: text('credit_source_id'),
    lifeAreaId: text('life_area_id').references(() => lifeAreas.id),
    horizonKind: text('horizon_kind', { enum: DREAM_HORIZON_KINDS }).notNull(),
    horizonYear: integer('horizon_year'),
    horizonDay: text('horizon_day'),
    status: text('status', { enum: DREAM_STATUSES }).notNull().default('dreaming'),
    pageId: text('page_id').references(() => pages.id),
    realizedDay: text('realized_day'),
    realizedNote: text('realized_note'),
    realizedFileId: text('realized_file_id').references(() => files.id),
    realizedThumbFileId: text('realized_thumb_file_id').references(() => files.id),
    position: integer('position').notNull().default(0),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('dreams_pos_idx')
      .on(t.userId, t.position)
      .where(sql`"cupola_id" is null and "deleted_at" is null`),
    index('dreams_cupola_idx')
      .on(t.cupolaId, t.position)
      .where(sql`"cupola_id" is not null and "deleted_at" is null`),
    index('dreams_status_idx').on(t.userId, t.status).where(notDeletedSql),
    index('dreams_area_idx')
      .on(t.userId, t.lifeAreaId)
      .where(sql`"life_area_id" is not null and "deleted_at" is null`),
    index('dreams_realized_idx')
      .on(t.userId, t.realizedDay)
      .where(sql`"status" = 'realized' and "deleted_at" is null`),
    uniqueIndex('dreams_page_uq')
      .on(t.pageId)
      .where(sql`"page_id" is not null and "deleted_at" is null`),
    enumCheck('dreams_status_ck', 'status', DREAM_STATUSES),
    enumCheck('dreams_horizon_kind_ck', 'horizon_kind', DREAM_HORIZON_KINDS),
    enumCheck('dreams_source_ck', 'image_source', DREAM_IMAGE_SOURCES),
    check(
      'dreams_horizon_ck',
      sql`(("horizon_kind" = 'year' and "horizon_year" between 2000 and 2200 and "horizon_day" is null)
          or ("horizon_kind" = 'someday' and "horizon_year" is null and "horizon_day" is null)
          or ("horizon_kind" = 'date' and "horizon_year" is null and "horizon_day" is not null))`,
    ),
    check('dreams_realized_ck', sql`"status" <> 'realized' or "realized_day" is not null`),
    check('dreams_image_pair_ck', sql`("image_file_id" is null) = ("image_thumb_file_id" is null)`),
    check(
      'dreams_realized_pair_ck',
      sql`("realized_file_id" is null) = ("realized_thumb_file_id" is null)`,
    ),
    check(
      'dreams_credit_ck',
      sql`coalesce("image_source", '') = 'openverse'
          or ("credit_creator" is null and "credit_creator_url" is null and "credit_license" is null
              and "credit_license_version" is null and "credit_license_url" is null
              and "credit_landing_url" is null and "credit_source_id" is null)`,
    ),
    check(
      'dreams_license_ck',
      sql`"credit_license" is null or "credit_license" in ('cc0', 'by', 'by-sa')`,
    ),
  ],
);

export const dreamBoardItems = sqliteTable(
  'dream_board_items',
  {
    ...baseColumns(),
    boardId: text('board_id')
      .notNull()
      .references(() => dreamBoards.id),
    kind: text('kind', { enum: DREAM_ITEM_KINDS }).notNull(),
    dreamId: text('dream_id').references(() => dreams.id),
    text: text('text'),
    textStyle: text('text_style', { enum: DREAM_TEXT_STYLES }),
    imageFileId: text('image_file_id').references(() => files.id),
    imageThumbFileId: text('image_thumb_file_id').references(() => files.id),
    imageSource: text('image_source', { enum: DREAM_IMAGE_SOURCES }),
    creditCreator: text('credit_creator'),
    creditCreatorUrl: text('credit_creator_url'),
    creditLicense: text('credit_license', { enum: DREAM_LICENSES }),
    creditLicenseVersion: text('credit_license_version'),
    creditLicenseUrl: text('credit_license_url'),
    creditLandingUrl: text('credit_landing_url'),
    creditSourceId: text('credit_source_id'),
    x: integer('x').notNull().default(0),
    y: integer('y').notNull().default(0),
    width: integer('width').notNull().default(240),
    height: integer('height').notNull().default(180),
    rotation: integer('rotation').notNull().default(0),
    z: integer('z').notNull().default(0),
    mosaicPosition: integer('mosaic_position').notNull().default(0),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('dream_board_items_board_idx').on(t.boardId, t.z, t.id).where(notDeletedSql),
    index('dream_board_items_mosaic_idx')
      .on(t.boardId, t.mosaicPosition, t.id)
      .where(notDeletedSql),
    index('dream_board_items_dream_idx')
      .on(t.dreamId)
      .where(sql`"dream_id" is not null and "deleted_at" is null`),
    uniqueIndex('dream_board_items_uq')
      .on(t.boardId, t.dreamId)
      .where(sql`"dream_id" is not null and "deleted_at" is null`),
    enumCheck('dream_board_items_kind_ck', 'kind', DREAM_ITEM_KINDS),
    enumCheck('dream_board_items_source_ck', 'image_source', DREAM_IMAGE_SOURCES),
    check(
      'dream_board_items_license_ck',
      sql`"credit_license" is null or "credit_license" in ('cc0', 'by', 'by-sa')`,
    ),
    check(
      'dream_board_items_shape_ck',
      sql`(("kind" = 'dream' and "dream_id" is not null and "text" is null and "text_style" is null
              and "image_file_id" is null and "image_thumb_file_id" is null and "image_source" is null
              and "credit_license" is null and "credit_source_id" is null)
          or ("kind" = 'text' and "dream_id" is null and "text" is not null and "text_style" is not null
              and "image_file_id" is null and "image_thumb_file_id" is null and "image_source" is null
              and "credit_license" is null and "credit_source_id" is null)
          or ("kind" = 'image' and "dream_id" is null and "text" is null and "text_style" is null
              and "image_file_id" is not null and "image_thumb_file_id" is not null))`,
    ),
    check(
      'dream_board_items_credit_ck',
      sql`coalesce("image_source", '') = 'openverse'
          or ("credit_creator" is null and "credit_creator_url" is null and "credit_license" is null
              and "credit_license_version" is null and "credit_license_url" is null
              and "credit_landing_url" is null and "credit_source_id" is null)`,
    ),
    check('dream_board_items_text_ck', sql`"text" is null or length("text") between 1 and 280`),
    check(
      'dream_board_items_coord_ck',
      sql`"x" between -20000 and 20000 and "y" between -20000 and 20000`,
    ),
    check(
      'dream_board_items_size_ck',
      sql`"width" between 40 and 4000 and "height" between 40 and 4000`,
    ),
    check('dream_board_items_rotation_ck', sql`"rotation" between -180 and 180`),
    check(
      'dream_board_items_style_ck',
      sql`"text_style" is null or "text_style" in ('title', 'phrase')`,
    ),
  ],
);

export const dreamLinks = sqliteTable(
  'dream_links',
  {
    ...baseColumns(),
    dreamId: text('dream_id')
      .notNull()
      .references(() => dreams.id),
    targetType: text('target_type', { enum: DREAM_LINK_TARGETS }).notNull(),
    targetId: text('target_id').notNull(),
    suggestionDismissedAt: integer('suggestion_dismissed_at'),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    uniqueIndex('dream_links_uq').on(t.dreamId, t.targetType, t.targetId).where(notDeletedSql),
    index('dream_links_target_idx').on(t.targetType, t.targetId).where(notDeletedSql),
    index('dream_links_user_idx').on(t.userId, t.dreamId).where(notDeletedSql),
    enumCheck('dream_links_target_ck', 'target_type', DREAM_LINK_TARGETS),
  ],
);

export type DreamBoard = typeof dreamBoards.$inferSelect;
export type NewDreamBoard = typeof dreamBoards.$inferInsert;
export type Dream = typeof dreams.$inferSelect;
export type NewDream = typeof dreams.$inferInsert;
export type DreamBoardItem = typeof dreamBoardItems.$inferSelect;
export type NewDreamBoardItem = typeof dreamBoardItems.$inferInsert;
export type DreamLink = typeof dreamLinks.$inferSelect;
export type NewDreamLink = typeof dreamLinks.$inferInsert;
