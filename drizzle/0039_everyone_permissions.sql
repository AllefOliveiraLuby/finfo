-- 1.1.1: @everyone editável igual ao Discord. NULL = permissões base
-- de fábrica (DEFAULT_CHANNEL_PERMISSIONS); JSON = conjunto efetivo
-- escolhido pelo admin em Cargos > Permissões padrão.
ALTER TABLE groups ADD COLUMN everyone_permissions text;
