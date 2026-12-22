// Cadeia de supressão de ruído RNNoise do microfone (estilo Krisp).
//
// Desenho: docs/supressao-ruido-krisp-rnnoise.md (§4 e §6).
//   microfone cru -> AudioWorklet RNNoise (WASM, processador nosso
//                 em rnnoise.worklet.js, que também mede a CPU por
//                 frame p/ o auto-off do §6)
//                 -> MediaStreamDestination (faixa publicada)
//
// Regras que não podem falhar:
// - AudioContext DEDICADO a 48 kHz mono: o RNNoise exige 48 kHz e
//   frames de 480 amostras (o worklet acumula os blocos de 128 até
//   480). Se o contexto não puder ser 48 kHz, a criação
//   falha e quem chama cai para o modo "Padrão do navegador".
// - Quem chama captura o microfone com noiseSuppression: FALSE
//   quando o RNNoise está ativo (dois supressores empilhados brigam
//   e cortam a voz); echoCancellation/autoGainControl continuam no
//   WebRTC — o RNNoise não faz nenhum dos dois.
// - SÓ o microfone local passa por aqui. Áudio de tela nunca.
// - Assets vendados e servidos pelo próprio FinFo (vendor/ +
//   THIRD-PARTY.md) — nada de CDN em runtime.
// - dispose() desmonta tudo (nós, contexto, faixa de saída) mas NÃO
//   para a faixa crua: ela é de quem chamou.

import rnnoiseWasmUrl from "./vendor/rnnoise.wasm";
import rnnoiseSimdWasmUrl from "./vendor/rnnoise_simd.wasm";
import rnnoiseProcessorUrl from "./rnnoise.worklet.js" with { type: "file" };

export type NoiseMode = "off" | "webrtc" | "rnnoise";

export interface NoiseCpuStats {
  /** Frames processados na janela (100 = 1 s de áudio). */
  frames: number;
  /** Tempo total gasto dentro do RNNoise na janela, em ms. */
  totalMs: number;
  /** Média de ms por frame de 10 ms (limiar de auto-off: > 7). */
  avgMsPerFrame: number;
  /** Probabilidade de voz (VAD) do último frame, 0..1. */
  vad: number;
}

export interface RnnoiseChain {
  /** Stream processado (mono, 48 kHz) — é este que se publica. */
  stream: MediaStream;
  /** Desmonta a cadeia. Não para a faixa crua de entrada. */
  dispose: () => void;
}

// Nome registrado pelo nosso processador (rnnoise.worklet.js).
const RNNOISE_PROCESSOR_NAME = "finfo-rnnoise";

// Detecção de SIMD do WASM (mesmo teste do pacote vendado): escolhe o
// binário SIMD quando o navegador suporta, o comum caso contrário.
async function wasmSimdSupported(): Promise<boolean> {
  try {
    return await WebAssembly.validate(
      new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
      ]),
    );
  } catch {
    return false;
  }
}

let wasmBinaryPromise: Promise<ArrayBuffer> | null = null;

/** Baixa (uma vez) o binário WASM do RNNoise do próprio FinFo. */
function loadRnnoiseWasm(): Promise<ArrayBuffer> {
  if (!wasmBinaryPromise) {
    wasmBinaryPromise = (async () => {
      const url = (await wasmSimdSupported()) ? rnnoiseSimdWasmUrl : rnnoiseWasmUrl;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`RNNoise WASM HTTP ${res.status}`);
      return res.arrayBuffer();
    })();
    // Falha de rede não pode envenenar o cache para sempre: a próxima
    // tentativa (rejoin/troca de modo) busca de novo.
    wasmBinaryPromise.catch(() => {
      wasmBinaryPromise = null;
    });
  }
  return wasmBinaryPromise;
}

/** Baixa o RNNoise antes da hora, para a primeira entrada na voz não
 * esperar por ele. */
export function preloadRnnoise(): void {
  void loadRnnoiseWasm().catch(() => undefined);
  void fetch(rnnoiseProcessorUrl).catch(() => undefined);
}

/**
 * Monta a cadeia RNNoise sobre a faixa crua do microfone.
 * Lança erro se qualquer peça falhar (sem AudioWorklet, contexto fora
 * de 48 kHz, WASM/worklet não carregou) — quem chama cai para o modo
 * "Padrão do navegador" e avisa o usuário, sem quebrar a chamada.
 */
export async function createRnnoiseChain(
  rawStream: MediaStream,
  opts?: { onCpuStats?: (stats: NoiseCpuStats) => void },
): Promise<RnnoiseChain> {
  if (typeof AudioContext === "undefined") throw new Error("AudioContext indisponível");
  const ctx = new AudioContext({ sampleRate: 48000 });
  const cleanupOnError = async () => {
    try {
      await ctx.close();
    } catch {
      /* já fechado */
    }
  };
  try {
    if (ctx.sampleRate !== 48000) throw new Error(`AudioContext a ${ctx.sampleRate} Hz (RNNoise exige 48000)`);
    if (!ctx.audioWorklet) throw new Error("AudioWorklet indisponível neste navegador");
    const [wasmBinary] = await Promise.all([
      loadRnnoiseWasm(),
      ctx.audioWorklet.addModule(rnnoiseProcessorUrl),
    ]);
    const source = ctx.createMediaStreamSource(rawStream);
    const rnnoise = new AudioWorkletNode(ctx, RNNOISE_PROCESSOR_NAME, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: { wasmBinary },
    });
    if (opts?.onCpuStats) {
      rnnoise.port.onmessage = (ev: MessageEvent) => {
        const data = ev.data as { type?: string } & NoiseCpuStats;
        if (data?.type === "cpu-stats") opts.onCpuStats?.(data);
      };
    }
    const destination = ctx.createMediaStreamDestination();
    source.connect(rnnoise);
    rnnoise.connect(destination);
    // O contexto nasce suspenso fora de gesto do usuário (troca de
    // modo no meio da chamada é gesto; rejoin também) — retoma já.
    if (ctx.state === "suspended") await ctx.resume().catch(() => undefined);

    let disposed = false;
    return {
      stream: destination.stream,
      dispose: () => {
        if (disposed) return;
        disposed = true;
        try {
          source.disconnect();
        } catch {
          /* já desconectado */
        }
        try {
          rnnoise.disconnect();
        } catch {
          /* já desconectado */
        }
        // Libera o estado do RNNoise dentro do worklet.
        try {
          rnnoise.port.postMessage("destroy");
        } catch {
          /* worklet já morto */
        }
        destination.stream.getTracks().forEach((t) => t.stop());
        void ctx.close().catch(() => undefined);
      },
    };
  } catch (e) {
    await cleanupOnError();
    throw e;
  }
}
