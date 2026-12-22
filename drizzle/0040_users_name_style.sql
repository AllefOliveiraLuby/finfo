-- Nameglow (1.1.4): estilo do nome por usuário (JSON {glow,color,grad,wave}).
-- Coluna nova nullable: contas existentes ficam sem estilo (cor do cargo).
ALTER TABLE `users` ADD `name_style` text;
