import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { baseColumns } from './base.ts';
import { enumCheck, notDeletedSql } from './columns.ts';
import { cupolas } from './cupolas.ts';
import { financeAccounts, financeTransactions } from './finance.ts';
import { goals } from './goals.ts';
import { pages } from './notes.ts';
import { people } from './people.ts';
import { files, lifeAreas } from './relations.ts';
import { users } from './users.ts';

export const TRAVEL_STORED_STATUSES = ['dream', 'planning', 'cancelled'] as const;
export type TravelStoredStatus = (typeof TRAVEL_STORED_STATUSES)[number];

export const TRAVEL_RESERVATION_TYPES = [
  'flight',
  'stay',
  'car',
  'train',
  'tour',
  'restaurant',
  'other',
] as const;
export type TravelReservationType = (typeof TRAVEL_RESERVATION_TYPES)[number];

export const TRAVEL_RESERVATION_STATUSES = ['pending', 'confirmed', 'cancelled'] as const;
export type TravelReservationStatus = (typeof TRAVEL_RESERVATION_STATUSES)[number];

export const TRAVEL_BUDGET_CATEGORIES = [
  'transport',
  'stay',
  'food',
  'tours',
  'shopping',
  'other',
] as const;
export type TravelBudgetCategory = (typeof TRAVEL_BUDGET_CATEGORIES)[number];

export const TRAVEL_RATE_SOURCES = ['api', 'manual'] as const;
export type TravelRateSource = (typeof TRAVEL_RATE_SOURCES)[number];

export const TRAVEL_RATE_FETCH_SOURCES = ['awesomeapi', 'frankfurter', 'manual'] as const;
export type TravelRateFetchSource = (typeof TRAVEL_RATE_FETCH_SOURCES)[number];

export const TRAVEL_PLACE_KINDS = ['wish', 'visited'] as const;
export type TravelPlaceKind = (typeof TRAVEL_PLACE_KINDS)[number];

export const TRAVEL_CURRENCIES = [
  'BRL',
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'KRW',
  'CLP',
  'PYG',
  'ARS',
  'UYU',
  'MXN',
  'CAD',
  'AUD',
  'CHF',
  'SEK',
  'NOK',
  'DKK',
  'PLN',
  'CZK',
  'HUF',
  'RON',
  'TRY',
  'ZAR',
  'CNY',
  'HKD',
  'SGD',
  'NZD',
  'ILS',
  'AED',
  'INR',
] as const;
export type TravelCurrency = (typeof TRAVEL_CURRENCIES)[number];

export const MONEY_MAX_CENTS = 99_999_999_999;

const CURRENCY_VALUES = TRAVEL_CURRENCIES.map((code) => `'${code}'`).join(', ');

function currencyCheck(name: string, column: string) {
  return check(name, sql`${sql.identifier(column)} in (${sql.raw(CURRENCY_VALUES)})`);
}

export const travelTrips = sqliteTable(
  'travel_trips',
  {
    ...baseColumns(),
    cupolaId: text('cupola_id').references(() => cupolas.id),
    name: text('name').notNull(),
    coverFileId: text('cover_file_id').references(() => files.id),
    lifeAreaId: text('life_area_id').references(() => lifeAreas.id),
    pageId: text('page_id').references(() => pages.id),
    status: text('status', { enum: TRAVEL_STORED_STATUSES }).notNull(),
    startDay: text('start_day'),
    endDay: text('end_day'),
    timeZone: text('time_zone').notNull(),
    defaultAccountId: text('default_account_id').references(() => financeAccounts.id),
    budgetTotalCents: integer('budget_total_cents').notNull().default(0),
    remindEnabled: integer('remind_enabled', { mode: 'boolean' }).notNull().default(true),
    goalId: text('goal_id').references(() => goals.id),
    wishPlaceId: text('wish_place_id').references((): AnySQLiteColumn => travelPlaces.id),
    position: integer('position').notNull().default(0),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('travel_trips_pos_idx').on(t.userId, t.position).where(notDeletedSql),
    index('travel_trips_cupola_idx')
      .on(t.cupolaId, t.position)
      .where(sql`"cupola_id" is not null and "deleted_at" is null`),
    uniqueIndex('travel_trips_page_uq')
      .on(t.pageId)
      .where(sql`"page_id" is not null and "deleted_at" is null`),
    uniqueIndex('travel_trips_goal_uq')
      .on(t.goalId)
      .where(sql`"goal_id" is not null and "deleted_at" is null`),
    index('travel_trips_days_idx').on(t.userId, t.startDay, t.endDay).where(notDeletedSql),
    enumCheck('travel_trips_status_ck', 'status', TRAVEL_STORED_STATUSES),
    check(
      'travel_trips_days_ck',
      sql`(("start_day" is null and "end_day" is null)
          or ("start_day" is not null and "end_day" is not null and "end_day" >= "start_day"))`,
    ),
    check(
      'travel_trips_budget_ck',
      sql`"budget_total_cents" >= 0 and "budget_total_cents" <= 99999999999`,
    ),
    check('travel_trips_remind_ck', sql`"remind_enabled" in (0, 1)`),
  ],
);

export const travelStops = sqliteTable(
  'travel_stops',
  {
    ...baseColumns(),
    tripId: text('trip_id')
      .notNull()
      .references(() => travelTrips.id),
    city: text('city').notNull(),
    country: text('country').notNull(),
    countryCode: text('country_code'),
    startDay: text('start_day').notNull(),
    endDay: text('end_day').notNull(),
    timeZone: text('time_zone'),
    latE6: integer('lat_e6'),
    lonE6: integer('lon_e6'),
    position: integer('position').notNull().default(0),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('travel_stops_trip_idx').on(t.tripId, t.position).where(notDeletedSql),
    index('travel_stops_day_idx').on(t.userId, t.startDay).where(notDeletedSql),
    check('travel_stops_days_ck', sql`"end_day" >= "start_day"`),
    check(
      'travel_stops_lat_ck',
      sql`"lat_e6" is null or ("lat_e6" >= -90000000 and "lat_e6" <= 90000000)`,
    ),
    check(
      'travel_stops_lon_ck',
      sql`"lon_e6" is null or ("lon_e6" >= -180000000 and "lon_e6" <= 180000000)`,
    ),
  ],
);

export const travelItineraryItems = sqliteTable(
  'travel_itinerary_items',
  {
    ...baseColumns(),
    tripId: text('trip_id')
      .notNull()
      .references(() => travelTrips.id),
    day: text('day'),
    position: integer('position').notNull().default(0),
    title: text('title').notNull(),
    time: text('time'),
    place: text('place'),
    note: text('note'),
    link: text('link'),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('travel_itinerary_day_idx').on(t.tripId, t.day, t.position, t.id).where(notDeletedSql),
    index('travel_itinerary_undated_idx')
      .on(t.tripId, t.position)
      .where(sql`"day" is null and "deleted_at" is null`),
  ],
);

export const travelReservations = sqliteTable(
  'travel_reservations',
  {
    ...baseColumns(),
    tripId: text('trip_id')
      .notNull()
      .references(() => travelTrips.id),
    type: text('type', { enum: TRAVEL_RESERVATION_TYPES }).notNull(),
    title: text('title').notNull(),
    startAt: integer('start_at').notNull(),
    endAt: integer('end_at').notNull(),
    timeZone: text('time_zone').notNull(),
    place: text('place'),
    confirmationCode: text('confirmation_code'),
    amountMinor: integer('amount_minor'),
    currency: text('currency'),
    status: text('status', { enum: TRAVEL_RESERVATION_STATUSES }).notNull(),
    paid: integer('paid', { mode: 'boolean' }).notNull().default(false),
    remindMinutes: integer('remind_minutes'),
    note: text('note'),
    airline: text('airline'),
    flightNumber: text('flight_number'),
    origin: text('origin'),
    destination: text('destination'),
    address: text('address'),
    checkIn: text('check_in'),
    checkOut: text('check_out'),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('travel_reservations_trip_idx').on(t.tripId, t.startAt, t.id).where(notDeletedSql),
    index('travel_reservations_code_idx')
      .on(t.userId, t.confirmationCode)
      .where(sql`"confirmation_code" is not null and "deleted_at" is null`),
    index('travel_reservations_start_idx').on(t.userId, t.startAt).where(notDeletedSql),
    enumCheck('travel_reservations_type_ck', 'type', TRAVEL_RESERVATION_TYPES),
    enumCheck('travel_reservations_status_ck', 'status', TRAVEL_RESERVATION_STATUSES),
    check('travel_reservations_times_ck', sql`"end_at" > "start_at"`),
    check('travel_reservations_amount_ck', sql`"amount_minor" is null or "amount_minor" >= 1`),
    check(
      'travel_reservations_currency_ck',
      sql`"currency" is null or "currency" in (${sql.raw(CURRENCY_VALUES)})`,
    ),
    check('travel_reservations_paid_ck', sql`"paid" in (0, 1)`),
    check(
      'travel_reservations_remind_ck',
      sql`"remind_minutes" is null or ("remind_minutes" >= 0 and "remind_minutes" <= 10080)`,
    ),
  ],
);

export const travelExpenses = sqliteTable(
  'travel_expenses',
  {
    ...baseColumns(),
    tripId: text('trip_id')
      .notNull()
      .references(() => travelTrips.id),
    category: text('category', { enum: TRAVEL_BUDGET_CATEGORIES }).notNull(),
    description: text('description').notNull(),
    day: text('day').notNull(),
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull(),
    rateScaled: integer('rate_scaled').notNull(),
    rateSource: text('rate_source', { enum: TRAVEL_RATE_SOURCES }).notNull(),
    rateDay: text('rate_day').notNull(),
    brlCents: integer('brl_cents').notNull(),
    accountId: text('account_id')
      .notNull()
      .references(() => financeAccounts.id),
    paidByUserId: text('paid_by_user_id')
      .notNull()
      .references(() => users.id),
    reservationId: text('reservation_id').references(() => travelReservations.id),
    transactionId: text('transaction_id').references((): AnySQLiteColumn => financeTransactions.id),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('travel_expenses_trip_idx').on(t.tripId, t.day, t.id).where(notDeletedSql),
    index('travel_expenses_category_idx').on(t.tripId, t.category).where(notDeletedSql),
    uniqueIndex('travel_expenses_reservation_uq')
      .on(t.reservationId)
      .where(sql`"reservation_id" is not null and "deleted_at" is null`),
    uniqueIndex('travel_expenses_transaction_uq')
      .on(t.transactionId)
      .where(sql`"transaction_id" is not null and "deleted_at" is null`),
    index('travel_expenses_payer_idx').on(t.tripId, t.paidByUserId).where(notDeletedSql),
    enumCheck('travel_expenses_category_ck', 'category', TRAVEL_BUDGET_CATEGORIES),
    enumCheck('travel_expenses_source_ck', 'rate_source', TRAVEL_RATE_SOURCES),
    check('travel_expenses_amount_ck', sql`"amount_minor" >= 1`),
    check('travel_expenses_rate_ck', sql`"rate_scaled" >= 1`),
    check('travel_expenses_brl_ck', sql`"brl_cents" >= 1 and "brl_cents" <= 99999999999`),
  ],
);

export const travelBudgets = sqliteTable(
  'travel_budgets',
  {
    ...baseColumns(),
    tripId: text('trip_id')
      .notNull()
      .references(() => travelTrips.id),
    category: text('category', { enum: TRAVEL_BUDGET_CATEGORIES }).notNull(),
    plannedCents: integer('planned_cents').notNull().default(0),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    uniqueIndex('travel_budgets_uq').on(t.tripId, t.category).where(notDeletedSql),
    enumCheck('travel_budgets_category_ck', 'category', TRAVEL_BUDGET_CATEGORIES),
    check(
      'travel_budgets_planned_ck',
      sql`"planned_cents" >= 0 and "planned_cents" <= 99999999999`,
    ),
  ],
);

export const travelRates = sqliteTable(
  'travel_rates',
  {
    ...baseColumns(),
    currency: text('currency', { enum: TRAVEL_CURRENCIES }).notNull(),
    day: text('day').notNull(),
    rateScaled: integer('rate_scaled').notNull(),
    source: text('source', { enum: TRAVEL_RATE_FETCH_SOURCES }).notNull(),
    fetchedAt: integer('fetched_at').notNull(),
  },
  (t) => [
    uniqueIndex('travel_rates_uq').on(t.userId, t.currency, t.day).where(notDeletedSql),
    currencyCheck('travel_rates_currency_ck', 'currency'),
    enumCheck('travel_rates_source_ck', 'source', TRAVEL_RATE_FETCH_SOURCES),
    check('travel_rates_rate_ck', sql`"rate_scaled" >= 1`),
  ],
);

export const travelChecklistTemplates = sqliteTable(
  'travel_checklist_templates',
  {
    ...baseColumns(),
    name: text('name').notNull(),
    position: integer('position').notNull().default(0),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('travel_checklist_templates_pos_idx').on(t.userId, t.position).where(notDeletedSql),
  ],
);

export const travelChecklistTemplateItems = sqliteTable(
  'travel_checklist_template_items',
  {
    ...baseColumns(),
    templateId: text('template_id')
      .notNull()
      .references(() => travelChecklistTemplates.id),
    title: text('title').notNull(),
    position: integer('position').notNull().default(0),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('travel_checklist_template_items_idx').on(t.templateId, t.position).where(notDeletedSql),
  ],
);

export const travelChecklists = sqliteTable(
  'travel_checklists',
  {
    ...baseColumns(),
    tripId: text('trip_id')
      .notNull()
      .references(() => travelTrips.id),
    templateId: text('template_id').references(() => travelChecklistTemplates.id),
    name: text('name').notNull(),
    position: integer('position').notNull().default(0),
    checkedCount: integer('checked_count').notNull().default(0),
    itemCount: integer('item_count').notNull().default(0),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [index('travel_checklists_trip_idx').on(t.tripId, t.position).where(notDeletedSql)],
);

export const travelChecklistItems = sqliteTable(
  'travel_checklist_items',
  {
    ...baseColumns(),
    checklistId: text('checklist_id')
      .notNull()
      .references(() => travelChecklists.id),
    title: text('title').notNull(),
    checked: integer('checked', { mode: 'boolean' }).notNull().default(false),
    position: integer('position').notNull().default(0),
    taskId: text('task_id'),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('travel_checklist_items_idx').on(t.checklistId, t.position).where(notDeletedSql),
    check('travel_checklist_items_checked_ck', sql`"checked" in (0, 1)`),
  ],
);

export const travelPhotos = sqliteTable(
  'travel_photos',
  {
    ...baseColumns(),
    tripId: text('trip_id')
      .notNull()
      .references(() => travelTrips.id),
    fileId: text('file_id')
      .notNull()
      .references(() => files.id),
    position: integer('position').notNull().default(0),
    caption: text('caption'),
    takenDay: text('taken_day'),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    uniqueIndex('travel_photos_uq').on(t.tripId, t.fileId).where(notDeletedSql),
    index('travel_photos_pos_idx').on(t.tripId, t.position).where(notDeletedSql),
  ],
);

export const travelPlaces = sqliteTable(
  'travel_places',
  {
    ...baseColumns(),
    name: text('name').notNull(),
    city: text('city').notNull(),
    country: text('country').notNull(),
    countryCode: text('country_code'),
    latE6: integer('lat_e6'),
    lonE6: integer('lon_e6'),
    note: text('note'),
    kind: text('kind', { enum: TRAVEL_PLACE_KINDS }).notNull(),
    tripId: text('trip_id').references(() => travelTrips.id),
    itineraryItemId: text('itinerary_item_id').references(() => travelItineraryItems.id),
    visitedDay: text('visited_day'),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('travel_places_kind_idx').on(t.userId, t.kind, t.name).where(notDeletedSql),
    index('travel_places_country_idx')
      .on(t.userId, t.countryCode)
      .where(sql`"country_code" is not null and "deleted_at" is null`),
    index('travel_places_trip_idx')
      .on(t.tripId)
      .where(sql`"trip_id" is not null and "deleted_at" is null`),
    enumCheck('travel_places_kind_ck', 'kind', TRAVEL_PLACE_KINDS),
    check('travel_places_visited_ck', sql`"kind" = 'wish' or "visited_day" is not null`),
    check(
      'travel_places_lat_ck',
      sql`"lat_e6" is null or ("lat_e6" >= -90000000 and "lat_e6" <= 90000000)`,
    ),
    check(
      'travel_places_lon_ck',
      sql`"lon_e6" is null or ("lon_e6" >= -180000000 and "lon_e6" <= 180000000)`,
    ),
  ],
);

export const travelCompanions = sqliteTable(
  'travel_companions',
  {
    ...baseColumns(),
    tripId: text('trip_id')
      .notNull()
      .references(() => travelTrips.id),
    personId: text('person_id')
      .notNull()
      .references(() => people.id),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    uniqueIndex('travel_companions_uq').on(t.userId, t.tripId, t.personId).where(notDeletedSql),
    index('travel_companions_person_idx').on(t.userId, t.personId, t.tripId).where(notDeletedSql),
  ],
);

export type TravelTrip = typeof travelTrips.$inferSelect;
export type NewTravelTrip = typeof travelTrips.$inferInsert;
export type TravelStop = typeof travelStops.$inferSelect;
export type NewTravelStop = typeof travelStops.$inferInsert;
export type TravelItineraryItem = typeof travelItineraryItems.$inferSelect;
export type NewTravelItineraryItem = typeof travelItineraryItems.$inferInsert;
export type TravelReservation = typeof travelReservations.$inferSelect;
export type NewTravelReservation = typeof travelReservations.$inferInsert;
export type TravelExpense = typeof travelExpenses.$inferSelect;
export type NewTravelExpense = typeof travelExpenses.$inferInsert;
export type TravelBudget = typeof travelBudgets.$inferSelect;
export type NewTravelBudget = typeof travelBudgets.$inferInsert;
export type TravelRate = typeof travelRates.$inferSelect;
export type NewTravelRate = typeof travelRates.$inferInsert;
export type TravelChecklistTemplate = typeof travelChecklistTemplates.$inferSelect;
export type NewTravelChecklistTemplate = typeof travelChecklistTemplates.$inferInsert;
export type TravelChecklistTemplateItem = typeof travelChecklistTemplateItems.$inferSelect;
export type NewTravelChecklistTemplateItem = typeof travelChecklistTemplateItems.$inferInsert;
export type TravelChecklist = typeof travelChecklists.$inferSelect;
export type NewTravelChecklist = typeof travelChecklists.$inferInsert;
export type TravelChecklistItem = typeof travelChecklistItems.$inferSelect;
export type NewTravelChecklistItem = typeof travelChecklistItems.$inferInsert;
export type TravelPhoto = typeof travelPhotos.$inferSelect;
export type NewTravelPhoto = typeof travelPhotos.$inferInsert;
export type TravelPlace = typeof travelPlaces.$inferSelect;
export type NewTravelPlace = typeof travelPlaces.$inferInsert;
export type TravelCompanion = typeof travelCompanions.$inferSelect;
export type NewTravelCompanion = typeof travelCompanions.$inferInsert;
