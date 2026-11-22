CREATE TABLE `travel_budgets` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`trip_id` text NOT NULL,
	`category` text NOT NULL,
	`planned_cents` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`trip_id`) REFERENCES `travel_trips`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "travel_budgets_category_ck" CHECK("category" in ('transport', 'stay', 'food', 'tours', 'shopping', 'other')),
	CONSTRAINT "travel_budgets_planned_ck" CHECK("planned_cents" >= 0 and "planned_cents" <= 99999999999)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `travel_budgets_uq` ON `travel_budgets` (`trip_id`,`category`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `travel_checklist_items` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`checklist_id` text NOT NULL,
	`title` text NOT NULL,
	`checked` integer DEFAULT false NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`task_id` text,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`checklist_id`) REFERENCES `travel_checklists`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "travel_checklist_items_checked_ck" CHECK("checked" in (0, 1))
);
--> statement-breakpoint
CREATE INDEX `travel_checklist_items_idx` ON `travel_checklist_items` (`checklist_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `travel_checklist_template_items` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`template_id` text NOT NULL,
	`title` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`template_id`) REFERENCES `travel_checklist_templates`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `travel_checklist_template_items_idx` ON `travel_checklist_template_items` (`template_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `travel_checklist_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`name` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `travel_checklist_templates_pos_idx` ON `travel_checklist_templates` (`user_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `travel_checklists` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`trip_id` text NOT NULL,
	`template_id` text,
	`name` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`checked_count` integer DEFAULT 0 NOT NULL,
	`item_count` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`trip_id`) REFERENCES `travel_trips`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`template_id`) REFERENCES `travel_checklist_templates`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `travel_checklists_trip_idx` ON `travel_checklists` (`trip_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `travel_companions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`trip_id` text NOT NULL,
	`person_id` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`trip_id`) REFERENCES `travel_trips`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `travel_companions_uq` ON `travel_companions` (`user_id`,`trip_id`,`person_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `travel_companions_person_idx` ON `travel_companions` (`user_id`,`person_id`,`trip_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `travel_expenses` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`trip_id` text NOT NULL,
	`category` text NOT NULL,
	`description` text NOT NULL,
	`day` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`rate_scaled` integer NOT NULL,
	`rate_source` text NOT NULL,
	`rate_day` text NOT NULL,
	`brl_cents` integer NOT NULL,
	`account_id` text NOT NULL,
	`paid_by_user_id` text NOT NULL,
	`reservation_id` text,
	`transaction_id` text,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`trip_id`) REFERENCES `travel_trips`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`account_id`) REFERENCES `finance_accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`paid_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`reservation_id`) REFERENCES `travel_reservations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`transaction_id`) REFERENCES `finance_transactions`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "travel_expenses_category_ck" CHECK("category" in ('transport', 'stay', 'food', 'tours', 'shopping', 'other')),
	CONSTRAINT "travel_expenses_source_ck" CHECK("rate_source" in ('api', 'manual')),
	CONSTRAINT "travel_expenses_amount_ck" CHECK("amount_minor" >= 1),
	CONSTRAINT "travel_expenses_rate_ck" CHECK("rate_scaled" >= 1),
	CONSTRAINT "travel_expenses_brl_ck" CHECK("brl_cents" >= 1 and "brl_cents" <= 99999999999)
);
--> statement-breakpoint
CREATE INDEX `travel_expenses_trip_idx` ON `travel_expenses` (`trip_id`,`day`,`id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `travel_expenses_category_idx` ON `travel_expenses` (`trip_id`,`category`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `travel_expenses_reservation_uq` ON `travel_expenses` (`reservation_id`) WHERE "reservation_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `travel_expenses_transaction_uq` ON `travel_expenses` (`transaction_id`) WHERE "transaction_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `travel_expenses_payer_idx` ON `travel_expenses` (`trip_id`,`paid_by_user_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `travel_itinerary_items` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`trip_id` text NOT NULL,
	`day` text,
	`position` integer DEFAULT 0 NOT NULL,
	`title` text NOT NULL,
	`time` text,
	`place` text,
	`note` text,
	`link` text,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`trip_id`) REFERENCES `travel_trips`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `travel_itinerary_day_idx` ON `travel_itinerary_items` (`trip_id`,`day`,`position`,`id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `travel_itinerary_undated_idx` ON `travel_itinerary_items` (`trip_id`,`position`) WHERE "day" is null and "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `travel_photos` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`trip_id` text NOT NULL,
	`file_id` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`caption` text,
	`taken_day` text,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`trip_id`) REFERENCES `travel_trips`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `travel_photos_uq` ON `travel_photos` (`trip_id`,`file_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `travel_photos_pos_idx` ON `travel_photos` (`trip_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `travel_places` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`name` text NOT NULL,
	`city` text NOT NULL,
	`country` text NOT NULL,
	`country_code` text,
	`lat_e6` integer,
	`lon_e6` integer,
	`note` text,
	`kind` text NOT NULL,
	`trip_id` text,
	`itinerary_item_id` text,
	`visited_day` text,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`trip_id`) REFERENCES `travel_trips`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`itinerary_item_id`) REFERENCES `travel_itinerary_items`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "travel_places_kind_ck" CHECK("kind" in ('wish', 'visited')),
	CONSTRAINT "travel_places_visited_ck" CHECK("kind" = 'wish' or "visited_day" is not null),
	CONSTRAINT "travel_places_lat_ck" CHECK("lat_e6" is null or ("lat_e6" >= -90000000 and "lat_e6" <= 90000000)),
	CONSTRAINT "travel_places_lon_ck" CHECK("lon_e6" is null or ("lon_e6" >= -180000000 and "lon_e6" <= 180000000))
);
--> statement-breakpoint
CREATE INDEX `travel_places_kind_idx` ON `travel_places` (`user_id`,`kind`,`name`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `travel_places_country_idx` ON `travel_places` (`user_id`,`country_code`) WHERE "country_code" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `travel_places_trip_idx` ON `travel_places` (`trip_id`) WHERE "trip_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `travel_rates` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`currency` text NOT NULL,
	`day` text NOT NULL,
	`rate_scaled` integer NOT NULL,
	`source` text NOT NULL,
	`fetched_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "travel_rates_currency_ck" CHECK("currency" in ('BRL', 'USD', 'EUR', 'GBP', 'JPY', 'KRW', 'CLP', 'PYG', 'ARS', 'UYU', 'MXN', 'CAD', 'AUD', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RON', 'TRY', 'ZAR', 'CNY', 'HKD', 'SGD', 'NZD', 'ILS', 'AED', 'INR')),
	CONSTRAINT "travel_rates_source_ck" CHECK("source" in ('awesomeapi', 'frankfurter', 'manual')),
	CONSTRAINT "travel_rates_rate_ck" CHECK("rate_scaled" >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `travel_rates_uq` ON `travel_rates` (`user_id`,`currency`,`day`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `travel_reservations` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`trip_id` text NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`start_at` integer NOT NULL,
	`end_at` integer NOT NULL,
	`time_zone` text NOT NULL,
	`place` text,
	`confirmation_code` text,
	`amount_minor` integer,
	`currency` text,
	`status` text NOT NULL,
	`paid` integer DEFAULT false NOT NULL,
	`remind_minutes` integer,
	`note` text,
	`airline` text,
	`flight_number` text,
	`origin` text,
	`destination` text,
	`address` text,
	`check_in` text,
	`check_out` text,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`trip_id`) REFERENCES `travel_trips`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "travel_reservations_type_ck" CHECK("type" in ('flight', 'stay', 'car', 'train', 'tour', 'restaurant', 'other')),
	CONSTRAINT "travel_reservations_status_ck" CHECK("status" in ('pending', 'confirmed', 'cancelled')),
	CONSTRAINT "travel_reservations_times_ck" CHECK("end_at" > "start_at"),
	CONSTRAINT "travel_reservations_amount_ck" CHECK("amount_minor" is null or "amount_minor" >= 1),
	CONSTRAINT "travel_reservations_currency_ck" CHECK("currency" is null or "currency" in ('BRL', 'USD', 'EUR', 'GBP', 'JPY', 'KRW', 'CLP', 'PYG', 'ARS', 'UYU', 'MXN', 'CAD', 'AUD', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RON', 'TRY', 'ZAR', 'CNY', 'HKD', 'SGD', 'NZD', 'ILS', 'AED', 'INR')),
	CONSTRAINT "travel_reservations_paid_ck" CHECK("paid" in (0, 1)),
	CONSTRAINT "travel_reservations_remind_ck" CHECK("remind_minutes" is null or ("remind_minutes" >= 0 and "remind_minutes" <= 10080))
);
--> statement-breakpoint
CREATE INDEX `travel_reservations_trip_idx` ON `travel_reservations` (`trip_id`,`start_at`,`id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `travel_reservations_code_idx` ON `travel_reservations` (`user_id`,`confirmation_code`) WHERE "confirmation_code" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `travel_reservations_start_idx` ON `travel_reservations` (`user_id`,`start_at`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `travel_stops` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`trip_id` text NOT NULL,
	`city` text NOT NULL,
	`country` text NOT NULL,
	`country_code` text,
	`start_day` text NOT NULL,
	`end_day` text NOT NULL,
	`time_zone` text,
	`lat_e6` integer,
	`lon_e6` integer,
	`position` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`trip_id`) REFERENCES `travel_trips`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "travel_stops_days_ck" CHECK("end_day" >= "start_day"),
	CONSTRAINT "travel_stops_lat_ck" CHECK("lat_e6" is null or ("lat_e6" >= -90000000 and "lat_e6" <= 90000000)),
	CONSTRAINT "travel_stops_lon_ck" CHECK("lon_e6" is null or ("lon_e6" >= -180000000 and "lon_e6" <= 180000000))
);
--> statement-breakpoint
CREATE INDEX `travel_stops_trip_idx` ON `travel_stops` (`trip_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `travel_stops_day_idx` ON `travel_stops` (`user_id`,`start_day`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `travel_trips` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`cupola_id` text,
	`name` text NOT NULL,
	`cover_file_id` text,
	`life_area_id` text,
	`page_id` text,
	`status` text NOT NULL,
	`start_day` text,
	`end_day` text,
	`time_zone` text NOT NULL,
	`default_account_id` text,
	`budget_total_cents` integer DEFAULT 0 NOT NULL,
	`remind_enabled` integer DEFAULT true NOT NULL,
	`goal_id` text,
	`wish_place_id` text,
	`position` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cupola_id`) REFERENCES `cupolas`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cover_file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`life_area_id`) REFERENCES `life_areas`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`default_account_id`) REFERENCES `finance_accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`goal_id`) REFERENCES `goals`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`wish_place_id`) REFERENCES `travel_places`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "travel_trips_status_ck" CHECK("status" in ('dream', 'planning', 'cancelled')),
	CONSTRAINT "travel_trips_days_ck" CHECK((("start_day" is null and "end_day" is null)
          or ("start_day" is not null and "end_day" is not null and "end_day" >= "start_day"))),
	CONSTRAINT "travel_trips_budget_ck" CHECK("budget_total_cents" >= 0 and "budget_total_cents" <= 99999999999),
	CONSTRAINT "travel_trips_remind_ck" CHECK("remind_enabled" in (0, 1))
);
--> statement-breakpoint
CREATE INDEX `travel_trips_pos_idx` ON `travel_trips` (`user_id`,`position`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `travel_trips_cupola_idx` ON `travel_trips` (`cupola_id`,`position`) WHERE "cupola_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `travel_trips_page_uq` ON `travel_trips` (`page_id`) WHERE "page_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `travel_trips_goal_uq` ON `travel_trips` (`goal_id`) WHERE "goal_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `travel_trips_days_idx` ON `travel_trips` (`user_id`,`start_day`,`end_day`) WHERE "deleted_at" is null;--> statement-breakpoint
ALTER TABLE `finance_transactions` ADD `travel_expense_id` text REFERENCES travel_expenses(id);--> statement-breakpoint
CREATE UNIQUE INDEX `finance_transactions_travel_uq` ON `finance_transactions` (`travel_expense_id`) WHERE "travel_expense_id" is not null and "deleted_at" is null;
--> statement-breakpoint
INSERT INTO `travel_checklist_templates` (`id`, `user_id`, `created_at`, `updated_at`, `deleted_at`, `name`, `position`, `revision`)
SELECT
	lower(
		substr(printf('%012x', u.`now_ms`), 1, 8)
		|| '-' || substr(printf('%012x', u.`now_ms`), 9, 4)
		|| '-7' || substr(hex(randomblob(4)), 1, 3)
		|| '-' || substr('89ab', 1 + (random() & 3), 1) || substr(hex(randomblob(4)), 1, 3)
		|| '-' || substr(hex(randomblob(16)), 1, 12)
	),
	u.`id`, u.`now_ms`, u.`now_ms`, NULL,
	s.`name`, s.`position`, 1
FROM (
	SELECT
		u.`id` AS `id`,
		cast((julianday('now') - 2440587.5) * 86400000 as integer) AS `now_ms`
	FROM `users` u
	WHERE u.`deleted_at` is null
		AND NOT EXISTS (
			SELECT 1 FROM `travel_checklist_templates` t
			WHERE t.`user_id` = u.`id`
		)
) AS u
CROSS JOIN (
	SELECT 'Mala' AS `name`, 0 AS `position`
	UNION ALL SELECT 'Antes de sair', 1
) AS s;
--> statement-breakpoint
INSERT INTO `travel_checklist_template_items` (`id`, `user_id`, `created_at`, `updated_at`, `deleted_at`, `template_id`, `title`, `position`, `revision`)
SELECT
	lower(
		substr(printf('%012x', t.`created_at`), 1, 8)
		|| '-' || substr(printf('%012x', t.`created_at`), 9, 4)
		|| '-7' || substr(hex(randomblob(4)), 1, 3)
		|| '-' || substr('89ab', 1 + (random() & 3), 1) || substr(hex(randomblob(4)), 1, 3)
		|| '-' || substr(hex(randomblob(16)), 1, 12)
	),
	t.`user_id`, t.`created_at`, t.`updated_at`, NULL,
	t.`id`, s.`title`, s.`position`, 1
FROM `travel_checklist_templates` t
JOIN `users` u ON u.`id` = t.`user_id` AND u.`deleted_at` is null
CROSS JOIN (
	SELECT 'Mala' AS `template`, 'Documentos' AS `title`, 0 AS `position`
	UNION ALL SELECT 'Mala', 'Remédios', 1
	UNION ALL SELECT 'Mala', 'Carregadores', 2
	UNION ALL SELECT 'Mala', 'Roupas', 3
	UNION ALL SELECT 'Mala', 'Necessaire', 4
	UNION ALL SELECT 'Antes de sair', 'Reservas conferidas', 0
	UNION ALL SELECT 'Antes de sair', 'Check-in feito', 1
	UNION ALL SELECT 'Antes de sair', 'Documentos à mão', 2
	UNION ALL SELECT 'Antes de sair', 'Casa fechada', 3
) AS s
WHERE t.`name` = s.`template`
	AND t.`deleted_at` is null
	AND NOT EXISTS (
		SELECT 1 FROM `travel_checklist_template_items` i
		WHERE i.`template_id` = t.`id`
	);
