-- Motor de permissões por canal + categorias sincronizadas + tipos de
-- canal + perfil do servidor (1.0.16 — P0-1, P0-7, P0-15, P0-10/P1-7
-- campos, P0-13).
--
-- - room_overrides / category_overrides: sobrescritas em 3 estados
--   (permitir/negar/padrão) por cargo ("@everyone" ou id do cargo) ou
--   por membro (id da conta); allow/deny são JSON com listas de chaves
--   de ROLE_PERMISSIONS. A resolução segue a ordem exata do Discord
--   (ver actions.ts / resolveChannelPermissions): permissões do
--   servidor -> negar @everyone -> permitir @everyone -> negar cargos
--   (agregado) -> permitir cargos (agregado) -> negar membro ->
--   permitir membro. O canal sincronizado carrega uma CÓPIA das da
--   categoria (o resolver lê só a lista do canal); o divergente ignora
--   a categoria.
-- - rooms.type ('text'|'announcement'|'forum'|'voice'|'stage'),
--   slowmode_seconds (só o campo; a checagem fica para o pacote do
--   P0-10), is_spoiler (só a flag; o aviso fica para o pacote do
--   P1-7) e permissions_synced (1 = herda da categoria).
-- - groups.description / banner_color / features (JSON): perfil do
--   servidor (P0-13); a UI vem em pacotes posteriores.
CREATE TABLE `room_overrides` (
  `id` text PRIMARY KEY NOT NULL,
  `room_id` text NOT NULL,
  `target_type` text NOT NULL,
  `target_id` text NOT NULL,
  `allow` text DEFAULT '[]' NOT NULL,
  `deny` text DEFAULT '[]' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `room_overrides_room_target_unique` ON `room_overrides` (`room_id`, `target_type`, `target_id`);
--> statement-breakpoint
CREATE TABLE `category_overrides` (
  `id` text PRIMARY KEY NOT NULL,
  `category_id` text NOT NULL,
  `target_type` text NOT NULL,
  `target_id` text NOT NULL,
  `allow` text DEFAULT '[]' NOT NULL,
  `deny` text DEFAULT '[]' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `category_overrides_category_target_unique` ON `category_overrides` (`category_id`, `target_type`, `target_id`);
--> statement-breakpoint
ALTER TABLE `rooms` ADD COLUMN `type` text DEFAULT 'text' NOT NULL;
--> statement-breakpoint
ALTER TABLE `rooms` ADD COLUMN `slowmode_seconds` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `rooms` ADD COLUMN `is_spoiler` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `rooms` ADD COLUMN `permissions_synced` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `groups` ADD COLUMN `description` text;
--> statement-breakpoint
ALTER TABLE `groups` ADD COLUMN `banner_color` text;
--> statement-breakpoint
ALTER TABLE `groups` ADD COLUMN `features` text DEFAULT '[]' NOT NULL;
