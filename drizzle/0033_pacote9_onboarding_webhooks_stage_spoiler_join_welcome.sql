-- PACOTE 9 da 1.0.16 (P1-1 onboarding, P1-2 webhooks, P1-3 palco,
-- P1-7 spoiler, P1-8 menção/supressão, P1-11 solicitação de entrada,
-- P1-15 boas-vindas + mensagens de sistema).
--
-- - onboarding_questions / onboarding_answers: perguntas de
--   personalização do Discord — cada RESPOSTA atribui canais e/ou
--   cargos (channel_ids / role_ids em JSON). A pergunta carrega
--   ask_before_join (perguntar antes de entrar), allow_multiple
--   (várias respostas) e required (obrigatória). default_channels no
--   grupo = canais padrão do onboarding (o Discord exige mín. 7,
--   sendo 5 com @everyone podendo ver e enviar — o FinFo NÃO impõe o
--   mínimo: grupos pequenos teriam que inventar canais; documentado
--   em actions.ts / setOnboarding).
-- - onboarding_responses: respostas dadas por cada conta (PK
--   grupo+conta+pergunta) — é daqui que sai "falta responder" e a
--   troca de respostas depois (aba "Canais e Cargos").
-- - webhooks: id, grupo, canal, nome, avatar, token (único — é o
--   segredo da URL POST /webhooks/:id/:token), quem criou.
-- - stage_speakers / stage_hand_raises: quem está falando no palco e
--   quem levantou a mão (PK sala+conta). rooms.stage_topic (tópico
--   exibido no topo) e rooms.stage_live (palco ao vivo);
--   rooms.stage_requests_enabled (pedidos ligados/desligados).
--   LIMITE FIXO do FinFo, sem boosts (documentado em actions.ts):
--   50 com vídeo/tela, 10.000 só áudio — a plateia acima de 10.000 é
--   barrada no voiceJoin; o limite de vídeo/tela não é imposto
--   (não há contador de publicadores no P2P).
-- - user_room_settings.spoiler_opt_in: opt-in do canal com spoiler,
--   por usuário+sala (0 = ainda não viu o aviso).
-- - user_group_settings.suppress_role_mentions: supressão de pings
--   de cargo (e de @everyone/@here) nas notificações do grupo.
-- - groups.join_mode: invite_only (padrão) | request.
-- - join_questions / join_requests: perguntas e pedidos de entrada
--   (answers em JSON; status pending|approved|rejected; reviewed_by).
-- - groups.welcome_channel_id / system_channel_id / welcome_message:
--   canal de boas-vindas, canal de mensagens de sistema ("X entrou/
--   saiu do grupo") e texto editável da boas-vinda ({user} vira o
--   nome de quem entrou). NÃO há Tela de Boas-vindas legada — o
--   fluxo é o Onboarding (P1-1).
CREATE TABLE `onboarding_questions` (
  `id` text PRIMARY KEY NOT NULL,
  `group_id` text NOT NULL,
  `question` text NOT NULL,
  `ask_before_join` integer DEFAULT 1 NOT NULL,
  `allow_multiple` integer DEFAULT 0 NOT NULL,
  `required` integer DEFAULT 0 NOT NULL,
  `position` integer DEFAULT 0 NOT NULL,
  `created_at` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `onboarding_questions_group_idx` ON `onboarding_questions` (`group_id`);
--> statement-breakpoint
CREATE TABLE `onboarding_answers` (
  `id` text PRIMARY KEY NOT NULL,
  `question_id` text NOT NULL,
  `label` text NOT NULL,
  `emoji` text NOT NULL DEFAULT '',
  `channel_ids` text NOT NULL DEFAULT '[]',
  `role_ids` text NOT NULL DEFAULT '[]',
  `position` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `onboarding_answers_question_idx` ON `onboarding_answers` (`question_id`);
--> statement-breakpoint
CREATE TABLE `onboarding_responses` (
  `group_id` text NOT NULL,
  `user_id` text NOT NULL,
  `question_id` text NOT NULL,
  `answer_ids` text NOT NULL DEFAULT '[]',
  `created_at` integer DEFAULT 0 NOT NULL,
  PRIMARY KEY(`group_id`, `user_id`, `question_id`)
);
--> statement-breakpoint
ALTER TABLE `groups` ADD COLUMN `default_channels` text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
CREATE TABLE `webhooks` (
  `id` text PRIMARY KEY NOT NULL,
  `group_id` text NOT NULL,
  `channel_id` text NOT NULL,
  `name` text NOT NULL,
  `avatar` text,
  `token` text NOT NULL,
  `created_by` text,
  `created_at` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `webhooks_group_idx` ON `webhooks` (`group_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `webhooks_token_unique` ON `webhooks` (`token`);
--> statement-breakpoint
CREATE TABLE `stage_speakers` (
  `room_id` text NOT NULL,
  `user_id` text NOT NULL,
  `created_at` integer DEFAULT 0 NOT NULL,
  PRIMARY KEY(`room_id`, `user_id`)
);
--> statement-breakpoint
CREATE TABLE `stage_hand_raises` (
  `room_id` text NOT NULL,
  `user_id` text NOT NULL,
  `created_at` integer DEFAULT 0 NOT NULL,
  PRIMARY KEY(`room_id`, `user_id`)
);
--> statement-breakpoint
ALTER TABLE `rooms` ADD COLUMN `stage_topic` text;
--> statement-breakpoint
ALTER TABLE `rooms` ADD COLUMN `stage_live` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `rooms` ADD COLUMN `stage_requests_enabled` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `user_room_settings` ADD COLUMN `spoiler_opt_in` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `user_group_settings` ADD COLUMN `suppress_role_mentions` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `groups` ADD COLUMN `join_mode` text DEFAULT 'invite_only' NOT NULL;
--> statement-breakpoint
CREATE TABLE `join_questions` (
  `id` text PRIMARY KEY NOT NULL,
  `group_id` text NOT NULL,
  `question` text NOT NULL,
  `position` integer DEFAULT 0 NOT NULL,
  `created_at` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `join_questions_group_idx` ON `join_questions` (`group_id`);
--> statement-breakpoint
CREATE TABLE `join_requests` (
  `id` text PRIMARY KEY NOT NULL,
  `group_id` text NOT NULL,
  `user_id` text NOT NULL,
  `answers` text NOT NULL DEFAULT '[]',
  `status` text NOT NULL DEFAULT 'pending',
  `reviewed_by` text,
  `created_at` integer DEFAULT 0 NOT NULL,
  `reviewed_at` integer
);
--> statement-breakpoint
CREATE INDEX `join_requests_group_status_idx` ON `join_requests` (`group_id`, `status`);
--> statement-breakpoint
ALTER TABLE `groups` ADD COLUMN `welcome_channel_id` text;
--> statement-breakpoint
ALTER TABLE `groups` ADD COLUMN `system_channel_id` text;
--> statement-breakpoint
ALTER TABLE `groups` ADD COLUMN `welcome_message` text;
