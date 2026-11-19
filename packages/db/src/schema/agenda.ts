import { desc, sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { baseColumns } from './base.ts';
import { enumCheck, notDeletedSql } from './columns.ts';
import { lifeAreas } from './relations.ts';
import { pages } from './notes.ts';
import { PALETTES } from './palettes.ts';
import { projectMilestones, projects } from './projects.ts';

/**
 * Sentinela de ordenação das tarefas sem data: ficam no fim de todas as listas. É o
 * `due_key` de quem não tem prazo e o valor padrão da coluna na migração.
 */
export const TASK_UNDATED_DUE_KEY = 8_000_000_000_000_000;

/** Paletas do design system (fase 2, 2.3). O front aplica `data-area="<paleta>"`. */
export const CALENDAR_PALETTES = PALETTES;
export type CalendarPalette = (typeof CALENDAR_PALETTES)[number];

/** Quem manda no registro: o app (`local`) ou o Google (fase 3). */
export const AGENDA_ORIGINS = ['local', 'google'] as const;
export type AgendaOrigin = (typeof AGENDA_ORIGINS)[number];

export const EVENT_STATUSES = ['confirmed', 'tentative', 'cancelled'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

/** `moved` é um `override` com `start_at` diferente de `recurrence_at` (2.1). */
export const EVENT_EXCEPTION_KINDS = ['override', 'cancelled'] as const;
export type EventExceptionKind = (typeof EVENT_EXCEPTION_KINDS)[number];

export const TASK_PRIORITIES = ['none', 'low', 'medium', 'high'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_STATUSES = ['open', 'done', 'cancelled'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/**
 * Calendário do usuário (fase 2, 3.1). As colunas do Google nascem nulas; a fase 3
 * só acrescenta a conta e o adaptador, sem reconstruir esta tabela (2.15).
 */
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

/**
 * Série de evento (ou evento único), fase 2, 2.1. `start_at`/`end_at` são sempre
 * preenchidos; em dia inteiro eles derivam de `start_date`/`end_date` (2.2).
 */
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
    // Nulo = evento único; preenchido = série expandida na leitura.
    rrule: text('rrule'),
    // Até 3 offsets, ordenados e sem repetição (2.11).
    reminderMinutes: text('reminder_minutes', { mode: 'json' }).$type<readonly number[]>(),
    pageId: text('page_id').references(() => pages.id),
    status: text('status', { enum: EVENT_STATUSES }).notNull().default('confirmed'),
    revision: integer('revision').notNull().default(1),
    origin: text('origin', { enum: AGENDA_ORIGINS }).notNull().default('local'),
    googleEventId: text('google_event_id'),
    googleEtag: text('google_etag'),
    googleRecurringEventId: text('google_recurring_event_id'),
    externalUpdatedAt: integer('external_updated_at'),
    // Fase 3 (2.5 e 2.7): hash do conteúdo enviável; decide "precisa enviar?" e corta o laço.
    googleSyncHash: text('google_sync_hash'),
    // Fase 6 (3.2): bloco de tempo ligado à tarefa. Só a rota de bloco preenche; o
    // `POST /events` genérico nunca aceita `taskId` (2.7).
    taskId: text('task_id').references(() => tasks.id),
    /** Ocorrência da tarefa no momento da criação do bloco (`due_at` ou meia-noite local). */
    taskOccurrenceAt: integer('task_occurrence_at'),
  },
  (t) => [
    // Faixa e ordenação do feed: um único caminho de índice para `start_at`.
    index('events_range_idx').on(t.userId, t.startAt, t.id).where(notDeletedSql),
    index('events_calendar_idx').on(t.userId, t.calendarId, t.startAt).where(notDeletedSql),
    // Achar séries que começaram antes da janela pedida.
    index('events_series_idx')
      .on(t.userId, t.startAt)
      .where(sql`"rrule" is not null and "deleted_at" is null`),
    index('events_page_idx')
      .on(t.userId, t.pageId)
      .where(sql`"page_id" is not null and "deleted_at" is null`),
    // 2.15: um evento do Google só entra uma vez por calendário. O `google_calendar_id`
    // do contrato vive em `calendars`; aqui a coluna local equivalente é `calendar_id`.
    uniqueIndex('events_google_uq')
      .on(t.userId, t.calendarId, t.googleEventId)
      .where(sql`"google_event_id" is not null and "deleted_at" is null`),
    // Fase 6 (3.2): blocos de uma tarefa, por dono.
    index('events_task_idx')
      .on(t.userId, t.taskId)
      .where(sql`"task_id" is not null and "deleted_at" is null`),
    enumCheck('events_status_ck', 'status', EVENT_STATUSES),
    enumCheck('events_origin_ck', 'origin', AGENDA_ORIGINS),
  ],
);

/**
 * Ocorrência alterada ou cancelada de uma série (2.1). `recurrence_at` é o início
 * **original** da ocorrência pela regra; campo nulo em `override` herda da série.
 */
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
    // Fase 3 (3.2): exceção é um evento próprio no Google e ganha identidade remota.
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
    // `status` é nulo = herda; o `CHECK` deixa NULL passar, como o SQLite já faz.
    enumCheck('event_exceptions_status_ck', 'status', EVENT_STATUSES),
  ],
);

/**
 * Tarefa (2.4). No máximo um entre `due_at` e `due_date` é preenchido — invariante
 * do serviço, não do banco. Fase 6 (3.2): `project_id` deixa de ser texto sem FK e
 * aponta para `projects`; `milestone_id` aponta para `project_milestones` e só existe
 * com projeto. A `0013` reconstrói a tabela para ganhar as FKs.
 *
 * `due_key` e `priority_rank` são **chaves de ordenação materializadas** (REV-2-05): o
 * serviço as preenche na escrita e a lista ordena e pagina por colunas simples, que um
 * índice cobre. A ordenação por expressão (`coalesce(due_at, strftime(...))` e o `case` da
 * prioridade) obrigava o SQLite a ler todas as tarefas do usuário e ordenar em memória.
 */
export const tasks = sqliteTable(
  'tasks',
  {
    ...baseColumns(),
    title: text('title').notNull(),
    notes: text('notes'),
    dueAt: integer('due_at'),
    dueDate: text('due_date'),
    /** `due_at`, ou a meia-noite UTC do `due_date`, ou o sentinela das sem data. */
    dueKey: integer('due_key').notNull().default(TASK_UNDATED_DUE_KEY),
    /** `high=3`, `medium=2`, `low=1`, `none=0`: a ordem da lista, não o texto do enum. */
    priorityRank: integer('priority_rank').notNull().default(0),
    priority: text('priority', { enum: TASK_PRIORITIES }).notNull().default('none'),
    status: text('status', { enum: TASK_STATUSES }).notNull().default('open'),
    completedAt: integer('completed_at'),
    rrule: text('rrule'),
    // Deslocamento do lembrete da tarefa, em minutos antes do prazo (2.11); nulo = sem aviso.
    reminderOffsetMinutes: integer('reminder_offset_minutes'),
    estimateMinutes: integer('estimate_minutes'),
    parentId: text('parent_id').references((): AnySQLiteColumn => tasks.id),
    position: integer('position').notNull().default(0),
    pageId: text('page_id').references(() => pages.id),
    lifeAreaId: text('life_area_id').references(() => lifeAreas.id),
    projectId: text('project_id').references(() => projects.id),
    // O marco é do mesmo projeto; a coerência fica no serviço (2.6).
    milestoneId: text('milestone_id').references(() => projectMilestones.id),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    // Ordem e cursor da lista (5.3) numa chave só: prazo, prioridade desc, posição e id.
    // Não é parcial porque a visão `all` também ordena por ela (REV-2-05).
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
    // Fase 6 (3.2): ordem dentro do grupo `(projeto, marco)`.
    index('tasks_project_order_idx')
      .on(t.projectId, t.milestoneId, t.position, t.id)
      .where(sql`"project_id" is not null and "deleted_at" is null`),
    enumCheck('tasks_priority_ck', 'priority', TASK_PRIORITIES),
    enumCheck('tasks_status_ck', 'status', TASK_STATUSES),
  ],
);

/** Histórico de conclusão de tarefa; base dos hábitos (fase 4) e de projetos (fase 6). */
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

/** Rotina do dia (2.5): bloco de horário com passos marcáveis por dia. */
export const routines = sqliteTable(
  'routines',
  {
    ...baseColumns(),
    title: text('title').notNull(),
    icon: text('icon'),
    startTime: text('start_time').notNull(),
    durationMinutes: integer('duration_minutes').notNull().default(60),
    // Dígitos 0–6 separados por vírgula, ex. `1,2,3,4,5`.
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

/** Passo marcado num dia (`AAAA-MM-DD` no fuso do usuário). */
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
