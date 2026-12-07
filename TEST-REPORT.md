# TEST-REPORT — FinFo standalone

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
