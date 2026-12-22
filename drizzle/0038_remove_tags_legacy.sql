-- 1.1.1: remoção definitiva das Tags legadas (já eram cargos desde a
-- 1.0.9). Converte o único mecanismo vivo antes de apagar:
--  1. sala restrita por tag (rooms.restricted + room_tags, ids de
--     cargo) vira canal privado Discord: @everyone nega viewChannel,
--     cada cargo permitido permite viewChannel (merge com overrides
--     existentes, sem perder ex. deny sendMessages de anúncio).
--     restricted=1 sem cargo válido = sala aberta (semântica antiga),
--     não converte. Canal convertido desmarca sync com a categoria.
--  2. permissão editTags em cargos vira manageChannels+manageRoles.
--  3. members.can_edit_tags=1 recebe cargo legado com
--     manageChannels+manageRoles logo abaixo do Admin (posição 1),
--     preservando o poder de gerenciar canais/cargos que já tinha.
-- Depois apaga tabelas/colunas legadas. Cargos e atribuições ficam.
INSERT INTO room_overrides (id, room_id, target_type, target_id, allow, deny)
SELECT 'ovr-mig38-' || r.id || '-everyone', r.id, 'role', '@everyone', '[]', '["viewChannel"]'
FROM rooms r
WHERE r.restricted = 1
  AND EXISTS (
    SELECT 1 FROM room_tags rt JOIN roles ro ON ro.id = rt.tag_id AND ro.group_id = r.group_id
    WHERE rt.room_id = r.id
  )
ON CONFLICT (room_id, target_type, target_id) DO UPDATE SET
  deny = (SELECT json_group_array(value) FROM (SELECT value FROM json_each(room_overrides.deny) UNION SELECT 'viewChannel')),
  allow = COALESCE((SELECT json_group_array(value) FROM json_each(room_overrides.allow) WHERE value <> 'viewChannel'), '[]');
--> statement-breakpoint
INSERT INTO room_overrides (id, room_id, target_type, target_id, allow, deny)
SELECT 'ovr-mig38-' || r.id || '-' || rt.tag_id, r.id, 'role', rt.tag_id, '["viewChannel"]', '[]'
FROM rooms r
JOIN room_tags rt ON rt.room_id = r.id
JOIN roles ro ON ro.id = rt.tag_id AND ro.group_id = r.group_id
WHERE r.restricted = 1
ON CONFLICT (room_id, target_type, target_id) DO UPDATE SET
  allow = (SELECT json_group_array(value) FROM (SELECT value FROM json_each(room_overrides.allow) UNION SELECT 'viewChannel')),
  deny = COALESCE((SELECT json_group_array(value) FROM json_each(room_overrides.deny) WHERE value <> 'viewChannel'), '[]');
--> statement-breakpoint
UPDATE rooms SET permissions_synced = 0
WHERE restricted = 1
  AND EXISTS (
    SELECT 1 FROM room_tags rt JOIN roles ro ON ro.id = rt.tag_id AND ro.group_id = rooms.group_id
    WHERE rt.room_id = rooms.id
  );
--> statement-breakpoint
UPDATE roles
SET permissions = json_remove(
  json_set(permissions, '$.manageChannels', json('true'), '$.manageRoles', json('true')),
  '$.editTags'
)
WHERE json_extract(permissions, '$.editTags') = 1;
--> statement-breakpoint
UPDATE roles SET position = position + 1
WHERE position >= 1
  AND group_id IN (SELECT DISTINCT group_id FROM members WHERE can_edit_tags = 1);
--> statement-breakpoint
INSERT INTO roles (id, group_id, name, color, position, hoist, mentionable, permissions)
SELECT 'role-legado-' || g.id, g.id, 'Gerente de canais e cargos', '#99aab5', 1, 0, 0,
  '{"manageChannels":true,"manageRoles":true}'
FROM groups g
WHERE EXISTS (SELECT 1 FROM members m WHERE m.group_id = g.id AND m.can_edit_tags = 1)
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
INSERT OR IGNORE INTO member_roles (group_id, member_id, role_id)
SELECT group_id, id, 'role-legado-' || group_id FROM members WHERE can_edit_tags = 1;
--> statement-breakpoint
DROP TABLE room_tags;
--> statement-breakpoint
DROP TABLE member_tags;
--> statement-breakpoint
DROP TABLE tags;
--> statement-breakpoint
ALTER TABLE rooms DROP COLUMN restricted;
--> statement-breakpoint
ALTER TABLE members DROP COLUMN can_edit_tags;
