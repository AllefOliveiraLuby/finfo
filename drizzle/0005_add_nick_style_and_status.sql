ALTER TABLE `profile` ADD COLUMN `nick_code` text;
--> statement-breakpoint
ALTER TABLE `profile` ADD COLUMN `status_text` text;
--> statement-breakpoint
ALTER TABLE `messages` ADD COLUMN `nick_code` text;
