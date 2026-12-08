-- 1.0.9 — Cargos (roles), convites (group_invites), admin invisível
-- (groups.created_by), membro temporário (members.temporary), banner e
-- "sobre mim" no perfil (profile.banner_url / profile.about).
--
-- Tags viram cargos: cada tag vira um role com o MESMO id (a cor vira
-- hex, a posição segue a ordem de criação da tag e o cargo Admin ganha
-- todas as permissões); member_tags vira member_roles com os mesmos
-- valores. As tabelas tags / member_tags NÃO são apagadas — ficam
-- congeladas como legado (leitura/rollback); o servidor não escreve
-- mais nelas.
--
-- Convites: o código legado de cada grupo (groups.invite_code) é
-- importado como a primeira linha de group_invites, com o criador
-- resolvido pela linha do fundador (" (Fundador)") ou, sem ela, pelo
-- membro de menor sort. O mesmo critério preenche groups.created_by.
CREATE TABLE `roles` (
  `id` text PRIMARY KEY NOT NULL,
  `group_id` text NOT NULL,
  `name` text NOT NULL,
  `color` text NOT NULL DEFAULT '#0ea5e9',
  `position` integer NOT NULL DEFAULT 0,
  `hoist` integer NOT NULL DEFAULT 0,
  `permissions` text NOT NULL DEFAULT '{}'
);
--> statement-breakpoint
CREATE TABLE `member_roles` (
  `group_id` text NOT NULL,
  `member_id` text NOT NULL,
  `role_id` text NOT NULL,
  PRIMARY KEY(`group_id`, `member_id`, `role_id`)
);
--> statement-breakpoint
CREATE TABLE `group_invites` (
  `id` text PRIMARY KEY NOT NULL,
  `group_id` text NOT NULL,
  `code` text NOT NULL,
  `created_by` text,
  `created_at` integer NOT NULL,
  `expires_at` integer,
  `max_uses` integer,
  `uses` integer NOT NULL DEFAULT 0,
  `temporary` integer NOT NULL DEFAULT 0,
  `can_create_by` text NOT NULL DEFAULT 'admin'
);
--> statement-breakpoint
CREATE UNIQUE INDEX `group_invites_code_unique` ON `group_invites` (`code`);
--> statement-breakpoint
ALTER TABLE `groups` ADD COLUMN `created_by` text;
--> statement-breakpoint
ALTER TABLE `members` ADD COLUMN `temporary` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `profile` ADD COLUMN `banner_url` text;
--> statement-breakpoint
ALTER TABLE `profile` ADD COLUMN `about` text;
--> statement-breakpoint
UPDATE `groups` SET `created_by` = COALESCE(
  (SELECT `user_id` FROM `members` WHERE `members`.`group_id` = `groups`.`id` AND `members`.`name` LIKE '% (Fundador)' LIMIT 1),
  (SELECT `user_id` FROM `members` WHERE `members`.`group_id` = `groups`.`id` ORDER BY `sort` ASC LIMIT 1)
);
--> statement-breakpoint
INSERT INTO `roles` (`id`, `group_id`, `name`, `color`, `position`, `hoist`, `permissions`)
SELECT `id`, `group_id`, `name`,
  CASE `color`
    WHEN 'emerald' THEN '#10b981'
    WHEN 'sky' THEN '#0ea5e9'
    WHEN 'amber' THEN '#f59e0b'
    WHEN 'rose' THEN '#f43f5e'
    WHEN 'purple' THEN '#a855f7'
    ELSE '#0ea5e9'
  END,
  (SELECT COUNT(*) FROM `tags` `t2` WHERE `t2`.`group_id` = `tags`.`group_id` AND `t2`.`rowid` < `tags`.`rowid`),
  CASE WHEN `name` = 'Admin' THEN 1 ELSE 0 END,
  CASE WHEN `name` = 'Admin'
    THEN '{"createInvite":true,"manageRoles":true,"manageChannels":true,"kick":true,"moveMembers":true,"manageGroup":true,"editTags":true}'
    ELSE '{}'
  END
FROM `tags`;
--> statement-breakpoint
INSERT INTO `member_roles` (`group_id`, `member_id`, `role_id`)
SELECT `group_id`, `member_id`, `tag_id` FROM `member_tags`;
--> statement-breakpoint
INSERT INTO `group_invites` (`id`, `group_id`, `code`, `created_by`, `created_at`, `expires_at`, `max_uses`, `uses`, `temporary`, `can_create_by`)
SELECT 'inv-' || `id`, `id`, `invite_code`,
  COALESCE(
    (SELECT `user_id` FROM `members` WHERE `members`.`group_id` = `groups`.`id` AND `members`.`name` LIKE '% (Fundador)' LIMIT 1),
    (SELECT `user_id` FROM `members` WHERE `members`.`group_id` = `groups`.`id` ORDER BY `sort` ASC LIMIT 1)
  ),
  `created_at`, NULL, NULL, 0, 0, 'admin'
FROM `groups`;
