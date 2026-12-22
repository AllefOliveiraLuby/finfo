# Inventário de Dados — FinFo (LGPD, uso interno)

**Versão:** 1.0 — 7 de dezembro de 2026
**Base:** leitura direta do código em `server/src/schema.ts`, `server/src/actions.ts`, `server/src/google-oauth.ts`, `server/src/livekit.ts` e `client/src/App.tsx` (migração `drizzle/0016_users_powers_free.sql` como contexto de versão).
**Aviso:** este documento é interno, não é texto para o usuário. Ele descreve o que o código realmente faz hoje — inclusive as divergências listadas na seção 6, que precisam de decisão antes de prometer algo na Política de Privacidade.

## 1. Visão geral do tratamento

- **Controlador / operador:** Allef Oliveira.
- **Encarregado (DPO):** Allef Oliveira — allef.oliveira.silva@gmail.com.
- **Onde os dados vivem:** SQLite (`DB_PATH`, padrão `./data/finfo.db`) na RTCloud (Brasil, app `finfo.rtsystems.app`, PORT 80). Não há rotina de backup automático documentada no código. Ao lado do banco, a pasta `media-cache` guarda cópias das fotos e prints para o app baixar uma vez só; cada cópia é apagada depois de 24 h sem uso, e a pasta pode ser removida a qualquer momento.
- **O que NÃO existe no banco:** endereço IP, localização, CPF, endereço, dados de pagamento, data de nascimento, dados de saúde. Não há coluna de IP em nenhuma tabela do schema.
- **Voz e tela:** não são gravadas. Áudio/vídeo passam pelo LiveKit (SFU, VPS Hostinger São Paulo) ou P2P direto quando o LiveKit não está configurado. O servidor FinFo só assina tokens JWT do LiveKit (válidos por 6 h, sala `finfo-tela-<roomId>`, identidade = peerId da voz).
- **Senhas:** hash com sal — `SHA-256(sal:senha)`, formato `sal$hash`, sal aleatório de 16 bytes hex (`hashPassword` / `verifyPassword` em `actions.ts`). Não é bcrypt/argon2. Senha nunca em texto claro; contas Google têm `passwordHash = NULL`.
- **Tráfego:** HTTPS (web) / WSS (mídia). Origem canônica do OAuth: `PUBLIC_URL` > `RTCLOUD_URL` > `x-forwarded-proto`.

## 2. Inventário por tabela (banco SQLite)

Legenda de base legal: **C** = consentimento (art. 7º, I) · **S** = execução do serviço/contrato (art. 7º, V) · **LI** = legítimo interesse (art. 7º, IX) · **LO** = obrigação legal (art. 7º, II).

### 2.1 Contas e sessões

| Tabela / campos | Finalidade | Base legal | Retenção | Terceiros |
|---|---|---|---|---|
| `users`: `id`, `username` (único), `email` (único, pode ser NULL), `displayName`, `provider` (`password`/`google`), `passwordHash` (hash com sal; NULL no Google), `createdAt`, `powersFree` (0/1 — 100 primeiras contas) | Identificar a conta, autenticar, exibir nome, aplicar o grant dos 100 primeiros | S (conta); C (login Google, escopo `openid email profile`) | Enquanto a conta existir; apagada na exclusão da conta (função a implementar — ver §6.3) | Google (só no login Google: nome + e-mail verificado; exige `email_verified`) |
| `sessions`: `token` (opaco, 32 bytes hex), `userId`, `createdAt`, `expiresAt` | Manter o login | S | 30 dias desde o **último uso**, renovação deslizante quando faltam < 15 dias; token expirado é apagado ao ser usado; apagado no logout (`logout` apaga a linha) | — |
| `profile`: `id` (= 1, linha única), `coins`, `lifetimeActive`, `equippedMagic`, `theme`, `nickCode`, `statusText`, `pawnFx`, `avatarUrl` | Personalização, Coins, avatar, nick | S | Enquanto a conta existir (na prática, enquanto o banco existir — ver §6.1) | Avatar pode ser **link externo**: o navegador/app busca a imagem no host do link ao exibir; avatar em data URL (foto/GIF ≤ 10 MB) fica no banco |

### 2.2 Grupos, salas e membros

| Tabela / campos | Finalidade | Base legal | Retenção | Terceiros |
|---|---|---|---|---|
| `groups`: `id`, `name`, `icon`, `unlocked`, `inviteCode` (ex.: `FNF-...`), `isSupreme`, `sort`, `createdAt` | Comunidades privadas por convite | S | Até a exclusão do grupo pelo admin (`deleteGroup`, em cascata) | — |
| `rooms`: `id`, `groupId`, `name`, `restricted`, `sort` | Salas de texto/voz do grupo | S | Com o grupo | — |
| `roomOverrides`: `roomId`, `targetType`, `targetId`, `allow`, `deny` | Permissões por canal (cargo/membro/@everyone) | S | Com o grupo | — |
| `members`: `groupId`, `id`, `name` (com sufixo de cargo), `pawn`, `magic`, `isSelf`, `sort`, `userId` (NULL em linhas legadas) | Quem é membro de cada grupo | S | Com o grupo ou com a conta; linhas legadas sem `userId` são reivindicadas no primeiro login | — |
| `roles`: `id`, `groupId`, `name`, `color`, `position`, `permissions` | Cargos do grupo | S | Com o grupo | — |
| `memberRoles`: `groupId`, `memberId`, `tagId` | Cargo atribuído a cada membro | S | Com o grupo | — |

### 2.3 Mensagens e interação

| Tabela / campos | Finalidade | Base legal | Retenção | Terceiros |
|---|---|---|---|---|
| `messages`: `id`, `roomId`, `senderId`, `senderName`, `pawn`, `magic`, `text`, `image` (data URL), `authorId`, `edited`, `replyTo`, `pinned`, `usedPowers`, `nickCode`, `ephemeralTo` (resposta de bot visível só para quem invocou), `createdAt` | Chat das salas | S | Até exclusão da mensagem, do grupo ou da conta (função de exclusão de conta a implementar — ver §6.3) | Pré-visualização de link: o servidor busca a URL enviada (título + `og:image`) no site de destino — ver §4 |
| `pvMessages`: `id`, `peerId`, `fromSelf`, `text`, `image`, `authorId`, `edited`, `replyTo`, `usedPowers`, `createdAt` | Chat privado | S | Até exclusão da mensagem ou da conta | — |
| `messageReactions`: `messageId`, `kind` (`room`/`pv`), `emoji`, `userId`, `userName`, `createdAt` | Reações com emoji | S | Com a mensagem | — |
| `typingIndicators`: `roomId`, `userId`, `displayName`, `updatedAt` | "Digitando..." | S | ~6 s (TTL; limpeza na leitura/escrita) | — |
| `trades`: `id`, `partnerId`, `partnerName`, `coinsOffered`, `itemLabel`, `status` (padrão `concluido`), `createdAt` | Histórico de trades — REMOVIDO na 1.0.13: tabela dormente no banco, sem código que a leia ou escreva | S | Mantida (sem rotina de expurgo no código) | — |
| `friendships`: `requesterId`, `addresseeId`, `status` (`pending`/`accepted`), `createdAt` | Amizades | S | Com a conta | — |
| `ownedMagics`: `magicId` (PK, sem `userId`) | Powers possuídos (loja) | S | Com a conta (na prática, global — ver §6.1) | — |

### 2.4 Voz e sinalização

| Tabela / campos | Finalidade | Base legal | Retenção | Terceiros |
|---|---|---|---|---|
| `voiceParticipants`: `roomId`, `peerId`, `displayName`, `pawn`, `muted`, `sharing`, `lastSeen` | Quem está na voz agora | S | Só enquanto está na sala; visível só se `lastSeen` dentro de 25 s; apagado ao sair ou ao excluir o grupo | LiveKit (mídia) ou P2P |
| `voiceSignals`: `id`, `roomId`, `fromPeer`, `toPeer`, `kind`, `payload`, `createdAt` | Sinalização WebRTC para conectar a chamada | S | Apagada ao sair da sala ou ao excluir o grupo; sem TTL próprio no código | LiveKit (só token) ou P2P |

### 2.5 Plataforma de Desenvolvedores (apps/bots de terceiros)

| Tabela / campos | Finalidade | Base legal | Retenção | Terceiros |
|---|---|---|---|---|
| `devApps`: `id`, `ownerUserId`, `name`, `description`, `iconUrl`, `clientId` (único), `clientSecretHash` (SHA-256, nunca em claro), `redirectUris` (JSON), `isPublic`, `createdAt` | Aplicativos registrados no Portal do Desenvolvedor | S / C (consentimento na tela de autorização OAuth) | Até o dono apagar o app | O desenvolvedor do app (operador próprio) |
| `oauthCodes`: `codeHash`, `appId`, `userId`, `scopes`, `redirectUri`, `expiresAt`, `createdAt` | Códigos de autorização OAuth2 (uso único) | S | 10 min | App autorizado |
| `oauthTokens`: `tokenHash`, `appId`, `userId`, `scopes`, `kind` (`bearer`/`bot`), `refreshHash`, `expiresAt`, `createdAt` | Tokens de acesso/bot | S | Access token: 1 h; bot: até a remoção; refresh rotaciona apagando a linha antiga | App/bot autorizado; escopos `groups.read`, `bot` etc. — `bot` vale como escopos de dados só nos grupos instalados |
| `botMemberships`: `appId`, `groupId`, `addedBy`, `joinedAt` | Bots instalados em grupos | S / C | Até a remoção do bot | Desenvolvedor do bot |
| `devAppCommands`: `id`, `appId`, `name`, `description`, `options` (JSON), `createdAt` | Slash commands | S | Com o app | — |
| `devInteractions`: `id`, `tokenHash` (SHA-256), `appId`, `groupId`, `roomId`, `userId`, `commandName`, `options`, `status`, `createdAt`, `expiresAt` | Invocações de comandos | S | Até `expiresAt` (sem rotina de expurgo documentada no código) | App autorizado |
| `devAppActivities`: `id`, `appId`, `name`, `description`, `url`, `createdAt` | Activities (página web aberta em iframe no FinFo) | S / C | Com o app | O host da URL da atividade (a página é carregada do servidor do desenvolvedor) |

## 3. localStorage (só no aparelho do usuário — não vai para terceiros)

Chave do token de sessão: `tracfe_session_token`. Convite pendente: `finfo_pending_invite`.

| Chave | Conteúdo | Retenção |
|---|---|---|
| `tracfe_session_token` | Token opaco de sessão | Até logout, expiração (30 dias sem uso) ou limpeza do app |
| `finfo_pending_invite` | Código de convite (`FNF-...`) digitado/colado | Até aceitar ou descartar |
| `tracfe_mic_device`, `finfo_output_device` | Microfone/fone escolhidos | Local, sem expiração |
| `tracfe_noise_reduction` | Redução de ruído ligada/desligada | Local, sem expiração |
| `finfo_peer_volumes`, `finfo_peer_muted` | Volume/mudo por participante da voz | Local, sem expiração |
| `finfo_voice_sounds`, `finfo_join_sound`, `finfo_leave_sound` | Sons de entrada/saída (Divine/Chaos/etc.) | Local, sem expiração |
| `finfo_screen_volume`, `finfo_screen_muted` | Volume da transmissão de tela | Local, sem expiração |
| `finfo_dm_open`, `finfo_rooms_open`, `finfo_voice_rooms_open`, `finfo_friends_dm_open`, `finfo_offline_open`, `finfo_nick_open`, `finfo_lab_open` | Abas/painéis abertos ou fechados | Local, sem expiração |
| `finfo_pv_seen` | Última mensagem privada vista por conversa | Local, sem expiração |

Cookies (funcionais, não de rastreamento): `finfo_oauth_state` (login Google, `HttpOnly`, `SameSite=Lax`, 10 min; `Secure` em HTTPS) e o cookie de nonce do OAuth2 da Plataforma de Desenvolvedores (mesmo formato, 10 min, caminho `/oauth2/authorize`). Não há cookies de terceiros nem analytics.

## 4. Terceiros (operadores e destinatários)

| Terceiro | Papel | Dados | Onde | Transferência internacional |
|---|---|---|---|---|
| **Google** (OAuth 2.0) | Autenticação | Pedido de login; recebe de volta nome + e-mail verificado (`openid email profile`); `sub` não é guardado no banco | EUA | **Sim — EUA**, só no login com o Google, por escolha do usuário |
| **RTCloud** | Hospedagem do app + banco SQLite | Todos os dados do §2; tráfego HTTPS | Brasil | Não |
| **LiveKit / VPS Hostinger** (São Paulo) | SFU de voz/tela (Go Live) | Áudio/vídeo em tempo real, identidade (`peerId`) e nome de exibição; sem gravação | Brasil (São Paulo) | Não |
| **GitHub** | Código-fonte | Nenhum dado de usuário | — | Não se aplica (só código; repositório público) |
| **Sites linkados no chat** | Pré-visualização de link | O servidor FinFo busca a URL enviada (título + `og:image`); o site de destino vê o IP do servidor e o `User-Agent: FinFo-link-preview/1.0`. Sem token de autenticação | Variável | Possível, conforme o site linkado |
| **Desenvolvedores de apps/bots** | Plataforma de Desenvolvedores | Dados do grupo onde o bot foi instalado, conforme escopos consentidos | Variável | Possível, conforme o desenvolvedor |
| **Host da imagem de avatar por link** | Exibição do avatar | O app/navegador busca a imagem no host informado pelo usuário | Variável | Possível, conforme o host |

Não há: analytics de terceiros, pixels, publicidade, processador de pagamento (Coins pausadas — `COINS_PAUSED = true` em `actions.ts`; nenhum gasto com Coins é possível hoje) nem envio de dados para fins de marketing.

## 5. Plano de resposta a incidente (curto)

1. **Detecção:** qualquer pessoa (usuário, admin, operador) que suspeite de acesso indevido, vazamento ou falha avisa o Encarregado (allef.oliveira.silva@gmail.com). O operador verifica logs da RTCloud, do LiveKit e o banco (`data/finfo.db`).
2. **Contenção:** revogar sessões/tokens afetados (apagar linhas em `sessions` / `oauthTokens`), trocar segredos (`GOOGLE_CLIENT_SECRET`, `LIVEKIT_API_KEY/SECRET`), bloquear a conta ou o app afetado, e, se preciso, parar o app na RTCloud.
3. **Avaliação:** levantar o que vazou (quais tabelas/campos, quantos titulares, se havia senha — lembrar: senhas são hash com sal, nunca em claro — e se havia conteúdo de mensagens), a causa e o risco para os titulares.
4. **Notificação:** se houver risco aos titulares, comunicar a **ANPD** e os **titulares afetados em prazo razoável, sem demora injustificada** (LGPD, art. 48), descrevendo os dados afetados, os riscos e o que foi feito. Meta interna proposta (a confirmar): concluir a avaliação em até 72 h após a detecção.
5. **Registro:** registrar o incidente (data, detecção, dados afetados, medidas, notificações) em arquivo interno, fora do banco de produção, e revisar as medidas de segurança.
6. **Revisão:** após o incidente, corrigir a causa (ex.: rotação de segredos, correção de código) e atualizar este inventário e a Política, se necessário.

## 6. Divergências entre o inventário dado e o código — ler antes de publicar a Política

### 6.1 `profile` e `ownedMagics` são globais, não por usuário (divergência relevante)

- O inventário dado descrevia `profile` (nome de exibição, avatar) e `ownedMagics` (powers) como dados da conta. No código, **`profile` é uma tabela de linha única (`id = 1`, sem `userId`)** e **`ownedMagics` tem só `magicId` como chave, sem `userId`**. Todas as leituras/escritas usam `getProfileRow()` / `profile.id = 1`. Na prática, avatar, nick, tema, Coins e powers são compartilhados entre todas as contas do banco, e não há separação por usuário.
- **Consequência para a LGPD:** a exportação e a exclusão "por conta" não conseguem isolar esses campos hoje; apagar o `profile` global apagaria o de todos. **Antes de prometer exportação/exclusão por usuário na Política, é preciso migrar `profile` e `ownedMagics` para ter `userId` (ou confirmar que o banco de produção tem um único usuário ativo).** A Política v1.0 foi escrita no modelo pretendido (por conta); este ponto precisa de decisão do Allef.

### 6.2 Não há verificação de idade no código

- `registerAccount` não pede data de nascimento nem verifica idade; não há campo de idade em `users`. A regra "18+" é **só declaratória** (o usuário declara ao criar a conta, conforme os Termos). Não há verificação documental nem bloqueio técnico de menores.

### 6.3 "Exportar meus dados" e "Excluir minha conta" ainda não existem no código

- Não há action de exportação nem de exclusão de conta em `actions.ts` (busca por `deleteAccount`/`exportData` não retornou nada), nem aba **Configurações → Privacidade** no cliente — as abas reais são Geral (só desktop), Minha Conta, Voz e Vídeo, Aparência e Atualizações. A exclusão de grupo (`deleteGroup`, só admin, em cascata) existe e foi usada como referência de escopo.
- A Política descreve o caminho **Configurações → Privacidade** com os rótulos exatos pedidos, e traz o e-mail do DPO como alternativa "se o botão ainda não estiver visível". **Os botões precisam ser implementados antes de a promessa da Política ser integralmente verdadeira.** O escopo mínimo da exclusão de conta, a confirmar: apagar `users`, `sessions`, `members`/`memberRoles` do usuário, `messages`/`pvMessages` com `authorId` do usuário, `messageReactions`, `friendships`, `trades`, `voiceParticipants`/`voiceSignals`, `devApps`/`oauthTokens` do usuário — e decidir o destino de `profile`/`ownedMagics` (§6.1).

### 6.4 Tabelas que não estavam no inventário dado (incluídas aqui)

- `voiceSignals` (sinalização WebRTC), `roomOverrides`, `devApps`, `oauthCodes`, `oauthTokens`, `botMemberships`, `devAppCommands`, `devInteractions`, `devAppActivities` (Plataforma de Desenvolvedores). A Plataforma de Desenvolvedores amplia o compartilhamento: apps/bots de terceiros podem acessar dados de grupos com consentimento — incluído na Política, seção 4.
- `messages.ephemeralTo` (respostas de bot efêmeras, visíveis só para quem invocou) e `messages.image` / `pvMessages.image` (imagem em data URL no banco).
- `users.email` é **anulável** (pode ser NULL) e `users.passwordHash` é NULL para contas Google — o inventário dado não dizia isso.
- O hash de senha é **SHA-256 com sal** (`sal$sha256(sal:senha)`), não bcrypt/argon2 — registrado na Política como "hash e sal (SHA-256)", sem prometer algoritmo de senha com custo adaptativo.

### 6.5 Prazos de retenção assumidos (sem rotina de expurgo no código para vários deles)

- Não há rotina de expurgo automático para mensagens, trades, amizades, `devInteractions` nem `voiceSignals` antigos — a retenção "até exclusão da conta/grupo" depende de a exclusão acontecer. Não há backup automático documentado no código, então não foi possível afirmar prazo de retenção em backup.
- Prazos confirmados no código e usados nos documentos: sessão 30 dias com renovação deslizante (< 15 dias); "digitando" ~6 s; presença em voz fresca por 25 s; token LiveKit 6 h; código OAuth 10 min; access token 1 h; cookie de state 10 min.

## 7. Checklist — o que ficou FORA do escopo (v1.0)

- [ ] **Sem DPO externo dedicado:** o Encarregado é o próprio operador (Allef Oliveira), sem prestador externo de privacidade.
- [ ] **Sem auditoria externa** de segurança ou de privacidade.
- [ ] **Sem criptografia em repouso no banco** além do hash de senhas (o SQLite `finfo.db` não é criptografado; a proteção é o acesso ao servidor/RTCloud).
- [ ] **Sem processo formal de DPIA** (Relatório de Impacto à Proteção de Dados) documentado.
- [ ] **Sem consentimento parental**, porque o serviço não aceita menores de 18 anos (ver §6.2 — sem verificação técnica de idade).
- [ ] **Sem transferência de dados para fins de publicidade** (não há publicidade nem venda de dados).
- [ ] **Sem exportação/exclusão de conta implementadas** no código (ver §6.3) — a Política promete o caminho, pendente de implementação.
- [ ] **Sem migração de `profile`/`ownedMagics` para por-usuário** (ver §6.1).
- [ ] **Sem registro formal de operações de tratamento (ROPA)** além deste inventário.
- [ ] **Sem política de retenção de logs da RTCloud/Hostinger** documentada (logs de infraestrutura ficam com os provedores).
- [ ] **Sem canal de denúncia de abuso dentro do app** (denúncia hoje é por e-mail ao Encarregado ou ao admin do grupo).
