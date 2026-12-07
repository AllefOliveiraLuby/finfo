UPDATE `users` SET `powers_free` = 1 WHERE `id` IN (SELECT `id` FROM `users` ORDER BY `created_at` ASC, `id` ASC LIMIT 100);
--> statement-breakpoint
DELETE FROM `members` WHERE `user_id` IS NOT NULL AND `id` NOT IN (SELECT MIN(`id`) FROM `members` WHERE `user_id` IS NOT NULL GROUP BY `group_id`, `user_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `members_group_user_unique` ON `members` (`group_id`, `user_id`);
