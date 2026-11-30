CREATE TABLE `support_inquiries` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`category` text NOT NULL,
	`title` text NOT NULL,
	`source` text NOT NULL,
	`context_json` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created` integer NOT NULL,
	`updated` integer NOT NULL,
	`answered_at` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `support_inquiries_updated` ON `support_inquiries` (`updated`,`id`);--> statement-breakpoint
CREATE TABLE `support_inquiry_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`inquiry_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`author_role` text NOT NULL,
	`body` text NOT NULL,
	`image` blob,
	`request_hash` text NOT NULL,
	`sequence` integer NOT NULL,
	`created` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `support_messages_sequence` ON `support_inquiry_messages` (`inquiry_id`,`sequence`);