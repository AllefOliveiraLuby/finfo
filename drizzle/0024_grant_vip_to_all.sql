-- VIP para todos (1.0.14): o cargo VIP passa a ser de todos os membros
-- de todos os grupos. 1) Cria o cargo VIP nos grupos que não têm um
-- (grupos legados); 2) atribui o VIP a todo membro que ainda não o tem.
-- O VIP continua sendo só selo/cor âmbar, sem permissões.
INSERT INTO `roles` (`id`, `group_id`, `name`, `color`, `position`, `hoist`, `permissions`)
SELECT 'tag-vip-' || g.`id`, g.`id`, 'VIP', '#f59e0b',
  COALESCE((SELECT MAX(r.`position`) FROM `roles` r WHERE r.`group_id` = g.`id`), -1) + 1,
  0, '{}'
FROM `groups` g
WHERE NOT EXISTS (SELECT 1 FROM `roles` r WHERE r.`group_id` = g.`id` AND r.`name` = 'VIP');
--> statement-breakpoint
INSERT INTO `member_roles` (`group_id`, `member_id`, `role_id`)
SELECT m.`group_id`, m.`id`, r.`id`
FROM `members` m
JOIN `roles` r ON r.`group_id` = m.`group_id` AND r.`name` = 'VIP'
WHERE NOT EXISTS (
  SELECT 1 FROM `member_roles` mr
  WHERE mr.`group_id` = m.`group_id` AND mr.`member_id` = m.`id` AND mr.`role_id` = r.`id`
);
