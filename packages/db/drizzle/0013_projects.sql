-- Projetos (fase 6, seção 3.3). Dentro do backup `pre_migration` de sempre, esta migração:
-- 1. cria as tabelas novas de cúpulas, status, projetos, marcos e áreas por membro;
-- 2. semeia a cúpula pessoal (`Pessoal`, dona `owner`, seis status padrão) para cada
--    usuário vivo que ainda não a tenha, com ids UUIDv7 gerados no SQL e `not exists`
--    para ser idempotente;
-- 3. reconstrói `tasks` para `project_id` ganhar FK e entrar `milestone_id`;
-- 4. acrescenta `task_id`/`task_occurrence_at` em `events` e `cupola_id` em `pages`;
-- 5. reconstrói `goals` para o `CHECK` de `source` aceitar `project` e entrar `project_id`.
--
-- A ordem segue a 3.3: `tasks` antes de `events` (o `task_id` aponta para a tabela final)
-- e as tabelas novas antes de tudo que as referencia. `defer_foreign_keys` é ligado no
-- começo porque a cópia de `tasks` pode trazer a subtarefa antes do pai.
--
-- Quem carrega os dados para as tabelas novas é o domínio (`ensurePersonal` no setup do
-- usuário novo e na abertura do cofre); aqui só a migração do usuário existente. A
-- semeadura reutilizável do domínio fica em `packages/db/src/projects-seed.ts`.
PRAGMA defer_foreign_keys = ON;
--> statement-breakpoint
CREATE TABLE `cupolas` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`name` text NOT NULL,
	`is_personal` integer DEFAULT false NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "cupolas_personal_ck" CHECK("is_personal" in (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cupolas_personal_uq` ON `cupolas` (`user_id`) WHERE "is_personal" = 1 and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `cupolas_name_idx` ON `cupolas` (`user_id`,`name`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `cupola_members` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`cupola_id` text NOT NULL,
	`role` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cupola_id`) REFERENCES `cupolas`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "cupola_members_role_ck" CHECK("role" in ('owner', 'editor', 'viewer'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cupola_members_uq` ON `cupola_members` (`cupola_id`,`user_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `cupola_members_user_idx` ON `cupola_members` (`user_id`,`cupola_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `cupola_members_owner_uq` ON `cupola_members` (`cupola_id`) WHERE "role" = 'owner' and "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `project_statuses` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`cupola_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`palette` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cupola_id`) REFERENCES `cupolas`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "project_statuses_kind_ck" CHECK("kind" in ('not_started', 'active', 'paused', 'done', 'cancelled')),
	CONSTRAINT "project_statuses_palette_ck" CHECK("palette" in ('blue', 'amber', 'orange', 'green', 'violet', 'red', 'teal', 'magenta'))
);
--> statement-breakpoint
CREATE INDEX `project_statuses_pos_idx` ON `project_statuses` (`cupola_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `project_statuses_name_uq` ON `project_statuses` (`cupola_id`,"name" collate nocase) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`cupola_id` text NOT NULL,
	`status_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`icon` text,
	`palette` text NOT NULL,
	`priority` text DEFAULT 'none' NOT NULL,
	`start_day` text,
	`due_day` text,
	`page_id` text,
	`remind_enabled` integer DEFAULT true NOT NULL,
	`manual_progress` integer,
	`closed_at` integer,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cupola_id`) REFERENCES `cupolas`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`status_id`) REFERENCES `project_statuses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "projects_palette_ck" CHECK("palette" in ('blue', 'amber', 'orange', 'green', 'violet', 'red', 'teal', 'magenta')),
	CONSTRAINT "projects_priority_ck" CHECK("priority" in ('none', 'low', 'medium', 'high')),
	CONSTRAINT "projects_due_ck" CHECK("start_day" is null or "due_day" is null or "due_day" >= "start_day"),
	CONSTRAINT "projects_manual_progress_ck" CHECK("manual_progress" is null or ("manual_progress" >= 0 and "manual_progress" <= 100)),
	CONSTRAINT "projects_remind_ck" CHECK("remind_enabled" in (0, 1))
);
--> statement-breakpoint
CREATE INDEX `projects_cupola_idx` ON `projects` (`cupola_id`,`status_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `projects_due_idx` ON `projects` (`cupola_id`,`due_day`) WHERE "due_day" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `projects_closed_idx` ON `projects` (`cupola_id`,`closed_at`) WHERE "closed_at" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `projects_page_uq` ON `projects` (`page_id`) WHERE "page_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `project_milestones` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`project_id` text NOT NULL,
	`title` text NOT NULL,
	`day` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `project_milestones_day_idx` ON `project_milestones` (`project_id`,`day`,`id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `project_member_areas` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`project_id` text NOT NULL,
	`life_area_id` text,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`life_area_id`) REFERENCES `life_areas`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `project_member_areas_uq` ON `project_member_areas` (`project_id`,`user_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `project_member_areas_area_idx` ON `project_member_areas` (`user_id`,`life_area_id`) WHERE "life_area_id" is not null and "deleted_at" is null;--> statement-breakpoint
-- Backfill da cúpula pessoal (3.3 passo 2). Os ids são UUIDv7 no formato do `newId()`:
-- 48 bits de milissegundos, versão 7 e variante `10`; o resto é `randomblob`. O
-- `not exists` deixa a migração idempotente para quem já tem a cúpula pessoal.
CREATE TEMP TABLE `__personal_cupolas` AS
SELECT
	u.`id` AS `user_id`,
	cast((julianday('now') - 2440587.5) * 86400000 as integer) AS `now_ms`,
	lower(
		substr(printf('%012x', cast((julianday('now') - 2440587.5) * 86400000 as integer)), 1, 8)
		|| '-' || substr(printf('%012x', cast((julianday('now') - 2440587.5) * 86400000 as integer)), 9, 4)
		|| '-7' || substr(hex(randomblob(4)), 1, 3)
		|| '-' || substr('89ab', 1 + (random() & 3), 1) || substr(hex(randomblob(4)), 1, 3)
		|| '-' || substr(hex(randomblob(16)), 1, 12)
	) AS `cupola_id`
FROM `users` u
WHERE u.`deleted_at` is null
	AND NOT EXISTS (
		SELECT 1 FROM `cupolas` c
		WHERE c.`user_id` = u.`id` AND c.`is_personal` = 1 AND c.`deleted_at` is null
	);
--> statement-breakpoint
INSERT INTO `cupolas` (`id`, `user_id`, `created_at`, `updated_at`, `deleted_at`, `name`, `is_personal`, `revision`)
SELECT p.`cupola_id`, p.`user_id`, p.`now_ms`, p.`now_ms`, NULL, 'Pessoal', 1, 1
FROM `__personal_cupolas` p;
--> statement-breakpoint
INSERT INTO `cupola_members` (`id`, `user_id`, `created_at`, `updated_at`, `deleted_at`, `cupola_id`, `role`, `revision`)
SELECT
	lower(
		substr(printf('%012x', p.`now_ms`), 1, 8)
		|| '-' || substr(printf('%012x', p.`now_ms`), 9, 4)
		|| '-7' || substr(hex(randomblob(4)), 1, 3)
		|| '-' || substr('89ab', 1 + (random() & 3), 1) || substr(hex(randomblob(4)), 1, 3)
		|| '-' || substr(hex(randomblob(16)), 1, 12)
	),
	p.`user_id`, p.`now_ms`, p.`now_ms`, NULL, p.`cupola_id`, 'owner', 1
FROM `__personal_cupolas` p;
--> statement-breakpoint
-- Os seis status padrão, na ordem do contrato 2.3.
INSERT INTO `project_statuses` (`id`, `user_id`, `created_at`, `updated_at`, `deleted_at`, `cupola_id`, `name`, `kind`, `palette`, `position`, `revision`)
SELECT
	lower(
		substr(printf('%012x', p.`now_ms`), 1, 8)
		|| '-' || substr(printf('%012x', p.`now_ms`), 9, 4)
		|| '-7' || substr(hex(randomblob(4)), 1, 3)
		|| '-' || substr('89ab', 1 + (random() & 3), 1) || substr(hex(randomblob(4)), 1, 3)
		|| '-' || substr(hex(randomblob(16)), 1, 12)
	),
	p.`user_id`, p.`now_ms`, p.`now_ms`, NULL, p.`cupola_id`, s.`name`, s.`kind`, s.`palette`, s.`position`, 1
FROM `__personal_cupolas` p
CROSS JOIN (
	SELECT 'Ideia' AS `name`, 'not_started' AS `kind`, 'blue' AS `palette`, 0 AS `position`
	UNION ALL SELECT 'Planejado', 'not_started', 'violet', 1
	UNION ALL SELECT 'Em andamento', 'active', 'amber', 2
	UNION ALL SELECT 'Pausado', 'paused', 'orange', 3
	UNION ALL SELECT 'Concluído', 'done', 'green', 4
	UNION ALL SELECT 'Cancelado', 'cancelled', 'red', 5
) AS s;
--> statement-breakpoint
DROP TABLE `__personal_cupolas`;--> statement-breakpoint
-- Reconstrução de `tasks` (3.2 e 3.3 passo 3): o SQLite não acrescenta FK a coluna
-- existente. Dois cuidados, ambos aprendidos com a `0011`:
-- 1. `task_completions` aponta para `tasks`. Em vez de só apagar as linhas, a tabela é
--    guardada em uma temporária e recriada depois da troca: `ALTER TABLE ... RENAME`
--    reescreve as referências das outras tabelas (o `legacy_alter_table` não segura
--    isso nesta build), e sobraria uma FK apontando para a tabela temporária.
-- 2. A tabela antiga é renomeada e a nova nasce com o nome final. O desenho do gerador
--    (`__new_tasks` + `DROP tasks` + rename) deixa a auto-FK de `parent_id` presa à
--    tabela antiga, e o COMMIT falha com "FOREIGN KEY constraint failed" mesmo com
--    `defer_foreign_keys`. Assim a auto-FK da tabela nova aponta para si mesma.
-- `milestone_id` nasce nula porque nenhuma tarefa antiga tem marco; `defer_foreign_keys`
-- (lá em cima) cobre a cópia com a subtarefa antes do pai.
CREATE TEMP TABLE `__bak_task_completions` AS SELECT * FROM `task_completions`;--> statement-breakpoint
DROP TABLE `task_completions`;--> statement-breakpoint
ALTER TABLE `tasks` RENAME TO `__old_tasks`;--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`title` text NOT NULL,
	`notes` text,
	`due_at` integer,
	`due_date` text,
	`due_key` integer DEFAULT 8000000000000000 NOT NULL,
	`priority_rank` integer DEFAULT 0 NOT NULL,
	`priority` text DEFAULT 'none' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`completed_at` integer,
	`rrule` text,
	`reminder_offset_minutes` integer,
	`estimate_minutes` integer,
	`parent_id` text,
	`position` integer DEFAULT 0 NOT NULL,
	`page_id` text,
	`life_area_id` text,
	`project_id` text,
	`milestone_id` text,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`parent_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`life_area_id`) REFERENCES `life_areas`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`milestone_id`) REFERENCES `project_milestones`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "tasks_priority_ck" CHECK("priority" in ('none', 'low', 'medium', 'high')),
	CONSTRAINT "tasks_status_ck" CHECK("status" in ('open', 'done', 'cancelled'))
);
--> statement-breakpoint
INSERT INTO `tasks`("id", "user_id", "created_at", "updated_at", "deleted_at", "title", "notes", "due_at", "due_date", "due_key", "priority_rank", "priority", "status", "completed_at", "rrule", "reminder_offset_minutes", "estimate_minutes", "parent_id", "position", "page_id", "life_area_id", "project_id", "milestone_id", "revision") SELECT "id", "user_id", "created_at", "updated_at", "deleted_at", "title", "notes", "due_at", "due_date", "due_key", "priority_rank", "priority", "status", "completed_at", "rrule", "reminder_offset_minutes", "estimate_minutes", "parent_id", "position", "page_id", "life_area_id", "project_id", NULL, "revision" FROM `__old_tasks`;--> statement-breakpoint
DROP TABLE `__old_tasks`;--> statement-breakpoint
CREATE TABLE `task_completions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`task_id` text NOT NULL,
	`occurrence_at` integer NOT NULL,
	`completed_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `task_completions_uq` ON `task_completions` (`user_id`,`task_id`,`occurrence_at`) WHERE "deleted_at" is null;--> statement-breakpoint
INSERT INTO `task_completions` SELECT * FROM `__bak_task_completions`;--> statement-breakpoint
DROP TABLE `__bak_task_completions`;--> statement-breakpoint
CREATE INDEX `tasks_order_idx` ON `tasks` (`user_id`,`due_key`,"priority_rank" desc,`position`,`id`);--> statement-breakpoint
CREATE INDEX `tasks_due_idx` ON `tasks` (`user_id`,`due_at`,`id`) WHERE "status" = 'open' and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `tasks_due_date_idx` ON `tasks` (`user_id`,`due_date`,`id`) WHERE "status" = 'open' and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `tasks_parent_idx` ON `tasks` (`user_id`,`parent_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `tasks_open_idx` ON `tasks` (`user_id`,`position`,`id`) WHERE "status" = 'open' and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `tasks_page_idx` ON `tasks` (`user_id`,`page_id`) WHERE "page_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `tasks_project_idx` ON `tasks` (`user_id`,`project_id`) WHERE "project_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `tasks_project_order_idx` ON `tasks` (`project_id`,`milestone_id`,`position`,`id`) WHERE "project_id" is not null and "deleted_at" is null;--> statement-breakpoint
-- Blocos de tempo: colunas novas em `events` (FK nula é aceita, sem reconstrução).
ALTER TABLE `events` ADD `task_id` text REFERENCES tasks(id);--> statement-breakpoint
ALTER TABLE `events` ADD `task_occurrence_at` integer;--> statement-breakpoint
CREATE INDEX `events_task_idx` ON `events` (`user_id`,`task_id`) WHERE "task_id" is not null and "deleted_at" is null;--> statement-breakpoint
-- Nota de cúpula: `pages.cupola_id` nulo nas páginas antigas, que continuam pessoais.
ALTER TABLE `pages` ADD `cupola_id` text REFERENCES cupolas(id);--> statement-breakpoint
CREATE INDEX `pages_cupola_idx` ON `pages` (`cupola_id`,`updated_at`) WHERE "cupola_id" is not null and "deleted_at" is null;--> statement-breakpoint
-- Reconstrução de `goals` (3.2 e 3.3 passo 6): o `CHECK` de `source` da `0011` fecha
-- ('manual', 'habit', 'finance') e o SQLite não altera `CHECK` no lugar. Mesmo vaivém da
-- `0011`, agora incluindo `goal_finance_accounts`, que já tem linhas. `project_id` nasce
-- nulo nas metas antigas.
CREATE TEMP TABLE `__bak_goal_checkins` AS SELECT * FROM `goal_checkins`;--> statement-breakpoint
DELETE FROM `goal_checkins`;--> statement-breakpoint
CREATE TEMP TABLE `__bak_goal_milestones` AS SELECT * FROM `goal_milestones`;--> statement-breakpoint
DELETE FROM `goal_milestones`;--> statement-breakpoint
CREATE TEMP TABLE `__bak_goal_finance_accounts` AS SELECT * FROM `goal_finance_accounts`;--> statement-breakpoint
DELETE FROM `goal_finance_accounts`;--> statement-breakpoint
CREATE TABLE `__new_goals` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`title` text NOT NULL,
	`description` text,
	`life_area_id` text,
	`kind` text NOT NULL,
	`unit` text,
	`start_value` real,
	`target_value` real,
	`source` text DEFAULT 'manual' NOT NULL,
	`habit_id` text,
	`habit_metric` text,
	`finance_metric` text,
	`project_id` text,
	`start_day` text NOT NULL,
	`due_day` text,
	`completed_at` integer,
	`archived_at` integer,
	`page_id` text,
	`position` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`life_area_id`) REFERENCES `life_areas`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`habit_id`) REFERENCES `habits`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "goals_kind_ck" CHECK("kind" in ('numeric', 'boolean', 'milestones')),
	CONSTRAINT "goals_source_ck" CHECK("source" in ('manual', 'habit', 'finance', 'project'))
);
--> statement-breakpoint
INSERT INTO `__new_goals`("id", "user_id", "created_at", "updated_at", "deleted_at", "title", "description", "life_area_id", "kind", "unit", "start_value", "target_value", "source", "habit_id", "habit_metric", "finance_metric", "project_id", "start_day", "due_day", "completed_at", "archived_at", "page_id", "position", "revision") SELECT "id", "user_id", "created_at", "updated_at", "deleted_at", "title", "description", "life_area_id", "kind", "unit", "start_value", "target_value", "source", "habit_id", "habit_metric", "finance_metric", NULL, "start_day", "due_day", "completed_at", "archived_at", "page_id", "position", "revision" FROM `goals`;--> statement-breakpoint
DROP TABLE `goals`;--> statement-breakpoint
ALTER TABLE `__new_goals` RENAME TO `goals`;--> statement-breakpoint
INSERT INTO `goal_checkins` SELECT * FROM `__bak_goal_checkins`;--> statement-breakpoint
INSERT INTO `goal_milestones` SELECT * FROM `__bak_goal_milestones`;--> statement-breakpoint
INSERT INTO `goal_finance_accounts` SELECT * FROM `__bak_goal_finance_accounts`;--> statement-breakpoint
DROP TABLE `__bak_goal_checkins`;--> statement-breakpoint
DROP TABLE `__bak_goal_milestones`;--> statement-breakpoint
DROP TABLE `__bak_goal_finance_accounts`;--> statement-breakpoint
CREATE INDEX `goals_pos_idx` ON `goals` (`user_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `goals_habit_idx` ON `goals` (`user_id`,`habit_id`) WHERE "habit_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `goals_page_idx` ON `goals` (`user_id`,`page_id`) WHERE "page_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `goals_project_idx` ON `goals` (`user_id`,`project_id`) WHERE "project_id" is not null and "deleted_at" is null;
