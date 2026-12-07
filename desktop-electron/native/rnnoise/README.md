# RNNoise — esqueleto do addon nativo (NÃO construído)

Supressão de ruído nativa para a voz do FinFo desktop, equivalente aberto
ao Krisp do Discord. **Decisão (Fase 0): o addon é só esboçado aqui — não é
construído nem incluído no instalador neste pacote.** Motivos:

- Um addon N-API precisa de node-gyp + headers do Electron
  (electron-rebuild) + toolchain MSVC, que só existem no runner
  `windows-latest` do GitHub Actions. Neste ambiente Linux não dá para
  construir nem validar um binário Windows — e embarcar no instalador um
  binário nativo nunca testado é risco, não entrega.
- O ganho marginal sobre o supressor nativo do WebRTC (que já roda no
  Chromium) não justifica esse risco agora.
- O ponto mais difícil nem é compilar o RNNoise: é tirar o PCM do caminho
  de captura do Chromium para alimentar o `rnnoise_process_frame` e
  devolver o áudio processado — o que exigiria um AudioWorklet
  intermediário de qualquer forma.

## O que existe aqui

| Arquivo | Papel |
|---|---|
| `binding.gyp` | Alvo node-gyp `rnnoise` (N-API puro, sem node-addon-api). |
| `rnnoise.cc` | Wrapper mínimo: compila SEM a biblioteca vendada e só informa indisponibilidade (`isAvailable() → false`). |
| `index.js` | Loader: tenta `require` o addon e degrada graciosamente para o processamento do WebRTC quando ele não existe. |

O workflow `desktop-electron.yml` NÃO ganha passo de build nativo agora.

## Para terminar no Windows (passos exatos)

1. **Vendar o RNNoise do Xiph** (`https://github.com/xiph/rnnoise`,
   licença BSD): copiar de `src/` para `vendor/rnnoise/` os arquivos
   `rnnoise.c`, `rnnoise.h`, `rnn.c`, `rnn.h`, `rnn_data.c`, `rnn_data.h`,
   `pitch.c`, `pitch.h`, `celt_lpc.c`, `celt_lpc.h`, `arch.h`, `common.h`,
   `kiss_fft.h`, `kiss_fftr.h`, `_kiss_fft_guts.h` (sem os arquivos de
   treino, teste e exemplos). O modelo treinado vive em `rnn_data.c` —
   sem ele, nada funciona.
2. **Ligar a biblioteca no `rnnoise.cc`**: incluir `rnnoise.h`, criar o
   estado com `rnnoise_create(NULL)` (um por microfone), processar cada
   frame de 480 amostras (10 ms a 48 kHz, mono, float) com
   `rnnoise_process_frame(state, out, in)` e liberar com
   `rnnoise_destroy(state)`. `processFrame` deve validar o tamanho do
   frame e lançar erro legível quando vier diferente de 480 amostras.
3. **Adicionar as fontes ao `binding.gyp`**: incluir os `.c` vendados em
   `sources` e `vendor/rnnoise` em `include_dirs`.
4. **Reconstruir para o Electron no Windows** (num PC Windows ou no
   runner `windows-latest`):
   ```powershell
   npm install --save-dev node-gyp electron-rebuild
   npx electron-rebuild -f -w rnnoise
   ```
   O binário sai em `build/Release/rnnoise.node` (compilado contra os
   headers do Electron 44 — **não** contra o Node do sistema).
5. **Embutir no instalador**: em `desktop-electron/electron-builder.yml`,
   adicionar `asarUnpack: ["**/native/rnnoise/build/Release/*.node"]`
   (binário `.node` não pode ficar dentro do asar) e incluir a pasta
   `native/rnnoise/` em `files`. Testar o `.exe` num PC Windows de verdade
   antes de liberar: `node -e "console.log(require('./native/rnnoise').getInfo())"`
   dentro do app empacotado tem que responder `available: true`.
6. **Ligar no caminho de áudio (o passo difícil)**: um AudioWorklet entre
   a captura do microfone e o `RTCPeerConnection`, alimentando o addon com
   PCM 48 kHz mono e devolvendo o áudio processado — só vale a pena depois
   dos passos 1–5 provados no Windows.

## Alternativa recomendada (mais barata que o addon C++)

Compilar o RNNoise para **WASM** e rodar num **AudioWorklet** — sem build
nativo, portátil, e funciona no web também. É o próximo passo mais barato
que o addon C++: o mesmo AudioWorklet do passo 6, mas carregando o
`.wasm` em vez do `.node`, sem electron-rebuild, sem MSVC e sem
`asarUnpack`.
