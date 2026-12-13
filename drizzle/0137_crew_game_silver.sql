CREATE TABLE `crew_game_awards` (
	`week` text NOT NULL,
	`user_id` text NOT NULL,
	`place` integer NOT NULL,
	`points` integer NOT NULL,
	`amount` integer NOT NULL,
	PRIMARY KEY(`week`, `user_id`),
	FOREIGN KEY (`week`) REFERENCES `crew_game_settlements`(`week`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `crew_game_awards_user` ON `crew_game_awards` (`user_id`,`week`);--> statement-breakpoint
CREATE TABLE `crew_game_settlements` (
	`week` text PRIMARY KEY NOT NULL,
	`game` text NOT NULL,
	`batch_id` text NOT NULL,
	`created` integer NOT NULL
);
