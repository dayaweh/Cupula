CREATE TABLE `journal_days` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`day` text NOT NULL,
	`page_id` text,
	`mood` integer,
	`starred` integer DEFAULT false NOT NULL,
	`highlight` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "journal_days_mood_ck" CHECK("mood" is null or "mood" between 1 and 5),
	CONSTRAINT "journal_days_starred_ck" CHECK("starred" in (0, 1)),
	CONSTRAINT "journal_days_highlight_ck" CHECK("highlight" is null or length("highlight") <= 280)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `journal_days_day_uq` ON `journal_days` (`user_id`,`day`);--> statement-breakpoint
CREATE INDEX `journal_days_starred_idx` ON `journal_days` (`user_id`,`starred`) WHERE "starred" = 1 and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `journal_days_page_idx` ON `journal_days` (`user_id`,`page_id`) WHERE "page_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `quotes` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`text` text NOT NULL,
	`author` text,
	`position` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "quotes_text_ck" CHECK(length("text") between 1 and 500),
	CONSTRAINT "quotes_author_ck" CHECK("author" is null or length("author") between 1 and 120)
);
--> statement-breakpoint
CREATE INDEX `quotes_position_idx` ON `quotes` (`user_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `search_recents` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`query` text NOT NULL,
	`query_key` text NOT NULL,
	`used_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "search_recents_query_ck" CHECK(length("query") between 1 and 200)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `search_recents_key_uq` ON `search_recents` (`user_id`,`query_key`);--> statement-breakpoint
CREATE INDEX `search_recents_used_idx` ON `search_recents` (`user_id`,"used_at" desc);--> statement-breakpoint
CREATE TABLE `special_pages` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`kind` text NOT NULL,
	`page_id` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `special_pages_kind_uq` ON `special_pages` (`user_id`,`kind`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `task_focus` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`task_id` text NOT NULL,
	`week_start` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "task_focus_week_start_ck" CHECK(date("week_start") is not null and "week_start" = date("week_start") and strftime('%w', "week_start") = '1')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `task_focus_uq` ON `task_focus` (`user_id`,`task_id`,`week_start`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `task_focus_week_idx` ON `task_focus` (`user_id`,`week_start`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `weather_cache` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`latitude` integer NOT NULL,
	`longitude` integer NOT NULL,
	`payload_json` text NOT NULL,
	`fetched_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `weather_cache_place_uq` ON `weather_cache` (`user_id`,`latitude`,`longitude`);--> statement-breakpoint
CREATE TABLE `weekly_reviews` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`week_start` text NOT NULL,
	`status` text NOT NULL,
	`page_id` text,
	`answers_json` text,
	`highlight` text,
	`completed_at` integer,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "weekly_reviews_status_ck" CHECK("status" in ('done', 'skipped')),
	CONSTRAINT "weekly_reviews_week_start_ck" CHECK(date("week_start") is not null and "week_start" = date("week_start") and strftime('%w', "week_start") = '1'),
	CONSTRAINT "weekly_reviews_highlight_ck" CHECK("highlight" is null or length("highlight") <= 500),
	CONSTRAINT "weekly_reviews_page_ck" CHECK("status" <> 'skipped' or "page_id" is null)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `weekly_reviews_week_uq` ON `weekly_reviews` (`user_id`,`week_start`) WHERE "deleted_at" is null;