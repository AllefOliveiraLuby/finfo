# FinFo 1.1.1 — Tags removidas, cargos validados, DM privada, chat Discord

Cópia `~/workspace/finfo-discord`. **Produção não publicada** (browser principal publica após aprovação).

## DM privada — causa do vazamento (urgente)

`pv_messages` só tinha `peer_id` (destinatário na visão de quem enviou), sem `recipient_id`. `listPvThreads` nem recebia token e listava conversas de todos; `listPv` filtrava só `peerId`, misturando remetentes diferentes para o mesmo destinatário; `sendPv` aceitava anônimo. Gateway ao vivo estava certo, mas o ring buffer de Resume não guardava `onlyUserId` e reenviava DMs a qualquer sessão retomada.

Correção (migração `0037`): coluna `recipient_id` com backfill, token obrigatório e filtro pelo par autor↔destinatário em listar/enviar, participante exigido em reagir/favoritar/lembrete/encaminhar, `DM_CREATE` só ao destinatário, Resume filtrando `onlyUserId`. Cliente: DM saiu da sidebar do grupo e da janelinha sobreposta — abre na view própria estilo Discord (home Amigos, sidebar Canais privados com busca + Mensagens diretas com ✕ fechar, perfil à direita 310px, rotas hash `#/@me`, `#/@me/{id}`, `#/{servidor}/{canal}`).

Prova: `scripts/smoke-dm-privacy.mjs` 15/15 com 3 usuários (terceiro não vê lista/histórico/gateway/resume; sem token recusado). Antes da correção eram 9 FAIL.

## Tags removidas (migração 0038)

Tags já eram cargos desde a 1.0.9; restava casca de compat + sala restrita por tag. Removidos: botão/modal/aba TagManager, actions `createTag/toggleMemberTag/deleteTag/setTagPermission`, permissão `editTags`, `canEditTags`, state `tags/tagIds/restricted/allowedTagIds`, tabelas `tags/member_tags/room_tags` e colunas `rooms.restricted`/`members.can_edit_tags`. Sidebar virou "👑 Cargos" (abre Config. do servidor → Cargos). Tag do servidor (badge Discord) mantida.

Conversão sem perda (provada em banco semeado): sala restrita vira canal privado de verdade (@everyone nega `viewChannel`, cargos permitidos permitem, merge com overrides existentes, sync de categoria desmarcado; restrita vazia continua aberta; admin ganha bypass, como no Discord). `editTags`/`canEditTags` viram `manageChannels+manageRoles` (cargo legado "Gerente de canais e cargos" logo abaixo do Admin para quem tinha a flag). Criar canal ganhou toggle "Canal privado" (nasce negando Ver canal para @everyone). Cadeado 🔒 em canal privado via novo `room.isPrivate`.

## Cargos — auditoria e correções

Motor do servidor já estava certo (ordem de overrides do Discord, hierarquia, 3 estados, sync de categoria). O que não funcionava:

1. **Tempo real**: nenhuma mudança de cargo/canal era broadcast — outros clientes só viam no polling de 30s. Agora `GUILD_ROLE_CREATE/UPDATE/DELETE`, `GUILD_MEMBER_UPDATE`, `CHANNEL_UPDATE/DELETE` no gateway + cliente invalida o estado.
2. **Editor de cargo**: salvar disparava até 5 mutations paralelas; snapshots fora de ordem "desfaziam" a edição na tela. Agora uma chamada com todos os campos.
3. **@everyone editável** (migração `0039`): "Permissões padrão" com switches agrupados igual ao Discord; base soma com cargos (OR), canal nega/permite por cima; Administrador nunca entra no @everyone. Antes era só leitura.
4. Actions legadas de tag furavam a hierarquia (sem `requireRoleBelow`) — removidas.
5. Bot/API (`dev-api`) respeita overrides de canal privado/anúncio (antes só a regra antiga de tag).

Prova: `scripts/smoke-roles.mjs` 39/39 com 3 usuários — criar/editar/apagar/reordenar, atribuir/remover, cor do nome, hoist, hierarquia (mod não edita Admin/próprio cargo, não cunha administrator, gerencia abaixo), permissões servidor e canal 3 estados (@everyone deny, cargo allow vence, membro deny vence), categoria sync/divergir/sincronizar, @everyone editável bloqueando/liberando envio, gateway em tempo real, persistência via getState.

## Chat canal + DM (paridade Discord)

Canal já tinha agrupamento, separador de data, hover ações, responder/editar/apagar/reagir, menções com autocomplete/destaque, digitando, fixadas, busca. Ajustes: composer virou textarea (Enter envia, Shift+Enter quebra linha), placeholder `Enviar mensagem em #canal`, composer desabilitado sem `sendMessages` com aviso. DM ganhou o mesmo tratamento: agrupamento, separador de data, avatar/nome/hora, cabeçalho de início de conversa, hover ações, textarea `Conversar com @nome`, perfil à direita.

Prévias Full HD (1920×1080, dados de teste locais): `PREVIA-CANAL-1.1.1.png`, `PREVIA-DM-1.1.1.png`.

## Verificação

- `bun run typecheck` exit 0; `bun run build` exit 0.
- Banco novo do zero (migrações até 0039): smoke DM 15/15, cargos 39/39, Discord 17/17, stream 13/13 (LiveKit dummy local).
- Pacote: `finfo-1.1.1-discord.zip` — 164 arquivos, 1.907.666 bytes, SHA256 `7717af1bb8ec105f486d835a76f8ab7772136d050b519fa07b71f098ac470f00`, `unzip -t` OK, sem node_modules/dist/.env/.db. Versão 1.1.1 em package.json/package-lock/desktop-electron (sem .exe novo).

## Deploy (browser principal, após aprovação do Allef)

1. RTCloud: publicar `~/workspace/finfo-discord/finfo-1.1.1-discord.zip` primeiro (Commit), conferindo nome/tamanho no caminho exato.
2. Depois regravar o comando de início permanente atual (o da 1.1.0, com instalação do Bun) em Geral → Aplicar ambiente e conferir o valor real após recarregar. Memória já está em 1 GB.
3. Migrações 0037–0039 rodam na subida (0038 apaga tabelas legadas após converter; backup da 1.0.25 existe em `~/workspace/backups/finfo-original-1.0.25-20261215/`).
4. Conferir: sem Tags na sidebar/config, Cargos abre e edita, DM abre em tela própria e terceiro não vê, canal privado com cadeado some para quem não tem cargo.
5. Fechar janela/aba ao terminar.

Limites: cliente desktop antigo em cache chamando actions de tag removidas quebra até atualizar (desktop carrega o site remoto, então basta reabrir); voz/câmera/stream reais com Magri seguem dependendo do reteste ao vivo; modal "nova DM até 10" (grupo DM) já existia como criação de grupo DM na sidebar.

## Auditoria dev sr — P0/P1 encontrados e corrigidos (2ª passada)

Auditoria read-only independente achou escalações que a 1ª passada não tinha visto; todas corrigidas e provadas no smoke (cargos agora **48/48**):

1. **Renomear cargo para "Admin" virava admin do grupo** (`isGroupAdmin` casa pelo nome; `updateRole` não barrava). Agora criar/renomear para "Admin"/"@everyone" é proibido.
2. **Onboarding concedia Admin**: `setOnboarding` só validava existência. Agora Admin proibido, cargo só abaixo do configurador, e `applyOnboardingAnswers` nunca concede Admin (defesa p/ config antiga).
3. **Canal privado vazava**: gateway mandava `MESSAGE_CREATE` (texto+imagem) para o grupo inteiro, inbox listava menções/não-lidas de canal privado e o token LiveKit só exigia membership. Agora gateway filtra por quem tem `viewChannel` (inclusive no replay de Resume), inbox filtra salas visíveis e LiveKit exige `viewChannel` (+`connect` p/ publicar).
4. **`manageRoles` concedia permissão que não tinha** (só `administrator` era protegido). Agora ninguém concede permissão que não possui, igual ao Discord.
5. Dono travado fora do próprio Admin na UI → admin/dono sem trava; `iAmAdmin` corrigido (sem cargo ≠ admin).
6. Mover canal p/ categoria vazia apagava as permissões (canal privado virava público) → categoria sem overrides não copia por cima; sync futuro mantido.
7. Apagar cargo deixava buraco de posição (reordenar quebrava) e overrides órfãos travavam o save do canal → renumera posições e limpa overrides do cargo.
8. Dono podia perder o Admin (grupo sem dono) → bloqueado; `transferAdmin` atualiza `createdBy`.
9. Dar cargo a membro temporário agora o torna permanente (como a descrição prometia).

Chat (auditoria de paridade): scroll inteligente (mensagem nova não arrasta quem lê histórico; botão "Mensagens novas ↓"), autocomplete @ com cargos mencionáveis/@everyone/@here + destaque dessas menções, tópico do canal no header ao lado do nome.

Limites honestos que ficam: ~16 permissões decorativas sem enforcement (ex.: negar `speak`/`attachFiles`/`addReactions` por canal não muda nada ainda), markdown no composer, picker de emoji completo, GIF/sticker, typing na DM, busca/fixadas na DM, UI de permissões de categoria (servidor pronto). Nada disso era o pedido; fica nomeado p/ próxima rodada.
