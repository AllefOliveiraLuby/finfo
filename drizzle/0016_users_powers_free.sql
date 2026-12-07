-- Powers liberados para os 100 primeiros: a conta carrega a flag
-- powers_free (1 = todos os 171 powers liberados, por ordem de criação
-- da conta). O backfill marca as 100 contas mais antigas que já existem.
ALTER TABLE `users` ADD COLUMN `powers_free` integer NOT NULL DEFAULT 0;
UPDATE `users` SET `powers_free` = 1 WHERE `id` IN (SELECT `id` FROM `users` ORDER BY `created_at` ASC, `id` ASC LIMIT 100);
