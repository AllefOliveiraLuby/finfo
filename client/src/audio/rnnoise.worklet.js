// Processador AudioWorklet do RNNoise (supressão de ruído do FinFo).
//
// Chama o WASM vendado (vendor/rnnoise*.wasm, build shiguredo do
// RNNoise do Xiph — ver vendor/THIRD-PARTY.md) direto, sem glue do
// Emscripten: o módulo só importa 3 funções de `env`, stubadas aqui.
// Processador próprio (em vez do processor do pacote) porque o
// desenho exige medir o custo de CPU por frame para o desligamento
// automático (§6 de docs/supressao-ruido-krisp-rnnoise.md) — e o
// processor do pacote não expõe essa medição.
//
// Contrato do RNNoise: 48 kHz mono, frames de 480 amostras (10 ms),
// amostras float na escala int16 (multiplicar por 32767 na entrada,
// dividir na saída — sem escala o modelo devolve passthrough com
// VAD 0, provado em teste). O worklet entrega blocos de 128: este
// processador acumula até 480, processa e enfileira a saída —
// latência adicionada de ~10 ms de buffer + processamento.
//
// Medição de CPU: performance.now não existe no
// AudioWorkletGlobalScope do Chromium; Date.now() tem resolução de
// 1 ms. Somando o tempo de cada chamada ao longo de 100 frames
// (1 s), a média por frame é uma estimativa honesta o bastante para
// o limiar de auto-off (7 ms/frame sustentado).

const FRAME_SIZE = 480;
const REPORT_EVERY_FRAMES = 100; // 1 s de áudio

class FinfoRnnoiseProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.destroyed = false;
    this.ready = false;
    this.exports = null;
    this.memory = null;
    this.state = 0;
    this.inPtr = 0;
    this.outPtr = 0;
    // Acumulador de entrada (128 -> 480) e fila de saída (480 -> 128).
    this.inFrame = new Float32Array(FRAME_SIZE);
    this.inFill = 0;
    // Anel fixo: alocar por quadro acorda o coletor de lixo na thread de
    // áudio, e isso vira estalo.
    this.ring = new Float32Array(FRAME_SIZE * 4);
    this.ringRead = 0;
    this.ringSize = 0;
    // Estatísticas de CPU da janela atual.
    this.statFrames = 0;
    this.statTotalMs = 0;
    this.lastVad = 0;

    this.port.onmessage = (ev) => {
      if (ev.data === "destroy") this.destroy();
    };

    const wasmBinary = options?.processorOptions?.wasmBinary;
    this.init(wasmBinary).catch(() => {
      // Sem WASM o processador emite silêncio; quem monta a cadeia
      // já tratou a falha de carga antes (fetch/addModule) e cai
      // para o modo Padrão — aqui é só não quebrar o thread.
      this.ready = false;
    });
  }

  async init(wasmBinary) {
    if (!wasmBinary) throw new Error("wasmBinary ausente");
    const { instance } = await WebAssembly.instantiate(wasmBinary, {
      env: {
        emscripten_memcpy_big: (dest, src, num) => {
          new Uint8Array(this.memory.buffer).copyWithin(dest, src, src + num);
          return dest;
        },
        emscripten_resize_heap: () => 0,
        __assert_fail: () => {
          throw new Error("rnnoise assert");
        },
      },
    });
    this.exports = instance.exports;
    this.memory = instance.exports.memory;
    if (this.exports.__wasm_call_ctors) this.exports.__wasm_call_ctors();
    if (this.exports.rnnoise_get_frame_size() !== FRAME_SIZE) {
      throw new Error("rnnoise frameSize inesperado");
    }
    this.state = this.exports.rnnoise_create(0);
    this.inPtr = this.exports.malloc(FRAME_SIZE * 4);
    this.outPtr = this.exports.malloc(FRAME_SIZE * 4);
    if (!this.state || !this.inPtr || !this.outPtr) throw new Error("rnnoise sem memória");
    if (this.destroyed) {
      this.destroy();
      return;
    }
    this.ready = true;
  }

  destroy() {
    this.destroyed = true;
    this.ready = false;
    if (this.exports) {
      if (this.state) this.exports.rnnoise_destroy(this.state);
      if (this.inPtr) this.exports.free(this.inPtr);
      if (this.outPtr) this.exports.free(this.outPtr);
    }
    this.state = 0;
    this.inPtr = 0;
    this.outPtr = 0;
    this.exports = null;
  }

  processFrame() {
    const ex = this.exports;
    const inp = new Float32Array(this.memory.buffer, this.inPtr, FRAME_SIZE);
    for (let i = 0; i < FRAME_SIZE; i += 1) inp[i] = this.inFrame[i] * 32767;
    const t0 = Date.now();
    this.lastVad = ex.rnnoise_process_frame(this.state, this.outPtr, this.inPtr);
    this.statTotalMs += Date.now() - t0;
    this.statFrames += 1;
    const outp = new Float32Array(this.memory.buffer, this.outPtr, FRAME_SIZE);
    const ring = this.ring;
    let at = (this.ringRead + this.ringSize) % ring.length;
    for (let i = 0; i < FRAME_SIZE; i += 1) {
      ring[at] = outp[i] / 32767;
      at = at + 1 === ring.length ? 0 : at + 1;
    }
    this.ringSize += FRAME_SIZE;

    if (this.statFrames >= REPORT_EVERY_FRAMES) {
      this.port.postMessage({
        type: "cpu-stats",
        frames: this.statFrames,
        totalMs: this.statTotalMs,
        avgMsPerFrame: Math.round((this.statTotalMs / this.statFrames) * 1000) / 1000,
        vad: Math.round(this.lastVad * 1000) / 1000,
      });
      this.statFrames = 0;
      this.statTotalMs = 0;
    }
  }

  process(inputs, outputs) {
    if (this.destroyed) return false;
    const input = inputs[0]?.[0];
    const output = outputs[0]?.[0];
    if (!output) return true;

    if (this.ready && input) {
      let offset = 0;
      while (offset < input.length) {
        const take = Math.min(FRAME_SIZE - this.inFill, input.length - offset);
        this.inFrame.set(input.subarray(offset, offset + take), this.inFill);
        this.inFill += take;
        offset += take;
        if (this.inFill === FRAME_SIZE) {
          this.processFrame();
          this.inFill = 0;
        }
      }
    }

    // Emite 128 amostras da fila; sem frame pronto (inicialização do
    // WASM / primeiro buffer), silêncio.
    const written = Math.min(output.length, this.ringSize);
    for (let i = 0; i < written; i += 1) {
      output[i] = this.ring[this.ringRead];
      this.ringRead = this.ringRead + 1 === this.ring.length ? 0 : this.ringRead + 1;
    }
    this.ringSize -= written;
    if (written < output.length) output.fill(0, written);
    return true;
  }
}

registerProcessor("finfo-rnnoise", FinfoRnnoiseProcessor);
