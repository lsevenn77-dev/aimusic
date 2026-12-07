ALTER TABLE `lounge_comments` ADD `admin_deleted` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `lounge_comments` ADD `review_status` text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE INDEX `lounge_comments_author_time` ON `lounge_comments` (`user_id`,`created`);--> statement-breakpoint
ALTER TABLE `lounge_moderation` ADD `member_id` text;--> statement-breakpoint
ALTER TABLE `lounge_moderation` ADD `actions` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `lounge_moderation` ADD `reason` text;--> statement-breakpoint
ALTER TABLE `lounge_moderation` ADD `public_note` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `lounge_moderation` ADD `content_key` text;--> statement-breakpoint
ALTER TABLE `lounge_moderation` ADD `before_state` text;--> statement-breakpoint
ALTER TABLE `lounge_moderation` ADD `after_state` text;--> statement-breakpoint
ALTER TABLE `lounge_moderation` ADD `scope` text;--> statement-breakpoint
ALTER TABLE `lounge_moderation` ADD `ends_at` integer;--> statement-breakpoint
ALTER TABLE `lounge_moderation` ADD `releases_id` text;--> statement-breakpoint
ALTER TABLE `lounge_moderation` ADD `cancels_id` text;--> statement-breakpoint
ALTER TABLE `lounge_moderation` ADD `notified` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `lounge_moderation` ADD `push_result` text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE INDEX `lounge_moderation_member` ON `lounge_moderation` (`member_id`,`created`);--> statement-breakpoint
CREATE INDEX `lounge_moderation_scope` ON `lounge_moderation` (`member_id`,`scope`,`ends_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `lounge_moderation_release` ON `lounge_moderation` (`releases_id`) WHERE "lounge_moderation"."releases_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `lounge_moderation_cancel` ON `lounge_moderation` (`cancels_id`) WHERE "lounge_moderation"."cancels_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE `lounge_posts` ADD `admin_deleted` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `lounge_posts` ADD `review_status` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `support_report_events` ADD `moderation_id` text;
