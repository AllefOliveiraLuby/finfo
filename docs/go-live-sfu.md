# Go Live no FinFo — transmissão de tela estilo Discord (SFU LiveKit)

> Fluxo do usuário (igual ao Discord): entrar numa sala de voz → clicar
> em **Transmitir Tela** → escolher **tela inteira, uma janela ou uma aba**
> no seletor do sistema → quem está na sala assiste ao vivo no palco, com
> o áudio do sistema junto (quando o navegador permitir). Parar é um clique
> no mesmo botão, ou fechar a janela no seletor do sistema.

## SFU escolhido: LiveKit (open-source, self-hosted)

| Pergunta | Resposta |
|---|---|
| SFU | **LiveKit** (binário único em Go, open-source, `livekit-server`) |
| Por que LiveKit e não mediasoup? | O mediasoup é uma biblioteca: exige montar servidor de sinalização, gerenciar routers/transports e escrever muito código próprio. O LiveKit já é um SFU completo — sinalização, salas, tokens JWT, simulcast/SVC, dynacast, TURN embutido — e o `livekit-client` já resolve publicação/assinatura no navegador. Menos código nosso, menos lugar para quebrar. |
| Versões usadas | `livekit-client` 2.26.2 (navegador/app) e `livekit-server-sdk` 2.20.1 (emissão de tokens no servidor FinFo) |
| Papel do servidor FinFo | **Só assinar tokens JWT** (`POST /livekit/token`, 6h, sala `finfo-tela-<roomId>`, publicar+assistir, com `canPublishData` para a contagem de espectadores e os dados da transmissão). A mídia nunca passa pelo servidor FinFo: vai do navegador/app direto para o SFU. |
| Papel do SFU | Receber a captura de quem transmite e **encaminhar** para cada espectador, **sem re-codificar** (só repassa os pacotes). É isso que escala: com 10 espectadores, quem transmite envia 1 vez, não 10 — no P2P direto, cada espectador novo custa um novo envio. O SFU também **esconde o IP** dos participantes (ninguém vê o IP de ninguém, só o do SFU). |

## Onde o SFU roda (importante)

O SFU **não roda dentro do app FinFo na RTCloud**. A RTCloud expõe uma
única porta HTTP (80) por aplicação, e um SFU precisa de:

- porta **7880 TCP** (sinalização WebSocket),
- faixa **UDP 50000–60000** (mídia WebRTC),
- porta **3478 TCP/UDP** (TURN, para quem está atrás de NAT restrito).

A documentação da RTCloud encontrada não descreve portas extras, UDP nem
um segundo processo por aplicação — então o SFU roda **ao lado**, em uma
destas duas formas:

**A) LiveKit Cloud (gerenciado — recomendado para começar).** Crie o
projeto em https://cloud.livekit.io (tem plano gratuito para testar) e
copie a URL (`wss://...`), a API Key e o API Secret para as variáveis de
ambiente do FinFo na RTCloud. Não precisa de servidor nenhum.

**B) VPS próprio com o LiveKit.** Baixe o binário `livekit-server` (ou a
imagem Docker `livekit/livekit-server`) num VPS com as portas acima
abertas, com um `livekit.yaml` mínimo (keys + `rtc.port_range_start/end`
+ `turn` habilitado). O FinFo aponta `LIVEKIT_URL` para `wss://<vps>:7880`.

**Sem nenhuma das duas** (as três variáveis vazias), o FinFo usa o P2P
direto de antes — a tela continua funcionando, só sem as vantagens do SFU.

## Codecs e encoder de hardware

A escolha é feita **em tempo real, neste navegador/GPU** (`pickScreenCodec`
em `client/src/livekit.ts`):

| Ordem | Codec | Quando é usado |
|---|---|---|
| 1º | **AV1** | Navegador + GPU com suporte (Chrome/Edge recentes com AV1). Melhor compressão: mesma qualidade com menos banda. SVC nativo. |
| 2º | **VP9** | Chrome/Edge/Firefox com VP9. SVC nativo. |
| 3º | **H265 (HEVC)** | Safari/macOS e algumas GPUs. |
| 4º | **H264** | Padrão de fato: praticamente toda GPU tem encoder de hardware para H264 (NVENC, Quick Sync, AMF, VideoToolbox). É o que **não pesa na CPU** na maioria dos PCs. Simulcast. |
| 5º | **VP8** | Último recurso (software, mais CPU). Simulcast. |

- **Encoder de hardware:** o WebRTC do Chromium/WebView2 usa o encoder de
  hardware da GPU quando o codec tem suporte — não há nada para ligar
  manualmente; a detecção (`supportsAV1/VP9/H265`) escolhe o codec que o
  hardware aceita. Se a GPU não tiver encoder para o codec, o navegador cai
  para software sozinho (e a escada adaptativa desce a qualidade).
- **SVC (VP9/AV1):** o publicador manda camadas espaciais/temporais num
  único fluxo; o SFU entrega a cada espectador a camada que cabe na conexão
  dele, sem re-codificar.
- **Simulcast (H264/VP8):** o publicador manda 2–3 versões (ex.: 1080p,
  720p, 360p); o SFU escolhe qual entregar para cada espectador.
- **Dynacast:** camadas que ninguém está assistindo são desligadas — não
  se gasta banda/CPU à toa.
- **Estimativa de banda em tempo real:** TWCC + REMB (o receptor mede
  atraso/perda e o emissor ajusta o bitrate continuamente). O selo
  "⚡ Adaptativo · SFU · boa" no palco mostra a qualidade da conexão com o
  SFU (`ConnectionQuality`: excelente/boa/fraca/perdida).
- **Captura:** começa em **720p30, teto de 2,5 Mbps**, ou na última
  qualidade que a pessoa escolheu (guardada em `finfo_stream_quality`). O
  teto sobe com a escolha: 1080p30 usa 4,5 Mbps, 1080p60 usa 8 Mbps. O
  padrão prioriza movimento (`contentHint: "motion"`); a opção
  "Nitidez" prioriza detalhe. No SFU a adaptação é feita pelo LiveKit; no
  P2P vale a escada `SHARE_TIERS` do `App.tsx`.
- **Áudio do sistema:** capturado junto (`audio: true` no `getDisplayMedia`)
  no Chrome/Edge/WebView2 no Windows. Firefox não captura áudio do sistema.

## Captura nativa no app instalável (Tauri)

No app de desktop, a captura usa o **WebView2** (o motor do Edge, já
presente no Windows 10/11): `navigator.mediaDevices.getDisplayMedia` abre
o **seletor nativo do Windows** (tela inteira / janela / aba) e o áudio do
sistema vem junto, igual ao Discord. Não há código de captura próprio nem
injeção de nada no sistema — é a API padrão do navegador dentro da janela
do app. O microfone e a tela pedem permissão do Windows na primeira vez,
igual ao Chrome.

## Fluxo compartilhar / assistir (detalhe técnico)

**Compartilhar (quem transmite):**
1. Clica em **🖥️ Transmitir Tela** na barra de voz (ou no botão do palco).
2. `toggleShare` (`client/src/App.tsx`) chama `ensureLkRoom()`: o cliente
   pede `POST /livekit/token` com a sessão do FinFo e o peerId da voz; o
   servidor valida a sessão no SQLite e devolve o JWT da sala
   `finfo-tela-<roomId>`.
3. O cliente conecta no SFU (`Room`, `adaptiveStream` + `dynacast`) e chama
   `setScreenShareEnabled(true, { audio: true, resolution: h1080,
   contentHint: "motion" }, { videoCodec, simulcast, videoEncoding })` —
   é aqui que o seletor nativo abre.
4. A prévia local aparece no palco (`localScreenStream`); o selo mostra
   resolução, fps e quantas pessoas assistem.
5. O heartbeat da voz continua marcando `sharing: true`, então os outros
   sabem que há transmissão.

**Assistir (quem está na sala):**
1. O heartbeat (`voiceHeartbeat`, a cada 4s) traz a lista de participantes;
   se alguém tem `sharing: true`, o cliente entra na sala SFU só para
   assistir (`maybeJoinLkWatch`, sem publicar nada).
2. Quando a faixa de tela chega (`RoomEvent.TrackSubscribed`, source
   `ScreenShare`), ela é colocada no mesmo `remoteScreen` do palco que o
   P2P usava — o palco não sabe (nem precisa saber) se veio do SFU ou do P2P.
3. Quando a transmissão acaba (`TrackUnsubscribed` ou o participante sai),
   o palco limpa sozinho. Quem transmitia e parou continua na sala SFU
   assistindo aos outros.

**Fallback:** se o SFU não estiver configurado (`/health` diz
`liveKitConfigured: false`) ou a entrada na sala falhar, o cliente usa o
**P2P direto** de antes, sem mudar nada na tela do usuário (só um aviso
"transmitindo por conexão direta"). A voz continua P2P nos dois modos — só
a tela vai pelo SFU.

## O que ficou diferente do Discord

| Discord (Go Live) | FinFo |
|---|---|
| Servidores de mídia próprios do Discord, globais | SFU LiveKit próprio (LiveKit Cloud ou VPS) — você controla onde a mídia passa |
| Injeção de DLL/overlay em jogos + detecção de jogo rodando | **Não há**: sem injeção de DLL, sem overlay, sem detecção de jogo. A captura é a API padrão do navegador/WebView2 (tela/janela/aba) |
| "Go Live" com contagem de espectadores e notificações no servidor | Sem contador de espectadores no servidor (o SFU sabe quantos assistem, mas o FinFo não exibe ainda) |
| Voz e tela no mesmo SFU | **Voz continua P2P** (sinalização no servidor FinFo, STUN público); só a tela vai pelo SFU. Unificar a voz no LiveKit é um passo seguinte possível |
| Qualidade até 4K/60fps (Nitro) | Até a resolução da fonte a 60 fps para todos; o padrão é 720p30 |
| TURN global do Discord | TURN embutido no LiveKit (porta 3478) ou TURN externo configurado no `livekit.yaml` |

## Latência

- **Conexão pronta antes de transmitir.** Quem entra na voz já conecta no SFU
  com direito de publicar. Uma pessoa em voz conta como participante da sala
  no LiveKit mesmo sem transmitir (importa se for LiveKit Cloud, que cobra
  por minuto de participante).
- **Banda inicial.** O Chrome começa em 300 kbps. O valor que o SDK põe na
  oferta não volta na resposta do SFU, e o Chrome só olha a resposta;
  `seedBitrate` o recoloca ali (até 2,5 Mbps). Usa um campo interno do SDK:
  conferir ao atualizar o `livekit-client`.
- **Quadro-chave na hora.** Quem começa a assistir avisa pelo data channel e
  quem transmite manda um quadro completo, sem esperar o limite de 1 s do SFU.
- **Sinalização da voz.** `signalPoll` com `waitMs` segura a resposta até ter
  novidade (`server/src/voice-bus.ts`). Os avisos ficam na memória do
  processo: com mais de uma instância do servidor, seria preciso um canal
  entre elas.

## Variáveis de ambiente

```env
LIVEKIT_URL=wss://seu-projeto-xxxx.livekit.cloud   # ou wss://<vps>:7880
LIVEKIT_API_KEY=APxxxxxxxxxxxxxxxx
LIVEKIT_API_SECRET=segredo-somente-no-painel-da-RTCloud
```

Sem elas, tudo funciona no P2P. Com elas, a tela vai pelo SFU.

## Arquivos

- `server/src/livekit.ts` — config + emissão de token JWT.
- `server/src/server.ts` — `GET /health` (`liveKitConfigured`, `liveKitUrl`)
  e `POST /livekit/token` (valida a sessão no SQLite).
- `client/src/livekit.ts` — `ScreenShareSession`, `pickScreenCodec`,
  `fetchLiveKitHealth`.
- `client/src/App.tsx` — `useVoice`: `ensureLkRoom`, `maybeJoinLkWatch`,
  ramo SFU em `toggleShare`, guarda SFU na escada adaptativa.
- `test-api.sh` — testes 32–33: token JWT (sala/identity) e 401/503.
- `client/build.mjs` — `splitting: true`: o SDK do LiveKit (~624 KB) é um
  chunk separado, carregado sob demanda; o bundle inicial fica em ~389 KB.

## Não testado aqui (ver TEST-REPORT.md)

Não havia SFU de verdade nem dois navegadores com tela nesta máquina: o
token JWT foi verificado (sala, permissões, validade 6h), mas a conexão
real cliente↔SFU e a transmissão ao vivo com espectadores **não foram
testadas aqui** — precisam de um SFU no ar (LiveKit Cloud ou VPS) e dois
clientes. O P2P de antes não mudou e segue como fallback.
