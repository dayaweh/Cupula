import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { baseColumns } from './base.ts';
import { enumCheck } from './columns.ts';
import type { JsonObject } from './columns.ts';

export const REMINDER_STATUSES = ['pending', 'fired', 'done', 'dismissed'] as const;
export type ReminderStatus = (typeof REMINDER_STATUSES)[number];

export const JOB_STATUSES = ['pending', 'running', 'done', 'failed'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const BACKUP_KINDS = ['auto', 'manual', 'pre_migration'] as const;
export type BackupKind = (typeof BACKUP_KINDS)[number];

export const reminders = sqliteTable(
  'reminders',
  {
    ...baseColumns(),
    // Nulos quando o lembrete não está preso a nenhuma entidade.
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    // Bloco do documento ao qual o lembrete está preso (`entity_type = 'page'`).
    blockId: text('block_id'),
    title: text('title').notNull(),
    dueAt: integer('due_at').notNull(),
    // Início da ocorrência do item (evento, tarefa ou rotina) que gerou o lembrete;
    // nulo nos lembretes avulsos e de bloco da fase 0 (fase 2, 2.11 e 2.12).
    occurrenceAt: integer('occurrence_at'),
    rrule: text('rrule'),
    status: text('status', { enum: REMINDER_STATUSES }).notNull().default('pending'),
    snoozedUntil: integer('snoozed_until'),
  },
  (t) => [
    // Sem `user_id` na frente: o agendador varre os vencidos de todos os usuários.
    index('reminders_status_due_idx').on(t.status, t.dueAt),
    // Começa por `user_id` e também atende às consultas por usuário.
    index('reminders_entity_idx').on(t.userId, t.entityType, t.entityId),
    index('reminders_block_idx').on(t.userId, t.entityType, t.entityId, t.blockId),
    // Uma linha por ocorrência de item (2.11): o job do horizonte recria as pendentes
    // sem duplicar. Lembrete avulso tem `occurrence_at` nulo e fica fora do índice.
    uniqueIndex('reminders_occurrence_uq')
      .on(t.userId, t.entityType, t.entityId, t.occurrenceAt, t.dueAt)
      .where(sql`"occurrence_at" is not null and "deleted_at" is null`),
    enumCheck('reminders_status_ck', 'status', REMINDER_STATUSES),
  ],
);

export const notifications = sqliteTable(
  'notifications',
  {
    ...baseColumns(),
    reminderId: text('reminder_id').references(() => reminders.id),
    title: text('title').notNull(),
    body: text('body'),
    link: text('link'),
    readAt: integer('read_at'),
  },
  (t) => [
    index('notifications_user_read_idx').on(t.userId, t.readAt),
    index('notifications_reminder_idx').on(t.reminderId),
  ],
);

export const jobs = sqliteTable(
  'jobs',
  {
    ...baseColumns(),
    kind: text('kind').notNull(),
    payloadJson: text('payload_json', { mode: 'json' }).$type<JsonObject>(),
    runAt: integer('run_at').notNull(),
    status: text('status', { enum: JOB_STATUSES }).notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    lockedAt: integer('locked_at'),
    finishedAt: integer('finished_at'),
  },
  (t) => [
    index('jobs_user_idx').on(t.userId),
    index('jobs_status_run_idx').on(t.status, t.runAt),
    enumCheck('jobs_status_ck', 'status', JOB_STATUSES),
  ],
);

export const backups = sqliteTable(
  'backups',
  {
    ...baseColumns(),
    path: text('path').notNull(),
    size: integer('size').notNull(),
    sha256: text('sha256').notNull(),
    kind: text('kind', { enum: BACKUP_KINDS }).notNull(),
    verifiedAt: integer('verified_at'),
  },
  (t) => [
    index('backups_user_idx').on(t.userId),
    enumCheck('backups_kind_ck', 'kind', BACKUP_KINDS),
  ],
);

export type Reminder = typeof reminders.$inferSelect;
export type NewReminder = typeof reminders.$inferInsert;
export type Notification = typeof notifications.$inferSelect;
export type NewNotification = typeof notifications.$inferInsert;
export type Job = typeof jobs.$inferSelect;
export type NewJob = typeof jobs.$inferInsert;
export type Backup = typeof backups.$inferSelect;
export type NewBackup = typeof backups.$inferInsert;
