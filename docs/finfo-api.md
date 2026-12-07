# FinFo API — Plataforma de Desenvolvedores

Documentação da API do FinFo para aplicações de terceiros: Portal do
Desenvolvedor, OAuth2, bots, API REST v1, gateway em tempo real,
slash commands, Activities e Rich Presence.

Base URL nos exemplos: `https://finfo.rtsystems.app` (ou o endereço do seu
servidor local, ex. `http://127.0.0.1:3000`).

> Segurança: segredos de cliente e tokens de bot são mostrados em claro
> **uma única vez** — na criação ou na regeneração. O servidor guarda só
> o hash SHA-256. Nunca commite um segredo nem o coloque numa URL pública.

---

## Fase 1 — Portal do Desenvolvedor + OAuth2 + bots

### 1.1. Aplicações

Uma aplicação é registrada no Portal do Desenvolvedor (botão
**🧑‍💻 Desenvolvedor** no topo do app) e recebe:

- `id` — identificador interno da aplicação;
- `client_id` — identificador público, com prefixo `finfo_`;
- `client_secret` — credencial privada, mostrada uma vez só;
- `redirect_uris` — endereços exatos que podem receber o código OAuth2
  (`https://…` em qualquer host, ou `http://localhost…` para testes).

As ações abaixo usam o protocolo de actions do FinFo (`POST /actions`
com `{ "action": ..., "args": { ..., "token": "<sessão>" } }`).

| Ação | Argumentos | Retorno |
| --- | --- | --- |
| `createDevApp` | `name`, `description?`, `iconUrl?` | `{ app, clientSecret }` — o segredo em claro, só aqui |
| `listDevApps` | — | `{ apps: [...] }` — só campos públicos, nunca o hash do segredo |
| `getDevApp` | `appId` | `{ app }` (só o dono) |
| `updateDevApp` | `appId`, `name?`, `description?`, `iconUrl?`, `redirectUris?` | `{ app }` (só o dono) |
| `regenerateDevAppSecret` | `appId` | `{ clientSecret }` — em claro, só aqui; o antigo morre na hora |
| `deleteDevApp` | `appId` | `{ ok: true }` — apaga códigos, tokens, memberships e os bots |
| `rotateBotToken` | `appId` | `{ botToken }` — em claro, só aqui; o anterior morre na hora |
| `listBotGroups` | `appId` | `{ groups: [{ id, name, icon }] }` |
| `removeBotFromGroup` | `appId`, `groupId` | `{ ok: true }` — dono da aplicação ou admin do grupo |

`redirectUris`: no máximo 10, cada um com no máximo 500 caracteres, e
só `https://…` ou `http://localhost…` (com `127.0.0.1` e `[::1]` também
valendo como localhost). Qualquer outro endereço é rejeitado.

Exemplo — criar uma aplicação:

```bash
curl -s -X POST $BASE/actions -H 'content-type: application/json' \
  -d '{"action":"createDevApp","args":{"name":"Meu Bot","token":"<sessao>"}}'
# {"data":{"app":{"id":"app-...","clientId":"finfo_...","redirectUris":[], ...},
#          "clientSecret":"<guarde este valor, ele não aparece de novo>"}}
```

### 1.2. Scopes

| Scope | O que a aplicação pode fazer |
| --- | --- |
| `identify` | Ver o perfil básico do usuário (id, nome de usuário, nome de exibição) |
| `groups.read` | Ver a lista de grupos do usuário |
| `groups.join` | Adicionar o usuário a grupos (só com consentimento) |
| `messages.read` | Ler mensagens das salas dos grupos do usuário |
| `messages.write` | Enviar mensagens em nome do usuário |
| `members.read` | Ver a lista de membros dos grupos do usuário |
| `bot` | Adicionar o bot da aplicação a um grupo (o bot vira um membro) |

Scopes desconhecidos são rejeitados na autorização. Não existe scope
de e-mail na Fase 1: o `identify` é mínimo por desenho.

### 1.3. Fluxo OAuth2 — authorization code

1. A aplicação manda o usuário para a tela de consentimento:

```
GET /oauth2/authorize?client_id=finfo_...&response_type=code
  &redirect_uri=https://seu-app.com/auth/callback
  &scope=identify%20groups.read&state=<nonce-aleatorio>
  &session=<token-da-sessao-FinFo>
```

O parâmetro `session` é o token da sessão do usuário no FinFo (o
Portal do Desenvolvedor monta o link assim; sem sessão válida, a tela
pede login). O `redirect_uri` precisa estar cadastrado na aplicação,
senão a tela mostra erro 400.

2. O usuário vê o nome da aplicação, os scopes pedidos (com a descrição
de cada um) e escolhe **Autorizar** ou **Negar**. A tela é protegida
contra CSRF com um nonce de uso único em cookie HttpOnly.

3. Autorizado, o FinFo redireciona de volta:

```
https://seu-app.com/auth/callback?code=<codigo>&state=<mesmo-state>
```

O `code` é de uso único e vale 10 minutos. Negado, volta com
`?error=access_denied&state=...`. O `state` precisa ser conferido pela
aplicação (é o mesmo valor enviado no passo 1).

4. A aplicação troca o código por tokens (auth Basic ou no corpo):

```bash
curl -s -X POST $BASE/oauth2/token \
  -u 'finfo_...:<client_secret>' \
  -d 'grant_type=authorization_code' \
  -d 'code=<codigo>' \
  -d 'redirect_uri=https://seu-app.com/auth/callback'
```

Resposta:

```json
{
  "access_token": "<token>",
  "token_type": "Bearer",
  "expires_in": 3600,
  "refresh_token": "<token>",
  "scope": "identify groups.read"
}
```

O access token vale 1 hora; o refresh token vale 30 dias e é rotacionado
a cada uso (o antigo morre junto).

### 1.4. Renovar o access token

```bash
curl -s -X POST $BASE/oauth2/token \
  -u 'finfo_...:<client_secret>' \
  -d 'grant_type=refresh_token' \
  -d 'refresh_token=<refresh_token>'
```

Resposta igual à da troca de código, com access e refresh novos. Usar o
mesmo refresh duas vezes falha com `invalid_grant`.

### 1.5. Client credentials (token da aplicação, sem usuário)

```bash
curl -s -X POST $BASE/oauth2/token \
  -u 'finfo_...:<client_secret>' \
  -d 'grant_type=client_credentials' \
  -d 'scope=groups.read'
```

Devolve só `access_token` (1 h, sem refresh, sem usuário). O scope
pedido precisa ser um subconjunto dos scopes conhecidos (o scope `bot`
não vale aqui).

### 1.6. Quem é este token — GET /oauth2/@me

```bash
curl -s $BASE/oauth2/@me -H 'Authorization: Bearer <access_token>'
```

```json
{
  "user": { "id": "usr-...", "username": "fulano", "displayName": "Fulano" },
  "app": { "id": "app-...", "name": "Meu Bot" },
  "scopes": ["identify", "groups.read"],
  "bot": false
}
```

`user` é `null` em tokens de aplicação (client credentials) e de bot.
Token inválido ou expirado responde `401 { "error": "invalid_token" }`.

Erros do token endpoint seguem o formato OAuth2
(`{ "error": "invalid_client" | "invalid_grant" | "invalid_request" |
"unsupported_grant_type", "error_description": "..." }`, HTTP 400/401) —
não o formato `{ error: string }` das actions.

### 1.7. Bots — instalar num grupo

O bot é instalado pelo fluxo OAuth2 com o scope `bot` e um `group_id`:

```
GET /oauth2/authorize?client_id=finfo_...&response_type=code
  &redirect_uri=https://seu-app.com/auth/callback
  &scope=identify%20bot&state=<nonce>
  &group_id=<id-do-grupo>&session=<sessao>
```

Quem autoriza precisa ser **admin do grupo** (ter a tag Admin). Ao
autorizar, além do código, o bot é instalado: uma linha em
`bot_memberships` e uma linha de membro no grupo (id `bot-<appId>`,
peão 🤖, sem conta de usuário). O Portal do Desenvolvedor monta esse
link (escolha do grupo + scopes) e mostra os grupos com o bot instalado,
com botão para remover.

O token do bot vem da ação `rotateBotToken` (seção 1.1). Ele é
longo (10 anos), autentica como o bot — não como um usuário — e vale no
`/oauth2/@me` (responde `user: null, bot: true`):

```bash
curl -s $BASE/oauth2/@me -H 'Authorization: Bearer <bot_token>'
# {"user": null, "app": {...}, "scopes": ["bot"], "bot": true}
```

Remover o bot do grupo apaga a linha de membro e as tags dele naquele
grupo (`removeBotFromGroup`, ou o link de remoção no portal). Apagar a
aplicação remove o bot de todos os grupos.

### 1.8. O que NÃO está na Fase 1

- API REST `/api/v1` (mensagens, grupos, membros) — Fase 2 (abaixo).
- Gateway WebSocket em tempo real — Fase 3.
- Slash commands / interações — Fase 3.
- Activities e Rich Presence — Fase 4 (seção 4 abaixo).
- Revogação de token por endpoint — o refresh morre na rotação; para
  revogar tudo, regenere o segredo ou apague a aplicação.

---

## Fase 2 — REST API v1

Rotas versionadas sob `/api/v1`, com autenticação `Bearer` (access
tokens OAuth2 de usuário da Fase 1 e tokens de bot). Todas respondem
JSON. Erros seguem o estilo do Discord: `{ "code": <http>, "message":
"..." }` com o status HTTP correspondente.

| HTTP | Quando |
| --- | --- |
| 400 | Validação (nome fora de 1–60, texto > 2000, imagem inválida, `limit` fora de 1–200, corpo sem texto nem imagem) |
| 401 | Sem token, token inválido ou expirado |
| 403 | Token sem o scope pedido, bot tentando criar grupo/sala, não-admin criando sala, apagar mensagem alheia |
| 404 | Grupo, sala, mensagem ou usuário fora do alcance do token (sem revelar se existe) ou rota desconhecida |
| 429 | Rate limit (abaixo) |
| 500 | Erro interno |

### 2.1. Autenticação e identidade

```
Authorization: Bearer <access_token>
```

- **Token de usuário** (authorization code / refresh): autentica como
  o usuário que autorizou. Só vê os grupos em que ele é membro.
- **Token de bot** (`rotateBotToken`): autentica como o bot da
  aplicação. Só vê/age nos grupos em que o bot foi instalado
  (`bot_memberships`). O token de bot guarda só o scope `bot` no banco;
  para os endpoints, `bot` vale como `groups.read`, `messages.read`,
  `messages.write` e `members.read` **dentro desses grupos** — um bot
  não cria grupos nem salas, nunca é admin e só apaga as próprias
  mensagens.
- **Token de aplicação** (client credentials, sem usuário): identifica
  a aplicação (`/users/@me` devolve a própria aplicação) e não vê
  nenhum grupo; não cria grupos nem salas e não apaga mensagens.

O e-mail **nunca** é devolvido pela API v1.

### 2.2. Rate limit

Balde em memória por token: **120 requisições por minuto**. Passou do
limite, a resposta é `429 { "code": 429, "message": "..." }` com o
header `Retry-After` (segundos até liberar). O limite só conta
requisições autenticadas; `GET /api/v1/gateway` (sem auth) não entra
no balde.

### 2.3. Endpoints

#### GET /api/v1/gateway — descoberta do gateway (sem auth)

```bash
curl -s $BASE/api/v1/gateway
# {"url":"wss://finfo.rtsystems.app/gateway"}
```

É o endereço do WebSocket da Fase 3. Na Fase 2, o `wss://…/gateway`
ainda não aceita conexões — só a descoberta existe.

#### GET /api/v1/users/@me — quem é este token

Sem scope além de um token válido.

```bash
curl -s $BASE/api/v1/users/@me -H "Authorization: Bearer <token>"
# usuário: {"id":"usr-...","username":"fulano","displayName":"Fulano"}
# bot:     {"id":"bot-app-...","username":"Meu Bot","displayName":"Meu Bot","bot":true}
```

#### GET /api/v1/users/:id — perfil público de outro usuário

Só responde se o solicitante compartilhar pelo menos um grupo com o
alvo (ou for ele mesmo); senão, 404 — sem revelar se o usuário existe.

```bash
curl -s $BASE/api/v1/users/usr-... -H "Authorization: Bearer <token>"
# {"id":"usr-...","username":"fulano","displayName":"Fulano"}
```

#### GET /api/v1/groups — grupos do solicitante

Scope `groups.read`. Usuário: os grupos em que é membro. Bot: os
grupos em que está instalado. Aplicação: lista vazia.

```bash
curl -s $BASE/api/v1/groups -H "Authorization: Bearer <token>"
# [{"id":"grp-...","name":"Cidadela","icon":"🛡️","isSupreme":false}]
```

#### POST /api/v1/groups — criar um grupo

Scope `groups.read`. **Só token de usuário** (bot e aplicação recebem
403). Cria um grupo standard (sem custo em Coins): o criador vira
fundador (tags Admin + VIP) e ganha a Sala Principal.

```bash
curl -s -X POST $BASE/api/v1/groups -H "Authorization: Bearer <token>" \
  -H 'content-type: application/json' -d '{"name":"Meu Grupo","icon":"🚀"}'
# {"id":"grp-...","name":"Meu Grupo","icon":"🚀","inviteCode":"FNF-XXXX-00","isSupreme":false}
```

`name`: 1–60 caracteres. `icon`: opcional, 1–8 caracteres
(padrão 🛡️).

#### GET /api/v1/groups/:id — um grupo

Scope `groups.read` + ser membro. Devolve também o `inviteCode` (só
membros chegam aqui) e o `memberCount`.

```bash
curl -s $BASE/api/v1/groups/grp-... -H "Authorization: Bearer <token>"
# {"id":"grp-...","name":"Cidadela","icon":"🛡️","isSupreme":false,
#  "inviteCode":"FNF-XXXX-00","memberCount":5}
```

#### GET /api/v1/groups/:id/members — membros do grupo

Scope `members.read` + ser membro. `userId` é só o id (nunca e-mail);
linhas de bot trazem `isBot: true` e `userId: null`. Cada membro traz
também a presença atual (`presence: {name, details, state}` ou `null`
— Fase 4; bots nunca têm presença na v1).

```bash
curl -s $BASE/api/v1/groups/grp-.../members -H "Authorization: Bearer <token>"
# [{"id":"mem-usr-...","name":"Fulano (Fundador)","pawn":"👑","isBot":false,"userId":"usr-...",
#   "presence":{"name":"Jogo da Velha","details":"Você 2 × 1 FinFo","state":"Jogando"}},
#  {"id":"bot-app-...","name":"Meu Bot","pawn":"🤖","isBot":true,"userId":null,"presence":null}]
```

#### GET /api/v1/groups/:id/rooms — salas do grupo

Scope `groups.read` + ser membro.

```bash
curl -s $BASE/api/v1/groups/grp-.../rooms -H "Authorization: Bearer <token>"
# [{"id":"room-...","name":"Sala Principal","restricted":false}]
```

#### POST /api/v1/groups/:id/rooms — criar uma sala

Scope `groups.read` + ser membro + **ser admin do grupo** (tag Admin).
Bots recebem 403 (nunca são admins na v1). `name`: 1–60 caracteres.

```bash
curl -s -X POST $BASE/api/v1/groups/grp-.../rooms -H "Authorization: Bearer <token>" \
  -H 'content-type: application/json' -d '{"name":"anúncios"}'
# {"id":"room-...","groupId":"grp-...","name":"anúncios","restricted":false}
```

#### GET /api/v1/rooms/:id/messages — mensagens da sala

Scope `messages.read` + ser membro do grupo da sala. Query `?limit=`
(padrão 50, 1–200). Devolve as `limit` mensagens **mais recentes em
ordem cronológica** (id crescente). `createdAt` em ISO 8601.

```bash
curl -s "$BASE/api/v1/rooms/room-.../messages?limit=10" -H "Authorization: Bearer <token>"
# [{"id":42,"senderId":"mem-usr-...","senderName":"Fulano","pawn":"👑",
#   "text":"olá","image":null,"edited":false,
#   "createdAt":"2026-12-07T10:00:00.000Z","usedPowers":[]}]
```

#### POST /api/v1/rooms/:id/messages — enviar uma mensagem

Scope `messages.write` + ser membro do grupo da sala. A mensagem é
escrita na mesma tabela `messages` do chat normal (e aparece nele);
o gateway da Fase 3 a despacha como `MESSAGE_CREATE` para quem está
conectado no grupo.

```bash
curl -s -X POST $BASE/api/v1/rooms/room-.../messages -H "Authorization: Bearer <token>" \
  -H 'content-type: application/json' -d '{"text":"olá, pessoal!"}'
# {"id":43,"senderId":"mem-usr-...","senderName":"Fulano","pawn":"👑",
#   "text":"olá, pessoal!","image":null,"edited":false,
#   "createdAt":"2026-12-07T10:01:00.000Z","usedPowers":[]}
```

- Remetente: a linha de membro do usuário (nome/peão dela) ou, para o
  bot, a linha do bot (nome da aplicação, peão 🤖).
- `text`: até 2000 caracteres. `image`: data URL
  `data:image/(png|jpeg|gif|webp);base64,…` de até ~2 MB (mesma regra
  do print no chat). Pelo menos um dos dois é obrigatório.
- Códigos de powers no texto só entram em `usedPowers` se o remetente
  possuir o power (em Grupo Supremo, todos valem) — mesma regra do
  `sendMessage`. **Bots não possuem powers**: os códigos ficam como
  texto puro e `usedPowers` vem vazio.
- Salas restritas: mesma regra do chat normal — sem a Tag exigida, o
  envio é 403 (bots não têm tags).
- `authorId` gravado: o id da conta (usuário) ou `NULL` (bot).

#### DELETE /api/v1/rooms/:id/messages/:messageId — apagar uma mensagem

Scope `messages.write` + ser membro do grupo da sala. Pode apagar o
**autor** da mensagem ou um **admin do grupo**. Um bot só apaga as
próprias mensagens, nunca as dos outros. Mensagem de outra sala (ou
inexistente) responde 404.

```bash
curl -s -X DELETE $BASE/api/v1/rooms/room-.../messages/43 -H "Authorization: Bearer <token>"
# {"ok":true}
```

### 2.4. O que NÃO está na Fase 2

- Slash commands / interações — Fase 3.
- Activities e Rich Presence — Fase 4 (seção 4 abaixo).
- Editar mensagens pela API v1 (só enviar e apagar).
- Revogação de token por endpoint — ver a seção 1.8.

> O gateway WebSocket, listado aqui como pendente na Fase 2, foi
> entregue na Fase 3 (seção 3 abaixo): `MESSAGE_CREATE` e os demais
> eventos já são despachados a partir da mesma tabela `messages`.

---

## Fase 3 — Gateway em tempo real + slash commands

### 3.1. Gateway WebSocket (`/gateway`)

Eventos em tempo real via WebSocket, JSON só, sem compressão, sem
sharding. Descubra a URL com `GET /api/v1/gateway` (sem auth):

```bash
curl -s $BASE/api/v1/gateway
# {"url":"wss://finfo.rtsystems.app/gateway"}   (ws:// em origem http local)
```

#### Ciclo de vida

1. **Conectar** → o servidor envia **Hello (op 10)**:
   `{"op":10,"d":{"heartbeat_interval":30000}}`.
2. **Identify (op 2)** com o token (bot ou Bearer de usuário):
   `{"op":2,"d":{"token":"<token>"}}`. Token de aplicação (client
   credentials, sem usuário) não identifica ninguém: **Invalid
   Session (op 9)** + fechamento. Token válido → **Ready** (dispatch
   op 0, `t:"READY"`):
   ```json
   {"op":0,"t":"READY","s":12,"d":{"session_id":"sess-...",
     "user":{"id":"bot-app-...","username":"Meu Bot","displayName":"Meu Bot","bot":true},
     "groups":["grp-..."]}}
   ```
   `groups` são só os grupos que a identidade vê (usuário: onde tem
   linha de membro; bot: onde foi instalado).
3. **Heartbeat (op 1)** a cada `heartbeat_interval`, com o último
   `seq` recebido: `{"op":1,"d":12}` → **Heartbeat ACK (op 11)**.
   Quem não recebe ACKs reconecta (lado do cliente; o servidor só
   responde).
4. **Dispatch (op 0)**: `{"op":0,"t":"<EVENTO>","s":13,"d":{...}}`.
5. **Resume (op 6)** após uma queda:
   `{"op":6,"d":{"token":"<token>","session_id":"sess-...","seq":12}}`.
   Se a sessão ainda existir em memória (5 min após o disconnect), o
   servidor reanexa a conexão, repete os eventos perdidos (seq maior
   que o informado, só os que a identidade pode ver) e envia um
   dispatch `t:"RESUMED"`. Senão, **op 9** + fechamento. Resume é
   **best-effort em memória na v1**: um restart do servidor mata as
   sessões e o cliente precisa identificar de novo.

#### Opcodes

| Op | Nome | Direção | Descrição |
| --- | --- | --- | --- |
| 0 | Dispatch | servidor → cliente | Um evento (`t` + `s` + `d`) |
| 1 | Heartbeat | cliente → servidor | `{d: último seq}` |
| 2 | Identify | cliente → servidor | `{d: {token, intents?}}` (`intents` aceito e ignorado na v1) |
| 6 | Resume | cliente → servidor | `{d: {token, session_id, seq}}` |
| 7 | Reconnect | — | Reservado; o servidor não o envia na v1 |
| 9 | Invalid Session | servidor → cliente | Token/sessão inválidos; a conexão fecha |
| 10 | Hello | servidor → cliente | `{d: {heartbeat_interval: 30000}}` |
| 11 | Heartbeat ACK | servidor → cliente | `{d: null}` |

#### Catálogo de eventos

Uma conexão só recebe eventos dos grupos em que a identidade é
membro (bot: só os grupos instalados). Exceção:
`INTERACTION_CREATE` vai só para as conexões do bot da aplicação.
Os `d` abaixo usam `snake_case` (estilo Discord).

| Evento `t` | Quando é emitido | `d` |
| --- | --- | --- |
| `MESSAGE_CREATE` | `sendMessage` ou `POST /api/v1/rooms/:id/messages` (incl. a resposta de um bot a uma interação) | `{id, room_id, group_id, sender_id, sender_name, pawn, text, image, author_id, edited, created_at}` |
| `MESSAGE_UPDATE` | `editMessage` | idem ao `MESSAGE_CREATE` (com o texto novo e `edited: true`) |
| `MESSAGE_DELETE` | `deleteMessage` ou `DELETE /api/v1/.../messages/:id` | `{id, room_id, group_id}` |
| `GROUP_MEMBER_ADD` | criar grupo (fundador), entrar por convite, instalar bot | `{group_id, user_id, member_id, name}` (`user_id: null` para bot) |
| `GROUP_MEMBER_REMOVE` | remover bot do grupo, apagar a aplicação | `{group_id, user_id, member_id}` |
| `TYPING_START` | `setTyping` (throttle de 3 s por usuário/sala no servidor) | `{user_id, display_name, room_id, group_id}` |
| `PRESENCE_UPDATE` | definir/limpar presença (§4.4) | `{user_id, group_id, presence: {name, details, state} \| null}` (`presence: null` = limpa) |
| `INTERACTION_CREATE` | `runAppCommand` (só para o bot da aplicação) | ver §3.3 |

Detalhes:

- **Mudança de membership depois do Identify**: entrar num grupo,
  criar um grupo, instalar ou remover um bot atualiza os grupos que
  as conexões vivas da identidade enxergam, sem exigir re-Identify.
- **Resposta efêmera** (`flags: 64` no callback, §3.3): o
  `MESSAGE_CREATE` dela vai só para as conexões da conta que invocou
  o comando — os outros membros não a recebem nem no gateway.
- **Sequência**: um contador global em memória; o servidor guarda os
  últimos 200 eventos despachados para o replay do resume.

### 3.2. Registrar comandos de aplicação

Ações do protocolo de actions (`POST /actions`, sessão do dono da
aplicação). Nomes de comando e de opção: minúsculos, 1–32 caracteres
(`^[a-z0-9_-]{1,32}$`); descrição: 1–100 caracteres; no máximo 25
opções por comando. Tipos de opção: `3` STRING, `4` INTEGER,
`5` BOOLEAN, `6` USER, `7` CHANNEL.

| Ação | Argumentos | Retorno |
| --- | --- | --- |
| `registerDevAppCommand` | `appId`, `name`, `description`, `options?` | `{ command }` — registrar o mesmo nome de novo **atualiza** o comando (upsert por app + nome) |
| `listDevAppCommands` | `appId` | `{ commands: [...] }` (só o dono) |
| `deleteDevAppCommand` | `appId`, `commandId` | `{ ok: true }` (só o dono) |
| `listGroupCommands` | `groupId` | `{ commands: [{ id, appId, appName, name, description, options }] }` — comandos dos bots instalados no grupo (membros) |
| `runAppCommand` | `groupId`, `roomId`, `commandName`, `options?` | `{ interaction: { id, appId, commandName, expiresAt } }` — ver §3.3 |

```bash
curl -s -X POST $BASE/actions -H 'content-type: application/json' \
  -d '{"action":"registerDevAppCommand","args":{"appId":"app-...","name":"ping","description":"Responde Pong!","options":[],"token":"<sessao>"}}'
# {"data":{"command":{"id":"cmd-...","appId":"app-...","name":"ping","description":"Responde Pong!","options":[]}}}
```

### 3.3. Invocar um comando e responder (interações)

No cliente do FinFo, digitar `/` no chat abre o seletor com os
comandos dos bots instalados no grupo (`listGroupCommands`). Ao
enviar `/nome arg1 arg2` (ou `/nome chave:valor`), o cliente chama
`runAppCommand` em vez de `sendMessage`. Os argumentos vão em ordem
de declaração; `chave:valor` preenche a opção pelo nome. Limitação
da v1: sem aspas nem valores com espaço — o texto restante é dividido
por espaços.

O servidor, ao receber `runAppCommand`:

1. Confere que quem invocou é membro do grupo/sala e que o comando
   existe para um bot instalado no grupo.
2. Valida as opções contra a declaração (tipos, obrigatórias,
   desconhecidas) e resolve os valores de opções `USER`/`CHANNEL`
   para `{id, name}` quando existem (best effort) em
   `data.resolved: {users: {...}, channels: {...}}`.
3. Cria a interação (`id: "int-..."`, validade de **15 min**) e
   despacha `INTERACTION_CREATE` **só para as conexões do bot** da
   aplicação:
   ```json
   {"op":0,"t":"INTERACTION_CREATE","s":14,"d":{
     "id":"int-...","application_id":"app-...","type":2,
     "data":{"id":"cmd-...","name":"ping","options":{},"resolved":{"users":{},"channels":{}}},
     "group_id":"grp-...","room_id":"room-...",
     "user":{"id":"usr-...","username":"fulano","displayName":"Fulano"},
     "token":"<token de continuação, em claro só aqui>"}}
   ```
4. Se **nenhuma conexão do bot estiver viva**, falha com
   `"O bot não está conectado ao gateway."` — nenhuma interação órfã
   é criada. A invocação em si **não posta nada no chat**: o que o
   usuário vê é a resposta do bot.

O token da interação é guardado no servidor **só como hash SHA-256**
(como os outros segredos da plataforma) e aparece em claro só dentro
do evento do gateway. Ele **não** autentica o callback — é só o
identificador de continuação da interação.

#### Responder: POST /api/v1/interactions/:id/callback

Autenticado com o **token do bot da mesma aplicação**
(`Authorization: Bearer <bot token>`). Um bot de outra aplicação
recebe **403**, mesmo que a interação já tenha expirado ou sido
respondida.

```bash
curl -s -X POST $BASE/api/v1/interactions/int-.../callback \
  -H "Authorization: Bearer <token do bot>" \
  -H 'content-type: application/json' \
  -d '{"type":4,"data":{"content":"Pong! 🏓"}}'
# {"ok":true,"message":{...}}   (a mensagem postada, como no GET de mensagens)
```

| `type` | Nome | Efeito |
| --- | --- | --- |
| 4 | Responder agora | Posta a mensagem como o bot na sala da interação (mesma tabela `messages`: `senderId` da linha do bot, `authorId: null`, sem powers). Vale a partir de `pending` ou de `deferred`, **uma única vez** — o segundo type 4 é **400**. |
| 5 | Adiar | Marca a interação como `deferred` (nenhuma mensagem ainda); um type 4 posterior na mesma interação posta a resposta. Só vale a partir de `pending`; adiar de novo é **400**. |

- `data.content`: texto da resposta (1–2000 caracteres).
- `data.flags`: `64` = **efêmero** — a resposta é gravada com
  `ephemeral_to` = quem invocou e **só ele a vê**: some de
  `listMessages`, do `GET /api/v1/rooms/:id/messages` e do gateway
  para todos os outros (bots inclusos). Sem `64`, a resposta é uma
  mensagem normal da sala.
- Interação expirada (15 min): **410** (`"Interação expirada..."`).
- Interação inexistente: **404**. `type` inválido ou `data` inválida:
  **400**. Sem token do bot ou token de usuário: **403**.
- Se o bot foi removido do grupo depois da invocação, o callback é
  **410** (`"O bot não está mais neste grupo."`).

### 3.4. Exemplo: ping-bot

`examples/ping-bot/` — bot mínimo em Node 20+ (só `fetch` +
`WebSocket` globais, sem dependências) que prova o ciclo completo.
O `README.md` dele tem o passo a passo: criar a aplicação no portal,
gerar o token do bot, registrar `/ping` com `registerDevAppCommand`,
instalar o bot no grupo, rodar com `FINFO_URL`, `FINFO_BOT_TOKEN` e
`FINFO_APP_ID`, e digitar `/ping` na sala. Ele também responde
`/ping-eph` (efêmero) e `/ping-slow` (adiado + resposta depois de 1 s)
e retoma a sessão (op 6) se a conexão cair.

### 3.5. O que NÃO está na Fase 3

- Entrega de interações por webhook/URL (só gateway na v1).
- Componentes de mensagem, modais e autocomplete.
- Comandos de contexto (usuário/mensagem) e comandos globais com
  escopo diferente de "bots instalados no grupo".
- Tipos de opção ROLE, NUMBER e ATTACHMENT.
- Resume persistente entre restarts do servidor (sessões em memória,
  5 min — ver §3.1).

---

## Fase 4 — Activities + Rich Presence

### 4.1. Registrar uma atividade

Uma Activity é uma **página web** (nome + URL) registrada numa
aplicação e aberta **num iframe dentro do FinFo**, a partir da barra
de voz de uma sala. A página fala com o FinFo pelo FinFo Activity SDK
(§4.3) via `postMessage`. A atividade de exemplo
(`examples/activity-tictactoe/`) é um Jogo da Velha de página única.

Ações do protocolo de actions (`POST /actions`, sessão do dono da
aplicação). O nome da atividade tem de 1 a 60 caracteres; registrar o
mesmo nome duas vezes **atualiza** a atividade (upsert por app + nome),
como os slash commands.

| Ação | Argumentos | Retorno |
| --- | --- | --- |
| `registerDevAppActivity` | `appId`, `name`, `url`, `description?` | `{ activity }` |
| `listDevAppActivities` | `appId` | `{ activities: [...] }` (só o dono) |
| `deleteDevAppActivity` | `appId`, `activityId` | `{ ok: true }` (só o dono) |
| `listGroupActivities` | `groupId` | `{ activities: [{ id, appId, appName, name, description, url, createdAt }] }` — atividades dos bots instalados no grupo (membros) |

A `url` precisa ser `https://…` ou `http://localhost…` (com
`127.0.0.1` e `[::1]` valendo como localhost) e ter no máximo 2048
caracteres — a mesma regra dos redirect URIs do OAuth2. Qualquer outro
endereço é rejeitado. A `description` tem no máximo 200 caracteres.

```bash
curl -s -X POST $BASE/actions -H 'content-type: application/json' \
  -d '{"action":"registerDevAppActivity","args":{"appId":"app-...","name":"Jogo da Velha","url":"https://seu-app.com/velha/","token":"<sessao>"}}'
# {"data":{"activity":{"id":"act-...","appId":"app-...","name":"Jogo da Velha","url":"https://seu-app.com/velha/",...}}}
```

O Portal do Desenvolvedor tem uma seção **🎮 Activities** com o mesmo
cadastro (nome + URL + descrição opcional) e remoção.

Apagar a aplicação apaga as atividades dela junto (códigos, tokens,
comandos, interações e bots, como antes).

### 4.2. Lançar uma atividade

Regra de disponibilidade (a mais simples, igual à dos slash
commands): num grupo, só aparecem as atividades das aplicações **cujo
bot está instalado no grupo**. Quem não é membro do grupo não vê nem
lança as atividades dele — `listGroupActivities` de não-membro é
rejeitado, como `listGroupCommands`.

No cliente, o botão **🎮** na barra de voz abre o menu com as
atividades do grupo; ao lançar:

1. A página abre num painel com iframe dentro do FinFo (com botão
   **✕ Fechar**);
2. A presença do usuário vira a atividade (`name` = nome da atividade,
   `details` = `Na sala <sala>`) — aparece como "Jogando \<nome\>" na
   lista de membros e vai como `PRESENCE_UPDATE` no gateway;
3. Fechar o painel limpa a presença.

O iframe usa `sandbox="allow-scripts allow-same-origin allow-forms
allow-popups"`. Consequência de segurança a conhecer: uma atividade
hospedada **na mesma origem do FinFo** rodaria com os privilégios
dessa origem — por isso só registre URLs de hosts que você controla e
confia; a atividade nunca recebe tokens nem segredos (o contexto do
SDK é só perfil público, grupo, sala e estado de voz).

Activities funcionam igual no app de desktop (Electron): mesmo bundle
React, mesmo iframe e mesmo SDK — nada de específico por plataforma.

### 4.3. FinFo Activity SDK — referência

O SDK é um único arquivo sem dependências,
`client/src/activity-sdk.ts`, servido transpilado em
`GET /activity-sdk.js` (sem build para quem escreve a atividade):

```html
<script src="https://finfo.rtsystems.app/activity-sdk.js"></script>
<script>
  const ctx = await FinfoActivity.getContext();
  FinfoActivity.setActivity({ name: "Jogo da Velha", details: "Você 2 × 1 FinFo" });
</script>
```

Segurança: o SDK descobre a origem do FinFo pelo `<script>` que o
carregou e **só fala com ela** — envia `postMessage` com essa origem
como `targetOrigin` e ignora mensagens de qualquer outra origem.

#### `FinfoActivity.getContext(): Promise<Context>`

Devolve o contexto atual (o SDK também o recebe sozinho quando
carrega, em resposta ao `finfo:ready` que ele envia):

```json
{
  "user": { "id": "usr-...", "username": "fulano", "displayName": "Fulano" },
  "group": { "id": "grp-...", "name": "Cidadela", "icon": "🛡️" },
  "room": { "id": "room-...", "name": "Sala Principal" },
  "voice": { "inVoice": true },
  "activity": { "id": "act-...", "appId": "app-...", "appName": "Meu Bot", "name": "Jogo da Velha", "url": "https://..." }
}
```

Rejeita se o FinFo não responder em 10 s.

#### `FinfoActivity.setActivity({ name?, details?, state? }): void`

Atualiza a presença do usuário que lançou a atividade (o FinFo mostra
"Jogando \<name\>" na lista de membros e despacha `PRESENCE_UPDATE`).
Chamar com `{}` (ou sem `name`) limpa a presença. Limites: `name`,
`details` e `state` com no máximo 128 caracteres cada (o servidor
valida e ignora o que passar disso — a chamada não falha no SDK).

#### `FinfoActivity.close(): void`

Pede ao FinFo para fechar o painel da atividade.

#### `FinfoActivity.onEvent(type, handler)` / `offEvent(type, handler)`

Eventos empurrados pelo host:

| Evento | Quando |
| --- | --- |
| `closed` | O painel da atividade foi fechado |
| `context` | O contexto mudou (reservado na v1; o `getContext()` lê o atual) |

#### `FinfoActivity.onMessage(handler)`

Recebe **todas** as mensagens do host (incluindo as internas
`finfo:context` / `finfo:event`) — uso avançado; prefira `onEvent`.

#### Protocolo postMessage (para quem reimplementa o SDK)

- Atividade → FinFo: `{type:"finfo:ready"}`, `{type:"finfo:get-context", id}`,
  `{type:"finfo:set-activity", activity:{name, details, state}}`,
  `{type:"finfo:close"}`.
- FinFo → atividade: `{type:"finfo:context", id?, context}`,
  `{type:"finfo:event", event:"closed"|"context", data?}`.

### 4.4. Rich Presence — endpoints REST

Uma presença é `{ name, details, state }` — ex.: `name` "Jogo da
Velha", `details` "Você 2 × 1 FinFo", `state` "Jogando". Ela é
**estado em memória do servidor, sem tabela**: um restart limpa todas
as presenças (como no Discord, onde presença é estado de sessão, não
dado persistente). Só **token de usuário** define a própria presença —
bots não têm presença na v1 (token de bot ou de aplicação recebe 403).

#### POST /api/v1/users/@me/presence — definir (ou limpar)

```bash
curl -s -X POST $BASE/api/v1/users/@me/presence \
  -H "Authorization: Bearer <token de usuário>" \
  -H 'content-type: application/json' \
  -d '{"name":"Jogo da Velha","details":"Você 2 × 1 FinFo","state":"Jogando"}'
# {"presence":{"name":"Jogo da Velha","details":"Você 2 × 1 FinFo","state":"Jogando"}}
```

- `name`: 1–128 caracteres (obrigatório para definir).
- `details` / `state`: opcionais, no máximo 128 caracteres cada
  (ausentes viram `""`).
- **Limpar**: corpo vazio `{}` (ou sem corpo) ou `{"name": ""}` — a
  resposta é `{"presence": null}`.
- Corpo com `details`/`state` mas sem `name`: **400**. `name` com mais
  de 128 caracteres: **400**. Sem token ou token inválido: **401**.

Definir ou limpar despacha `PRESENCE_UPDATE` no gateway para **cada
grupo do usuário** (o `d` leva `user_id`, `group_id` e a `presence`
nova, ou `null` ao limpar).

#### DELETE /api/v1/users/@me/presence — limpar

```bash
curl -s -X DELETE $BASE/api/v1/users/@me/presence -H "Authorization: Bearer <token>"
# {"presence":null}
```

Equivalente a `POST` com corpo vazio.

#### GET /api/v1/users/@me/presence — a minha presença

```bash
curl -s $BASE/api/v1/users/@me/presence -H "Authorization: Bearer <token>"
# {"presence":{"name":"...","details":"...","state":"..."}}   ou   {"presence":null}
```

#### GET /api/v1/groups/:id/presence — presenças do grupo

Scope `members.read` + ser membro. Devolve só os membros **com
presença definida**:

```bash
curl -s $BASE/api/v1/groups/grp-.../presence -H "Authorization: Bearer <token>"
# [{"user_id":"usr-...","member_id":"mem-usr-...","presence":{"name":"Jogo da Velha","details":"...","state":"..."}}]
```

Não-membro: **404** (sem revelar se o grupo existe). Sem o scope
`members.read`: **403**.

#### Onde a presença aparece

- **Lista de membros do cliente** (e no `getState`): linha
  `🎮 Jogando <name> — <details>` embaixo do nome. O cliente releva o
  estado a cada ~8 s (o intervalo do `getState`).
- **`GET /api/v1/groups/:id/members`**: campo `presence` por membro
  (ver §2.3).
- **Gateway**: evento `PRESENCE_UPDATE` (ver §3.1).

A action `setMyPresence` (`POST /actions`, sessão do usuário) faz o
mesmo que o `POST /api/v1/users/@me/presence` — é o que o cliente usa
ao lançar/fechar uma atividade e ao receber `setActivity` do SDK.

### 4.5. Exemplo: Jogo da Velha

`examples/activity-tictactoe/` — atividade de página única (sem
build) que prova o ciclo: carrega o SDK de
`?finfo=<origem-do-FinFo>` (padrão `http://127.0.0.1:3000`),
mostra o contexto com `getContext()`, joga contra um robô e publica o
placar com `setActivity()`. O `README.md` dele tem o passo a passo:
servir o `index.html`, registrar a atividade no portal, instalar o
bot no grupo e lançar pela 🎮 na barra de voz.

**Limite honesto do exemplo**: o jogo é **local** (você contra o
robô, no seu navegador). Dois usuários lançando a atividade veem
jogos independentes — não há estado partilhado entre jogadores.

### 4.6. O que NÃO está na Fase 4

- Estado partilhado entre jogadores de uma atividade (cada lançamento
  é uma instância independente; sem endpoint de estado da atividade).
- Presença de bots (só contas de usuário têm presença na v1).
- Atividades lançadas por slash command (só pela barra de voz na v1 —
  o callback `LAUNCH_ACTIVITY` do Discord não existe aqui).
- Persistência da presença entre restarts do servidor (em memória, por
  desenho — ver §4.4).
