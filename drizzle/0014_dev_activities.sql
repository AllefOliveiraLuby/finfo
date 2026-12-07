-- Plataforma de Desenvolvedores do FinFo (Fase 4): Activities.
--
-- dev_app_activities: uma atividade por (app_id, name) — a aplicação
-- registra nome + URL no Portal do Desenvolvedor e o usuário lança a
-- atividade de dentro de uma sala (ver actions.ts /
-- registerDevAppActivity e listGroupActivities). A URL precisa ser
-- https://... ou http://localhost... (a mesma regra dos redirect
-- URIs do OAuth2); o iframe só abre para membros de grupos onde o bot
-- da aplicação está instalado.
CREATE TABLE `dev_app_activities` (
  `id` text PRIMARY KEY NOT NULL,
  `app_id` text NOT NULL,
  `name` text NOT NULL,
  `description` text NOT NULL DEFAULT '',
  `url` text NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `dev_app_activities_app_name_unique` ON `dev_app_activities` (`app_id`, `name`);
