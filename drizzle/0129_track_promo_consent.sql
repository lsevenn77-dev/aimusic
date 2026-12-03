CREATE TABLE `promo_popup_accounts` (
	`user_id` text PRIMARY KEY NOT NULL,
	`popup_shown_at` integer,
	`popup_decision` text,
	`decided_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "promo_popup_choice" CHECK("promo_popup_accounts"."popup_decision" IN ('agree','later'))
);
--> statement-breakpoint
CREATE TABLE `promo_popup_tracks` (
	`track_id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	FOREIGN KEY (`track_id`) REFERENCES `tracks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `promo_popup_accounts`(`user_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `promo_popup_owner` ON `promo_popup_tracks` (`user_id`);--> statement-breakpoint
CREATE TABLE `track_promo_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`track_id` text NOT NULL,
	`user_id` text NOT NULL,
	`promo_consent` integer NOT NULL,
	`promo_consent_at` integer,
	`promo_consent_revoked_at` integer,
	`promo_consent_source` text NOT NULL,
	`promo_consent_version` text NOT NULL,
	`changed_at` integer NOT NULL,
	FOREIGN KEY (`track_id`) REFERENCES `tracks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "promo_event_choice" CHECK("track_promo_events"."promo_consent" IN (0,1)),
	CONSTRAINT "promo_event_source" CHECK("track_promo_events"."promo_consent_source" IN ('existing_popup','upload_form','studio_edit'))
);
--> statement-breakpoint
CREATE INDEX `promo_track_event` ON `track_promo_events` (`track_id`,`id`);
--> statement-breakpoint
-- Freeze pre-release registrations. Uploads completed later keep their individual choice.
INSERT INTO promo_popup_accounts(user_id)
SELECT DISTINCT user_id FROM tracks WHERE kind='original' AND status NOT IN ('uploading','deleted');
--> statement-breakpoint
INSERT INTO promo_popup_tracks(track_id,user_id)
SELECT id,user_id FROM tracks WHERE kind='original' AND status NOT IN ('uploading','deleted');
