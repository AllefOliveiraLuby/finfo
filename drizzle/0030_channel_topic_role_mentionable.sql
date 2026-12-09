-- Assunto do canal, restrição de idade e menção de cargo (1.0.16 —
-- PACOTE 6, P0-11/P0-12/P1-7-parcial).
--
-- - rooms.topic: o "Assunto do canal" do modal de edição do canal
--   (máx. 1024 chars, validado na action saveRoom). NULL = sem assunto.
-- - rooms.is_age_restricted: a 3ª opção de "Visibilidade do conteúdo"
--   (Padrão / Canal de spoiler / Canal com restrição de idade). Hoje
--   só o campo + a escolha no modal — o gate de idade em si não existe
--   no FinFo (não há verificação de idade por canal; o campo fica
--   pronto para quando houver).
-- - roles.mentionable: o interruptor "Permitir que qualquer um
--   @mencione este cargo" da aba Exibição do editor de cargo (o
--   controle de menção em si é o P1-8, pacote posterior; aqui só o
--   campo + o interruptor, padrão 0 = só quem tem a permissão
--   mentionRoles menciona).
ALTER TABLE `rooms` ADD COLUMN `topic` text;
--> statement-breakpoint
ALTER TABLE `rooms` ADD COLUMN `is_age_restricted` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `roles` ADD COLUMN `mentionable` integer DEFAULT 0 NOT NULL;
