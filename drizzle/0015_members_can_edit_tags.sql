-- Permissão de editar tags por membro (Parte 4): o admin do grupo pode
-- conceder a um membro o direito de criar/apagar tags e atribuí-las.
-- Por padrão ninguém tem a permissão (0); o admin sempre pode editar
-- tags, com ou sem a flag (ver actions.ts / requireTagEditor).
ALTER TABLE `members` ADD COLUMN `can_edit_tags` integer NOT NULL DEFAULT 0;
