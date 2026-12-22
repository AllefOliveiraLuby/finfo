-- Limpeza radical FinFo -> Discord (cópia de trabalho, 2026-12-15):
-- remove Powers/Coins/loja/banners pagos/magics/pawn/nameglow e o
-- Grupo Supremo. Avatar/banner de perfil continuam GRÁTIS (URL/data
-- URL enviada pelo usuário); banner de catálogo ("banner:<id>") é
-- limpo porque o catálogo/GIFs saíram do cliente.
-- IRREVERSÍVEL nos dados apagados: só aplicar com backup (o original
-- 1.0.25 está em backups/finfo-original-1.0.25-20261215).
UPDATE "users" SET "banner_url" = NULL WHERE "banner_url" LIKE 'banner:%';
--> statement-breakpoint
DROP TABLE IF EXISTS "owned_magics";
--> statement-breakpoint
DROP TABLE IF EXISTS "owned_banners";
--> statement-breakpoint
DROP TABLE IF EXISTS "trades";
--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "powers_free";
--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "nick_code";
--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "pawn_fx";
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "status" text NOT NULL DEFAULT 'online';
--> statement-breakpoint
ALTER TABLE "profile" DROP COLUMN "coins";
--> statement-breakpoint
ALTER TABLE "profile" DROP COLUMN "lifetime_active";
--> statement-breakpoint
ALTER TABLE "profile" DROP COLUMN "equipped_magic";
--> statement-breakpoint
ALTER TABLE "profile" DROP COLUMN "nick_code";
--> statement-breakpoint
ALTER TABLE "profile" DROP COLUMN "status_text";
--> statement-breakpoint
ALTER TABLE "profile" DROP COLUMN "pawn_fx";
--> statement-breakpoint
ALTER TABLE "profile" DROP COLUMN "avatar_url";
--> statement-breakpoint
ALTER TABLE "profile" DROP COLUMN "banner_url";
--> statement-breakpoint
ALTER TABLE "profile" DROP COLUMN "about";
--> statement-breakpoint
ALTER TABLE "groups" DROP COLUMN "is_supreme";
--> statement-breakpoint
ALTER TABLE "members" DROP COLUMN "pawn";
--> statement-breakpoint
ALTER TABLE "members" DROP COLUMN "magic";
--> statement-breakpoint
ALTER TABLE "messages" DROP COLUMN "pawn";
--> statement-breakpoint
ALTER TABLE "messages" DROP COLUMN "magic";
--> statement-breakpoint
ALTER TABLE "messages" DROP COLUMN "used_powers";
--> statement-breakpoint
ALTER TABLE "messages" DROP COLUMN "nick_code";
--> statement-breakpoint
ALTER TABLE "pv_messages" DROP COLUMN "used_powers";
--> statement-breakpoint
ALTER TABLE "voice_participants" DROP COLUMN "pawn";
--> statement-breakpoint
-- Cargo VIP universal (tag-vip-<grupo>, dado a todo mundo): sai.
-- Cargos criados pelos admins (inclusive um chamado "VIP" com outro
-- id) ficam intactos.
DELETE FROM "member_roles" WHERE "role_id" LIKE 'tag-vip-%';
--> statement-breakpoint
DELETE FROM "member_tags" WHERE "tag_id" LIKE 'tag-vip-%';
--> statement-breakpoint
DELETE FROM "roles" WHERE "id" LIKE 'tag-vip-%';
--> statement-breakpoint
DELETE FROM "tags" WHERE "id" LIKE 'tag-vip-%';
