-- Plataforma de Desenvolvedores do FinFo (Fase 1): aplicações, OAuth2 e bots.
CREATE TABLE `dev_apps` (
  `id` text PRIMARY KEY NOT NULL,
  `owner_user_id` text NOT NULL,
  `name` text NOT NULL,
  `description` text NOT NULL DEFAULT '',
  `icon_url` text,
  `client_id` text NOT NULL UNIQUE,
  `client_secret_hash` text NOT NULL,
  `redirect_uris` text NOT NULL DEFAULT '[]',
  `is_public` integer NOT NULL DEFAULT 0,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `oauth_codes` (
  `code_hash` text PRIMARY KEY NOT NULL,
  `app_id` text NOT NULL,
  `user_id` text NOT NULL,
  `scopes` text NOT NULL DEFAULT '',
  `redirect_uri` text NOT NULL,
  `expires_at` integer NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `oauth_tokens` (
  `token_hash` text PRIMARY KEY NOT NULL,
  `app_id` text NOT NULL,
  `user_id` text,
  `scopes` text NOT NULL DEFAULT '',
  `kind` text NOT NULL DEFAULT 'bearer',
  `refresh_hash` text,
  `expires_at` integer NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `oauth_tokens_refresh_unique` ON `oauth_tokens` (`refresh_hash`);
--> statement-breakpoint
CREATE TABLE `bot_memberships` (
  `app_id` text NOT NULL,
  `group_id` text NOT NULL,
  `added_by` text NOT NULL,
  `joined_at` integer NOT NULL,
  PRIMARY KEY (`app_id`, `group_id`)
);
