-- LGPD: idade mínima (18+) e registro de consentimento por conta.
-- date_of_birth em milissegundos (nullable: contas legadas, criadas
-- antes desta migração, não têm data de nascimento nem consentimento
-- registrado — elas passam pela tela de aceite no próximo login, sem
-- serem apagadas). consent_version carimba a versão vigente da política
-- no momento do aceite (ver server/src/lgpd.ts).
--
-- Os marcadores de quebra entre as instruções são obrigatórios: o
-- migrador do Drizzle só executa a primeira instrução do arquivo sem
-- eles (o resto é ignorado silenciosamente na preparação do SQLite).
ALTER TABLE `users` ADD COLUMN `date_of_birth` integer;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `consent_privacy_at` integer;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `consent_terms_at` integer;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `consent_version` text;
