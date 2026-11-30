CREATE TABLE `support_report_events` (
	`id` text PRIMARY KEY NOT NULL,
	`report_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`action` text NOT NULL,
	`note` text NOT NULL,
	`created` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `support_report_history` ON `support_report_events` (`report_id`,`created`);--> statement-breakpoint
CREATE TABLE `support_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`target_kind` text NOT NULL,
	`target_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`reporter_id` text NOT NULL,
	`reason` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`snapshot` text NOT NULL,
	`image` blob,
	`request_hash` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`decision` text DEFAULT '' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created` integer NOT NULL,
	`resolved` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `support_reports_open_reason` ON `support_reports` (`target_kind`,`target_id`,`reporter_id`,`reason`) WHERE "support_reports"."status"='pending';--> statement-breakpoint
CREATE INDEX `support_reports_target` ON `support_reports` (`target_kind`,`target_id`,`created`);