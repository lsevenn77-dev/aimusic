CREATE TABLE `premium_gold_pass_lots` (
	`pass_id` text NOT NULL,
	`purchase_id` text NOT NULL,
	`gold` integer NOT NULL,
	`net_mw` integer NOT NULL,
	PRIMARY KEY(`pass_id`, `purchase_id`),
	FOREIGN KEY (`pass_id`) REFERENCES `premium_gold_passes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`purchase_id`) REFERENCES `gold_purchases`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "premium_gold_pass_lot_value" CHECK("premium_gold_pass_lots"."gold">0 AND "premium_gold_pass_lots"."net_mw">=0)
);
--> statement-breakpoint
CREATE TABLE `premium_gold_passes` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`request_id` text NOT NULL,
	`gold` integer NOT NULL,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	`created` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "premium_gold_pass_period" CHECK("premium_gold_passes"."gold">0 AND "premium_gold_passes"."ends_at">"premium_gold_passes"."starts_at" AND "premium_gold_passes"."starts_at">="premium_gold_passes"."created")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `premium_gold_pass_request` ON `premium_gold_passes` (`user_id`,`request_id`);--> statement-breakpoint
CREATE INDEX `premium_gold_pass_user_period` ON `premium_gold_passes` (`user_id`,`ends_at`);