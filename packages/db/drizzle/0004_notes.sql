CREATE TABLE `note_db_fields` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`page_id` text NOT NULL,
	`block_id` text NOT NULL,
	`key` text NOT NULL,
	`label` text NOT NULL,
	`field_type` text NOT NULL,
	`options_json` text,
	`position` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "note_db_fields_field_type_ck" CHECK("field_type" in ('text', 'number', 'date', 'checkbox', 'select', 'url', 'file')),
	CONSTRAINT "note_db_fields_key_ck" CHECK("key" glob '[a-z]*' and length("key") <= 40 and "key" not glob '*[^a-z0-9_]*')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `note_db_fields_uq` ON `note_db_fields` (`user_id`,`page_id`,`block_id`,`key`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `note_db_fields_pos_idx` ON `note_db_fields` (`user_id`,`page_id`,`block_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `note_db_rows` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`page_id` text NOT NULL,
	`block_id` text NOT NULL,
	`values_json` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `note_db_rows_pos_idx` ON `note_db_rows` (`user_id`,`page_id`,`block_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `note_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`icon` text,
	`content_json` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `note_templates_name_uq` ON `note_templates` (`user_id`,`name_key`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `page_contents` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`page_id` text NOT NULL,
	`content_json` text NOT NULL,
	`content_text` text NOT NULL,
	`content_bytes` integer NOT NULL,
	`content_hash` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `page_contents_page_uq` ON `page_contents` (`user_id`,`page_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `page_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`page_id` text NOT NULL,
	`title` text NOT NULL,
	`content_json` text NOT NULL,
	`data_json` text,
	`kind` text NOT NULL,
	`label` text,
	`actor_type` text NOT NULL,
	`revision` integer NOT NULL,
	`size` integer NOT NULL,
	`partial` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "page_versions_kind_ck" CHECK("kind" in ('auto', 'manual', 'pre_restore')),
	CONSTRAINT "page_versions_actor_type_ck" CHECK("actor_type" in ('user', 'agent', 'mcp', 'system'))
);
--> statement-breakpoint
CREATE INDEX `page_versions_page_idx` ON `page_versions` (`user_id`,`page_id`,`created_at`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `pages` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`parent_id` text,
	`title` text NOT NULL,
	`title_key` text NOT NULL,
	`icon` text,
	`cover_file_id` text,
	`cover_color` text,
	`position` integer DEFAULT 0 NOT NULL,
	`is_favorite` integer DEFAULT false NOT NULL,
	`is_pinned` integer DEFAULT false NOT NULL,
	`inboxed_at` integer,
	`content_updated_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`parent_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cover_file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `pages_parent_idx` ON `pages` (`user_id`,`parent_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `pages_title_idx` ON `pages` (`user_id`,`title_key`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `pages_favorite_idx` ON `pages` (`user_id`,`is_favorite`) WHERE "is_favorite" = 1 and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `pages_inbox_idx` ON `pages` (`user_id`,`inboxed_at`) WHERE "inboxed_at" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `pages_updated_idx` ON `pages` (`user_id`,`updated_at`) WHERE "deleted_at" is null;--> statement-breakpoint
-- Reconstrução de `links` (R1): o drizzle-kit gerou CREATE/INSERT/DROP/RENAME, mas não
-- modela duas coisas, corrigidas à mão aqui.
-- 1. O `INSERT` gerado lia `"target_title_key"` da tabela antiga, coluna que ainda não
--    existe; o SQLite recusa a migração ("no such column"). A coluna nasce nula em todas
--    as linhas antigas: ela só serve a `[[ ]]` pendente de página que ainda não existe.
-- 2. `PRAGMA foreign_keys` é no-op dentro da transação que o migrador abre; `defer_foreign_keys`
--    vale ali e adia a checagem para o COMMIT. Nenhuma tabela referencia `links`, então o
--    DROP/RENAME não depende disso, mas o rebuild fica correto mesmo se passar a depender.
PRAGMA defer_foreign_keys=ON;--> statement-breakpoint
CREATE TABLE `__new_links` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`source_type` text NOT NULL,
	`source_id` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text,
	`target_title_key` text,
	`relation` text NOT NULL,
	`meta_json` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_links`("id", "user_id", "created_at", "updated_at", "deleted_at", "source_type", "source_id", "target_type", "target_id", "target_title_key", "relation", "meta_json") SELECT "id", "user_id", "created_at", "updated_at", "deleted_at", "source_type", "source_id", "target_type", "target_id", NULL, "relation", "meta_json" FROM `links`;--> statement-breakpoint
DROP TABLE `links`;--> statement-breakpoint
ALTER TABLE `__new_links` RENAME TO `links`;--> statement-breakpoint
CREATE UNIQUE INDEX `links_source_target_relation_uq` ON `links` (`user_id`,`source_type`,`source_id`,`target_type`,`target_id`,`relation`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `links_target_idx` ON `links` (`user_id`,`target_type`,`target_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `links_pending_uq` ON `links` (`user_id`,`source_type`,`source_id`,`relation`,`target_title_key`) WHERE "target_id" is null and "deleted_at" is null;--> statement-breakpoint
ALTER TABLE `reminders` ADD `block_id` text;--> statement-breakpoint
CREATE INDEX `reminders_block_idx` ON `reminders` (`user_id`,`entity_type`,`entity_id`,`block_id`);