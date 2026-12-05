CREATE TABLE `mcp_access_log` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`client_id` text NOT NULL,
	`tool` text NOT NULL,
	`entity_type` text,
	`entity_ids_json` text,
	`outcome` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`client_id`) REFERENCES `mcp_clients`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "mcp_access_log_outcome_ck" CHECK("outcome" in ('ok', 'denied', 'error'))
);
--> statement-breakpoint
CREATE INDEX `mcp_access_log_user_client_created_idx` ON `mcp_access_log` (`user_id`,`client_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `mcp_access_log_created_idx` ON `mcp_access_log` (`created_at`);--> statement-breakpoint
CREATE TABLE `mcp_approvals` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`client_id` text NOT NULL,
	`tool` text NOT NULL,
	`args_json` text NOT NULL,
	`summary` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`result_json` text,
	`expires_at` integer NOT NULL,
	`decided_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`client_id`) REFERENCES `mcp_clients`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "mcp_approvals_status_ck" CHECK("status" in ('pending', 'approved', 'rejected', 'expired', 'executed', 'failed'))
);
--> statement-breakpoint
CREATE INDEX `mcp_approvals_user_status_idx` ON `mcp_approvals` (`user_id`,`status`);--> statement-breakpoint
CREATE INDEX `mcp_approvals_pending_expiry_idx` ON `mcp_approvals` (`expires_at`) WHERE "status" = 'pending';--> statement-breakpoint
CREATE TABLE `mcp_clients` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`name` text NOT NULL,
	`token_hash` text NOT NULL,
	`scope` text DEFAULT 'read' NOT NULL,
	`last_used_at` integer,
	`revoked_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "mcp_clients_name_ck" CHECK(length("name") between 1 and 60),
	CONSTRAINT "mcp_clients_scope_ck" CHECK("scope" in ('read', 'write'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_clients_token_hash_uq` ON `mcp_clients` (`token_hash`);--> statement-breakpoint
CREATE INDEX `mcp_clients_user_idx` ON `mcp_clients` (`user_id`);