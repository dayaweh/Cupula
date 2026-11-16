CREATE TABLE `calendar_account_calendars` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`account_id` text NOT NULL,
	`google_calendar_id` text NOT NULL,
	`local_calendar_id` text,
	`summary` text NOT NULL,
	`access_role` text NOT NULL,
	`is_primary` integer DEFAULT false NOT NULL,
	`is_selected` integer DEFAULT false NOT NULL,
	`sync_token` text,
	`sync_token_at` integer,
	`full_sync_page_token` text,
	`full_sync_started_at` integer,
	`last_full_sync_at` integer,
	`last_incremental_sync_at` integer,
	`last_error_code` text,
	`last_error_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`account_id`) REFERENCES `calendar_accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`local_calendar_id`) REFERENCES `calendars`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "calendar_account_calendars_access_role_ck" CHECK("access_role" in ('owner', 'writer', 'reader', 'freeBusyReader', 'writerWithoutPrivateAccess'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `calendar_account_calendars_uq` ON `calendar_account_calendars` (`user_id`,`account_id`,`google_calendar_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `calendar_account_calendars_selected_idx` ON `calendar_account_calendars` (`user_id`,`account_id`) WHERE "is_selected" = 1 and "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `calendar_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`provider` text DEFAULT 'google' NOT NULL,
	`account_email` text,
	`status` text DEFAULT 'disconnected' NOT NULL,
	`refresh_token_cipher` text,
	`token_scopes` text,
	`connected_at` integer,
	`last_sync_at` integer,
	`last_sync_result` text,
	`last_error_code` text,
	`last_error_at` integer,
	`consecutive_failures` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer,
	`scan_watermark` integer DEFAULT 0 NOT NULL,
	`revocation_pending` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "calendar_accounts_provider_ck" CHECK("provider" in ('google')),
	CONSTRAINT "calendar_accounts_status_ck" CHECK("status" in ('connected', 'reconnect_required', 'disconnected')),
	CONSTRAINT "calendar_accounts_sync_result_ck" CHECK("last_sync_result" in ('ok', 'partial', 'error'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `calendar_accounts_provider_uq` ON `calendar_accounts` (`user_id`,`provider`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `calendar_accounts_poll_idx` ON `calendar_accounts` (`user_id`,`next_attempt_at`) WHERE "deleted_at" is null and "status" = 'connected';--> statement-breakpoint
CREATE TABLE `calendar_mirror_series` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`account_id` text NOT NULL,
	`calendar_id` text NOT NULL,
	`google_event_id` text NOT NULL,
	`summary` text NOT NULL,
	`reason` text NOT NULL,
	`rule_text` text NOT NULL,
	`expanded_from` integer,
	`expanded_to` integer,
	`last_expanded_at` integer,
	`last_error_code` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`account_id`) REFERENCES `calendar_accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`calendar_id`) REFERENCES `calendars`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "calendar_mirror_series_reason_ck" CHECK("reason" in ('unsupported_freq', 'unsupported_parts', 'too_many', 'multi_rule', 'exrule', 'too_many_exceptions'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `calendar_mirror_series_uq` ON `calendar_mirror_series` (`user_id`,`calendar_id`,`google_event_id`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `calendar_oauth_states` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`state_hash` text NOT NULL,
	`code_verifier_cipher` text NOT NULL,
	`redirect_uri` text NOT NULL,
	`expires_at` integer NOT NULL,
	`consumed_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `calendar_oauth_states_hash_uq` ON `calendar_oauth_states` (`user_id`,`state_hash`) WHERE "consumed_at" is null and "deleted_at" is null;--> statement-breakpoint
CREATE INDEX `calendar_oauth_states_expiry_idx` ON `calendar_oauth_states` (`expires_at`) WHERE "deleted_at" is null;--> statement-breakpoint
CREATE TABLE `calendar_outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`account_id` text NOT NULL,
	`calendar_id` text NOT NULL,
	`event_id` text NOT NULL,
	`operation` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer NOT NULL,
	`last_error_code` text,
	`done_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`account_id`) REFERENCES `calendar_accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`calendar_id`) REFERENCES `calendars`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "calendar_outbox_operation_ck" CHECK("operation" in ('upsert', 'delete'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `calendar_outbox_pending_uq` ON `calendar_outbox` (`user_id`,`event_id`) WHERE "done_at" is null;--> statement-breakpoint
CREATE INDEX `calendar_outbox_due_idx` ON `calendar_outbox` (`user_id`,`next_attempt_at`,`id`) WHERE "done_at" is null;--> statement-breakpoint
CREATE TABLE `calendar_sync_conflicts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`account_id` text NOT NULL,
	`calendar_id` text NOT NULL,
	`event_id` text NOT NULL,
	`google_event_id` text,
	`local_updated_at` integer NOT NULL,
	`remote_updated_at` integer NOT NULL,
	`winner` text NOT NULL,
	`reason` text NOT NULL,
	`fields` text NOT NULL,
	`resolved_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`account_id`) REFERENCES `calendar_accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`calendar_id`) REFERENCES `calendars`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "calendar_sync_conflicts_winner_ck" CHECK("winner" in ('local', 'remote')),
	CONSTRAINT "calendar_sync_conflicts_reason_ck" CHECK("reason" in ('both_changed', 'precondition_failed', 'remote_deleted', 'tie'))
);
--> statement-breakpoint
CREATE INDEX `calendar_sync_conflicts_recent_idx` ON `calendar_sync_conflicts` (`user_id`,"resolved_at" desc);--> statement-breakpoint
CREATE INDEX `calendar_sync_conflicts_event_idx` ON `calendar_sync_conflicts` (`user_id`,`event_id`,`resolved_at`);--> statement-breakpoint
ALTER TABLE `event_exceptions` ADD `google_event_id` text;--> statement-breakpoint
ALTER TABLE `event_exceptions` ADD `google_etag` text;--> statement-breakpoint
ALTER TABLE `event_exceptions` ADD `google_sync_hash` text;--> statement-breakpoint
ALTER TABLE `event_exceptions` ADD `origin` text DEFAULT 'local' NOT NULL;--> statement-breakpoint
ALTER TABLE `events` ADD `google_sync_hash` text;