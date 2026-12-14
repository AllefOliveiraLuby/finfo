# FinFo — Supressão de ruído real (equivalente ao Krisp do Discord, com RNNoise)

Data do desenho: 2026-12-11. **IMPLEMENTADO em 2026-12-14** (aprovado
pelo Allef no mesmo dia, com as recomendações do §8) — **NÃO PUBLICADO**:
sem deploy, sem upload, sem bump de versão; entrada completa no topo do
`TEST-REPORT.md`. O que foi construído, seguindo §3/§4/§6/§9:

- **WASM vendado**: `rnnoise.wasm` + `rnnoise_simd.wasm` do pacote
  `@sapphi-red/web-noise-suppressor@0.4.2` (MIT; build shiguredo
  Apache-2.0; RNNoise Xiph BSD-3-Clause) em `client/src/audio/vendor/`
  com `THIRD-PARTY.md` + licença — servidos pelo próprio FinFo, sem CDN.
  Sem Emscripten na máquina de build; compilar o Xiph freestanding
  arriscaria a qualidade do modelo.
- **Processador AudioWorklet próprio** (`client/src/audio/rnnoise.worklet.js`,
  ~6 KB): chama o WASM direto (só 3 imports de `env`, stubados), acumula
  128→480 amostras, escala ×32767 (sem escala o modelo vira passthrough
  com VAD 0 — provado), e **mede a CPU por frame** para o auto-off do §6
  (o processor do pacote não expõe essa medição; `performance.now` não
  existe no AudioWorklet, então a média é somada com `Date.now()` ao
  longo de 100 frames/1 s). Auto-off: média > 7 ms/frame numa janela de
  5 relatórios, após carência de 5 s, com toast + banner dispensável.
- **Cadeia** (`client/src/audio/noise-chain.ts`): AudioContext dedicado a
  48 kHz mono; com RNNoise ativo o `getUserMedia` usa
  `echoCancellation: true`, `autoGainControl: true`,
  `noiseSuppression: false`. Só o microfone local passa; áudio de tela
  (`client/src/livekit.ts`) não foi tocado.
- **UX (§3)**: botão rápido "🎧 Ruído: RNNoise/Padrão/Desligado" no painel
  "Voz conectada" (alterna desligado ↔ último modo ligado) + seletor de
  3 modos em Configurações → Voz e Vídeo, com aviso de ambiente
  silencioso, linha de CPU e banner de auto-off. Padrão continua
  "Padrão do navegador" até o teste de audição do Allef; migração da
  chave antiga `tracfe_noise_reduction` → `finfo_noise_suppression`
  conforme §3c. Falha de WASM/worklet cai para Padrão com toast, sem
  quebrar a chamada. Teste de microfone grava pelo mesmo pipeline.
- **Stub `.node` mantido** (§5), sem uso.
- **Provas (2026-12-14)**: typecheck limpo; build OK com wasm+processor
  em `client/dist/assets/` por URL absoluta; prova de áudio real
  (Electron headless, OfflineAudioContext 48 kHz, processor+WASM do
  build, voz harmônica sintética + ruído branco/ventilador): ruído
  inicial RMS 0,0894 → 0,0056 (**−24 dB**), voz+ruído 0,1286 → 0,0522
  (voz preservada), ruído final 0,0890 → 0,0019 (**−33 dB**); smoke de
  fluxos 25/25 (migração, 3 modos sem sair da voz, fallback com WASM
  bloqueado, troca de microfone, mudo/desmudo, sair da voz); bateria de
  API canônica PASS=1585 FAIL=0. **Não provado**: qualidade com voz
  humana real e microfone real, auto-off disparando em CPU de verdade
  (limiar implementado, disparo não forçado headless), latência exata do
  primeiro frame enquanto o WASM inicializa — tudo isso é o reteste no
  PC do Allef (§10), depois de publicar.

Origem do desenho: FAQ do Krisp do Discord (art. 360040843952, lido na
íntegra) + o estado do FinFo em 2026-12-11.

## 0. Limite honesto (ler primeiro)

- **O Krisp é proprietário e licenciado para o Discord. O FinFo NÃO pode
  "usar o Krisp" de graça.** Não existe integração com o Krisp a desenhar
  aqui — qualquer menção a "Krisp" no FinFo seria marca alheia e
  licenciamento que não temos.
- O equivalente fiel é o **RNNoise (Xiph, licença BSD)**: supressão de
  ruído por rede neural recorrente, roda no dispositivo, nenhum dado sai
  do aparelho. É a mesma classe de tecnologia do Krisp, com modelo menor
  e menos dados de treino — a qualidade é boa, mas **não é idêntica à do
  Krisp**, e em ambiente silencioso com microfone bom ele pode PIORAR a
  voz (o próprio FAQ do Krisp avisa isso do Krisp também).
- **RNNoise NÃO faz cancelamento de eco.** Ele só suprime ruído. O
  cancelamento de eco continua sendo o do WebRTC (`echoCancellation:
  true`), sempre ligado na captura.
- O addon `.node` esboçado em `desktop-electron/native/rnnoise/` **não
  resolve sozinho o problema** (ver §5): o processo main não consegue
  tocar nas faixas de áudio do renderer. O caminho que realmente entrega
  é o **WASM num AudioWorklet** (§4). O `.node` continua válido como
  passo posterior opcional, com a ponte documentada em §5.3.

## 1. O que o FAQ do Krisp diz (resumo fiel, em palavras próprias)

- Krisp é um software externo de machine learning que filtra ruído **no
  próprio dispositivo**: remove sons de fundo que não são voz humana
  (latido, aspirador, porta batendo) sem parar de transmitir a voz.
- Ativar no desktop: (1) em um canal de voz, ícone de Supressão de ruído
  → ligar/desligar; (2) Configurações do usuário → Voz e vídeo →
  Supressão de ruído → selecionar Krisp. No móvel: (1) tocar no nome do
  canal → Supressão de ruído → Krisp; (2) avatar → engrenagem → Voz →
  Supressão de ruído → Krisp.
- Suportado em Windows, Linux, Mac, Android e iOS; Mac exige CPU Apple e
  macOS 12+. Gratuito quando usado com o Discord. **Nenhum dado é
  enviado ao Krisp — o modelo roda no dispositivo.**
- **Só filtra os sons DE VOCÊ, não os dos outros.** Melhor em ambientes
  barulhentos; em ambiente silencioso com microfone bom pode PIORAR a
  qualidade da voz — nesse caso, usar sem Krisp.
- Funciona em videochamadas e em transmissões ao vivo. Depois de ativado,
  fica ativo para novos chats de voz até ser desativado. **Desliga
  AUTOMATICAMENTE quando o uso de CPU está muito alto** (para preservar
  a voz), avisando o usuário. Disponível nos navegadores desktop Chrome
  e Firefox desde 30/10/2023.

## 2. Estado atual do FinFo (verificado no código)

### 2.1 A voz é P2P mesh — o SFU LiveKit NÃO carrega o microfone

- `client/src/App.tsx`, hook de voz: `acquireMic` (~3576) abre o
  microfone com `getUserMedia`; a faixa vai para `localStreamRef` e é
  anexada a cada par com `entry.pc.addTrack(track, local)` (~2959).
  Troca de microfone no meio da chamada usa `replaceTrack` em todas as
  conexões (~3798–3805, `switchMic`).
- `client/src/livekit.ts`, `ScreenShareSession`: o LiveKit só publica
  **tela, câmera e dados** (`setScreenShareEnabled`, `setCameraEnabled`,
  `publishData`). Não existe `createLocalAudioTrack` nem publicação de
  microfone no SFU em lugar nenhum. Consequência boa: a supressão de
  ruído se aplica **do mesmo jeito nos dois transportes** — ela vive na
  faixa do microfone, antes de qualquer envio.
- **O áudio da tela NUNCA passa pelo pipeline de voz** (`livekit.ts`
  ~341–352): `echoCancellation: false, noiseSuppression: false,
  autoGainControl: false, channelCount: 2`, preset
  `musicHighQualityStereo`. O RNNoise **nunca** pode tocar o áudio da
  tela — só o microfone. (Música e efeitos de jogo chegariam abafados/
  cortados se passassem por qualquer supressor.)

### 2.2 O que existe hoje: só o supressor do WebRTC (APM do Chromium)

- `acquireMic` pede `echoCancellation: true, noiseSuppression:
  noiseReductionRef.current, autoGainControl: true` (~3592–3594), com
  escada de fallback (microfone escolhido com processamento → sem
  processamento → qualquer microfone).
- `noiseReduction` (`App.tsx` ~1604–1614): **ligada por padrão**,
  lembrada em `localStorage` (`tracfe_noise_reduction`, `"1"`/`"0"`).
- `toggleNoiseReduction` (~4012–4031): vira o flag, salva, e tenta
  `track.applyConstraints({ noiseSuppression: next })` na captura que já
  está no ar — sem sair e entrar na voz. Nem todo navegador aceita a
  troca ao vivo; nesse caso vale na próxima entrada.
- Interface: `voice.noiseReduction` / `voice.toggleNoiseReduction`
  expostos no contexto de voz (~1439–1440, ~4647–4648).
- Configurações → Voz e Vídeo (~25035–25046): botão único "🎧 Redução de
  ruído" (Ligada/Desligada), texto "Corta barulho de fundo (ventilador,
  teclado, rua). Desligue se a sua voz ficar cortada ou robótica."
- **Não existe**: toggle rápido no painel de voz (o painel "Voz
  conectada", ~11156, só tem Vídeo, Compartilhar tela e Desconectar; o
  rodapé do usuário tem mudo/ensurdecer/engrenagem); teste de microfone;
  ajuste de sensibilidade de entrada; push-to-talk (a própria aba diz,
  ~25054: "O FinFo usa detecção de voz automática. Apertar para falar
  (PTT) chega na 1.1.0. Não há teste de microfone nem ajuste de
  sensibilidade de entrada — o cancelamento de eco já vem ligado na
  captura."). A aba mostra o selo "🖥️ Áudio nativo (Electron)" no
  desktop (~24951).
- `attachAnalyser` (~2405): `AnalyserNode` na faixa do microfone para o
  indicador de "falando" / nível. Hoje lê a faixa **crua**; com o
  worklet, deve ler a faixa **processada** (o que os outros ouvem).
- `ensureAudioCtx` (~1945): um `AudioContext` compartilhado, criado sem
  `sampleRate` explícito (herda a taxa do dispositivo — em geral 48 kHz
  no Windows, mas pode ser 44,1 kHz). **O RNNoise exige 48 kHz mono,
  frames de 480 amostras (10 ms).** A cadeia do worklet precisa do seu
  próprio contexto com `sampleRate: 48000` (ou reamostragem no
  processador — ver §4.3).
- **Não existe nenhuma infraestrutura de AudioWorklet no cliente** (zero
  ocorrências de `AudioWorklet`/`MediaStreamDestination` em `client/src`).

### 2.3 O esqueleto RNNoise que já existe (não construído)

`desktop-electron/native/rnnoise/`:

| Arquivo | Papel (verificado) |
|---|---|
| `binding.gyp` | Alvo node-gyp `rnnoise`, N-API puro, `sources: ["rnnoise.cc"]`, sem a biblioteca vendada. |
| `rnnoise.cc` | Stub: compila sem a biblioteca e só responde `isAvailable() → false` / erro `RNNOISE_UNAVAILABLE`. |
| `index.js` | Loader com degradação graciosa: tenta `require("./build/Release/rnnoise.node")`; sem ele, `available === false` e o áudio continua no WebRTC. |
| `README.md` | Passos exatos para terminar no Windows (vendar o Xiph, ligar no `.cc`, `electron-rebuild`, `asarUnpack`) + a alternativa WASM recomendada. |

Precedente registrado em `docs/finfo-voz-captura-nativas.md` §3: o addon
foi esboçado e **deliberadamente não construído** — o ganho marginal
sobre o supressor do WebRTC não justificava o risco de embarcar um
binário nativo nunca testado, e o ponto difícil já era conhecido: tirar
o PCM do caminho de captura do Chromium.

### 2.4 Superfície desktop atual (para não quebrar)

- `desktop-electron/main.js`: `webPreferences` com `contextIsolation:
  true, nodeIntegration: false, sandbox: true` (~397–404). O renderer
  **não pode** dar `require()` num `.node`.
- `desktop-electron/preload.js` (~135): só IPC nomeado
  (`isDesktop`, `getVersion`, `writeClipboard`, `listCaptureSources`,
  `setCaptureSource`, `getAudioInfo`, `setAlwaysOnTop`, `openGoogleAuth`,
  `checkForUpdates`/`downloadUpdate`/`quitAndInstall`, `getAutoStart`/
  `setAutoStart`, `getMinimizeToTray`/`setMinimizeToTray`, eventos de
  deep link/auth/update). **Não existe nenhum canal de áudio/RNNoise.**
- `client/src/desktop.ts`: tipagem `FinfoDesktopApi` espelha o preload.
- Build do instalador: workflow `.github/workflows/desktop-electron.yml`
  (`windows-latest`, Node 20, Bun, `npm ci`, `npm run dist`);
  `desktop-electron/package.json`: Electron `^44.10.1`,
  electron-builder `^26.18.0`; `electron-builder.yml`: sem `asarUnpack`
  e sem incluir `native/rnnoise/` em `files` hoje.

## 3. UX — paridade com o FAQ do Krisp

| # | Comportamento do Krisp (FAQ) | Desenho no FinFo |
|---|---|---|
| (a) | Toggle rápido de supressão de ruído no canal de voz | Botão no painel **"Voz conectada"** (`App.tsx` ~11156, ao lado de Vídeo/Compartilhar tela), visível só quando conectado. Liga/desliga entre o modo atual e "Desligada". Ícone com estado: qual motor está ativo (ex.: "🔇 Ruído: RNNoise" / "Ruído: Padrão" / "Ruído: off"). Não mexer no rodapé do usuário (mudo/ensurdecer/engrenagem ficam como estão). |
| (b) | Configurações → Voz e vídeo → Supressão de ruído → Krisp | A aba Voz e Vídeo ganha a seção **"Supressão de ruído"** substituindo o botão binário atual por um seletor de 3 modos: **Desligada** / **Padrão do navegador** (WebRTC APM — o comportamento de hoje) / **RNNoise** (rede neural, recomendado). Texto de ajuda por modo + o aviso de ambiente silencioso (g). Manter o selo "Áudio nativo (Electron)" no desktop. |
| (c) | Depois de ativado, fica ativo para novos chats de voz até desativar | Nova chave `localStorage`: `finfo_noise_suppression` = `"off" \| "webrtc" \| "rnnoise"`. Ler na inicialização do hook de voz; aplicar em todo `acquireMic` (e em todo rejoin/troca de sala). **Migração da chave antiga**: na primeira leitura, se `tracfe_noise_reduction === "0"` → `"off"`; se `"1"` ou ausente → modo padrão (ver decisão 1, §8). Depois migrar, apagar a chave antiga. |
| (d) | Desliga AUTOMATICAMENTE com CPU alta, avisando o usuário | Ver §6. Medição no próprio worklet + aviso visível (toast + faixa persistente na aba Voz e Vídeo: "A supressão RNNoise foi desligada sozinha porque a CPU estava alta — volte a ligar quando quiser."). O usuário sempre pode religar manualmente. |
| (e) | Funciona em videochamadas e em transmissões ao vivo | Automático: o microfone é a mesma faixa em voz, vídeo e Go Live. O áudio da tela continua fora do pipeline (§2.1). Nenhum código extra por modo — só não ligar o worklet na faixa de tela. |
| (f) | Só filtra os sons DE VOCÊ, não os dos outros | Automático por construção: o worklet só processa a faixa **local** do microfone. O áudio remoto nunca passa por ele. Nenhuma flag por peer. |
| (g) | Em ambiente silencioso com microfone bom pode PIORAR a voz | Texto de ajuda na aba Voz e Vídeo, junto ao seletor: "Em lugar silencioso e com microfone bom, o RNNoise pode deixar a voz artificial — nesse caso use 'Padrão do navegador' ou 'Desligada'." O mesmo aviso aparece no tooltip do botão do painel de voz. |

Fora do escopo desta leva (o FAQ do Krisp não cobre e o FinFo não tem):
teste de microfone e sensibilidade de entrada (itens separados — ver
§7.3; o teste de microfone deve tocar o microfone **processado**, para
o usuário ouvir o efeito da supressão).

## 4. Desenho da solução — caminho recomendado: RNNoise em WASM no AudioWorklet

### 4.1 Por que WASM e não o `.node`

O `.node` vive no processo main; o áudio vive no renderer (Chromium).
Com `sandbox: true` o renderer não dá `require()` no addon, e o main
não tem acesso às `MediaStreamTrack`s do renderer. Alimentar o addon
exigiria mandar cada frame PCM de 10 ms do renderer para o main e de
volta — latência e complexidade sem nenhum ganho sobre rodar o mesmo
algoritmo no próprio renderer. O WASM roda **no AudioWorklet, no
renderer, em tempo real, no web e no desktop**, sem build nativo, sem
mudar o `.exe` para o processamento em si, e sem `electron-rebuild`.
É também o caminho que o próprio `README.md` do stub já recomenda como
"próximo passo mais barato que o addon C++".

### 4.2 Peças novas

| Peça | Arquivo (novo) | Papel |
|---|---|---|
| Modelo RNNoise em WASM | `client/src/audio/rnnoise.wasm` (gerado, §4.4) + `client/src/audio/rnnoise-wasm.ts` (loader: `fetch` + `WebAssembly.instantiate`, expõe `create/process/destroy`) | O algoritmo. Compilado do Xiph, sem nenhuma dependência de rede em runtime. |
| Processador do worklet | `client/src/audio/rnnoise-processor.js` (módulo de worklet, carregado por `audioWorklet.addModule`) | Recebe o PCM cru, chama o WASM frame a frame (480 amostras), devolve o PCM limpo, e mede tempo de processamento por frame (para o auto-off, §6). |
| Cadeia de captura | `client/src/audio/noise-chain.ts` (novo) | Monta/desmonta: `MediaStreamSource(raw) → AudioWorkletNode → MediaStreamDestination`; devolve a faixa processada. Um `AudioContext` dedicado com `sampleRate: 48000` (§4.3). |
| Estado/modos | `client/src/App.tsx` (hook de voz) | Substituir o booleano `noiseReduction` por `noiseMode: "off" \| "webrtc" \| "rnnoise"` + ref; `setNoiseMode(mode)`; `toggleNoiseReduction` vira atalho (alterna entre o modo atual e `"off"`, preservando o último modo não-off). |

### 4.3 A cadeia de captura, passo a passo

```
getUserMedia (mic escolhido)
  constraints: echoCancellation: true,
               noiseSuppression: false,   // <-- SEMPRE false quando o
               autoGainControl: true      //     RNNoise está ativo:
  // o supressor do WebRTC e o RNNoise não podem empilhar — dois
  // supressores brigam e cortam a voz. O eco e o ganho continuam
  // no WebRTC (o RNNoise não faz nenhum dos dois).
        │
        ▼
AudioContext dedicado { sampleRate: 48000 }   // RNNoise exige 48 kHz.
  (Se o dispositivo entregar outra taxa, o AudioContext reamostra
   na entrada; se a taxa do contexto não puder ser 48000, o
   processador reamostra por interpolação linear — ou desiste do
   RNNoise e cai para o modo "webrtc", avisando.)
        │
MediaStreamSource(rawTrack) → AudioWorkletNode(RNNoise)
        │                          │  frames de 128 amostras do
        │                          │  worklet → buffer até 480 →
        │                          │  wasm processFrame → saída
        ▼                          ▼
MediaStreamDestination → processedTrack (audio)
        │
        ├──→ P2P: addTrack / replaceTrack em todas as conexões
        │    (mesmo padrão do switchMic, App.tsx ~3798)
        └──→ attachAnalyser(peerId, processedStream)
             (o medidor passa a refletir o que os outros ouvem)
```

Detalhes que o implementador não pode esquecer:

- **Mono**: o RNNoise processa 1 canal. O `MediaStreamSource` de um
  microfone mono já é mono; se vier estéreo, usar `channelCount: 1`
  no `getUserMedia` ou misturar para mono no processador (somar os
  canais e dividir por 2).
- **Tamanho de frame**: o worklet entrega blocos de 128 amostras; o
  processador acumula num ring buffer até 480 e só então chama o WASM.
  Latência adicionada: ~10 ms de buffer + ~1–3 ms de processamento —
  aceitável para voz.
- **Troca de microfone** (`switchMic`, ~3790): re-adquirir a faixa crua,
  remontar a cadeia no novo dispositivo e `replaceTrack` com a nova
  faixa processada — o modo de supressão sobrevive à troca.
- **Mudo/ensurdecer** (`toggleMute`/`toggleDeafen`, ~3994–4008):
  continuam mexendo em `enabled` da faixa **publicada** (a processada).
  O worklet pode continuar rodando (custo pequeno) ou pausar a entrada
  quando mutado — decisão de implementação, medir antes.
- **Saída da voz / fim da chamada**: desconectar a cadeia na ordem
  inversa (destination → worklet → source → parar a faixa crua), como
  `attachAnalyser` já faz com o par source/analyser (~2405–2424, que
  desconecta o anterior antes de trocar — o mesmo padrão anti-vazamento
  vale aqui).
- **Falha do WASM** (arquivo ausente, `WebAssembly` indisponível,
  `addModule` rejeitado): cair para o modo `"webrtc"` no ato, com toast
  ("Não consegui carregar o RNNoise — usando a redução de ruído padrão
  do navegador.") e o seletor marcando o fallback. Nunca quebrar a
  chamada por causa da supressão.
- **Web**: tudo igual — o WASM funciona no Chrome/Edge/Firefox desktop.
  (O Krisp também está nos navegadores desktop Chrome e Firefox desde
  30/10/2023; o FinFo não precisa de nada a mais para o web.)

### 4.4 Build do WASM (uma vez, fora do build normal)

Fonte: `https://github.com/xiph/rnnoise` (BSD), os mesmos arquivos do
`README.md` do stub (`rnnoise.c/h`, `rnn.c/h`, `rnn_data.c/h`,
`pitch.c/h`, `celt_lpc.c/h`, `arch.h`, `common.h`, `kiss_fft.h`,
`kiss_fftr.h`, `_kiss_fft_guts.h` — sem treino/testes/exemplos).

Passos (numa máquina Linux ou no runner, com o Emscripten SDK):

```bash
git clone https://github.com/xiph/rnnoise vendor/rnnoise-upstream
# copiar os fontes para client/src/audio/rnnoise-src/ (só os listados)
emsdk install latest && emsdk activate latest
emcc vendor/rnnoise-upstream/src/rnnoise.c vendor/rnnoise-upstream/src/rnn.c \
  vendor/rnnoise-upstream/src/rnn_data.c vendor/rnnoise-upstream/src/pitch.c \
  vendor/rnnoise-upstream/src/celt_lpc.c \
  -O3 -s WASM=1 -s MODULARIZE=1 -s EXPORT_NAME=createRnnoise \
  -s EXPORTED_FUNCTIONS='["_rnnoise_create","_rnnoise_process_frame","_rnnoise_destroy","_malloc","_free"]' \
  -s ALLOW_MEMORY_GROWTH=1 -I vendor/rnnoise-upstream/src \
  -o client/src/audio/rnnoise-wasm-out.js
# o .wasm gerado vai para client/src/audio/rnnoise.wasm
```

Empacotamento: o `client/build.mjs` usa `Bun.build` com
`naming.asset: "assets/[name]-[hash].[ext]"` — importar o `.wasm`
como asset no `rnnoise-wasm.ts` (o Bun emite o arquivo em
`client/dist/assets/` e resolve a URL) e o processador do worklet
como asset estático carregado por URL absoluta (`/assets/...`, o
mesmo prefixo absoluto que o build já usa para não quebrar em rotas
aninhadas como `/invite/...`). Validar no smoke que o `.wasm` chega
no `client/dist/` e carrega no Electron sob Xvfb.

## 5. O addon `.node` — plano de build no Windows e o limite dele

### 5.1 O que já está pronto (não recomeçar do zero)

O stub em `desktop-electron/native/rnnoise/` já tem `binding.gyp`,
`rnnoise.cc` e `index.js` verificados (§2.3) e o `README.md` com os
passos. O que falta é só ligar a biblioteca e o build.

### 5.2 Passos exatos para terminar o addon no Windows

1. **Vendar o Xiph**: copiar de `src/` para
   `desktop-electron/native/rnnoise/vendor/rnnoise/` os arquivos
   listados em §4.4 (o modelo treinado vive em `rnn_data.c` — sem ele,
   nada funciona). Licença BSD — manter o aviso de copyright do Xiph
   no diretório vendado.
2. **Ligar a biblioteca no `rnnoise.cc`**: incluir `rnnoise.h`, criar
   o estado com `rnnoise_create(NULL)` (um por microfone), processar
   cada frame de 480 amostras (10 ms a 48 kHz, mono, float) com
   `rnnoise_process_frame(state, out, in)` e liberar com
   `rnnoise_destroy(state)`. Validar o tamanho do frame e lançar erro
   legível quando vier diferente de 480.
3. **Adicionar as fontes ao `binding.gyp`**: incluir os `.c` vendados
   em `sources` e `vendor/rnnoise` em `include_dirs`.
4. **Reconstruir para o Electron no Windows** (runner
   `windows-latest` ou PC do Allef):
   ```powershell
   cd desktop-electron
   npm install --save-dev node-gyp electron-rebuild
   npx electron-rebuild -f -w rnnoise
   ```
   O binário sai em `build/Release/rnnoise.node`, compilado contra os
   headers do **Electron 44** (não contra o Node do sistema). No PC do
   Allef precisa ainda: Node 20 + workload C++ do Visual Studio 2022
   (MSVC) + Python — o `windows-latest` já tem tudo isso.
5. **Embutir no instalador**: em `desktop-electron/electron-builder.yml`,
   adicionar `asarUnpack: ["**/native/rnnoise/build/Release/*.node"]`
   (binário `.node` não pode ficar dentro do asar) e incluir a pasta
   `native/rnnoise/` em `files`. Testar o `.exe` num PC Windows de
   verdade antes de liberar: `require('./native/rnnoise').getInfo()`
   dentro do app empacotado tem que responder `available: true`.
6. **Passo no workflow**: em `.github/workflows/desktop-electron.yml`,
   depois de `npm ci` no `desktop-electron`, adicionar o passo de
   `electron-rebuild` (só roda no `windows-latest`, onde o MSVC
   existe — nunca tentar no Linux). Como o workflow só publica em tags
   `v*`, o binário novo só chega aos usuários com a próxima release do
   `.exe` — mudanças só no renderer chegam pelo site ao vivo, mas o
   `.node` **exige `.exe` novo**.

### 5.3 A ponte que falta (o ponto honesto do desenho)

Mesmo com o `.node` construído, o renderer (sandbox) não pode
`require()`-lo. A única ponte viável sem abrir mão do sandbox é um
**`utilityProcess` do Electron**: o main sobe um processo utilitário
Node que dá `require()` no `.node`; o AudioWorklet do renderer manda
cada frame PCM por `MessagePort` para o utility process, que processa
com `rnnoise_process_frame` e devolve o frame limpo; o worklet publica
o resultado no `MediaStreamDestination`. Custo: uma viagem de IPC por
frame de 10 ms (o `MessagePort` é rápido, mas é uma peça a mais para
falhar, monitorar e reiniciar se o processo morrer). **Recomendação:
não construir a ponte nesta leva.** O WASM (§4) entrega o mesmo
algoritmo sem ela. O `.node` só volta à mesa se o WASM provar custar
CPU demais no uso real — e aí o trabalho é a ponte, não o addon em si
(que já estará pronto pelo §5.2).

## 6. Desligamento automático por CPU alta (paridade com o Krisp)

O Krisp desliga sozinho quando a CPU está muito alta e avisa. No FinFo:

- **Medição**: dentro do processador do worklet, `performance.now()`
  ao redor de cada chamada ao WASM (o worklet tem `performance.now`).
  A cada segundo, o worklet manda pela `port` a média e o p95 do tempo
  por frame + o número de estouros (frames que levaram mais que o
  orçamento) para a thread principal.
- **Limiar proposto** (a validar na medição do §9): média > 7 ms por
  frame de 10 ms numa janela de 5 s, **ou** mais de 10 estouros
  seguidos → auto-off. Referência: o processamento do RNNoise em WASM
  costuma ficar em 1–3 ms por frame num desktop moderno; 7 ms já é
  sinal de máquina sobrecarregada.
- **Ação**: `setNoiseMode("webrtc")` (não `"off"` — o usuário continua
  com alguma supressão), toast "A supressão de ruído RNNoise foi
  desligada sozinha porque a CPU estava alta — a redução padrão do
  navegador continua ligada." + faixa persistente na aba Voz e Vídeo
  até o usuário dispensar ou religar. Registrar o evento (sem áudio,
  só o fato) para diagnóstico.
- **Religar**: sempre manual, pelo botão do painel ou pelo seletor. O
  auto-off nunca religa sozinho.
- **Métrica visível (opcional, se couber na leva)**: na aba Voz e Vídeo,
  mostrar "RNNoise: X ms/frame (média)" quando o modo está ativo — é
  o que permite ao Allef validar o custo real no PC dele.

## 7. Relação com os outros trabalhos

### 7.1 Escopo aprovado da 1.1.0

A 1.1.0 já inclui "supressão de ruído real" — **este documento é esse
item**. Não cria item novo. Os outros itens da 1.1.0 (push-to-talk e
sensibilidade do microfone, threads, mensagens de voz, enquetes, emojis/
stickers/GIFs customizados, Soundboard) **não dependem** deste desenho
e não são tocados por ele. Exceção: o **teste de microfone** (delta do
guia de solução de problemas, art. 33030151293079) é pré-requisito de
validação deste item — o teste deve tocar o microfone **processado**,
para o usuário ouvir o efeito da supressão antes de entrar na voz.

### 7.2 Go Live (em implementação paralela)

- **Sem conflito de código**: o Go Live mexe em `startShare` /
  `switchShareSource` / `CaptureSourceModal` / PiP / palco /
  `livekit.ts` (tela, câmera, qualidade, pop-out). A supressão de ruído
  mexe em `acquireMic` / `switchMic` / `toggleNoiseReduction` / cadeia
  de áudio do microfone. As duas frentes só se encontram em dois
  lugares, e em seções diferentes:
  - Painel **"Voz conectada"** (`App.tsx` ~11156): o Go Live põe o
    botão Tela; a supressão põe o botão rápido de ruído. Coordenar a
    posição (ruído ao lado de Vídeo/Tela, mesma grade 2 colunas ou
    terceira linha — decidir na implementação, sem remover o botão
    do outro).
  - Aba **Voz e Vídeo**: o Go Live põe o toggle de prévia da
    transmissão, o toggle de aceleração de hardware e o teste de
    microfone; a supressão põe o seletor de 3 modos. Seções separadas,
    sem sobreposição.
- **Sem migração**: tudo é cliente + `localStorage`. Nenhuma tabela,
  nenhuma mudança de servidor, nenhum conflito com a migração 0035
  (cor do nome) nem com o journal do Drizzle.
- **Regra de ouro compartilhada**: o áudio da tela nunca passa por
  processamento de voz (`livekit.ts` ~341). Se o Go Live algum dia
  quiser suprimir o ruído do áudio da tela, é outro desenho — não
  ligar o worklet do microfone na faixa de tela.

### 7.3 O que fica para depois

- Regiões de voz por canal (FAQ do guia de problemas) — fora.
- Modo streamer, clipes, multistream, fundo de vídeo — fora (backlog
  do Go Live).
- Sensibilidade de entrada e push-to-talk — já são itens da 1.1.0,
  separados deste.
- A ponte `utilityProcess` + `.node` (§5.3) — só se o WASM provar
  custar CPU demais.
- Supressão no **web móvel** — o FinFo é desktop-first ("não é para
  celular"); o WASM funcionaria, mas não é alvo de teste.

## 8. Decisões que o Allef precisa tomar

1. **Modo padrão ao lançar o RNNoise**: (a) `rnnoise` para todo mundo
   (paridade com o Krisp, que vem ligado no Discord), ou (b) manter
   `webrtc` como padrão e deixar o RNNoise como opção? Recomendação:
   (a), **depois** do teste de audição no PC dele — até lá, o padrão
   continua `webrtc` e o RNNoise aparece como opção.
2. **WASM primeiro, `.node` depois?** Recomendação: sim — WASM na
   1.1.0; o `.node` só se a medição de CPU pedir. Se ele quiser o
   addon nativo mesmo assim, o §5.2 está pronto para executar.
3. **Botão rápido no painel "Voz conectada"**: sim ou só nas
   Configurações? Recomendação: sim (é a paridade com o toggle do
   Krisp dentro do canal de voz).
4. **Manter o stub `.node` no repo?** Recomendação: sim, como
   documentação + base do passo futuro; não embarcar binário nenhum
   até a ponte do §5.3 existir.

## 9. Verificação (para quem implementar)

- `bun run typecheck` limpo; `bun run build` com o `.wasm` e o
  processador do worklet em `client/dist/assets/` (conferir o hash no
  bundle e o carregamento por URL absoluta).
- Bateria de API canônica (servidor fresco + banco limpo, LiveKit
  dummy, `FINFO_ADMIN_USER_ID=admin` só no env do servidor): **nada
  muda no servidor**, então a bateria tem que continuar passando
  igual — rodar para provar que não houve regressão.
- Smoke Electron/Xvfb com CDP real: (1) trocar entre os 3 modos sem
  sair da voz; (2) trocar de microfone com RNNoise ligado — a
  supressão sobrevive; (3) mutar/ensurdecer com RNNoise ligado;
  (4) simular falha do WASM (renomear o asset) — cai para `webrtc`
  com toast, sem quebrar a chamada; (5) auto-off simulado (atraso
  artificial no processador) — desliga e avisa; (6) o áudio da tela
  continua sem supressão (música/efeitos não abafam) com o RNNoise
  ligado no microfone.
- Medição de CPU/qualidade: estatísticas do worklet (média/p95 por
  frame) + teste de audição A/B no PC do Allef (latido, aspirador,
  teclado, rua) comparando `off` / `webrtc` / `rnnoise`, em ambiente
  barulhento e em ambiente silencioso (para confirmar o aviso do §3g).
- Entrada no topo do `TEST-REPORT.md` marcada NÃO PUBLICADO; versão
  mantida em 1.0.18 nos arquivos até a decisão de publicação da 1.1.0.

## 10. O que só dá para confirmar no PC do Allef

- O custo real de CPU do WASM num PC Windows comum (o limiar do §6 é
  proposta até medir lá) e se o auto-off dispara sem motivo.
- A qualidade percebida do RNNoise vs. o APM do WebRTC na voz dele
  (microfone e ambiente reais), nos dois ambientes (barulhento e
  silencioso).
- O `.node` construído (`available: true`) e o `asarUnpack` no
  instalador — só existem no Windows; neste ambiente Linux não dá nem
  para compilar nem para validar o binário.
- O teste de audição com outra pessoa ouvindo (a supressão só existe
  para quem ouve — o transmissor não escuta o próprio microfone
  processado sem o teste de microfone).
