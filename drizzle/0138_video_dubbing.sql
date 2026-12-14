CREATE TABLE `video_cast` (
	`post` text NOT NULL,
	`line` text NOT NULL,
	`take` text NOT NULL,
	`volume` real DEFAULT 1 NOT NULL,
	`offset` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`post`, `line`),
	FOREIGN KEY (`post`) REFERENCES `video_posts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`take`) REFERENCES `video_takes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `video_refs` ON `video_cast` (`take`);--> statement-breakpoint
CREATE TABLE `video_events` (
	`id` text PRIMARY KEY NOT NULL,
	`target` text NOT NULL,
	`actor` text NOT NULL,
	`action` text NOT NULL,
	`detail` text NOT NULL,
	`created` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `video_history` ON `video_events` (`target`,`action`,`created`);--> statement-breakpoint
CREATE INDEX `video_member` ON `video_events` (`actor`,`action`);--> statement-breakpoint
CREATE TABLE `video_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`fingerprint` text NOT NULL,
	`options` text NOT NULL,
	`state` text NOT NULL,
	`step` text DEFAULT 'upload' NOT NULL,
	`lease` text,
	`until` integer DEFAULT 0 NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`info` text DEFAULT '{}' NOT NULL,
	`error` text DEFAULT '' NOT NULL,
	`created` integer NOT NULL,
	`updated` integer NOT NULL,
	FOREIGN KEY (`owner`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `video_input` ON `video_jobs` (`owner`,`fingerprint`);--> statement-breakpoint
CREATE INDEX `video_queue` ON `video_jobs` (`state`,`updated`);--> statement-breakpoint
CREATE TABLE `video_posts` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`family` text NOT NULL,
	`version` text NOT NULL,
	`job` text NOT NULL,
	`parent` text,
	`kind` text NOT NULL,
	`visibility` text NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`script` text DEFAULT '{}' NOT NULL,
	`allows` integer DEFAULT 1 NOT NULL,
	`blocked` integer DEFAULT 0 NOT NULL,
	`created` integer NOT NULL,
	FOREIGN KEY (`owner`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`job`) REFERENCES `video_jobs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `video_family` ON `video_posts` (`family`,`created`);--> statement-breakpoint
CREATE INDEX `video_list` ON `video_posts` (`kind`,`visibility`,`created`);--> statement-breakpoint
CREATE INDEX `video_parent` ON `video_posts` (`parent`);--> statement-breakpoint
CREATE INDEX `video_version` ON `video_posts` (`version`);--> statement-breakpoint
CREATE TABLE `video_takes` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`version` text,
	`room_script` text,
	`line` text NOT NULL,
	`role` text NOT NULL,
	`object_key` text NOT NULL,
	`ms` integer NOT NULL,
	`origin` text,
	`scope` text DEFAULT 'draft' NOT NULL,
	`session` text,
	`blocked` integer DEFAULT 0 NOT NULL,
	`created` integer NOT NULL,
	FOREIGN KEY (`owner`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`version`) REFERENCES `video_posts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`origin`) REFERENCES `video_posts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `video_drafts` ON `video_takes` (`owner`,`version`,`line`);--> statement-breakpoint
CREATE INDEX `video_temporary` ON `video_takes` (`origin`,`created`);--> statement-breakpoint
CREATE INDEX `video_session` ON `video_takes` (`session`);