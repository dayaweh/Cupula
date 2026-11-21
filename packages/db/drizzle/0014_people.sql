CREATE TABLE `circles` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`palette` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "circles_palette_ck" CHECK("palette" in ('blue', 'amber', 'orange', 'green', 'violet', 'red', 'teal', 'magenta'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `circles_user_name_uq` ON `circles` (`user_id`,`name_key`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `circles_pos_idx` ON `circles` (`user_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `event_people` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`event_id` text NOT NULL,
	`person_id` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `event_people_uq` ON `event_people` (`event_id`,`person_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `event_people_person_idx` ON `event_people` (`user_id`,`person_id`,`event_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `people` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`nickname` text,
	`photo_file_id` text,
	`company` text,
	`role` text,
	`met_where` text,
	`page_id` text,
	`life_area_id` text,
	`birth_month` integer,
	`birth_day` integer,
	`birth_year` integer,
	`remind_days_before` integer DEFAULT 3 NOT NULL,
	`contact_every_days` integer,
	`cadence_started_day` text,
	`contact_snoozed_until` text,
	`import_batch_id` text,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`photo_file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`life_area_id`) REFERENCES `life_areas`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`import_batch_id`) REFERENCES `person_import_batches`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "people_birth_ck" CHECK((("birth_month" is null and "birth_day" is null)
          or ("birth_month" is not null and "birth_day" is not null and "birth_month" between 1 and 12 and "birth_day" between 1 and 31))
          and ("birth_year" is null or "birth_year" between 1800 and 2100)),
	CONSTRAINT "people_remind_ck" CHECK("remind_days_before" >= 0 and "remind_days_before" <= 30),
	CONSTRAINT "people_cadence_ck" CHECK("contact_every_days" is null or ("contact_every_days" >= 1 and "contact_every_days" <= 3650)),
	CONSTRAINT "people_snooze_ck" CHECK("contact_snoozed_until" is null or length("contact_snoozed_until") = 10)
);
--> statement-breakpoint
CREATE INDEX `people_name_idx` ON `people` (`user_id`,`name_key`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `people_page_uq` ON `people` (`page_id`) WHERE "page_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `people_photo_uq` ON `people` (`photo_file_id`) WHERE "photo_file_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `people_area_idx` ON `people` (`user_id`,`life_area_id`) WHERE "life_area_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `people_birth_idx` ON `people` (`user_id`,`birth_month`,`birth_day`) WHERE "birth_month" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `people_cadence_idx` ON `people` (`user_id`,`contact_every_days`) WHERE "contact_every_days" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `people_batch_idx` ON `people` (`user_id`,`import_batch_id`) WHERE "import_batch_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `person_circles` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`person_id` text NOT NULL,
	`circle_id` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`circle_id`) REFERENCES `circles`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `person_circles_uq` ON `person_circles` (`person_id`,`circle_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `person_circles_circle_idx` ON `person_circles` (`circle_id`,`person_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `person_dates` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`person_id` text NOT NULL,
	`label` text NOT NULL,
	`month` integer NOT NULL,
	`day` integer NOT NULL,
	`year` integer,
	`yearly` integer NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "person_dates_yearly_ck" CHECK("yearly" in (0, 1)),
	CONSTRAINT "person_dates_unique_year_ck" CHECK("yearly" = 1 or "year" is not null),
	CONSTRAINT "person_dates_month_ck" CHECK("month" between 1 and 12),
	CONSTRAINT "person_dates_day_ck" CHECK("day" between 1 and 31)
);
--> statement-breakpoint
CREATE INDEX `person_dates_person_idx` ON `person_dates` (`person_id`,`month`,`day`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `person_dates_lookup_idx` ON `person_dates` (`user_id`,`month`,`day`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `person_emails` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`person_id` text NOT NULL,
	`label` text NOT NULL,
	`address` text NOT NULL,
	`address_key` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `person_emails_key_idx` ON `person_emails` (`user_id`,`address_key`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `person_emails_person_idx` ON `person_emails` (`person_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `person_import_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`file_name` text NOT NULL,
	`contact_count` integer NOT NULL,
	`imported_count` integer NOT NULL,
	`duplicate_count` integer NOT NULL,
	`skipped_count` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `person_import_batches_user_idx` ON `person_import_batches` (`user_id`,"created_at" desc) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `person_interactions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`person_id` text NOT NULL,
	`kind` text NOT NULL,
	`occurred_on` text NOT NULL,
	`summary` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "person_interactions_kind_ck" CHECK("kind" in ('call', 'message', 'meeting', 'email', 'other'))
);
--> statement-breakpoint
CREATE INDEX `person_interactions_person_idx` ON `person_interactions` (`user_id`,`person_id`,`occurred_on`,`id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `person_interactions_day_idx` ON `person_interactions` (`user_id`,`occurred_on`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `person_links` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`person_id` text NOT NULL,
	`label` text NOT NULL,
	`url` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `person_links_person_idx` ON `person_links` (`person_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `person_phones` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`person_id` text NOT NULL,
	`label` text NOT NULL,
	`number` text NOT NULL,
	`number_key` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `person_phones_key_idx` ON `person_phones` (`user_id`,`number_key`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `person_phones_person_idx` ON `person_phones` (`person_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `task_people` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`task_id` text NOT NULL,
	`person_id` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `task_people_uq` ON `task_people` (`task_id`,`person_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `task_people_person_idx` ON `task_people` (`user_id`,`person_id`,`task_id`) WHERE "deleted_at" is null;--> statement-breakpoint
INSERT INTO `circles` (`id`, `user_id`, `created_at`, `updated_at`, `deleted_at`, `name`, `name_key`, `palette`, `position`, `revision`)
SELECT
	lower(
		substr(printf('%012x', u.`now_ms`), 1, 8)
		|| '-' || substr(printf('%012x', u.`now_ms`), 9, 4)
		|| '-7' || substr(hex(randomblob(4)), 1, 3)
		|| '-' || substr('89ab', 1 + (random() & 3), 1) || substr(hex(randomblob(4)), 1, 3)
		|| '-' || substr(hex(randomblob(16)), 1, 12)
	),
	u.`id`, u.`now_ms`, u.`now_ms`, NULL,
	s.`name`, s.`name_key`, s.`palette`, s.`position`, 1
FROM (
	SELECT
		u.`id` AS `id`,
		cast((julianday('now') - 2440587.5) * 86400000 as integer) AS `now_ms`
	FROM `users` u
	WHERE u.`deleted_at` is null
		AND NOT EXISTS (
			SELECT 1 FROM `circles` c
			WHERE c.`user_id` = u.`id`
		)
) AS u
CROSS JOIN (
	SELECT 'Família' AS `name`, 'familia' AS `name_key`, 'magenta' AS `palette`, 0 AS `position`
	UNION ALL SELECT 'Amigos', 'amigos', 'teal', 1
	UNION ALL SELECT 'Trabalho', 'trabalho', 'blue', 2
	UNION ALL SELECT 'Conhecidos', 'conhecidos', 'amber', 3
) AS s;