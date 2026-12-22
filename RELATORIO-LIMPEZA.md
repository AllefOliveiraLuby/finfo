# FinFo → Discord — relatório da limpeza radical (cópia isolada)

Data: 2026-12-15. **Nada foi publicado.** Produção, fonte original
(`~/workspace/proactivity/finfo-zoom/src`) e backup
(`~/workspace/backups/finfo-original-1.0.25-20261215/`, sha256 conferido OK)
não foram tocados. Todo o trabalho está em `~/workspace/finfo-discord/`.

## Inventário antes → depois

| Item | Antes (1.0.25) | Depois |
|---|---|---|
| Arquivos (sem node_modules/dist) | 242 | 160 |
| Tamanho (sem node_modules/dist) | ~36 MB | 5,5 MB |
| `client/src/App.tsx` | 28.143 linhas | 25.692 |
| `server/src/actions.ts` | 14.549 linhas | 13.789 |
| `server/src/schema.ts` | 1.233 linhas | 1.176 |
| `client/src/theme.css` | 461 linhas | 192 |
| Powers no catálogo | ~171 | 0 |
| Banners de catálogo (GIFs) | 85 | 0 |

## O que saiu

Arquivos apagados na cópia:

- `server/src/powers.ts` (305 linhas, catálogo de ~171 powers)
- `client/src/banner-shop.tsx` (795 linhas, loja de banners)
- `client/src/banners/` (85 GIFs do catálogo)
- `client/src/nick-style.ts` (182 linhas, nameglow/nick code)

Cliente (`App.tsx`, `theme.css`, `name-themes.tsx`, `fields.ts`):

- Loja de Powers inteira: view `sanctuary`, `PowersStore`, `NickStudio`
  (Estúdio de Nick), laboratório de combinações, coleções, compra de
  todos, aba de banners, botão na sidebar, presente que apontava p/ loja.
- Smilies xat, modificadores `#`, hats/gemas, `PowerText`, animações
  `pw-*`, `.magic-*`, nick wave/jewel/flag, statusfx, pawn aura,
  `effects-off`, glow da logo. Emoji agora é Unicode (seletor simples).
- Pawn/peão, magic equipado, nameplate (banner atrás do nome e fundo
  da linha de membros), selos Primeiros 100/Supremo/Turbo, coins no
  perfil, lista de powers no cartão/hover, toggle "Efeitos de Powers".
- Grupo Supremo (tier na criação, selo, `upgradeSupreme`).
- Cor do nome = só a cor do cargo mais alto (`name-themes.tsx` reescrito).

Servidor (`actions.ts`, `schema.ts`, `dev-api.ts`, `dev-gateway.ts`,
`google-oauth.ts`, `server.ts`, `dev-platform.ts`):

- Actions removidas: `getPowersCatalog`, `buyMagic`, `buyBanner`,
  `buyAllPowers`, `equipMagic`, `addCoins`, `toggleLifetime`,
  `upgradeSupreme`; `updateNickStyle` substituída (ver abaixo).
- Toda a resolução de códigos de power/smilie/hat/nameglow, coleções,
  requisitos de nick, sorteio de banner/cor no cadastro, cargo VIP
  universal `tag-vip-*` (não é mais criado; migração remove os existentes
  — um cargo "VIP" manual de admin, com outro id, fica).
- Schema: saíram `users.powersFree/nickCode/pawnFx`,
  `profile.coins/lifetimeActive/equippedMagic/nickCode/statusText/
  pawnFx/avatarUrl/bannerUrl/about` (profile ficou `id`+`theme`),
  `groups.isSupreme`, `members.pawn/magic`,
  `messages.pawn/magic/usedPowers/nickCode`, `pvMessages.usedPowers`,
  `voiceParticipants.pawn` e as tabelas `ownedMagics`/`ownedBanners`.

Migração nova `drizzle/0036_discord_cleanup_remove_powers_coins.sql`
(idx 35, `when` 1796745600021 > maior do journal 1796745600020):
apaga `owned_magics`, `owned_banners` e a dormente `trades`, dropa as
colunas acima, limpa `users.banner_url` legado `banner:<id>`, remove o
VIP universal e adiciona `users.status`. **Irreversível nos dados
apagados — só aplicar com backup.**

## O que ficou / foi reestruturado (estilo Discord)

- **Presença**: `users.status` (`online|idle|dnd|invisible`) +
  `users.statusText` (status personalizado). Novas actions
  `setMyStatus` (emite `PRESENCE_UPDATE`; invisível aparece offline
  para os outros; sem conexão viva no gateway = offline) e
  `setCustomStatus`. UI: seletor Online/Ausente/Não perturbe/Invisível
  + campo de status no painel do perfil (rodapé da sidebar) e em
  Minha Conta; ponto de status no avatar (lista, perfil, barra do
  usuário); status/statusText na lista de membros, amigos e cartões.
- **Avatar e banner de perfil grátis**: avatar já era grátis; banner
  agora é imagem/GIF enviada pelo usuário (≤330 KB) ou link http(s),
  com upload/remover em Minha Conta (`setProfileBanner`, sem posse).
  `client/src/profile-banner.tsx` só renderiza data URL/link.
- **Guilds/canais/categorias/convites, cargos/permissões, DMs/amigos,
  threads, automod, eventos, webhooks, stage, calls** — mantidos
  (strangler, sem reescrever do zero).
- **Tempo real WebSocket**: gateway passou a aceitar o token de sessão
  do cliente web (além de OAuth/bot), validado em `sessions`.
  Novo `client/src/gateway.ts` (`useGateway`): Hello/Identify/READY,
  heartbeat+ACK, Resume, reconexão com backoff. Eventos
  `MESSAGE_CREATE/UPDATE/DELETE`, `DM_CREATE` (novo, só p/ destinatário),
  `PRESENCE_UPDATE`, `TYPING_START`, `GROUP_MEMBER_ADD/REMOVE`,
  `GROUP_DELETE` invalidam as queries do React Query. Polling virou
  fallback: estado/mensagens/DMs 30 s (antes 8/3/3–5 s).

## Layout Discord (medidas conferidas)

Screenshot headless 1920×1080 logado, com guild/canais/chat/membros:
`PREVIA-DISCORD.png`; com wireframe estrutural nosso embaixo:
`PREVIA-DISCORD-WIREFRAME.png`. Medidas lidas do DOM/CSS no Chromium:

| Medida | Esperado | Conferido |
|---|---|---|
| Viewport | 1920×1080 | 1920×1080 |
| Coluna de servidores | 72px, `#1e1f22` | 72px, `rgb(30,31,34)` |
| Sidebar de canais | 240px, `#2b2d31` | 240px, `rgb(43,45,49)` |
| Chat central | flexível, `#313338` | 1368px @1920, fundo `rgb(49,51,56)` |
| Lista de membros | ~240px, `#2b2d31` | 240px, `rgb(43,45,49)` |
| Blurple | `#5865f2` | `--accent: #5865f2` (botões/seleção) |
| Fonte | gg sans + fallback | `"gg sans", "Noto Sans", …` |
| Chat / canais | 15–16px / 16px | 15px / 16px |

Barra de usuário/voz fica embaixo da sidebar (240px, `#232428`).
Larguras laterais são fixas (divisores arrastáveis removidos).

## Provas locais (comandos e resultados)

```bash
cd ~/workspace/finfo-discord
bun install --ignore-scripts   # + node node_modules/bun/install.js (postinstall)
bun run typecheck              # servidor + cliente: exit 0
bun run build                  # "Cliente FinFo compilado em client/dist/": exit 0
PORT=3917 HOST=127.0.0.1 DB_PATH=/tmp/finfo-discord-smoke/test.db bun ./server/src/server.ts
bun scripts/smoke-discord.mjs http://127.0.0.1:3917
```

Smoke (17/17 PASS): health, registro A/B, login, criar guild (sem
`isSupreme`/powers/coins no estado), canal principal, criar canal,
B entra por convite, gateway READY com token de sessão,
`MESSAGE_CREATE`, `DM_CREATE`, `setMyStatus` dnd + `PRESENCE_UPDATE`,
`setCustomStatus`, banner grátis por URL, presença do A vista pelo B
(`dnd` + status personalizado).

Migração provada em DB temporário: banco criado com as migrações até
0035 (+ usuário com `banner:42`, coins e owned_magic), depois migrado
com a 0036 → colunas/tabelas removidas, `banner_url` limpo,
`status='online'`, `profile` só `id,theme`.

Screenshot: Chromium headless (CDP) 1920×1080, seed via API
(Allef/Magri/Ana no servidor "Nego", canal #geral) — ver PNGs acima.
Na prévia, Magri/Ana aparecem Offline porque não estavam conectados
ao gateway (presença real, não inventada); "Loja de Powers"/"Coins"
não aparecem na tela (`hasLoja/hasCoins: false` no DOM).

## Limites honestos

- **Não publicado** e sem reteste no PC do Allef: voz/WebRTC, Go Live,
  login Google no .exe, tray/UAC e atualização fim a fim não foram
  exercitados nesta cópia.
- Voz, signaling, heartbeat de voz, typing (3 s) e listas de
  amigos/pedidos (15 s) ainda usam polling; o tempo real novo cobre
  mensagens, DMs, presença e membros.
- Presença de membros depende de conexão viva no gateway; amigos usam
  sessão ativa (`listFriends`) — podem divergir por alguns segundos.
- Rich Presence (jogando/ouvindo) continua separada do status
  online/idle/dnd/invisible.
- A sidebar mantém itens próprios do FinFo (Chat, Voz & Tela, Tags &
  Cargos, Desenvolvedor, Convidar, Eventos, Conversas privadas) —
  estrutura/medidas são Discord, o conteúdo não é cópia 1:1.
- Docs históricas (`docs/`, `TEST-REPORT.md`, `test-api.sh`,
  `test-gateway.mjs`) ainda descrevem powers/coins; README e
  `package.json` foram atualizados, o resto é registro histórico e
  precisa de revisão antes de virar documentação do produto novo.
  LGPD (política/termos) menciona Coins/Powers — revisar com o Allef
  antes de publicar.
- Desktop/Electron/Tauri não foram alterados (carregam o site remoto).
- Nome do produto continua FinFo (sem decisão de renomear).

## Passos de deploy (quando o Allef aprovar — NÃO feito)

1. Backup novo do banco de produção + conferir sha256 (o backup
   1.0.25 já existe e está íntegro).
2. Publicar o código (GitHub pelo navegador, como sempre) e gerar o
   ZIP standalone conferindo tamanho/conteúdo no caminho exato.
3. RTCloud: publicar o ZIP primeiro, depois regravar o comando de
   início longo em Geral → Aplicar ambiente e conferir o valor real
   após recarregar (o Commit apaga o comando salvo).
4. A migração 0036 roda na subida do servidor — **irreversível**
   (powers/coins/banners de catálogo somem). Sem backup, não subir.
5. Reteste ao vivo do Allef: login, presença/status com o Magri,
   mensagem/DM em tempo real, banner/avatar, voz e Go Live.
6. Só depois: tag `v*` para release desktop, se ele quiser .exe novo.
