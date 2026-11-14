CREATE TABLE `search_docs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`fts_rowid` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `search_docs_entity_uq` ON `search_docs` (`user_id`,`entity_type`,`entity_id`);--> statement-breakpoint
ALTER TABLE `activity_log` ADD `undoable` integer DEFAULT true NOT NULL;