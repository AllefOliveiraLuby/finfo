# FinFo — Referência do contrato `POST /actions` (congelado)

Referência completa das **223 actions** do contrato interno do FinFo,
extraída de forma programática de `server/src/actions.ts`
(`export const Actions`, versão 1.0.20, 2026-12-11): nome, argumentos do
schema Zod de request (tipo, obrigatoriedade e limites) e descrição —
a descrição é a string `description` declarada em cada action no código.
Nada aqui foi escrito à mão a partir de memória: qualquer divergência
entre este documento e o código se resolve a favor do código, e o
documento deve ser regenerado (ver § Regeneração).

Este documento NÃO cobre a Plataforma de Desenvolvedores (OAuth2, REST v1,
gateway): isso está em `docs/finfo-api.md`. As actions de desenvolvedor
(`createDevApp`, comandos de aplicação, Activities) estão aqui porque
fazem parte do mesmo objeto `Actions` — a plataforma em si continua
documentada no `finfo-api.md`.

## Protocolo

```http
POST /actions
Content-Type: application/json

{ "action": "<nome>", "args": { ... } }
```

- **Sucesso:** HTTP 200 com `{ "data": ... }` (o formato de `data` é o
  schema Zod de `response` de cada action, indicado abaixo).
- **Erro:** HTTP 400 com `{ "error": "<mensagem>" }` — validação do
  schema (Zod) ou erro do handler (ex.: permissão, grupo inexistente).
  A mensagem de erro de validação lista os campos: `campo: mensagem; ...`.
- **Action desconhecida:** HTTP 404 com `{ "error": "Action desconhecida: <nome>" }`.
- **JSON inválido:** HTTP 400 com `{ "error": "Corpo da requisição inválido (esperado JSON)." }`.
- `args` ausente vale `{}` — mas quase toda action exige `token` (ver abaixo).

### Sessão (`token`)

A autenticação viaja **no corpo da action**, não em cabeçalho: a imensa
maioria das actions recebe `token: string (min 1, max 200)` — o token
opaco da sessão, guardado no `localStorage` do cliente. Exceções (12
actions sem `token` no schema): `registerAccount`, `loginAccount`,
`googleSignIn` (criam a sessão); `linkPreview`, `resolveInvite`,
`getJoinForm` (públicas, sem autenticação — o `resolveInvite` diz isso
na própria descrição, e o link sozinho não dá acesso ao grupo); e
`bootstrap`, `getPowersCatalog`, `addCoins`, `toggleLifetime`,
`setTheme`, `listPvThreads` (operam sobre o estado global/legado sem
sessão no schema). `getSession` recebe o `token` e devolve a conta por trás
dele (ou `null` quando a sessão não existe ou expirou).

### Como o cliente depende do contrato

O cliente (`client/src/api.ts`) é um `Proxy` tipado sobre
`typeof Actions`: `api.<nome>(args)` chama `POST /actions` com
`{ action: "<nome>", args }` e o tipo de `args` e do retorno é inferido
direto do schema Zod do servidor. Ou seja, **o contrato é o tipo** —
mudar o servidor sem mudar o contrato não quebra o cliente, e mudar o
contrato sem mudar o cliente quebra em tempo de compilação (typecheck).

## Regra do contrato congelado (migração para a arquitetura do Discord)

Ver `docs/arquitetura-discord-vs-finfo.md`, §4, Fase 0, item 3.
Durante a migração, o contrato abaixo está **congelado**:

1. **Nenhuma action muda de assinatura**: nem o nome, nem os campos do
   request (nome, tipo, obrigatoriedade), nem o formato do `data` de
   resposta. Os serviços novos entram *por trás* do contrato (strangler fig).
2. **Action nova só com versão**: comportamento novo entra como uma action
   nova com sufixo de versão — ex.: `nomeDaActionV2` — e a action antiga
   continua respondendo como antes.
3. **Remoção só com aviso de 1 versão**: uma action só pode ser removida
   depois de 1 versão inteira com aviso (a action antiga passa a
   responder erro explicativo apontando a substituta, e só some na
   versão seguinte).
4. **Este documento é a referência**: qualquer mudança de contrato durante
   a migração precisa atualizar este arquivo junto com o código, e a
   conferência de cobertura (§ Verificação) precisa continuar 223/223
   — ou 223 + as actions versionadas adicionadas, cada uma listada aqui.

## Regeneração

Este arquivo foi gerado a partir do código, não digitado: um script de
extração lê cada `defineAction({...})` de `server/src/actions.ts` e
extrai `description`, o `request: z.object({...})` (campo a campo, com
tipo, `.optional()`/`.default()` e limites `.min()`/`.max()`) e o
`response`. Para regenerar depois de uma mudança versionada do contrato,
repetir a extração sobre a versão nova de `server/src/actions.ts` e
rodar a conferência de cobertura (o número de actions documentadas tem
de bater com o número de entradas do objeto `Actions`, e cada nome do
objeto tem de aparecer no documento).

## Índice

- [1. Sessão, contas e estado inicial](#1-sessao-contas-e-estado-inicial) (9)
- [2. LGPD — exportação e exclusão dos próprios dados](#2-lgpd--exportacao-e-exclusao-dos-proprios-dados) (2)
- [3. Perfil e personalização](#3-perfil-e-personalizacao) (8)
- [4. Grupos](#4-grupos) (8)
- [5. Salas e categorias](#5-salas-e-categorias) (10)
- [6. Permissões por canal e categoria](#6-permissoes-por-canal-e-categoria) (5)
- [7. Mensagens](#7-mensagens) (23)
- [8. Eventos](#8-eventos) (5)
- [9. Convites](#9-convites) (7)
- [10. Tags (API legada — compat com cargos)](#10-tags-api-legada--compat-com-cargos) (3)
- [11. Cargos](#11-cargos) (7)
- [12. Moderação](#12-moderacao) (13)
- [13. AutoMod](#13-automod) (4)
- [14. Segurança e alertas](#14-seguranca-e-alertas) (6)
- [15. Regras do servidor e verificação](#15-regras-do-servidor-e-verificacao) (4)
- [16. Lockout de comandos](#16-lockout-de-comandos) (3)
- [17. Powers e loja](#17-powers-e-loja) (7)
- [18. Chat privado (PV)](#18-chat-privado-pv) (5)
- [19. Amigos, notas e bloqueios](#19-amigos-notas-e-bloqueios) (11)
- [20. Voz e sinalização](#20-voz-e-sinalizacao) (7)
- [21. Transmissão de tela](#21-transmissao-de-tela) (6)
- [22. Chamadas 1:1](#22-chamadas-11) (3)
- [23. Plataforma de desenvolvedores](#23-plataforma-de-desenvolvedores) (9)
- [24. Comandos de aplicação (slash commands)](#24-comandos-de-aplicacao-slash-commands) (5)
- [25. Activities e Rich Presence](#25-activities-e-rich-presence) (5)
- [26. Modelos de servidor, análises e hub](#26-modelos-de-servidor-analises-e-hub) (8)
- [27. Tag do servidor, engajamento e emojis](#27-tag-do-servidor-engajamento-e-emojis) (5)
- [28. Pastas de grupos](#28-pastas-de-grupos) (6)
- [29. Notificações e silenciamentos](#29-notificacoes-e-silenciamentos) (5)
- [30. Entrada no servidor — onboarding, solicitação e boas-vindas](#30-entrada-no-servidor--onboarding-solicitacao-e-boas-vindas) (11)
- [31. Webhooks](#31-webhooks) (4)
- [32. Canais de palco e spoiler](#32-canais-de-palco-e-spoiler) (9)

Total: **223 actions** em 32 domínios.

## 1. Sessão, contas e estado inicial (9)

Cadastro, login, sessões e o estado inicial do app.

### `registerAccount`

Creates a FinFo account with username, e-mail and password (stored as a salted hash) and starts a session. LGPD: requires date of birth (18+ only, verified server-side) and acceptance of the Privacy Policy and Terms of Use; the consent is stamped with the current policy version.

**Args:** `displayName`: string (min 2, max 40) — obrigatório; `username`: string (min 3, max 20) — obrigatório; `email`: string (email, max 120) — obrigatório; `password`: string (min 6, max 72) — obrigatório; `dateOfBirth`: number (int, positive) — opcional; `acceptedPrivacy`: boolean — opcional; `acceptedTerms`: boolean — opcional.

**Resposta:** Esquema `authResponse` (definido em `server/src/actions.ts`).

### `confirmLgpdConsent`

Records the signed-in account's date of birth and acceptance of the Privacy Policy and Terms of Use (18+ only, verified server-side from the birth date). Used by first Google login (Google does not provide a birth date) and by legacy accounts without consent on record. Returns the refreshed state, with needsLgpdConsent false.

**Args:** `token`: string (min 1, max 200) — obrigatório; `dateOfBirth`: number (int, positive) — opcional; `acceptedPrivacy`: boolean — opcional; `acceptedTerms`: boolean — opcional.

**Resposta:** Objeto com: `ok`, `state`.

### `loginAccount`

Signs in with username or e-mail plus password and starts a session.

**Args:** `identifier`: string (min 1, max 120) — obrigatório; `password`: string (min 1, max 72) — obrigatório.

**Resposta:** Esquema `authResponse` (definido em `server/src/actions.ts`).

### `googleSignIn`

DESATIVADO no standalone (placeholder do login Google). O OAuth de verdade vive em /auth/google; esta action só existe para o cliente mostrar o erro explicativo.

**Args:** `name`: string (min 2, max 60) — obrigatório; `email`: string (email, max 120) — obrigatório.

**Resposta:** Esquema `authResponse` (definido em `server/src/actions.ts`).

### `getSession`

Returns the account behind a session token, or null when the session is missing or expired.

**Args:** `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Esquema `sessionResponse` (definido em `server/src/actions.ts`).

### `logout`

Ends a session: deletes its token server-side so it can no longer be used.

**Args:** `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `changePassword`

Changes the signed-in password account's password after verifying the current one.

**Args:** `token`: string (min 1, max 200) — obrigatório; `currentPassword`: string (min 1, max 72) — obrigatório; `newPassword`: string (min 6, max 72) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `bootstrap`

Imports the FinFo prototype's initial data into the database exactly once and returns the full app state.

**Args:** Sem argumentos.

**Resposta:** Objeto com: `seeded`, `state`.

### `getState`

Returns the full FinFo state: profile (coins, lifetime, theme), groups with tags, members and rooms, and owned magics. With a session token, isSelf marks the requesting account's own member rows.

**Args:** `token`: string (max 200) — opcional.

**Resposta:** Esquema `stateResponse` (definido em `server/src/actions.ts`).

## 2. LGPD — exportação e exclusão dos próprios dados (2)

Direitos do titular: exportar os próprios dados e excluir a conta.

### `exportMyData`

Returns a JSON export with ONLY the signed-in account's own per-user data (account, consent record, group memberships, group messages sent, private chats, friends). The nick color/glow, pawn effect and status text ARE included since migration 0035 (per-user in users.nick_code / users.pawn_fx / users.status_text). Avatar, theme, Coins and powers are NOT included: they live in global tables shared by all accounts (single profile row, owned_magics without a user id) and are flagged as shared data in the export instead. Other users appear only by display name where strictly needed (e.g. the other participant of a private chat). Never includes third-party e-mails or password hashes.

**Args:** `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `exportedAt`, `policyVersion`, `account`, `consent`, `sharedData`, `groups`, `groupMessages`, `privateMessages`, `friends`, `notes`, `friendNicknames`, `blocks`, `serverProfiles`, `groupSettings`, `roomSettings`, `readState`, `myEvents`, `myRsvps`, `folders`, `myReports`, `calls`, `notifications`.

### `deleteMyAccount`

Permanently deletes the signed-in account (requires confirm: true). Deletes the account, sessions, friendships, member rows/tags, private messages, the account's reactions and OAuth tokens. Group messages are ANONYMIZED (author becomes 'Usuário excluído', content kept as group history). Groups the account created are NOT deleted (they stay with the other members, or empty if it was the only member).

**Args:** `token`: string (min 1, max 200) — obrigatório; `confirm`: boolean — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

## 3. Perfil e personalização (8)

Nome de exibição, nick (glow/cor), avatar, banner, sobre, tema, presença e perfil por servidor.

### `updateDisplayName`

Changes the signed-in account's display name (1–30 chars) and reflects it everywhere: only the account's OWN member rows in every group (keeping the role suffix) and the sender name of the messages already sent by that account. Other users' rows and messages never change.

**Args:** `token`: string (min 1, max 200) — obrigatório; `displayName`: string (min 1, max 30) — obrigatório.

**Resposta:** Objeto com: `account`.

### `updateNickStyle`

Saves the user's xat-style nick combination (glow/namecolor/namegrad/namewave + hat codes), status text, pawn effect (Purple/Pink/Blueman/Gold/AllPowers/EveryPower) and avatar photo on the user's OWN account (users.nick_code / users.status_text / users.pawn_fx — per-user since migration 0035, never the global profile row), after validating every effect against the powers the user owns. Nameglow e Namecolor são gratuitos para todos desde a 1.0.19 (como os banners na 1.0.14) — só os demais efeitos do nick exigem o power. Avatar (foto, GIF animado ou avatar padrão) é gratuito para todos.

**Args:** `nickCode`: string (max 240) — obrigatório; `statusText`: string (max 110) — obrigatório; `pawnFx`: enum("none" | "purple" | "pink" | "blueman" | "gold" | "allpowers" | "everypower") — obrigatório; `avatarUrl`: string (max 450000) — obrigatório; `token`: string (max 200) — opcional.

**Resposta:** Objeto com: `state`.

### `setAvatar`

Troca só a foto de avatar do perfil, sem mexer no nick: foto, GIF animado ou um avatar padrão ("default:<id>"). GIF animado é gratuito para todos — não precisa do power Animate. Valor vazio limpa o avatar.

**Args:** `avatarUrl`: string (max 450000) — obrigatório; `token`: string (max 200) — opcional.

**Resposta:** Objeto com: `state`.

### `setProfileBanner`

Sets MY profile banner (card background): an image (GIF included, data URL or http(s) link) or a store banner id ("banner:<id>"). A store banner can only be equipped if I own it (owned_banners). Empty clears it. Per-user since migration 0022 — the global profile row is no longer written.

**Args:** `bannerUrl`: string (max 450000) — obrigatório; `token`: string (max 200) — opcional.

**Resposta:** Objeto com: `state`.

### `setProfileAbout`

Sets MY profile "about me" text (max 200 chars). Empty clears it. Per-user since migration 0022 (users.about).

**Args:** `about`: string (max 200) — obrigatório; `token`: string (max 200) — opcional.

**Resposta:** Objeto com: `state`.

### `setTheme`

Sets the app visual theme (dark, graphite or nebula).

**Args:** `theme`: enum("dark" | "graphite" | "nebula") — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `setServerNickname`

Sets another member's nickname in a group (shown instead of their display name in that group). Admin only; an empty nickname clears it. The target must be a member.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `targetUserId`: string (min 1) — obrigatório; `nickname`: string (max 32) — obrigatório.

**Resposta:** Objeto com: `state`.

### `setMyServerProfile`

Sets my own per-server profile (nickname and avatar) in a group. Either field may be null to clear it.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `nickname`: string | null (max 32) — obrigatório; `avatarUrl`: string | null (max 450000) — obrigatório.

**Resposta:** Objeto com: `state`.

## 4. Grupos (8)

Criar, entrar, sair, apagar e administrar grupos.

### `createGroup`

Creates a new private group with its own invite code, default roles (Admin + VIP) and a main room; the supreme tier costs 2500 coins. The founder member row belongs to the creating account — a session is required.

**Args:** `name`: string (min 1, max 60) — obrigatório; `icon`: string (min 1, max 10000000) — obrigatório; `tier`: enum("standard" | "supreme") — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `groupId`, `inviteCode`, `state`.

### `joinByInvite`

Joins a private group using its invite code (a row of group_invites or the group's legacy primary code). The joining account gets its own member row in the group (with its display name) if it doesn't have one yet. Expired or exhausted invites are rejected; a temporary invite marks the member as temporary (expelled on voice disconnect while having no role other than VIP). A session is required — the invite alone grants nothing.

**Args:** `code`: string (min 1, max 40) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `groupId`, `groupName`, `temporary`, `state`.

### `leaveGroup`

Leaves a group: removes my member row, roles, per-server profile, read state and settings in that group. The only admin cannot leave (transfer the Admin role or delete the group instead). When the last member leaves, the whole group is deleted.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `state`.

### `deleteGroup`

Deletes a group and everything in it (rooms, messages, members, tags, invites, bots and dev data of the group). Only the group admin can do it.

**Args:** `groupId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `state`.

### `updateGroup`

Edits a group's name (2–60 chars) and/or icon (emoji or image — GIF included). Admin only.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `name`: string (min 2, max 60) — opcional; `icon`: string (min 1, max 10000000) — opcional; `description`: string | null (max 1024) — opcional; `bannerColor`: string | null — opcional; `features`: string[] (min 1, max 30) — opcional.

**Resposta:** Objeto com: `state`.

### `transferAdmin`

Transfers the Admin role to another member: removes my Admin role and gives it to the target. Admin only; the target must be a member. Creates the Admin role when the group has none.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `targetUserId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `state`.

### `upgradeSupreme`

Upgrades a group to Grupo Supremo for 2500 coins, activating all magics for its members. Only group members can do it.

**Args:** `groupId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `state`.

### `inviteUserToGroup`

Invites another user to a group with a private message containing the invite link. I must be a member; the target must not have blocked me.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `targetUserId`: string (min 1) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

## 5. Salas e categorias (10)

Criar/editar/apagar salas e categorias, silenciar salas e marcar leitura.

### `saveRoom`

Creates or edits a room (linked text + voice) with optional tag-restricted access. Only the group admin or a member with tag-edit permission can do it.

**Args:** `groupId`: string (min 1) — obrigatório; `roomId`: string | null — obrigatório; `name`: string (min 1, max 60) — obrigatório; `restricted`: boolean — obrigatório; `allowedTagIds`: string[] — obrigatório; `token`: string (min 1, max 200) — obrigatório; `type`: enum("text" | "announcement" | "forum" | "voice" | "stage") — opcional; `slowmodeSeconds`: number (int, min 0, max 21600) — opcional; `isSpoiler`: boolean — opcional; `topic`: string (max 1024) — opcional; `isAgeRestricted`: boolean — opcional.

**Resposta:** Objeto com: `roomId`, `state`.

### `deleteRoom`

Deletes a room and its messages; a group always keeps at least one room. Only the group admin or a member with tag-edit permission can do it.

**Args:** `groupId`: string (min 1) — obrigatório; `roomId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `state`.

### `createCategory`

Creates a room category in a group. Admin or the manageChannels role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `name`: string (min 1, max 30) — obrigatório.

**Resposta:** Objeto com: `categoryId`, `state`.

### `renameCategory`

Renames a room category. Admin or the manageChannels role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `categoryId`: string (min 1) — obrigatório; `name`: string (min 1, max 30) — obrigatório.

**Resposta:** Objeto com: `state`.

### `deleteCategory`

Deletes a room category; its rooms become uncategorized. Admin or the manageChannels role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `categoryId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `state`.

### `setRoomCategory`

Moves a room into a category (or back to uncategorized with null). Admin or the manageChannels role permission; the category must belong to the group.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `roomId`: string (min 1) — obrigatório; `categoryId`: string | null — obrigatório.

**Resposta:** Objeto com: `state`.

### `setRoomMuted`

Mutes or unmutes one room for me.

**Args:** `token`: string (min 1, max 200) — obrigatório; `roomId`: string (min 1) — obrigatório; `muted`: boolean — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `markRoomRead`

Marks one room as read for me (clears its unread badge).

**Args:** `token`: string (min 1, max 200) — obrigatório; `roomId`: string (min 1) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `markGroupRead`

Marks every room of a group as read for me.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `setCategoryCollapsed`

Syncs a category's collapsed/expanded state for me in a group (1.0.16 — Pacote 10, P1-17): the state lives on the server and comes back in getState, so another client shows the same collapse. Group members only.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `categoryId`: string (min 1) — obrigatório; `collapsed`: boolean — obrigatório.

**Resposta:** Objeto com: `collapsedCategoryIds`.

## 6. Permissões por canal e categoria (5)

Sobrescritas de permissão por sala e por categoria (modelo Negar / Padrão / Permitir).

### `setRoomOverrides`

Replaces a room's permission overwrites (roles — '@everyone' or a role id — and members, each with allow/deny lists). Editing a room's overwrites marks it as not synced with its category. Admin or the manageChannels role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `roomId`: string (min 1) — obrigatório; `overrides`: channelOverrideInput[] — obrigatório.

**Resposta:** Objeto com: `overrides`, `state`.

### `getRoomOverrides`

Returns a room's permission overwrites plus its category's overwrites and whether the room is synced with the category. Admin or the manageChannels role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `roomId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `overrides`, `categoryOverrides`, `categoryId`, `permissionsSynced`.

### `setCategoryOverrides`

Replaces a category's permission overwrites (same 3-state model as rooms) and propagates them to every room of the category that is still synced. Admin or the manageChannels role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `categoryId`: string (min 1) — obrigatório; `overrides`: channelOverrideInput[] — obrigatório.

**Resposta:** Objeto com: `overrides`, `state`.

### `getCategoryOverrides`

Returns a category's permission overwrites. Admin or the manageChannels role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `categoryId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `overrides`.

### `syncRoomPermissionsNow`

Copies the category's permission overwrites into a room and marks it as synced (the 'Sincronizar agora' button of the Discord channel editor). The room must be in a category. Admin or the manageChannels role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `roomId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `state`.

## 7. Mensagens (23)

Enviar, listar, editar, apagar, reagir, fixar, buscar, tópicos, favoritos, lembretes e encaminhamento.

### `listMessages`

Lists the persisted chat messages of one room, oldest first (with reply quotes, pins and grouped reactions). Only group members can read a room.

**Args:** `roomId`: string (min 1) — obrigatório; `limit`: number (int, positive, max 300) — opcional (padrão); `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `messages`.

### `sendMessage`

Sends a chat message to a room as the current user and persists it for everyone. Accepts text, an image (print), or both. Only group members can write in a room — membership comes from creating the group or joining via invite, never from sending a message.

**Args:** `groupId`: string (min 1) — obrigatório; `roomId`: string (min 1) — obrigatório; `text`: string (max 2000) — opcional (padrão); `image`: string | null — opcional; `token`: string (min 1, max 200) — obrigatório; `replyTo`: number (int, positive) — opcional; `threadId`: string (min 1) — opcional.

**Resposta:** Objeto com: `message`.

### `deleteMessage`

Deletes a room message, author only: the session token must belong to the account that sent the message. The message is removed from the database for everyone.

**Args:** `token`: string (min 1, max 200) — obrigatório; `messageId`: number (int, positive) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `editMessage`

Edits the text of a room message, author only: the session token must belong to the account that sent the message. An attached print is kept; the message is marked as edited and its time becomes the edit time.

**Args:** `token`: string (min 1, max 200) — obrigatório; `messageId`: number (int, positive) — obrigatório; `text`: string (min 1, max 2000) — obrigatório.

**Resposta:** Objeto com: `message`.

### `toggleReaction`

Toggles an emoji reaction on a room or PV message: any signed-in member can react; clicking again removes your own reaction.

**Args:** `token`: string (min 1, max 200) — obrigatório; `kind`: enum("room" | "pv") — obrigatório; `messageId`: number (int, positive) — obrigatório; `emoji`: string (min 1, max 8) — obrigatório.

**Resposta:** Objeto com: `ok`, `reacted`, `reactions`.

### `togglePin`

Pins or unpins a room message. The author, anyone with the pinMessages or manageMessages channel permission, or a group/app admin can pin; other members are refused (Discord: only who has 'Fixar mensagens' pins via the context menu).

**Args:** `token`: string (min 1, max 200) — obrigatório; `messageId`: number (int, positive) — obrigatório.

**Resposta:** Objeto com: `ok`, `pinned`.

### `listPinned`

Lists the pinned messages of a room, newest first. Only group members can read a room.

**Args:** `roomId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `messages`.

### `setTyping`

Typing heartbeat: marks that the signed-in user is typing in this room. The mark expires on its own after ~6 s without a new heartbeat.

**Args:** `token`: string (min 1, max 200) — obrigatório; `roomId`: string (min 1) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `listTyping`

Lists who is typing in a room right now (marks older than ~6 s are gone). Only group members can see it.

**Args:** `roomId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `typing`.

### `searchMessages`

Searches room messages, newest first (max 50), with the Discord filters: free text plus de: (author user id), em: (room id), tem: (link, anexo ou arquivo), menciona: (user id), before/after (epoch ms) and authorType (user = conta real, bot = sistema/AutoMod, sem authorId). roomId scopes to one room; without it, groupId scopes to the whole group. Only group members can search.

**Args:** `roomId`: string (min 1) — opcional; `groupId`: string (min 1) — opcional; `query`: string (max 100) — opcional; `fromUserId`: string (min 1) — opcional; `inRoomId`: string (min 1) — opcional; `has`: enum("link" | "attachment" | "file") — opcional; `mentionsUserId`: string (min 1) — opcional; `before`: number (int) — opcional; `after`: number (int) — opcional; `authorType`: enum("user" | "bot") — opcional; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `messages`.

### `linkPreview`

Fetches a link's page title, description and og:image for the chat link card. Returns only the domain + URL when the page cannot be read — never invents a title.

**Args:** `url`: string (url, min 1, max 2000) — obrigatório.

**Resposta:** Objeto com: `url`, `domain`, `title`, `description`, `image`.

### `forwardMessage`

Forwards a room or PV message to a room (as a new message, marked 'Encaminhada de …') or to a PV (as a new private message). The forwarder must be able to read the original and to write in the target.

**Args:** `kind`: enum("room" | "pv") — obrigatório; `messageId`: number (int, positive) — obrigatório; `targetType`: enum("room" | "pv") — obrigatório; `targetId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `ok`, `messageId`.

### `markMessageUnread`

Marks a room message as unread for me (moves my lastReadAt to just before that message, so the room shows the unread stripe again).

**Args:** `roomId`: string (min 1) — obrigatório; `messageId`: number (int, positive) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `listInbox`

Inbox data for the 'Não lidas' and 'Menções' tabs: rooms with unread messages (room, group, unread count, last message time) and recent messages that mention me (@displayName or @username), newest first.

**Args:** `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `unread`, `mentions`.

### `createThread`

Creates a channel thread (public or private) in a text room. Public needs the createPublicThreads channel permission, private needs createPrivateThreads (or manageThreads / group or app admin). The creator joins as the first participant.

**Args:** `groupId`: string (min 1) — obrigatório; `roomId`: string (min 1) — obrigatório; `name`: string (min 1, max 100) — obrigatório; `private`: boolean — opcional (padrão); `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `thread`.

### `listThreads`

Lists a room's channel threads, most recently active first. Private threads are only listed for their creator, participants, thread managers and group/app admins. Archived threads are excluded unless includeArchived is true.

**Args:** `roomId`: string (min 1) — obrigatório; `includeArchived`: boolean — opcional (padrão); `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `threads`.

### `archiveThread`

Archives (closes) or reopens a channel thread. The creator or anyone with manageThreads (or group/app admin) can do it.

**Args:** `threadId`: string (min 1) — obrigatório; `archived`: boolean — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `ok`, `archived`.

### `listThreadMessages`

Lists the messages inside a channel thread, oldest first (with reply quotes, pins and reactions). Only group members with access to the thread can read it.

**Args:** `threadId`: string (min 1) — obrigatório; `limit`: number (int, positive, max 300) — opcional (padrão); `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `messages`.

### `toggleFavorite`

Favorites or unfavorites a room or PV message for me (Inbox > Favoritos).

**Args:** `kind`: enum("room" | "pv") — obrigatório; `messageId`: number (int, positive) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `ok`, `favorited`.

### `listFavorites`

Lists my favorited messages (room + PV), newest first, with the original text, author, room and time.

**Args:** `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `favorites`.

### `createReminder`

Creates a reminder for a room or PV message (remindAt is epoch ms; options in the client are 1h, tomorrow, next week or a custom time). No background job: listReminders checks expiry on read.

**Args:** `kind`: enum("room" | "pv") — obrigatório; `messageId`: number (int, positive) — obrigatório; `remindAt`: number (int) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `ok`, `reminderId`.

### `listReminders`

Lists my message reminders, newest first. `due` is true when remindAt has passed (checked on read — there is no background job).

**Args:** `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `reminders`.

### `deleteReminder`

Deletes one of my message reminders.

**Args:** `reminderId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

## 8. Eventos (5)

Eventos do grupo e RSVPs.

### `listEvents`

Lists a group's events with kind, cover, location, RSVP counts and the interested users' names. `started` is true once startsAt has passed — the client shows the 'event started' notice to interested users from this read (no background job sends it).

**Args:** `groupId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `events`.

### `createEvent`

Creates a group event (name, optional room and description, start in the future). Any member can create one. kind is voice (default, in a voice room), stage (in a stage room) or external (needs a location); coverImage is an http(s) URL or embedded image.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `roomId`: string | null — opcional; `name`: string (min 1, max 80) — obrigatório; `description`: string (max 500) — opcional; `startsAt`: number (int) — obrigatório; `kind`: enum("voice" | "stage" | "external") — opcional; `location`: string (max 120) — opcional; `coverImage`: string (max 2000) — opcional.

**Resposta:** Objeto com: `eventId`, `state`.

### `updateEvent`

Edits a scheduled event (name, description, room, start, kind, cover image, location). The creator or anyone with manageEvents (or group/app admin) can edit.

**Args:** `groupId`: string (min 1) — obrigatório; `eventId`: string (min 1) — obrigatório; `name`: string (min 1, max 80) — opcional; `description`: string (max 500) — opcional; `roomId`: string | null — opcional; `startsAt`: number (int) — opcional; `kind`: enum("voice" | "stage" | "external") — opcional; `coverImage`: string | null (max 2000) — opcional; `location`: string | null (max 120) — opcional; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `ok`.

### `deleteEvent`

Deletes a group event (and its RSVPs). The creator or a group admin can do it.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `eventId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `state`.

### `rsvpEvent`

RSVPs to a group event (going or interested); 'none' removes the RSVP. Only group members can RSVP.

**Args:** `token`: string (min 1, max 200) — obrigatório; `eventId`: string (min 1) — obrigatório; `status`: enum("going" | "interested" | "none") — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

## 9. Convites (7)

Convites por código (FNF), link de convite, código personalizado do grupo e pausa de convites.

### `resolveInvite`

Resolves an invite code to the group's public preview (name, icon, member count) for the invite landing screen. Public and unauthenticated: reveals nothing else about the group and grants no access. Expired or exhausted invites resolve as invalid.

**Args:** `code`: string (min 1, max 40) — obrigatório.

**Resposta:** Objeto com: `group`.

### `regenerateInvite`

Generates a new invite code for a group, revoking ALL previous invites of the group (table rows and the legacy primary code). Only the group admin or a member with the createInvite role permission can do it.

**Args:** `groupId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `inviteCode`.

### `setVanityCode`

Sets or clears a group's custom invite code (vanity): 3–25 chars, lowercase letters, numbers and hyphens, no leading/trailing hyphen. The link becomes FNF-<code> (finfo://invite/FNF-<code> and the web /invite/FNF-<code> URL). Globally unique and must not collide with any existing FNF invite code. Admin only; null clears it.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `code`: string | null — obrigatório.

**Resposta:** Objeto com: `vanityCode`, `state`.

### `createInvite`

Creates a new invite for a group with Discord-style rules: expiry (30m/1h/6h/12h/1d/7d/never), max uses (1/5/10/25/50/100/unlimited) and temporary membership (joins with no role besides VIP are expelled on voice disconnect). Only the group admin or a member with the createInvite role permission can do it.

**Args:** `groupId`: string (min 1) — obrigatório; `expiresIn`: enum("30m" | "1h" | "6h" | "12h" | "1d" | "7d" | "never") — obrigatório; `maxUses`: literal(1) | literal(5) | literal(10) | literal(25) | literal(50) | literal(100) | null — obrigatório; `temporary`: boolean — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `invite`, `url`.

### `listInvites`

Lists the group's active invites (not expired, not exhausted) with creator, uses and expiry, plus the group's legacy primary code. Only the group admin or a member with the createInvite role permission can see it.

**Args:** `groupId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `invites`.

### `revokeInvite`

Revokes one invite by code: it stops working immediately. Revoking the group's legacy primary code rotates the primary to a fresh code so the group always has a working invite. Only the group admin or a member with the createInvite role permission can do it.

**Args:** `groupId`: string (min 1) — obrigatório; `code`: string (min 1, max 40) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `ok`, `inviteCode`.

### `pauseInvites`

Pauses invites for a group for a set time (5 min to 7 days): joinByInvite is rejected while the pause is active. Requires Administrator, kick, ban or manageGroup. One active pause per type — resolve it before pausing again.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `durationMinutes`: number (int, min 5, max 10080) — obrigatório; `reason`: string (max 500) — opcional.

**Resposta:** Objeto com: `action`.

## 10. Tags (API legada — compat com cargos) (3)

Desde a 1.0.9 as tags SÃO cargos; estas actions existem para o cliente antigo e delegam para os cargos.

### `createTag`

Creates a new tag/role in a group. Only the group admin or a member with tag-edit permission can do it.

**Args:** `groupId`: string (min 1) — obrigatório; `name`: string (min 1, max 30) — obrigatório; `color`: enum("emerald" | "sky" | "amber" | "rose" | "purple") — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `tagId`, `state`.

### `toggleMemberTag`

Assigns or removes a tag on a group member. Only the group admin or a member with tag-edit permission can do it; the Admin tag itself can only be assigned or removed by an admin.

**Args:** `groupId`: string (min 1) — obrigatório; `memberId`: string (min 1) — obrigatório; `tagId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `state`.

### `deleteTag`

Deletes a tag from a group (and its assignments to members and rooms). Only the group admin or a member with tag-edit permission can do it; the Admin tag itself can never be deleted.

**Args:** `groupId`: string (min 1) — obrigatório; `tagId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `state`.

## 11. Cargos (7)

Criar, editar, apagar, reordenar (hierarquia), atribuir e definir permissões de cargos.

### `createRole`

Creates a role in a group (name, hex color, hoist, permissions). Only the group admin or a member with the manageRoles role permission can do it; only an administrator can create a role with the administrator permission.

**Args:** `groupId`: string (min 1) — obrigatório; `name`: string (min 1, max 30) — obrigatório; `color`: string — obrigatório; `hoist`: boolean — opcional; `mentionable`: boolean — opcional; `permissions`: record<string, boolean> — opcional; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `roleId`, `state`.

### `updateRole`

Edits a role (name, hex color, hoist, position). The Admin role cannot be renamed. Only the group admin or a member with the manageRoles role permission can do it.

**Args:** `groupId`: string (min 1) — obrigatório; `roleId`: string (min 1) — obrigatório; `name`: string (min 1, max 30) — opcional; `color`: string — opcional; `hoist`: boolean — opcional; `mentionable`: boolean — opcional; `position`: number (int, min 0) — opcional; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `state`.

### `deleteRole`

Deletes a role (and its assignments to members and rooms). The Admin role can never be deleted. Only the group admin or a member with the manageRoles role permission can do it.

**Args:** `groupId`: string (min 1) — obrigatório; `roleId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `state`.

### `reorderRoles`

Reorders the group's roles (hierarchy): roleIds in order, first = highest (position 0). Only the group admin or a member with the manageRoles role permission can do it.

**Args:** `groupId`: string (min 1) — obrigatório; `roleIds`: string[] (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `state`.

### `assignRole`

Gives or removes a role on a group member (assign true/false; omitted toggles). Only the group admin or a member with the manageRoles role permission can do it, and only for roles below their highest role; the Admin role itself can only be assigned or removed by an admin. Giving any role other than the universal VIP to a temporary member makes them permanent.

**Args:** `groupId`: string (min 1) — obrigatório; `memberId`: string (min 1) — obrigatório; `roleId`: string (min 1) — obrigatório; `assign`: boolean — opcional; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `state`.

### `setRolePermissions`

Replaces a role's permissions (administrator, createInvite, manageRoles, manageChannels, kick, moveMembers, manageGroup, editTags). The Admin role always has all permissions. Only the group admin or a member with the manageRoles role permission can do it; only below their highest role, and only an administrator can grant administrator.

**Args:** `groupId`: string (min 1) — obrigatório; `roleId`: string (min 1) — obrigatório; `permissions`: record<string, boolean> — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `state`.

### `setTagPermission`

Grants or revokes a member's permission to edit tags (create/delete/assign). Only the group admin can do it.

**Args:** `groupId`: string (min 1) — obrigatório; `memberId`: string (min 1) — obrigatório; `canEditTags`: boolean — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `state`.

## 12. Moderação (13)

Expulsar, banir, castigar, auditoria, poda de membros, denúncias e mover usuário de voz.

### `kickMember`

Expels a member from a group (they can return with a new invite). Requires the kick role permission; never the owner, never yourself, never someone above your highest role. The reason is required and goes to the audit log.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `targetUserId`: string (min 1) — obrigatório; `reason`: string (min 1, max 500) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `banMember`

Bans a member from a group: their membership is removed and the ban blocks rejoining by invite until unbanMember. Requires the ban role permission; never the owner, never yourself, never someone above your highest role. The reason is required and goes to the audit log.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `targetUserId`: string (min 1) — obrigatório; `reason`: string (min 1, max 500) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `unbanMember`

Removes a group's ban so the user can join by invite again. Requires the ban role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `targetUserId`: string (min 1) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `listBans`

Lists a group's banned users with who banned them, the reason and the date. Requires the ban role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `bans`.

### `timeoutMember`

Times out a member (they can still read everything, but cannot send messages, react, join voice or share screen/video) for 60s, 5min, 10min, 1h, 1 day or 1 week. Requires the timeout role permission; never the owner, never yourself, never someone above your highest role. The reason is required and goes to the audit log. Reusable by AutoMod (Pacote 3).

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `targetUserId`: string (min 1) — obrigatório; `durationSeconds`: number (int) — obrigatório; `reason`: string (min 1, max 500) — obrigatório.

**Resposta:** Objeto com: `ok`, `timeoutUntil`.

### `removeTimeout`

Removes a member's timeout immediately. Requires the timeout role permission; same hierarchy rules as timeoutMember.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `targetUserId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `ok`, `timeoutUntil`.

### `listAuditLog`

Lists a group's audit log (newest first) with filter by action and actor plus pagination. Requires the viewAuditLog role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `action`: string (min 1, max 60) — opcional; `actorId`: string (min 1, max 80) — opcional; `limit`: number (int, min 1, max 100) — opcional; `offset`: number (int, min 0) — opcional.

**Resposta:** Objeto com: `entries`, `total`.

### `pruneMembers`

Removes inactive members in bulk (Discord prune): members with no recorded activity in the last 7 or 30 days, optionally filtered by role. Without confirm it only returns the count and a preview (the client confirms with the count); with confirm true it removes them. Never the group owner, never anyone with the administrator permission, never bots. Requires the kick role permission. One audit-log line records the whole prune.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `days`: literal(7) | literal(30) — obrigatório; `roleIds`: string[] (min 1, max 50) — opcional; `confirm`: boolean — opcional.

**Resposta:** Objeto com: `count`, `pruned`, `preview`.

### `listMembersAdmin`

Moderation view of a group's members (Discord Members page): joined date, account creation date, invite used, roles, message count, rules acceptance and manual verification (P0-8) and signals (active timeout, reports received, new account). Search, sort and filters plus pagination. Owner/admin or anyone with manageGroup/manageRoles/kick/ban/timeout.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `query`: string (max 80) — opcional; `sortBy`: enum("joined" | "accountCreated" | "messages" | "name") — opcional; `sortDir`: enum("asc" | "desc") — opcional; `filter`: enum("all" | "timedOut" | "newAccount" | "reported") — opcional; `limit`: number (int, min 1, max 100) — opcional; `offset`: number (int, min 0) — opcional.

**Resposta:** Objeto com: `members`, `total`.

### `reportServer`

Reports a group to the moderators (reason + optional details). Any member can report.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `reason`: string (min 1, max 80) — obrigatório; `details`: string (max 500) — opcional.

**Resposta:** Objeto com: `ok`, `reportId`.

### `listServerReports`

Lists a group's reports (newest first). Admin only.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `reports`.

### `resolveServerReport`

Resolves or dismisses a group's report. Admin only.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `reportId`: string (min 1) — obrigatório; `status`: enum("resolved" | "dismissed") — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `moveVoiceUser`

Moves another user to a different voice room of the group (or disconnects them with null): inserts a move/disconnect signal in their current voice room, addressed to their peer. Admin or tag-edit permission; the target must be in a voice room of this group.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `targetUserId`: string (min 1) — obrigatório; `toRoomId`: string | null — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

## 13. AutoMod (4)

Regras automáticas por grupo, checadas em `sendMessage` antes de gravar.

### `listAutomodRules`

Lists a group's AutoMod rules (seeding Discord's 4 default rules when the group has none yet). Requires the manageGroup role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `rules`.

### `createAutomodRule`

Creates an AutoMod rule: type palavras (word/phrase list), spam (mentions:N / repeat:M limits) or link (any link triggers); action block, warn or timeout (timeout needs a Discord duration). Requires the manageGroup role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `name`: string (min 1, max 60) — obrigatório; `type`: enum("palavras" | "spam" | "link") — obrigatório; `pattern`: string[] (max 100) — obrigatório; `action`: enum("block" | "warn" | "timeout") — obrigatório; `timeoutDuration`: number (int) — opcional; `enabled`: boolean — opcional.

**Resposta:** Objeto com: `rule`.

### `updateAutomodRule`

Updates an AutoMod rule (name, pattern, action, timeout duration, enabled). The type never changes. Requires the manageGroup role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `ruleId`: string (min 1) — obrigatório; `name`: string (min 1, max 60) — opcional; `pattern`: string[] (max 100) — opcional; `action`: enum("block" | "warn" | "timeout") — opcional; `timeoutDuration`: number (int) — opcional; `enabled`: boolean — opcional.

**Resposta:** Objeto com: `rule`.

### `deleteAutomodRule`

Deletes an AutoMod rule. Requires the manageGroup role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `ruleId`: string (min 1) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

## 14. Segurança e alertas (6)

Canal de alerta, limiares de rajada, pausa de DMs entre não-amigos e ações de segurança.

### `setAlertChannel`

Sets (or clears, with null) the group's alert channel: the room that receives AutoMod posts and activity-alert messages. Requires the manageGroup role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `roomId`: string | null (min 1) — obrigatório.

**Resposta:** Objeto com: `ok`, `alertChannelId`.

### `setSecuritySettings`

Configures the activity-burst thresholds: how many joins / DMs between non-friends inside a window count as a burst (defaults: 5 joins in 10 min, 10 DMs in 10 min). Requires the manageGroup role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `joinBurstThreshold`: number (int, min 2, max 100) — opcional; `joinBurstWindowMinutes`: number (int, min 1, max 1440) — opcional; `dmBurstThreshold`: number (int, min 2, max 100) — opcional; `dmBurstWindowMinutes`: number (int, min 1, max 1440) — opcional.

**Resposta:** Objeto com: `settings`.

### `getSecurityStatus`

Reads a group's security status for the banner: active burst alerts (computed from joins and DMs right now), active invite/DM pauses, thresholds and the alert channel. Only members with Administrator, kick, ban or manageGroup see the details; everyone else gets canView false.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `canView`, `alerts`, `actions`, `settings`, `alertChannelId`.

### `resolveSecurityAction`

Marks a security action (invite/DM pause) as resolved, with a required note. Requires Administrator, kick, ban or manageGroup.

**Args:** `token`: string (min 1, max 200) — obrigatório; `actionId`: string (min 1) — obrigatório; `note`: string (min 1, max 500) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `listSecurityActions`

Lists a group's security actions (pauses), newest first, including resolved ones unless activeOnly is true. Requires Administrator, kick, ban or manageGroup.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `activeOnly`: boolean — opcional.

**Resposta:** Objeto com: `actions`.

### `pauseDMs`

Pauses DMs between members of a group who are not friends for a set time (5 min to 7 days): sendPv between non-friends sharing the group is rejected while the pause is active. Requires Administrator, kick, ban or manageGroup. One active pause per type — resolve it before pausing again.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `durationMinutes`: number (int, min 5, max 10080) — obrigatório; `reason`: string (max 500) — opcional.

**Resposta:** Objeto com: `action`.

## 15. Regras do servidor e verificação (4)

Regras do grupo, aceite, verificação manual e nível de verificação.

### `setServerRules`

Replaces a group's server rules (max 16, 1-500 chars each) and its rules channel (a text room of the group, or null to clear). An empty list removes the rules gate. Requires the manageGroup role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `rules`: string[] (min 1, max 500) — obrigatório; `rulesChannelId`: string | null (min 1) — opcional.

**Resposta:** Objeto com: `rules`, `rulesChannelId`.

### `acceptServerRules`

Accepts a group's server rules for the signed-in member: sets rulesAccepted so the member can send messages, react and DM members of the group. Fails when the group has no rules configured.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `ok`, `rulesAccepted`.

### `verifyMember`

Manually verifies a member (Discord manual verification): the member no longer needs to accept the server rules. Requires moderation access and the same hierarchy as kick/ban/timeout (never yourself, never the group owner). Pass verified: false to remove the manual verification.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `targetUserId`: string (min 1) — obrigatório; `verified`: boolean — obrigatório.

**Resposta:** Objeto com: `ok`, `verified`.

### `setVerificationLevel`

Sets a group's verification level (0 None, 1 verified e-mail, 2 account created 5+ min ago, 3 member of the group 10+ min ago). Levels are cumulative, as in Discord. There is NO phone level in FinFo (FinFo does not verify phones). Requires the manageGroup role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `level`: number (int, min 0, max 3) — obrigatório.

**Resposta:** Objeto com: `verificationLevel`, `label`.

## 16. Lockout de comandos (3)

Permissões por comando de aplicativo como exceção às permissões gerais.

### `listCommandOverrides`

Lists the per-command permission overrides of a group (one command at a time). Requires the manageRoles role permission or admin.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `commandId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `overrides`.

### `setCommandOverride`

Sets a per-command permission override (allow or deny) for a role, a member or @everyone in a group. Anti-lockout: denying the owner or the app admin is rejected, and any deny that would lock out the actor themself is rejected — first explicitly allow your own role, then deny @everyone. Requires the manageRoles role permission or admin.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `commandId`: string (min 1) — obrigatório; `targetType`: enum("role" | "member" | "everyone") — obrigatório; `targetId`: string (min 1, max 100) — obrigatório; `allow`: boolean — obrigatório.

**Resposta:** Objeto com: `override`.

### `deleteCommandOverride`

Removes a per-command permission override (the command falls back to the general permissions). Requires the manageRoles role permission or admin.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `commandId`: string (min 1) — obrigatório; `targetType`: enum("role" | "member" | "everyone") — obrigatório; `targetId`: string (min 1, max 100) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

## 17. Powers e loja (7)

Catálogo de powers, compra e equipamento, banners, Coins e vitalício.

### `getPowersCatalog`

Returns the full FinFo powers store catalog (xat powers validated on the official xat wiki, with combination rules and collection requirements) and its sources.

**Args:** Sem argumentos.

**Resposta:** Objeto com: `powers`, `sources`.

### `buyMagic`

Buys a power from the FinFo store catalog with coins and equips it.

**Args:** `magicId`: string (min 1) — obrigatório; `token`: string (max 200) — opcional.

**Resposta:** Objeto com: `state`.

### `buyBanner`

Gets an animated banner from the FinFo store catalog for MY account (owned_banners). Since 1.0.14 all 85 banners are free for EVERY user (like the first-100 powers grant) — no Coins are charged and COINS_PAUSED never blocks it. Does not equip it — use setProfileBanner with "banner:<id>" to equip. Idempotent: getting a banner twice is not an error.

**Args:** `bannerId`: string (min 1, max 80) — obrigatório; `token`: string (max 200) — opcional.

**Resposta:** Objeto com: `state`.

### `buyAllPowers`

Buys every power in the FinFo store catalog that the user does not own yet, in one purchase, deducting the combined price in coins.

**Args:** `token`: string (max 200) — opcional.

**Resposta:** Objeto com: `state`, `boughtCount`, `totalSpent`.

### `equipMagic`

Equips an owned power so it styles the user's name in chat and member lists.

**Args:** `magicId`: string (min 1) — obrigatório; `token`: string (max 200) — opcional.

**Resposta:** Objeto com: `state`.

### `addCoins`

Adds coins to the user's balance (the prototype's +1000 test top-up).

**Args:** `amount`: number (int, positive, max 100000) — obrigatório.

**Resposta:** Objeto com: `coins`.

### `toggleLifetime`

Toggles the lifetime pass status; while off, owned magics stop styling the user's name outside supreme groups.

**Args:** Sem argumentos.

**Resposta:** Objeto com: `lifetimeActive`.

## 18. Chat privado (PV) (5)

Conversas privadas 1:1: listar, enviar, editar e apagar mensagens.

### `listPv`

Lists the private chat history with one member (prints, edits, replies and reactions included). With a session token, fromSelf is computed from the message author, so two accounts on the same server see the thread correctly.

**Args:** `peerId`: string (min 1) — obrigatório; `token`: string (max 200) — opcional.

**Resposta:** Objeto com: `messages`.

### `sendPv`

Sends a private message to a member and persists the thread; power codes in the text take effect only for powers the sender owns. Accepts text, a print, or both, plus an optional reply.

**Args:** `peerId`: string (min 1) — obrigatório; `text`: string (max 2000) — opcional (padrão); `image`: string | null — opcional; `replyTo`: number (int, positive) — opcional; `token`: string (max 200) — opcional.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `deletePvMessage`

Deletes a private message, author only (same rule as room chat).

**Args:** `token`: string (min 1, max 200) — obrigatório; `messageId`: number (int, positive) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `editPvMessage`

Edits the text of a private message, author only; an attached print is kept and the message is marked as edited.

**Args:** `token`: string (min 1, max 200) — obrigatório; `messageId`: number (int, positive) — obrigatório; `text`: string (min 1, max 2000) — obrigatório.

**Resposta:** Objeto com: `message`.

### `listPvThreads`

Lists recent private conversations (one per peer): peer name, last message, last message id and time, newest first.

**Args:** Sem argumentos.

**Resposta:** Objeto com: `threads`.

## 19. Amigos, notas e bloqueios (11)

Pedidos de amizade, lista de amigos, notas, apelidos de amigo e bloqueios.

### `sendFriendRequest`

Sends a friend request by username. Rejects adding yourself, unknown users and duplicated requests.

**Args:** `token`: string (min 1, max 200) — obrigatório; `username`: string (min 1, max 20) — obrigatório.

**Resposta:** Objeto com: `ok`, `toDisplayName`.

### `sendFriendRequestByUserId`

Sends a friend request by account id — o botão "Adicionar amigo" do perfil e da lista de membros. Mesmas regras do envio por nome de usuário.

**Args:** `token`: string (min 1, max 200) — obrigatório; `userId`: string (min 1, max 100) — obrigatório.

**Resposta:** Objeto com: `ok`, `toDisplayName`.

### `listFriends`

Lists accepted friends with online status (active session) and whether they are in voice right now.

**Args:** `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `friends`.

### `listFriendRequests`

Lists incoming and outgoing pending friend requests.

**Args:** `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `incoming`, `outgoing`.

### `respondFriendRequest`

Accepts or declines an incoming friend request.

**Args:** `token`: string (min 1, max 200) — obrigatório; `fromUserId`: string (min 1) — obrigatório; `accept`: boolean — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `removeFriend`

Removes an accepted friend.

**Args:** `token`: string (min 1, max 200) — obrigatório; `friendUserId`: string (min 1) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `blockUser`

Blocks or ignores another user (block also refuses their private messages, friend requests, calls and stream requests; ignore only hides them for you). Switching block/ignore replaces the row. Cannot block yourself.

**Args:** `token`: string (min 1, max 200) — obrigatório; `targetUserId`: string (min 1) — obrigatório; `kind`: enum("block" | "ignore") — obrigatório.

**Resposta:** Objeto com: `ok`, `state`.

### `unblockUser`

Removes a block or ignore on another user.

**Args:** `token`: string (min 1, max 200) — obrigatório; `targetUserId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `ok`, `state`.

### `listBlocks`

Lists users I blocked or ignored (kind block|ignore) with their display names, for the message-permissions settings tab.

**Args:** `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `blocks`.

### `setUserNote`

Saves a private note about another user (max 500 chars), shown on their profile and member card. An empty note deletes it. Cannot be about yourself; the target must be an existing user.

**Args:** `token`: string (min 1, max 200) — obrigatório; `targetUserId`: string (min 1) — obrigatório; `note`: string (max 500) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `setFriendNickname`

Saves a friend nickname for another user (max 32 chars), shown instead of their display name for you. An empty nickname deletes it. Cannot be about yourself.

**Args:** `token`: string (min 1, max 200) — obrigatório; `friendUserId`: string (min 1) — obrigatório; `nickname`: string (max 32) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

## 20. Voz e sinalização (7)

Entrar/sair da voz, heartbeat de presença, lista de participantes e sinalização WebRTC.

### `voiceJoin`

Joins a room's voice call: registers this peer's presence and returns who else is in the call. Only group members can join a room's voice.

**Args:** `roomId`: string (min 1) — obrigatório; `peerId`: string (min 1, max 80) — obrigatório; `displayName`: string (min 1, max 80) — obrigatório; `pawn`: string (min 1, max 8) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Esquema `participantsResponse` (definido em `server/src/actions.ts`).

### `voiceHeartbeat`

Keeps a voice peer's presence alive with its mute/share state and returns the room's current call participants. Only group members.

**Args:** `roomId`: string (min 1) — obrigatório; `peerId`: string (min 1, max 80) — obrigatório; `muted`: boolean — obrigatório; `sharing`: boolean — obrigatório; `video`: boolean — opcional; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Esquema `participantsResponse` (definido em `server/src/actions.ts`).

### `voiceLeave`

Leaves a room's voice call: removes the peer's presence and its pending signals. Only group members.

**Args:** `roomId`: string (min 1) — obrigatório; `peerId`: string (min 1, max 80) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `voiceParticipants`

Lists who is currently in a room's voice call (presence fresher than 25 seconds). Only group members can see it.

**Args:** `roomId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Esquema `participantsResponse` (definido em `server/src/actions.ts`).

### `signalSend`

Stores one WebRTC signaling message (offer, answer or ICE candidate) for another peer in the same voice room. Only group members.

**Args:** `roomId`: string (min 1) — obrigatório; `fromPeer`: string (min 1, max 80) — obrigatório; `toPeer`: string (min 1, max 80) — obrigatório; `kind`: enum("offer" | "answer" | "ice" | "move" | "disconnect" | "call-end") — obrigatório; `payload`: string (min 1, max 60000) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `signalSendBatch`

Stores several WebRTC signaling messages at once (offers, answers and ICE candidates), possibly for different peers in the same voice room. Same rules as signalSend.

**Args:** `roomId`: string (min 1) — obrigatório; `fromPeer`: string (min 1, max 80) — obrigatório; `signals`: array (1 a 100) de `{ toPeer, kind: "offer" | "answer" | "ice", payload }` — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `signalPoll`

Returns WebRTC signaling messages addressed to this peer in a voice room since the given signal id. With `waitMs`, holds the request until a signal arrives or the room's presence changes. Only group members.

**Args:** `roomId`: string (min 1) — obrigatório; `peerId`: string (min 1, max 80) — obrigatório; `sinceId`: number (int, min 0) — obrigatório; `token`: string (min 1, max 200) — obrigatório; `waitMs`: number (0 a 8000) — opcional; `presenceSeq`: number — opcional.

Sem `waitMs`, responde na hora e apaga o que entregou. Com `waitMs`, o sinal só é apagado quando a consulta seguinte o confirma pelo `sinceId`.

**Resposta:** Objeto com: `signals`; `presence` (esquema `participantsResponse`), só quando a presença mudou desde `presenceSeq`.

### `voiceActivity`

Holds the request until someone joins, leaves or changes state in any voice room of the group, so the channel list updates right away. Only group members.

**Args:** `groupId`: string (min 1) — obrigatório; `seq`: number — opcional; `waitMs`: number (0 a 8000) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `seq`.

### `getIceServers`

Returns the ICE servers for P2P voice: public STUN always, plus the LiveKit VPS TURN relay (short-lived credentials minted server-side) when LiveKit is configured. Any logged-in user; the TURN secret never leaves the server.

**Args:** `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `iceServers`, `turnConfigured`, `expiresAt`.

## 21. Transmissão de tela (6)

Sessões de compartilhamento (tela/vídeo) com ou sem voz, e pedidos de transmissão.

### `startShareSession`

Starts an explicit screen/video share session in a voice room without joining voice. Only group members; the session is owned by the caller (user + peer) and is what authorizes a publish token — never a generic canPublish.

**Args:** `roomId`: string (min 1) — obrigatório; `peerId`: string (min 1, max 80) — obrigatório; `kind`: enum("screen" | "video") — obrigatório; `displayName`: string (min 1, max 80) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `sessionId`, `sessions`.

### `shareHeartbeat`

Keeps a share session alive (owner only). Returns whether the session is still active.

**Args:** `sessionId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `active`.

### `endShareSession`

Ends a share session (owner only).

**Args:** `sessionId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `roomShareSessions`

Lists active (fresh) share sessions in a voice room, including sharers who are not in voice. Only group members.

**Args:** `roomId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `sessions`.

### `requestStream`

Asks another user to stream (go live): they get a stream-request notification. The target must share a group with me or be my friend, and must not have blocked me.

**Args:** `token`: string (min 1, max 200) — obrigatório; `targetUserId`: string (min 1) — obrigatório; `groupId`: string — opcional; `roomId`: string — opcional.

**Resposta:** Objeto com: `ok`, `notificationId`.

### `respondStreamRequest`

Accepts or declines a stream request notification. Only the notification owner can answer it, and only while it is pending.

**Args:** `token`: string (min 1, max 200) — obrigatório; `notificationId`: string (min 1) — obrigatório; `accept`: boolean — obrigatório.

**Resposta:** Objeto com: `ok`, `payload`.

## 22. Chamadas 1:1 (3)

Chamadas privadas entre dois usuários.

### `startCall`

Starts a 1:1 call: creates a ringing call and a call-invite notification for the other user. A ringing/accepted call between the two of us is reused instead of duplicated. The other user must not have blocked me.

**Args:** `token`: string (min 1, max 200) — obrigatório; `targetUserId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `callId`.

### `respondCall`

Accepts or declines an incoming 1:1 call. Only the callee can answer, and only while it is ringing.

**Args:** `token`: string (min 1, max 200) — obrigatório; `callId`: string (min 1) — obrigatório; `accept`: boolean — obrigatório.

**Resposta:** Objeto com: `ok`, `status`.

### `endCall`

Ends a 1:1 call (caller or callee). Best-effort: sends a call-end signal to the other party's voice peer in the call room and removes the call's voice participants.

**Args:** `token`: string (min 1, max 200) — obrigatório; `callId`: string (min 1) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

## 23. Plataforma de desenvolvedores (9)

Aplicações, segredos, tokens de bot e grupos do bot.

### `createDevApp`

Registers a developer application: generates a public client_id (finfo_...) and a client secret shown in plain text only once here. The secret is stored only as a hash.

**Args:** `name`: string (min 1, max 80) — obrigatório; `description`: string (max 500) — opcional; `iconUrl`: string (max 500) — opcional; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `app`, `clientSecret`.

### `listDevApps`

Lists the calling user's developer applications (public fields only — never secret hashes).

**Args:** `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `apps`.

### `getDevApp`

Returns one developer application (owner only).

**Args:** `appId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `app`.

### `updateDevApp`

Updates a developer application's name, description, icon or redirect URIs (owner only). Redirect URIs must be https URLs or http://localhost URLs, at most 10.

**Args:** `appId`: string (min 1) — obrigatório; `name`: string (min 1, max 80) — opcional; `description`: string (max 500) — opcional; `iconUrl`: string | null (max 500) — opcional; `redirectUris`: string[] (max 500) — opcional; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `app`.

### `regenerateDevAppSecret`

Generates a new client secret for an application (owner only). The new secret is shown in plain text only once here; the old one stops working immediately.

**Args:** `appId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `clientSecret`.

### `deleteDevApp`

Deletes a developer application and everything attached to it: authorization codes, tokens, bot memberships and the bot member rows in groups (owner only).

**Args:** `appId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `rotateBotToken`

Creates or rotates the application's bot token (owner only). The token is shown in plain text only once here; the previous bot token stops working. Bot tokens are long-lived (10 years) and authenticate as the bot, not as a user.

**Args:** `appId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `botToken`.

### `listBotGroups`

Lists the groups a bot is installed in (owner only).

**Args:** `appId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `groups`.

### `removeBotFromGroup`

Removes a bot from a group (the application owner or a group admin). Deletes the bot member row and its tags in that group.

**Args:** `appId`: string (min 1) — obrigatório; `groupId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

## 24. Comandos de aplicação (slash commands) (5)

Registrar, listar e apagar comandos de aplicação; listar e executar comandos num grupo.

### `registerDevAppCommand`

Registers a slash command for an application (owner only). Same name twice updates the command (upsert by app + name): the name must be lowercase, 1–32 chars (a-z, 0-9, _ or -), the description 1–100 chars, at most 25 options of types 3=STRING, 4=INTEGER, 5=BOOLEAN, 6=USER or 7=CHANNEL.

**Args:** `appId`: string (min 1) — obrigatório; `name`: string (min 1, max 32) — obrigatório; `description`: string (min 1, max 100) — obrigatório; `options`: unknown[] — opcional; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `command`.

### `listDevAppCommands`

Lists an application's slash commands (owner only).

**Args:** `appId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `commands`.

### `deleteDevAppCommand`

Deletes one of an application's slash commands (owner only).

**Args:** `appId`: string (min 1) — obrigatório; `commandId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `listGroupCommands`

Lists the slash commands of the bots installed in a group, for the client's '/' picker (group members only).

**Args:** `groupId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `commands`.

### `runAppCommand`

Runs a slash command in a room: creates an interaction (15 min) and delivers INTERACTION_CREATE to the bot over the gateway. The bot answers via POST /api/v1/interactions/:id/callback; the reply is what the user sees — the invocation itself posts nothing to chat. Fails with a clear error when the bot is not connected to the gateway.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `roomId`: string (min 1) — obrigatório; `commandName`: string (min 1, max 32) — obrigatório; `options`: record<string, unknown> — opcional.

**Resposta:** Objeto com: `interaction`.

## 25. Activities e Rich Presence (5)

Atividades (páginas web em iframe na voz) e presença rica.

### `registerDevAppActivity`

Registers an activity for an application (owner only): a web page (name + URL) opened in an iframe inside FinFo. Same name twice updates the activity (upsert by app + name). The URL must be https://... or http://localhost... (max 2048 chars); the name 1–60 chars.

**Args:** `appId`: string (min 1) — obrigatório; `name`: string (min 1, max 60) — obrigatório; `description`: string (max 200) — opcional; `url`: string (min 1, max 2048) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `activity`.

### `listDevAppActivities`

Lists the activities registered for an application (owner only).

**Args:** `appId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `activities`.

### `deleteDevAppActivity`

Deletes an activity of an application (owner only).

**Args:** `appId`: string (min 1) — obrigatório; `activityId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `listGroupActivities`

Lists the activities available in a group, for the voice bar's launch menu (group members only): the activities of the applications whose bot is installed in the group.

**Args:** `groupId`: string (min 1) — obrigatório; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `activities`.

### `setMyPresence`

Sets or clears the calling user's Rich Presence ({name, details?, state?}; empty body clears it). Rich presence (1.0.16 — Pacote 10, P1-19): {game?, music?} in free text — what the user chooses to share (no automatic detection, no Spotify). The presence is shown on the member list and dispatched as PRESENCE_UPDATE on the gateway to every group the user is in.

**Args:** `name`: string (max 128) — opcional; `details`: string (max 128) — opcional; `state`: string (max 128) — opcional; `game`: string (max 128) — opcional; `music`: string (max 128) — opcional; `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `presence`.

## 26. Modelos de servidor, análises e hub (8)

Modelos (templates) de servidor, análises do grupo e Central do Servidor.

### `createTemplate`

Creates a server template from a group (snapshot of categories, rooms, roles and permissions — no members, messages or invites). Requires the manageGroup role permission. Max 10 templates per group.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `name`: string (min 1, max 60) — obrigatório; `description`: string (max 500) — opcional.

**Resposta:** Objeto com: `templateId`.

### `listTemplates`

Lists a group's server templates with a preview summary (category/room/role counts) and whether the template is outdated (the source group changed since the template was created or last synced). Group members only.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `templates`.

### `getTemplatePreview`

Previews a server template before creating a group from it: the template's name/description plus the category, room and role names it will create. Group members only.

**Args:** `token`: string (min 1, max 200) — obrigatório; `templateId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `template`.

### `syncTemplate`

Re-syncs a server template with its source group (rebuilds the snapshot from the group's current categories, rooms, roles and permissions). Requires the manageGroup role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `templateId`: string (min 1) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `deleteTemplate`

Deletes a server template (the source group is untouched). Requires the manageGroup role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `templateId`: string (min 1) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `useTemplate`

Creates a new group from a server template (categories, rooms, roles and role/@everyone permission overrides — member overrides don't transfer and the new group starts empty, with me as founder/admin). The group name is chosen now; the template's name is only a label.

**Args:** `token`: string (min 1, max 200) — obrigatório; `templateId`: string (min 1) — obrigatório; `name`: string (min 2, max 60) — obrigatório.

**Resposta:** Objeto com: `groupId`, `inviteCode`, `state`.

### `getServerAnalytics`

Basic server analytics from data that already exists (no 500-member limit, no location — FinFo does not collect location and must not collect it, so the response has no location field): joins per day, messages per channel, active members and 7/30-day retention. Requires the viewAnalytics role permission or manageGroup.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `days`: literal(7) | literal(30) — opcional.

**Resposta:** Objeto com: `groupId`, `days`, `memberCount`, `totalMessages`, `activeMembers`, `joinsByDay`, `messagesByRoom`, `retention7`, `retention30`.

### `getServerHub`

Server Hub (reduced version, 1.0.16 — Pacote 10, P1-18): the group's page — description, featured members (founder first, then most active by message count) and the games people are playing right now (only what each member chose to share via Rich Presence — free text, no automatic detection). No whiteboard. Group members only.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `group`, `memberCount`, `featuredMembers`, `gamesNow`, `musicNow`.

## 27. Tag do servidor, engajamento e emojis (5)

Tag do servidor, notificação padrão/ausentes e emojis personalizados.

### `setServerTag`

Sets or clears a group's server tag (name up to 4 chars, badge emoji, hex color). Free in FinFo — Discord gates it behind boosts, which FinFo doesn't have. Requires the manageGroup role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `name`: string | null (max 4) — opcional; `badge`: string | null (max 8) — opcional; `color`: string | null — opcional.

**Resposta:** Objeto com: `state`.

### `setServerEngagement`

Sets a group's engagement settings: default notification level for members who join afterwards, AFK voice channel and AFK timeout (1/5/15/30/60 min). The automatic move to the AFK channel does not exist yet (no voice job on the server) — the channel and timeout are stored and shown. Requires the manageGroup role permission.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `defaultNotifications`: enum("all" | "mentions" | "none") — opcional; `afkChannelId`: string | null (min 1) — opcional; `afkTimeoutMinutes`: literal(1) | literal(5) | literal(15) | literal(30) | literal(60) — opcional.

**Resposta:** Objeto com: `state`.

### `listCustomEmojis`

Lists a group's custom emojis (name + image). Any group member can list; managing them needs manageExpressions or manageGroup. Chat use of custom emojis arrives in 1.1.0 — this is management only.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `emojis`.

### `createCustomEmoji`

Uploads a custom emoji for a group (name 2-32 chars [a-z0-9_], image as data URL up to 256 KB, max 50 per group). Requires manageExpressions or manageGroup. No paywall — the group's own emojis are free for members.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `name`: string (min 2, max 32) — obrigatório; `imageUrl`: string (min 1, max 400000) — obrigatório.

**Resposta:** Objeto com: `emoji`.

### `deleteCustomEmoji`

Deletes a group's custom emoji. Requires manageExpressions or manageGroup.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `emojiId`: string (min 1) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

## 28. Pastas de grupos (6)

Pastas para organizar os grupos na barra lateral.

### `createGroupFolder`

Creates a group folder for me (organizes my group list). Optional color (hex #rrggbb) tints the folder button on the rail.

**Args:** `token`: string (min 1, max 200) — obrigatório; `name`: string (min 1, max 30) — obrigatório; `color`: string | null — opcional.

**Resposta:** Objeto com: `folderId`.

### `setGroupFolderColor`

Sets or clears the color of one of my group folders (hex #rrggbb, or null for the default gray). Only the owner can do it.

**Args:** `token`: string (min 1, max 200) — obrigatório; `folderId`: string (min 1) — obrigatório; `color`: string | null — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `markFolderRead`

Marks every room of every group in one of my folders as read (clears the folder's unread badge). Only the owner can do it.

**Args:** `token`: string (min 1, max 200) — obrigatório; `folderId`: string (min 1) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `renameGroupFolder`

Renames one of my group folders. Only the owner can do it.

**Args:** `token`: string (min 1, max 200) — obrigatório; `folderId`: string (min 1) — obrigatório; `name`: string (min 1, max 30) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `deleteGroupFolder`

Deletes one of my group folders (its items go away; the groups keep existing, without a folder). Only the owner can do it.

**Args:** `token`: string (min 1, max 200) — obrigatório; `folderId`: string (min 1) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `moveGroupToFolder`

Moves a group into one of my folders (null removes it from any folder). I must be a member of the group and the folder (when given) must be mine.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `folderId`: string | null — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

## 29. Notificações e silenciamentos (5)

Notificações do usuário, silenciamento de grupos e canais silenciados ocultos.

### `listNotifications`

Lists my pending notifications, newest first (max 20).

**Args:** `token`: string (min 1, max 200) — obrigatório.

**Resposta:** Objeto com: `notifications`.

### `dismissNotification`

Dismisses one of my notifications (status dismissed). Only the owner can dismiss it.

**Args:** `token`: string (min 1, max 200) — obrigatório; `notificationId`: string (min 1) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `setGroupMute`

Mutes a group for me until a timestamp (null clears the mute).

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `mutedUntil`: number | null (int) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `setGroupNotifications`

Sets my notification level for a group: all, mentions only, or none. Optionally also sets suppressRoleMentions (when true, role pings and @everyone/@here don't reach the Mentions tab of this group).

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `level`: enum("all" | "mentions" | "none") — obrigatório; `suppressRoleMentions`: boolean — opcional.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `setHideMutedChannels`

Hides or shows muted channels of a group for me.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `hide`: boolean — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

## 30. Entrada no servidor — onboarding, solicitação e boas-vindas (11)

Onboarding, perguntas de entrada, solicitação de membros e canal de boas-vindas.

### `setOnboarding`

Configures a group's onboarding: default channels + customization questions whose answers grant channels and/or roles. Requires Manage Server + Manage Roles (or admin). Replaces the whole configuration; answers to removed questions are pruned, the rest is kept.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `defaultChannels`: string[] (max 50) — opcional (padrão); `questions`: object{id, question, askBeforeJoin, allowMultiple, required, answers}[] (min 1, max 200) — opcional (padrão).

**Resposta:** Objeto com: `defaultChannels`, `questions`.

### `listOnboarding`

Lists a group's onboarding configuration with my answers. Group members only.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `defaultChannels`, `questions`.

### `submitOnboarding`

Answers onboarding questions (at join time or later, in 'Canais e Cargos'). The chosen answers grant their channels and roles; un-chosen previous grants are removed. Required 'ask before join' questions are what make myOnboardingPending true until answered — the client blocks finishing the flow without them, the server does not block chat.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `answers`: object{questionId, answerIds}[] (min 1, max 6) — opcional (padrão).

**Resposta:** Objeto com: `state`.

### `setJoinMode`

Sets a group's entry mode: invite_only (default) or request (join requests with questions, approved by an admin or someone with Kick). Requires Manage Server or admin.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `mode`: enum("invite_only" | "request") — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `listJoinQuestions`

Lists a group's join-request questions, in order. Group members only.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `questions`.

### `setJoinQuestions`

Replaces a group's join-request questions (max 10, each 1-200 chars; empty clears them). Requires Manage Server or admin.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `questions`: string[] (min 1, max 200) — opcional (padrão).

**Resposta:** Objeto com: `questions`.

### `getJoinForm`

Public join form for an invite code: group preview + entry mode + join-request questions (when the group requires requests). Like resolveInvite — reveals nothing else and grants no access.

**Args:** `code`: string (min 1, max 40) — obrigatório.

**Resposta:** Objeto com: `groupId`, `groupName`, `icon`, `memberCount`, `joinMode`, `questions`.

### `requestToJoin`

Requests to join a group in 'request' mode, answering its questions (one non-empty answer per question, max 500 chars each). Banned users cannot request; members and duplicate pending requests are rejected. Reviewers are notified.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `answers`: string[] (min 1, max 500) — opcional (padrão).

**Resposta:** Objeto com: `requestId`, `status`.

### `listJoinRequests`

Lists a group's join requests (pending first, then reviewed, newest first). Admin or Kick permission only.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `requests`.

### `reviewJoinRequest`

Approves or rejects a pending join request. Approving adds the user as a member (with VIP, system + welcome messages) and notifies them; rejecting notifies them too. Admin or Kick permission only.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `requestId`: string (min 1) — obrigatório; `approve`: boolean — obrigatório.

**Resposta:** Objeto com: `status`.

### `setWelcomeSettings`

Sets a group's welcome + system channels and the editable welcome message ({user} becomes the joiner's name; empty/null keeps the default). Requires Manage Server or admin.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `welcomeChannelId`: string | null — obrigatório; `systemChannelId`: string | null — obrigatório; `welcomeMessage`: string | null (max 500) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

## 31. Webhooks (4)

Gestão de webhooks do grupo (o POST de entrega vive em `server.ts`, não é uma action).

### `listWebhooks`

Lists a group's webhooks (name, channel, creator, token — the token is part of the URL the client copies). Requires Manage Webhooks or admin.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `webhooks`.

### `createWebhook`

Creates a webhook in a text channel of the group (max 50 per group, like Discord). Requires Manage Webhooks or admin. Returns the webhook with its token — the client builds the URL /webhooks/:id/:token.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `channelId`: string (min 1) — obrigatório; `name`: string (min 1, max 80) — obrigatório; `avatar`: string | null (max 2000) — opcional.

**Resposta:** Objeto com: `webhook`.

### `updateWebhook`

Renames a webhook, moves it to another text channel or changes its avatar. Requires Manage Webhooks or admin.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `webhookId`: string (min 1) — obrigatório; `name`: string (min 1, max 80) — opcional; `channelId`: string (min 1) — opcional; `avatar`: string | null (max 2000) — opcional.

**Resposta:** Objeto com: `webhook`.

### `deleteWebhook`

Deletes a webhook (its URL stops working immediately). Requires Manage Webhooks or admin.

**Args:** `token`: string (min 1, max 200) — obrigatório; `groupId`: string (min 1) — obrigatório; `webhookId`: string (min 1) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

## 32. Canais de palco e spoiler (9)

Palco (oradores/plateia, mãos levantadas) e opt-in de spoiler por sala.

### `getStageState`

Reads a stage channel's state: topic, live, whether hand-raises are enabled, speakers, hand-raises and audience (fresh voice participants minus speakers). Includes the fixed FinFo limits (50 with video/screen, 10000 audio-only).

**Args:** `token`: string (min 1, max 200) — obrigatório; `roomId`: string (min 1) — obrigatório.

**Resposta:** Objeto com: `roomId`, `topic`, `live`, `requestsEnabled`, `speakers`, `handRaises`, `audience`, `limits`, `amSpeaker`, `amModerator`.

### `setStageTopic`

Sets a stage channel's topic (shown at the top of the channel list while live). Stage moderator only.

**Args:** `token`: string (min 1, max 200) — obrigatório; `roomId`: string (min 1) — obrigatório; `topic`: string (max 200) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `setStageLive`

Starts or ends a stage (live badge + topic shown). Stage moderator only.

**Args:** `token`: string (min 1, max 200) — obrigatório; `roomId`: string (min 1) — obrigatório; `live`: boolean — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `setStageRequests`

Enables or disables hand-raises on a stage. Stage moderator only.

**Args:** `token`: string (min 1, max 200) — obrigatório; `roomId`: string (min 1) — obrigatório; `enabled`: boolean — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `raiseHand`

Raises my hand on a stage to ask to speak. I must be in the stage's voice (audience) and hand-raises must be enabled. Speakers and moderators don't raise hands — they already speak.

**Args:** `token`: string (min 1, max 200) — obrigatório; `roomId`: string (min 1) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `lowerHand`

Lowers my raised hand on a stage.

**Args:** `token`: string (min 1, max 200) — obrigatório; `roomId`: string (min 1) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `inviteToSpeak`

Invites an audience member to speak on a stage (moves them to speakers and clears their hand-raise). Stage moderator only; the target must be in the stage's voice.

**Args:** `token`: string (min 1, max 200) — obrigatório; `roomId`: string (min 1) — obrigatório; `userId`: string (min 1) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `moveToAudience`

Moves a speaker back to the audience on a stage. Stage moderator only. Moderators always speak — moving one requires removing their moderator permission first.

**Args:** `token`: string (min 1, max 200) — obrigatório; `roomId`: string (min 1) — obrigatório; `userId`: string (min 1) — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

### `setSpoilerOptIn`

Opts me in (or out) of a spoiler channel: after opting in, the client renders the channel's content. The room must be flagged as a spoiler channel.

**Args:** `token`: string (min 1, max 200) — obrigatório; `roomId`: string (min 1) — obrigatório; `optIn`: boolean — obrigatório.

**Resposta:** Esquema `okResponse` (definido em `server/src/actions.ts`).

---

Fonte: `server/src/actions.ts` (`export const Actions`), versão 1.0.20,
extraído em 2026-12-11. Verificação de cobertura: 223/223 actions do
objeto `Actions` documentadas, sem faltantes.