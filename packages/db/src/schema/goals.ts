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

/**
 * Metas e Hábitos (fase 4, seção 3.1 do contrato). Só tabelas novas: a `0010` não
 * reconstrói nenhuma tabela existente e não faz backfill (3.3). Hábito é modelo próprio
 * (ADR 0010): `habits` guarda a definição e `habit_logs` o valor de cada dia, uma linha
 * por hábito por dia.
 */

/** Caixa (feito/não feito) ou quantidade com meta diária (2.3). */
export const HABIT_KINDS = ['check', 'quantity'] as const;
export type HabitKind = (typeof HABIT_KINDS)[number];

/** Lista fechada da frequência (2.4): todo dia, dias marcados ou X vezes por semana. */
export const HABIT_FREQUENCIES = ['daily', 'weekdays', 'weekly'] as const;
export type HabitFrequency = (typeof HABIT_FREQUENCIES)[number];

/** Tipos de meta (2.6). */
export const GOAL_KINDS = ['numeric', 'boolean', 'milestones'] as const;
export type GoalKind = (typeof GOAL_KINDS)[number];

/**
 * De onde vem o progresso; a fase 6 acrescenta `project` por migração (2.8). A fase 5
 * acrescentou `finance` (2.7): o `CHECK` fechado da `0010` exigiu reconstruir `goals` na
 * `0011`, porque o SQLite não altera `CHECK` no lugar (3.2). A fase 6 reconstrói de novo
 * para aceitar `project` e ganhar `project_id`.
 */
export const GOAL_SOURCES = ['manual', 'habit', 'finance', 'project'] as const;
export type GoalSource = (typeof GOAL_SOURCES)[number];

/** Como uma meta por hábito lê o histórico: soma das quantidades ou dias cumpridos (2.6). */
export const GOAL_HABIT_METRICS = ['sum', 'days'] as const;
export type GoalHabitMetric = (typeof GOAL_HABIT_METRICS)[number];

/**
 * Como uma meta financeira lê as contas ligadas (fase 5, 2.7): saldo somado hoje ou o que
 * entrou líquido nelas desde o início da meta. Os valores da fonte chegam em centavos.
 */
export const GOAL_FINANCE_METRICS = ['balance', 'saved'] as const;
export type GoalFinanceMetric = (typeof GOAL_FINANCE_METRICS)[number];

/**
 * Hábito do checklist diário (2.1 e 2.4). `target`, `unit` e `step` só existem em
 * `quantity`; `days_of_week` só em `weekdays` e `times_per_week` só em `weekly` — as
 * invariantes entre colunas ficam no serviço. `archived_at` arquiva sem perder histórico.
 */
export const habits = sqliteTable(
  'habits',
  {
    ...baseColumns(),
    title: text('title').notNull(),
    icon: text('icon'),
    lifeAreaId: text('life_area_id').references(() => lifeAreas.id),
    kind: text('kind', { enum: HABIT_KINDS }).notNull(),
    // Quantidade: > 0 e ≤ 1 000 000; caixa: nulo. `step` é o incremento do toque.
    target: real('target'),
    unit: text('unit'),
    step: real('step'),
    frequency: text('frequency', { enum: HABIT_FREQUENCIES }).notNull(),
    // Dígitos 0–6 separados por vírgula, como em `routines.days_of_week`.
    daysOfWeek: text('days_of_week'),
    timesPerWeek: integer('times_per_week'),
    reminderTime: text('reminder_time'),
    // Dia local `AAAA-MM-DD` (2.2), como em `routine_checks.day`.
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

/**
 * Valor de um hábito num dia (2.1 e 2.3): uma linha por hábito por dia, apagada
 * logicamente quando o valor volta a zero. `value` é 0/1 em caixa e a soma do dia em
 * quantidade; o serviço incrementa no banco, nunca lê-e-grava no cliente.
 */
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

/**
 * Meta (2.6). `numeric` usa `start_value`/`target_value`; `boolean` e `milestones` os
 * deixam nulos. `source` diz de onde vem o progresso; a meta por hábito aponta para
 * `habits` e escolhe a métrica em `habit_metric`, e a financeira escolhe em
 * `finance_metric` (fase 5, 2.7) as contas ligadas em `goal_finance_accounts`.
 */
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
    // Só na fonte `finance` (fase 5, 2.7); a coerência com `source` é do serviço.
    financeMetric: text('finance_metric', { enum: GOAL_FINANCE_METRICS }),
    // Só na fonte `project` (fase 6, 2.8); a coerência com `source` é do serviço.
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
    // O registro de hábito precisa achar as metas ligadas (I4) sem varrer a tabela.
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

/**
 * Registro de progresso de uma meta `manual` (2.6). Vários no mesmo dia são permitidos;
 * vale o último por `created_at`. Por isso o índice não é único.
 */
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

/** Marco de uma meta `milestones` (2.6): título, prazo opcional e quando foi concluído. */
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

/**
 * Nota de uma área da vida num mês (2.7): uma avaliação por mês (`AAAA-MM`), com nota
 * inteira de 0 a 10 e nota de texto opcional. O histórico guarda `life_area_id`; o nome
 * vem da área mesmo depois da exclusão lógica.
 */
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
