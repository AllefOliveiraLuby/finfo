-- Índice do poll de sinalização (1.0.7.1): sem ele, cada signalPoll
-- (1,2 s por usuário em voz) varria a tabela voice_signals inteira,
-- que nunca era limpa e só crescia.
CREATE INDEX `voice_signals_room_to_idx` ON `voice_signals` (`room_id`, `to_peer`, `id`);
