# ping-bot — bot de exemplo do FinFo (Fase 3)

Um bot mínimo que prova o ciclo completo da Plataforma de
Desenvolvedores: gateway em tempo real + slash command + resposta via
callback. Só usa o que já vem no Node 20+ (`fetch` e `WebSocket`
globais) — sem dependências, sem `npm install`.

## O que ele faz

- Descobre o gateway em `GET /api/v1/gateway`.
- Identifica com o token do bot (op 2) e mantém o heartbeat (op 1).
- Ao receber `INTERACTION_CREATE`:
  - `/ping` → responde `Pong! 🏓` (callback type 4);
  - `/ping-eph` → responde com `flags: 64` (só quem invocou vê);
  - `/ping-slow` → adia (type 5) e responde 1 s depois (type 4).
- Se a conexão cair, tenta retomar a sessão (op 6, resume).

## Passo a passo

Pré-requisito: o servidor do FinFo rodando (ex. `bun start` em
`http://127.0.0.1:3000`) e uma conta com um grupo criado.

### 1. Criar a aplicação no Portal do Desenvolvedor

No app do FinFo, abra **🧑‍💻 Desenvolvedor** e crie uma aplicação
(ex. `Ping Bot`). Guarde o `clientId` e o segredo (só aparece uma vez).

### 2. Gerar o token do bot

No portal, na aplicação, gere o token do bot (botão de gerar token).
Guarde-o — ele também só aparece uma vez. O id da aplicação aparece
na lista de aplicações do portal.

### 3. Registrar o comando `/ping`

```bash
BASE=http://127.0.0.1:3000
SESSAO="<token da sua sessão do FinFo>"
APP="<id da aplicação>"

curl -s -X POST $BASE/actions -H 'content-type: application/json' \
  -d "{\"action\":\"registerDevAppCommand\",\"args\":{\"appId\":\"$APP\",\"name\":\"ping\",\"description\":\"Responde Pong!\",\"token\":\"$SESSAO\"}}"
```

(Opcional, para testar os outros modos: registre `ping-eph` e
`ping-slow` do mesmo jeito, com descrições próprias.)

### 4. Adicionar o bot ao grupo

No portal, use o fluxo de autorização OAuth2 com o scope `bot`
escolhendo o seu grupo — ou, na tela de consentimento, aprove com o
scope `identify bot` e o `group_id` do grupo. O bot aparece na lista
de membros do grupo com o peão 🤖.

### 5. Rodar o bot

```bash
cd examples/ping-bot
FINFO_URL=http://127.0.0.1:3000 \
FINFO_BOT_TOKEN="<token do bot>" \
FINFO_APP_ID="<id da aplicação>" \
node index.mjs
```

Você deve ver:

```
[ping-bot] gateway: ws://127.0.0.1:3000/gateway
[ping-bot] conectado ao gateway
[ping-bot] pronto! sessão sess-..., grupos: grp-...
```

### 6. Usar no chat

Numa sala do grupo, digite `/ping` — o seletor de comandos do chat
lista o comando; ao enviar, o bot recebe `INTERACTION_CREATE` e a
resposta `Pong! 🏓` aparece na sala, enviada pelo bot.

Teste também `/ping-eph` (só você vê a resposta) e `/ping-slow`
(a resposta chega ~1 s depois).

## Solução de problemas

- **"sessão inválida (op 9)"**: o token do bot está errado ou foi
  regenerado — gere outro no portal e rode de novo.
- **"O bot não está conectado ao gateway."** ao enviar `/ping`: o
  bot não está rodando ou caiu — veja o log dele.
- **O comando não aparece no seletor**: o bot precisa estar
  instalado no grupo (passo 4) e o comando registrado (passo 3).
- **O bot não responde**: confira se o `FINFO_URL` aponta para o
  mesmo servidor onde o comando foi registrado.
