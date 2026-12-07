ALTER TABLE `members` ADD COLUMN `user_id` text;
-- Uma conta tem no máximo uma linha de membro por grupo. NULLs não
-- conflitam entre si no SQLite, então as linhas legadas sem dono
-- continuam valendo até serem reivindicadas no primeiro login.
CREATE UNIQUE INDEX `members_group_user_unique` ON `members` (`group_id`, `user_id`);
