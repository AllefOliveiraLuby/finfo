# FinFo standalone — comunidades privadas com salas de texto e voz

Exportação standalone do FinFo (antes TracFe) para hospedagem própria:
servidor Bun + SQLite, cliente React 19, login com usuário/senha **e**
Google OAuth de verdade, Loja de Powers estilo xat (171 powers), Estúdio de
Nick, chat com powers, voz WebRTC e **Go Live (transmissão de tela) via SFU
LiveKit**, layout estilo Discord e app de desktop instalável (Tauri 2).

> O que está pronto para subir e o que falta está em
> [TEST-REPORT.md](TEST-REPORT.md) e na seção "O que falta" abaixo. Resumo:
> a versão web está pronta para a RTCloud; faltam as credenciais do Allef
> (Google OAuth e, se quiser o SFU, LiveKit) e a escolha do subdomínio.

## Rodar localmente

```bash
bun install
bun run build     # compila o cliente React para client/dist/
bun start         # servidor em http://localhost:3000 (banco limpo em ./data/finfo.db)
```

Outros comandos: `bun run dev` (build + start), `bun run typecheck`,
`./test-api.sh [url]` (bateria de testes da API, 33 testes).

O banco de produção começa **limpo**: sem grupos, sem mensagens, sem contas
de teste — só a linha de perfil (0 Coins). A primeira conta criada vira o
fundador e cria o primeiro grupo.

## Deploy na RTCloud (nuvem brasileira, Pix automático)

A conta e o plano na RTCloud já foram criados pelo Allef. Falta subir o
código — passos no painel da RTCloud:

1. **Repositório GitHub** (a criar, ver abaixo): nome sugerido `finfo`,
   **privado**. Suba esta pasta (`finfo-standalone/`) como raiz do repo.
2. **Nova aplicação na RTCloud**: tipo **Site ou API**, "Publicar na web"
   ligado, escolha o subdomínio (ex.: `finfo.rtsystems.app` — o endereço
   final do FinFo; anote, porque ele vai no Google OAuth e no app desktop).
3. **Conectar o repositório** (GitHub) ou enviar o ZIP desta pasta.
4. **Build**: `npm run build` · **Start**: `npm run start` (o painel detecta
   Node.js pelo `package.json`; o Bun vem como dependência npm e o
   `package-lock.json` já está no repo).
5. **Variáveis de ambiente** (aba "Environment variables", reinicie o
   processo depois de mudar):
   ```env
   PORT=80
   HOST=0.0.0.0
   DB_PATH=./data/finfo.db
   GOOGLE_CLIENT_ID=<id do Google Cloud — ver abaixo>
   GOOGLE_CLIENT_SECRET=<segredo — só no painel, nunca no git/chat>
   # Go Live via SFU (opcional — sem elas, a tela usa P2P direto):
   LIVEKIT_URL=wss://<seu-projeto>.livekit.cloud
   LIVEKIT_API_KEY=<chave do LiveKit>
   LIVEKIT_API_SECRET=<segredo do LiveKit — só no painel>
   ```
6. **Plano sugerido: Spark — R$ 16,24/mês** (1 GB RAM, 1 vCPU, 5 GB de
   arquivos, até 4 apps; o site reserva 512 MB, sobra folga). Se crescer,
   Carbon — R$ 58,49/mês (4 GB RAM, 4 vCPU). Pagamento por Pix automático.

### SQLite na RTCloud — leia isto

Não há volume persistente separado na RTCloud: o banco (`data/finfo.db`)
vive dentro dos arquivos da aplicação (10 GB por aplicação). **Faça
snapshot/backup no painel antes de cada redeploy**, porque um novo deploy
pode substituir os arquivos. Rode **uma única instância** (não escale para
várias — o SQLite não é compartilhável). No futuro, migrar para o
PostgreSQL gerenciado da RTCloud é um passo possível, não feito aqui.

## Login com Google (de verdade)

O botão "Entrar com o Google" **não é mais o formulário falso** (que
aceitava qualquer e-mail digitado): sem configuração ele mostra que o login
Google não está configurado. Para ligar, o Allef cria no
[Google Cloud Console](https://console.cloud.google.com/):

1. Criar projeto → tela de consentimento OAuth → credenciais → **ID do
   cliente OAuth (aplicativo Web)**.
2. URI de redirecionamento autorizado:
   `https://<seu-subdominio>.rtsystems.app/auth/google/callback`
3. Colar `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` nas variáveis da
   RTCloud (nunca no chat, no git ou num print).

Fluxo: `/auth/google` → conta Google → `/auth/google/callback` → troca o
código, valida o `id_token` (aud = client ID, e-mail verificado) → cria ou
acha a conta (`provider=google`) → sessão de 30 dias. Login por
usuário/senha continua funcionando sem nada disso.

> Origem do callback: o app roda atrás do proxy da RTCloud na porta 80,
> então a origem é a mesma nos dois passos do OAuth — `PUBLIC_URL` (se
> definida) > `RTCLOUD_URL` (preenchida pela RTCloud com `https://...`) >
> cabeçalho `x-forwarded-proto` do proxy. Se o redirect_uri da troca do
> code for diferente do pedido, o Google devolve `redirect_uri_mismatch`
> e o login falha. O state anti-CSRF vai num cookie HttpOnly de 10 min,
> para o login não morrer se o processo reiniciar no meio. Falhas no
> callback são registradas no log do servidor (`[finfo] Falha no callback
> do Google: <motivo>`) e a tela de login mostra o motivo ao usuário.

## Layout estilo Discord

- **Trilho de 72px** à esquerda: botão FinFo "F", ícones dos grupos, "+"
  criar grupo, "🔑" entrar por convite (FNF-…).
- **Coluna de canais (240px)**: nome do grupo no topo, salas de texto e de
  voz vinculadas, "Na voz · <sala>" com quem está falando, e a **barra de
  voz na parte inferior** (avatar, nome, microfone, fone, tela, sair — ou
  "🎙️ Entrar" quando fora da voz).
- **Centro**: chat da sala, palco de transmissão, compositor com painel de
  Powers.
- **Direita (240px)**: membros ordenados com quem está na voz primeiro,
  **● verde = na voz agora**, Tags, loja e PV.
- Login: logo **FinFo em Nameglow branco animado** (estilo xat) + ícone
  **🎮** (games) no lugar do escudo — sem balão de conversa com confete.
- Tudo do FinFo foi mantido: grupos por convite FNF, Tags, Loja de Powers,
  Coins, Estúdio de Nick, PV, trade seguro.

## Go Live — transmissão de tela estilo Discord

Ver o documento completo em [docs/go-live-sfu.md](docs/go-live-sfu.md).
Resumo:

- **Fluxo:** entrar na voz → **Transmitir Tela** → seletor nativo
  (tela inteira / janela / aba) → quem está na sala assiste ao vivo no
  palco, com áudio do sistema junto (Chrome/Edge/WebView2 no Windows).
- **SFU: LiveKit** (open-source). O SFU encaminha sem re-codificar, esconde
  o IP e escala para vários espectadores. O servidor FinFo só assina tokens
  JWT (`POST /livekit/token`).
- **Codecs:** AV1 > VP9 > H265 > H264 > VP8, escolhidos em tempo real pelo
  que o navegador/GPU codifica — H264 é o padrão porque quase toda GPU tem
  encoder de hardware para ele. SVC/simulcast + dynacast + estimativa de
  banda TWCC/REMB em tempo real. Captura começa em 1080p30 / 2,5 Mbps.
- **Onde roda o SFU:** **não dentro do app da RTCloud** (a RTCloud expõe só
  a porta 80; o SFU precisa da 7880 + UDP 50000–60000 + TURN 3478). Opções:
  **LiveKit Cloud** (gerenciado, tem plano gratuito) ou **VPS próprio**.
  Sem as variáveis `LIVEKIT_*`, a tela usa o **P2P direto** de antes —
  continua funcionando.
- **Diferente do Discord:** sem injeção de DLL/overlay em jogos, sem
  detecção de jogo, sem servidores de mídia do Discord; voz continua P2P
  (só a tela vai pelo SFU); teto de 1080p30 por enquanto (leveza é
  prioridade).
- **Leve:** o SDK do LiveKit (~624 KB) é um chunk separado, carregado só
  para quem entra na voz/transmite — o bundle inicial fica em ~389 KB.

## App de desktop instalável (Tauri 2)

Ver [desktop/README.md](desktop/README.md). Resumo: janela nativa leve
(WebView2, sem Chromium embutido) que carrega o FinFo hospedado; instalador
`.exe` (NSIS) gerado por `desktop/build.sh https://finfo.rtsystems.app` ou
pelo workflow `.github/workflows/desktop-release.yml` (GitHub Actions,
Windows). **O `.exe` não foi gerado aqui** (sem Rust nesta máquina) — a
estrutura está pronta. Pendências: gerar o par de chaves do updater,
decidir sobre Releases de repo privado, e o certificado de assinatura de
código (SmartScreen) — tudo documentado no `desktop/README.md`.

## Estrutura da pasta

```
finfo-standalone/
├── server/src/          servidor Bun: server.ts (HTTP + /actions + /health +
│                        /auth/google + /livekit/token), actions.ts (todas as
│                        actions do FinFo), powers.ts (171 powers), schema.ts,
│                        db.ts (SQLite + migrações), google-oauth.ts,
│                        livekit.ts (tokens JWT do SFU), space-sdk-shim.ts
├── client/src/          React 19: App.tsx (layout Discord), api.ts, fields.ts,
│                        livekit.ts (Go Live via SFU), main.tsx, theme.css
├── client/build.mjs     build do cliente (Bun.build + Tailwind, splitting)
├── drizzle/             migrações 0001–0006 (banco limpo)
├── desktop/             Tauri 2: src-tauri/ (config, Cargo.toml, main.rs,
│                        ícones), build.sh, README.md
├── docs/go-live-sfu.md  Go Live: SFU, codecs, deploy, diferenças do Discord
├── .github/workflows/   desktop-release.yml (gera o .exe no Actions)
├── test-api.sh          bateria de testes da API (33 testes)
├── TEST-REPORT.md       resultados exatos dos testes
├── .env.example         variáveis (só placeholders — nunca segredos)
├── Dockerfile           não usado pela RTCloud; só para um host Docker futuro
└── package.json / bun.lock / package-lock.json
```

## Como esta pasta foi gerada

Portada do espaço Hatch ao vivo (`~/workspace/ts-spaces/tracfe/`, slug
`tracfe`) para um projeto Bun standalone, sem o SDK do Hatch:

- `server/src/actions.ts`, `powers.ts`, `schema.ts` e as migrações foram
  copiados; as chamadas do SDK (`ctx.db()`, `ctx.invalidateQueries()`) foram
  substituídas por acesso direto ao Drizzle/SQLite.
- O `seedIfEmpty` do espaço (grupos/membros/mensagens de demonstração) foi
  substituído por seeding só do perfil — **o banco de produção começa vazio**.
- O `googleSignIn` falso (formulário que aceitava qualquer Gmail digitado)
  foi removido e substituído por OAuth 2.0 de verdade.
- O cliente usa `client/src/api.ts` (fetch `POST /actions`) e
  `client/src/fields.ts` no lugar do SDK; o build é `Bun.build` com Tailwind.
- O espaço ao vivo **não foi modificado** — as mudanças no FinFo continuam
  sendo feitas lá e depois portadas para cá.

## O que falta (precisa do Allef)

1. **Criar o repositório GitHub** `finfo` (**privado**) e subir esta pasta.
2. **Escolher o subdomínio** na RTCloud (ex.: `finfo.rtsystems.app`) e criar
   a aplicação apontando para o repo.
3. **Google OAuth**: criar o client ID no Google Cloud Console (só ele pode)
   e colar ID + segredo nas variáveis da RTCloud. Sem isso, o teste com
   usuários reais usa só usuário/senha — e o Allef já decidiu esperar o
   Google de verdade para o primeiro teste.
4. **Go Live via SFU (opcional, recomendado)**: criar o projeto no LiveKit
   Cloud (grátis para testar) ou um VPS, e colar `LIVEKIT_*` na RTCloud. Sem
   isso a tela funciona no P2P.
5. **App desktop**: gerar o `.exe` no Windows ou no GitHub Actions; decidir
   sobre updater com repo privado e sobre o certificado de assinatura.
6. **Testes que só o Allef pode fazer**: voz e tela ao vivo com 2 pessoas
   (microfone, tela, SFU), e o teste do Zoom (a correção do Zoom no espaço
   ao vivo nunca foi verificada).
