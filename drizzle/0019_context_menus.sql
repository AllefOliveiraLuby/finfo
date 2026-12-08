-- Menus de contexto estilo Discord (1.0.6): categorias de salas, eventos,
-- pastas de grupos, notas e apelidos de amigo, bloqueios, perfil por
-- servidor, configurações de silêncio/notificações, leitura, denúncias,
-- chamadas 1:1 e notificações.
CREATE TABLE `room_categories` (
  `id` text PRIMARY KEY NOT NULL,
  `group_id` text NOT NULL,
  `name` text NOT NULL,
  `sort` integer NOT NULL DEFAULT 0,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `rooms` ADD COLUMN `category_id` text;
--> statement-breakpoint
CREATE TABLE `group_events` (
  `id` text PRIMARY KEY NOT NULL,
  `group_id` text NOT NULL,
  `room_id` text,
  `name` text NOT NULL,
  `description` text NOT NULL DEFAULT '',
  `starts_at` integer NOT NULL,
  `created_by` text NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `event_rsvps` (
  `event_id` text NOT NULL,
  `user_id` text NOT NULL,
  `status` text NOT NULL DEFAULT 'going',
  PRIMARY KEY(`event_id`, `user_id`)
);
--> statement-breakpoint
CREATE TABLE `group_folders` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `name` text NOT NULL,
  `sort` integer NOT NULL DEFAULT 0,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `group_folder_items` (
  `folder_id` text NOT NULL,
  `group_id` text NOT NULL,
  `sort` integer NOT NULL DEFAULT 0,
  PRIMARY KEY(`folder_id`, `group_id`)
);
--> statement-breakpoint
CREATE TABLE `user_notes` (
  `owner_id` text NOT NULL,
  `target_user_id` text NOT NULL,
  `note` text NOT NULL,
  `updated_at` integer NOT NULL,
  PRIMARY KEY(`owner_id`, `target_user_id`)
);
--> statement-breakpoint
CREATE TABLE `friend_nicknames` (
  `owner_id` text NOT NULL,
  `friend_user_id` text NOT NULL,
  `nickname` text NOT NULL,
  `updated_at` integer NOT NULL,
  PRIMARY KEY(`owner_id`, `friend_user_id`)
);
--> statement-breakpoint
CREATE TABLE `user_blocks` (
  `blocker_id` text NOT NULL,
  `blocked_user_id` text NOT NULL,
  `kind` text NOT NULL DEFAULT 'block',
  `created_at` integer NOT NULL,
  PRIMARY KEY(`blocker_id`, `blocked_user_id`)
);
--> statement-breakpoint
CREATE TABLE `member_profiles` (
  `group_id` text NOT NULL,
  `user_id` text NOT NULL,
  `nickname` text,
  `avatar_url` text,
  `updated_at` integer NOT NULL,
  PRIMARY KEY(`group_id`, `user_id`)
);
--> statement-breakpoint
CREATE TABLE `user_group_settings` (
  `user_id` text NOT NULL,
  `group_id` text NOT NULL,
  `muted_until` integer,
  `notifications` text NOT NULL DEFAULT 'all',
  `hide_muted_channels` integer NOT NULL DEFAULT 0,
  PRIMARY KEY(`user_id`, `group_id`)
);
--> statement-breakpoint
CREATE TABLE `user_room_settings` (
  `user_id` text NOT NULL,
  `room_id` text NOT NULL,
  `muted` integer NOT NULL DEFAULT 0,
  PRIMARY KEY(`user_id`, `room_id`)
);
--> statement-breakpoint
CREATE TABLE `user_room_read` (
  `user_id` text NOT NULL,
  `room_id` text NOT NULL,
  `last_read_at` integer NOT NULL,
  PRIMARY KEY(`user_id`, `room_id`)
);
--> statement-breakpoint
CREATE TABLE `server_reports` (
  `id` text PRIMARY KEY NOT NULL,
  `group_id` text NOT NULL,
  `reporter_id` text NOT NULL,
  `reason` text NOT NULL,
  `details` text NOT NULL DEFAULT '',
  `status` text NOT NULL DEFAULT 'open',
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `calls` (
  `id` text PRIMARY KEY NOT NULL,
  `caller_id` text NOT NULL,
  `callee_id` text NOT NULL,
  `status` text NOT NULL DEFAULT 'ringing',
  `created_at` integer NOT NULL,
  `ended_at` integer
);
--> statement-breakpoint
CREATE TABLE `notifications` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `kind` text NOT NULL,
  `payload` text NOT NULL DEFAULT '{}',
  `status` text NOT NULL DEFAULT 'pending',
  `created_at` integer NOT NULL,
  `read_at` integer
);
--> statement-breakpoint
ALTER TABLE `voice_participants` ADD COLUMN `user_id` text;
