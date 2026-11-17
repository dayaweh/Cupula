CREATE TABLE `goal_checkins` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`goal_id` text NOT NULL,
	`day` text NOT NULL,
	`value` real NOT NULL,
	`note` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`goal_id`) REFERENCES `goals`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `goal_checkins_day_idx` ON `goal_checkins` (`user_id`,`goal_id`,`day`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `goal_milestones` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`goal_id` text NOT NULL,
	`title` text NOT NULL,
	`due_day` text,
	`done_at` integer,
	`position` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`goal_id`) REFERENCES `goals`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `goal_milestones_pos_idx` ON `goal_milestones` (`user_id`,`goal_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `goals` (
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
	CONSTRAINT "goals_source_ck" CHECK("source" in ('manual', 'habit'))
);
--> statement-breakpoint
CREATE INDEX `goals_pos_idx` ON `goals` (`user_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `goals_habit_idx` ON `goals` (`user_id`,`habit_id`) WHERE "habit_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `goals_page_idx` ON `goals` (`user_id`,`page_id`) WHERE "page_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `habit_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`habit_id` text NOT NULL,
	`day` text NOT NULL,
	`value` real NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`habit_id`) REFERENCES `habits`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "habit_logs_value_ck" CHECK("value" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `habit_logs_uq` ON `habit_logs` (`user_id`,`habit_id`,`day`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `habit_logs_day_idx` ON `habit_logs` (`user_id`,`day`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `habits` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`title` text NOT NULL,
	`icon` text,
	`life_area_id` text,
	`kind` text NOT NULL,
	`target` real,
	`unit` text,
	`step` real,
	`frequency` text NOT NULL,
	`days_of_week` text,
	`times_per_week` integer,
	`reminder_time` text,
	`start_day` text NOT NULL,
	`archived_at` integer,
	`page_id` text,
	`position` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`life_area_id`) REFERENCES `life_areas`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "habits_kind_ck" CHECK("kind" in ('check', 'quantity')),
	CONSTRAINT "habits_frequency_ck" CHECK("frequency" in ('daily', 'weekdays', 'weekly'))
);
--> statement-breakpoint
CREATE INDEX `habits_pos_idx` ON `habits` (`user_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `habits_page_idx` ON `habits` (`user_id`,`page_id`) WHERE "page_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `life_wheel_scores` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`month` text NOT NULL,
	`life_area_id` text NOT NULL,
	`score` integer NOT NULL,
	`note` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`life_area_id`) REFERENCES `life_areas`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "life_wheel_scores_score_ck" CHECK("score" >= 0 and "score" <= 10)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `life_wheel_scores_uq` ON `life_wheel_scores` (`user_id`,`month`,`life_area_id`) WHERE "deleted_at" is null;