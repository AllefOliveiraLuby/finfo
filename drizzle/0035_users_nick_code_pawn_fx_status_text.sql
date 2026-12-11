-- Cor/glow do nome, peão e status POR USUÁRIO (migração 0035):
-- até a 0034 esses três campos viviam SÓ na linha global única
-- `profile` (id=1): quem salvava o nick por último vencia para todo
-- mundo (a cor do Leo Garcia mudava o nome do Allef). Agora cada conta
-- tem os seus em `users` (mesmo precedente das 0022/0025 para
-- banner/avatar). A linha global `profile.nick_code` fica intacta sem
-- uso (leitura/rollback) — o servidor não escreve mais nela.
ALTER TABLE "users" ADD COLUMN "nick_code" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "pawn_fx" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "status_text" text;
--> statement-breakpoint
-- Backfill (decisão do Allef, 2026-12-11): por padrão todo usuário já
-- entra com uma cor de nome aleatória. O valor global antigo não pode
-- ser atribuído a ninguém (era compartilhado), então cada conta sem
-- cor recebe um sorteio da MESMA paleta do servidor (as 20 cores
-- padrão de cargo do Discord, legíveis em fundo escuro — ver
-- NAME_COLOR_PALETTE em server/src/actions.ts; se mudar lá, mude
-- aqui também). Só preenche NULL — nunca sobrescreve escolha explícita
-- (não há nenhuma por usuário antes desta migração). pawn_fx e
-- status_text ficam NULL (nunca escolhidos = sem efeito / sem texto).
UPDATE "users" SET "nick_code" = '(glow#0#' || CASE abs(random()) % 20
  WHEN 0 THEN '1abc9c'
  WHEN 1 THEN '2ecc71'
  WHEN 2 THEN '3498db'
  WHEN 3 THEN '9b59b6'
  WHEN 4 THEN 'e91e63'
  WHEN 5 THEN 'f1c40f'
  WHEN 6 THEN 'e67e22'
  WHEN 7 THEN 'e74c3c'
  WHEN 8 THEN '95a5a6'
  WHEN 9 THEN '5865f2'
  WHEN 10 THEN '57f287'
  WHEN 11 THEN 'fee75c'
  WHEN 12 THEN 'eb459e'
  WHEN 13 THEN 'ed4245'
  WHEN 14 THEN '00aff4'
  WHEN 15 THEN 'faa61a'
  WHEN 16 THEN '43b581'
  WHEN 17 THEN 'f47fff'
  WHEN 18 THEN '99aab5'
  ELSE 'ffffff'
  END || ')' WHERE "nick_code" IS NULL;
--> statement-breakpoint
-- Backfill do banner (mesma decisão): conta existente sem banner recebe
-- um sorteado dos 85 — só preenche NULL, uma única vez, nesta migração.
-- Depois dela o servidor nunca re-sorteia (não há backfill preguiçoso
-- em loadState, de propósito: limpar o banner é escolha explícita e
-- fica limpo).
UPDATE "users" SET "banner_url" = 'banner:' || CASE abs(random()) % 85
  WHEN 0 THEN 'dragonball-1'
  WHEN 1 THEN 'dragonball-2'
  WHEN 2 THEN 'dragonball-3'
  WHEN 3 THEN 'dragonball-4'
  WHEN 4 THEN 'dragonball-5'
  WHEN 5 THEN 'lol-1'
  WHEN 6 THEN 'lol-2'
  WHEN 7 THEN 'lol-3'
  WHEN 8 THEN 'lol-4'
  WHEN 9 THEN 'lol-5'
  WHEN 10 THEN 'mario-1'
  WHEN 11 THEN 'mario-2'
  WHEN 12 THEN 'mario-3'
  WHEN 13 THEN 'mario-4'
  WHEN 14 THEN 'mario-5'
  WHEN 15 THEN 'bomberman-1'
  WHEN 16 THEN 'bomberman-2'
  WHEN 17 THEN 'bomberman-3'
  WHEN 18 THEN 'bomberman-4'
  WHEN 19 THEN 'bomberman-5'
  WHEN 20 THEN 'tibia-1'
  WHEN 21 THEN 'tibia-2'
  WHEN 22 THEN 'tibia-3'
  WHEN 23 THEN 'tibia-4'
  WHEN 24 THEN 'tibia-5'
  WHEN 25 THEN 'cs2-1'
  WHEN 26 THEN 'cs2-2'
  WHEN 27 THEN 'cs2-3'
  WHEN 28 THEN 'cs2-4'
  WHEN 29 THEN 'cs2-5'
  WHEN 30 THEN 'pokemon-1'
  WHEN 31 THEN 'pokemon-2'
  WHEN 32 THEN 'pokemon-3'
  WHEN 33 THEN 'pokemon-4'
  WHEN 34 THEN 'pokemon-5'
  WHEN 35 THEN 'muonline-1'
  WHEN 36 THEN 'muonline-2'
  WHEN 37 THEN 'muonline-3'
  WHEN 38 THEN 'muonline-4'
  WHEN 39 THEN 'muonline-5'
  WHEN 40 THEN 'poe2-1'
  WHEN 41 THEN 'poe2-2'
  WHEN 42 THEN 'poe2-3'
  WHEN 43 THEN 'poe2-4'
  WHEN 44 THEN 'poe2-5'
  WHEN 45 THEN 'mortalkombat-1'
  WHEN 46 THEN 'mortalkombat-2'
  WHEN 47 THEN 'mortalkombat-3'
  WHEN 48 THEN 'mortalkombat-4'
  WHEN 49 THEN 'mortalkombat-5'
  WHEN 50 THEN 'gta6-1'
  WHEN 51 THEN 'gta6-2'
  WHEN 52 THEN 'gta6-3'
  WHEN 53 THEN 'gta6-4'
  WHEN 54 THEN 'gta6-5'
  WHEN 55 THEN 'nfs-1'
  WHEN 56 THEN 'nfs-2'
  WHEN 57 THEN 'nfs-3'
  WHEN 58 THEN 'nfs-4'
  WHEN 59 THEN 'nfs-5'
  WHEN 60 THEN 'monsterhunter-1'
  WHEN 61 THEN 'monsterhunter-2'
  WHEN 62 THEN 'monsterhunter-3'
  WHEN 63 THEN 'monsterhunter-4'
  WHEN 64 THEN 'monsterhunter-5'
  WHEN 65 THEN 'valorant-1'
  WHEN 66 THEN 'valorant-2'
  WHEN 67 THEN 'valorant-3'
  WHEN 68 THEN 'valorant-4'
  WHEN 69 THEN 'valorant-5'
  WHEN 70 THEN 'dota2-1'
  WHEN 71 THEN 'dota2-2'
  WHEN 72 THEN 'dota2-3'
  WHEN 73 THEN 'dota2-4'
  WHEN 74 THEN 'dota2-5'
  WHEN 75 THEN 'diablo4-1'
  WHEN 76 THEN 'diablo4-2'
  WHEN 77 THEN 'diablo4-3'
  WHEN 78 THEN 'diablo4-4'
  WHEN 79 THEN 'diablo4-5'
  WHEN 80 THEN 'cod-1'
  WHEN 81 THEN 'cod-2'
  WHEN 82 THEN 'cod-3'
  WHEN 83 THEN 'cod-4'
  ELSE 'cod-5'
  END WHERE "banner_url" IS NULL;
--> statement-breakpoint
-- Posse do banner sorteado (e de qualquer banner equipado sem linha):
-- registra em owned_banners para a loja mostrar como possuído. OR
-- IGNORE porque quem já tem a linha não ganha outra.
INSERT OR IGNORE INTO "owned_banners" ("user_id", "banner_id", "bought_at")
SELECT "id", substr("banner_url", 8), CAST(strftime('%s', 'now') AS INTEGER) * 1000 FROM "users" WHERE "banner_url" LIKE 'banner:%';
