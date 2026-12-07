CREATE TABLE `lounge_comments` (
	`id` text PRIMARY KEY NOT NULL,
	`post_id` text NOT NULL,
	`user_id` text NOT NULL,
	`parent_id` text,
	`body` text NOT NULL,
	`request_hash` text NOT NULL,
	`created` integer NOT NULL,
	`edited` integer DEFAULT 0 NOT NULL,
	`deleted` integer DEFAULT 0 NOT NULL,
	`hidden` integer DEFAULT 0 NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`post_id`) REFERENCES `lounge_posts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `lounge_comments_thread` ON `lounge_comments` (`post_id`,`parent_id`,`created`,`id`);--> statement-breakpoint
CREATE INDEX `lounge_comments_member` ON `lounge_comments` (`user_id`,`deleted`);--> statement-breakpoint
CREATE TABLE `lounge_images` (
	`id` text PRIMARY KEY NOT NULL,
	`post_id` text NOT NULL,
	`position` integer NOT NULL,
	`data` blob NOT NULL,
	FOREIGN KEY (`post_id`) REFERENCES `lounge_posts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `lounge_images_post` ON `lounge_images` (`post_id`,`position`);--> statement-breakpoint
CREATE TABLE `lounge_likes` (
	`post_id` text NOT NULL,
	`user_id` text NOT NULL,
	`created` integer NOT NULL,
	PRIMARY KEY(`post_id`, `user_id`),
	FOREIGN KEY (`post_id`) REFERENCES `lounge_posts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `lounge_likes_member` ON `lounge_likes` (`user_id`);--> statement-breakpoint
CREATE TABLE `lounge_moderation` (
	`id` text PRIMARY KEY NOT NULL,
	`target_kind` text NOT NULL,
	`target_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`action` text NOT NULL,
	`note` text NOT NULL,
	`request_hash` text NOT NULL,
	`created` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `lounge_moderation_target` ON `lounge_moderation` (`target_kind`,`target_id`,`created`);--> statement-breakpoint
CREATE TABLE `lounge_posts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`category` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`track_id` text,
	`request_hash` text NOT NULL,
	`created` integer NOT NULL,
	`updated` integer NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`last_edit_id` text,
	`last_edit_hash` text,
	`pinned` integer DEFAULT 0 NOT NULL,
	`deleted` integer DEFAULT 0 NOT NULL,
	`hidden` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `lounge_posts_public` ON `lounge_posts` (`deleted`,`hidden`,`pinned`,`created`,`id`);--> statement-breakpoint
CREATE INDEX `lounge_posts_category` ON `lounge_posts` (`category`,`deleted`,`hidden`,`created`);--> statement-breakpoint
CREATE INDEX `lounge_posts_member` ON `lounge_posts` (`user_id`,`created`);--> statement-breakpoint
CREATE TABLE `lounge_views` (
	`post_id` text NOT NULL,
	`day` integer NOT NULL,
	`count` integer DEFAULT 1 NOT NULL,
	PRIMARY KEY(`post_id`, `day`),
	FOREIGN KEY (`post_id`) REFERENCES `lounge_posts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `support_inquiry_actions` (
	`id` text PRIMARY KEY NOT NULL,
	`inquiry_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`action` text NOT NULL,
	`body` text NOT NULL,
	`target` text,
	`request_hash` text NOT NULL,
	`created` integer NOT NULL,
	FOREIGN KEY (`inquiry_id`) REFERENCES `support_inquiries`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `support_inquiry_actions_thread` ON `support_inquiry_actions` (`inquiry_id`,`created`);--> statement-breakpoint
CREATE TABLE `support_inquiry_images` (
	`message_id` text NOT NULL,
	`position` integer NOT NULL,
	`data` blob NOT NULL,
	PRIMARY KEY(`message_id`, `position`),
	FOREIGN KEY (`message_id`) REFERENCES `support_inquiry_messages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `support_inquiries` ADD `read_sequence` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `support_inquiries_member` ON `support_inquiries` (`user_id`,`updated`,`id`);--> statement-breakpoint
CREATE INDEX `support_inquiries_status` ON `support_inquiries` (`status`,`updated`,`id`);--> statement-breakpoint
CREATE INDEX `support_inquiries_category` ON `support_inquiries` (`category`,`created`);--> statement-breakpoint
ALTER TABLE `support_inquiry_messages` ADD `edited_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `support_reports_lounge_reporter` ON `support_reports` (`target_kind`,`target_id`,`reporter_id`) WHERE "support_reports"."target_kind" IN ('lounge_post','lounge_comment');