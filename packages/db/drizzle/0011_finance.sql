-- Finanças (fase 5, seção 3.1): tabelas novas e a reconstrução de `goals` (3.2).
--
-- Semeadura das categorias padrão (3.3): fica no domínio, não aqui. No projeto, dado
-- padrão de usuário nasce na transação do setup do cofre, e não em SQL de migração: foi
-- assim com as áreas da vida da fase 0 (`seedLifeAreas`, em
-- `packages/domain/src/services/life-areas.ts`). A semeadura da `FinanceCategoriesService`
-- (B2) cobre a lista fechada da 2.3 para os usuários existentes, com ids UUIDv7 de
-- `newId()`, que o SQL não sabe gerar.
CREATE TABLE `finance_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`opening_balance_cents` integer NOT NULL,
	`opening_day` text NOT NULL,
	`color` text NOT NULL,
	`icon` text,
	`closing_day` integer,
	`due_day` integer,
	`credit_limit_cents` integer,
	`csv_mapping` text,
	`archived_at` integer,
	`page_id` text,
	`position` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "finance_accounts_kind_ck" CHECK("kind" in ('checking', 'savings', 'cash', 'investment', 'credit_card')),
	CONSTRAINT "finance_accounts_closing_day_ck" CHECK("closing_day" is null or ("closing_day" >= 1 and "closing_day" <= 28)),
	CONSTRAINT "finance_accounts_due_day_ck" CHECK("due_day" is null or ("due_day" >= 1 and "due_day" <= 28)),
	CONSTRAINT "finance_accounts_credit_limit_ck" CHECK("credit_limit_cents" is null or ("credit_limit_cents" >= 0 and "credit_limit_cents" <= 99999999999))
);
--> statement-breakpoint
CREATE INDEX `finance_accounts_pos_idx` ON `finance_accounts` (`user_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `finance_accounts_page_idx` ON `finance_accounts` (`user_id`,`page_id`) WHERE "page_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `finance_budget_alerts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`category_id` text NOT NULL,
	`month` text NOT NULL,
	`threshold` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `finance_categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "finance_budget_alerts_threshold_ck" CHECK("threshold" in (80, 100))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `finance_budget_alerts_uq` ON `finance_budget_alerts` (`user_id`,`category_id`,`month`,`threshold`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `finance_budgets` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`category_id` text NOT NULL,
	`month` text,
	`start_month` text NOT NULL,
	`amount_cents` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `finance_categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "finance_budgets_amount_ck" CHECK("amount_cents" >= 0 and "amount_cents" <= 99999999999)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `finance_budgets_month_uq` ON `finance_budgets` (`user_id`,`category_id`,`month`) WHERE "month" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `finance_budgets_default_uq` ON `finance_budgets` (`user_id`,`category_id`) WHERE "month" is null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `finance_budgets_month_idx` ON `finance_budgets` (`user_id`,`month`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `finance_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`parent_id` text,
	`color` text NOT NULL,
	`icon` text,
	`position` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`parent_id`) REFERENCES `finance_categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "finance_categories_kind_ck" CHECK("kind" in ('income', 'expense'))
);
--> statement-breakpoint
CREATE INDEX `finance_categories_pos_idx` ON `finance_categories` (`user_id`,`parent_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `finance_import_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`account_id` text NOT NULL,
	`format` text NOT NULL,
	`file_name` text NOT NULL,
	`row_count` integer NOT NULL,
	`imported_count` integer NOT NULL,
	`duplicate_count` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`account_id`) REFERENCES `finance_accounts`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "finance_import_batches_format_ck" CHECK("format" in ('csv', 'ofx')),
	CONSTRAINT "finance_import_batches_counts_ck" CHECK("row_count" >= 0 and "imported_count" >= 0 and "duplicate_count" >= 0)
);
--> statement-breakpoint
CREATE INDEX `finance_import_batches_account_idx` ON `finance_import_batches` (`user_id`,`account_id`,`created_at`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `finance_recurrences` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`kind` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`account_id` text NOT NULL,
	`transfer_account_id` text,
	`category_id` text,
	`description` text NOT NULL,
	`note` text,
	`payment_method` text,
	`rrule` text NOT NULL,
	`start_day` text NOT NULL,
	`end_day` text,
	`exceptions` text,
	`remind_days_before` integer DEFAULT 2 NOT NULL,
	`auto_clear` integer DEFAULT false NOT NULL,
	`is_subscription` integer DEFAULT false NOT NULL,
	`paused_at` integer,
	`page_id` text,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`account_id`) REFERENCES `finance_accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`transfer_account_id`) REFERENCES `finance_accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `finance_categories`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "finance_recurrences_kind_ck" CHECK("kind" in ('income', 'expense', 'transfer', 'adjustment')),
	CONSTRAINT "finance_recurrences_payment_method_ck" CHECK("payment_method" in ('pix', 'debit', 'credit', 'cash', 'boleto', 'transfer', 'other')),
	CONSTRAINT "finance_recurrences_amount_ck" CHECK(case when "kind" = 'adjustment'
            then "amount_cents" <> 0 and abs("amount_cents") <= 99999999999
            else "amount_cents" > 0 and "amount_cents" <= 99999999999 end),
	CONSTRAINT "finance_recurrences_transfer_ck" CHECK("transfer_account_id" is null or "transfer_account_id" <> "account_id"),
	CONSTRAINT "finance_recurrences_category_ck" CHECK(("kind" in ('income', 'expense') and "category_id" is not null)
          or ("kind" in ('transfer', 'adjustment') and "category_id" is null)),
	CONSTRAINT "finance_recurrences_remind_ck" CHECK("remind_days_before" >= 0 and "remind_days_before" <= 30),
	CONSTRAINT "finance_recurrences_auto_clear_ck" CHECK("auto_clear" in (0, 1)),
	CONSTRAINT "finance_recurrences_subscription_ck" CHECK("is_subscription" in (0, 1))
);
--> statement-breakpoint
CREATE INDEX `finance_recurrences_page_idx` ON `finance_recurrences` (`user_id`,`page_id`) WHERE "page_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `finance_transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`kind` text NOT NULL,
	`day` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`account_id` text NOT NULL,
	`transfer_account_id` text,
	`category_id` text,
	`description` text NOT NULL,
	`note` text,
	`payment_method` text,
	`status` text NOT NULL,
	`statement_month` text,
	`installment_group_id` text,
	`installment_index` integer,
	`installment_count` integer,
	`recurrence_id` text,
	`occurrence_day` text,
	`import_batch_id` text,
	`external_id` text,
	`auto_clear` integer DEFAULT false NOT NULL,
	`page_id` text,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`account_id`) REFERENCES `finance_accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`transfer_account_id`) REFERENCES `finance_accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `finance_categories`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`recurrence_id`) REFERENCES `finance_recurrences`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`import_batch_id`) REFERENCES `finance_import_batches`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "finance_transactions_kind_ck" CHECK("kind" in ('income', 'expense', 'transfer', 'adjustment')),
	CONSTRAINT "finance_transactions_status_ck" CHECK("status" in ('cleared', 'planned')),
	CONSTRAINT "finance_transactions_payment_method_ck" CHECK("payment_method" in ('pix', 'debit', 'credit', 'cash', 'boleto', 'transfer', 'other')),
	CONSTRAINT "finance_transactions_amount_ck" CHECK(case when "kind" = 'adjustment'
            then "amount_cents" <> 0 and abs("amount_cents") <= 99999999999
            else "amount_cents" > 0 and "amount_cents" <= 99999999999 end),
	CONSTRAINT "finance_transactions_transfer_ck" CHECK("transfer_account_id" is null or "transfer_account_id" <> "account_id"),
	CONSTRAINT "finance_transactions_category_ck" CHECK(("kind" in ('income', 'expense') and "category_id" is not null)
          or ("kind" in ('transfer', 'adjustment') and "category_id" is null)),
	CONSTRAINT "finance_transactions_installments_ck" CHECK(("installment_index" is null and "installment_count" is null)
          or ("installment_index" between 1 and 48 and "installment_count" between 2 and 48
              and "installment_index" <= "installment_count")),
	CONSTRAINT "finance_transactions_auto_clear_ck" CHECK("auto_clear" in (0, 1))
);
--> statement-breakpoint
CREATE INDEX `finance_transactions_account_idx` ON `finance_transactions` (`user_id`,`account_id`,`day`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `finance_transactions_transfer_idx` ON `finance_transactions` (`user_id`,`transfer_account_id`,`day`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `finance_transactions_day_idx` ON `finance_transactions` (`user_id`,`day`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `finance_transactions_category_idx` ON `finance_transactions` (`user_id`,`category_id`,`day`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `finance_transactions_statement_idx` ON `finance_transactions` (`user_id`,`account_id`,`statement_month`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `finance_transactions_installment_idx` ON `finance_transactions` (`user_id`,`installment_group_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `finance_transactions_recurrence_uq` ON `finance_transactions` (`recurrence_id`,`occurrence_day`) WHERE "recurrence_id" is not null and "occurrence_day" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `finance_transactions_external_uq` ON `finance_transactions` (`account_id`,`external_id`) WHERE "external_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `goal_finance_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`goal_id` text NOT NULL,
	`account_id` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`goal_id`) REFERENCES `goals`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`account_id`) REFERENCES `finance_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `goal_finance_accounts_uq` ON `goal_finance_accounts` (`user_id`,`goal_id`,`account_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `goal_finance_accounts_account_idx` ON `goal_finance_accounts` (`user_id`,`account_id`) WHERE "deleted_at" is null;--> statement-breakpoint
-- Reconstrução de `goals` (3.2): o `CHECK` de `source` da `0010` fechava
-- ('manual', 'habit') e o SQLite não altera `CHECK` no lugar, então a tabela é recriada.
-- Dois ajustes à mão no SQL gerado:
-- 1. O `INSERT` gerado lia `"finance_metric"` da tabela antiga, coluna que ainda não existe
--    (o SQLite recusaria com "no such column"). A coluna nasce nula nas metas antigas: só a
--    fonte `finance` a preenche.
-- 2. `goal_checkins` e `goal_milestones` têm linhas apontando para `goals`. Com
--    `foreign_keys` ligado, `DROP TABLE goals` exclui as metas implicitamente e o COMMIT
--    falha com "FOREIGN KEY constraint failed" mesmo com `defer_foreign_keys` (o SQLite
--    guarda a referência da tabela antiga). Por isso as linhas das filhas vão para tabelas
--    temporárias e voltam depois da troca, com ids e conteúdo intactos.
--    `goal_finance_accounts` nasce nesta migração, sempre vazia, e não precisa do vaivém.
CREATE TEMP TABLE `__bak_goal_checkins` AS SELECT * FROM `goal_checkins`;--> statement-breakpoint
DELETE FROM `goal_checkins`;--> statement-breakpoint
CREATE TEMP TABLE `__bak_goal_milestones` AS SELECT * FROM `goal_milestones`;--> statement-breakpoint
DELETE FROM `goal_milestones`;--> statement-breakpoint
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
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "goals_kind_ck" CHECK("kind" in ('numeric', 'boolean', 'milestones')),
	CONSTRAINT "goals_source_ck" CHECK("source" in ('manual', 'habit', 'finance'))
);
--> statement-breakpoint
INSERT INTO `__new_goals`("id", "user_id", "created_at", "updated_at", "deleted_at", "title", "description", "life_area_id", "kind", "unit", "start_value", "target_value", "source", "habit_id", "habit_metric", "finance_metric", "start_day", "due_day", "completed_at", "archived_at", "page_id", "position", "revision") SELECT "id", "user_id", "created_at", "updated_at", "deleted_at", "title", "description", "life_area_id", "kind", "unit", "start_value", "target_value", "source", "habit_id", "habit_metric", NULL, "start_day", "due_day", "completed_at", "archived_at", "page_id", "position", "revision" FROM `goals`;--> statement-breakpoint
DROP TABLE `goals`;--> statement-breakpoint
ALTER TABLE `__new_goals` RENAME TO `goals`;--> statement-breakpoint
INSERT INTO `goal_checkins` SELECT * FROM `__bak_goal_checkins`;--> statement-breakpoint
INSERT INTO `goal_milestones` SELECT * FROM `__bak_goal_milestones`;--> statement-breakpoint
DROP TABLE `__bak_goal_checkins`;--> statement-breakpoint
DROP TABLE `__bak_goal_milestones`;--> statement-breakpoint
CREATE INDEX `goals_pos_idx` ON `goals` (`user_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `goals_habit_idx` ON `goals` (`user_id`,`habit_id`) WHERE "habit_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `goals_page_idx` ON `goals` (`user_id`,`page_id`) WHERE "page_id" is not null and "deleted_at" is null;