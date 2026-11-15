CREATE TABLE `calendars` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`name` text NOT NULL,
	`palette` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`is_visible` integer DEFAULT true NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`origin` text DEFAULT 'local' NOT NULL,
	`google_calendar_id` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "calendars_palette_ck" CHECK("palette" in ('blue', 'amber', 'orange', 'green', 'violet', 'red', 'teal', 'magenta')),
	CONSTRAINT "calendars_origin_ck" CHECK("origin" in ('local', 'google'))
);
--> statement-breakpoint
CREATE INDEX `calendars_pos_idx` ON `calendars` (`user_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `calendars_google_idx` ON `calendars` (`user_id`,`google_calendar_id`) WHERE "google_calendar_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `event_exceptions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`event_id` text NOT NULL,
	`recurrence_at` integer NOT NULL,
	`kind` text NOT NULL,
	`start_at` integer,
	`end_at` integer,
	`all_day` integer,
	`start_date` text,
	`end_date` text,
	`title` text,
	`description` text,
	`location` text,
	`link_url` text,
	`time_zone` text,
	`travel_minutes` integer,
	`status` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "event_exceptions_kind_ck" CHECK("kind" in ('override', 'cancelled')),
	CONSTRAINT "event_exceptions_status_ck" CHECK("status" in ('confirmed', 'tentative', 'cancelled'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `event_exceptions_uq` ON `event_exceptions` (`user_id`,`event_id`,`recurrence_at`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `event_exceptions_event_idx` ON `event_exceptions` (`user_id`,`event_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`calendar_id` text NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`location` text,
	`link_url` text,
	`all_day` integer DEFAULT false NOT NULL,
	`start_at` integer NOT NULL,
	`end_at` integer NOT NULL,
	`start_date` text,
	`end_date` text,
	`time_zone` text NOT NULL,
	`travel_minutes` integer,
	`rrule` text,
	`reminder_minutes` text,
	`page_id` text,
	`status` text DEFAULT 'confirmed' NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`origin` text DEFAULT 'local' NOT NULL,
	`google_event_id` text,
	`google_etag` text,
	`google_recurring_event_id` text,
	`external_updated_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`calendar_id`) REFERENCES `calendars`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "events_status_ck" CHECK("status" in ('confirmed', 'tentative', 'cancelled')),
	CONSTRAINT "events_origin_ck" CHECK("origin" in ('local', 'google'))
);
--> statement-breakpoint
CREATE INDEX `events_range_idx` ON `events` (`user_id`,`start_at`,`id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `events_calendar_idx` ON `events` (`user_id`,`calendar_id`,`start_at`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `events_series_idx` ON `events` (`user_id`,`start_at`) WHERE "rrule" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `events_page_idx` ON `events` (`user_id`,`page_id`) WHERE "page_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `events_google_uq` ON `events` (`user_id`,`calendar_id`,`google_event_id`) WHERE "google_event_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `routine_checks` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`routine_id` text NOT NULL,
	`step_id` text NOT NULL,
	`day` text NOT NULL,
	`checked_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`routine_id`) REFERENCES `routines`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`step_id`) REFERENCES `routine_steps`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `routine_checks_uq` ON `routine_checks` (`user_id`,`step_id`,`day`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `routine_checks_day_idx` ON `routine_checks` (`user_id`,`day`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `routine_steps` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`routine_id` text NOT NULL,
	`title` text NOT NULL,
	`duration_minutes` integer,
	`position` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`routine_id`) REFERENCES `routines`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `routine_steps_pos_idx` ON `routine_steps` (`user_id`,`routine_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `routines` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`title` text NOT NULL,
	`icon` text,
	`start_time` text NOT NULL,
	`duration_minutes` integer DEFAULT 60 NOT NULL,
	`days_of_week` text NOT NULL,
	`reminder_offset_minutes` integer,
	`is_active` integer DEFAULT true NOT NULL,
	`page_id` text,
	`position` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `routines_pos_idx` ON `routines` (`user_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `routines_page_idx` ON `routines` (`user_id`,`page_id`) WHERE "page_id" is not null and "deleted_at" is null;--> statement-breakpoint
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
	`priority` text DEFAULT 'none' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`completed_at` integer,
	`rrule` text,
	`estimate_minutes` integer,
	`parent_id` text,
	`position` integer DEFAULT 0 NOT NULL,
	`page_id` text,
	`life_area_id` text,
	`project_id` text,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`parent_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`life_area_id`) REFERENCES `life_areas`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "tasks_priority_ck" CHECK("priority" in ('none', 'low', 'medium', 'high')),
	CONSTRAINT "tasks_status_ck" CHECK("status" in ('open', 'done', 'cancelled'))
);
--> statement-breakpoint
CREATE INDEX `tasks_due_idx` ON `tasks` (`user_id`,`due_at`,`id`) WHERE "status" = 'open' and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `tasks_due_date_idx` ON `tasks` (`user_id`,`due_date`,`id`) WHERE "status" = 'open' and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `tasks_parent_idx` ON `tasks` (`user_id`,`parent_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `tasks_open_idx` ON `tasks` (`user_id`,`position`,`id`) WHERE "status" = 'open' and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `tasks_page_idx` ON `tasks` (`user_id`,`page_id`) WHERE "page_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `tasks_project_idx` ON `tasks` (`user_id`,`project_id`) WHERE "project_id" is not null and "deleted_at" is null;--> statement-breakpoint
ALTER TABLE `reminders` ADD `occurrence_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `reminders_occurrence_uq` ON `reminders` (`user_id`,`entity_type`,`entity_id`,`occurrence_at`,`due_at`) WHERE "occurrence_at" is not null and "deleted_at" is null;