CREATE TABLE `dream_board_items` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`board_id` text NOT NULL,
	`kind` text NOT NULL,
	`dream_id` text,
	`text` text,
	`text_style` text,
	`image_file_id` text,
	`image_thumb_file_id` text,
	`image_source` text,
	`credit_creator` text,
	`credit_creator_url` text,
	`credit_license` text,
	`credit_license_version` text,
	`credit_license_url` text,
	`credit_landing_url` text,
	`credit_source_id` text,
	`x` integer DEFAULT 0 NOT NULL,
	`y` integer DEFAULT 0 NOT NULL,
	`width` integer DEFAULT 240 NOT NULL,
	`height` integer DEFAULT 180 NOT NULL,
	`rotation` integer DEFAULT 0 NOT NULL,
	`z` integer DEFAULT 0 NOT NULL,
	`mosaic_position` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`board_id`) REFERENCES `dream_boards`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`dream_id`) REFERENCES `dreams`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`image_file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`image_thumb_file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "dream_board_items_kind_ck" CHECK("kind" in ('dream', 'text', 'image')),
	CONSTRAINT "dream_board_items_source_ck" CHECK("image_source" in ('upload', 'app', 'openverse')),
	CONSTRAINT "dream_board_items_license_ck" CHECK("credit_license" is null or "credit_license" in ('cc0', 'by', 'by-sa')),
	CONSTRAINT "dream_board_items_shape_ck" CHECK((("kind" = 'dream' and "dream_id" is not null and "text" is null and "text_style" is null
              and "image_file_id" is null and "image_thumb_file_id" is null and "image_source" is null
              and "credit_license" is null and "credit_source_id" is null)
          or ("kind" = 'text' and "dream_id" is null and "text" is not null and "text_style" is not null
              and "image_file_id" is null and "image_thumb_file_id" is null and "image_source" is null
              and "credit_license" is null and "credit_source_id" is null)
          or ("kind" = 'image' and "dream_id" is null and "text" is null and "text_style" is null
              and "image_file_id" is not null and "image_thumb_file_id" is not null))),
	CONSTRAINT "dream_board_items_credit_ck" CHECK(coalesce("image_source", '') = 'openverse'
          or ("credit_creator" is null and "credit_creator_url" is null and "credit_license" is null
              and "credit_license_version" is null and "credit_license_url" is null
              and "credit_landing_url" is null and "credit_source_id" is null)),
	CONSTRAINT "dream_board_items_text_ck" CHECK("text" is null or length("text") between 1 and 280),
	CONSTRAINT "dream_board_items_coord_ck" CHECK("x" between -20000 and 20000 and "y" between -20000 and 20000),
	CONSTRAINT "dream_board_items_size_ck" CHECK("width" between 40 and 4000 and "height" between 40 and 4000),
	CONSTRAINT "dream_board_items_rotation_ck" CHECK("rotation" between -180 and 180),
	CONSTRAINT "dream_board_items_style_ck" CHECK("text_style" is null or "text_style" in ('title', 'phrase'))
);
--> statement-breakpoint
CREATE INDEX `dream_board_items_board_idx` ON `dream_board_items` (`board_id`,`z`,`id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `dream_board_items_mosaic_idx` ON `dream_board_items` (`board_id`,`mosaic_position`,`id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `dream_board_items_dream_idx` ON `dream_board_items` (`dream_id`) WHERE "dream_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `dream_board_items_uq` ON `dream_board_items` (`board_id`,`dream_id`) WHERE "dream_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `dream_boards` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`cupola_id` text,
	`name` text NOT NULL,
	`is_main` integer DEFAULT false NOT NULL,
	`background` text DEFAULT 'paper' NOT NULL,
	`background_file_id` text,
	`background_thumb_file_id` text,
	`layout_revision` integer DEFAULT 1 NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cupola_id`) REFERENCES `cupolas`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`background_file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`background_thumb_file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "dream_boards_background_ck" CHECK("background" in ('paper', 'lavender', 'night', 'mist', 'image')),
	CONSTRAINT "dream_boards_main_ck" CHECK("is_main" in (0, 1)),
	CONSTRAINT "dream_boards_image_ck" CHECK("background" <> 'image' or "background_file_id" is not null)
);
--> statement-breakpoint
CREATE INDEX `dream_boards_pos_idx` ON `dream_boards` (`user_id`,`position`) WHERE "cupola_id" is null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `dream_boards_cupola_idx` ON `dream_boards` (`cupola_id`,`position`) WHERE "cupola_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `dream_boards_main_personal_uq` ON `dream_boards` (`user_id`) WHERE "cupola_id" is null and "is_main" = 1 and "deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `dream_boards_main_cupola_uq` ON `dream_boards` (`cupola_id`) WHERE "cupola_id" is not null and "is_main" = 1 and "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `dream_links` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`dream_id` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text NOT NULL,
	`suggestion_dismissed_at` integer,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`dream_id`) REFERENCES `dreams`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "dream_links_target_ck" CHECK("target_type" in ('goal', 'project', 'travel_trip', 'travel_place'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `dream_links_uq` ON `dream_links` (`dream_id`,`target_type`,`target_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `dream_links_target_idx` ON `dream_links` (`target_type`,`target_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `dream_links_user_idx` ON `dream_links` (`user_id`,`dream_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `dreams` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`cupola_id` text,
	`title` text NOT NULL,
	`phrase` text,
	`image_file_id` text,
	`image_thumb_file_id` text,
	`image_source` text,
	`credit_creator` text,
	`credit_creator_url` text,
	`credit_license` text,
	`credit_license_version` text,
	`credit_license_url` text,
	`credit_landing_url` text,
	`credit_source_id` text,
	`life_area_id` text,
	`horizon_kind` text NOT NULL,
	`horizon_year` integer,
	`horizon_day` text,
	`status` text DEFAULT 'dreaming' NOT NULL,
	`page_id` text,
	`realized_day` text,
	`realized_note` text,
	`realized_file_id` text,
	`realized_thumb_file_id` text,
	`position` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cupola_id`) REFERENCES `cupolas`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`image_file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`image_thumb_file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`life_area_id`) REFERENCES `life_areas`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`realized_file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`realized_thumb_file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "dreams_status_ck" CHECK("status" in ('dreaming', 'on_the_way', 'realized')),
	CONSTRAINT "dreams_horizon_kind_ck" CHECK("horizon_kind" in ('year', 'someday', 'date')),
	CONSTRAINT "dreams_source_ck" CHECK("image_source" in ('upload', 'app', 'openverse')),
	CONSTRAINT "dreams_horizon_ck" CHECK((("horizon_kind" = 'year' and "horizon_year" between 2000 and 2200 and "horizon_day" is null)
          or ("horizon_kind" = 'someday' and "horizon_year" is null and "horizon_day" is null)
          or ("horizon_kind" = 'date' and "horizon_year" is null and "horizon_day" is not null))),
	CONSTRAINT "dreams_realized_ck" CHECK("status" <> 'realized' or "realized_day" is not null),
	CONSTRAINT "dreams_image_pair_ck" CHECK(("image_file_id" is null) = ("image_thumb_file_id" is null)),
	CONSTRAINT "dreams_realized_pair_ck" CHECK(("realized_file_id" is null) = ("realized_thumb_file_id" is null)),
	CONSTRAINT "dreams_credit_ck" CHECK(coalesce("image_source", '') = 'openverse'
          or ("credit_creator" is null and "credit_creator_url" is null and "credit_license" is null
              and "credit_license_version" is null and "credit_license_url" is null
              and "credit_landing_url" is null and "credit_source_id" is null)),
	CONSTRAINT "dreams_license_ck" CHECK("credit_license" is null or "credit_license" in ('cc0', 'by', 'by-sa'))
);
--> statement-breakpoint
CREATE INDEX `dreams_pos_idx` ON `dreams` (`user_id`,`position`) WHERE "cupola_id" is null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `dreams_cupola_idx` ON `dreams` (`cupola_id`,`position`) WHERE "cupola_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `dreams_status_idx` ON `dreams` (`user_id`,`status`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `dreams_area_idx` ON `dreams` (`user_id`,`life_area_id`) WHERE "life_area_id" is not null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `dreams_realized_idx` ON `dreams` (`user_id`,`realized_day`) WHERE "status" = 'realized' and "deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `dreams_page_uq` ON `dreams` (`page_id`) WHERE "page_id" is not null and "deleted_at" is null;