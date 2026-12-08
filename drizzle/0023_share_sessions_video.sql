CREATE TABLE `share_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`room_id` text NOT NULL,
	`user_id` text NOT NULL,
	`peer_id` text NOT NULL,
	`kind` text NOT NULL,
	`display_name` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_seen` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `share_sessions_room_idx` ON `share_sessions` (`room_id`);
--> statement-breakpoint
ALTER TABLE `voice_participants` ADD COLUMN `video` integer NOT NULL DEFAULT 0;
