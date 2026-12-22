# FinFo Discord — stream, câmera, navegação de voz (cópia isolada, não publicado)

## 1. Bug: stream capturando a voz de quem assiste
**Causa:** o áudio da transmissão é loopback do sistema inteiro
(`desktop-electron/main.js`: `audio: "loopback"`; web: `getDisplayMedia`
com áudio do sistema). A voz do canal toca no PC de quem transmite e
voltava para dentro da stream — o espectador ouvia a própria voz na
transmissão. Agravante: no caminho P2P o checkbox de áudio do seletor
era ignorado (capturava sempre).

**Correção (igual ao Discord):**
- `restrictOwnAudio: true` em todos os caminhos de captura
  (`client/src/App.tsx` `SCREEN_AUDIO_CONSTRAINTS`, usado no P2P início
  e troca de fonte; `client/src/livekit.ts` `startShare` no SFU).
  Chrome 141+/Electron 44 (Windows/macOS) excluem da captura todo o
  áudio produzido pela própria página/app — a voz do canal não entra
  na stream; só a fonte compartilhada. Onde não há suporte, a
  constraint é ignorada sem quebrar a captura (limite honesto: Linux/
  navegador antigo pode ainda vazar eco de caixa de som).
- P2P respeita o checkbox "Compartilhar áudio" (antes capturava mesmo
  desmarcado).
- Espectador nunca publica microfone: token SFU `canPublish:false`
  (provado no smoke, incl. tentativa forjada = 403), P2P recvonly com
  marcador `finfoSpectator` (oferta com m=audio só para receber o
  áudio da tela, nenhuma faixa de mic anexada) e guarda no
  `attachMedia` (espectador/fora da voz = mic nunca anexa). Voz do
  canal continua separada da transmissão.

## 2. Câmera não funcionava
**Causa principal:** quem estava na voz só entrava na sala LiveKit se
alguém estivesse transmitindo **tela** (`maybeJoinLkWatch` olhava só
`pt.sharing`) — câmera sozinha nunca chegava aos outros.
**Correções:**
- `maybeJoinLkWatch`: entra também com `pt.video`.
- `startVideo`: não depende do health do SFU já ter carregado
  (reconsulta no clique) e erros específicos (sem câmera / em uso /
  permissão negada) em vez de genérico/silencioso.
- `livekit.ts startVideo`: constraints explícitas (720p30, facingMode
  user, codec/simulcast/bitrate).
- Servidor: `canPublishData: true` no token SFU — com `false`, meta da
  transmissão e contagem de espectadores (screen-watch) eram recusadas.

## 3. Navegação igual ao Discord
- Aba/menu **"Voz & Tela" removida**.
- **Clicar no canal de voz entra na voz e abre a tela de voz direto**
  (antes: 1 clique só selecionava, duplo clique entrava).
- Clicar em canal de texto volta para o chat.
- Tela de voz segue o canal clicado.

## 4. Layout da stream igual ao Discord
Palco largura total preto com cabeçalho fino, selo AO VIVO vermelho
#f23f43 + espectadores, sem reações/chip "Adaptativo"; grade de tiles
16:9 #1e1f22 com nameplate embaixo-esquerda (nome, AO VIVO, qualidade,
mutado), anel verde de fala; focada com faixa de participantes embaixo;
PiP 320px; barra inferior em pílula com sair vermelho; seletor
"Compartilhar áudio — só a fonte compartilhada, sem a voz do canal" e
botão "Transmitir ao vivo".

## Provas
- `bun run typecheck` exit 0; `bun run build` exit 0.
- `scripts/smoke-stream.mjs` **13/13 PASS** (dois usuários simulados:
  presença sharing+video, espectador canPublish=false/forja 403,
  transmissor canPublish=true, bundle com restrictOwnAudio, sem aba
  Voz & Tela, marcador finfoSpectator).
- `scripts/smoke-discord.mjs` **17/17 PASS** (regressão).
- Prévias Full HD do app real (Chromium headless, fonte simulada em
  canvas, clique no canal de voz): `PREVIA-STREAM-GRADE.png`,
  `PREVIA-STREAM-FOCADA.png`.

## Limites honestos
- Sem publicação; produção não tocada.
- Câmera/stream reais (dispositivo + SFU da VPS) não exercitados aqui —
  prova é presença/token/bundle + UI com fonte simulada; reteste do
  Allef com Magri fecha (ouvir Magri na voz sem eco na stream, câmera
  dos dois lados).
- `restrictOwnAudio` depende de Chrome 141+/Electron 44 no Windows/
  macOS; no Linux/navegador antigo a constraint é ignorada.
