import { desc, sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { tasks } from './agenda.ts';
import { baseColumns } from './base.ts';
import { coreColumns, enumCheck, notDeletedSql } from './columns.ts';
import type { JsonObject } from './columns.ts';
import { pages } from './notes.ts';
import { users } from './users.ts';

export const SPECIAL_PAGE_KINDS = ['journal', 'reviews'] as const;
export type SpecialPageKind = (typeof SPECIAL_PAGE_KINDS)[number];

export const WEEKLY_REVIEW_STATUSES = ['done', 'skipped'] as const;
export type WeeklyReviewStatus = (typeof WEEKLY_REVIEW_STATUSES)[number];

export const MOODS = [1, 2, 3, 4, 5] as const;

export const JOURNAL_HIGHLIGHT_MAX = 280;
export const REVIEW_HIGHLIGHT_MAX = 500;
export const QUOTE_TEXT_MAX = 500;
export const QUOTE_AUTHOR_MAX = 120;
export const SEARCH_QUERY_MAX = 200;

export const specialPages = sqliteTable(
  'special_pages',
  {
    ...baseColumns(),
    kind: text('kind', { enum: SPECIAL_PAGE_KINDS }).notNull(),
    pageId: text('page_id')
      .notNull()
      .references(() => pages.id),
  },
  (t) => [uniqueIndex('special_pages_kind_uq').on(t.userId, t.kind).where(notDeletedSql)],
);

export const journalDays = sqliteTable(
  'journal_days',
  {
    ...baseColumns(),
    day: text('day').notNull(),
    pageId: text('page_id').references(() => pages.id),
    mood: integer('mood'),
    starred: integer('starred', { mode: 'boolean' }).notNull().default(false),
    highlight: text('highlight'),
  },
  (t) => [
    uniqueIndex('journal_days_day_uq').on(t.userId, t.day),
    index('journal_days_starred_idx')
      .on(t.userId, t.starred)
      .where(sql`"starred" = 1 and "deleted_at" is null`),
    index('journal_days_page_idx')
      .on(t.userId, t.pageId)
      .where(sql`"page_id" is not null and "deleted_at" is null`),
    check('journal_days_mood_ck', sql`"mood" is null or "mood" between 1 and 5`),
    check('journal_days_starred_ck', sql`"starred" in (0, 1)`),
    check('journal_days_highlight_ck', sql`"highlight" is null or length("highlight") <= 280`),
  ],
);

export const weeklyReviews = sqliteTable(
  'weekly_reviews',
  {
    ...baseColumns(),
    weekStart: text('week_start').notNull(),
    status: text('status', { enum: WEEKLY_REVIEW_STATUSES }).notNull(),
    pageId: text('page_id').references(() => pages.id),
    answersJson: text('answers_json', { mode: 'json' }).$type<JsonObject>(),
    highlight: text('highlight'),
    completedAt: integer('completed_at'),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    uniqueIndex('weekly_reviews_week_uq').on(t.userId, t.weekStart).where(notDeletedSql),
    enumCheck('weekly_reviews_status_ck', 'status', WEEKLY_REVIEW_STATUSES),
    check(
      'weekly_reviews_week_start_ck',
      sql`date("week_start") is not null and "week_start" = date("week_start") and strftime('%w', "week_start") = '1'`,
    ),
    check('weekly_reviews_highlight_ck', sql`"highlight" is null or length("highlight") <= 500`),
    check('weekly_reviews_page_ck', sql`"status" <> 'skipped' or "page_id" is null`),
  ],
);

export const taskFocus = sqliteTable(
  'task_focus',
  {
    ...baseColumns(),
    taskId: text('task_id')
      .notNull()
      .references(() => tasks.id),
    weekStart: text('week_start').notNull(),
  },
  (t) => [
    uniqueIndex('task_focus_uq').on(t.userId, t.taskId, t.weekStart).where(notDeletedSql),
    index('task_focus_week_idx').on(t.userId, t.weekStart).where(notDeletedSql),
    check(
      'task_focus_week_start_ck',
      sql`date("week_start") is not null and "week_start" = date("week_start") and strftime('%w', "week_start") = '1'`,
    ),
  ],
);

export const searchRecents = sqliteTable(
  'search_recents',
  {
    ...baseColumns(),
    query: text('query').notNull(),
    queryKey: text('query_key').notNull(),
    usedAt: integer('used_at').notNull(),
  },
  (t) => [
    uniqueIndex('search_recents_key_uq').on(t.userId, t.queryKey),
    index('search_recents_used_idx').on(t.userId, desc(t.usedAt)),
    check('search_recents_query_ck', sql`length("query") between 1 and 200`),
  ],
);

export const quotes = sqliteTable(
  'quotes',
  {
    ...baseColumns(),
    text: text('text').notNull(),
    author: text('author'),
    position: integer('position').notNull().default(0),
  },
  (t) => [
    index('quotes_position_idx').on(t.userId, t.position).where(notDeletedSql),
    check('quotes_text_ck', sql`length("text") between 1 and 500`),
    check('quotes_author_ck', sql`"author" is null or length("author") between 1 and 120`),
  ],
);

const weatherColumns = coreColumns();

export const weatherCache = sqliteTable(
  'weather_cache',
  {
    id: weatherColumns.id,
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    createdAt: weatherColumns.createdAt,
    updatedAt: weatherColumns.updatedAt,
    latitude: integer('latitude').notNull(),
    longitude: integer('longitude').notNull(),
    payloadJson: text('payload_json', { mode: 'json' }).$type<JsonObject>().notNull(),
    fetchedAt: integer('fetched_at').notNull(),
  },
  (t) => [uniqueIndex('weather_cache_place_uq').on(t.userId, t.latitude, t.longitude)],
);

export type SpecialPage = typeof specialPages.$inferSelect;
export type NewSpecialPage = typeof specialPages.$inferInsert;
export type JournalDay = typeof journalDays.$inferSelect;
export type NewJournalDay = typeof journalDays.$inferInsert;
export type WeeklyReview = typeof weeklyReviews.$inferSelect;
export type NewWeeklyReview = typeof weeklyReviews.$inferInsert;
export type TaskFocus = typeof taskFocus.$inferSelect;
export type NewTaskFocus = typeof taskFocus.$inferInsert;
export type SearchRecent = typeof searchRecents.$inferSelect;
export type NewSearchRecent = typeof searchRecents.$inferInsert;
export type Quote = typeof quotes.$inferSelect;
export type NewQuote = typeof quotes.$inferInsert;
export type WeatherCache = typeof weatherCache.$inferSelect;
export type NewWeatherCache = typeof weatherCache.$inferInsert;
