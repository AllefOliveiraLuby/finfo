-- Regras do servidor + níveis de verificação (1.0.16 — Pacote 4,
-- P0-8/P0-9).
--
-- - server_rules: as regras do grupo, em ordem (position, 0-based,
--   máx. 16 — o limite do Discord), cada uma com até 500 chars.
--   Enquanto o grupo tem ≥1 regra, o gate de aceite vale: quem não
--   aceitou nem foi verificado manualmente não envia mensagem, não
--   reage e não manda DM a membros do grupo. Sem regra, não há gate.
-- - groups.rules_channel_id: sala de texto do grupo onde as regras
--   são exibidas (NULL = sem canal — as regras aparecem só na tela
--   de aceite).
-- - groups.verification_level: 0 Nenhum, 1 e-mail verificado,
--   2 conta criada há +5 min, 3 membro do grupo há +10 min.
--   ADAPTAÇÃO ao FinFo: NÃO há nível de telefone — o FinFo não
--   verifica telefone; o "Mais alto" do Discord (nível 4) não existe
--   aqui. Os níveis são cumulativos (cada um inclui os anteriores),
--   como no Discord. E-mail verificado = conta Google (o Google
--   verifica o e-mail); conta por usuário/senha não tem e-mail
--   verificado até existir confirmação por e-mail no FinFo.
-- - members.verified: verificação manual — o admin/moderador marcou
--   o membro como verificado e o aceite das regras deixa de ser
--   exigido para ele.
-- - members.rules_accepted já existe desde a migração 0027
--   (preparado no Pacote 2); aqui só ganha o gate.
CREATE TABLE `server_rules` (
  `id` text PRIMARY KEY NOT NULL,
  `group_id` text NOT NULL,
  `position` integer DEFAULT 0 NOT NULL,
  `text` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `server_rules_group_idx` ON `server_rules` (`group_id`);
--> statement-breakpoint
ALTER TABLE `groups` ADD COLUMN `rules_channel_id` text;
--> statement-breakpoint
ALTER TABLE `groups` ADD COLUMN `verification_level` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `members` ADD COLUMN `verified` integer DEFAULT 0 NOT NULL;
