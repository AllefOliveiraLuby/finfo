-- Moderação (1.0.16 — P0-2, P0-3, P0-4, P0-6, P1-10).
--
-- - audit_log: registro de auditoria imutável por grupo (quem fez, o
--   quê, quando, motivo, alvo e detalhes em JSON). Escrito por
--   logAudit() em TODA ação de moderação/administração (kick, ban,
--   timeout, apagar mensagem, mudanças de cargo/canal/permissões,
--   revogar/regenerar convite, transferir admin, resolver denúncia,
--   mover na voz, prune). Lido por listAuditLog (filtro por ação/ator
--   + paginação). O grupo some com a cascata (deleteGroupCascade),
--   então o log de "excluir grupo" não é gravado — não haveria onde
--   lê-lo depois.
-- - group_bans: banidos por grupo (PK grupo+usuário). O banido não
--   entra por convite (joinByInvite checa antes de criar a linha).
-- - members.timeout_until (ms, NULL = sem castigo): castigo (timeout)
--   expira sozinho — toda leitura trata valor passado como ausente,
--   sem job separado.
-- - members.last_seen_at (ms): última atividade registrada (envio de
--   mensagem, reação, entrada/heartbeat na voz). Base do prune
--   (P1-10). Backfill com o instante da migração: sem ele, o primeiro
--   prune após a 1.0.16 contaria TODOS os membros antigos como
--   inativos (nunca vistos).
-- - members.joined_at (ms): data de entrada no grupo (P0-6, Página de
--   Membros). Sem coluna antes — a linha de membro não tinha nenhuma
--   data. Backfill com o instante da migração; linhas novas gravam
--   Date.now() em ensureMemberRowForUserInGroup.
-- - members.invite_code: código do convite usado para entrar (P0-6).
--   NULL em linhas antigas e no criador de grupos legados; o criador
--   de grupo novo e quem entra por convite gravam o código.
-- - members.rules_accepted (0/1): aceite das regras do servidor.
--   Campo PREPARADO para o P0-8 (Exibição de Regras) — até lá, sempre
--   0 e sem gate; listMembersAdmin já o expõe.
CREATE TABLE `audit_log` (
  `id` text PRIMARY KEY NOT NULL,
  `group_id` text NOT NULL,
  `actor_id` text NOT NULL,
  `action` text NOT NULL,
  `target_id` text,
  `reason` text,
  `details` text DEFAULT '{}' NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `audit_log_group_created_idx` ON `audit_log` (`group_id`, `created_at`);
--> statement-breakpoint
CREATE TABLE `group_bans` (
  `group_id` text NOT NULL,
  `user_id` text NOT NULL,
  `reason` text NOT NULL,
  `banned_by` text NOT NULL,
  `created_at` integer NOT NULL,
  PRIMARY KEY (`group_id`, `user_id`)
);
--> statement-breakpoint
ALTER TABLE `members` ADD COLUMN `timeout_until` integer;
--> statement-breakpoint
ALTER TABLE `members` ADD COLUMN `last_seen_at` integer;
--> statement-breakpoint
ALTER TABLE `members` ADD COLUMN `joined_at` integer;
--> statement-breakpoint
ALTER TABLE `members` ADD COLUMN `invite_code` text;
--> statement-breakpoint
ALTER TABLE `members` ADD COLUMN `rules_accepted` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE `members` SET `last_seen_at` = CAST(strftime('%s', 'now') AS INTEGER) * 1000 WHERE `last_seen_at` IS NULL;
--> statement-breakpoint
UPDATE `members` SET `joined_at` = CAST(strftime('%s', 'now') AS INTEGER) * 1000 WHERE `joined_at` IS NULL;
