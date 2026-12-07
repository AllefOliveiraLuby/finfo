ALTER TABLE `messages` ADD COLUMN `author_id` text;
--> statement-breakpoint
ALTER TABLE `messages` ADD COLUMN `edited` integer NOT NULL DEFAULT 0;
