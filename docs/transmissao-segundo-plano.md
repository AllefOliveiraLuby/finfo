# Transmissão de tela em segundo plano — diagnóstico e desenho

**Status:** diagnóstico e desenho — NÃO implementado, NÃO publicado.
**Data:** 2026-12-11. **Versão do app no diagnóstico:** 1.0.18 (a 1.0.19 está em preparo com os fixes de convite/copiar/cargos; este desenho não depende dela).
**Pedido do Allef:** "A tela de transmissão de tela precisa ficar rodando em segundo plano".
**Decisão do Allef (Go Live, 2026-12-11 10:38–10:39):** a transmissão tem de continuar em segundo plano ao trocar de janela, minimizar ou navegar no app, **sem ficar preta para quem assiste**; referência é o artigo oficial do Discord sobre transmissões, a replicar no FinFo. Outras decisões do Go Live já tomadas: tudo liberado para todos por enquanto (sem trava de qualidade por Turbo), **limite de 50 espectadores por transmissão** (igual ao Discord), Aplicativos primeiro, detecção de jogo + overlay fora da primeira leva, prévia ligada por padrão.

> Regra deste documento: nada aqui foi implementado. É o mapa para a implementação, que vem depois da 1.0.19 publicada. Nenhum código foi editado no diagnóstico.

---

## 1. Resumo executivo

| Caso | Comportamento atual (1.0.18) | Veredito |
|---|---|---|
| **(a1) Tela inteira + trocar de janela / foco** | Continua. A captura é da tela toda, então a janela que vem para a frente aparece normalmente. | ✅ Já funciona |
| **(a2) Só a janela + trocar de janela / foco** | A captura fica presa a **uma** janela (não segue o foco) — isso é o esperado. | ✅ Por desenho |
| **(a2) Só a janela + minimizar a janela compartilhada** | **Tela preta para quem assiste.** Nenhum método de captura gera frames de janela minimizada (WGC, DXGI e Chromium). O track não termina (`onended` não dispara), então a transmissão segue "viva" e ninguém é avisado. | ❌ Problema real — precisa de detecção + reação |
| **(b) Navegar dentro do app (sair de Voz & Tela p/ o chat)** | Continua. O palco é o mesmo nas duas views e o PiP flutuante fica na raiz do app. | ✅ Já funciona |
| **(c) Minimizar o FinFo** | Continua (testado 35 s). Timers seguem a 1/s. | ✅ Curto prazo; ⚠️ risco após ~5 min |
| **(c) Fechar (X) → bandeja** | Continua (testado 70 s com o X real). Janela escondida, presença e `sharing=true` vivos. | ✅ Curto prazo; ⚠️ risco após ~5 min |
| **(c) Escondido por muito tempo (> 5 min)** | **Não provado; risco alto.** O Chromium aplica *intensive throttling* (timers até 1/min) em renderer escondido, e o heartbeat da sessão é de 10 s com expiração de 25 s no servidor. | ⚠️ Precisa do fix da Fase 0 |

O buraco principal é **(a2)**: janela minimizada = preto sem aviso. O segundo buraco é **(c) longo**: heartbeat no renderer pode morrer por throttling. Todo o resto já funciona como o Discord.

---

## 2. Como a transmissão funciona hoje (ciclo de vida)

### 2.1 Início da captura (desktop)

- `desktop-electron/main.js` ~264–360: `desktopCapturer.getSources({types:["screen","window"]})` via IPC `finfo:list-capture-sources`; o renderer escolhe no seu próprio modal e grava a escolha via `finfo:set-capture-source`; depois chama `getDisplayMedia`.
- `setDisplayMediaRequestHandler` intercepta **qualquer** `getDisplayMedia` (P2P e SFU) e resolve com a fonte gravada (validada contra um `getSources` fresco) ou com a primeira fonte `screen:` como fallback. Áudio do sistema (loopback) só no Windows e só quando a escolha marcou áudio (telas; janelas não têm).
- O caminho antigo `getUserMedia` + `chromeMediaSource: 'desktop'` está depreciado e não é usado.
- `preload.js` expõe `window.finfo.listCaptureSources / setCaptureSource / getAudioInfo` (contextIsolation ligado, sem Node no renderer).
- Seletor: `CaptureSourceModal` (`client/src/App.tsx` ~20271): dois modos, "🖥️ Tela inteira" (padrão, primeira tela pré-selecionada) e "🎮 Somente o jogo" (janela). Checkbox de áudio só para telas. Botão "Transmitir" (início) / "Trocar fonte" (troca).
- Desenho original em `docs/finfo-voz-captura-nativas.md` (2026-12-07).

### 2.2 Publicação do track

- **SFU:** `client/src/livekit.ts` `startShare()` (~232) usa `room.localParticipant.setScreenShareEnabled(true, ...)` com áudio do sistema (Opus estéreo, sem AGC/supressão de ruído/cancelamento de eco, `musicHighQualityStereo`), `VideoPresets.h1080`, `contentHint "motion"`, teto 2,5 Mbps / 30 fps, VP9/AV1 SVC ou H264/VP8 simulcast. `stopShare()` desfaz a publicação. LiveKit client `^2.26.2`; Electron `^44.10.1`.
- **P2P (fallback sem LiveKit):** `startShare` em `App.tsx` (~3857) usa `navigator.mediaDevices.getDisplayMedia` com teto por tier. Transmitir sem estar na voz exige SFU + sessão de share explícita (`api.startShareSession`, kind `"screen"`); sem isso, recusa.
- **Fim do track:** `vt.onended = () => stopShareInternal()` em todos os caminhos — se o SO/navegador encerra o track (usuário clica "Parar de compartilhar", janela compartilhada **fecha**), a transmissão termina. **Minimizar não encerra o track** — só para de gerar frames.
- **Paradas:** `stopShareInternal` (~3124) desfaz a publicação no SFU, para os tracks locais e remove os senders P2P. Seus únicos chamadores são `vt.onended`, `toggleShare`, `teardownRoom(keepScreen=true)` (sair da voz assistindo mantém a tela remota; a própria transmissão para porque "não dá para transmitir fora da voz"), linha 4099 (caminho parar-vídeo) e falha na troca de fonte (~4134). **Nenhum handler de troca de view, minimize ou visibilidade chama `stopShareInternal`.** Não existe handler de `visibilitychange` em `App.tsx`.

### 2.3 Troca de fonte ("Change Window" do Discord, já existe)

- `switchShareSource` (`App.tsx` ~4117, só desktop): reabre o seletor. No SFU, para e reinicia a transmissão (interrupção breve; falha encerra a transmissão de forma limpa). No P2P, usa `replaceTrack` em todos os senders (sem corte; o stream antigo é parado depois).
- Botões: cabeçalho do palco (`App.tsx` ~9412, título "Trocar a tela ou janela transmitida sem sair da voz") e cabeçalho do PiP (~13224, aria-label "Trocar fonte da transmissão").

### 2.4 Navegação dentro do app (caso b)

- Views: `"arena"` (chat) | `"sanctuary"` | `"voice"` (Voz & Tela). `renderStage()` (~9285) é usado **nas duas** views — chat (linha 11453) e voz (linha 10884) — então o palco do espectador persiste ao navegar para o chat.
- O palco minimizado vira um **PiP flutuante na raiz do App** (linha ~13139, `stageActive && allowed && stageMinimized`), arrastável, com botão "⇄" de trocar fonte (só desktop), tela cheia, mudo, voltar ao palco e fechar-para-mim.
- `stageActive = (voice.sharing || visibleRemoteScreens.length > 0 || voice.spectating) && !screenClosedForMe` (~6508). Fechar o palco para si (`closeScreenForMe`) esconde só para aquele usuário; a transmissão continua para os outros.

### 2.5 Heartbeats e expiração (servidor)

- Heartbeat da sessão de share: a cada **10 s** (`App.tsx` ~4237, `api.shareHeartbeat`); o servidor considera a sessão morta se `lastSeen` for mais velho que **25 s** (`server/src/server.ts:442`) e o cliente para a publicação local quando o servidor diz que a sessão morreu.
- Heartbeat de voz: a cada **~4 s** (`App.tsx` ~3787, `api.voiceHeartbeat`); presença é viva se `lastSeen` estiver dentro de 25 s (`server.ts:429`); participantes de voz obsoletos são apagados após **60 s** (`server.ts:582`, faxina a cada 5 min).
- **Ambos os heartbeats vivem no renderer.** É o ponto frágil do caso (c) longo.

### 2.6 Bandeja / minimizar (processo main)

- `mainWindow.on("close")` (`desktop-electron/main.js` ~407) esconde a janela em vez de encerrar quando minimizar-para-bandeja está ligado (comentário: "a voz e a tela continuam"); sair de verdade só pelo menu da bandeja, before-quit ou com o interruptor desligado.
- Minimizar-para-bandeja **vem ligado por padrão** (`getMinimizeToTrayState`, ~48).
- `webPreferences` (~397) **não define `backgroundThrottling`** — ou seja, é o padrão (`true`): o Chromium limita timers em renderers em segundo plano/escondidos, e o *intensive throttling* (após ~5 min escondido) pode esticar o heartbeat de 10 s para ~1/min — acima da expiração de 25 s da sessão. É o risco central do caso (c) longo; não foi provado ao vivo (ver §3.3).
- Espectador: `track.onended` remoto remove a tela remota (~2763); `onRemoteScreenGone` → `removeRemoteScreen`. **Não existe detecção de frame preto nem tratamento de `onmute`.**

---

## 3. Evidência — o que foi provado (smokes, 2026-12-11)

Ambiente: servidor fresco + banco limpo + Electron real no Xvfb (`:99`, 1280×800) + CDP. Scripts em `hidden_files/smokes-bg/` (o principal: `finfo-share-background-smoke.mjs`; sondas focadas em `/tmp/probe*.mjs` — resumo consolidado em `hidden_files/smokes-bg/evidencias-segundo-plano-2026-12-11.log`).

### 3.1 Caso (b) — navegar no app: PROVADO ✅

Smoke principal (rodada 4, P2P, sem LiveKit): **17 PASS, 4 FAIL** (os 4 FAILs são limitações do ambiente, ver §3.5).

- No chat, palco continua e prévia avança: `t 24.1→26.2, lum 50.5` — PASS.
- Trocando de sala de texto, transmissão continua: `{w:1280, h:720, t:27.7, lum:47.9}` — PASS.

### 3.2 Caso (a1) — tela inteira + trocar de foco: PROVADO ✅

- Tela inteira segue o foco (janela do Bob na frente, frames continuam): `lum 50.3→51.6, t=31.1` — PASS.

### 3.3 Caso (c) — minimizar / bandeja: PROVADO (curto prazo) ✅, longo prazo NÃO provado ⚠️

- **Minimizar a janela do FinFo por 35 s** (CDP `Browser.setWindowBounds`, `windowState: minimized`): `visibility=hidden`, tick de 1 s avançou `35` em 35 s, `sharing=true` — PASS. Timers ainda disparam a 1/s com a janela minimizada.
- **X real → bandeja por 70 s** (sonda 6, `xdotool windowclose` = `_NET_CLOSE_WINDOW`, o mesmo que clicar no X): alvo CDP continua listado, Ana continua na presença com `sharing=true` por 70 s, tick `3→64`. **O caminho fechar-para-bandeja funciona como desenhado.**
- **Não provado:** esconder por > 5 min (quando o *intensive throttling* entra). Ninguém ficou 10 min com o app escondido neste diagnóstico. O teste está no checklist (§7).

### 3.4 Caso (a2) — janela minimizada: NÃO reproduzível neste ambiente; comportamento conhecido por código + fonte ❌

- **O `desktopCapturer` no Xvfb só devolve a tela** (sonda 9, `window.finfo.listCaptureSources()`): `[{id: "screen:400:0", name: "Entire screen"}]` — **zero janelas**. Por isso a grade "Somente o jogo" fica sempre vazia aqui e nenhuma janela pôde ser selecionada (sondas 7 e 8). Sem gerenciador de janelas no Xvfb, minimizar/restaurar também não é confiável.
- O que se sabe por código + pesquisa (relatório do Discord, §4): a captura de janela fica presa a **uma** janela (não segue o foco) e, com a janela minimizada, o capturer do Chromium não gera frames — **o espectador vê preto, o track continua "vivo"** (não há `onended` para minimizar) e quem transmite não é avisado. É o pior caso: falha silenciosa.
- **Precisa de teste ao vivo no Windows do Allef** (§7).

### 3.5 Limitações do ambiente de teste (não são bugs do app)

- **UDP bloqueado neste sandbox** (`PermissionError: Operation not permitted` ao abrir socket UDP). O ICE P2P nunca conecta aqui: o Bob recebia o track remoto, mas ele ficava `muted`, `0×0`, sem frames, mesmo com a sinalização funcionando (sonda 3). Em PCs reais (UDP liberado + TURN da VPS) o P2P funciona. **O lado do espectador não pôde ser validado aqui** — só o lado de quem transmite.
- **`window.close()` no renderer destrói a janela sem passar pelo handler de `close` do main** (sondas 4 e 5): alvos CDP somem (`[]`), presença some em < 10 s, e a linha de log do handler nunca aparece — no Electron 44 deste ambiente, o `window.close()` do renderer contorna o "fechar minimiza para a bandeja". **O app não chama `window.close()` em lugar nenhum** (grep vazio), então não é um bug vivo — é uma armadilha latente: qualquer botão "Fechar" futuro tem de usar IPC, nunca `window.close()`. (Detalhe: na sonda 6, com o X real, a linha de log do handler também não apareceu no stdout capturado, mas o comportamento — janela escondida, não destruída — prova que o `hide()` rodou; provável buffer do pipe de captura, não conclusão.)
- O smoke principal teve 4 FAILs, todos ambientais ou de seletor da sonda: Bob sem vídeo remoto (UDP bloqueado), modal de troca não aberto (seletor errado — o título no modo troca é "Trocar o que você está transmitindo", não "Escolha o que transmitir"), e os dois do caso C2 na rodada 4 (o `window.close()` artificial destruiu a janela — ver item anterior).

---

## 4. O que o Discord faz diferente (resumo do relatório)

Fonte: `~/workspace/research_notes/discord-screen-share-black-screen-window-20261211-1305/report.md` (pesquisa ao vivo de 2026-12-11; não refeita aqui).

- A documentação oficial do Discord **não tem seção específica** sobre preto-ao-trocar-de-janela; o guia lista só passos genéricos (internet, reiniciar/atualizar, desativar aceleração de hardware, rodar como admin, permissão de gravação de tela).
- A diferença real: o Discord oferece captura da **tela inteira** ("Screens") — trocar de janela só mostra a nova janela em primeiro plano; a captura de janela fica presa a uma janela e se troca com **"Change Window"**.
- Pipeline nativo: hook por DLL injetada (a "tecnologia avançada") e, no Win11+, **Windows Graphics Capture (WGC)**. O WGC lê a superfície composta pelo DWM, então uma janela **ocluída / coberta / sem foco continua gerando frames** — diferente de GDI `BitBlt` / DXGI, que só veem o que está na tela. Citação do relatório: *"Minimising is the exception for every method: a minimised window produces no (or black) frames under WGC, DXGI and Chromium/WebRTC alike."*
- **Nenhum método sobrevive a minimizar.** O que o Discord faz é: não deixar o usuário cair nesse buraco sem perceber — captura de tela como padrão, troca de janela explícita, e detecção de minimize/fechar com reação.
- Confiança da pesquisa: alta para os fatos do Discord e para o comportamento minimizado/ocluído (Microsoft Learn, fonte do Chromium, OBS, Electron); média para o capturer padrão exato do Chromium na versão do Electron do app (o WGC como padrão no Win11 era um experimento Finch; DXGI seguia como padrão de tela).

**O que se aplica ao FinFo (Electron + LiveKit SFU, captura nativa via desktopCapturer + setDisplayMediaRequestHandler):**

| Prática do Discord | Aplicável ao FinFo? |
|---|---|
| Tela inteira como padrão | ✅ Sim — já é o padrão do seletor; falta só deixar explícito e resistente (Fase 0) |
| WGC nativo para janela (lê o DWM, sobrevive a oclusão) | ⚠️ Sim, mas exige addon nativo — Fase 1 (ver §5.3) |
| "Change Window" | ✅ Já existe (`switchShareSource`, botão ⇄) |
| Detectar minimize/fechar e reagir (segurar último frame / trocar p/ tela / avisar) | ❌ Falta — é o coração deste desenho |
| Minimizar = sem frames em qualquer método | Não resolvível — mitigar, não "corrigir" (§8) |

---

## 5. Desenho da solução

Princípio: **a transmissão é um serviço do app, não da view.** O track, a sessão e os heartbeats têm de sobreviver a: troca de view, minimize, bandeja e troca de janela. O espectador nunca vê preto sem aviso.

### 5.1 Comportamento alvo por caso

| Caso | Alvo |
|---|---|
| **(a1) Tela inteira, troca de janela/foco** | Sem mudança — continua como hoje. A tela inteira mostra o que estiver na frente. |
| **(a2) Janela, troca de foco** | Sem mudança — a captura fica na janela escolhida (não segue o foco). O seletor deixa isso claro ("Só a janela do game — o resto fica de fora"). |
| **(a2) Janela minimizada** | Em até 3 s o app detecta (fonte sem frames) e reage, nesta ordem: (1) **segura o último frame bom** para quem assiste (nunca preto); (2) mostra ao transmissor "A janela foi minimizada — os espectadores veem o último frame" com botões **"Trocar janela"** e **"Mudar para tela inteira"**; (3) se o transmissor não reagir em 30 s, **troca sozinha para a tela inteira** (ou encerra com aviso, conforme decisão §9). Se a janela **fechar**, o track termina (`onended` já existe) — manter. |
| **(a2) Janela ocluída/coberta (não minimizada)** | Com o capturer atual do Chromium: pode falhar (depende do método). Com WGC (Fase 1): funciona — o DWM compõe a janela mesmo coberta. |
| **(b) Navegar no app** | Sem mudança — já funciona. Garantir por teste de regressão (o smoke do §3.1 vira teste permanente) e nunca acoplar o ciclo de vida do track à view. |
| **(c) Minimizar o FinFo** | Continua por tempo indefinido: heartbeats e keepalive do LiveKit/P2P vivos mesmo escondido. |
| **(c) Fechar (X) → bandeja** | Continua por tempo indefinido, igual a minimizar. Restaurar pela bandeja volta ao palco/PiP sem reiniciar a transmissão. |
| **(c) Sair de verdade (menu da bandeja → Sair)** | Encerra tudo de forma limpa (voz + tela), como hoje. |
| **Espectador** | Nunca vê preto sem explicação: se a fonte do transmissor ficar sem frames, o palco congela no último frame bom e mostra "Transmissão pausada — aguardando a janela voltar" em vez de preto. |

### 5.2 Fase 0 — sem código nativo (fazer primeiro; resolve (c) e mitiga (a2))

1. **Tela inteira como padrão resistente.**
   - `client/src/App.tsx` — `CaptureSourceModal` (~20271): o modo padrão já é `"screen"`. Reforçar: no modo "game", mostrar o aviso "Se você minimizar o jogo, quem assiste vê a tela congelada — prefira Tela inteira para mostrar várias janelas" (texto curto, no próprio modal). Sem mudança de comportamento, só de comunicação.
   - `desktop-electron/main.js` — `setDisplayMediaRequestHandler` (~300–360): manter o fallback para a primeira `screen:` quando a fonte gravada não existir mais (já existe; não mexer no comportamento, só garantir que a troca automática da Fase 0 usa o mesmo caminho).
2. **Acabar com o risco de throttling do renderer escondido.**
   - `desktop-electron/main.js` — `createWindow()`, `webPreferences` (~397): adicionar `backgroundThrottling: false`. Uma linha; mantém os timers do renderer vivos com a janela escondida/minimizada. Custo: um pouco mais de bateria/CPU em segundo plano — aceitável para um app em chamada (o Discord faz o equivalente). É o fix mínimo do caso (c) longo.
   - **E, como camada robusta, mover os heartbeats para o processo main:** quando a transmissão/voz começa, o renderer envia ao main (`ipcMain.handle` novo, ex.: `finfo:keepalive-start`) o `token` + `sessionId`/`roomId`/`peerId`; o main mantém um `setInterval` próprio (10 s share / 4 s voz) chamando `POST /actions` (`shareHeartbeat` / `voiceHeartbeat`) com `fetch`/`net`. Quando a sessão termina, o renderer manda `finfo:keepalive-stop`. Se o main detectar 3 falhas seguidas ou expiração, avisa o renderer por IPC (`webContents.send("finfo:keepalive-lost")`) para o renderer encerrar a UI de forma limpa. Assim, nem a destruição do renderer (caso extremo) deixa a sessão zumbi no servidor — e o throttling do Chromium deixa de importar. Arquivos: `desktop-electron/main.js` (novo bloco de keepalive), `desktop-electron/preload.js` (expor `finfo.keepaliveStart/Stop`), `client/src/App.tsx` (efeitos dos heartbeats ~3787 e ~4237 passam a delegar ao main quando `isDesktop`, mantendo o caminho atual no web).
   - **Defesa em profundidade no servidor (opcional):** `server/src/server.ts` — afrouxar a expiração da sessão de share de 25 s para 60 s (mesma janela da presença de voz, `server.ts:582`). Trade-off: sessões zumbis demoram mais para sumir. Só fazer se o keepalive do main não bastar.
3. **Detecção de fonte sem frames (sharer) + reação.**
   - `client/src/App.tsx` — novo vigia no `startShare`/`switchShareSource` (~3857 / ~4117): a cada 1 s, ler o `<video>` da prévia local (`localScreenStream`) com `requestVideoFrameCallback` ou readback em canvas 64×36 (o mesmo método do smoke): se `currentTime` não avançar **e** a luminância ficar ~0 por 3 s seguidos **enquanto o modo for janela**, disparar o estado `shareSourceStalled`. O estado mostra o aviso ao transmissor com os botões "Trocar janela" (`switchShareSource`) e "Mudar para tela inteira" (nova função `switchShareToScreen`: chama `switchShareSource` com a primeira `screen:` pré-selecionada — reaproveitar `openCapturePicker` com `preselectScreen: true`). Se 30 s sem reação, trocar sozinha para a tela inteira (ou encerrar — decisão §9).
   - **Segurar o último frame:** a forma mais simples e robusta é no lado de quem transmite: em vez de publicar o track cru do `getDisplayMedia`, publicar um track derivado de um `<canvas>` (`canvas.captureStream(30)`) que desenha o frame da fonte a cada `requestVideoFrameCallback`; quando a fonte fica sem frames, o canvas **continua desenhando o último frame bom** — quem assiste vê a imagem congelada, nunca preto. Isso vale para SFU e P2P. Custo: uma cópia de frames por canvas (720p30 é barato em GPU/CPU modernas; medir no Windows). Alternativa mais barata, só no espectador (ver item 4), pode bastar na Fase 0 — decidir na implementação.
4. **Congelar no espectador (sem preto).**
   - `client/src/App.tsx` — palco/`renderStage` (~9285) e `onRemoteScreenGone`/`removeRemoteScreen` (~2763): vigiar o vídeo remoto com `requestVideoFrameCallback` (ou `video.currentTime` + readback de luminância a 1 Hz). Se o vídeo remoto ficar sem frames novos por 3 s, **não remover o palco**: pausar o `<video>` no último frame e exibir a faixa "Transmissão pausada — aguardando a janela voltar". Quando os frames voltarem, retomar sozinho. Só remover o palco quando o track terminar de verdade (`track.onended` / `onRemoteScreenGone`).
   - Isso cobre também o caso em que o transmissor está no web (sem o fix do sharer).
5. **Nunca destruir o renderer por engano.**
   - `desktop-electron/main.js` — documentar no código (e não mudar comportamento): o handler de `close` (~407) é o único caminho de fechar-para-bandeja. **Nunca chamar `window.close()` no renderer** — a sonda provou que ele contorna o handler no Electron 44 (janela destruída, presença perdida em < 10 s). Qualquer ação de "Fechar" na UI tem de ser via IPC (`finfo:hide-window` novo no main, que chama `mainWindow.hide()`), nunca `window.close()`.
   - `client/src/App.tsx` — o `onUnload` ("sair limpo ao fechar a página") continua valendo para o encerramento real; não disparar `voiceLeave`/`stopShareInternal` quando a janela só for escondida (hoje o `hide()` não dispara `unload`, então está correto — só não quebrar isso).

### 5.3 Fase 1 — WGC nativo para captura de janela (resolve a oclusão; minimize continua sem frames)

Objetivo: janela coberta/sem foco continua gerando frames (o DWM compõe), igual ao Discord no Win11+.

1. **Addon nativo novo** `desktop-electron/native/wgc/` (precedente: o esqueleto RNNoise em `desktop-electron/native/rnnoise/` — addon N-API que só compila no Windows; mesmo padrão de build/empacotamento).
   - Usa `Windows.Graphics.Capture` (`GraphicsCaptureItem` + `Direct3D11CaptureFramePool` + `GraphicsCaptureSession`) para capturar a janela escolhida (por HWND, obtido do `desktopCapturer` ou de uma listagem nativa de janelas). Win10 1803+; no Win11+ é o padrão do Discord. Não funciona para jogos em tela cheia exclusiva (limitação conhecida do WGC — documentar).
   - Borda amarela do sistema: controlar com `IsBorderRequired` (Win11+).
2. **Ponte para o renderer (o ponto delicado):** o Electron não injeta um track nativo direto no renderer. Caminho implementável:
   - O addon (main) entrega frames (BGRA via memória compartilhada ou `Buffer` por IPC em lote) e o renderer desenha num `<canvas>` e usa `canvas.captureStream(30)` como fonte do track.
   - Publicação no SFU: `client/src/livekit.ts` — em vez de `setScreenShareEnabled(true)` (que cria o track via `createLocalScreenTracks`), criar `new LocalVideoTrack(canvasTrack)` (livekit-client 2.26.2 exporta `LocalVideoTrack`, construtor `(mediaTrack, constraints?, userProvidedTrack = true)`) e publicar com `room.localParticipant.publishTrack(track, { videoCodec, simulcast... })`, mantendo os mesmos presets de `startShare()` (~232: `VideoPresets.h1080`, teto 2,5 Mbps, `contentHint "motion"`). No P2P: `attachMedia` com o mesmo `canvasTrack` (o caminho P2P já aceita qualquer `MediaStreamTrack`).
   - Áudio do sistema continua pelo caminho atual (loopback no `getDisplayMedia` / `setDisplayMediaRequestHandler`) — o WGC só substitui o vídeo.
   - **Antes de construir o addon, verificar** se o Electron 44 já usa WGC no capturer do Chromium no Win11 (a pesquisa marcou como não verificado: era um experimento Finch; DXGI seguia como padrão). Se o `desktopCapturer` já entregar WGC, a Fase 1 vira só uma flag/config — bem mais barata. Teste: no Windows, capturar uma janela ocluída com o capturer atual e ver se os frames continuam.
3. **Integração com o seletor:** `CaptureSourceModal` continua igual; a diferença é interna: quando o modo é janela **e** o WGC estiver disponível, o `setDisplayMediaRequestHandler` (main) resolve com o track WGC em vez do track do Chromium. Fallback automático para o capturer do Chromium se o WGC falhar (o Discord faz o mesmo: tenta vários métodos e cai rápido quando um falha).
4. **Minimize com WGC:** continua sem frames (limitação da API). A detecção + reação da Fase 0 (§5.2 item 3) continua valendo — o WGC não dispensa o hold do último frame.

### 5.4 PiP persistente (opcional, fora do mínimo)

Hoje o PiP é um `<div>` dentro da janela principal — some junto com ela quando escondida. Um PiP de verdade (janela do SO sempre por cima, estilo Discord) exigiria uma segunda `BrowserWindow` (`alwaysOnTop: true`) no `main.js`, e o stream vive no renderer da janela principal — compartilhar `MediaStream` entre janelas não é direto (exigiria snapshots por IPC a poucos fps ou re-captura). **Não é necessário para o pedido do Allef** ("rodando em segundo plano" = a transmissão continua; o PiP é só conveniência). Deixar como item opcional pós-Go Live, se ele pedir.

### 5.5 O que NÃO muda

- O ciclo de vida do track já é desacoplado da view (palco nas duas views, PiP na raiz) — não reescrever; só regressão.
- `switchShareSource` / botão ⇄ — já é o "Change Window"; só ganha o atalho "Mudar para tela inteira" e o gatilho automático da Fase 0.
- Servidor: nenhuma migração. Opcionalmente só o afrouxamento da expiração (§5.2 item 2).
- Qualidade/tiers do Go Live (720p/30 para todos etc.) — fora deste desenho; a decisão do Allef já está registrada.

---

## 6. Riscos

| Risco | Mitigação |
|---|---|
| `backgroundThrottling: false` aumenta uso de CPU/bateria com o app escondido | Aceitável em chamada (padrão do Discord); medir no Windows; o keepalive do main é a camada que permite reverter a flag depois |
| Keepalive no main: o token no main (o renderer entrega via IPC) | O token já vive no renderer; passar via IPC com `contextBridge` é o mesmo nível de exposição. Nunca persistir o token em disco no main |
| Canvas `captureStream` como fonte: custo de CPU + possível perda de nitidez a 720p | Medir no Windows (CPU % com e sem); se pesar, usar só o congelar-no-espectador (§5.2 item 4) e pular o canvas no sharer |
| Addon WGC: compila só no Windows, precisa de toolchain C++ + WinRT; empacotamento no electron-builder | Mesmo padrão do RNNoise (stub já existe); build no CI do Windows; fallback automático para o capturer do Chromium se o addon falhar/carregar errado |
| WGC não funciona em jogo tela cheia exclusiva | Documentar no seletor ("este jogo não aceita captura por janela — use Tela inteira"); o Discord tem a mesma limitação |
| Auto-troca para tela inteira pode expor o que o usuário não queria mostrar | Por isso a troca automática é opt-in por decisão (§9) e sempre com aviso + 30 s de espera; o padrão seguro é segurar o último frame e avisar |
| Teste de > 5 min escondido nunca foi feito | Checklist §7, item 1 — é o teste que mais importa antes de dizer que (c) está resolvido |
| O espectador no web não tem o fix do sharer | O congelar-no-espectador (§5.2 item 4) cobre web e desktop |

---

## 7. O que precisa de teste no Windows do Allef (checklist ao vivo)

1. **Escondido por 10+ min:** transmitir (SFU), minimizar o FinFo ou fechar para a bandeja, esperar 10 min, restaurar — a transmissão e a voz continuam? (Valida o fix do throttling/keepalive.)
2. **Janela minimizada:** transmitir "Somente o jogo" (ex.: Bloco de Notas ou o jogo), minimizar a janela — quem assiste vê o último frame congelado + aviso (não preto)? O aviso aparece para quem transmite? A troca para tela inteira funciona?
3. **Janela ocluída:** transmitir uma janela, cobri-la com outra janela — os frames continuam? (Com capturer atual vs. com WGC, se a Fase 1 existir.)
4. **Troca de janela em uso:** trocar a fonte no meio da transmissão (⇄) — quanto tempo de corte no SFU? E no P2P?
5. **Navegar no app:** sair de Voz & Tela para o chat e voltar — palco/PiP intactos, sem reiniciar a transmissão.
6. **Restaurar da bandeja:** fechar (X), esperar 1 min, abrir pela bandeja — palco/PiP e transmissão intactos.
7. **Fechar a janela compartilhada:** o track termina e o espectador vê "transmissão encerrada" (não preto infinito)?
8. **50 espectadores:** com o SFU, 50 pessoas assistindo — a transmissão do transmissor continua leve? (Decisão do Go Live: limite de 50.)
9. **Tela cheia exclusiva (se houver jogo):** WGC falha como esperado? O seletor orienta para Tela inteira?
10. **Sair de verdade:** menu da bandeja → Sair — voz e tela encerram de forma limpa para os outros.

---

## 8. O que NÃO dá para resolver

- **Janela minimizada = sem frames, em qualquer método** (WGC, DXGI, Chromium). É limitação da plataforma (a janela minimizada não é composta). O que se faz é **detectar e reagir** (segurar o último frame, avisar, trocar para tela inteira) — nunca "fazer a janela minimizada transmitir".
- **Jogo em tela cheia exclusiva + WGC:** o WGC não captura FSE. Fallback é Tela inteira (DXGI) ou o capturer do Chromium.
- **Espectador no web:** o navegador não tem WGC nem keepalive do main — o que protege o espectador web é o congelar-no-espectador (§5.2 item 4).
- **Se o Windows suspender o processo inteiro** (hibernação/suspensão), nenhuma transmissão sobrevive — fora de escopo.

---

## 9. Decisões que o Allef precisa tomar antes de implementar

1. **Troca automática para tela inteira quando a janela minimiza?** (a) Sim, após 30 s sem reação — a transmissão nunca para, mas pode mostrar o resto da tela; ou (b) não — só segura o último frame + aviso, e quem transmite decide. Recomendação: (a), com o aviso bem visível, porque "sem ficar preta" é o requisito.
2. **Fase 1 (WGC nativo) entra junto ou depois?** A Fase 0 resolve (c) e mitiga (a2) sem código nativo. O WGC só melhora a oclusão. Recomendação: Fase 0 no Go Live; WGC depois, se a oclusão for um problema real no uso dele.
3. **O canvas `captureStream` no sharer vale o custo?** Se a medição no Windows mostrar CPU alta, ficar só com o congelar-no-espectador. (Decisão técnica, pode ser tomada na implementação com a medição na mão.)
4. **Afrouxar a expiração da sessão no servidor (25 s → 60 s)?** Só se o keepalive do main não bastar. Recomendação: não, manter 25 s.
5. **PiP como janela separada sempre por cima?** Fora do mínimo; só se ele pedir depois do Go Live.

---

## 10. Arquivos e funções do desenho (mapa rápido)

| Mudança | Arquivo | Função / trecho |
|---|---|---|
| `backgroundThrottling: false` | `desktop-electron/main.js` | `createWindow()`, `webPreferences` (~397) |
| Keepalive no main (share 10 s / voz 4 s) | `desktop-electron/main.js` (novo), `desktop-electron/preload.js` (expor), `client/src/App.tsx` (efeitos ~3787 e ~4237 delegam quando `isDesktop`) | `finfo:keepalive-start/stop`, `webContents.send("finfo:keepalive-lost")` |
| Expiração da sessão (opcional, 25 s → 60 s) | `server/src/server.ts` | checagem de `shareSessions.lastSeen` (~442) |
| Aviso no seletor (modo janela) | `client/src/App.tsx` | `CaptureSourceModal` (~20271) |
| Detecção de fonte sem frames + aviso + troca p/ tela | `client/src/App.tsx` | vigia em `startShare` (~3857) / `switchShareSource` (~4117); nova `switchShareToScreen`; reaproveitar `openCapturePicker` (~1584) |
| Segurar último frame (sharer, canvas) | `client/src/App.tsx` + `client/src/livekit.ts` | `startShare` / `livekit.startShare()` (~232); `canvas.captureStream(30)` |
| Congelar no espectador | `client/src/App.tsx` | `renderStage` (~9285), `onRemoteScreenGone`/`removeRemoteScreen` (~2763) |
| Nunca usar `window.close()` no renderer | `desktop-electron/main.js` (comentário no handler ~407) + novo IPC `finfo:hide-window` se precisar de botão Fechar | `mainWindow.on("close")` (~407) |
| WGC nativo (Fase 1) | `desktop-electron/native/wgc/` (novo), `desktop-electron/main.js` (`setDisplayMediaRequestHandler` ~300–360), `client/src/livekit.ts` (`LocalVideoTrack` + `publishTrack`) | addon N-API WinRT; `new LocalVideoTrack(track)` (livekit-client 2.26.2) |
| PiP janela separada (opcional) | `desktop-electron/main.js` | nova `BrowserWindow` `alwaysOnTop` |

---

## Apêndice — evidências (resumo)

- Smoke principal: `hidden_files/smokes-bg/finfo-share-background-smoke.mjs` — rodada 4: **17 PASS, 4 FAIL** (FAILs ambientais/de seletor, §3.5). Log: `hidden_files/smokes-bg/evidencias-segundo-plano-2026-12-11.log`.
- Sondas focadas (resumos no mesmo log): sonda 3 (P2P: track remoto `muted`, UDP bloqueado), sonda 4/5 (`window.close()` destrói a janela sem o handler), sonda 6 (X real → bandeja, 70 s, presença + `sharing=true` vivos), sonda 7/8 (grade de janelas vazia no Xvfb), sonda 9 (`desktopCapturer` só devolve `screen:400:0`).
- Relatório do Discord: `~/workspace/research_notes/discord-screen-share-black-screen-window-20261211-1305/report.md`.
- Versão diagnosticada: 1.0.18. Nenhum código foi editado neste diagnóstico (regra da task — dois coordenadores editavam os mesmos arquivos para a 1.0.19).
