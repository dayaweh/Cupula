import { desc, sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { baseColumns } from './base.ts';
import { enumCheck, notDeletedSql } from './columns.ts';
import { events, tasks } from './agenda.ts';
import { pages } from './notes.ts';
import { PALETTES } from './palettes.ts';
import { files, lifeAreas } from './relations.ts';

export const PERSON_INTERACTION_KINDS = ['call', 'message', 'meeting', 'email', 'other'] as const;
export type PersonInteractionKind = (typeof PERSON_INTERACTION_KINDS)[number];

export const personImportBatches = sqliteTable(
  'person_import_batches',
  {
    ...baseColumns(),
    fileName: text('file_name').notNull(),
    contactCount: integer('contact_count').notNull(),
    importedCount: integer('imported_count').notNull(),
    duplicateCount: integer('duplicate_count').notNull(),
    skippedCount: integer('skipped_count').notNull(),
  },
  (t) => [
    index('person_import_batches_user_idx').on(t.userId, desc(t.createdAt)).where(notDeletedSql),
  ],
);

export const people = sqliteTable(
  'people',
  {
    ...baseColumns(),
    name: text('name').notNull(),
    nameKey: text('name_key').notNull(),
    nickname: text('nickname'),
    photoFileId: text('photo_file_id').references(() => files.id),
    company: text('company'),
    role: text('role'),
    metWhere: text('met_where'),
    pageId: text('page_id').references(() => pages.id),
    lifeAreaId: text('life_area_id').references(() => lifeAreas.id),
    birthMonth: integer('birth_month'),
    birthDay: integer('birth_day'),
    birthYear: integer('birth_year'),
    remindDaysBefore: integer('remind_days_before').notNull().default(3),
    contactEveryDays: integer('contact_every_days'),
    cadenceStartedDay: text('cadence_started_day'),
    contactSnoozedUntil: text('contact_snoozed_until'),
    importBatchId: text('import_batch_id').references(() => personImportBatches.id),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('people_name_idx').on(t.userId, t.nameKey).where(notDeletedSql),
    uniqueIndex('people_page_uq')
      .on(t.pageId)
      .where(sql`"page_id" is not null and "deleted_at" is null`),
    uniqueIndex('people_photo_uq')
      .on(t.photoFileId)
      .where(sql`"photo_file_id" is not null and "deleted_at" is null`),
    index('people_area_idx')
      .on(t.userId, t.lifeAreaId)
      .where(sql`"life_area_id" is not null and "deleted_at" is null`),
    index('people_birth_idx')
      .on(t.userId, t.birthMonth, t.birthDay)
      .where(sql`"birth_month" is not null and "deleted_at" is null`),
    index('people_cadence_idx')
      .on(t.userId, t.contactEveryDays)
      .where(sql`"contact_every_days" is not null and "deleted_at" is null`),
    index('people_batch_idx')
      .on(t.userId, t.importBatchId)
      .where(sql`"import_batch_id" is not null and "deleted_at" is null`),
    check(
      'people_birth_ck',
      sql`(("birth_month" is null and "birth_day" is null)
          or ("birth_month" is not null and "birth_day" is not null and "birth_month" between 1 and 12 and "birth_day" between 1 and 31))
          and ("birth_year" is null or "birth_year" between 1800 and 2100)`,
    ),
    check('people_remind_ck', sql`"remind_days_before" >= 0 and "remind_days_before" <= 30`),
    check(
      'people_cadence_ck',
      sql`"contact_every_days" is null or ("contact_every_days" >= 1 and "contact_every_days" <= 3650)`,
    ),
    check(
      'people_snooze_ck',
      sql`"contact_snoozed_until" is null or length("contact_snoozed_until") = 10`,
    ),
  ],
);

export const circles = sqliteTable(
  'circles',
  {
    ...baseColumns(),
    name: text('name').notNull(),
    nameKey: text('name_key').notNull(),
    palette: text('palette', { enum: PALETTES }).notNull(),
    position: integer('position').notNull().default(0),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    uniqueIndex('circles_user_name_uq').on(t.userId, t.nameKey).where(notDeletedSql),
    index('circles_pos_idx').on(t.userId, t.position).where(notDeletedSql),
    enumCheck('circles_palette_ck', 'palette', PALETTES),
  ],
);

export const personCircles = sqliteTable(
  'person_circles',
  {
    ...baseColumns(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id),
    circleId: text('circle_id')
      .notNull()
      .references(() => circles.id),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    uniqueIndex('person_circles_uq').on(t.personId, t.circleId).where(notDeletedSql),
    index('person_circles_circle_idx').on(t.circleId, t.personId).where(notDeletedSql),
  ],
);

export const personInteractions = sqliteTable(
  'person_interactions',
  {
    ...baseColumns(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id),
    kind: text('kind', { enum: PERSON_INTERACTION_KINDS }).notNull(),
    occurredOn: text('occurred_on').notNull(),
    summary: text('summary').notNull(),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('person_interactions_person_idx')
      .on(t.userId, t.personId, t.occurredOn, t.id)
      .where(notDeletedSql),
    index('person_interactions_day_idx').on(t.userId, t.occurredOn).where(notDeletedSql),
    enumCheck('person_interactions_kind_ck', 'kind', PERSON_INTERACTION_KINDS),
  ],
);

export const personDates = sqliteTable(
  'person_dates',
  {
    ...baseColumns(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id),
    label: text('label').notNull(),
    month: integer('month').notNull(),
    day: integer('day').notNull(),
    year: integer('year'),
    yearly: integer('yearly', { mode: 'boolean' }).notNull(),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('person_dates_person_idx').on(t.personId, t.month, t.day).where(notDeletedSql),
    index('person_dates_lookup_idx').on(t.userId, t.month, t.day).where(notDeletedSql),
    check('person_dates_yearly_ck', sql`"yearly" in (0, 1)`),
    check('person_dates_unique_year_ck', sql`"yearly" = 1 or "year" is not null`),
    check('person_dates_month_ck', sql`"month" between 1 and 12`),
    check('person_dates_day_ck', sql`"day" between 1 and 31`),
  ],
);

export const personEmails = sqliteTable(
  'person_emails',
  {
    ...baseColumns(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id),
    label: text('label').notNull(),
    address: text('address').notNull(),
    addressKey: text('address_key').notNull(),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('person_emails_key_idx').on(t.userId, t.addressKey).where(notDeletedSql),
    index('person_emails_person_idx').on(t.personId).where(notDeletedSql),
  ],
);

export const personPhones = sqliteTable(
  'person_phones',
  {
    ...baseColumns(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id),
    label: text('label').notNull(),
    number: text('number').notNull(),
    numberKey: text('number_key').notNull(),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('person_phones_key_idx').on(t.userId, t.numberKey).where(notDeletedSql),
    index('person_phones_person_idx').on(t.personId).where(notDeletedSql),
  ],
);

export const personLinks = sqliteTable(
  'person_links',
  {
    ...baseColumns(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id),
    label: text('label').notNull(),
    url: text('url').notNull(),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [index('person_links_person_idx').on(t.personId).where(notDeletedSql)],
);

export const eventPeople = sqliteTable(
  'event_people',
  {
    ...baseColumns(),
    eventId: text('event_id')
      .notNull()
      .references(() => events.id),
    personId: text('person_id')
      .notNull()
      .references(() => people.id),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    uniqueIndex('event_people_uq').on(t.eventId, t.personId).where(notDeletedSql),
    index('event_people_person_idx').on(t.userId, t.personId, t.eventId).where(notDeletedSql),
  ],
);

export const taskPeople = sqliteTable(
  'task_people',
  {
    ...baseColumns(),
    taskId: text('task_id')
      .notNull()
      .references(() => tasks.id),
    personId: text('person_id')
      .notNull()
      .references(() => people.id),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    uniqueIndex('task_people_uq').on(t.taskId, t.personId).where(notDeletedSql),
    index('task_people_person_idx').on(t.userId, t.personId, t.taskId).where(notDeletedSql),
  ],
);

export type Person = typeof people.$inferSelect;
export type NewPerson = typeof people.$inferInsert;
export type Circle = typeof circles.$inferSelect;
export type NewCircle = typeof circles.$inferInsert;
export type PersonCircle = typeof personCircles.$inferSelect;
export type NewPersonCircle = typeof personCircles.$inferInsert;
export type PersonInteraction = typeof personInteractions.$inferSelect;
export type NewPersonInteraction = typeof personInteractions.$inferInsert;
export type PersonDate = typeof personDates.$inferSelect;
export type NewPersonDate = typeof personDates.$inferInsert;
export type PersonEmail = typeof personEmails.$inferSelect;
export type NewPersonEmail = typeof personEmails.$inferInsert;
export type PersonPhone = typeof personPhones.$inferSelect;
export type NewPersonPhone = typeof personPhones.$inferInsert;
export type PersonLink = typeof personLinks.$inferSelect;
export type NewPersonLink = typeof personLinks.$inferInsert;
export type EventPerson = typeof eventPeople.$inferSelect;
export type NewEventPerson = typeof eventPeople.$inferInsert;
export type TaskPerson = typeof taskPeople.$inferSelect;
export type NewTaskPerson = typeof taskPeople.$inferInsert;
export type PersonImportBatch = typeof personImportBatches.$inferSelect;
export type NewPersonImportBatch = typeof personImportBatches.$inferInsert;
