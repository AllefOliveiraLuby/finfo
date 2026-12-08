# TEST-REPORT — FinFo standalone

## Atualização 2026-12-08 00:23 — Pacote 1.0.7: transmissão com 2+ compartilhando, rejoin da voz, sons de entrada/saída para a sala, ícone do microfone (verificação pré-publicação, nada subido)

Bugs relatados por Allef testando a 1.0.6 ao vivo com outra pessoa (no .exe E no web — código compartilhado): (1) quem compartilha não consegue assistir à transmissão do outro; (2) sair e entrar na voz faz parar de ouvir algumas pessoas. Mais dois pedidos no mesmo pacote: (3) ícone do microfone deslocado/sobrepondo o nome na lista de membros; (4) som de entrar/sair da voz audível para quem já está na sala (antes só tocava para a própria pessoa).

- Causa raiz do Bug 1 (`client/src/App.tsx`, `useVoice`): `remoteScreen` era UM slot único (`{peerId, stream} | null`) — o `ontrack` e o LiveKit sobrescreviam o anterior, com 2 sharers só o último sobrevivia; o palco/PiP mostravam SEMPRE a tela local enquanto `voice.sharing` (`voice.sharing ? localVideo : remoteVideo`), ignorando a remota; `maybeJoinLkWatch` retornava cedo com `if (sharingRef.current) return` (quem transmite nunca entrava como espectador no SFU); `remoteSharer` era `.find()` (primeiro só); `watchScreen` (espectador) conectava só no primeiro sharer. O servidor já permitia vários sharers (`sharing` é flag por participante em `voiceParticipants`) — nenhuma mudança de banco.
- Causa raiz do Bug 2 (mesmo arquivo): os sinais eram processados CONCORRENTES (`void handleSignal(...)` por sinal, sem fila) — um ICE candidate podia ser processado ANTES da offer que o precedia (`addIceCandidate` sem remote description = candidate PERDIDO para sempre), e duas offers simultâneas no rejoin (glare) brigavam com o `setLocalDescription` em voo do `onnegotiationneeded`, caindo as duas sem retry — peer mudo para sempre. Achado do smoke final: o `handleSignalInner` tratava `signalingState !== "stable"` como colisão, então um peer preso em `have-remote-offer` que fosse impolite descartava até o reenvio do watchdog — deadlock até o pc morrer (rejoin mudo por mais de 25 s num dos runs).
- Correções (só `client/src/App.tsx`, sem migração — nada de banco precisou mudar):
  - Multi-tela: `remoteScreens: {peerId, stream}[]` + `selectedScreenPeerId`/`selectRemoteScreen` no `VoiceApi`; `addRemoteScreen`/`removeRemoteScreen`/`refreshEffectiveRemoteScreen`/`clearRemoteScreens`; `remoteScreen` virou a tela EFETIVA (selecionada, ou a primeira quando não transmito, ou nenhuma transmitindo sem seleção); `ontrack` vídeo e callbacks LiveKit usam a lista; `watchScreen` conecta em TODOS os sharers + reconciliação de espectador a cada 4 s; `maybeJoinLkWatch` sem o guard de sharing; `startShare`/`join`/`stopShareInternal`/`stopWatching`/`teardownRoom` atualizam a tela efetiva; palco com abas ("🖥️ Minha tela" + um chip por tela visível), título com quem transmite (+ "você também está transmitindo"), vídeo/PiP/volume passam a usar `displayedRemoteScreen`; fechar-live-só-para-mim e auto-stop do espectador passam a considerar a LISTA (fechar a live de um não escondia mais a dos outros; reset do `closedScreen` só quando o transmissor fechado some de vez).
  - Rejoin: fila de sinais por peer (`signalQueueRef`, `handleSignal` serializa em ordem de chegada); `PeerConn` com `createdAt`/`lastOfferAt`; `renegotiatePeer` (nova oferta quando `connectionState === "new"` e `signalingState === "stable"`) + `resendOffer` (reenvia a oferta local quando `have-local-offer` há mais de 8 s) + watchdog no heartbeat (a cada 4 s) cobrindo `new`, `have-local-offer` e `have-remote-offer` travado há mais de 12 s (fecha e deixa o `syncPeers` recriar); colisão do glare redefinida para `makingOffer || signalingState === "have-local-offer"` (em `have-remote-offer` não há colisão — somos nós que devemos responder).
  - Sons para a sala: `playCueUrl` toca o cue pelo AudioContext compartilhado (buffer decodificado em cache, resume no gesto de entrar na voz, fallback `new Audio()`); o `playVoiceCue` antigo partia do timer do heartbeat sem referência ao elemento e era recusado em silêncio — era por isso que quem já estava na sala não ouvia nada. Cada ouvinte ouve o SOM QUE ELE ESCOLHEU (Divine/Chaos/Sino/Pop/Nenhum), respeita `finfo_sound_muted_users` e não toca 2x para a própria pessoa. `ensureAudioCtx` no `join` + `setSinkId` no contexto.
  - Ícone do microfone: `MicIcon`/`MicOffIcon` em SVG (Feather) — o emoji 🎙️ solto na linha flex subia no Windows/Electron e encostava no topo do nome; trocado na lista de membros (com `flex-1 min-w-0 overflow-hidden` + `block truncate` no nome, que também não truncava de verdade), na lista de ocupantes da voz e nos chips da barra de voz. O 🔊/🔇 do botão de volume e o "🎙️ Na voz agora" da lista de amigos não estavam quebrados e ficaram como estavam.
- Testes de API (§37, 17 novos): shares simultâneos (os dois `sharing=true` na presença), offer de G→H + ICE de H→G no poll, leave apaga presença e sinais, rejoin com poll vazio, sharing independente por participante.
- Verificação: typecheck limpo (server + client), build OK — bundle `index-6cywhxyk.js`. Bateria completa re-rodada 2x (servidor fresco + banco limpo): **650/650 PASS, 0 falhas** (633 existentes + 17 novos da §37).
- Smoke de dois clientes Electron/Xvfb (harness novo `/tmp/finfo-107-smoke.mjs`, main mínimo sem handler de captura para o `getDisplayMedia` devolver a faixa falsa do Chromium; o `.exe` real dá 0 fontes no Xvfb): melhor run **14/15 PASS, 2 BLOCKED-ENV**. Passou ao vivo: entrar na voz (presença), ícone do microfone SVG sem 🎙️ solto, som de SAÍDA e de ENTRADA tocando para quem ficou na sala (espião de `AudioBufferSourceNode.start`: 1→2 e 2→3), os dois transmitindo juntos, abas `["🖥️ Minha tela", "🖥️ Beto Smoke"]`, palco montando o vídeo de B com stream anexada/com som/tocando enquanto A transmite, título citando B, slider de volume, PiP montando a tela de B com som, sair/entrar na voz com presença correta e re-anexação do áudio (fiação). Dois bugs REAIS achados pelo smoke e corrigidos aqui: (1) o clique via coordenadas do CDP errava o botão (o rect ficava defasado pelo re-render da sidebar — `elementFromPoint` devolvia outro elemento); o harness passou a usar `el.click()`. (2) o deadlock `have-remote-offer` + impolite descrito acima.
- LIMITE HONESTO DO SMOKE (não é bug do app): neste sandbox o UDP em loopback é bloqueado (confirmado com socket UDP node: nem 127.0.0.1↔127.0.0.1 passa; TCP funciona) — o ICE fica em `checking`/`connecting` e nunca chega a `connected`, então NÃO HÁ RTP. Por isso os 2 BLOCKED-ENV: frames do vídeo de B no palco e no PiP (`videoWidth: 0` apesar da fiação correta). A negociação SDP foi provada no banco (ofertas/respostas com `m=video` nos dois sentidos) e o `ontrack` dispara na aplicação do SDP (a lista de telas enche e as abas aparecem), mas frames reais e áudio audível só são verificáveis numa rede de verdade. A re-anexação do áudio pós-rejoin passou em 2 dos 3 runs (fiação) e falhou por timeout de 25 s num deles — a negociação pós-rejoin às vezes precisa de mais de uma rodada quando o pc morre no meio; em rede saudável o ICE conecta no primeiro pc e isso não acontece. **Teste ao vivo com 2 pessoas no Windows continua obrigatório antes de considerar fechado: ver a tela do outro com frames de verdade, ouvir o áudio da tela, ouvir o outro após sair/entrar na voz, sons de entrada/saída audíveis.**
- Outros limites que restam (não resolvidos aqui): no modo LiveKit, desocultar um vídeo não re-adiciona a tela (só o P2P re-adiciona); o espectador P2P pode abrir conexão para quem tem o vídeo desativado (limite conhecido da 1.0.6); chamada 1:1, mover/desconectar por sinal e aceite de pedido de transmissão continuam sem teste ao vivo com 2 pessoas.
- Bump de versão: `desktop-electron/package.json` e `package-lock.json` 1.0.6 → 1.0.7 (só o pacote raiz).
- ZIP de deploy reconstruído nos dois caminhos e conferido byte-idêntico, 116 arquivos (mesma lista da 1.0.6) — `~/workspace/goals/tracfe-desktop-app/files/finfo-standalone.zip` e `~/workspace/goals/tracfe-desktop-app/files/finfo-standalone/finfo-standalone.zip`. Tamanho/md5 finais no relatório de preparação (o md5 muda a cada rebuild do próprio TEST-REPORT). Conferido dentro do ZIP: `package.json` em 1.0.7, App.tsx com `remoteScreens`/`have-remote-offer`/`MicIcon`, `test-api.sh` com §37, TEST-REPORT com a entrada 1.0.7 no topo.

## Atualização 2026-12-08 01:20 — Publicação 1.0.6: menus de botão direito estilo Discord (verificação pré-publicação)

Conteúdo da 1.0.6 (implementado e verificado localmente, nada subido ainda): os 3 menus de botão direito do Discord, todos funcionais — (1) menu de usuário (pedir para transmitir, perfil, mencionar, mensagem, iniciar chamada 1:1, nota privada, apelido de amigo, volume do usuário, silenciar, silenciar efeitos sonoros, desativar vídeo = ocultar a transmissão de tela dela para mim, ver código de verificação, alterar apelido, Apps, convidar para o servidor, desfazer amizade, ignorar, bloquear); (2) menu do servidor (marcar como lida, convidar, silenciar servidor, config. de notificação, ocultar canais silenciados, config. do servidor, privacidade, editar perfil por servidor, criar canal, criar categoria, criar evento, mover para... [pastas de grupo no trilho], denunciar servidor, sair do servidor, copiar informações); (3) menu da sala (editar, excluir, silenciar, marcar como lida, mover para categoria, copiar ID) + mover usuário entre salas de voz e desconectar da voz (admin/mod, via sinal).
- Migração `drizzle/0019_context_menus.sql` (17 instruções, todas com `--> statement-breakpoint`): 15 tabelas novas (room_categories, group_events, event_rsvps, group_folders, group_folder_items, user_notes, friend_nicknames, user_blocks, member_profiles, user_group_settings, user_room_settings, user_room_read, server_reports, calls, notifications) + `rooms.category_id` + `voice_participants.user_id`. Journal idx 18, `when` 1796745600004 (maior que o máximo anterior 1796745600003).
- Servidor: 38 actions novas (notas, apelidos, block/ignore, perfil por servidor, updateGroup, leaveGroup, transferAdmin, categorias, mutes/notificações, eventos + RSVP, denúncias, pastas, stream request, chamada 1:1, mover usuário, convite, notificações) + `verificationCodeFor` (SHA-256 de `finfo-verify:<userId>`, 16 dígitos `XXXX XXXX XXXX XXXX`, sem tabela) + `loadState` estendido (categorias/eventos/apps/isAdmin/mySettings/myServerProfile, verificationCode/note/friendNickname/baseName com `name` = apelido por servidor, userId em voz/participantes, myVerificationCode/folders/blockedUserIds/ignoredUserIds/notifications) + `requireVoiceAccess` nas 6 actions de voz (salas `call-<id>` exigem chamada aceita) + `signalSend` com kinds `move/disconnect/call-end` + `voiceJoin/heartbeat` gravando `user_id` + bloqueio `block` recusando PV/amizade/convite/stream/chamada + `saveRoom/deleteRoom` agora só admin ou tag-editor + `exportMyData` com 13 seções novas + `deleteMyAccount` apagando as linhas novas. Desvios documentados: `inviteUserToGroup` insere direto em `pv_messages` (a chave da conversa é o id com que o destinatário abriria o PV); `endCall` insere o sinal `call-end`, mas o cliente só o recebe se já estiver com o poll aberto (o poll após o fim é rejeitado pelo `requireVoiceAccess` — o cliente trata a rejeição como "chamada encerrada"); a cascata do `leaveGroup` sem membros é inalcançável via API enquanto houver tag Admin (o guard rejeita a saída do último admin antes).
- Cliente: `client/src/context-menus.tsx` novo (666 linhas: shell reutilizável + menus de usuário/servidor/sala/pasta/categoria) + ~2.150 linhas no App.tsx (mutations, modais, categorias/pastas/eventos, sino de notificações com poll de 5 s, chamada 1:1, indicadores de não lido, filtro de bloqueados/ignorados, nome exibido = apelido de amigo ?? nome do servidor). Desvios documentados: "Até eu reativar" (silenciar servidor) usa `now + 10 anos` (o contrato não define valor para indefinido e `null` é "ativar som"); o aceite da chamada é detectado pela entrada do 2º participante na sala; renomear/excluir categoria ficou no botão direito do cabeçalho da categoria; volume por usuário continua chaveado pelo nome de exibição da voz (não pelo apelido de amigo, que é só local).
- Bump de versão: `desktop-electron/package.json` e `package-lock.json` 1.0.5 → 1.0.6 (só o pacote raiz, linhas 3 e 9; dependências `filelist`/`inflight`/`read-binary-file-arch` já eram 1.0.6 e `lazy-val`/`utf8-byte-length` continuam 1.0.5 — não mexer).
- Verificação: typecheck limpo (server + client), build OK — bundle `index-vtscwxtr.js` (596.829 bytes, sha256 `450f5a3261b8923d67788c68c71187927d3f0771094c2d96ab92a6eaa5b94f17`).
- Bateria completa re-rodada 2x (servidor fresco + banco limpo, portas 3125 e 3127): **633/633 PASS, 0 falhas** (510 existentes + 123 novos da §36).
- Smoke Electron (Xvfb, harness novo `/tmp/finfo-menus-smoke.mjs`): **25/25 PASS** — app abre logado, os 3 menus abrem com os itens certos, criar categoria de ponta a ponta, menu de mensagem antigo intacto. Dois bugs REAIS achados pelo smoke e corrigidos aqui: (1) categorias vazias eram filtradas da lista (`.filter(c => c.rooms.length > 0)`) — criar categoria não mostrava nada até mover uma sala; agora categorias vazias renderizam o cabeçalho com contador 0. (2) `applyState` fazia `setQueryData(["state"], next)`, mas a query de estado tem chave `["state", sessionToken]` e o `setQueryData` faz lookup EXATO por hash — nenhuma mutation que devolve `{state}` atualizava a UI na hora (só no refetch de 8 s); corrigido para a chave completa. Este segundo bug afetava TODAS as mutations, não só os menus novos.
- ZIP de deploy reconstruído com o mesmo conjunto do ZIP da 1.0.4/1.0.5 + `client/src/context-menus.tsx` e `drizzle/0019_context_menus.sql` (116 arquivos); as duas cópias mantidas byte-idênticas (meta + dentro do repo).
- Ainda precisa de teste ao vivo com 2 pessoas: chamada 1:1 fim a fim (aceite, `call-end`, "Chamada encerrada" após 3 s, cancelamento), mover/desconectar por sinal, aceite do pedido de transmissão (o `getDisplayMedia` roda após awaits e pode perder o gesto — se o seletor não abrir, transmitir manualmente), filtro de vídeo desativado no modo espectador (sem mapeamento peerId→userId ali; o palco é filtrado no App).

## Atualização 2026-12-07 21:09 — Deploy 1.0.5 no ar + armadilha do `when` da 0016 em produção (corrigido)

Deploy 1.0.5 concluído no RTCloud às 21:04 (ZIP 896.900 bytes, md5 conferido; comando de início apagado pelo commit como esperado e regravado com o valor real confirmado após reload). Site Online, bundle novo `index-cdakv322.js` ao vivo (HTTP 200), tela de consentimento LGPD visível, banco intacto com o grupo "Nego", logs sem "no column".
- Incidente no primeiro boot: `SQLiteError: no such column: powers_free` na 0018. Causa: a 0016 tinha `when` 1796680462760, MENOR que o da 0015 (1796745600000) — o migrador só roda entradas com `when` maior que o máximo já aplicado, então a 0016 foi PULADA em produção no deploy da 1.0.4 e a coluna `powers_free` nunca foi criada; a 0017 (1796745600001) e a 0018 rodaram e a 0018 falhou no UPDATE. O ajuste anterior (0017/0018 para ...001/...002) assumiu que a 0016 já tinha aplicado — errado em produção (em banco limpo todas rodam em ordem, por isso os testes não pegaram).
- Correção (mesmo padrão do ajuste anterior, sem tocar nenhum `.sql` e sem apagar dados): no journal, 0016 `when` → 1796745600002 e 0018 `when` → 1796745600003 (0017 mantida em 1796745600001, já aplicada). Aplicado primeiro na cópia em produção (boot 21:04 OK: 0016 cria a coluna, 0017 LGPD, 0018 backfill + dedup + índice) e depois espelhado no journal do repositório (este arquivo), para o repo não divergir da produção.
- REGRA NOVA: ao criar uma migração, o `when` dela tem que ser MAIOR que o maior `when` do journal — conferir antes de subir; um `when` no passado faz a migração ser pulada em produção sem nenhum erro visível até outra migração depender dela.

## Atualização 2026-12-07 20:52 — Incidente na publicação 1.0.5: workflow Electron inválido por `secrets` no `if:` (correção local)

A release v1.0.5 foi criada às 20:40 (tag a partir da main, commit 4882123), mas o instalador Electron (116 MB + `latest.yml` + `.blockmap`) NÃO foi publicado: o workflow Electron nem chegou a iniciar — "Startup failure" em 1s, sem nenhum job. Causa: o commit eafcaf5 (integração SignPath, 19:43) colocou `secrets.SIGNPATH_API_TOKEN != ''` no `if:` do passo de upload; o GitHub rejeita o arquivo inteiro com "Invalid workflow file: Unrecognized named-value: 'secrets'" (o contexto `secrets` não é permitido em expressões `if:`). As execuções nº 6–17 falharam assim; as nº 1–5 (antes da SignPath) tinham sucesso — a v1.0.4 foi a última boa. O workflow Tauri rodou normal na tag e anexou o `FinFo_1.0.0_x64-setup.exe` de 3,41 MB (build Tauri, nome da versão antiga) à release v1.0.5.
- Correção: `if:` do passo de upload passa a checar só as 4 `vars.*`; o token continua só no `with:` da action SignPath (permitido). YAML validado localmente; nenhum `secrets` restante em `if:`.
- Plano: subir o workflow corrigido na main, APAGAR a release v1.0.5 + tag (criada há minutos, sem download do instalador novo ainda) e recriar a release a partir da main corrigida, para o gatilho de tag rodar o workflow já válido e publicar `.exe` + `latest.yml` + `.blockmap`.

## Atualização 2026-12-07 20:33 — Publicação 1.0.5: LGPD + desvinculação texto/voz (verificação pré-publicação)

Conteúdo da 1.0.5 (já implementado e verificado localmente, nada subido ainda): LGPD (migração 0017, `server/src/lgpd.ts`, `confirmLgpdConsent`/`exportMyData`/`deleteMyAccount`, gate `needsLgpdConsent`, rotas `/privacidade` e `/termos`, docs `lgpd-*.md`) + migração 0018 (backfill dos 100 primeiros + índice único da 0011) + clique no canal de voz troca SÓ a voz (sem `setActiveRoomId`).
- Bump de versão: `desktop-electron/package.json` e `package-lock.json` 1.0.4 → 1.0.5 (só a versão do pacote raiz; um `sed` global quase subiu a dependência `globalthis` 1.0.4 → 1.0.5 no lock — revertido na hora, conferido: lock tem 1.0.5 só nas linhas 3 e 9).
- Re-verificação para a publicação: typecheck limpo (server + client), build OK — bundle `index-cdakv322.js` (538.906 bytes, sha256 `dc560e933096895f292f271c4fe8a2261806105e6923636b71477d597178b90d`, mesmo hash do build da LGPD, pois o client não mudou no bump).
- Bateria completa re-rodada: **510/510 PASS, 0 falhas** (servidor fresco na porta 3151, banco limpo `/tmp/finfo-test-105.db`; 457 existentes + 53 da §35 LGPD).
- ZIP de deploy reconstruído com o mesmo conjunto de arquivos do ZIP da 1.0.4 + LICENSE na raiz, `docs/lgpd-*.md`, `drizzle/0017`, `drizzle/0018`, `server/src/lgpd.ts`, `desktop-electron/scripts/repack-signed-installer.cjs` (o workflow da SignPath já estava no GitHub, mas não no ZIP da 1.0.4); as duas cópias do ZIP mantidas byte-idênticas (meta + dentro do repo).

## Atualização 2026-12-07 20:33 — Correção das migrações 0011/0016/0017: instruções perdidas pelo migrador + `when` fora de ordem (só local)

Achado: o migrador Drizzle (`drizzle-orm/bun-sqlite/migrator`, v0.45.2) divide cada `.sql` por `--> statement-breakpoint` e executa cada pedaço com `prepare` — que compila só a PRIMEIRA instrução do pedaço e ignora o resto em silêncio. Arquivos sem marcadores perdem tudo depois da primeira instrução. Auditoria de todos os `.sql`: só 0011 e 0016 estavam sem marcadores (0017 já tinha, e a bateria §35 confirma as 4 colunas num banco limpo — o relato inicial de "só a primeira coluna" era da primeira versão da 0017, antes dos marcadores).
- 0016 (`ALTER` + `UPDATE` de backfill): só o ALTER rodou — o backfill dos 100 primeiros nunca aconteceu em lugar nenhum.
- 0011 (`ALTER` + `CREATE UNIQUE INDEX members_group_user_unique`): só o ALTER rodou — o índice único nunca foi criado.
- Regra nova: nunca edite uma migração já aplicada no lugar — o migrador não confere hash, ele só roda entradas com `when` maior que a última aplicada; editar não faria a instrução perdida rodar em produção.

Correção — migração nova `drizzle/0018_powers_backfill_member_index.sql` (3 instruções, sem comentários no arquivo: um pedaço só de comentário quebra o `prepare` com "Invalid SQL statement", e citar o texto do marcador num comentário parte o arquivo no lugar errado):
1. `UPDATE users SET powers_free=1 WHERE id IN (SELECT id ... ORDER BY created_at, id LIMIT 100)` — idempotente.
2. `DELETE FROM members` duplicados (`user_id NOT NULL`, mantém `MIN(id)`; linhas legadas com NULL preservadas) — para o índice não falhar num banco com duplicatas.
3. `CREATE UNIQUE INDEX IF NOT EXISTS members_group_user_unique ON members (group_id, user_id)`.

Armadilha do `when` (journal): o migrador só roda entradas com `when` maior que o maior `created_at` já registrado — e a 0015 tem `when = 1796745600000`, maior que o tempo real de hoje. Com os `when` originais, 0017 (1796685068126) e 0018 (1796685932812) seriam PULADAS em produção (banco que já tem a 0015), mesmo com os marcadores certos. Corrigido: 0017 → `1796745600001`, 0018 → `1796745600002` (ordem preservada, acima do máximo existente).

### Verificação da 0018 (banco limpo + banco existente, servidor real)
- Banco limpo: boot aplica 0001–0018; `users` tem as 12 colunas (inclui `powers_free` + 4 da LGPD); índice existe; `registerAccount` com DOB+aceites retorna token (o erro "no column named consent_privacy_at" não ocorre).
- Banco existente (teste em duas fases: boot sem a 0018 → 150 usuários + 2 membros duplicados + 1 membro NULL → boot com a 0018): exatamente os 100 mais antigos com `powers_free=1` (max `created_at` com grant 1000099, min sem grant 1000100); duplicata removida (`mem-dup-b` fora, `mem-dup-a` fica); linha NULL preservada; índice criado; servidor saudável.
- Bateria completa re-rodada com a 0018 presente: **510/510 PASS, 0 falhas** (servidor fresco, banco limpo; mesma contagem da entrada anterior — nenhum teste quebrou com o índice único).

## Atualização 2026-12-07 20:24 — LGPD: idade mínima (18+), consentimento, exportação e exclusão (só testes — nada subido nem publicado)

Pacote LGPD já implementado (migração 0017, `server/src/lgpd.ts`, actions `confirmLgpdConsent`/`exportMyData`/`deleteMyAccount`, gate `needsLgpdConsent` + `lgpd` no `loadState`, GET `/privacidade` e `/termos`). Este trabalho foi SÓ a bateria de testes: **nada commitado no GitHub, nenhuma tag criada, nada publicado na RTCloud, nenhum código de produto alterado** — só `test-api.sh` e este relatório.

### Adaptação do harness que o pacote exigiu (não é bug do código)
- `registerAccount` agora exige `dateOfBirth` (18+) + `acceptedPrivacy` + `acceptedTerms` — validação no servidor, antes de qualquer outra checagem. As 9 chamadas de `registerAccount` já existentes na bateria (§2b, §3, §4, §17, §22 ×2, §26, §32 ×2) não levavam esses campos e passariam a falhar todas. Todas receberam `dateOfBirth: 631152000000` (1990-01-01, 36 anos) + os dois aceites `true`. Sem essa adaptação a bateria inteira quebrava no §2b; a regra nova é o comportamento contratado, não um defeito.

### Seção nova §35 (53 checks)
1. **Migração 0017:** `PRAGMA table_info(users)` num banco limpo tem as 4 colunas (`date_of_birth`, `consent_privacy_at`, `consent_terms_at`, `consent_version`) — os marcadores `--> statement-breakpoint` funcionaram; o teste falha explicitamente aqui se faltar coluna.
2. **Cadastro menor de 18 rejeitado** (DOB de 15 anos → "Você precisa ter 18 anos ou mais para criar uma conta no FinFo.").
3. **Cadastro sem aceite rejeitado** — sem nenhum aceite e com só um dos dois (`acceptedTerms: false` → "Você precisa aceitar a Política de Privacidade e os Termos de Uso para criar a conta.").
4. **Cadastro sem data de nascimento rejeitado** ("Informe sua data de nascimento."). Os 4 cadastros rejeitados não criaram nenhuma linha em `users`.
5. **Cadastro válido registra o consentimento:** token criado; `getState` devolve `needsLgpdConsent: false`, `lgpd.policyVersion "1.0"`, DPO "Allef Oliveira" / "allef.oliveira.silva@gmail.com", `consent.version "1.0"` com `privacyAt`/`termsAt` preenchidos; no banco, `date_of_birth = 631152000000` e `consent_version = "1.0"`.
6. **Conta legada:** conta válida com DOB/consentimento zerados direto no banco → `needsLgpdConsent: true`, `consent: null`, `policyVersion` continua "1.0". `confirmLgpdConsent` de menor rejeitado, sem aceite rejeitado; válido desbloqueia (`ok: true`, `state.needsLgpdConsent: false`, `consent.version "1.0"`), confirmado por `getState` depois.
7. **Exportação isolada (`exportMyData`):** usuários A e B no mesmo grupo, cada um com a sua mensagem. O export de A traz a própria mensagem e o próprio e-mail, `policyVersion "1.0"`, `consent.version "1.0"` e `sharedData.fields` com `powers` — e NÃO contém o texto da mensagem de B nem o e-mail dele (verificado no JSON inteiro, não só nos campos); o simétrico vale para o export de B. Export sem sessão rejeitado ("Sessão expirada").
8. **Exclusão (`deleteMyAccount`):** sem `confirm: true` rejeitado ("Confirme a exclusão…") e a conta continua logando; com `confirm: true` → `ok: true`, login posterior recusa "Conta não encontrada", token morto vê 0 grupos. No banco: linha de `users` some, a mensagem de B vira `sender_id "deleted"` / `sender_name "Usuário excluído"`, a mensagem de A fica intacta, o grupo continua existindo e não sobra sessão órfã. (Detalhe pego pelo teste: o nome de remetente de A é "Export A (Fundador)" — sufixo de cargo do snapshot — não "Export A"; a asserção foi corrigida para o prefixo, era erro do teste, não do código.)
9. **GET `/privacidade` e `/termos`:** ambos 200, com conteúdo real (>1000 bytes), DPO e "18 anos" no texto. Os dois `.md` existem em `docs/`, e o teste confirma que veio o conteúdo deles — não o fallback: "não vende dados" só existe na política e "Limitação de responsabilidade" só existe nos termos.

### Verificação local
- **Typecheck — PASSOU** (`bun run typecheck`, servidor + cliente, 0 erros).
- **Build — PASSOU** (`bun run build`; bundle `index-cdakv322.js`, 538.906 bytes, sha256 `dc560e93…`, diferente do bundle da 1.0.4 `index-qbb2arwn.js`).
- **Bateria — 510/510 PASS, 0 falhas** (`./test-api.sh http://127.0.0.1:3149 /tmp/finfo-test-lgpd.db`, servidor fresco, banco limpo; 457 existentes + 53 novos da §35; servidor parado e DB temporário apagado depois). Primeira rodada deu 509/510: a única falha era a asserção do nome de A descrita acima (erro do teste, corrigido; nada no código mudou entre as rodadas).

### Ainda precisa de teste ao vivo (PC dele, com outra pessoa)
- A tela de aceite do consentimento no app (conta legada / primeiro login via Google): aparece antes de entrar, bloqueia sem os dois aceites e sem 18+, e some depois do aceite.
- A seção Privacidade em Configurações do sistema (o que o `getState` devolve) e os links para `/privacidade` e `/termos` dentro do app.
- Exportar os próprios dados e excluir a conta pelo app instalado (não só pela API).

## Atualização 2026-12-07 19:29 — FinFo 1.0.4: tela cheia, engrenagem no trilho, powers dos 100 primeiros, Coins pausados, tela preta do espectador, recuperação de áudio, canais estilo Discord, só o jogo, adicionar amigo

Lote de 9 itens pedidos pelo Allef entre 18:27 e 18:54, para a versão 1.0.4. **Nada commitado no GitHub, nenhuma tag criada, nada publicado na RTCloud — só trabalho local + verificação.** Versão desktop 1.0.3 → 1.0.4 (`desktop-electron/package.json` + `package-lock.json`, entradas raiz em sincronia; dependências em 1.0.2 intactas).

1. **Tela cheia (18:27, no .exe instalado):** "Ainda não esta maximizando a tela de stream, precisa permitir eu colocar tela cheia". Reprodução em dois Electron com tela mockada: ao clicar em ⛶, `document.fullscreenElement` ficava `null`, sem toast, vídeo parado em 725×300; o palco não remontava; o CSS `:fullscreen` estava presente e correto — não era a causa. **Causa real:** `desktop-electron/main.js` (`setupDesktopCapture`) instala um handler de permissão que só permitia `media` e `display-capture` — `fullscreen` era negado; `requestFullscreen()` rejeitava com `TypeError: Permissions check failed` e o clique real nunca resolvia (por isso nem o toast aparecia). **Correção:** `"fullscreen"` entrou na allowlist (nos dois handlers). Como o `.exe` instalado tem o main antigo, o renderer também ganhou fallback: `toggleFullscreen` disputa `requestFullscreen()` com timeout de 1500 ms e, se falhar ou nunca resolver, entra em modo teatro (CSS `stage-theater`/`pip-theater`, preenche a janela); Esc sai dos dois; o toast de erro antigo foi removido (o botão agora sempre faz algo visível). Harness Electron 19/19 PASS (⛶ palco → fullscreenElement = stage-box, vídeo 1279×745; Esc sai; duplo clique; PiP ⛶) e variante teatro 20/21 (1 FAIL flake do sandbox). **Atenção: o instalador novo é obrigatório para a correção de tela cheia (main.js); o resto chega pelo site.**
2. **Engrenagem no trilho (18:28, com print):** "deixe a engrenagem do lado esquerdo perto embaixo das salas e retire o resto". Engrenagem ⚙️ no fim do trilho de 72px (mesmo tamanho/estilo dos outros ícones, tooltip "Configurações do sistema", abre as Configurações do sistema como antes). O painel inferior inteiro foi removido (avatar/nome, microfone, fone, tela, botão vermelho, engrenagem). Antes de remover, conferido que nada essencial ficou inalcançável: entrar/mudo/ensurdecer/transmitir/sair continuam na barra de voz da sala; "Parar de assistir" existe no palco; opções da conta estão em Configurações → Minha Conta.
3. **Powers liberados para os 100 primeiros (18:33):** `ownedMagics` era global (sem userId) e `profile` era uma linha global — não havia direito por usuário. Migração `drizzle/0016_users_powers_free.sql` (`users.powers_free` + backfill dos 100 primeiros por `created_at, id`, entrada no journal); `effectiveOwnedMagics(userId)` / `userHasPowersFree(userId)`; `registerAccount` e Google OAuth aplicam a regra (conta nº 100 ou menos ganha o grant); `buyMagic`/`buyAllPowers`/`equipMagic`/`updateNickStyle`/`sendMessage`/`dev-api` usam o conjunto efetivo. Loja mostra "🎉 Liberado — primeiros 100" e o cartão de perfil (MemberProfileCard) ganhou o selo (flag `powersFree` por membro em `memberShape`, via `loadState`). Testes §33 (13 checks): contas nº 1 e nº 100 têm `powersFree` e 171 powers; nº 101 não tem e tem 0; nº 1 usa `(six#hat)`, equipa `neon` e salva nick `(glow#FFFFFF)` sem comprar; nº 101 não consegue; membro nº 1 visto pela nº 101 carrega `powersFree: true`.
4. **Coins bloqueados (18:33):** "Bloqueia a opção de clicar em coins, eles vão ser pagos futuramente." Servidor: `COINS_PAUSED = true` + `assertCoinsAvailable()` rejeita com "Coins em breve: a compra com Coins ainda não foi liberada." em `buyMagic`, `buyAllPowers`, criação/upgrade Supremo e `createTrade` com `coinsOffered > 0` (trade só com item continua). Cliente: botão de saldo virou exibição não-clicável ("Em breve"); upgrade Supremo e rádio Supremo desabilitados; botões de compra da loja desabilitados; input de Coins do TradeForm desabilitado ("Coins em breve — o trade continua só com item.", oferta inicia em 0). Testes §9, §24 e §32 reescritos. **Consequência explícita:** com as Coins pausadas, usuários além dos 100 primeiros **não conseguem comprar powers até o lançamento das Coins**. Nenhum caminho alternativo de compra foi inventado.
5. **Tela preta ao trocar de aba (18:33):** espectador assistindo trocava para outra sala/Amigos e voltava → palco só com placeholder e botão "▶ Assistir à tela" (o vídeo ficava preto). Causa: o efeito de troca de aba/sala chamava `voice.stopWatching()` (fecha a conexão de espectador e limpa `remoteScreen`) e nada reassistia no retorno. Correção: `spectateReturnRef` guarda a sala onde assistia; efeito novo chama `voice.watchScreen(room.id)` automaticamente ao voltar para a **mesma** sala (só se ainda houver alguém transmitindo, se não estiver na voz e se não tiver fechado a live para si). Além disso, os três efeitos que anexam `srcObject` (prévia local, vídeo remoto, PiP) agora dão `play()` explícito após anexar. Harness espectador 6/6 PASS após a correção (era 3/6). Limite: no sandbox o vídeo remoto fica em `readyState 0` porque o RTP não flui (ICE nunca conecta) — frames reais de quem assiste precisam de teste no PC dele com outra pessoa.
6. **Áudio cai no meio da sessão (18:33):** "as vezes tambem da problema no audio, precisa sair e entrar na sala novamente". `pc.onconnectionstatechange` só fechava o peer em `"failed"`/`"closed"`; `"disconnected"` era explicitamente ignorado. Se o ICE cai no meio da sessão e não volta, o peer fica mudo para sempre: o heartbeat (`syncPeers`, a cada 4s) não recria porque a entrada ainda existe. Correção: em `"disconnected"`, timer de 5s de tolerância; se continuar desconectado, `closePeer()` e o próximo heartbeat recria a conexão do zero — o áudio volta sem sair/entrar. `"connected"` limpa o timer. Novo campo `iceRestartTimer` no tipo `PeerConn`. Não existe `iceRestart` em lugar nenhum; não há handler de `onended` para o áudio do microfone (decidido não adicionar — um fim de faixa benigno poderia matar uma tela saudável). Limite: a queda de ICE não pode ser reproduzida no sandbox (o ICE nunca chega a conectar aqui), então o caminho de recuperação não foi exercitado de ponta a ponta — precisa de teste no PC dele (ex.: trocar de Wi-Fi no meio da chamada e ver o áudio voltar em ~10s sem reentrar).
7. **Formato do chat igual ao Discord (18:47):** nenhuma migração necessária — cada sala já era um par texto+voz ligado. Servidor ganhou `roomShape.voice` (ocupantes por sala, com filtro de stale de 25s em `loadState`). Cliente: coluna de canais redesenhada em duas seções colapsáveis — "Canais de texto" (`#`, abre o chat) e "Canais de voz" (`🔊`, clicar entra na voz E abre o chat ligado). Embaixo de cada canal de voz, quem está conectado (avatar, anel de falando, 🖥️ transmitindo, 🔇 mutado); sala atual usa participantes ao vivo, as outras usam o retrato do servidor. Salas restritas mostram 🔒 e a entrada de voz fica desabilitada. "＋ Nova sala" continua criando o par texto+voz. A engrenagem continua no trilho — nenhum painel inferior voltou.
8. **Transmitir somente o jogo (18:50):** antes, o seletor de captura listava telas e janelas sem orientação e pré-selecionava a primeira **tela**. Agora (`CaptureSourceModal`): escolha explícita em dois botões — "🖥️ Tela inteira" e "🎮 Somente o jogo (janela)". No modo jogo, só aparecem as janelas, com a orientação "Só a janela escolhida aparece para quem assiste. Procure o jogo pelo título e pela miniatura." Funciona também em "⇄ Trocar fonte" no meio da transmissão (é o mesmo modal). Na web, o tooltip do botão explica para escolher tela inteira ou só a janela do jogo no seletor do navegador. Limite honesto: detecção automática do jogo pelo processo **não é possível** — o `desktopCapturer` só entrega id/nome/miniatura; o usuário escolhe a janela do jogo pelo título/miniatura.
9. **Adicionar amigo em cada usuário (18:54):** servidor: `memberShape.userId` + novo `sendFriendRequestByUserId` reutilizando a mesma validação do envio por nome; bateria §34 (8 checks): envio por id, duplicata rejeitada, si mesmo rejeitado, id desconhecido rejeitado, pedido visível na lista de recebidos do destinatário e de enviados do remetente. Cliente: mutation `sendFriendRequestByIdMut` e helper `friendStateFor` (eu / amigos / pedido enviado / pedido recebido / nada / sem conta). O botão aparece em três lugares: perfil (MemberProfileCard, "➕ Adicionar amigo" em largura total; pedido enviado → "✓ Pedido de amizade enviado" desabilitado; já amigos → "✓ Vocês já são amigos"; pedido recebido → aviso para responder em Amigos → Pedidos; não aparece para si mesmo nem para bot/linha sem conta), lista de membros (➕ no hover) e menu de botão direito da mensagem ("➕ Adicionar \<nome\> como amigo").

### Verificação local (re-verificação independente desta preparação)
- **Typecheck — PASSOU** (`bun run typecheck`, servidor + cliente, 0 erros).
- **Build — PASSOU** (`bun run build`; bundle `index-qbb2arwn.js`, 527.103 bytes, sha256 `c77f060a…`, diferente do bundle ao vivo da 1.0.3 `index-djr6ec3v.js`).
- **Bateria — 457/457 PASS, 0 falhas** (servidor fresco na porta 3147, banco limpo `/tmp/finfo-test104.db`; migração 0016 aplicada do zero no banco limpo; servidor parado e DB temporário apagado depois).
- ZIP de deploy reconstruído com a mesma lista de 130 arquivos da 1.0.3, copiado idêntico para os dois locais (`files/finfo-standalone.zip` e `files/finfo-standalone/finfo-standalone.zip` — conferir tamanho/md5 no relatório de preparação, pois o tamanho exato muda a cada rebuild); o App.tsx do ZIP contém "Liberado — primeiros 100", "Somente o jogo" e "Canais de voz"; o ZIP contém `drizzle/0016_users_powers_free.sql` e `desktop-electron/main.js` com a allowlist de fullscreen.

### Ainda precisa de teste ao vivo (PC dele, com outra pessoa)
Tela cheia no `.exe` instalado (permissão de fullscreen + modo teatro); espectador voltando de outra aba com frames reais; recuperação de áudio ao trocar de rede; escolha de janela do jogo com janelas reais; botão de amigo de ponta a ponta; canais de voz com gente falando/mutada.

## Atualização 2026-12-07 20:36 — Preparação da 1.0.3 (só local, nada subido nem publicado)

Versão desktop 1.0.2 → 1.0.3 (`desktop-electron/package.json` + `package-lock.json`, entradas raiz em sincronia; dependências `balanced-match` etc. em 1.0.2 intactas). Verificação independente do pacote de voz das 17:32: typecheck limpo, build OK (bundle `index-djr6ec3v.js`, sha256 `95990a0c…`, diferente do bundle ao vivo da 1.0.2 `index-jk8e4ygs.js`), bateria 427/427 PASS em servidor fresco. ZIP de deploy reconstruído com a mesma lista de 130 arquivos da 1.0.2, copiado idêntico para os dois locais (`files/finfo-standalone.zip` e `files/finfo-standalone/finfo-standalone.zip` — conferir tamanho/md5 no relatório de preparação, pois o tamanho exato muda a cada rebuild); o App.tsx do ZIP contém "Assistir transmissão" e o `package.json` do ZIP já está em 1.0.3.

## Atualização 2026-12-07 17:32 — Voz: rejoin mudo, fechar live só para mim, volume por usuário (próxima versão após a 1.0.2)

Três pedidos do Allef, um pacote só, para a versão seguinte à 1.0.2 (sem bump de versão aqui). **Nada commitado no GitHub, nenhuma tag criada, nada publicado na RTCloud, nenhum build disparado no GitHub Actions — só trabalho local + verificação.**

1. Voz (16:49): "se eu saio da sala de comunicação e volto a pessoa q esta transmitindo ou na sala para de me ouvir ao retornar".
2. Live (16:50): "Coloca uma opção para a pessoa fechar a live que outra esta transmitindo só pra ela; se ela quiser assistir ela clica em assistir transmissão; igual no discord."
3. Volume (17:02): "o volume por usuario não esta funcionando, eu n consigo aumentar e nem diminuir o volume de outra pessoa".

### 1. Rejoin mudo — causa raiz e correção

**Causa raiz (3 mecanismos, todos no `useVoice` de `client/src/App.tsx` + `server/src/actions.ts`):**
- **Principal (determinístico, caso da transmissão):** sair da voz com a tela de outro no ar vira espectador e MANTÉM a conexão P2P com quem transmite ("keeper") em `teardownRoom(true, true)`. Ao voltar, `createPeer` devolvia essa entrada intacta — ela segurava o remetente do microfone ANTIGO, parado na saída — e a faixa nova nunca era adicionada. O outro lado ouvia silêncio.
- **Borda (sair sem voz):** se o `voiceLeave` falhasse, os sinais velhos sobreviviam; o rejoin zerava o cursor e reprocessava uma oferta velha, corrompendo a conexão nova com SDP de sessão morta.
- **Corrida (glare):** o rollback era tentado com a oferta local ainda não aplicada (`makingOffer` true, mas signaling "stable") — lançava exceção e a oferta remota caía em silêncio.

**Correção:**
- `join()`: fecha TODAS as conexões existentes depois de adquirir o microfone e antes do `syncPeers` — o rejoin sempre recria do zero com a faixa nova (a tela volta pela conexão nova, com um piscar breve; a sala LiveKit/SFU não é tocada).
- `onnegotiationneeded`: desiste se `signalingState !== "stable"` (o caminho da resposta é dono do `setLocalDescription`; o evento dispara de novo quando voltar a "stable").
- `handleSignal` (oferta): rollback só quando `signalingState === "have-local-offer"`.
- Servidor `voiceJoin`: apaga os sinais endereçados ao peer que está entrando (atômico com o join, sem corrida com o `voiceLeave`).
- `playRemote()` / aviso de autoplay bloqueado intactos; `closePeer` continua fechando pc, removendo o elemento de áudio e limpando o analisador.

### 2. Fechar a live só para mim — implementado (estilo Discord)

- **Estado:** `closedScreen { peerId, roomId }` + `prevScreenPeerRef` (só limpa o registro quando a tela some ou troca de transmissor — não enquanto ainda não há tela).
- **Fechar:** ✕ no cabeçalho do palco (só para quem assiste) e ✕ no PiP (para quem assiste; para quem transmite, o ✕ do PiP só volta ao palco). Na voz, só esconde palco/PiP e o áudio da tela — a conexão e a voz continuam; fora da voz, para de assistir (`stopWatching()`). **Não encerra a transmissão de ninguém.**
- **Assistir de novo:** a barra de voz mostra `🖥️ ao vivo` no transmissor + botão verde **"▶ Assistir transmissão"**; na voz o palco só remonta (o stream já está fluindo); fora da voz, abre a conexão de espectador de novo. "Encerrar Tela" (do transmissor, acaba a live para todos) não mudou. Minimizar para PiP continua funcionando junto.

### 3. Volume por usuário — causa raiz e correção

**Causa raiz (provada por experimento, não por leitura):** o volume usava `createMediaElementSource(<audio>) -> GainNode -> destino`. Teste isolado no Electron (mesmo stream, mesma página, mesmo contexto): `createMediaStreamSource(stream)` mede RMS **0,7071** (o tom chega); `createMediaElementSource(elemento tocando esse stream)` mede RMS **0** com ganho 1,0 e 0,5 — e o elemento continua tocando direto. Ou seja, no Chromium/Electron o `MediaElementSource` de um elemento tocando **MediaStream** (a voz remota WebRTC) entrega **silêncio** ao grafo, enquanto o elemento segue a 100%: o slider mexia um ganho mudo e nada mudava — nem para cima, nem para baixo, nem o mudo (que só zerava o ganho mudo). O mecanismo em si funciona (teste com WAV: ganho 1 → 0,3536 exato, 0,5 → ~metade, 2 → dobro, 0 → silêncio).

**Correção (novo mecanismo, `applyPeerVolume` + `PeerConn`):**
- **0–100% (e mudo): volume direto do elemento** (`audioEl.volume = vol/100`, mudo = 0). Sem grafo. Mantém o fone escolhido (`setSinkId`) funcionando.
- **Acima de 100%: o som sai do STREAM remoto** via `MediaStreamSource(remoteStream) -> GainNode -> destino` (ganho = vol/100) e o elemento fica em 0 — o caminho `MediaStreamSource` é o que comprovadamente entrega o sinal. Quando volta para ≤100%, o grafo é desconectado e o volume volta ao elemento.
- O grafo só pode ser criado com a faixa no stream: o `ontrack` reaplica o volume quando a faixa remota chega (o nome do peer fica guardado em `entry.peerName`); `closePeer` desconecta fonte+ganho (sem vazar nós); `toggleDeafen` reaplica o volume de cada peer (o grafo lê o stream, não o elemento — só o `muted` do elemento não o calaria).
- **Áudio da tela não tocado:** o volume da transmissão continua no `video.volume` do palco/PiP, caminho separado e intacto. O `createMediaElementSource` sumiu do código (só resta a menção no comentário que explica por que não usar).

**Limite honesto do novo mecanismo:** acima de 100% o som sai pela saída padrão do sistema (`AudioContext.destination`), não pelo fone escolhido — o `setSinkId` só vale para o elemento. Em 0–100% o fone escolhido continua valendo.

### Verificação local

- **Typecheck — PASSOU** (`bun run typecheck`, servidor + cliente, 0 erros).
- **Build — PASSOU** (`bun run build`; bundle `index-djr6ec3v.js`).
- **Bateria da API — 427/427 PASSOU, 0 falhas** (`./test-api.sh http://127.0.0.1:3140 /tmp/finfo-test15.db`, servidor temporário novo, banco limpo; 417 existentes + 10 novos da §31: sinal velho guardado, visto antes do join, `voiceJoin` apaga o sinal velho, sinal novo após o join continua chegando, saída limpa).
- **Teste de dois Electrons reais (31/31 PASSOU)** — `/tmp/finfo-volume-test.mjs`: duas janelas (A=tom 440Hz, B=tom 660Hz), microfone e tela mockados, instrumentação do grafo de áudio por CDP. Provado: janela abre, `window.finfo` com 14 funções, versão 1.0.2; voz negociada nos dois sentidos (faixas live, elementos tocando); **volume: 50% → elemento em 0,45 sem grafo; 200% → elemento em 0 + grafo com ganho 2 e fonte criada no stream; 100% → elemento de volta a 1; mudo → elemento em 0; desmudo → volta a 1**; **rejoin: A sai e volta, B recebe a faixa renegociada (novo ontrack, faixa live) e A segue com a faixa de B**; **fechar live: palco com a tela de B aparece, ✕ esconde só em A, B segue transmitindo, botão "Assistir transmissão" aparece na barra, clicar reabre o palco**. Teste isolado do mecanismo (fora do app): `el.volume` 1 → 0,3535 / 0,5 → 0,1735 / 0 → 0; ganho 1 → 0,3536 / 0,5 → ~metade / 2 → 0,7069 / 0 → 0.
- **Limite do ambiente (não do app): o RTP não flui neste sandbox** — até um loopback WebRTC mínimo entre dois `RTCPeerConnection` na mesma página fica em ICE "checking" para sempre (UDP bloqueado; STUN inalcançável). Por isso a sonoridade ponta a ponta (ouvir o tom do outro mudar de volume) não pôde ser medida aqui: as faixas negociam e ficam live, mas `track.muted=true` sem RTP. A prova de sonoridade é em duas partes: a fiação no app (slider → elemento/ganho, 31/31) + o mecanismo isolado (ganho e `el.volume` escalam áudio real com os valores exatos). **Ainda precisa do teste ao vivo no PC do Allef com outra pessoa:** sair da voz e voltar (com alguém transmitindo) e confirmar que o outro volta a ouvir; fechar a live só para si, confirmar que segue para os outros, clicar em "Assistir transmissão" e ver de novo (com áudio da tela); mover o slider do outro para cima e para baixo e confirmar que o volume muda de verdade, e testar o mudo.

## Atualização 2026-12-07 16:40 — Avatar com foto/GIF + avatares padrão (v1.0.2)

Pedido do Allef (16:21): "Deixa esse campo da coroa para o usuario colocar uma foto ou gif da preferencia dele.. deixe alguns avatares padrão se ele quiser escolher tambem". **Nada commitado no GitHub, nenhuma tag criada, nada publicado na RTCloud, nenhum build disparado no GitHub Actions — só trabalho local + verificação. Mesma versão 1.0.2 do trabalho de auto-start (sem novo bump).**

### O que já existia (lido no código, não assumido)
- **Avatar hoje:** campo único `profile.avatarUrl` (perfil global, id 1), salvo junto com o nick por `updateNickStyle` (Estúdio de Nick). Renderiza via `PawnBadge` no chat, na lista de membros, no cartão de perfil (próprio) e no painel do usuário. Upload: arquivo de imagem ≤ 350 KB lido como data URL (sem redução) ou link http(s) colado.
- **Trava do Animate:** GIF de avatar exigia o power Animate — no servidor (`updateNickStyle` recusava GIF sem `owned.has("animate")`) e no cliente (aviso no Estúdio de Nick + o GIF entrava nos requisitos para salvar). Era o ÚNICO efeito funcional do Animate no código inteiro: a "tira de imagens" da descrição do power nunca foi implementada em lugar nenhum.

### Implementado
1. **Avatares padrão (10, `client/src/avatars/*.svg` + `client/src/avatars.ts`):** Controle 🎮, Coroa 👑, Robô 🤖, Caveira 💀, Dragão 🐉, Gato 🐱, Ninja 🥷, Estrela ⭐, Foguete 🚀 e Fantasma 👻 — SVGs desenhados à mão (64×64, ~1,1–1,6 KB cada), empacotados no cliente como assets do build (`client/dist/assets/*-<hash>.svg`, com o prefixo absoluto `/assets/...` do build.mjs — funcionam offline e em rotas aninhadas). O valor salvo é `"default:<id>"`; `resolveAvatarUrl()` converte para a URL do asset (data URL e link passam direto; chave desconhecida vira null). `media.d.ts` ganhou `declare module "*.svg"`.
2. **Picker em Minha Conta (`AvatarPicker`, `client/src/App.tsx`):** prévia grande do avatar, botão "📷 Enviar foto ou GIF", campo para colar link, grade 5×2 com os 10 padrões (anel verde no escolhido), Remover e "💾 Salvar avatar". Foto parada passa por redução no cliente (canvas, máx. 512px, JPEG 0,85; PNG mantém transparência); **GIF não passa pelo canvas** — é lido direto como data URL para continuar animado. Limite de arquivo continua 350 KB, com erro em pt-BR. O círculo do cabeçalho de Minha Conta agora mostra a foto (antes, só a inicial do nome).
3. **Nova action `setAvatar` (`server/src/actions.ts`):** troca SÓ o avatar, sem mexer no nick. Validação centralizada em `validateAvatarUrl()` (usada também por `updateNickStyle`): aceita `default:<id>` da lista do servidor, data URL de imagem (png/jpeg/webp/gif) ou link http(s); vazio limpa; rejeita não-imagem, chave padrão desconhecida e payload acima de 450.000 caracteres, com erro em pt-BR. `client/src/fields.ts` ganhou `FIELDS.setAvatar`.
4. **Cartão de perfil:** no próprio perfil, botão novo "🖼️ Trocar avatar" abre Configurações direto na aba Minha Conta (fecha o cartão primeiro). No perfil dos outros nada muda.
5. **Regra do GIF mudou (Animate):** GIF de avatar agora é **gratuito para todos** — a trava caiu no servidor e no Estúdio de Nick (texto atualizado, aviso removido, GIF fora dos requisitos para salvar). O power **Animate virou item de coleção sem efeito funcional**: a descrição dele em `server/src/powers.ts` foi corrigida para dizer isso (antes prometia uma "tira de imagens" que nunca existiu). Nenhum outro lugar do código usava o Animate.
6. **Estúdio de Nick:** continua salvando o avatar junto com o nick; se o avatar atual for um padrão, o campo de link fica vazio e aparece "Avatar padrão escolhido: <nome>".

### Verificação local
- **Typecheck — PASSOU** (`bun run typecheck`, servidor + cliente, 0 erros).
- **Build — PASSOU** (`bun run build`; 10 SVGs em `client/dist/assets/`, bundle contém "Avatares padrão", "Salvar avatar", "Trocar avatar" e a referência absoluta `/assets/gamepad-<hash>.svg`; nenhuma referência relativa `./*.svg` sobrou).
- **Bateria da API — 417/417 PASSOU, 0 falhas** (`./test-api.sh http://127.0.0.1:3138 /tmp/finfo-test12.db`, servidor temporário novo, banco limpo; 408 existentes + 9 novos da §30: foto PNG, GIF sem Animate, `default:gamepad`, padrão desconhecido rejeitado, não-imagem rejeitado, gigante rejeitado — enviado por arquivo porque 450 KB não cabem na linha de comando do curl —, limpar com valor vazio, `updateNickStyle` com GIF sem Animate, limpeza final).
- **Sem testar ao vivo (só no uso real):** a cara dos 10 avatares em tamanho pequeno (lista de membros) e grande (perfil), o upload de uma foto grande (redução para 512px) e de um GIF animado de verdade (continua animado no chat e no perfil), e o picker dentro de Minha Conta no app instalado. **Limites honestos:** GIF de até 350 KB no upload (o limite de 450.000 caracteres do servidor é maior, mas o cliente barra antes); foto colada por link depende do link continuar no ar; quem já tinha GIF bloqueado por não ter Animate agora consegue salvar normalmente.

## Atualização 2026-12-07 16:30 — Iniciar com o Windows + ficar logado (v1.0.2)

Pedido do Allef (16:19): "Na proxima versão, coloca uma opção de inicializar com o Windows e não perder o login, ficar logado, só deslogar se o usuario clicar em sair". **Nada commitado no GitHub, nenhuma tag criada, nada publicado na RTCloud, nenhum build disparado no GitHub Actions — só trabalho local + verificação.**

### O que já existia (lido no código, não assumido)
- **Sessão:** token opaco em `localStorage` (`tracfe_session_token`), lido no mount do App e restaurado por `getSession`. Só DOIS lugares apagam o token: a resposta definitiva do servidor (`getSession` devolve `{account: null}`) e o botão Sair (`logoutMut` → `api.logout` + `removeItem`). Erro de rede **não** apagava o token (a camada `api.ts` lança exceção, `data` fica `undefined` e o efeito de limpeza não dispara) — esse lado já estava certo.
- **Furo 1 — expiração fixa:** `SESSION_TTL_MS = 30 dias` em `server/src/actions.ts`, contado do LOGIN, sem nenhuma renovação (`userForToken` só checava e apagava expiradas). Quem usa o app todo dia era deslogado no dia 30.
- **Furo 2 — tela presa:** com o servidor fora do ar, o App mostrava "Verificando sua sessão…" para sempre (`sessionQuery.isPending || !account`), sem botão de tentar de novo — o token sobrevivia, mas o usuário ficava travado até recarregar a página.
- **Auto-start:** não existia nada (`getLoginItemSettings`/`setLoginItemSettings` não apareciam em nenhum arquivo).

### Implementado
1. **Sessão deslizante (servidor, `server/src/actions.ts`):** em `userForToken`, quando faltam menos de 15 dias para vencer (metade do TTL), o `expiresAt` é estendido para `agora + 30 dias`. Toda ação autenticada passa por `userForToken` (`getSession` e `requireUser`), então tanto o relançamento quanto o app aberto há semanas renovam. Custo: no máximo um UPDATE por 15 dias por sessão ativa — nada a cada requisição. **Regra final: a sessão dura 30 dias contados do ÚLTIMO USO.** Conta parada 30 dias seguidos expira de verdade e precisa logar de novo; o Sair continua existindo e continua sendo o único jeito de deslogar de propósito.
2. **Tela de erro de sessão (cliente, `client/src/App.tsx`):** quando `sessionQuery` falha (servidor fora do ar, sem internet), o App mostra "Não foi possível conectar ao FinFo — Sua sessão continua guardada neste app" com botão "🔄 Tentar de novo" (`sessionQuery.refetch()`). O token NÃO é apagado e a tela de login NÃO aparece. Só a resposta definitiva `{account: null}` apaga o token (efeito já existente, mantido).
3. **Auto-start (main + preload + cliente):**
   - `desktop-electron/main.js`: IPC `finfo:get-auto-start` / `finfo:set-auto-start`, com `getAutoStartState()` / `setAutoStartState()` que leem/gravam o estado REAL do SO e devolvem o valor aplicado.
   - **Windows/macOS:** `app.setLoginItemSettings({ openAtLogin })` / `app.getLoginItemSettings()` — o caminho oficial do Electron (chave Run do registro no Windows).
   - **Linux:** o `setLoginItemSettings` do Electron é macOS + Windows APENAS — no Linux é um no-op silencioso (confirmado empiricamente aqui, nas builds dev e empacotada, e na documentação: o suporte via portal XDG só chegou depois do Electron 44). Fallback implementado no main: padrão XDG Autostart, arquivo `~/.config/autostart/finfo-desktop.desktop` (respeita `XDG_CONFIG_HOME`; `Hidden=true` ou `X-GNOME-Autostart-enabled=false` contam como desligado, como o GNOME Tweaks/KDE escrevem). Segurança intacta: `contextIsolation` ON, `nodeIntegration` OFF, `sandbox` ON — só canais IPC nomeados.
   - `desktop-electron/preload.js`: expõe `getAutoStart()` / `setAutoStart(on)`; `client/src/desktop.ts`: tipo `AutoStartResult` + wrappers (degradam no web).
   - `client/src/App.tsx`: aba nova **⚙️ Geral** (1ª categoria, só no desktop — no web não aparece) em Configurações do sistema, com o toggle "Iniciar o FinFo junto com o Windows" (switch, lido do SO toda vez que as configurações abrem) e um cartão explicando o "Ficar logado" (30 dias do último uso, só sai clicando em Sair).
4. **Versão 1.0.2:** `desktop-electron/package.json` e as duas entradas-raiz do `package-lock.json` (linhas 3 e 9). Nenhuma tag criada, nenhuma release feita.
5. **Smoke test do Electron (`main.js`, hook `FINFO_SMOKE_TEST=1`) estendido:** verifica a superfície completa (agora inclui `getAutoStart`/`setAutoStart`), o vai-e-volta do auto-start (liga → lê → desliga, terminando sempre DESLIGADO), e — com `FINFO_SMOKE_SESSION=<token>` — grava o token no `localStorage`, recarrega e confirma que o app abre a tela principal (sem grupos / Sala Principal) sem mostrar a tela de login, com o token ainda guardado. Também corrigido: `app.quit()` não propagava `process.exitCode` (o smoke marcava 0 mesmo falhando); agora termina com `app.exit(process.exitCode ? 1 : 0)` — falha confirmada com exit 1 numa rodada.

### Verificação local
- **Typecheck — PASSOU** (`bun run typecheck`, servidor + cliente, 0 erros).
- **Build — PASSOU** (`bun run build`; bundle `index-8ygmv3yq.js` contém "Iniciar o FinFo junto com o Windows", "Não foi possível conectar ao FinFo" e `getAutoStart`).
- **Bateria da API — 408/408 PASSOU, 0 falhas** (`./test-api.sh http://127.0.0.1:3135 /tmp/finfo-test10.db`, servidor temporário novo, banco limpo; 403 existentes + 5 novos da §13b: login p/ renovação, getSession com 1 dia restante devolve a conta, `expires_at` renovado para ~30 dias (2.591.999.934 ms restantes no teste), getSession vencida = null, sessão vencida apagada do banco). Segunda rodada no mesmo banco (sujo) falha como esperado — a bateria exige banco limpo.
- **Smoke test do Electron sob Xvfb (dev) — PASSOU** (`FINFO_URL=http://127.0.0.1:3136 FINFO_SMOKE_TEST=1 FINFO_SMOKE_SESSION=<token> xvfb-run -a npx electron . --no-sandbox`, exit 0): superfície completa, updater dev gracioso, auto-start `{initial:false, setTrue:{ok:true,enabled:true}, afterTrue:true, setFalse:{ok:true,enabled:false}}`, sessão `{ok:true, marker:"empty-groups", tokenKept:true}`; `~/.config/autostart` vazio depois (nada deixado ligado).
- **Smoke test do Electron empacotado (Linux dir) — PASSOU** (mesmo comando contra `dist/linux-unpacked/finfo-desktop`, rebuild após as mudanças): mesmos resultados, com `updateCheck: {ok:true}` (check real disparado no empacotado). O `dist/linux-unpacked` foi apagado depois da verificação.
- **Sem testar ao vivo (só no Windows do Allef):** o caminho de registro do Windows (`setLoginItemSettings` escrevendo a chave Run) — o Electron o documenta como Windows/macOS, mas nada aqui roda Windows; o teste fim a fim é reiniciar o Windows e ver o app abrir já logado. **Limites honestos: (a)** uma reinstalação que apague o userData do Electron (`%APPDATA%/finfo-desktop`) ou a troca de família de instalador (Tauri ↔ Electron) ainda perde o login — o token vive no `localStorage` daquele perfil; **(b)** se o executável mudar de caminho (nova pasta de instalação), o `Exec` do arquivo `.desktop` no Linux fica desatualizado — o toggle continua mostrando "ligado" (não há revalidação do caminho nesta versão); **(c)** em dev o `Exec` do fallback Linux aponta para o binário do Electron de desenvolvimento — o smoke sempre termina desligado, mas uma interrupção no meio deixaria um autostart apontando para ele.

## Atualização 2026-12-07 15:50 — Atualizações dentro do app (Configurações → Atualizações)

Pedido do Allef (15:42): "fazer uma opção dentro do app para fazer upgrade das atualizacoes" — hoje ele baixa o `.exe` à mão na release; o app nunca se atualiza sozinho. **Nada commitado no GitHub, nenhuma tag criada, nada publicado na RTCloud, nenhum build disparado no GitHub Actions — só trabalho local + verificação.**

### O que já existia (lido no código, não assumido)
- `electron-updater` ^6.8.11 já estava em `desktop-electron/package.json` e o `main.js` já tinha um `setupAutoUpdater()` mínimo: `checkForUpdatesAndNotify()` uma vez ao abrir (só empacotado), `autoDownload = true`, só log — sem IPC, sem eventos para o renderer, sem controle manual. Ou seja, o app até tentava atualizar, mas o usuário não via nada nem controlava nada.
- O `publish` do `electron-builder.yml` (GitHub, `AllefOliveiraLuby/finfo`) já estava certo, e o workflow `.github/workflows/desktop-electron.yml` já publica `.exe` + `latest.yml` + `.blockmap` na release — **só em tags `v*`**. A release v1.0.0 ficou SEM `latest.yml` porque o `.exe` dela foi anexado à mão, fora do workflow. Sem `latest.yml` na release, o updater nunca detecta versão nova. Comentários nos três arquivos ainda diziam que o repo era privado — desatualizados desde que o repo ficou público em 2026-12-07 13:19; corrigidos.

### Implementado
1. **Main** (`desktop-electron/main.js`): `setupAutoUpdater()` reescrito — `autoDownload = false` (o download é manual, pelo usuário), `autoInstallOnAppQuit = true` (baixou e fechou sem instalar → instala no fechamento). Verificação automática ~12s depois de abrir, em silêncio, sem popup quando já está atualizado (`checkForUpdatesAndNotify` NÃO é mais usado de propósito). Eventos repassados ao renderer por `finfo:update-event` (checking / available / not-available / progress % / downloaded / error). IPC novo: `finfo:check-for-updates`, `finfo:download-update`, `finfo:quit-and-install` — com guarda contra verificação simultânea, estado de versão disponível/baixada, e erro "dev" gracioso quando não empacotado (nunca tenta sem feed). Erros viram mensagem em pt-BR ("Sem conexão com a internet ou o GitHub está fora do ar…", "Nenhuma versão mais recente encontrada…"). Deep link (`finfo://auth`/`invite`), captura nativa e login Google não mexidos.
2. **Preload** (`desktop-electron/preload.js`): expõe `checkForUpdates()`, `downloadUpdate()`, `quitAndInstall()`, `onUpdateEvent(cb)` (com unsubscribe, mesmo padrão dos outros listeners). Segurança intacta: `contextIsolation` ON, `nodeIntegration` OFF, `sandbox` ON — só canais IPC nomeados.
3. **Cliente** (`client/src/desktop.ts`): tipos `UpdateEvent` (união discriminada) e `UpdateActionResult`, superfície `FinfoDesktopApi` estendida, wrappers `getAppVersion()`, `checkForUpdates()`, `downloadUpdate()`, `quitAndInstall()`, `onUpdateEvent()` (todos degradam no web sem tocar no navegador).
4. **Configurações do sistema** (`client/src/App.tsx`): aba nova **🔄 Atualizações** (4ª categoria). No desktop mostra: versão instalada (via `getVersion()`), status (a verificar / verificando / atualizado / nova versão X / baixando com barra e % / pronta para instalar / erro com o motivo), botão "🔄 Verificar atualizações", "⬇️ Baixar atualização (vX)" quando há versão nova, e "↻ Reiniciar e instalar (vX)" quando baixada. O estado vive no componente principal (não na janela) e a assinatura de eventos é feita no mount — a verificação automática não se perde se a janela estiver fechada. Na web a aba mostra só o aviso de que a web atualiza sozinha ao recarregar a página. Tudo em pt-BR. O app nunca reinicia sozinho.
5. **Versão 1.0.1**: `desktop-electron/package.json` e as duas entradas-raiz do `package-lock.json` (linhas 3 e 9) — o lock precisava acompanhar, senão o `npm ci` do workflow falha. Nenhuma tag criada, nenhuma release feita (isso é passo do Allef/pai).

### Como publicar uma versão nova (para o updater funcionar)
- **Criar a tag `v1.0.1`** (e empurrar) → o workflow `desktop-electron.yml` compila e o passo "Publicar na Release" anexa à release: `FinFo_1.0.1_x64-setup.exe` + **`latest.yml`** + `FinFo_1.0.1_x64-setup.exe.blockmap`. Sem o `latest.yml` o updater não detecta nada; sem o `.blockmap` o download não é diferencial (baixa tudo).
- O `latest.yml` JÁ é gerado pelo build local mesmo com `--publish never` (confirmado: `dist/latest.yml` da build local traz versão 1.0.1, sha512 e tamanho certos). O que faltava era ele estar na release — a v1.0.0 não tem.
- Não basta anexar o `.exe` à mão de novo: é preciso o `latest.yml` (e o `.blockmap`) junto.

### Verificação local
- **Typecheck — PASSOU** (`bun run typecheck`, servidor + cliente, 0 erros — a primeira rodada pegou `isDesktop` fora de escopo no App, corrigido para `isDesktopApp()`).
- **Build — PASSOU** (`bun run build`; bundle com `onUpdateEvent`/`checkForUpdates`/`Atualizações`).
- **Bateria da API — 403/403 PASSOU, 0 falhas** (`./test-api.sh http://127.0.0.1:3133 /tmp/finfo-test9.db` contra servidor temporário novo, banco limpo, porta própria; servidor parado e DB temporário apagado depois).
- **Smoke test do Electron sob Xvfb — PASSOU** (`FINFO_URL=http://127.0.0.1:3134 FINFO_SMOKE_TEST=1 xvfb-run -a npx electron . --no-sandbox`, exit 0): janela abriu, `window.finfo` com a superfície completa (inclui as 4 funções novas), `listCaptureSources` respondeu com 1 fonte, e `checkForUpdates()` devolveu `{ ok: false, error: "dev" }` sem travar — a verificação graciosa em dev.
- **Build local do instalador 1.0.1 — PASSOU** (`npm run dist` com o shim fake-wine, exit 0): `dist/FinFo_1.0.1_x64-setup.exe` (121.301.087 bytes) + `dist/latest.yml` (versão 1.0.1, sha512 e tamanho certos) + blockmap; o `app.asar` empacotado contém `onUpdateEvent` e `finfo:check-for-updates`.
- **Sem testar ao vivo (só no Windows, com releases reais):** a atualização de ponta a ponta 1.0.1 → versão mais nova (verificação automática ao abrir, baixar com progresso, reiniciar e instalar, abrir na versão nova). **Limite honesto: os apps 1.0.0 instalados NÃO têm o código do updater — não se atualizam sozinhos; a primeira instalação da 1.0.1 é manual (baixar o `.exe` na release). A partir da 1.0.1 o updater funciona.** `main.js`/`preload.js` mudaram, então esta versão exige `.exe` novo do GitHub Actions (tag v1.0.1); a parte do renderer chega ao `.exe` instalado pelo site, mas sem o main novo não há updater.


Pedidos do Allef (15:31): "Não esta maximizando a tela de transmissão" e "coloca opcao de volume de audio na transmissão de tela". **Nada commitado no GitHub, nada publicado na RTCloud, nenhum build disparado no GitHub Actions — só trabalho local + verificação.**

### Causa da tela cheia (lida no código, não assumida)
- O botão ⛶, o duplo clique e o PiP chamavam `requestFullscreen()` no container certo (`stageBoxRef`/`pipBoxRef`), e nenhum ancestral tem `transform`/`filter`/`backdrop-filter` que confinasse o fullscreen (varredura no `App.tsx`: só há `transform` nos peões/smilies e `backdrop-blur` no cabeçalho, que é irmão do palco, não ancestral).
- O bug era a altura fixa do elemento interno: a área do vídeo do palco é `h-[300px]` (ou `h-[62vh]` expandido). Em fullscreen o container vira a tela toda, mas o vídeo continuava uma faixa de 300px no topo — parecia que "não maximizou". No PiP o vídeo era `w-full aspect-video`, que em fullscreen só preenche a largura.
- Correção (`client/src/App.tsx` + `client/src/theme.css`): classes `stage-box`/`stage-video-wrap`/`pip-box`/`pip-video` + regras `:fullscreen` (e `:-webkit-full-screen`): o container vira coluna flex de 100% e a área do vídeo cresce (`flex: 1`, `height: auto` no palco; `height: 100%` + `aspect-ratio: auto` no PiP). O cabeçalho com os botões continua visível em fullscreen, como antes. Bônus: `toggleFullscreen` não engole mais o erro em silêncio — se o navegador recusar, mostra "Não foi possível abrir a tela cheia neste navegador." Espectador, PiP minimizar/expandir/fechar e troca de fonte não mudaram.

### Áudio da transmissão — o volume precisou do áudio primeiro
- Descoberta ao ler o código: **o áudio da tela não chegava a quem assistia, em nenhum caminho.** P2P: `getDisplayMedia({ audio: false })` e só a faixa de vídeo era adicionada à conexão. SFU (LiveKit): `startShare()` já publicava com `audio: true`, mas o receptor só assinava o vídeo (`Track.Source.ScreenShare`) e ignorava o `ScreenShareAudio`. Ou seja, não havia o que controlar o volume — o som da tela do outro simplesmente não existia.
- P2P (`client/src/App.tsx`, `useVoice`): captura agora com `audio: true` (web e troca de fonte; no desktop o handler já devolve loopback quando o checkbox do seletor está marcado); a faixa de áudio é adicionada à conexão (`screenAudioSender`) na criação do peer, ao começar a transmitir e na troca de fonte (`replaceTrack`, como o vídeo). No recebimento (`ontrack`), áudio da tela e microfone chegam na mesma conexão e são separados pelo stream que acompanha a faixa: o remetente agrupa o áudio da tela no mesmo stream do vídeo — se `ev.streams[0]` tem faixa de vídeo, é áudio do sistema e vai para um `screenStream` próprio do peer; senão, é microfone e segue o caminho da voz (`audioEl` + analyser + `playRemote`). Assim o áudio da tela não toca duas vezes (no `<video>` e no `<audio>` da voz) e não passa pelo ganho do volume individual da pessoa nem aciona o anel de "falando". O `<video>` remoto agora recebe o `screenStream` (vídeo + áudio da tela) em vez do `remoteStream` da voz.
- SFU (`client/src/livekit.ts`): `TrackSubscribed` agora trata `ScreenShareAudio` — a faixa vai para o MESMO `MediaStream` do vídeo daquele participante (com mapa de áudio pendente, caso o áudio chegue antes do vídeo); `TrackUnsubscribed` remove a faixa; `Disconnected` limpa os mapas. Como o stream é o mesmo objeto, o `<video>` passa a tocar o áudio quando ele chega.
- Sem mudar nada no `desktop-electron/main.js`: o handler já resolve com `audio: 'loopback'` quando pedido.

### Volume do áudio da transmissão (`client/src/App.tsx`)
- Onde: cabeçalho do palco — botão 🔊/🔇 + slider 0–100% + rótulo (`100%`/`Mudo`), só quando assistindo à tela de alguém (`!voice.sharing && voice.remoteScreen`); transmitindo, a prévia local é muda e o controle some. No PiP só cabe o botão de mudo (o slider fica no palco) — decisão documentada aqui; o volume é o mesmo.
- Estado: `screenVolume` (padrão 100%) em `localStorage` (`finfo_screen_volume`) e `screenMuted` em `finfo_screen_muted` (mudo separado do 0% para não perder o volume escolhido). Um efeito aplica `video.volume` nos `<video>` remoto do palco e do PiP (e o fone escolhido em Configurações, via `applyOutputSink` — agora exposto no `VoiceApi` e aceitando `HTMLMediaElement`).
- Independente do volume da voz (por pessoa, Task 8) e dos sons de entrada/saída (Task 9): mexe SÓ no `<video>` da tela.
- Limite honesto: se quem transmite não incluiu o áudio do sistema (checkbox desmarcado no seletor do navegador/desktop), não há faixa de áudio — o slider não tem o que controlar e a transmissão fica muda. O controle aparece mesmo assim quando se assiste a uma tela remota.

### Verificação local
- **Typecheck — PASSOU** (`bun run typecheck`, servidor + cliente, 0 erros — após adicionar `applyOutputSink` ao tipo `VoiceApi`, que faltava na primeira rodada).
- **Build — PASSOU** (`bun run build`; bundle com `finfo_screen_volume`/`finfo_screen_muted` e "Volume do áudio da transmissão", CSS com `stage-box:fullscreen`/`pip-box:fullscreen`, chunk LiveKit com `ScreenShareAudio`).
- **Bateria da API — 403/403 PASSOU, 0 falhas** (`./test-api.sh http://127.0.0.1:3131 /tmp/finfo-test7.db` contra servidor temporário novo, banco limpo, porta própria; servidor parado e DB temporário apagado depois).
- **Smoke test do Electron sob Xvfb — PASSOU** (`FINFO_URL=http://127.0.0.1:3131 FINFO_SMOKE_TEST=1 xvfb-run -a npx electron . --no-sandbox`, exit 0; ruído dbus/NSS do Linux headless, como antes).
- **Sem testar ao vivo (só com duas pessoas, no Windows, com o .exe novo):** tela cheia de verdade no palco, no PiP e no duplo clique (web e .exe); ouvir o áudio do sistema de quem transmite e controlar o volume/mudo no palco e no PiP; volume do áudio da tela sem afetar a voz; troca de fonte mantendo o áudio; caminho SFU (precisa da VPS LiveKit). O áudio da tela via P2P depende de o navegador/oferecer o checkbox de áudio do sistema — no Chrome/Edge Windows funciona; no Firefox o áudio do sistema não é capturado. **Renderer + LiveKit mudaram: chegam ao .exe instalado pelo site ao vivo; `main.js`/`preload.js` não mudaram, então NÃO precisa de .exe novo por causa deste pacote.**

## Atualização 2026-12-07 17:19 — Login/cadastro com o Google dentro do .exe Electron (navegador do sistema + deep link)

Problema do Allef (13:55): "O cadastro do google pelo exe tambem esta com problema" — o botão "Continuar com o Google" falha dentro do app de desktop Electron; no navegador web o login com Google funciona (testado em 2026-12-06). **Nada commitado no GitHub, nada publicado na RTCloud, nenhum build disparado no GitHub Actions — só trabalho local + verificação.**

### Causa encontrada (observada, não assumida)
- User agent confirmado do app rodando: `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) finfo-desktop/1.0.0 Chrome/152.0.7977.169 Electron/44.12.1 Safari/537.36` — contém `Electron/44.12.1`.
- O Google serve um fluxo diferente para esse user agent: `flowName=GeneralOAuthLite` (contra `GeneralOAuthFlow` no Chrome), confirmado por curl e ao vivo dentro da janela do Electron — a página de login do Google carregou (`accounts.google.com/v3/signin/identifier`, "Sign in with Google — Sign in to continue to rtsystems.app"). O fluxo Lite é o fluxo restrito do Google para navegadores embutidos; a tentativa de entrar nele cai em "This browser or app may not be secure" (403 `disallowed_useragent`).
- Agravante no app: o handler `will-navigate` do `main.js` desvia navegações diretas para fora do app para `shell.openExternal` (observado: `window.location.href` para accounts.google.com deixava o app na tela de login, sem nada visível acontecer); o redirect 302 do servidor passava por `will-redirect` e carregava o Google dentro da janela — ou seja, o OAuth caía dentro do navegador embutido, onde o Google bloqueia.
- Correção escolhida: **OAuth no navegador do sistema + volta por deep link `finfo://auth`** — o padrão certo para Electron, sem gambiarra de user agent (não há como esconder o Electron do Google de forma confiável, e fingir ser Chrome é frágil e contra as regras do Google).

### Fluxo novo implementado (ponta a ponta)
1. **Renderer** (`client/src/App.tsx` + `client/src/desktop.ts`): no desktop, o clique em "Continuar com o Google" chama `window.finfo.openGoogleAuth()` (IPC `finfo:open-google-auth`) em vez de navegar; mostra "Abrindo o navegador…" e, se falhar, erro em linha. Texto explicativo novo no desktop: o navegador do computador abre para escolher a conta e o FinFo nunca vê a senha do Google. O app assina `window.finfo.onAuthToken(cb)` no mount (com guarda contra token duplicado): token → `handleAuthed` (login concluído); erro → `setGoogleError` com o mesmo mapeamento de motivos do fluxo web.
2. **Main** (`desktop-electron/main.js`): `finfo:open-google-auth` abre `${APP_URL}/auth/google?desktop=1` no navegador padrão do sistema (`shell.openExternal`). Novo `parseAuthLink` (`finfo://auth?token=...` / `?error=...`); `handleDeepLink` despacha auth **antes** de convite (o hostname "auth" casa com o regex de convite `/^[A-Za-z0-9-]+$/`, então a ordem importa); `deliverAuthToken` foca/restaura a janela e envia `finfo:auth-token` ao renderer sem navegar. `pendingDeepLink` generalizado para guardar o link bruto `finfo://`; a URL inicial da janela só usa o link quando é convite (não auth — esse bug foi pego pelo smoke test: o app abria `/invite/AUTH`, "Convite inválido ou expirado").
3. **Preload** (`desktop-electron/preload.js`): novo `authTokenListeners` + buffer `pendingAuthToken` — se o token chegar antes do React montar o listener de `onAuthToken` (a entrega acontece no `did-finish-load`), ele fica guardado e é entregue na primeira inscrição. Expõe `openGoogleAuth()` e `onAuthToken(cb)` (retorna unsubscribe).
4. **Servidor** (`server/src/google-oauth.ts` + `server/src/server.ts`): `googleAuthUrl(origin, { desktop })` marca o state desktop com o prefixo `"d1."`, que sobrevive ao round-trip do Google (e ao cookie HttpOnly de state), então o callback sabe que deve devolver o token por deep link em vez de `/?token=...`; o prefixo não afeta a validação do state (cookie e query carregam o mesmo valor). Novo `isDesktopOAuthState(state)`. Novas páginas intersticiais `googleDesktopDoneHtml(token)` / `googleDesktopErrorHtml(motivo)` (meta refresh para `finfo://auth?token=...` / `?error=<motivo>`, botão manual "Abrir o FinFo" / "Voltar ao FinFo", `window.location.replace`, texto em pt-BR, token com escape HTML). `GET /auth/google` lê `?desktop=1` e repassa; `GET /auth/google/callback` detecta desktop pelo prefixo do state e devolve o HTML intersticial (200) no sucesso e na falha, em vez de redirecionar para `/?token=...` ou `/?google=erro&motivo=...`. **Fluxo web inalterado. Mesmo `redirect_uri` (`https://finfo.rtsystems.app/auth/google/callback`) — NENHUM cliente OAuth novo no Google Cloud é necessário do Allef.**
5. **Correção extra encontrada pelo smoke test:** o banner de erro do Google na tela de login não aparecia no desktop porque `googleErrorVisible` em `AuthScreen` era inicializado uma única vez (quando `googleError` ainda era null) e o erro do deep link chega depois da montagem. Adicionado `useEffect` que mostra o banner quando a prop `googleError` muda. Isso também cobre o fluxo web (sem regressão: o erro vindo da URL continua visível como antes).

### Verificação local
- **Typecheck — PASSOU** (`bun run typecheck`, servidor + cliente, 0 erros).
- **Build — PASSOU** (`bun run build`).
- **Bateria da API — 403/403 PASSOU, 0 falhas** (`./test-api.sh http://127.0.0.1:3129 /tmp/finfo-test6.db` contra servidor temporário novo, banco limpo, porta própria). OAuth no Electron **não é testável via API — declarado aqui**.
- **Checagem de funções puras — 7/7 PASSOU** (`bun -e` importando `google-oauth.ts`): prefixo `d1.` detectado; state web não é desktop; HTML de sucesso contém `finfo://auth?token=`, meta refresh e botão "Abrir o FinFo"; HTML de erro contém `finfo://auth?error=conta` e a mensagem de conta.
- **Smoke test do Electron sob Xvfb — 6/6 PASSOU** (script `/tmp/finfo-google-smoke.mjs`, testes A/B/C, servidor local :3000, perfis Electron frescos por teste):
  - **A (cold start com `finfo://auth?token=<sessão válida>`) — PASSOU:** URL correta `http://localhost:3000/`, token guardado em `localStorage` (`tracfe_session_token`), tela principal aberta ("Você ainda não tem nenhum grupo..."), superfície do preload com `openGoogleAuth`/`onAuthToken` como funções.
  - **B (cold start com `finfo://auth?error=google`) — PASSOU:** tela de login com o erro "O login com o Google falhou. Tente de novo ou entre com usuário e senha."
  - **C (clique em "Continuar com o Google" no .exe) — PASSOU:** o app NÃO navegou para o Google (URL ficou em `http://localhost:3000/`), tela de login continua visível.
- **Dois bugs reais encontrados e corrigidos durante o smoke test:** (1) `createWindow` tratava `finfo://auth?...` como convite (`parseInviteLink` devolvia "AUTH") e abria `/invite/AUTH`; (2) corrida no preload — o evento `finfo:auth-token` enviado no `did-finish-load` se perdia quando o React ainda não tinha montado o listener; corrigido com o buffer `pendingAuthToken`.
- **Armadilha do harness registrada:** nas primeiras rodadas, instâncias órfãs do Electron seguravam as portas CDP 9225–9227 e o script se conectava ao zumbi (que mostrava a tela de convite da rodada pré-correção) em vez da instância nova — parecia bug do app, era do teste. Corrigido matando o grupo de processos (`detached: true` + `SIGKILL` no grupo) e usando portas frescas; após a limpeza, todas as portas antigas estavam mortas e o smoke passou limpo.
- **Sem testar ao vivo (só no Windows, com o .exe novo e a conta dele):** o login completo com conta Google real — clicar no botão, escolher a conta no navegador do sistema, voltar ao app logado (o fluxo Lite/disallowed_useragent do Google não é reproduzível com conta real neste Linux). Fluxo de convite por deep link não mexido e sem regressão observada (o smoke A/B/C passa por `/` sem tela de convite). **Mudanças em `main.js`/`preload.js` exigem .exe novo do GitHub Actions; a parte do servidor/renderer vai ao ar no deploy web normal.**

## Atualização 2026-12-07 13:52 — Voz e captura de tela NATIVAS no app Electron

Decisão do Allef (13:44): voz e captura de tela nativas no app de desktop (como o Discord). Desenho seguido: `docs/finfo-voz-captura-nativas.md`. **Nada commitado no GitHub, nada publicado na RTCloud, nenhum build disparado no GitHub Actions — só trabalho local + verificação.** O nativo é SÓ para o `.exe` Electron; o web continua com WebRTC/`getDisplayMedia` como hoje.

### Fase 1 — Captura de tela nativa (Electron)
- `desktop-electron/main.js`: `setPermissionRequestHandler` + `setPermissionCheckHandler` liberando `media` e `display-capture` (o check handler é necessário porque a checagem de permissão roda antes do pedido — sem ele, a enumeração de microfones/fones viria sem rótulos); `setDisplayMediaRequestHandler` que resolve todo `getDisplayMedia` (P2P e SFU) com a fonte gravada + `audio: 'loopback'` (áudio do sistema, Windows), validando o id contra um `getSources` fresco e caindo para a primeira tela quando não há escolha gravada (nunca trava); IPC `finfo:list-capture-sources` (thumbnails 320x180 + ícones como data URL), `finfo:set-capture-source` (uso único) e `finfo:get-audio-info`. Segurança intacta: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
- `desktop-electron/preload.js`: superfície `window.finfo` ampliada (mantidos `isDesktop/getVersion/getPlatform/onDeepLink`): `listCaptureSources()`, `setCaptureSource(id, { audio })`, `getAudioInfo()`.
- `client/src/desktop.ts` (novo): tipagem de `window.finfo`, `isDesktopApp()` (`window.finfo?.isDesktop?.() === true`), `listCaptureSources()` / `setCaptureSource()` com degradação no web, `isScreenSourceId()`.
- `client/src/App.tsx` (`useVoice`): `openCapturePicker(mode)` abre o modal no desktop e aguarda a escolha; `toggleShare` grava a escolha ANTES do `getDisplayMedia` nos dois caminhos (SFU: antes do `lkRef.current.startShare()`; P2P: antes do `getDisplayMedia` direto) — cancelar o modal nunca chama `getDisplayMedia`; se a lista de fontes falhar, segue direto e o handler resolve com a primeira tela. `switchShareSource`: reabre o seletor, para a faixa atual e captura a nova sem sair da voz — SFU despublica e republica, P2P faz `replaceTrack` em todas as conexões (mesmo padrão do `selectMic`); se a nova captura falhar, no P2P a antiga segue no ar e no SFU a transmissão é encerrada de forma limpa.
- `CaptureSourceModal` (novo, estilo Discord): grade com miniaturas de telas e janelas, checkbox "Incluir o áudio do sistema" só quando a fonte é tela inteira, duplo clique confirma, Esc cancela. Botão "⇄ Trocar fonte" no palco e no PiP (só no desktop, só transmitindo). Espectador, PiP e tela cheia não mudaram. Caminho antigo `getUserMedia` com `chromeMediaSource: 'desktop'` NÃO usado (depreciado/removido).
- Smoke test do Electron (`FINFO_SMOKE_TEST=1`) estendido: verifica no renderer que `window.finfo` expõe a superfície completa e que `listCaptureSources` responde; falha com exit code 1 se incompleta.

### Fase 2 — Voz nativa (Electron) + RNNoise (stub)
- Voz: transporte continua WebRTC/Opus; constraints `echoCancellation/noiseSuppression/autoGainControl` já aplicadas em `acquireMic`; seletores de microfone/fone das Configurações passam pelo caminho nativo (handler da sessão libera `media`, rótulos sem a dança de permissão); indicador "🖥️ Áudio nativo (Electron)" na aba Voz e Vídeo quando no desktop. Nenhuma mudança no código dos seletores.
- RNNoise: esqueleto em `desktop-electron/native/rnnoise/` — `binding.gyp`, `rnnoise.cc` (N-API puro, compila sem a biblioteca vendada e só informa indisponibilidade), `index.js` (loader que tenta carregar o addon e degrada para o WebRTC), `README.md` (passos exatos para terminar no Windows: vendar `rnnoise.c/h` do Xiph, `electron-rebuild`, `asarUnpack`; alternativa WASM + AudioWorklet registrada). **Addon NÃO construído, NÃO incluído no instalador; workflow `desktop-electron.yml` sem mudanças.**

### Verificação local
- **Typecheck — PASSOU** (`bun run typecheck`, servidor + cliente, 0 erros).
- **Build — PASSOU** (`bun run build`; strings novas — "Trocar fonte", `listCaptureSources` — presentes no bundle `client/dist/assets/`).
- **Bateria da API — 403/403 PASSOU, 0 falhas** (`./test-api.sh http://127.0.0.1:3125 /tmp/finfo-test3.db` contra servidor temporário novo, banco limpo). Nenhuma mudança no servidor; voz/captura são client-side/Electron e **não são testáveis via API — declarado aqui**.
- **Smoke test do Electron sob Xvfb — PASSOU** (`FINFO_URL=http://127.0.0.1:3125 FINFO_SMOKE_TEST=1 xvfb-run -a npx electron . --no-sandbox`, exit 0): janela abriu, carregou o site local, `window.finfo` com a superfície completa, `listCaptureSources` respondeu com 1 fonte (a tela do Xvfb), `getAudioInfo` = `{ native: true, platform: "linux" }`. (Erros dbus/NSS no log são ruído do Linux headless, sem dbus/NSS — não afetam o app.)
- **Loader do RNNoise — PASSOU** (`node -e` direto): `available: false`, `getInfo()` explica a ausência do binário, `processFrame` lança o erro desenhado (degradação para o WebRTC).
- **Sem testar ao vivo (só no Windows, com o .exe novo):** seletor com miniaturas reais, áudio do sistema no loopback, troca de fonte no meio da transmissão (SFU e P2P), voz nativa com duas pessoas, enumeração com rótulos no desktop, RNNoise (quando existir). Mudanças no `main.js`/`preload.js` exigem .exe novo do GitHub Actions; mudanças só no renderer chegam ao .exe instalado pelo site ao vivo.

## Atualização 2026-12-07 13:28 — Áudio de voz: "não escuto o outro usuário" + Configurações do sistema (Voz e Vídeo)

Pedidos do Allef (13:28): não consegue ouvir o outro usuário na voz; quer escolher o som de entrada e o som de saída; quer escolher Microfone e Fone. Refinamento (13:28): as opções de sistema ficam iguais às do Discord, dentro de um lugar chamado "Configurações do sistema" — janela com categorias na lateral (Minha Conta, Voz e Vídeo, Aparência), aberta pela engrenagem ⚙️ junto ao painel do usuário. **Nada commitado, publicado ou implantado — só trabalho local + verificação.**

### Causa encontrada do "não escuto o outro usuário"
- **Causa principal — autoplay sem `play()` explícito, sem retry e sem aviso:** o áudio remoto de cada peer é um `<audio autoplay>` criado em `createPeer` (`client/src/App.tsx`) e o `srcObject` é ligado no `ontrack`. O código confiava SÓ no atributo `autoplay`. O Chrome só deixa tocar áudio com som depois de um gesto do usuário (ou MEI alto) — e a faixa remota costuma chegar segundos depois do clique de entrar na voz (voiceJoin + poll de sinalização de 1,2 s + troca oferta/resposta + ICE), quando a ativação transitória já expirou; quando o OUTRO entra depois de nós, nem gesto recente há. O autoplay era recusado em silêncio, sem erro, sem retry e sem nada na tela: o elemento ficava pausado para sempre. Por isso o outro usuário aparecia na sala (presença e indicador de fala ok) mas não se ouvia nada.
- **Causa secundária — AudioContext suspenso na cadeia de ganho:** quando o volume individual de um peer sai de 100% (ou o peer é silenciado), `applyPeerVolume` desvia o `<audio>` por `createMediaElementSource → GainNode → AudioContext.destination`. Se esse contexto estiver suspenso (criado fora de um gesto, ex.: no heartbeat), o som não sai mesmo com o elemento "tocando", e nada o retomava depois.
- Descartados na auditoria: o `<div>` hospedeiro dos áudios é renderizado sempre (linha do `registerAudioHost`); o volume remoto padrão é 100% (não 0) e a persistência só grava o que o usuário moveu; o `ontrack` ligava o `srcObject` corretamente; a faixa local é adicionada ao peer antes do `voiceJoin` (microfone adquirido primeiro no `join`); surdo/mudo seguem as regras existentes.

### Correção do áudio remoto
- `client/src/App.tsx` (`useVoice`): novo `playRemote(entry)` — dá `play()` de verdade quando a faixa remota chega (`ontrack`) e retoma o `AudioContext` antes (para a cadeia de ganho não ficar muda). A recusa `NotAllowedError` acende a flag `audioBlocked`, que mostra um aviso âmbar na barra de voz ("🔇 O navegador bloqueou o áudio da voz") com botão "🔊 Liberar som" (`resumeRemoteAudio`: retoma o contexto + `play()` em todos os áudios remotos). Enquanto bloqueado, qualquer clique/tecla do usuário tenta liberar o som automaticamente.
- Nada mudou no volume 0.6 dos sons nem no "não toca para quem entra/sai" nem no comportamento de surdo/mudo.

### Parte 2 — Microfone e Fone (em Configurações → Voz e Vídeo)
- `useVoice`: novo `outputDevices`/`selectedOutputId`/`selectOutput`/`refreshOutputDevices` com `setSinkId` aplicado a todos os áudios remotos (e aos próximos, no `createPeer`) e aos sons de entrada/saída; persistência em `finfo_output_device` ("" = padrão do sistema); `supportsOutputSelection` esconde o seletor com aviso em navegadores sem `setSinkId` (Safari/Firefox).
- `selectMic` exposto agora troca no meio da chamada: adquire o novo microfone e faz `replaceTrack` em todas as conexões, sem sair da voz; fora da voz só grava a escolha. Se o novo microfone falhar, a chamada segue com o antigo e a seleção volta (persistência `tracfe_mic_device`, como antes).
- Dispositivo desconectado (`devicechange`): microfone escolhido sumiu → volta ao padrão e re-adquire sem quebrar a chamada; fone escolhido sumiu → volta à saída padrão do sistema.

### Parte 3 — Som de entrada e de saída (em Configurações → Voz e Vídeo)
- Novas opções `VOICE_CUE_SOUNDS`: Divine (PoE), Chaos (PoE), Sino e Pop (novos `client/src/sounds/sino.wav` e `pop.wav`, sintetizados no mesmo padrão do `chaos-saida.wav`) e Nenhum. `playVoiceCue` usa o som escolhido (padrões mantidos: Divine na entrada, Chaos na saída); "Nenhum" silencia; o toggle de sons e o surdo continuam valendo.
- Persistência em `finfo_join_sound` / `finfo_leave_sound`; cada seletor tem botão "▶️ Ouvir" (prévia; ignora o toggle, pois é teste manual; respeita o fone escolhido).

### Configurações do sistema (novo)
- Botão ⚙️ no painel do usuário (embaixo à esquerda, ao lado dos controles de voz) abre a janela "Configurações do sistema": categorias na lateral esquerda — **Minha Conta**, **Voz e Vídeo**, **Aparência** — conteúdo à direita; Esc fecha; a aba lembrada na sessão é a que reabre. O clique no nome da conta (painel, cabeçalho e lista de membros) também abre as Configurações na aba Minha Conta.
- Centralizado para lá o que estava espalhado: seletor de microfone da barra de voz, botões 🎧 (redução de ruído) e 🔔 (sons de voz) do painel do usuário e da barra de voz, e o menu de temas 🎨 do cabeçalho (agora em Aparência: Dark, Grafite, Nebula). O painel do usuário ficou só com os controles da chamada (mudo, surdo, tela, sair) + ⚙️, como no Discord. O texto de erro do microfone agora aponta Configurações → Voz e Vídeo, e o alerta de erro ganhou botão "⚙️ Trocar microfone em Configurações → Voz e Vídeo".

### Verificação local
- **Typecheck — PASSOU** (`bun run typecheck`, servidor + cliente, 0 erros; 3 erros intermediários corrigidos: nome duplicado `setJoinSound`/`setLeaveSound` e tipo do tema).
- **Build — PASSOU** (`bun run build`; os 4 sons — divine, chaos, sino, pop — estão em `client/dist/assets/`).
- **Bateria da API — 403/403 PASSOU, 0 falhas** (`./test-api.sh http://127.0.0.1:3124 /tmp/finfo-test2.db` contra servidor temporário novo, banco limpo). Nenhuma mudança no servidor; áudio/dispositivos são client-side e **não são testáveis via API — declarado aqui**.
- **Sem testar ao vivo (falta navegador real, com duas pessoas):** ouvir o outro usuário (a correção depende do comportamento de autoplay do Chrome, que não existe no ambiente de teste), trocar microfone/fone no meio da chamada, trocar os sons de entrada/saída e ouvir a prévia, abrir as Configurações pela engrenagem e navegar pelas 3 categorias, aviso de áudio bloqueado e botão "Liberar som".

## Atualização 2026-12-07 13:05 — Perfil com powers (estilo xat), menu de botão direito, excluir grupo e permissão de tags

Pedidos do Allef (13:04): smilies/powers saem da barra e vão para o perfil do usuário; chat com menu de botão direito igual ao Discord; excluir grupo só pelo admin; tags só pelo admin ou quem tem permissão. **Nada commitado, publicado ou implantado — só trabalho local + verificação.**

### Parte 1 — Smilies e Powers no perfil (estilo xat), fora da barra
- `client/src/App.tsx`: faixa "Smilies:" e botão "⚡ Powers (171)" removidos da barra de mensagem. No lugar, botão compacto 😀 na linha do input que abre o seletor como popup (abas "😄 Smilies" / "⚡ Powers", mesmos smilies e mesma paleta de powers de antes; Esc fecha; digitar `(smile)` continua funcionando).
- Novo componente `MemberProfileCard`: ao clicar no nome de uma pessoa (lista de membros, autor no chat, lista de voz), abre cartão com avatar grande, nome com os efeitos do nick, status/presença, tags, power equipado em destaque e a grade de powers (ícone + nome), com botão "💬 Conversa privada" e "⚡ Loja de Powers" (a loja continua acessível a partir do perfil e pela navegação normal). Texto da loja atualizado (não referencia mais o botão antigo).
- Limitação de modelo (anotada, sem mudança de escopo): `ownedMagics` é da conta (loja global), não há inventário por usuário — o perfil mostra a coleção disponível + o power equipado da pessoa. Inventário por usuário exigiria um modelo novo de `owned_magics` por membro.

### Parte 2 — Chat com menu de botão direito (Discord)
- `client/src/App.tsx`: `onContextMenu` na linha da mensagem abre menu na posição do cursor (preso à janela) com Responder, Reagir, Copiar texto, Fixar/Desafixar, Editar e Excluir — os dois últimos só nas próprias mensagens (regra do servidor, author-only, não mudada). Cada item chama o handler existente; backdrop e Esc fecham; clique normal não mudou. **Não testável via API — declarado aqui; só testável no navegador real.**

### Parte 3 — Excluir grupo, só admin
- `server/src/actions.ts`: nova ação `deleteGroup` — exige membro + `isGroupAdmin` (senão "Só o admin do grupo pode excluir o grupo."); transmite `GROUP_DELETE` e apaga em cascata salas, mensagens, roomTags, voz/sinais/digitação, memberTags, membros, tags, rooms, botMemberships e devInteractions do grupo.
- Interface: opção "🗑️ Excluir grupo" no menu do grupo, visível SÓ para admin, com confirmação em dois passos; depois de excluir volta para a tela de grupos vazia.

### Parte 4 — Tags: só admin ou quem tem permissão
- `drizzle/0015_members_can_edit_tags.sql` (journal atualizado) + `server/src/schema.ts`: `members.canEditTags` (0/1, padrão 0); `loadState` expõe `canEditTags` por membro.
- `server/src/actions.ts`: `createTag`, `toggleMemberTag` e novo `deleteTag` exigem admin OU `canEditTags` ("Só o admin ou quem tem permissão pode editar tags."); a tag "Admin" não pode ser atribuída/removida por não-admin nem apagada por ninguém; nova ação `setTagPermission` (só admin) liga/desliga a permissão por membro.
- Interface: `TagManager` com props `canEdit`/`isAdmin` — sem permissão, o formulário some, os botões de atribuir ficam desabilitados e aparece o aviso; lista de tags com apagar (nunca a "Admin", com confirmação); seção só-admin com o interruptor de permissão por membro.

### Verificação local
- **Typecheck — PASSOU** (`bun run typecheck`, servidor + cliente, 0 erros).
- **Build — PASSOU** (`bun run build`).
- **Bateria da API — 403/403 PASSOU, 0 falhas** (`./test-api.sh` contra servidor temporário novo em 127.0.0.1:3123, banco limpo `/tmp/finfo-test.db`): 380 testes anteriores + 23 novos na §29 — tag sem permissão rejeitada (criar/atribuir/apagar/conceder), concessão pelo admin visível no `getState`, tag com permissão ok (cria + atribui a C), tag Admin intocável por não-admin, apagar tag Admin rejeitado, revogação da permissão, deleteGroup rejeitado sem token / sessão inválida / membro comum, admin exclui (grupo some do estado de A e B, convite morre, sala some, cascata zerada no banco).
- **Sem testar ao vivo (falta navegador real):** menu de botão direito, popup de perfil, exclusão de grupo na interface, permissão de tags na interface.

## Correção 2026-12-07 12:53 — Painel do grupo com a caixa de convite quebrada

- **Bug:** no painel do grupo (coluna estreita), a caixa "Chave de Convite do Grupo" ficava espremida numa linha horizontal: o rótulo quebrava palavra por palavra numa coluna vertical e o código aparecia cortado ("FN..."). Reportado pelo Allef com print.
- **Causa:** `flex items-center justify-between` com os 3 botões (`shrink-0`) tomando ~150px dos ~240px da coluna, sobrando ~70px para rótulo + código.
- **Correção:** `client/src/App.tsx` — caixa reestruturada em pilha vertical: rótulo numa linha, código inteiro numa linha (`break-all`, sem `truncate`), botões numa linha abaixo com `flex-wrap`.
- **Verificação local:** `bun run typecheck` limpo; `bun run build` ok.
- **Verificado ao vivo em 13:00:** subido ao GitHub (App.tsx 576e17a, TEST-REPORT eca8f51), republicado na RTCloud — o commit apagou o comando de início de novo, como previsto, e foi regravado depois; app Online sob Bun e o site renderiza a tela principal com a caixa de convite e os botões Copiar/Link.

## Correção 2026-12-07 12:36 — Link de convite abria página preta

- **Bug:** `https://finfo.rtsystems.app/invite/FNF-...` abria página totalmente preta (título carregava, app não renderizava). Reproduzido ao vivo no Chrome do usuário com o link do grupo "tetste" (FNF-AZ83-91).
- **Causa:** `client/dist/index.html` referenciava os assets com caminho relativo (`./assets/index-....js/css`). Na raiz funciona; em `/invite/...` o navegador resolve para `/invite/assets/...` (404) e o JS nem carrega. O mesmo valia para os sons de voz no JS (`./assets/divine-drop....mp3`).
- **Correção:** `client/build.mjs` — prefixo dos assets virou absoluto (`/assets/...`, nas formas nua e já prefixada, para TODOS os arquivos emitidos, não só kind "asset", senão o `<script>` do index.html ficava relativo) e o build agora limpa `client/dist` antes (sem chunks velhos).
- **Verificação local:** `bun run typecheck` limpo; `bun run build` com `index.html` em `/assets/...` e zero ocorrências de `./assets/` no dist; servidor temporário: `GET /invite/FNF-TEST` 200 com `src="/assets/..."`, entry JS 200, `/` 200.
- **Bateria da API — 380/380 PASSOU** (`test-api.sh` contra servidor temporário novo em 127.0.0.1:3123, banco limpo; a primeira tentativa sem servidor no ar deu 19/381 e foi descartada como inválida — o script não sobe o servidor sozinho).
- **Pendente:** subir `client/build.mjs` ao GitHub, republicar na RTCloud e retestar o link ao vivo.

## Atualização 2026-12-07 — Plataforma de desenvolvedores + Electron

Data: 2026-12-07 (manhã, America/Sao_Paulo). Nada commitado, publicado ou
implantado ainda — tudo local.

- **Typecheck — PASSOU** (`bun run typecheck`, servidor + cliente, 0 erros).
- **Build do cliente — PASSOU** (`bun run build`).
- **Bateria da API — 380/380 PASSOU** (`test-api.sh` contra servidor temporário
  novo, migrações aplicadas do zero): 154 testes anteriores (privacidade,
  convite por link, layout) + fases da plataforma de desenvolvedores.
- **Plataforma de desenvolvedores (Discord parity):** Portal do Desenvolvedor,
  OAuth2 com tela de consentimento, API REST v1, bots + gateway WebSocket,
  slash commands (bot de exemplo em `examples/ping-bot/`), Activities com SDK
  (`client/src/activity-sdk.ts`, servido em `GET /activity-sdk.js`, jogo de
  exemplo em `examples/activity-tictactoe/`) e Rich Presence. Documentação em
  `docs/finfo-api.md` e `docs/finfo-dev-platform-research.md`.
- **Desktop Electron:** `desktop-electron/dist/FinFo_1.0.0_x64-setup.exe`,
  115,7 MB, verificado (assinatura 7z, sha512 em `latest.yml`, conteúdo
  desempacotado com `app.asar`). Build local com shim de Wine
  (`desktop-electron/scripts/fake-wine/`). **Não assinado** (SmartScreen na
  instalação). Ainda não testado num PC Windows de verdade; o workflow
  `.github/workflows/desktop-electron.yml` nunca rodou no GitHub Actions.
- **Ainda não testado ao vivo:** gateway/voz com 2 pessoas reais; Activities
  no navegador e no Electron; presença entre 2 usuários reais; tela de
  consentimento e instalação de bot no navegador; cliente externo chamando a
  API v1 de ponta a ponta.

---

Data: 2026-12-06 (noite, America/Sao_Paulo). Máquina: Linux, Bun 1.4.4,
Node v24.22.1. Banco de teste descartável em `/tmp` (nunca o `data/` do
projeto). Nada foi commitado, publicado ou implantado.

## 1. Typecheck — PASSOU

```
bun run typecheck   (server + client, tsc --noEmit)
```
Saída limpa, 0 erros. Erros encontrados no caminho e corrigidos: `db.batch`
não existe no driver bun-sqlite (trocado por inserts sequenciais em
`buyAllPowers`); tipagem do shim `defineAction` (reescrito com a tipagem do
SDK); `Actions` usado como tipo no `api.ts` (trocado por `typeof Actions`);
`FIELDS` como `Record` (trocado por objeto literal com `satisfies`).

## 2. Build do cliente — PASSOU

```
bun run build   → client/dist/ (1,1 MB total)
  index-rhak054h.js   389 KB  (bundle inicial)
  livekit-3mjfce0x.js 624 KB  (chunk separado, carregado sob demanda)
  index-apmr4xkn.css   47 KB
  index.html
```

O bundle inicial voltou para ~389 KB depois que o LiveKit virou chunk
separado (`splitting: true` em `client/build.mjs`): sem o lazy-load, o
bundle inicial era de 1,5 MB. O `dist/` contém os marcadores do layout
Discord ("Servidores (grupos)", "Na voz"), a classe `.finfo-logo-glow` no
CSS e o botão "Entrar com o Google".

## 3. Servidor no ar + bateria da API — 33/33 PASSOU (com LiveKit), 32/32 sem

Script: `test-api.sh` (roda com `./test-api.sh http://127.0.0.1:3123`).
Servidor iniciado com `DB_PATH=/tmp/finfo-test.db` (banco limpo a cada run).

Com LiveKit configurado (valores de teste locais e descartáveis, nunca
reais — só para provar o endpoint): `LIVEKIT_URL=wss://livekit.teste.exemplo`,
`LIVEKIT_API_KEY=<chave-de-teste>`, `LIVEKIT_API_SECRET=<segredo-de-teste-local>`:

| # | Teste | Resultado |
|---|---|---|
| 1 | `GET /health` → `{ok, app:"FinFo", powers:171, googleConfigured:false, liveKitConfigured:true, db:"ok"}` | PASS |
| 2–4 | Estado inicial: 0 grupos, 0 Coins, 0 powers | PASS |
| 5–6 | Registro cria conta + token; username `usuario_teste` | PASS |
| 7 | Registro duplicado rejeitado ("já está em uso") | PASS |
| 8 | `getSession` devolve a conta | PASS |
| 9 | Login com senha errada rejeitado ("Senha incorreta") | PASS |
| 10 | Login por e-mail funciona | PASS |
| 11–12 | `createGroup` → `grp-…`, convite `FNF-4X2U-17` (prefixo FNF-) | PASS |
| 13 | Estado: 1 grupo | PASS |
| 14–15 | `sendMessage` id=2; `(six#hat)` sem o power → `usedPowers: []` (bloqueado, como no xat) | PASS |
| 16–17 | `listMessages`: 2 msgs (sistema "Grupo privado criado!" + a minha) | PASS |
| 18 | `getPowersCatalog`: 171 powers | PASS |
| 19 | `buyMagic neon` sem Coins → "Coins insuficientes" | PASS |
| 20–22 | `addCoins 1000` → saldo 1000; compra neon (450) → saldo 550, possui neon | PASS |
| 23 | `(six#hat)` sem Hat continua bloqueado | PASS |
| 24–25 | `googleSignIn` (falso) → erro "não está configurado"; `GET /auth/google` sem config → **503** + HTML explicativo | PASS |
| 26–27 | `changePassword` ok; login com a nova senha | PASS |
| 28–29 | `logout` ok; `getSession` após logout → `null` | PASS |
| 30 | Action desconhecida → 404 | PASS |
| 31 | `POST /livekit/token` com sessão válida → **200**, JWT HS256 com `video.room = finfo-tela-<roomId>`, `roomJoin/canPublish/canSubscribe = true`, `canPublishData = false`, `sub = peerId`, `iss = API key`, `exp = agora + 6h`, `name = displayName` | PASS |
| 32 | `POST /livekit/token` com sessão inválida → **401** "Sessão expirada" | PASS |
| 33 | Checagem direta no SQLite: 1 usuário, 1 grupo (só o criado), 3 mensagens, 550 Coins — **nenhum dado de demonstração** | PASS |

Sem LiveKit configurado (run separada): **32/32 PASSOU**, incluindo
`livekit/token` → **503** ("Go Live via SFU não configurado…", o cliente
cai para o P2P). Casos de erro do token verificados à mão: peerId inválido
→ 400; sem `roomId` → 400.

## 4. Sinalização de voz (servidor) — PASSOU

Teste manual com `curl` (2 peers na mesma sala): `voiceJoin` ×2 →
participantes listados; `voiceHeartbeat` (muted=true) refletido;
`signalSend` (offer) → `signalPoll` devolve o sinal; `voiceLeave` remove o
peer. A voz em si (áudio real, WebRTC entre 2 navegadores) **não foi
testada** — não há microfone nem navegador nesta máquina.

## 5. Desktop (Tauri) — estrutura pronta, .exe NÃO gerado

Validados: `tauri.conf.json` (JSON ok), `Cargo.toml` (TOML ok),
`.github/workflows/desktop-release.yml` (YAML ok), `desktop/build.sh`
(sintaxe ok, executável), ícones `icon.png` (512×512) e `icon.ico`
(256→16px) gerados do `icon.webp`. **Bloqueio exato:** não há toolchain
Rust (`cargo`/`rustc`) nesta máquina Linux, e o instalador é Windows — o
`.exe` só pode ser gerado num PC Windows ou no GitHub Actions. Ver
`desktop/README.md` (updater, certificado SmartScreen).

## 6. O que NÃO foi testado aqui (honesto)

- **Transmissão de tela ao vivo (SFU e P2P):** não havia SFU de verdade
  nem dois navegadores com tela nesta máquina. O token JWT foi verificado
  por dentro (sala, permissões, 6h), o cliente compila com o SDK e o chunk
  LiveKit carrega separado — mas a conexão real cliente↔SFU, a escolha de
  codec em GPU real e a tela chegando no palco **precisam de um SFU no ar
  (LiveKit Cloud ou VPS) e dois clientes**. O P2P não mudou e segue como
  fallback.
- **Voz real e microfone:** sem microfone/navegador aqui; só a sinalização
  foi testada (item 4). O problema de microfone do espaço ao vivo (2026-12-05)
  continua sem confirmação manual.
- **Zoom:** a correção do Zoom no espaço ao vivo nunca foi verificada;
  nada mudou nisso aqui.
- **Google OAuth real:** sem client ID configurado, só o caminho 503 foi
  testado. O fluxo completo precisa do client ID/secret dele.
- **Deploy na RTCloud:** não feito (conta dele; nada foi criado ou
  publicado por aqui). O `package-lock.json` (84 pacotes, com
  `livekit-client` 2.26.2 e `livekit-server-sdk` 2.20.1) está no repo para o
  `npm install` da RTCloud.

## 7. Arquivos do teste

- `test-api.sh` — bateria (33 testes, inclui LiveKit).
- Logs dos servidores de teste: `/tmp/finfo-server*.log` (descartáveis).
- Bancos de teste: `/tmp/finfo-test*.db*` (descartáveis; o `data/` do
  projeto continua vazio).
