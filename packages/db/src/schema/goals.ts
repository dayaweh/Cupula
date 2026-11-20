import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { baseColumns } from './base.ts';
import { enumCheck, notDeletedSql } from './columns.ts';
import { lifeAreas } from './relations.ts';
import { pages } from './notes.ts';
import { projects } from './projects.ts';

export const HABIT_KINDS = ['check', 'quantity'] as const;
export type HabitKind = (typeof HABIT_KINDS)[number];

export const HABIT_FREQUENCIES = ['daily', 'weekdays', 'weekly'] as const;
export type HabitFrequency = (typeof HABIT_FREQUENCIES)[number];

export const GOAL_KINDS = ['numeric', 'boolean', 'milestones'] as const;
export type GoalKind = (typeof GOAL_KINDS)[number];

export const GOAL_SOURCES = ['manual', 'habit', 'finance', 'project'] as const;
export type GoalSource = (typeof GOAL_SOURCES)[number];

export const GOAL_HABIT_METRICS = ['sum', 'days'] as const;
export type GoalHabitMetric = (typeof GOAL_HABIT_METRICS)[number];

export const GOAL_FINANCE_METRICS = ['balance', 'saved'] as const;
export type GoalFinanceMetric = (typeof GOAL_FINANCE_METRICS)[number];

export const habits = sqliteTable(
  'habits',
  {
    ...baseColumns(),
    title: text('title').notNull(),
    icon: text('icon'),
    lifeAreaId: text('life_area_id').references(() => lifeAreas.id),
    kind: text('kind', { enum: HABIT_KINDS }).notNull(),
    target: real('target'),
    unit: text('unit'),
    step: real('step'),
    frequency: text('frequency', { enum: HABIT_FREQUENCIES }).notNull(),
    daysOfWeek: text('days_of_week'),
    timesPerWeek: integer('times_per_week'),
    reminderTime: text('reminder_time'),
    startDay: text('start_day').notNull(),
    archivedAt: integer('archived_at'),
    pageId: text('page_id').references(() => pages.id),
    position: integer('position').notNull().default(0),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('habits_pos_idx').on(t.userId, t.position).where(notDeletedSql),
    index('habits_page_idx')
      .on(t.userId, t.pageId)
      .where(sql`"page_id" is not null and "deleted_at" is null`),
    enumCheck('habits_kind_ck', 'kind', HABIT_KINDS),
    enumCheck('habits_frequency_ck', 'frequency', HABIT_FREQUENCIES),
  ],
);

export const habitLogs = sqliteTable(
  'habit_logs',
  {
    ...baseColumns(),
    habitId: text('habit_id')
      .notNull()
      .references(() => habits.id),
    day: text('day').notNull(),
    value: real('value').notNull(),
  },
  (t) => [
    uniqueIndex('habit_logs_uq').on(t.userId, t.habitId, t.day).where(notDeletedSql),
    index('habit_logs_day_idx').on(t.userId, t.day).where(notDeletedSql),
    check('habit_logs_value_ck', sql`"value" >= 0`),
  ],
);

export const goals = sqliteTable(
  'goals',
  {
    ...baseColumns(),
    title: text('title').notNull(),
    description: text('description'),
    lifeAreaId: text('life_area_id').references(() => lifeAreas.id),
    kind: text('kind', { enum: GOAL_KINDS }).notNull(),
    unit: text('unit'),
    startValue: real('start_value'),
    targetValue: real('target_value'),
    source: text('source', { enum: GOAL_SOURCES }).notNull().default('manual'),
    habitId: text('habit_id').references(() => habits.id),
    // Sem `CHECK`: a lista fechada vale pelo tipo, e acrescentar constraint no SQLite
    // exigiria reconstruir a tabela (como em `event_exceptions.origin`).
    habitMetric: text('habit_metric', { enum: GOAL_HABIT_METRICS }),
    financeMetric: text('finance_metric', { enum: GOAL_FINANCE_METRICS }),
    projectId: text('project_id').references(() => projects.id),
    startDay: text('start_day').notNull(),
    dueDay: text('due_day'),
    completedAt: integer('completed_at'),
    archivedAt: integer('archived_at'),
    pageId: text('page_id').references(() => pages.id),
    position: integer('position').notNull().default(0),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('goals_pos_idx').on(t.userId, t.position).where(notDeletedSql),
    index('goals_habit_idx')
      .on(t.userId, t.habitId)
      .where(sql`"habit_id" is not null and "deleted_at" is null`),
    index('goals_page_idx')
      .on(t.userId, t.pageId)
      .where(sql`"page_id" is not null and "deleted_at" is null`),
    index('goals_project_idx')
      .on(t.userId, t.projectId)
      .where(sql`"project_id" is not null and "deleted_at" is null`),
    enumCheck('goals_kind_ck', 'kind', GOAL_KINDS),
    enumCheck('goals_source_ck', 'source', GOAL_SOURCES),
  ],
);

export const goalCheckins = sqliteTable(
  'goal_checkins',
  {
    ...baseColumns(),
    goalId: text('goal_id')
      .notNull()
      .references(() => goals.id),
    day: text('day').notNull(),
    value: real('value').notNull(),
    note: text('note'),
  },
  (t) => [index('goal_checkins_day_idx').on(t.userId, t.goalId, t.day).where(notDeletedSql)],
);

export const goalMilestones = sqliteTable(
  'goal_milestones',
  {
    ...baseColumns(),
    goalId: text('goal_id')
      .notNull()
      .references(() => goals.id),
    title: text('title').notNull(),
    dueDay: text('due_day'),
    doneAt: integer('done_at'),
    position: integer('position').notNull().default(0),
  },
  (t) => [index('goal_milestones_pos_idx').on(t.userId, t.goalId, t.position).where(notDeletedSql)],
);

export const lifeWheelScores = sqliteTable(
  'life_wheel_scores',
  {
    ...baseColumns(),
    month: text('month').notNull(),
    lifeAreaId: text('life_area_id')
      .notNull()
      .references(() => lifeAreas.id),
    score: integer('score').notNull(),
    note: text('note'),
  },
  (t) => [
    uniqueIndex('life_wheel_scores_uq').on(t.userId, t.month, t.lifeAreaId).where(notDeletedSql),
    check('life_wheel_scores_score_ck', sql`"score" >= 0 and "score" <= 10`),
  ],
);

export type Habit = typeof habits.$inferSelect;
export type NewHabit = typeof habits.$inferInsert;
export type HabitLog = typeof habitLogs.$inferSelect;
export type NewHabitLog = typeof habitLogs.$inferInsert;
export type Goal = typeof goals.$inferSelect;
export type NewGoal = typeof goals.$inferInsert;
export type GoalCheckin = typeof goalCheckins.$inferSelect;
export type NewGoalCheckin = typeof goalCheckins.$inferInsert;
export type GoalMilestone = typeof goalMilestones.$inferSelect;
export type NewGoalMilestone = typeof goalMilestones.$inferInsert;
export type LifeWheelScore = typeof lifeWheelScores.$inferSelect;
export type NewLifeWheelScore = typeof lifeWheelScores.$inferInsert;
