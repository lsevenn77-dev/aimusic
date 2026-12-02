CREATE TABLE `collaboration_voice_consents` (
	`kind` text NOT NULL,
	`work_id` text NOT NULL,
	`recording_id` text NOT NULL,
	`user_id` text NOT NULL,
	`source_work_id` text NOT NULL,
	`source_recording_id` text NOT NULL,
	`scope` text NOT NULL,
	`version` text NOT NULL,
	`accepted_at` integer NOT NULL,
	`retained_at` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`kind`, `work_id`, `recording_id`, `user_id`, `version`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "collaboration_consent_kind" CHECK(kind IN ('duet','dubbing')),
	CONSTRAINT "collaboration_consent_scope" CHECK(scope IN ('submitted','work'))
);
