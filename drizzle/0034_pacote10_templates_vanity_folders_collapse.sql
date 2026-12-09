-- PACOTE 10 da 1.0.16 (P1-9, P1-12, P1-14, P1-16, P1-17, P1-18, P1-19):
-- modelos de servidor, convite personalizado (vanity), cor da pasta,
-- colapso de categorias sincronizado.
CREATE TABLE "server_templates" (
  "id" text PRIMARY KEY NOT NULL,
  "group_id" text NOT NULL,
  "name" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "snapshot" text NOT NULL DEFAULT '{}',
  "source_hash" text NOT NULL DEFAULT '',
  "created_by" text,
  "created_at" integer NOT NULL DEFAULT 0,
  "updated_at" integer NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX "server_templates_group_idx" ON "server_templates" ("group_id");
--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN "vanity_code" text;
--> statement-breakpoint
CREATE UNIQUE INDEX "groups_vanity_code_unique" ON "groups" ("vanity_code");
--> statement-breakpoint
ALTER TABLE "group_folders" ADD COLUMN "color" text;
--> statement-breakpoint
ALTER TABLE "user_group_settings" ADD COLUMN "collapsed_categories" text NOT NULL DEFAULT '[]';
