-- Tópicos de canal, favoritos, lembretes e polimento de eventos
-- (1.0.16 — PACOTE 8).
--
-- - channel_threads: tópicos de CANAL (os tópicos de DM já existiam
--   como listPvThreads). Um tópico pertence a um grupo + uma sala de
--   texto; `private` = só moderadores e convidados veem (o convite é
--   a entrada em thread_members); `archived` = fechado (só leitura,
--   reabrir é desarquivar); `last_activity_at` alimenta a ordenação
--   e o "Ativo pela última vez em" do painel.
-- - thread_members: participantes do tópico (criador + quem enviou a
--   primeira mensagem + quem abriu o tópico entram aqui).
-- - message_favorites: mensagens favoritadas por usuário (sala ou PV)
--   — alimenta a aba Favoritos da Caixa de Entrada.
-- - message_reminders: lembretes de mensagem por usuário. NÃO há job:
--   o vencimento é verificado na leitura (listReminders marca due e
--   devolve `due: true` quando remindAt passou).
-- - group_events.kind / cover_image / location: polimento P1-6
--   (voz|palco|externo, capa, local). A notificação aos interessados
--   quando o evento começa é calculada na leitura (listEvents devolve
--   `started` + os interessados; o cliente mostra o aviso) — sem job.
-- - messages.thread_id: mensagens dentro de um tópico vivem na mesma
--   tabela de mensagens da sala, marcadas com o tópico; a lista da
--   sala filtra thread_id IS NULL.
CREATE TABLE `channel_threads` (
  `id` text PRIMARY KEY NOT NULL,
  `group_id` text NOT NULL,
  `room_id` text NOT NULL,
  `name` text NOT NULL,
  `private` integer DEFAULT 0 NOT NULL,
  `created_by` text NOT NULL,
  `created_by_name` text NOT NULL,
  `last_activity_at` integer DEFAULT 0 NOT NULL,
  `archived` integer DEFAULT 0 NOT NULL,
  `created_at` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `channel_threads_group_room_idx` ON `channel_threads` (`group_id`, `room_id`);
--> statement-breakpoint
CREATE TABLE `thread_members` (
  `thread_id` text NOT NULL,
  `user_id` text NOT NULL,
  `joined_at` integer DEFAULT 0 NOT NULL,
  PRIMARY KEY(`thread_id`, `user_id`)
);
--> statement-breakpoint
CREATE TABLE `message_favorites` (
  `user_id` text NOT NULL,
  `kind` text NOT NULL,
  `message_id` integer NOT NULL,
  `created_at` integer DEFAULT 0 NOT NULL,
  PRIMARY KEY(`user_id`, `kind`, `message_id`)
);
--> statement-breakpoint
CREATE TABLE `message_reminders` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `kind` text NOT NULL,
  `message_id` integer NOT NULL,
  `text` text NOT NULL,
  `remind_at` integer NOT NULL,
  `created_at` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `message_reminders_user_idx` ON `message_reminders` (`user_id`);
--> statement-breakpoint
ALTER TABLE `group_events` ADD COLUMN `kind` text DEFAULT 'voice' NOT NULL;
--> statement-breakpoint
ALTER TABLE `group_events` ADD COLUMN `cover_image` text;
--> statement-breakpoint
ALTER TABLE `group_events` ADD COLUMN `location` text;
--> statement-breakpoint
ALTER TABLE `messages` ADD COLUMN `thread_id` text;
--> statement-breakpoint
CREATE INDEX `messages_thread_idx` ON `messages` (`thread_id`);
