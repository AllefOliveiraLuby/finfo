-- 1.0.9 — banner e "sobre mim" POR USUÁRIO + posse de banners da loja.
--
-- Até a 0021, banner/about viviam na linha global `profile` (id=1) —
-- quem equipava por último vencia para todo mundo. Agora cada conta tem
-- o SEU banner e o SEU "sobre mim" em `users` (banner_url / about), e a
-- posse de banners do catálogo vive em `owned_banners` (uma linha por
-- (conta, banner)). As colunas globais `profile.banner_url` / `profile.about`
-- NÃO são apagadas — ficam como legado sem uso (leitura/rollback); o
-- servidor não escreve mais nelas.
ALTER TABLE `users` ADD COLUMN `banner_url` text;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `about` text;
--> statement-breakpoint
CREATE TABLE `owned_banners` (
  `user_id` text NOT NULL,
  `banner_id` text NOT NULL,
  `bought_at` integer NOT NULL,
  PRIMARY KEY(`user_id`, `banner_id`)
);
