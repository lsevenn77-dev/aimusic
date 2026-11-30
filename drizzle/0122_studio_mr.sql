CREATE TABLE `karaoke_file_cleanup` (
	`object_key` text PRIMARY KEY NOT NULL,
	`track_id` text NOT NULL,
	`expire_at` integer NOT NULL,
	`retired` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `karaoke_file_cleanup_due` ON `karaoke_file_cleanup` (`expire_at`);--> statement-breakpoint
ALTER TABLE `karaoke_jobs` ADD `active_media` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `karaoke_jobs` ADD `pending_media` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `karaoke_jobs` ADD `build_version` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `karaoke_jobs` ADD `source_stamp` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `karaoke_jobs` ADD `playback_error` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `karaoke_jobs` ADD `upload_failure` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `tracks` ADD `lyrics_input` text DEFAULT '' NOT NULL;