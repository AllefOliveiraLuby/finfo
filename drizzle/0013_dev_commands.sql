-- Plataforma de Desenvolvedores do FinFo (Fase 3): comandos de
-- aplicação (slash commands) e interações.
--
-- dev_app_commands: um comando por (app_id, name); opções em JSON
-- (no máximo 25 por comando, tipos 3=STRING, 4=INTEGER, 5=BOOLEAN,
-- 6=USER, 7=CHANNEL — ver actions.ts / registerDevAppCommand).
-- dev_interactions: uma linha por invocação de comando. O token de
-- continuação NUNCA é guardado em claro: só o hash SHA-256
-- (token_hash); o valor em claro viaja só dentro do evento
-- INTERACTION_CREATE do gateway, para o bot da aplicação. O callback
-- é autenticado pelo token do bot, não por este token (ver dev-api.ts).
CREATE TABLE `dev_app_commands` (
  `id` text PRIMARY KEY NOT NULL,
  `app_id` text NOT NULL,
  `name` text NOT NULL,
  `description` text NOT NULL DEFAULT '',
  `options` text NOT NULL DEFAULT '[]',
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `dev_app_commands_app_name_unique` ON `dev_app_commands` (`app_id`, `name`);
--> statement-breakpoint
CREATE TABLE `dev_interactions` (
  `id` text PRIMARY KEY NOT NULL,
  `token_hash` text NOT NULL UNIQUE,
  `app_id` text NOT NULL,
  `group_id` text NOT NULL,
  `room_id` text NOT NULL,
  `user_id` text NOT NULL,
  `command_name` text NOT NULL,
  `options` text NOT NULL DEFAULT '{}',
  `status` text NOT NULL DEFAULT 'pending',
  `created_at` integer NOT NULL,
  `expires_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `messages` ADD COLUMN `ephemeral_to` text;
