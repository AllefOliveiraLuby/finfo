# Plano 1.0.16 — Configurações de Servidor do Discord no FinFo

> Documento de pesquisa e planejamento. **Não é implementação.**
> Base: leitura integral da categoria **Configurações de Servidor** da Central de Ajuda do Discord
> (https://support.discord.com/hc/pt-br/categories/200404378-Configura%C3%A7%C3%B5es-de-servidor),
> **92 artigos em 5 seções**, mais o FAQ de **Nameplates** (extra, fora da categoria).
> Pesquisa feita em 2026-12-08. Estado do FinFo verificado por leitura do código em
> `~/workspace/goals/tracfe-desktop-app/files/finfo-standalone/` (somente leitura).
> Referência validada ao vivo no Discord do Allef em 2026-12-08 (servidores
> Buteco Kudorista e Servidor QA): `docs/inspecao-discord-ao-vivo-2026-12-08.md`
> — layout medido, botões, menu do servidor, todas as configurações, cargos,
> DMs, edição de canal, tópicos, fixadas/busca/caixa de entrada, menu de
> mensagem e eventos. Renumerado de 1.0.15 para **1.0.16** em 2026-12-08
> (a 1.0.15 virou o hotfix: barra de voz fora do chat, nameplates, foto
> padrão, painel "Voz conectada", cartão do próprio perfil, lista de
> membros igual à do Discord — ver `docs/inspecao-discord-ao-vivo-2026-12-08.md`).
> Réplica autorizada pelo Allef em 2026-12-08 17:00 ("pode replicar no finfo").

## Avisos importantes antes de implementar

1. **A 1.0.14 estava em implementação no mesmo diretório durante esta pesquisa.**
   O estado do FinFo descrito aqui foi observado em 2026-12-08 e pode ter mudado quando a
   1.0.14 for concluída (ex.: categorias de sala, eventos, pastas de grupo e a tela de
   Configurações do Servidor estilo Discord já estavam aparecendo no código). **Antes de
   implementar qualquer item deste plano, reconferir no código se ele já existe.**
2. **Este plano cobre o RESTO da categoria.** O que já está decidido para a 1.0.16
   (layout do Discord, chat igual ao Discord, Go Live, cargos e permissões pelo artigo
   oficial, Alertas de Atividade e Ações de Segurança, Command Permissions Lockout)
   está listado na seção 2 e **não é replanejado aqui** — só é referenciado como
   dependência quando outro item precisa dele.
3. **Sobreposições com a 1.1.0.** Vários itens deste plano (AutoMod, registro de
   auditoria, slowmode, webhooks, fórum, anúncios, tópicos, enquetes, emojis
   personalizados, soundboard) também estão no escopo aprovado da 1.1.0. A seção 9
   diz, item a item, o que fazer na 1.0.16 e o que deixar para a 1.1.0, para não
   haver trabalho duplicado.
4. **Regra de privacidade do FinFo (decisão do Allef): o app começa vazio; ninguém vê
   grupos existentes; grupos são privados e só se entra por convite.** Tudo que no
   Discord depende de servidor público/descobrível está na seção 8 como
   não-replicável por decisão de produto, não por falta técnica.

## Como ler este plano

**Status no FinFo** (verificado no código em 2026-12-08):

| Status | Significado |
|---|---|
| ✅ Tem | Existe e funciona (código + UI). |
| 🟡 Parcial | Existe em parte (tabela, ação ou UI), mas falta a peça principal. |
| ❌ Não tem | Não existe no código. |
| 🔒 Decidido | Já está no escopo aprovado da 1.0.16 (seção 2) — não replanejado aqui. |
| 🚫 N/A | Não se aplica ao FinFo (infra/plataforma do Discord ou decisão de produto). |

**Prioridade:**

| Prioridade | Significado |
|---|---|
| **P0** | Essencial para o FinFo parecer o Discord nas Configurações do Servidor. Fazer na 1.0.16. |
| **P1** | Importante para paridade, mas pode esperar o fim da P0 dentro da 1.0.16 ou ir para a 1.0.17. |
| **P2** | Desejável / nicho / depende de outra infraestrutura. Planejar, não necessariamente implementar na 1.0.16. |

**Arquivos prováveis** usam os caminhos do standalone:
`server/src/schema.ts`, `server/src/actions.ts`, `server/src/server.ts`,
`client/src/App.tsx`, `drizzle/` (migrações), `docs/` (documentação).

---

## 1. Artigos lidos (93)

URLs na forma `https://support.discord.com/hc/pt-br/articles/<id>` (o ID é a parte
autoritativa; o site resolve para o slug completo). Nameplates está em `en-us`,
como publicado pelo Discord.

### 1.1 Seção 1 — Recursos de servidor (28 artigos)

| # | Artigo | URL |
|---|---|---|
| 1 | Guia de configuração de servidores do Discord | …/articles/360000291512 |
| 2 | FAQ Canais de Voz | …/articles/360014523432 |
| 3 | FAQ do Guia do Servidor | …/articles/1500000566482 |
| 4 | Perfis de Servidor | …/articles/1500000468482 |
| 5 | Faixas do Servidor | …/articles/360030866732 |
| 6 | Mensagens de novos membros | …/articles/360031827852 |
| 7 | Apelidos de Servidor | …/articles/360021298111 |
| 8 | FAQ Canal de Anúncios | …/articles/360031837952 |
| 9 | Webhooks | …/articles/228383668 |
| 10 | FAQ canais de fórum | …/articles/4403128090263 |
| 11 | Eventos Agendados | …/articles/14449038658967 |
| 12 | FAQ dos tópicos | …/articles/4403205878423 |
| 13 | FAQ das enquetes | …/articles/22163184112407 |
| 14 | FAQ da Atividade recente de membros | …/articles/22045487931799 |
| 15 | Perguntas frequentes de canais com spoiler | …/articles/40248967926167 |
| 16 | Solicitação de membros para servidor | …/articles/29729107418519 |
| 17 | Diferenciando Tipos de Servidores | …/articles/14078261239831 |
| 18 | FAQ da Exibição de Regras | …/articles/1500000466882 |
| 19 | Modelos do servidor | …/articles/360041033511 |
| 20 | Início do Servidor - Beta | …/articles/6156116949911 |
| 21 | Sincronização de Colapso | …/articles/1500006623222 |
| 22 | Pastas de Servidor 101 | …/articles/360030853132 |
| 23 | FAQ de acompanhamento de canal | …/articles/360028384531 |
| 24 | Como configurar um servidor privado? | …/articles/206143407 |
| 25 | Central do Servidor | …/articles/44666406599831 |
| 26 | Como criar um servidor? | …/articles/204849977 |
| 27 | Troca rápida | …/articles/115000070311 |
| 28 | Como ocultar canais silenciados? | …/articles/213599277 |

### 1.2 Seção 2 — Cargos, permissões e moderação (25 artigos)

| # | Artigo | URL |
|---|---|---|
| 29 | Solicitando uma transferência de propriedade de servidor | …/articles/26286635870359 |
| 30 | Alertas de Atividade + Ações de Segurança | …/articles/17439993574167 |
| 31 | Página de Membros | …/articles/15946797617431 |
| 32 | Command Permissions Lockout | …/articles/10952702911639 |
| 33 | Introdução à configurações de permissões de canal | …/articles/10543994968087 |
| 34 | Conexões e cargos vinculados: administradores | …/articles/10388356626711 |
| 35 | Cargos e permissões do Discord | …/articles/214836687 |
| 36 | Guia da permissão Ver servidor como um cargo | …/articles/360055709773 |
| 37 | Permissões e Supressão de Menção de Cargo | …/articles/360039176412 |
| 38 | FAQ do Modo Lento | …/articles/360016150952 |
| 39 | Configurando Prioridade de Fala | …/articles/360011876531 |
| 40 | Propriedade do Servidor - A Coroa | …/articles/360000516572 |
| 41 | Introdução às Categorias de canal | …/articles/115001580171 |
| 42 | Como transferir posse do servidor Discord | …/articles/216273938 |
| 43 | Níveis de verificação | …/articles/216679607 |
| 44 | Configuração Avançada do Servidor da Comunidade | …/articles/213530048 |
| 45 | Como excluir um servidor? | …/articles/213595197 |
| 46 | Como configurar um canal de anúncios para Cargos Exclusivos? | …/articles/205369668 |
| 47 | Como Remover Membros Inativos | …/articles/213507137 |
| 48 | Como configuro um canal exclusivo para um cargo? | …/articles/206143877 |
| 49 | Como a hierarquia de permissões é estruturada? | …/articles/206141927 |
| 50 | Como eu excluo um canal? | …/articles/206343258 |
| 51 | FAQ sobre configuração de permissões | …/articles/206029707 |
| 52 | FAQ de Castigo | …/articles/4413305239191 |
| 53 | FAQ de moderação de Tópicos | …/articles/4404809613847 |

### 1.3 Seção 3 — Integrações (8 artigos)

| # | Artigo | URL |
|---|---|---|
| 54 | Linked Channels FAQ | …/articles/29216887858967 |
| 55 | Benefício personalizável da assinatura do TikTok LIVE: Perguntas Frequentes sobre cargos do Discord | …/articles/12084083247639 |
| 56 | Página de Integrações de Servidor | …/articles/360045093012 |
| 57 | Perguntas frequentes sobre o Spotify | …/articles/360000434772 |
| 58 | Ouvindo música juntos pelo Spotify | …/articles/115003966072 |
| 59 | Pausa automática do Spotify | …/articles/115002872212 |
| 60 | Como conectar seu canal do YouTube ao Discord | …/articles/215162978 |
| 61 | Perguntas frequentes de Integração do Twitch | …/articles/212112068 |

### 1.4 Seção 4 — Comunidades e descoberta (25 artigos)

| # | Artigo | URL |
|---|---|---|
| 62 | Conteúdo encontrável na web | …/articles/44302319454359 |
| 63 | Presença na web do Servidor do Descobrir | …/articles/44049845164823 |
| 64 | Perfil do servidor | …/articles/30715364399511 |
| 65 | FAQ das guildas | …/articles/23187611406999 |
| 66 | Loja de Servidores para Membros | …/articles/17633135983383 |
| 67 | FAQ da Integração da Comunidade | …/articles/11074987197975 |
| 68 | Exemplos de Integração da Comunidade | …/articles/10394859532823 |
| 69 | Discord Admin FAQ | …/articles/5309276245271 |
| 70 | Diretrizes da Descoberta | …/articles/4409308485271 |
| 71 | FAQ dos canais de palco | …/articles/1500005513722 |
| 72 | Comunidades de League of Legends no Discord! | …/articles/360057027314 |
| 73 | Partnered vs Verified Servers | …/articles/360047236171 |
| 74 | Ativando seu Servidor da Comunidade | …/articles/360047132851 |
| 75 | Tela de Boas-vindas para Servidores de Comunidade | …/articles/360043913591 |
| 76 | Diretrizes de Servidor da Comunidade | …/articles/360035969312 |
| 77 | Ativando o Descobrir Servidores | …/articles/360030843331 |
| 78 | Descoberta de Servidores | …/articles/360023968311 |
| 79 | Perguntas frequentes do Programa de Servidor Verificado do Discord | …/articles/360001107231 |
| 80 | Análise das Casas HypeSquad | …/articles/360007553672 |
| 81 | Canal de Atualizações de Servidor Público | …/articles/360039181052 |
| 82 | FAQ Análises do Servidor | …/articles/360032807371 |
| 83 | FAQ sobre Testes de Assinaturas Premium | …/articles/5278912413335 |
| 84 | Páginas do servidor do Discord | …/articles/4673515000983 |
| 85 | Assinaturas de servidor para membros | …/articles/4415163187607 |
| 86 | FAQ das Centrais de Estudantes do Discord | …/articles/4406046651927 |

### 1.5 Seção 5 — Convites (6 artigos)

| # | Artigo | URL |
|---|---|---|
| 87 | Perguntas frequentes sobre pausa de convites | …/articles/8458903738647 |
| 88 | Links de convite inválidos | …/articles/360001556852 |
| 89 | Link de convite personalizado | …/articles/115001542132 |
| 90 | [iOS] Como eu crio um link de convite no meu dispositivo iOS? | …/articles/209004908 |
| 91 | Fundamentos dos Convites | …/articles/208866998 |
| 92 | Como convidar amigos para o meu servidor? | …/articles/204155938 |

### 1.6 Extra — fora da categoria (1 artigo)

| # | Artigo | URL |
|---|---|---|
| 93 | Nameplates — FAQ | https://support.discord.com/hc/en-us/articles/30408457944215-Nameplates-FAQ |

**Total: 93 documentos lidos** (92 da categoria + 1 extra).

---

## 2. Já decidido para a 1.0.16 — fora deste plano (não duplicar)

Decidido pelo Allef em 2026-12-08 15:14–15:19. Estes itens **não são replanejados
aqui**; aparecem apenas como referência e dependência.

| Item decidido | Artigos-base | Observação para este plano |
|---|---|---|
| Layout exatamente como o print do Discord (servidor "Buteco Kudorista"): rail de servidores, canais de voz no topo da sidebar, painel "Voz conectada", lista de membros com seção **Atividade**, faixa de mensagens não lidas com "Marcar como lida", prévia de links no chat | — (print enviado pelo Allef) | A prévia de links tem a ação `linkPreview` no servidor; verificar na implementação se já renderiza no chat. |
| Sistema de chat igual ao do Discord | — | Threads, voz, enquetes etc. são 1.1.0; ver seção 9. |
| Transmissão de tela igual ao Go Live do Discord | — | SFU LiveKit já ligado; resto é paridade de UX. |
| Cargos e permissões exatamente como o artigo oficial | Art. 35 (214836687) | Cor do cargo mais alto no nome, hierarquia de cima para baixo, Administrador concede tudo e ignora restrições de canal, gerenciar cargos só abaixo do próprio cargo mais alto, novos cargos acima do @everyone, **permissões por canal**, duplicar canal, canal privado por cargo. |
| Alertas de Atividade e Ações de Segurança | Art. 30 (17439993574167) | Banner no topo com atividade incomum, mensagem do AutoMod no canal de alerta, pausar convites e pausar DMs entre não-amigos por tempo definido, marcar como resolvido. Visível para quem tem Administrador, Expulsar, Banir ou Gerenciar Servidor. |
| Command Permissions Lockout | Art. 32 (10952702911639) | Permissões por comando de app/bot como exceção às gerais; dono/admin nunca se trancam; para restringir um comando, primeiro libera explicitamente o próprio cargo e depois nega o @everyone. Depende da plataforma de dev (bots/apps) que já existe. |
| **"Impulsos de servidor" (boosts) NÃO existe no FinFo** | — | Fora do escopo salvo se o Allef pedir. Tudo que depende de boost está na seção 8. |

---

## 3. Estado atual do FinFo (verificado no código em 2026-12-08)

Resumo do que já existe e onde está, para cada item do plano não precisar
re-descobrir. Referências: `server/src/actions.ts` (~7.300 linhas),
`server/src/schema.ts` (~650 linhas), `client/src/App.tsx` (~16.500 linhas).

### 3.1 O que já existe

- **Cargos (1.0.9+):** tabelas `roles` / `member_roles` (`schema.ts` 109–130):
  nome, cor hex livre, `position` (menor = mais alto), `hoist`, `permissions` em JSON.
  Permissões atuais (`actions.ts` ~1797–1813, `ROLE_PERMISSIONS`): `administrator`,
  `createInvite`, `manageRoles`, `manageChannels`, `kick`, `moveMembers`,
  `manageGroup`, `editTags`. Ações: `createRole`, `updateRole`, `deleteRole`,
  `reorderRoles`, `setRolePermissions`, `assignRole`. UI: `RoleManager` e submenu
  de cargos no menu do membro. Cor do cargo mais alto no nome; lista de membros
  agrupada por cargo com hoist.
- **Administrador (1.0.14, em andamento):** concede todas as permissões e ignora
  restrições de canal (quando existirem — o próprio código diz que as permissões
  por canal só chegam na 1.0.16). Gerenciar/atribuir cargos só abaixo do próprio
  cargo mais alto (1.0.14).
- **Configurações do Servidor estilo Discord (1.0.14, em andamento):** modal com
  sidebar e abas em `App.tsx` (~11424): **Visão geral** (nome e ícone do grupo),
  **Convites**, **Cargos**, **Tags** (legado), e para admin: **Transferir admin**,
  **Denúncias**, **Excluir grupo**. Imagem do grupo até 5 MB (1.0.14).
- **Convites estilo Discord (1.0.9):** tabela `groupInvites` — vários convites
  ativos, expiração (30 min–nunca), limite de usos, contador, membro temporário
  (expulso ao desconectar da voz se não ganhar cargo), lista/revogação/regeneração,
  link legado FNF. Deep link `finfo://invite/<code>` com correção em 1.0.14.
- **Categorias de sala:** tabela `roomCategories` (migração 0019) e `rooms.categoryId`;
  ações `createCategory`, `renameCategory`, `deleteCategory`, `setRoomCategory`;
  UI de categorias existe no `App.tsx`. **Falta:** permissões por categoria e
  sincronização com os canais (ver item P0-7).
- **Eventos agendados:** tabelas `groupEvents` / `eventRsvps`; ações `createEvent`,
  `deleteEvent`, `rsvpEvent`, `listGroupActivities`; seção "📅 Eventos" na sidebar
  (1.0.12). Básico; falta polimento (ver item P1-6).
- **Pastas de servidores:** tabelas `groupFolders` / `groupFolderItems`; ações
  `createGroupFolder`, `renameGroupFolder`, `deleteGroupFolder`, `moveGroupToFolder`;
  UI existe. **Falta conferir:** cor da pasta, marcar pasta como lida (ver P1-9).
- **Perfis por servidor:** tabela `memberProfiles`; ações `setMyServerProfile`,
  `setServerNickname` — apelido, avatar e banner por grupo (1.0.9).
- **Notificações e silenciamento:** `userGroupSettings` / `userRoomSettings`;
  ações `setGroupMute`, `setGroupNotifications`, `setRoomMuted`,
  `setHideMutedChannels`, `markGroupRead`, `markRoomRead`.
- **Denúncias:** tabela `serverReports`; ações `reportServer`, `listServerReports`,
  `resolveServerReport`; aba "Denúncias" nas Configurações do Servidor.
- **Transferência de posse:** ação `transferAdmin` + aba "Transferir admin".
  Sem MFA (o FinFo não tem 2FA — ver seção 8).
- **Excluir grupo:** `deleteGroup`, só admin. **Excluir sala:** `deleteRoom`
  (admin ou quem tem `manageChannels`).
- **Plataforma de dev (bots/apps):** `devApps`, `botMemberships`, `devAppCommands`,
  `devInteractions`, `devAppActivities`; ações `createDevApp`, `runAppCommand`,
  `listGroupCommands`, `listBotGroups` etc. Base pronta para o Command Permissions
  Lockout.
- **Outros:** `linkPreview` (prévia de links — verificar renderização no chat);
  fixar mensagens (`togglePin`, `listPinned`); busca (`searchMessages`); chamadas
  de DM (`startCall`, `respondCall`, `endCall`); threads de DM (`listPvThreads`);
  amizades/apelidos/notas/bloqueios (`friendships`, `friendNicknames`, `userNotes`,
  `userBlocks`); presença (`setMyPresence`); mover/desconectar da voz
  (`moveVoiceUser`); poderes (171 itens), Nameglow, banners animados (85),
  Loja, Coins (compras pausadas, `COINS_PAUSED = true`), Turbo (aprovado,
  bloqueado para todos exceto o Allef).

### 3.2 O que NÃO existe (confirmado por busca no código)

- Registro de auditoria, AutoMod, castigo (timeout), expulsar/banir membro
  (a permissão `kick` existe mas está marcada como **"reservado, sem action
  ainda"** — `actions.ts` ~1797; não há ação de kick nem de ban, nem tabela de
  banidos), slowmode, permissões por canal (adiadas explicitamente para a 1.0.16),
  duplicar canal, tipos de canal (fórum, anúncio, palco — `rooms` só tem nome,
  `restricted`, `sort`, `categoryId`), tópicos de canal, enquetes, emojis/stickers
  personalizados do servidor, soundboard, webhooks, regras de servidor (screening),
  níveis de verificação, onboarding, tela de boas-vindas, perfil do servidor
  (descrição/tags/jogos/faixa — `groups` só tem nome, ícone, `inviteCode`,
  `isSupreme`, `createdBy`), análises do servidor, prune de inativos, página de
  membros (visão de moderação), "ver servidor como um cargo", cargos vinculados,
  menção de cargo/supressão, modelos de servidor, troca rápida (Ctrl+K),
  nameplates, pausa de convites, convite personalizado, canais com spoiler.
  Busca em `App.tsx` retornou **0 ocorrências** para: `AuditLog`, `AutoMod`,
  `SlowMode`, `Forum`, `Announcement`, `Sticker`, `Soundboard`, `Webhook`,
  `KickMember`, `BanMember`, `Prune`, `MemberList`, `Onboarding`, `RulesScreen`,
  `WelcomeScreen`, `ServerInsights`, `Nameplate`, `SpoilerChannel`,
  `QuickSwitch`. "Timeout" só aparece como `setTimeout`; "Thread" só como
  threads de DM; "Poll" só como polling de heartbeat.

---

## 4. P0 — essencial para parecer o Discord (fazer na 1.0.16)

### P0-1. Motor de permissões por canal + algoritmo de hierarquia
*(Detalhamento da parte já decidida — "permissões por canal" do artigo de cargos.
Não é escopo novo; é a especificação de como implementar.)*

- **O Discord faz (arts. 33, 49, 51):** cada canal tem sobrescritas por cargo e por
  membro, em 3 estados: **X negar**, **/ herdar** (padrão do servidor), **✓ permitir**.
  A resolução segue esta ordem exata: permissões do servidor → negar @everyone no
  canal → permitir @everyone no canal → negar todos os cargos do membro (agregado)
  → permitir todos os cargos do membro (agregado) → negar membro específico →
  permitir membro específico. Permissões de canal substituem as de servidor.
  Permissões de canal de texto (art. 33): Visualizar canal, Gerenciar permissões,
  Gerenciar Webhooks, Criar convite, Enviar mensagens, Enviar mensagens em tópicos,
  Criar tópicos públicos/privados, Incorporar links, Anexar arquivos, Adicionar
  reações, Usar emojis externos, Usar adesivos externos, Menção @everyone/@here/
  cargos, Gerenciar mensagens, Gerenciar tópicos, Ler histórico, TTS, Usar comandos
  de aplicativos. Voz: Conectar, Falar, Vídeo, Atividade de voz (vs só PTT),
  Prioridade de fala, Silenciar/desconectar/mover membros.
- **Status no FinFo:** ❌ Não tem. O código (`actions.ts` ~1805) diz explicitamente
  que as permissões por canal só chegam na 1.0.16. `rooms` não tem sobrescritas.
- **Implementar:** tabela `room_overrides` (`room_id`, `target_type` cargo|membro,
  `target_id`, `allow`/`deny` como bitmask ou JSON); função central
  `resolveChannelPermissions(userId, roomId)` usada por **toda** checagem de
  acesso/envio/voz; UI de permissões no modal de edição do canal (engrenagem ao
  lado do canal) com os 3 estados por cargo/membro; Administrador ignora tudo
  (já decidido). Mapear as 8 permissões atuais do FinFo para o modelo de canal e
  acrescentar as que faltam (ex.: `sendMessages`, `viewChannel`, `attachFiles`,
  `addReactions`, `readHistory`, `connect`, `speak`, `video`).
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`
  (novo `setRoomOverrides`, `getRoomOverrides`; reescrever as checagens de
  `sendMessage`, `voiceJoin`, listagem de salas), `drizzle/` (migração nova),
  `client/src/App.tsx` (modal de edição de canal).

### P0-2. Registro de auditoria
- **O Discord faz (arts. 1, 52):** log imutável de ações de moderação e
  administração (quem fez, o quê, quando, motivo): banir/expulsar, castigo,
  apagar mensagem, mudar cargo, mudar permissões, criar/apagar canal, etc.
  Visível em Configurações do Servidor > Registro de Auditoria. O motivo do
  castigo vai para o registro.
- **Status no FinFo:** ❌ Não tem (nenhuma tabela/ação; busca por `AuditLog` = 0).
- **Implementar:** tabela `audit_log` (`group_id`, `actor_id`, `action`,
  `target_id`, `reason`, `details` JSON, `created_at`); escrever uma linha em
  **toda** ação de moderação/administração (kick, ban, timeout, delete message,
  role changes, channel changes, invite revoke, transfer); aba "Registro de
  Auditoria" nas Configurações do Servidor com filtro por ação/ator e paginação.
  Também é pré-requisito dos Alertas de Atividade (já decididos).
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`
  (helper `logAudit()` chamado por todas as actions de moderação + `listAuditLog`),
  `drizzle/`, `client/src/App.tsx` (aba nova).
- **Sobreposição 1.1.0:** o registro de auditoria também está no escopo aprovado
  da 1.1.0. Recomendação: **fazer na 1.0.16** (a aba precisa existir para a tela
  de configurações parecer o Discord) e riscar da 1.1.0.

### P0-3. Expulsar e banir membros (kick / ban)
- **O Discord faz (arts. 31, 47, 52):** expulsar (sai, pode voltar por convite) e
  banir (não pode voltar; ban por IP no Discord; lista de banidos com desbanir).
  Permissões `Expulsar membros` e `Banir membros`. Banimento em massa na Página
  de Membros exige Gerenciar Servidor + Banir e confirmação com 2FA/senha.
- **Status no FinFo:** 🟡 Parcial — a permissão `kick` existe no modelo, mas está
  marcada como **"reservado, sem action ainda"** (`actions.ts` ~1797). Não há ação
  de expulsar, nem de banir, nem tabela de banidos. Existe `leaveGroup`
  (sair por conta própria) e `moveVoiceUser` (desconectar da voz).
- **Implementar:** ações `kickMember` (permissão `kick`, só abaixo do próprio cargo
  mais alto, nunca o dono e nunca acima de si) e `banMember`/`unbanMember` (permissão
  nova `ban` — acrescentar ao `ROLE_PERMISSIONS`); tabela `group_bans`
  (`group_id`, `user_id`, `reason`, `banned_by`, `created_at`); banido não entra
  por convite (checar em `joinByInvite`); lista de banidos na aba de moderação;
  tudo com linha no registro de auditoria (P0-2) e motivo obrigatório. Sem 2FA no
  FinFo (ver seção 8): a confirmação do ban em massa usa digitar o nome do grupo
  ou senha da conta — decidir na implementação.
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`,
  `drizzle/`, `client/src/App.tsx` (menu do membro, Página de Membros, lista de
  banidos).

### P0-4. Castigo (timeout)
- **O Discord faz (art. 52):** o castigado não pode enviar mensagens, reagir,
  entrar em voz/vídeo; continua lendo tudo; pode reagir a reações já existentes,
  mas não adicionar novas. Permissão `Castigar membros`. Durações: 60 s, 5 min,
  10 min, 1 h, 1 dia, 1 semana. Motivo vai para o Registro de Auditoria. Mods veem
  um ícone após o timestamp. Removível a qualquer hora. Lista de castigados na
  Página de Membros. O AutoMod pode castigar.
- **Status no FinFo:** ❌ Não tem.
- **Implementar:** campo `timeout_until` em `members` (ou tabela `member_timeouts`);
  checar em `sendMessage`, reações, `voiceJoin` e envio de voz; menu do membro
  "Castigar…" com seletor de duração + motivo; selo/ícone no membro castigado
  (visível para mods); expiração automática (checar `timeout_until < now` a cada
  leitura, sem job separado); integração com AutoMod (P0-5).
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`
  (`timeoutMember`, `removeTimeout`), `drizzle/`, `client/src/App.tsx`.

### P0-5. AutoMod básico
- **O Discord faz (arts. 19, 30, 52):** filtros automáticos configuráveis em
  Configurações do Servidor > AutoMod: palavras proibidas, spam, links, etc.
  Ações por regra: bloquear a mensagem, alertar no canal de alerta, castigar o
  membro. Mensagem do AutoMod no canal de alerta (parte dos Alertas de Atividade,
  já decididos).
- **Status no FinFo:** ❌ Não tem.
- **Implementar (1.0.16 — versão básica):** tabela `automod_rules` (`group_id`,
  `name`, `type`: palavras/spam/link, `pattern` lista, `action`: block|warn|timeout,
  `timeout_duration`, `enabled`); checagem em `sendMessage` antes de gravar;
  mensagem bloqueada → resposta efêmera ao autor + (se configurado) post do
  AutoMod no canal de alerta + linha no registro de auditoria; aba "AutoMod" nas
  Configurações do Servidor. Filtros avançados (ML, listas do Discord) ficam fora.
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`,
  `drizzle/`, `client/src/App.tsx`.
- **Sobreposição 1.1.0:** AutoMod também está na 1.1.0. Recomendação: **fazer o
  básico na 1.0.16** (filtros + bloqueio + alerta) e deixar para a 1.1.0 só
  expansões (ex.: mais tipos de filtro).

### P0-6. Página de Membros (visão de moderação)
- **O Discord faz (art. 31):** página em Configurações do Servidor > Membros (só
  desktop): data de entrada, idade da conta, método de ingresso (qual convite),
  cargos, mensagens enviadas, aceite de regras, Sinais (DM incomum, conta
  incomum, castigo, quarentena), verificação. Adicionar cargos, busca, ordenação
  (membro desde / entrou no Discord), filtros (período, método de ingresso),
  banir vários de uma vez. Visualização de Mod (experimento): comportamento e
  histórico de mensagens do membro. Acesso: dono/admin ou quem tem gerenciar
  servidor/cargos/apelidos, banir, castigar, expulsar.
- **Status no FinFo:** ❌ Não tem. Existe a lista de membros na sidebar (com
  cargos e atividade) e a aba "Denúncias", mas nenhuma página de gestão.
- **Implementar:** aba "Membros" nas Configurações do Servidor com tabela
  (entrada, conta criada em, convite usado, cargos, nº de mensagens, aceite de
  regras quando P0-8 existir); busca + ordenação + filtros; ações por linha
  (cargos, castigo, expulsar, banir); ban em massa com confirmação; "Sinais"
  versão FinFo: castigo ativo, denúncias recebidas, conta nova. A Visualização de
  Mod completa (histórico de mensagens do membro) pode ser P1.
- **Arquivos prováveis:** `server/src/actions.ts` (`listMembersAdmin` com
  agregados), `client/src/App.tsx` (aba nova).

### P0-7. Categorias de canal com permissões sincronizadas
- **O Discord faz (arts. 41, 51):** categorias agrupam canais; a categoria tem as
  próprias permissões; canais **sincronizados** herdam as permissões da categoria
  e são atualizados automaticamente quando ela muda; canais **não sincronizados**
  divergem e mostram o aviso, com botão "Sincronizar agora". Tirar "Ver canais"
  da categoria esconde os canais em vez de mostrar bloqueado. Silenciar/recolher
  a categoria muda notificações e não lidos.
- **Status no FinFo:** 🟡 Parcial — `roomCategories` + `rooms.categoryId` e as
  ações de criar/renomear/apagar/atribuir existem (migração 0019, 1.0.14 em
  andamento). **Faltam:** permissões por categoria, estado sincronizado/não
  sincronizado e o botão de sincronizar.
- **Implementar:** reutilizar o motor de P0-1 para categorias (`category_overrides`
  ou o mesmo `room_overrides` com `target_type = category`); campo
  `permissions_synced` em `rooms`; ao mudar a permissão da categoria, propagar
  para os canais sincronizados; ao editar a permissão de um canal, marcá-lo como
  não sincronizado; botão "Sincronizar agora" no modal do canal; colapso da
  categoria persistido (ver P1-17 para sincronizar entre clientes).
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`,
  `drizzle/`, `client/src/App.tsx`.

### P0-8. Exibição de Regras + canal de regras
- **O Discord faz (art. 18):** novos membros precisam ler e concordar
  explicitamente com as regras antes de poder falar, reagir ou enviar DM a outros
  membros. Até 16 regras (exemplos prontos ou personalizadas). Configuração em
  Configurações do Servidor > Configuração de Segurança. Verificação manual de um
  membro ignora o requisito. Membros pendentes não falam.
- **Status no FinFo:** ❌ Não tem. Não há canal de regras nem gate de entrada
  (o gate que existe é o de consentimento LGPD, que é outra coisa).
- **Implementar:** tabela `server_rules` (`group_id`, `position`, `text`);
  campo `rules_channel_id` no grupo; flag `rules_accepted` em `members`; barra
  inferior para novos membros ("conclua mais algumas etapas antes de poder falar")
  com a tela de aceite; bloquear `sendMessage`, reações e DMs no grupo até o
  aceite; "verificação manual" (admin marca o membro como verificado); aba
  "Configuração de Segurança" nas Configurações do Servidor reunindo regras,
  nível de verificação (P0-9) e AutoMod (P0-5).
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`
  (`setServerRules`, `acceptServerRules`, `verifyMember`), `drizzle/`,
  `client/src/App.tsx`.

### P0-9. Níveis de verificação (adaptados ao FinFo)
- **O Discord faz (art. 43):** 5 níveis que travam o envio de mensagens (e a
  entrada em voz) até o membro cumprir requisitos: **Nenhum** (nada), **Baixo**
  (e-mail verificado), **Médio** (e-mail verificado há +5 min), **Alto** (e-mail
  verificado + conta com +5 min + membro há +10 min), **Mais alto** (tudo + telefone
  verificado; telefone substitui todos os outros requisitos). Vale para o servidor
  inteiro; admins/mods ignoram. Em Configurações do Servidor > Configurações de
  Segurança.
- **Status no FinFo:** ❌ Não tem. O FinFo tem validação 18+ no cadastro (LGPD) e
  login por Google (e-mail verificado pelo Google) ou usuário/senha (e-mail não
  verificado hoje).
- **Implementar (adaptado):** campo `verification_level` no grupo (0–3, sem o
  nível de telefone — o FinFo não tem verificação por telefone; documentar a
  adaptação): 0 Nenhum; 1 e-mail verificado (conta Google, ou e-mail confirmado
  quando existir confirmação por e-mail); 2 conta criada há +5 min; 3 membro do
  grupo há +10 min. Checar em `sendMessage` e `voiceJoin`; admins/mods ignoram.
  Se um dia o FinFo tiver verificação por telefone, o nível 4 volta a ser o
  "Mais alto" do Discord.
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`
  (`setVerificationLevel`), `client/src/App.tsx` (aba Configuração de Segurança).

### P0-10. Slowmode (Modo Lento)
- **O Discord faz (art. 38):** cooldown por canal e por usuário (5 s, 10 s, 15 s,
  30 s, 1 min, 2 min, 5 min, 10 min, 15 min, 30 min, 1 h, 2 h, 6 h, desligado).
  O membro vê que o modo lento está ativo e por quanto tempo. Permissão
  **"Ignorar o Modo Lento"** por cargo (consolidada; os bypasses antigos via
  Gerenciar Mensagens/Canal/Tópicos valiam até 23/02/2026). Também existe slowmode
  por tópico (art. 53).
- **Status no FinFo:** ❌ Não tem.
- **Implementar:** campo `slowmode_seconds` em `rooms`; checar em `sendMessage`
  (última mensagem do usuário no canal + cooldown; erro com o tempo restante);
  permissão `bypassSlowmode` em `ROLE_PERMISSIONS`; seletor no modal de edição
  do canal; indicador no input do chat ("Modo lento ativo — espere Xs").
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`,
  `drizzle/`, `client/src/App.tsx`.
- **Sobreposição 1.1.0:** slowmode também está na 1.1.0. Recomendação: **fazer na
  1.0.16** (é pequeno e pertence às configurações do canal).

### P0-11. Ver servidor como um cargo
- **O Discord faz (art. 36):** pré-visualizar o servidor como um cargo (só dono
  e admin): quais canais/categorias o cargo vê, quais canais de voz, quais
  opções de gestão. Barra de controle no topo com "Selecionar cargos" (vários
  cargos combinados) e "Desativar" para voltar. Não reflete restrições de voz
  (supressão, prioridade).
- **Status no FinFo:** ❌ Não tem.
- **Implementar:** modo de visualização no cliente: ao ativar, recalcular a
  lista de canais/membros/opções como se o usuário só tivesse os cargos
  escolhidos (reutilizar `resolveChannelPermissions` de P0-1 com um conjunto de
  cargos simulado); barra no topo "Vendo como: <cargos> — Desativar"; disponível
  na aba Cargos (menu ⋯ ao lado do cargo) e nas Configurações do Servidor.
- **Arquivos prováveis:** `client/src/App.tsx` (estado de preview + filtragem da
  sidebar), `server/src/actions.ts` (nada no servidor — é só visualização).

### P0-12. Troca rápida (Ctrl+K)
- **O Discord faz (art. 27):** `Ctrl+K` abre um seletor para pular para qualquer
  servidor (`*`), DM (`@`), canal de texto (`#`) ou canal de voz (`!`); `Enter`
  volta ao canal anterior.
- **Status no FinFo:** ❌ Não tem.
- **Implementar:** modal de busca rápida com os 4 prefixos + busca textual;
  atalho global `Ctrl+K` (e `Ctrl+K` de novo fecha); navegação por teclado.
- **Arquivos prováveis:** `client/src/App.tsx`.

### P0-13. Perfil do servidor (descrição, tags, faixa)
- **O Discord faz (art. 64):** cartão de perfil do servidor: nome, ícone, faixa
  (blocos de cor), características/tags (com emoji, ajudam na descoberta),
  descrição, jogos jogados, perfil privado (ligado por padrão; fica público com
  Descobrir/widget/canal de anúncios).
- **Status no FinFo:** 🟡 Parcial — o grupo tem nome e ícone. Não tem descrição,
  tags, faixa/banner nem jogos.
- **Implementar:** campos `description`, `banner_color` (ou `banner_image` —
  reaproveitar o upload de imagem do grupo, limite 5 MB da 1.0.14),
  `features` (tags em JSON) em `groups`; edição na aba Visão geral; exibição no
  topo do grupo / no cartão ao clicar no nome do grupo. "Jogos jogados" fica
  para P1 (depende de detecção de jogos, que o FinFo não tem). "Perfil privado"
  não se aplica (grupos do FinFo já são privados por decisão de produto).
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`
  (`updateGroup` — estender), `drizzle/`, `client/src/App.tsx`.

### P0-14. Nameplates
- **O Discord faz (art. 93, FAQ en-us):** desenhos decorativos que personalizam
  como o **nome de exibição** aparece em DMs, grupos, servidores, lista de membros
  e barra de configurações. Comprados na **Loja**, aplicados em Configurações do
  Usuário > Perfis > Nameplate. **Todos veem.** Assinante Nitro tem desconto. Não
  dá para desativar — só reduzir a animação com "Enable Reduced Motion".
- **Status no FinFo:** ❌ Não tem como "nameplate", mas o FinFo já tem os três
  vizinhos: **Nameglow** (efeito `(glow)` no nome, com cor livre), **powers** que
  empilham efeitos no nick (171 itens, ex.: `(six#hat)`), e **banners animados**
  de perfil (85 GIFs, grátis para todos a partir da 1.0.14). A Loja existe
  (Loja de Powers + Loja de Banners).
- **Implementar (versão FinFo):** novo tipo de item de loja — **Nameplate**: uma
  moldura/arte ao redor do nome de exibição (ex.: filete, cantos, fundo sutil),
  desenhada em CSS/SVG (não é imagem do Discord). **Decisão do Allef
  (2026-12-08 15:44): os 85 banners animados ENTRAM no Nameplates — o catálogo
  de Nameplates usa a arte dos banners (os 85 GIFs das 17 franquias) como a
  moldura/fundo decorativo ao redor do nome, e não um catálogo separado de
  8–12 modelos.** O usuário equipa um banner como Nameplate e o nome passa a
  aparecer com aquela arte em volta; aplicação em Configurações > Meu Perfil >
  Nameplate (um por vez, como o banner); renderização do nome com a moldura no
  chat, na lista de membros, no cartão de perfil e nas DMs; respeitar a
  preferência "reduzir animação" do usuário (o FinFo já tem toggle de efeitos
  pessoais — 1.0.8). Não confundir com Nameglow: o Nameglow é brilho/cor do
  texto; o Nameplate é a moldura ao redor. Os dois empilham.
- **Arquivos prováveis:** `server/src/schema.ts` (tabela `nameplates` do catálogo
  + `owned_nameplates` por usuário, ou reaproveitar `ownedMagics` com novo tipo),
  `server/src/actions.ts` (`buyNameplate`, `equipNameplate`, `getNameplatesCatalog`),
  `client/src/App.tsx` (renderização do nome + Loja + Configurações > Perfil).
- **Decisão do Allef (2026-12-08 15:37): Nameplates GRÁTIS para todos** (não
  pagas na Loja). E (15:44): os 85 banners animados entram no Nameplates — a
  arte dos banners vira a moldura/fundo decorativo do nome.
  cosmético.
- **FEITO NO HOTFIX 1.0.15 (não duplicar na 1.0.16):** a implementação de
  Nameplates (banner equipado vira o nameplate, parado por padrão e animando
  só no hover, só quando há banner equipado — validado ao vivo: no Discord
  a maioria dos nomes NÃO tem nameplate) e a lista de membros igual à do
  Discord foram puxadas para o hotfix 1.0.15. Na 1.0.16, só o que ainda
  faltar (ex.: aplicação em DMs e no cartão completo, se o hotfix não
  cobrir) — reconferir no código antes de implementar.

### P0-15. Tipos de canal — anúncio e fórum (estrutura)
- **O Discord faz (arts. 8, 10):** **canal de anúncios** (ícone de megafone):
  só quem tem permissão posta; seguidores recebem as mensagens em seus servidores
  (art. 23 — N/A no FinFo, ver seção 8); **canal de fórum**: posts com tags
  (até 20), reações, slowmode, arquivar, ordenar; permissões "Criar posts" e
  "Gerenciar posts".
- **Status no FinFo:** ❌ Não tem. `rooms` não tem tipo.
- **Implementar na 1.0.16 (estrutura):** campo `type` em `rooms`
  (`text` | `announcement` | `forum` | `voice` | `stage` — ver P1-3 para palco);
  seletor de tipo na criação do canal; canal de anúncio = canal de texto com
  `sendMessages` negado para @everyone por padrão (reutiliza P0-1); canal de
  fórum = estrutura de posts (tabela `forum_posts` + tags) — **a UI completa de
  fórum fica para a 1.1.0** (que já prevê "canal de fórum e de anúncio"); na
  1.0.16, entregar o tipo, a criação e a restrição de envio.
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`,
  `drizzle/`, `client/src/App.tsx`.
- **Sobreposição 1.1.0:** fórum e anúncio estão na 1.1.0. Recomendação: **fazer a
  estrutura na 1.0.16** e a experiência completa (posts, tags, ordenação) na 1.1.0.

---

## 5. P1 — importante para paridade (fim da 1.0.16 ou 1.0.17)

### P1-1. Onboarding — Integração da Comunidade
- **O Discord faz (arts. 67, 68):** novos membros escolhem os próprios cargos e
  canais respondendo perguntas. Configuração em Configurações do Servidor >
  Onboarding: **Canais Padrão** (mín. 7, sendo 5 com @everyone podendo ver e
  enviar), **Perguntas de Personalização** (cada resposta atribui canais e/ou
  cargos; perguntar antes de entrar, múltiplas respostas, obrigatória). Aba
  "Canais e Cargos" acima da lista de canais para trocar depois. Canais não
  atribuídos aparecem em "Procurar Canais". Precisa Gerenciar Servidor +
  Gerenciar Cargos (ou Admin). Quem sai e volta refaz o onboarding. Boas
  práticas: máx. ~6 respostas por pergunta; não colocar regras nas perguntas
  (o aceite de regras vem depois — P0-8).
- **Status no FinFo:** ❌ Não tem.
- **Implementar:** tabelas `onboarding_questions` / `onboarding_answers`
  (`question_id`, `label`, `emoji`, `channel_ids`, `role_ids`, `ask_before_join`,
  `allow_multiple`, `required`) + `default_channels` no grupo; fluxo de entrada
  (após aceitar o convite e as regras, responder as perguntas obrigatórias);
  aba "Canais e Cargos" para trocar depois.
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`,
  `drizzle/`, `client/src/App.tsx`.

### P1-2. Webhooks + página de Integrações
- **O Discord faz (arts. 9, 56):** webhook = URL que recebe POST JSON e publica
  mensagens num canal (nome e avatar próprios). Página de Integrações reúne
  webhooks (quem adicionou, quando, canal; criar/editar/excluir, copiar URL),
  canais seguidos, Twitch/YouTube e bots/apps. Máx. 50 integrações por servidor.
  Permissão "Gerenciar Webhooks".
- **Status no FinFo:** ❌ Não tem webhooks. A plataforma de bots/apps existe
  (seção 3.1) — webhooks são o complemento "sem código" dela.
- **Implementar:** tabela `webhooks` (`group_id`, `channel_id`, `name`, `avatar`,
  `token`, `created_by`); endpoint `POST /webhooks/:id/:token` aceitando o
  formato do Discord (content, embeds, username, avatar_url); aba "Integrações"
  nas Configurações do Servidor listando webhooks + bots/apps do grupo.
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`,
  `server/src/server.ts` (rota do webhook), `drizzle/`, `client/src/App.tsx`.
- **Sobreposição 1.1.0:** webhooks também estão na 1.1.0. Recomendação: **fazer na
  1.0.16** (a aba Integrações é parte da tela de configurações) e riscar da 1.1.0.

### P1-3. Canais de palco (stage)
- **O Discord faz (art. 71):** tipo especial de canal de voz, só em servidores da
  Comunidade: papéis moderador de palco / orador / plateia (entra mutada);
  oradores no topo, plateia abaixo; levantar a mão para pedir fala; moderador
  convida para falar, move orador↔plateia, desconecta, vê pedidos, liga/desliga
  pedidos; tópico exibido no topo da lista de canais quando ao vivo; sem sons de
  entrada/saída; só áudio: oradores ilimitados, plateia até 10.000; vídeo/tela:
  1 transmissão por vez, até 5 câmeras, plateia 50 grátis (150/300 por boost —
  N/A no FinFo, seção 8). Criar precisa Gerenciar canais + Gerenciar cargos;
  moderador de palco precisa Gerenciar canais, Silenciar membros, Mover membros;
  orador precisa da permissão Vídeo para câmera/tela.
- **Status no FinFo:** ❌ Não tem (nem o tipo de canal).
- **Implementar:** tipo `stage` em `rooms` (P0-15); estado do palco
  (`stage_speakers`, `stage_hand_raises`, `stage_topic`, `stage_live`);
  UI de palco (oradores em cima, plateia embaixo, botão "Levantar a mão",
  controles do moderador). Voz do palco reaproveita o P2P/SFU existente; plateia
  recebe áudio sem enviar.
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`,
  `drizzle/`, `client/src/App.tsx`.

### P1-4. Tópicos de canal — permissões na 1.0.16, UI na 1.1.0
- **O Discord faz (arts. 12, 53):** 4 permissões (Enviar mensagens em tópicos,
  Criar tópicos públicos, Criar tópicos privados, Gerenciar tópicos); tópicos
  herdam as permissões do canal; criar a partir de mensagem ou do zero; editar
  (nome, slowmode 5 s–6 h, ocultar após inatividade 1 h/24 h/3 d/7 d);
  fechar/reabrir/excluir; trancar (só mods desarquivam); slowmode por tópico;
  até 1.000 membros por tópico. Tópicos privados exigem boost N2 no Discord —
  N/A no FinFo.
- **Status no FinFo:** ❌ Não tem tópicos de canal (só threads de DM).
- **Implementar na 1.0.16:** as 4 permissões no modelo de P0-1. **UI completa
  (criar, listar, arquivar) na 1.1.0**, que já prevê Threads.
- **Arquivos prováveis:** `server/src/actions.ts` (permissões),
  depois `server/src/schema.ts` + `client/src/App.tsx` (1.1.0).

### P1-5. Enquetes — permissão na 1.0.16, UI na 1.1.0
- **O Discord faz (art. 13):** até 10 respostas (emoji por resposta), duração
  1 h/4 h/8 h/24 h/3 d/1 sem, múltipla escolha opcional, AutoMod filtra o texto;
  permissão "Criar Enquetes" (cargo e canal); votar e remover voto; excluir =
  excluir a mensagem; sem voto anônimo.
- **Status no FinFo:** ❌ Não tem.
- **Implementar na 1.0.16:** permissão `createPolls` no modelo de P0-1.
  **UI completa na 1.1.0**, que já prevê enquetes.
- **Arquivos prováveis:** `server/src/actions.ts` (permissão),
  depois `server/src/schema.ts` + `client/src/App.tsx` (1.1.0).

### P1-6. Eventos agendados — polimento
- **O Discord faz (art. 11):** criar evento (voz, palco, externo), data/hora,
  descrição, capa; interessados, notificações; permissão "Gerenciar eventos".
- **Status no FinFo:** 🟡 Parcial — eventos existem (tabela + ações + seção na
  sidebar, 1.0.12), mas sem tipos (voz/palco/externo), capa ou notificações de
  "interessados".
- **Implementar:** campo `kind` (`voice`|`stage`|`external`), `cover_image`,
  `location`, notificação aos interessados quando o evento começa; permissão
  `manageEvents` em `ROLE_PERMISSIONS`.
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`,
  `drizzle/`, `client/src/App.tsx`.

### P1-7. Canais com spoiler
- **O Discord faz (art. 15):** canal marcado como spoiler: aviso antes de ver o
  conteúdo, opt-in por membro; vale para texto, voz, fórum e anúncio; diferente
  de restrição de idade (sem verificação de idade).
- **Status no FinFo:** ❌ Não tem.
- **Implementar:** flag `is_spoiler` em `rooms`; tela de aviso ("Este canal pode
  conter spoilers — Entrar") na primeira visita, com opt-in salvo por usuário
  (`user_room_settings`); conteúdo borrado até o opt-in.
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`,
  `client/src/App.tsx`.

### P1-8. Menção de cargo e supressão de menção
- **O Discord faz (art. 37):** permissão por cargo para mencionar cargos
  específicos (também em categoria/canal); "Permitir que alguém @mencione este
  cargo" por cargo; supressão de pings de cargo nas Configurações de Notificação
  (além de @everyone/@here).
- **Status no FinFo:** ❌ Não tem. Menções @everyone/@here/cargos existem no chat,
  sem controle.
- **Implementar:** flag `mentionable` em `roles`; permissão `mentionRoles` (quem
  pode mencionar cargos não-mencionáveis); opção de supressão em
  `userGroupSettings` (não notificar pings de cargo); checar menções em
  `sendMessage` (bloquear ou silenciar conforme a regra).
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`,
  `client/src/App.tsx`.

### P1-9. Modelos de servidor
- **O Discord faz (art. 19):** clona categorias, canais, cargos e permissões para
  criar um novo servidor; precisa Gerenciar Servidor; nome + descrição + link;
  sincronizar quando o original muda; excluir modelo; erro se > 1.000 sobrescritas
  de permissões; canais de comunidade (fórum, anúncios, palcos) não transferem;
  prévia antes de criar.
- **Status no FinFo:** ❌ Não tem.
- **Implementar:** tabela `server_templates` (`group_id`, `name`, `description`,
  `snapshot` JSON com categorias/canais/cargos/permissões, `updated_at`);
  ação `createTemplate` / `useTemplate` (cria grupo novo a partir do snapshot);
  botão "Sincronizar modelo" quando o original muda; prévia na criação.
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`,
  `drizzle/`, `client/src/App.tsx`.

### P1-10. Remover membros inativos (prune)
- **O Discord faz (art. 47):** expulsar em massa quem não entra há 7 ou 30 dias,
  opcionalmente filtrado por cargo; mostra a quantidade antes de confirmar.
  Precisa da permissão Expulsar membros.
- **Status no FinFo:** ❌ Não tem (não há nem expulsão individual — ver P0-3).
- **Implementar:** depois de P0-3; ação `pruneMembers` (`days`: 7|30, `role_ids?`)
  com contagem prévia e confirmação; usa `last_seen_at` de `members` (criar o
  campo se não existir — verificar; o heartbeat de voz já registra atividade).
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`,
  `client/src/App.tsx` (aba Membros).

### P1-11. Solicitação de membros (join requests)
- **O Discord faz (art. 16):** modos de entrada do servidor: Apenas por convite
  (padrão), **Solicitar para entrar** (formulário com perguntas personalizadas,
  aprovação por admin/Expulsar, entrevista por DM, rejeição notificada, banimento
  bloqueia nova solicitação), Descoberta (N/A no FinFo). Links especiais de quem
  tem Expulsar ignoram o processo.
- **Status no FinFo:** 🟡 Parcial — só existe "Apenas por convite".
- **Implementar:** campo `join_mode` no grupo (`invite_only` | `request`);
  tabelas `join_questions` / `join_requests` (`user_id`, `answers` JSON,
  `status`: pending|approved|rejected, `reviewed_by`); tela de aprovação para
  admin/quem tem `kick`; notificação ao solicitante; banido não pode solicitar.
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`,
  `drizzle/`, `client/src/App.tsx`.

### P1-12. Análises do Servidor (insights básicos)
- **O Discord faz (art. 82):** para servidores da Comunidade com 500+ membros;
  permissão "Ver Análises do Servidor"; Crescimento e Ativação (origem dos novos
  membros, conseguem falar, retenção), Engajamento (quem fala, canais mais
  usados), Público (de onde são, há quanto tempo no servidor), Canais de Anúncio,
  Tela de boas-vindas; privacidade por agregação (grupos com < 50 viram "Outro");
  dados com 1 dia de atraso, até 120 dias; exportar CSV.
- **Status no FinFo:** ❌ Não tem.
- **Implementar (versão FinFo, sem o limite de 500 membros):** aba "Análises" com
  gráficos simples a partir dos dados que já existem (entradas por dia, mensagens
  por canal, membros ativos, retenção de 7/30 dias); permissão
  `viewAnalytics` (ou reutilizar `manageGroup`); sem dados de localização
  (o FinFo não coleta — e não deve coletar — localização; documentar).
- **Arquivos prováveis:** `server/src/actions.ts` (`getServerAnalytics`),
  `client/src/App.tsx`.

### P1-13. Emojis personalizados do servidor
- **O Discord faz (arts. 1, 33):** emojis personalizados por servidor (upload,
  nome, uso com `:nome:`); permissão "Usar emojis externos" (Nitro no Discord);
  aparecem no seletor de emojis.
- **Status no FinFo:** 🟡 Parcial — o seletor de emojis existe (smilies + powers),
  mas não há emoji personalizado por grupo.
- **Implementar na 1.0.16:** aba "Emoji" nas Configurações do Servidor (upload,
  nome, listar, excluir; limite de tamanho/quantidade por grupo). **Uso no chat
  na 1.1.0** (que já prevê emojis personalizados). No FinFo, sem paywall de
  Nitro: emojis do próprio grupo são grátis para os membros; usar emoji de
  outro grupo pode ser um benefício do Turbo (a decidir — o Turbo já prevê
  "emojis personalizados de qualquer servidor em qualquer lugar").
- **Arquivos prováveis:** `server/src/schema.ts` (tabela `custom_emojis`),
  `server/src/actions.ts`, `drizzle/`, `client/src/App.tsx`.
- **Sobreposição 1.1.0:** emojis personalizados estão na 1.1.0. Recomendação:
  **aba de gestão na 1.0.16**, uso no chat na 1.1.0.

### P1-14. Convite personalizado (código FNF próprio)
- **O Discord faz (art. 89):** URL de convite personalizada (`discord.gg/<nome>`),
  exige Impulso de Servidor Nível 3 (N/A no FinFo); até 25 caracteres,
  minúsculas/números/hífens; exige um canal de texto visível para @everyone;
  perdido 30 dias após perder os impulsos.
- **Status no FinFo:** ❌ Não tem. Os convites são `FNF-XXXX-XX` aleatórios.
- **Implementar (versão FinFo, sem boosts):** campo `vanity_code` no grupo
  (ex.: `FNF-nego`); unicidade global; definido pelo admin em Convites;
  o link `finfo://invite/<vanity>` e a URL web passam a aceitar o código
  personalizado; validação (minúsculas, números, hífen, 3–25 caracteres).
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`,
  `client/src/App.tsx`.

### P1-15. Canal de boas-vindas + mensagens de sistema
- **O Discord faz (arts. 6, 44, 75):** canal de boas-vindas com mensagem automática
  quando alguém entra; canal de mensagens de sistema (Config. do Servidor >
  Visão geral > Canal de mensagens de sistema): entradas/saídas, boosts (N/A),
  etc. A Tela de Boas-vindas (até 5 canais recomendados com descrição) é legada —
  o Discord recomenda o Onboarding (P1-1) no lugar.
- **Status no FinFo:** ❌ Não tem. Não há mensagem automática de entrada.
- **Implementar:** campos `welcome_channel_id` e `system_channel_id` no grupo;
  mensagem de sistema "X entrou no grupo" (e "X saiu") no canal configurado;
  mensagem de boas-vindas editável. **Não** implementar a Tela de Boas-vindas
  legada — ir direto para o Onboarding (P1-1).
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`,
  `drizzle/`, `client/src/App.tsx`.

### P1-16. Pastas de servidores — polimento
- **O Discord faz (art. 22):** arrastar um servidor sobre outro cria a pasta;
  renomear, cor, até 100 servidores por pasta, selo de notificação, marcar a
  pasta como lida; remover arrastando para fora; pasta vazia é excluída.
- **Status no FinFo:** 🟡 Parcial — pastas existem (tabelas + ações + UI).
- **Implementar:** conferir e completar o que faltar: cor da pasta, "Marcar pasta
  como lida", selo de não lidos na pasta, arrastar para fora para remover.
- **Arquivos prováveis:** `client/src/App.tsx`, `server/src/actions.ts`.

### P1-17. Sincronização de colapso de categorias
- **O Discord faz (art. 21):** o estado colapsado/expandido das categorias é
  sincronizado entre os clientes (só desktop); o primeiro cliente que conecta
  envia o estado salvo, os outros baixam.
- **Status no FinFo:** 🟡 Parcial — o estado de "Canais de voz" abertos/fechados
  é salvo em `localStorage` (só neste cliente).
- **Implementar:** salvar o colapso por categoria e por usuário no servidor
  (reaproveitar `userGroupSettings` ou tabela própria); carregar no `getState`.
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`,
  `client/src/App.tsx`.

### P1-18. Central do Servidor
- **O Discord faz (art. 25):** experimento, < 1.000 membros: página com identidade
  do servidor, tabela de classificação de jogos semanal, jogos populares,
  texto+imagem, Whiteboard (desenho colaborativo); só mostra atividade que o
  membro optou por compartilhar; publicar/rascunho; precisa Administrador.
- **Status no FinFo:** ❌ Não tem.
- **Implementar (versão reduzida):** página do grupo com descrição, membros em
  destaque e jogos que a galera joga (campo livre, sem detecção automática);
  Whiteboard fica fora (muito custo para pouco uso em grupos privados).
- **Arquivos prováveis:** `client/src/App.tsx`, `server/src/actions.ts`.

### P1-19. Atividade recente de membros (rich presence)
- **O Discord faz (art. 14):** beta, só desktop: cartões de atividade na lista de
  membros (jogos, música), responder/reagir via DM, privacidade global/por
  servidor/por jogo; Perfil de jogo (página do jogo com info, capturas,
  recomendações).
- **Status no FinFo:** 🟡 Parcial — a lista de membros já mostra atividade básica
  ("Na voz — Sala Principal", 1.0.12) e a seção Atividade da lista de membros
  faz parte do layout decidido para a 1.0.16.
- **Implementar:** presença rica opcional (o usuário escolhe o que compartilha:
  jogo atual — campo livre/detectado no desktop — e música); cartão na lista de
  membros com "responder" (abre DM). Sem integração com Spotify (seção 8) e sem
  Perfil de jogo.
- **Arquivos prováveis:** `server/src/actions.ts` (`setMyPresence` — estender),
  `client/src/App.tsx`.

---

## 6. P2 — desejável / depende de outra infraestrutura

### P2-1. Cargos vinculados (linked roles)
- **O Discord faz (art. 34):** cargo concedido após verificar contas conectadas
  (ex.: conta do Twitter com +30 dias) ou apps; requisitos em Config. do Servidor
  > Cargos > Links; mesclar cargos existentes; tag ao lado do nome no chat;
  acesso a canal por cargo vinculado; precisa Administrador ou Gerenciar cargos.
- **Status no FinFo:** ❌ Não tem. O FinFo não tem "Conexões" (só login por Google).
- **Implementar:** só depois de existir alguma conexão verificável (ex.: conta
  Google verificada, idade da conta FinFo, ter Turbo). Versão mínima viável:
  cargo vinculado a "conta criada há X dias" ou "tem Turbo" — sem depender de
  plataforma externa.
- **Arquivos prováveis:** `server/src/schema.ts`, `server/src/actions.ts`,
  `client/src/App.tsx`.

### P2-2. Prioridade de fala
- **O Discord faz (art. 39):** volume maior para quem tem o privilégio; **só
  funciona com Push to Talk** (não com atividade de voz); atalho "Aperte Para
  Falar (Prioridade)"; por cargo ou por canal; indicador visual; só Windows.
- **Status no FinFo:** ❌ Não tem. O PTT está no escopo da 1.1.0.
- **Implementar:** depois do PTT (1.1.0): permissão `prioritySpeaker` por cargo/
  canal; ganho de volume no mix de voz + selo visual no falante.
- **Arquivos prováveis:** `server/src/actions.ts`, `client/src/App.tsx`.

### P2-3. Coroa do dono
- **O Discord faz (art. 40):** coroa ao lado do nome do dono; some se houver um
  cargo Admin visível (separado); dá para manter a coroa desativando "exibir
  separadamente" no cargo Admin.
- **Status no FinFo:** decisão diferente já tomada na 1.0.14: tirar "(Fundador)"
  do nome e colocar "Fundador" discretamente dentro do perfil (mesmo estilo
  camuflado do ID).
- **Implementar:** nada na 1.0.16, salvo se o Allef mudar de ideia e quiser a
  coroa visível. Registrar aqui apenas para não parecer esquecimento.

### P2-4. Loja de Servidores / Assinaturas de servidor / Testes
- **O Discord faz (arts. 66, 83, 85):** **Loja de Servidores**: produtos digitais
  de compra única (Downloadables e Cargos Premium), página "Loja Servidor" no topo
  da lista de canais, sem reembolso, experimento limitado (desktop/web, EUA).
  **Assinaturas de servidor**: assinatura mensal por níveis com preços e vantagens
  definidos pelo criador/admin, cobrança recorrente, gestão em Config. do Usuário
  > Assinaturas, iOS com taxa Apple de 30%, Android sem compra. **Testes**: acesso
  grátis aos benefícios do nível por um período, vagas limitadas por nível,
  duração definida pelo dono; ao fim sem cancelar, vira cobrança mensal.
- **Status no FinFo:** ❌ Não tem. O FinFo tem a própria Loja (powers/banners,
  com Coins) e o Turbo aprovado (depois da 1.1.0, bloqueado para todos exceto o
  Allef). Vendas reais com dinheiro (Mercado Pago Pix) estão aprovadas, não
  implementadas.
- **Implementar:** fora da 1.0.16. É decisão de monetização, não de paridade de
  configurações: primeiro o FinFo precisa da venda de Coins com dinheiro real
  (aprovada) e da definição do Turbo; só depois faz sentido discutir "assinatura
  de grupo" ou "cargo premium pago". Registrar como backlog de monetização.

### P2-5. Integrações Twitch / YouTube / Spotify / TikTok
- **O Discord faz (arts. 55, 57–61):** conectar a conta (Config. do Usuário >
  Conexões) e integrar ao servidor (Config. do Servidor > Integrações):
  **Twitch** (só parceiros/afiliados): cargos automáticos "Assinante da Twitch"
  e por nível, período de tolerância + remover/expulsar ao expirar, sync manual.
  **YouTube** (só parceiros): cargos "Membro do YouTube" e por nível, mesmo
  modelo. **Spotify**: "Escutar junto" (amigos precisam de Premium; link dinâmico
  que muda com a música) e pausa automática após 30 s de microfone em voz/tela
  (conformidade com os Termos do Spotify). **TikTok LIVE**: assinantes ganham um
  cargo no Discord; ao cancelar, remover cargo após 7 d/24 h, expulsar após
  7 d/24 h, ou nada.
- **Status no FinFo:** ❌ Não tem — e não dá para replicar sem as plataformas
  (OAuth delas, status de parceiro, e, no caso do Spotify, acordo de licenciamento).
- **Implementar:** fora da 1.0.16. Se um dia fizer sentido, a ordem seria:
  (1) aba "Conexões" nas Configurações do Usuário; (2) uma integração por vez,
  começando pela que o Allef pedir. Ver seção 8.

### P2-6. Linked Channels (canais vinculados a jogos)
- **O Discord faz (art. 54):** canal de texto vinculado diretamente a um jogo
  integrado ao Discord: mensagens do canal aparecem no jogo e vice-versa.
  Artigo em construção (rascunho) no Discord.
- **Status no FinFo:** ❌ Não tem.
- **Implementar:** fora da 1.0.16 — depende de integração com jogos específicos.
  O artigo do Discord ainda é um rascunho; revisitar quando houver um jogo
  concreto para integrar.

---

## 7. Artigos sem recurso correspondente no FinFo (só contexto)

Estes artigos são tutoriais/receitas do sistema de permissões, não recursos
novos. Não geram itens de implementação — mas confirmam o comportamento esperado
do motor de P0-1:

| Artigo | Resumo |
|---|---|
| 24. Como configurar um servidor privado? (206143407) | Receita: limpar permissões do @everyone, criar cargo, ativar permissões, atribuir cargo. Coberto por P0-1 + cargos. |
| 44. Configuração Avançada do Servidor da Comunidade (213530048) | Tutorial (ex. Orchard eSports): cargos por time, categorias privadas com permissões sincronizadas, canal de boas-vindas, canal de anúncios só leitura, permissões de voz (Conectar, Falar, Vídeo, Atividade de voz vs só PTT). Coberto por P0-1, P0-7, P0-15, P1-15. |
| 46. Como configurar um canal de anúncios para Cargos Exclusivos? (205369668) | Receita: negar @everyone "Enviar mensagens", permitir o cargo. Coberto por P0-1 + P0-15. |
| 48. Como configuro um canal exclusivo para um cargo? (206143877) | Receita: canal privado selecionando o(s) cargo(s); @everyone negado em "Ver canal" (texto some; voz aparece bloqueado). Coberto por P0-1. |
| 51. FAQ sobre configuração de permissões (206029707) | Tutorial: criar cargo → personalizar → atribuir; canal substitui servidor; sincronizado/não sincronizado. Coberto por P0-1 e P0-7. |
| 68. Exemplos de Integração da Comunidade (10394859532823) | Boas práticas de perguntas de onboarding. Referência para P1-1. |
| 72. Comunidades de League of Legends (360057027314) | Artigo promocional; o único recurso é o acompanhamento de canal (seção 8). |

---

## 8. O que NÃO dá para replicar (com o motivo honesto)

### 8.1 Decisão de produto do FinFo (grupos privados por convite)

| Recurso | Artigos | Motivo |
|---|---|---|
| Tipos de servidor: Comunidade / Descobrir (listagem pública) | 17, 74, 77, 78 | O FinFo é privado por decisão do Allef: o app começa vazio, ninguém vê grupos existentes, só se entra por convite. Não há — e não deve haver — diretório público de grupos. |
| Presença na web / Páginas do servidor / Conteúdo encontrável na web (resumos e mensagens de canais públicos indexados pelo Google) | 62, 63, 84 | Exige servidores públicos com páginas web. Contradiz a privacidade dos grupos do FinFo. |
| Descoberta de Servidores (aba Descobrir, categorias, modo observador) | 78 | Idem. (O próprio artigo do Discord diz que o experimento do Descobrir terminou.) |
| Diretrizes da Descoberta / Diretrizes de Servidor da Comunidade | 70, 76 | São políticas para servidores públicos. O FinFo já tem Política de Privacidade e Termos de Uso (LGPD, 1.0.5); se um dia houver grupos públicos, revisitar. |
| Canal de Atualizações de Servidor Público (feed oficial do Discord para admins) | 81 | É um feed do Discord. O equivalente no FinFo seria um canal de avisos do próprio FinFo aos admins de grupo — backlog, não paridade. |

### 8.2 Programas e reconhecimento da plataforma Discord

| Recurso | Artigos | Motivo |
|---|---|---|
| Parceiro / Verificado (insígnias, URL personalizada, voz 384 kbps, ícone animado, faixa, Nitro para o dono) | 73, 79 | Programas do Discord, com verificação via Steam e programa de parceria **fechado para novas inscrições**. O FinFo tem o próprio reconhecimento: o selo **SUPREMO** e o cargo de fundador. |
| HypeSquad (Casas Bravery/Brilliance/Balance, teste de 5 perguntas) | 80 | Programa de comunidade do Discord. |
| Centrais de Estudantes (acesso por e-mail da escola) | 86 | Diretório do Discord por escola. |
| Servidor de Administradores do Discord (≥ 1.000 membros, ≥ 60% retenção, ≥ 3 meses) | 69 | Comunidade oficial do Discord para admins. |
| Solicitando transferência de propriedade (ticket ao suporte do Discord; dono inativo há 30+ dias, servidor com 100+ membros) | 29 | É um processo do suporte do Discord. No FinFo a transferência voluntária já existe (`transferAdmin`); dono inativo sem sucessor é um problema de produto a decidir depois, não de paridade. |

### 8.3 Recursos descontinuados pelo próprio Discord

| Recurso | Artigos | Motivo |
|---|---|---|
| Início do Servidor (Destaques + Ativo Agora) | 20 | **Desativado pelo Discord em 22/03/2023.** Não replicar um recurso morto. |
| Guildas (servidores de até 200 membros, inscrição, tag de 4 caracteres) | 65 | **Experimento encerrado pelo Discord.** Não replicar. |

### 8.4 Dependem de boosts pagos (o FinFo não tem boosts)

| Recurso | Artigos | Motivo |
|---|---|---|
| Impulsos de servidor e tudo que eles destravam (faixas/níveis, emoji, etc.) | 5 | Decisão do Allef: "Impulsos de servidor não existe no FinFo". |
| Link de convite personalizado via boost N3 | 89 | Sem boosts, não há o gatilho do Discord. A versão FinFo sem paywall está em P1-14. |
| Tópicos privados exigindo boost N2 | 12 | Sem boosts, tópicos privados são liberados para todos (ver P1-4). |
| Plateia de palco 150/300 por boost | 71 | Sem boosts, definir um limite fixo do FinFo (sugerido: 50 com vídeo/tela, 10.000 só áudio, como o nível grátis). |
| Ícone animado do servidor / faixa por boost | 73 | Sem boosts: ícone animado pode ser um benefício do Turbo (a decidir). |

### 8.5 Dependem de plataformas terceiras

| Recurso | Artigos | Motivo |
|---|---|---|
| Integrações Twitch / YouTube (cargos automáticos de assinante) | 60, 61 | Exigem OAuth das plataformas + status de parceiro/afiliado. Ver P2-5. |
| Spotify (Escutar junto, status de música, pausa automática) | 57, 58, 59 | Exige conexão Spotify + Premium dos ouvintes; a pausa automática existe por conformidade com os Termos do Spotify. Ver P2-5. |
| Benefício de assinatura do TikTok LIVE (cargo para assinantes) | 55 | Exige a plataforma TikTok. |
| Acompanhamento de canal / seguir canal de anúncio de outro servidor | 23 | Exige federação entre servidores (o FinFo tem grupos isolados e privados; não há "outro servidor" para seguir). |
| Linked Channels (canal ligado a jogo) | 54 | Artigo em rascunho no Discord; depende de integração com jogos. Ver P2-6. |

### 8.6 Outros

| Recurso | Artigos | Motivo |
|---|---|---|
| [iOS] Criar convite no iOS | 90 | How-to de iOS. O FinFo é desktop-first por decisão do Allef. |
| Ações que no Discord exigem 2FA (ex.: ban em massa, excluir servidor, transferir posse) | 31, 42, 45 | **O FinFo não tem 2FA** — e o 2FA foi explicitamente excluído do escopo da 1.1.0. Enquanto não houver 2FA, as confirmações destrutivas usam digitar o nome do grupo e/ou a senha da conta. Se o Allef aprovar 2FA um dia, revisitar. |
| Verificação por telefone (nível "Mais alto") | 43 | O FinFo não verifica telefone. Nível adaptado em P0-9. |

---

## 9. Reconciliação com a 1.1.0 (não fazer duas vezes)

A 1.1.0 aprovada (2026-12-07) já prevê vários itens que também aparecem nesta
categoria. Regra adotada neste plano: **na 1.0.16 faz-se a parte de Configurações
do Servidor; na 1.1.0, a experiência de chat/voz**. Onde o item é pequeno e
pertence às configurações, ele foi puxado para a 1.0.16 e deve ser riscado da 1.1.0.

| Item | 1.0.16 (este plano) | 1.1.0 (não repetir) |
|---|---|---|
| Registro de auditoria | P0-2 — aba + escrita em todas as ações | Riscar da 1.1.0 |
| AutoMod | P0-5 — filtros básicos + bloqueio + alerta | Só expansões (novos tipos de filtro) |
| Slowmode | P0-10 — por canal + bypass | Riscar da 1.1.0 |
| Webhooks | P1-2 — aba Integrações + endpoint | Riscar da 1.1.0 |
| Canal de fórum / anúncio | P0-15 — tipo + criação + restrição de envio | UI completa de fórum (posts, tags, ordenação) |
| Tópicos (threads) | P1-4 — só as 4 permissões | UI completa |
| Enquetes | P1-5 — só a permissão | UI completa |
| Emojis personalizados | P1-13 — aba de gestão | Uso no chat |
| Soundboard, push-to-talk, sensibilidade do microfone, supressão de ruído | — (nada na 1.0.16) | Fica na 1.1.0 (são recursos de voz, não de configurações de servidor) |
| Chamada de vídeo | — | Fica na 1.1.0 (o vídeo via SFU já existe desde a 1.0.12) |
| 2FA | — | **Excluído da 1.1.0 pelo Allef.** Não entra em nenhuma das duas. |

---

## 10. Ordem sugerida de implementação + notas

### Ordem (dentro da 1.0.16, após o que já está decidido)

1. **P0-1 (motor de permissões por canal)** — é a fundação de quase tudo o resto
   (categorias, tipos de canal, palco, slowmode, anúncios).
2. **P0-2 (auditoria) + P0-3 (kick/ban) + P0-4 (castigo)** — o trio de moderação;
   o registro precisa existir antes das ações que escrevem nele.
3. **P0-5 (AutoMod básico)** — usa castigo e o canal de alerta (já decidido).
4. **P0-7 (categorias sincronizadas) + P0-15 (tipos de canal)** — estrutura.
5. **P0-8 (regras) + P0-9 (verificação)** — a aba "Configuração de Segurança".
6. **P0-6 (Página de Membros) + P0-11 (ver como cargo)** — ferramentas de moderação.
7. **P0-10 (slowmode) + P0-12 (Ctrl+K) + P0-13 (perfil do servidor)** — acabamento.
8. **P0-14 (Nameplates)** — item de Loja; pode ir em paralelo (não depende do motor).
9. **P1** na ordem listada, conforme o tempo da versão.

### Notas de implementação (regras permanentes do FinFo)

- **Migrações:** toda migração nova precisa de `when` maior que o maior `when` do
  journal (a 0016 foi pulada em produção por ter `when` menor), e todo arquivo
  `.sql` precisa de `--> statement-breakpoint` entre as instruções (o migrator
  só executa a 1ª sem ele). Nunca editar uma migração já aplicada.
- **Versões:** sempre 3 partes (X.Y.Z).
- **Nunca usar `secrets` em expressões `if:` de workflow do GitHub** (o arquivo
  inteiro é rejeitado — incidente da 1.0.5).
- **Upload para o GitHub sempre pelo navegador** (nunca pela API — dispara cartão
  de aprovação por arquivo). Deploy na RTCloud: publicar o ZIP primeiro e
  **depois** regravar o comando de início (o fluxo de Commit apaga o comando
  salvo); conferir o valor real recarregando a página. Ver o skill
  `~/workspace/custom-skills/finfo_rtcloud_deploy/SKILL.md` e a armadilha dos
  dois ZIPs com o mesmo nome.
- **Permissão permanente do Allef:** pode subir para o Git sem a aprovação dele.
- **Antes de implementar, reconferir o estado do código** — a 1.0.14 estava em
  andamento durante esta pesquisa (ver aviso no topo).
- **Decisões que precisam do Allef na implementação:** P1-13 (emoji de outro grupo como benefício do Turbo?); confirmação de
  ações destrutivas sem 2FA (digitar o nome do grupo e/ou senha); limite de
  plateia do palco com vídeo/tela (sugerido: 50, como o nível grátis do Discord).
  (P0-14 resolvido em 2026-12-08 15:37/15:44: Nameplates GRÁTIS para todos, com
  os 85 banners animados como a arte da moldura do nome.)

---

*Fim do plano. Pesquisa: 93 documentos lidos (92 da categoria Configurações de
Servidor + FAQ de Nameplates). Estado do FinFo verificado por leitura do código
em 2026-12-08.*
