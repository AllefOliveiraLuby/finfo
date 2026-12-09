-- Tag do servidor, Engajamento e emojis personalizados (1.0.16 —
-- PACOTE 7).
--
-- - groups.tag_name / tag_badge / tag_color: a "Tag do servidor" do
--   Discord (nome de até 4 caracteres + insígnia + cor, ao lado do nome
--   dos membros). No Discord precisa de boost; no FinFo NÃO há boosts —
--   é GRÁTIS para todos os grupos. NULL = sem tag configurada.
-- - groups.default_notifications: notificação padrão do grupo
--   (all|mentions|none) — vale como padrão para quem entra depois de
--   configurada (a leitura em loadState usa o padrão do grupo quando o
--   membro não tem configuração própria).
-- - groups.afk_channel_id / afk_timeout_minutes: canal de ausentes e
--   tempo de ausência (1/5/15/30/60 min). O canal e o tempo ficam
--   guardados e exibidos; a movimentação automática para o canal de
--   ausentes ainda não existe (não há job de voz no servidor) — fica
--   documentada como "em breve" na aba Engajamento.
-- - custom_emojis: gestão de emojis personalizados do servidor (P1-13)
--   — upload, nome, listar, excluir; sem paywall. O USO no chat é
--   1.1.0 (aqui só a gestão).
ALTER TABLE `groups` ADD COLUMN `tag_name` text;
--> statement-breakpoint
ALTER TABLE `groups` ADD COLUMN `tag_badge` text;
--> statement-breakpoint
ALTER TABLE `groups` ADD COLUMN `tag_color` text;
--> statement-breakpoint
ALTER TABLE `groups` ADD COLUMN `default_notifications` text DEFAULT 'all' NOT NULL;
--> statement-breakpoint
ALTER TABLE `groups` ADD COLUMN `afk_channel_id` text;
--> statement-breakpoint
ALTER TABLE `groups` ADD COLUMN `afk_timeout_minutes` integer DEFAULT 15 NOT NULL;
--> statement-breakpoint
CREATE TABLE `custom_emojis` (
  `id` text PRIMARY KEY NOT NULL,
  `group_id` text NOT NULL,
  `name` text NOT NULL,
  `image_url` text NOT NULL,
  `created_by` text,
  `created_at` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `custom_emojis_group_name_idx` ON `custom_emojis` (`group_id`, `name`);
--> statement-breakpoint
CREATE INDEX `custom_emojis_group_idx` ON `custom_emojis` (`group_id`);
