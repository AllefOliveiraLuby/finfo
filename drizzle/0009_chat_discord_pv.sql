ALTER TABLE `messages` ADD COLUMN `reply_to` integer;
--> statement-breakpoint
ALTER TABLE `messages` ADD COLUMN `pinned` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `pv_messages` ADD COLUMN `image` text;
--> statement-breakpoint
ALTER TABLE `pv_messages` ADD COLUMN `author_id` text;
--> statement-breakpoint
ALTER TABLE `pv_messages` ADD COLUMN `edited` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `pv_messages` ADD COLUMN `reply_to` integer;
--> statement-breakpoint
CREATE TABLE `message_reactions` (
  `message_id` integer NOT NULL,
  `kind` text NOT NULL DEFAULT 'room',
  `emoji` text NOT NULL,
  `user_id` text NOT NULL,
  `user_name` text NOT NULL,
  `created_at` integer NOT NULL,
  PRIMARY KEY (`message_id`, `kind`, `emoji`, `user_id`)
);
--> statement-breakpoint
CREATE TABLE `typing_indicators` (
  `room_id` text NOT NULL,
  `user_id` text NOT NULL,
  `display_name` text NOT NULL,
  `updated_at` integer NOT NULL,
  PRIMARY KEY (`room_id`, `user_id`)
);
