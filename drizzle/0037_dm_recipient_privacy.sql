-- Privacidade das DMs (1.1.1): a conversa passa a ser o PAR
-- (author_id, recipient_id). Antes pv_messages só tinha peer_id (o
-- destinatário na visão de quem enviou): mensagens de pessoas
-- diferentes para o mesmo destinatário se misturavam na mesma
-- conversa e listPv/listPvThreads não exigiam sessão — qualquer
-- usuário via conversas privadas alheias.
ALTER TABLE "pv_messages" ADD COLUMN "recipient_id" text;
--> statement-breakpoint
-- Backfill: peer_id já era o id da conta do destinatário nas DMs
-- abertas pela lista de amigos.
UPDATE "pv_messages" SET "recipient_id" = "peer_id"
WHERE "recipient_id" IS NULL AND "peer_id" IN (SELECT "id" FROM "users");
--> statement-breakpoint
-- DMs abertas pela lista de membros usavam o id da linha de membro:
-- resolve para a conta dona da linha.
UPDATE "pv_messages" SET "recipient_id" = (
  SELECT "user_id" FROM "members" WHERE "members"."id" = "pv_messages"."peer_id"
)
WHERE "recipient_id" IS NULL
  AND EXISTS (SELECT 1 FROM "members" WHERE "members"."id" = "pv_messages"."peer_id" AND "members"."user_id" IS NOT NULL);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pv_messages_pair_idx" ON "pv_messages" ("author_id", "recipient_id");
