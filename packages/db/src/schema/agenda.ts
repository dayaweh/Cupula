import { desc, sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { baseColumns } from './base.ts';
import { enumCheck, notDeletedSql } from './columns.ts';
import { lifeAreas } from './relations.ts';
import { pages } from './notes.ts';
import { PALETTES } from './palettes.ts';
import { projectMilestones, projects } from './projects.ts';

export const TASK_UNDATED_DUE_KEY = 8_000_000_000_000_000;

export const CALENDAR_PALETTES = PALETTES;
export type CalendarPalette = (typeof CALENDAR_PALETTES)[number];

export const AGENDA_ORIGINS = ['local', 'google'] as const;
export type AgendaOrigin = (typeof AGENDA_ORIGINS)[number];

export const EVENT_STATUSES = ['confirmed', 'tentative', 'cancelled'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const EVENT_EXCEPTION_KINDS = ['override', 'cancelled'] as const;
export type EventExceptionKind = (typeof EVENT_EXCEPTION_KINDS)[number];

export const TASK_PRIORITIES = ['none', 'low', 'medium', 'high'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_STATUSES = ['open', 'done', 'cancelled'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const calendars = sqliteTable(
  'calendars',
  {
    ...baseColumns(),
    name: text('name').notNull(),
    palette: text('palette', { enum: CALENDAR_PALETTES }).notNull(),
    position: integer('position').notNull().default(0),
    isVisible: integer('is_visible', { mode: 'boolean' }).notNull().default(true),
    isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
    origin: text('origin', { enum: AGENDA_ORIGINS }).notNull().default('local'),
    googleCalendarId: text('google_calendar_id'),
  },
  (t) => [
    index('calendars_pos_idx').on(t.userId, t.position).where(notDeletedSql),
    index('calendars_google_idx')
      .on(t.userId, t.googleCalendarId)
      .where(sql`"google_calendar_id" is not null and "deleted_at" is null`),
    enumCheck('calendars_palette_ck', 'palette', CALENDAR_PALETTES),
    enumCheck('calendars_origin_ck', 'origin', AGENDA_ORIGINS),
  ],
);

export const events = sqliteTable(
  'events',
  {
    ...baseColumns(),
    calendarId: text('calendar_id')
      .notNull()
      .references(() => calendars.id),
    title: text('title').notNull(),
    description: text('description'),
    location: text('location'),
    linkUrl: text('link_url'),
    allDay: integer('all_day', { mode: 'boolean' }).notNull().default(false),
    startAt: integer('start_at').notNull(),
    endAt: integer('end_at').notNull(),
    startDate: text('start_date'),
    endDate: text('end_date'),
    timeZone: text('time_zone').notNull(),
    travelMinutes: integer('travel_minutes'),
    rrule: text('rrule'),
    reminderMinutes: text('reminder_minutes', { mode: 'json' }).$type<readonly number[]>(),
    pageId: text('page_id').references(() => pages.id),
    status: text('status', { enum: EVENT_STATUSES }).notNull().default('confirmed'),
    revision: integer('revision').notNull().default(1),
    origin: text('origin', { enum: AGENDA_ORIGINS }).notNull().default('local'),
    googleEventId: text('google_event_id'),
    googleEtag: text('google_etag'),
    googleRecurringEventId: text('google_recurring_event_id'),
    externalUpdatedAt: integer('external_updated_at'),
    googleSyncHash: text('google_sync_hash'),
    taskId: text('task_id').references(() => tasks.id),
    taskOccurrenceAt: integer('task_occurrence_at'),
  },
  (t) => [
    index('events_range_idx').on(t.userId, t.startAt, t.id).where(notDeletedSql),
    index('events_calendar_idx').on(t.userId, t.calendarId, t.startAt).where(notDeletedSql),
    index('events_series_idx')
      .on(t.userId, t.startAt)
      .where(sql`"rrule" is not null and "deleted_at" is null`),
    index('events_page_idx')
      .on(t.userId, t.pageId)
      .where(sql`"page_id" is not null and "deleted_at" is null`),
    uniqueIndex('events_google_uq')
      .on(t.userId, t.calendarId, t.googleEventId)
      .where(sql`"google_event_id" is not null and "deleted_at" is null`),
    index('events_task_idx')
      .on(t.userId, t.taskId)
      .where(sql`"task_id" is not null and "deleted_at" is null`),
    enumCheck('events_status_ck', 'status', EVENT_STATUSES),
    enumCheck('events_origin_ck', 'origin', AGENDA_ORIGINS),
  ],
);

export const eventExceptions = sqliteTable(
  'event_exceptions',
  {
    ...baseColumns(),
    eventId: text('event_id')
      .notNull()
      .references(() => events.id),
    recurrenceAt: integer('recurrence_at').notNull(),
    kind: text('kind', { enum: EVENT_EXCEPTION_KINDS }).notNull(),
    startAt: integer('start_at'),
    endAt: integer('end_at'),
    allDay: integer('all_day', { mode: 'boolean' }),
    startDate: text('start_date'),
    endDate: text('end_date'),
    title: text('title'),
    description: text('description'),
    location: text('location'),
    linkUrl: text('link_url'),
    timeZone: text('time_zone'),
    travelMinutes: integer('travel_minutes'),
    status: text('status', { enum: EVENT_STATUSES }),
    googleEventId: text('google_event_id'),
    googleEtag: text('google_etag'),
    googleSyncHash: text('google_sync_hash'),
    // Quem manda nesta exceção. Sem `CHECK` de propósito: acrescentar constraint no SQLite
    // exige reconstruir a tabela, e a 0009 não reconstrói nenhuma (3.3). A lista fechada
    // continua valendo pelo tipo `AgendaOrigin`.
    origin: text('origin', { enum: AGENDA_ORIGINS }).notNull().default('local'),
  },
  (t) => [
    uniqueIndex('event_exceptions_uq').on(t.userId, t.eventId, t.recurrenceAt).where(notDeletedSql),
    index('event_exceptions_event_idx').on(t.userId, t.eventId).where(notDeletedSql),
    enumCheck('event_exceptions_kind_ck', 'kind', EVENT_EXCEPTION_KINDS),
    enumCheck('event_exceptions_status_ck', 'status', EVENT_STATUSES),
  ],
);

export const tasks = sqliteTable(
  'tasks',
  {
    ...baseColumns(),
    title: text('title').notNull(),
    notes: text('notes'),
    dueAt: integer('due_at'),
    dueDate: text('due_date'),
    dueKey: integer('due_key').notNull().default(TASK_UNDATED_DUE_KEY),
    priorityRank: integer('priority_rank').notNull().default(0),
    priority: text('priority', { enum: TASK_PRIORITIES }).notNull().default('none'),
    status: text('status', { enum: TASK_STATUSES }).notNull().default('open'),
    completedAt: integer('completed_at'),
    rrule: text('rrule'),
    reminderOffsetMinutes: integer('reminder_offset_minutes'),
    estimateMinutes: integer('estimate_minutes'),
    parentId: text('parent_id').references((): AnySQLiteColumn => tasks.id),
    position: integer('position').notNull().default(0),
    pageId: text('page_id').references(() => pages.id),
    lifeAreaId: text('life_area_id').references(() => lifeAreas.id),
    projectId: text('project_id').references(() => projects.id),
    milestoneId: text('milestone_id').references(() => projectMilestones.id),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('tasks_order_idx').on(t.userId, t.dueKey, desc(t.priorityRank), t.position, t.id),
    index('tasks_due_idx')
      .on(t.userId, t.dueAt, t.id)
      .where(sql`"status" = 'open' and "deleted_at" is null`),
    index('tasks_due_date_idx')
      .on(t.userId, t.dueDate, t.id)
      .where(sql`"status" = 'open' and "deleted_at" is null`),
    index('tasks_parent_idx').on(t.userId, t.parentId, t.position).where(notDeletedSql),
    index('tasks_open_idx')
      .on(t.userId, t.position, t.id)
      .where(sql`"status" = 'open' and "deleted_at" is null`),
    index('tasks_page_idx')
      .on(t.userId, t.pageId)
      .where(sql`"page_id" is not null and "deleted_at" is null`),
    index('tasks_project_idx')
      .on(t.userId, t.projectId)
      .where(sql`"project_id" is not null and "deleted_at" is null`),
    index('tasks_project_order_idx')
      .on(t.projectId, t.milestoneId, t.position, t.id)
      .where(sql`"project_id" is not null and "deleted_at" is null`),
    enumCheck('tasks_priority_ck', 'priority', TASK_PRIORITIES),
    enumCheck('tasks_status_ck', 'status', TASK_STATUSES),
  ],
);

export const taskCompletions = sqliteTable(
  'task_completions',
  {
    ...baseColumns(),
    taskId: text('task_id')
      .notNull()
      .references(() => tasks.id),
    occurrenceAt: integer('occurrence_at').notNull(),
    completedAt: integer('completed_at').notNull(),
  },
  (t) => [
    uniqueIndex('task_completions_uq').on(t.userId, t.taskId, t.occurrenceAt).where(notDeletedSql),
  ],
);

export const routines = sqliteTable(
  'routines',
  {
    ...baseColumns(),
    title: text('title').notNull(),
    icon: text('icon'),
    startTime: text('start_time').notNull(),
    durationMinutes: integer('duration_minutes').notNull().default(60),
    daysOfWeek: text('days_of_week').notNull(),
    reminderOffsetMinutes: integer('reminder_offset_minutes'),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    pageId: text('page_id').references(() => pages.id),
    position: integer('position').notNull().default(0),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('routines_pos_idx').on(t.userId, t.position).where(notDeletedSql),
    index('routines_page_idx')
      .on(t.userId, t.pageId)
      .where(sql`"page_id" is not null and "deleted_at" is null`),
  ],
);

export const routineSteps = sqliteTable(
  'routine_steps',
  {
    ...baseColumns(),
    routineId: text('routine_id')
      .notNull()
      .references(() => routines.id),
    title: text('title').notNull(),
    durationMinutes: integer('duration_minutes'),
    position: integer('position').notNull().default(0),
  },
  (t) => [
    index('routine_steps_pos_idx').on(t.userId, t.routineId, t.position).where(notDeletedSql),
  ],
);

export const routineChecks = sqliteTable(
  'routine_checks',
  {
    ...baseColumns(),
    routineId: text('routine_id')
      .notNull()
      .references(() => routines.id),
    stepId: text('step_id')
      .notNull()
      .references(() => routineSteps.id),
    day: text('day').notNull(),
    checkedAt: integer('checked_at').notNull(),
  },
  (t) => [
    uniqueIndex('routine_checks_uq').on(t.userId, t.stepId, t.day).where(notDeletedSql),
    index('routine_checks_day_idx').on(t.userId, t.day).where(notDeletedSql),
  ],
);

export type Calendar = typeof calendars.$inferSelect;
export type NewCalendar = typeof calendars.$inferInsert;
export type CalendarEvent = typeof events.$inferSelect;
export type NewCalendarEvent = typeof events.$inferInsert;
export type EventException = typeof eventExceptions.$inferSelect;
export type NewEventException = typeof eventExceptions.$inferInsert;
export type Task = typeof tasks.$inferSelect;
export type NewTask = typeof tasks.$inferInsert;
export type TaskCompletion = typeof taskCompletions.$inferSelect;
export type NewTaskCompletion = typeof taskCompletions.$inferInsert;
export type Routine = typeof routines.$inferSelect;
export type NewRoutine = typeof routines.$inferInsert;
export type RoutineStep = typeof routineSteps.$inferSelect;
export type NewRoutineStep = typeof routineSteps.$inferInsert;
export type RoutineCheck = typeof routineChecks.$inferSelect;
export type NewRoutineCheck = typeof routineChecks.$inferInsert;
