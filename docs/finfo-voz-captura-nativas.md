# FinFo — Voz e captura de tela NATIVAS no desktop (Electron)

Data: 2026-12-07. Decisão do Allef: voz e captura nativas no app de desktop,
como no Discord. O web continua com WebRTC/getDisplayMedia — o nativo é SÓ
para o .exe Electron. Mudanças só no renderer chegam ao .exe pelo site ao
vivo; mudanças no processo principal (main.js/preload) exigem .exe novo,
construído no GitHub Actions (windows-latest).

## 0. Como o Discord faz (resumo, em palavras próprias)

O Discord desktop é Electron + Chromium. O transporte de voz é WebRTC/Opus
— o mesmo que o FinFo já usa. O "nativo" dele está nas camadas em volta:

- Captura de tela/janela via `desktopCapturer` do Electron (a API nativa de
  enumeração de telas e janelas do SO), com áudio do sistema (loopback).
- Processamento de áudio nativo: o Discord usa o Krisp (proprietário) para
  supressão de ruído; o equivalente aberto é o RNNoise (Xiph).
- Extras nativos que NÃO são o escopo aqui: detecção de jogo, overlay,
  atalhos globais.

Ou seja: "nativo" não é trocar o WebRTC — é a captura e o processamento de
áudio passarem por APIs do SO/Electron em vez do `getDisplayMedia` /
`getUserMedia` genérico do navegador.

## 1. Captura de tela nativa — só API do Electron, sem C++

O caminho moderno (Electron 22+; o FinFo usa Electron 44) é:

- Main: `session.defaultSession.setPermissionRequestHandler()` liberando
  `media` e `display-capture`, e
  `session.defaultSession.setDisplayMediaRequestHandler()` para resolver
  cada pedido de `getDisplayMedia`.
- O handler resolve com `{ video: source, audio: 'loopback' }` — no
  Windows/Linux o áudio do sistema (loopback) é suportado nativamente; no
  macOS 13+ precisa das flags de recurso do Chromium (não é o alvo v1,
  que é Windows).
- O caminho antigo (`getUserMedia` com `chromeMediaSource: 'desktop'` +
  `chromeMediaSourceId`) está depreciado/removido na documentação atual
  do desktopCapturer — NÃO usar.

Seletor próprio (estilo Discord, não o picker genérico do Chrome):

- Main expõe via IPC `finfo:list-capture-sources`, que chama
  `desktopCapturer.getSources({ types: ['screen', 'window'],
  thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: true })`
  e devolve `id`, `name`, `thumbnail` (data URL) e `appIcon` (data URL).
- Fluxo (pré-seleção, o mais simples e sem corrida): o renderer abre o
  modal de escolha (React, com miniaturas) → o usuário escolhe → o
  renderer grava a escolha via IPC `finfo:set-capture-source` →
  o renderer chama `getDisplayMedia` → o handler do main resolve com a
  fonte gravada + `audio: 'loopback'` e limpa a escolha. Cancelar o modal
  = nunca chamar `getDisplayMedia` (nenhum handler envolvido).
- O handler DEVE validar o id contra um `getSources` fresco (não confiar
  cegamente no id que veio do renderer) e, sem escolha gravada, resolver
  com a primeira tela (fallback) em vez de travar.

Integração com o código atual (`client/src/App.tsx`, hook de voz/tela):

- O `startShare` atual tem dois caminhos: SFU (`lkRef.current.startShare()`,
  ver `client/src/livekit.ts`) e P2P (`getDisplayMedia({ video, audio: false })`,
  ~linha 2493). Como o handler do main intercepta QUALQUER `getDisplayMedia`
  no Electron, a pré-seleção vale para os dois caminhos — basta gravar a
  escolha antes da chamada, nos dois.
- No desktop, o seletor próprio substitui o picker do navegador; no web,
  `getDisplayMedia` continua exatamente como hoje (fallback).
- Trocar a fonte no meio da transmissão: parar a faixa de vídeo atual,
  reabrir o seletor, novo `getDisplayMedia` e `replaceTrack` em todas as
  conexões (mesmo padrão do `selectMic`/`replaceTrack` da voz) — sem sair
  da voz.
- Não regredir: espectador, PiP e tela cheia não mudam.

## 2. Voz nativa — caminho nativo do Electron/Chromium, sem C++ (v1)

- Transporte continua WebRTC/Opus (igual ao Discord).
- Processamento de áudio: o módulo nativo de áudio do WebRTC dentro do
  Chromium (AudioProcessingModule, C++) via constraints `echoCancellation`,
  `noiseSuppression` e `autoGainControl` — o `acquireMic` já aplica isso
  (~linha 2166). No Electron as mesmas constraints valem; o ganho "nativo"
  é a enumeração confiável de dispositivos e o permissionamento via
  handler da sessão (sem o sermão de permissão do Chrome no desktop).
- Enumeração de dispositivos: `navigator.mediaDevices.enumerateDevices`
  funciona no renderer do Electron. Manter os seletores existentes de
  microfone/fone das Configurações do sistema (Voz e Vídeo) no mesmo
  código — no desktop os rótulos vêm populados sem a dança de permissão
  prévia, porque o handler da sessão já libera `media`.
- `setSinkId` funciona no renderer do Electron: manter como está.
- Mostrar um indicador "Áudio nativo (Electron)" na aba Voz e Vídeo
  quando estiver no desktop, para o usuário ver que está no caminho
  nativo.
- Detecção de desktop no renderer: hoje o cliente NÃO referencia
  `window.finfo` em lugar nenhum. Criar a tipagem (ex.:
  `client/src/desktop.d.ts` ou ampliar `media.d.ts`) e um helper
  `isDesktopApp()` que checa `window.finfo?.isDesktop?.() === true`.

## 3. Supressão de ruído RNNoise — desenho pronto, NÃO construído agora

Decisão: o addon RNNoise é documentado e esboçado (stub), mas NÃO é
construído nem incluído no instalador neste pacote.

Motivos (honestos):

- Um addon N-API precisa de node-gyp + headers do Electron
  (electron-rebuild) + toolchain MSVC, que só existem no runner
  `windows-latest` do GitHub Actions. Neste ambiente Linux não dá para
  construir nem validar um binário Windows — e embarcar no instalador um
  binário nativo nunca testado é risco, não entrega.
- O ganho marginal sobre o supressor nativo do WebRTC (que já roda no
  Chromium) não justifica esse risco agora.
- O ponto mais difícil nem é compilar o RNNoise: é tirar o PCM do
  caminho de captura do Chromium para alimentar o `rnnoise_process_frame`
  e devolver o áudio processado — o que exigiria um AudioWorklet
  intermediário de qualquer forma.

O que fica pronto neste pacote:

- `desktop-electron/native/rnnoise/` — esqueleto: `binding.gyp`,
  `rnnoise.cc` (wrapper mínimo, sem a biblioteca vendada), `index.js`
  (loader que tenta `require` o addon e degrada graciosamente para o
  processamento do WebRTC quando ele não existe) e `README.md` com os
  passos exatos para terminar no Windows (vendar o rnnoise.c/h do Xiph,
  `electron-rebuild`, `asarUnpack` no electron-builder.yml).
- Alternativa recomendada registrada no README: compilar o RNNoise para
  WASM e rodar num AudioWorklet — sem build nativo, portátil, e funciona
  no web também. É o próximo passo mais barato que o addon C++.
- O workflow `desktop-electron.yml` NÃO ganha passo de build nativo
  agora (não adicionar passo de CI não testado).

## 4. Superfície do preload (ampliar, sem quebrar o que existe)

Manter `isDesktop/getVersion/getPlatform/onDeepLink` e acrescentar:

- `finfo.listCaptureSources()` → `Promise<{ id, name, thumbnail,
  appIcon }[]>` (miniaturas como data URL; main serializa o NativeImage).
- `finfo.setCaptureSource(id, { audio?: boolean })` → grava a escolha
  para o próximo `getDisplayMedia` (validada no main).
- `finfo.getAudioInfo()` → `Promise<{ native: true }>` (ou similar) para
  o renderer confirmar o caminho nativo (opcional; se for trivial,
  pode ser só `isDesktop()`).

Segurança (não mudar): `contextIsolation: true`, `nodeIntegration: false`,
`sandbox: true`. Nenhuma exposição de Node ao renderer; só IPC com
canais nomeados e validação no main.

## 5. Matriz de fallback

| Ambiente | Captura de tela | Voz |
|---|---|---|
| Web (Chrome/Edge) | `getDisplayMedia` como hoje | WebRTC + constraints, como hoje |
| Desktop, tudo ok | Seletor próprio + `desktopCapturer` + áudio do sistema | Mesmo WebRTC, enumeração nativa, indicador "nativo" |
| Desktop, desktopCapturer falha | `getDisplayMedia` direto (picker padrão do Electron) | WebRTC, como hoje |
| Desktop, sem escolha gravada | Handler resolve com a primeira tela | — |

## 6. O que precisa de .exe novo

- `desktop-electron/main.js` e `preload.js` mudam → .exe novo, construído
  no GitHub Actions (workflow `desktop-electron.yml` já existe; sem
  mudanças nele neste pacote). NÃO disparar o workflow aqui.
- Mudanças só no renderer (modal do seletor, detecção de desktop, Voz e
  Vídeo) chegam ao .exe instalado pelo site ao vivo, sem reinstalar.

## 7. Testes

- `bun run typecheck`, `bun run build`, `./test-api.sh` (tem que ficar
  403/403 — nada muda no servidor).
- Smoke test do Electron sob Xvfb: janela abre, `window.finfo` expõe a
  nova superfície, `listCaptureSources` responde sem travar (no Xvfb
  pode vir lista vazia ou só a tela — o que vale é não travar e a
  superfície existir).
- Só testável no Windows (com o .exe novo): seletor com miniaturas,
  áudio do sistema no loopback, troca de fonte no meio da transmissão,
  voz nativa com duas pessoas, RNNoise (quando existir).
