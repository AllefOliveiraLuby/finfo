-- AutoMod + Alertas de Atividade + Ações de Segurança + Lockout de
-- comandos (1.0.16 — Pacote 3, P0-5 + art. 30 + art. 32).
--
-- - automod_rules: regras por grupo (tipo palavras|spam|link, pattern
--   em JSON, ação block|warn|timeout, timeout_duration em segundos,
--   enabled). Checada em sendMessage antes de gravar; as 4 regras
--   padrão do Discord ("Bloquear spam de menções", "Conteúdo suspeito
--   de Spam foi bloqueado", "Bloquear palavras comumente sinalizadas",
--   "Bloquear palavras personalizadas") são semeadas em createGroup e
--   em listAutomodRules quando o grupo ainda não tem nenhuma.
-- - security_actions: pausas de convites e de DMs entre não-amigos
--   (type pause_invites|pause_dms), com prazo (until em ms), motivo e
--   resolução (resolved, resolved_by, resolved_note, resolved_at).
--   A pausa ativa barra joinByInvite e sendPv entre não-amigos.
-- - command_overrides: permissão por comando de aplicativo como
--   exceção às permissões gerais — por grupo, por comando e por alvo
--   (cargo|membro|everyone), allow 1/0. Resolvida em runAppCommand.
-- - groups.alert_channel_id: sala que recebe as mensagens do AutoMod
--   e dos Alertas de Atividade (NULL = sem canal — os alertas só
--   aparecem no banner e no registro de auditoria).
-- - groups.join_burst_threshold / join_burst_window_minutes /
--   dm_burst_threshold / dm_burst_window_minutes: limiares da
--   detecção de rajada (padrões: 5 entradas em 10 min; 10 DMs entre
--   não-amigos em 10 min), configuráveis em setSecuritySettings.
CREATE TABLE `automod_rules` (
  `id` text PRIMARY KEY NOT NULL,
  `group_id` text NOT NULL,
  `name` text NOT NULL,
  `type` text NOT NULL,
  `pattern` text DEFAULT '[]' NOT NULL,
  `action` text DEFAULT 'block' NOT NULL,
  `timeout_duration` integer,
  `enabled` integer DEFAULT 1 NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `automod_rules_group_idx` ON `automod_rules` (`group_id`);
--> statement-breakpoint
CREATE TABLE `security_actions` (
  `id` text PRIMARY KEY NOT NULL,
  `group_id` text NOT NULL,
  `type` text NOT NULL,
  `until` integer NOT NULL,
  `reason` text DEFAULT '' NOT NULL,
  `created_by` text NOT NULL,
  `created_at` integer NOT NULL,
  `resolved` integer DEFAULT 0 NOT NULL,
  `resolved_by` text,
  `resolved_note` text,
  `resolved_at` integer
);
--> statement-breakpoint
CREATE INDEX `security_actions_group_idx` ON `security_actions` (`group_id`, `created_at`);
--> statement-breakpoint
CREATE TABLE `command_overrides` (
  `id` text PRIMARY KEY NOT NULL,
  `command_id` text NOT NULL,
  `group_id` text NOT NULL,
  `target_type` text NOT NULL,
  `target_id` text NOT NULL,
  `allow` integer DEFAULT 1 NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `command_overrides_unique` ON `command_overrides` (`command_id`, `group_id`, `target_type`, `target_id`);
--> statement-breakpoint
ALTER TABLE `groups` ADD COLUMN `alert_channel_id` text;
--> statement-breakpoint
ALTER TABLE `groups` ADD COLUMN `join_burst_threshold` integer DEFAULT 5 NOT NULL;
--> statement-breakpoint
ALTER TABLE `groups` ADD COLUMN `join_burst_window_minutes` integer DEFAULT 10 NOT NULL;
--> statement-breakpoint
ALTER TABLE `groups` ADD COLUMN `dm_burst_threshold` integer DEFAULT 10 NOT NULL;
--> statement-breakpoint
ALTER TABLE `groups` ADD COLUMN `dm_burst_window_minutes` integer DEFAULT 10 NOT NULL;
