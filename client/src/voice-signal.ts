// Sinalização da voz: envio agrupado e escuta sem intervalo fixo.
//
// O servidor segura a consulta até ter novidade (signalPoll com waitMs),
// então oferta, resposta e candidatos chegam em meia ida e volta em vez de
// esperar o próximo ciclo de 600 ms.
import { api, callWithAbort, type ApiResponse } from "./api";

export type VoicePresence = NonNullable<ApiResponse<typeof api, "signalPoll">["presence"]>;
type Signal = ApiResponse<typeof api, "signalPoll">["signals"][number];
type Outgoing = { toPeer: string; kind: "offer" | "answer" | "ice"; payload: string };

/** Abaixo do limite do servidor (8 s), que por sua vez fica abaixo do corte
 * por ociosidade dos proxies. */
const WAIT_MS = 8000;
/** Janela para juntar candidatos ICE num pedido só. Eram um POST cada, e o
 * navegador só abre 6 conexões por vez com o servidor em HTTP/1.1. */
const ICE_GROUP_MS = 15;

const pause = (ms: number) => new Promise<void>((done) => window.setTimeout(done, ms));

/** Caixa de saída dos sinais. Oferta e resposta saem na hora, levando junto
 * os candidatos que estiverem esperando. */
export function createSignalOutbox(peerId: string, token: () => string) {
  const waiting = new Map<string, Outgoing[]>();
  const timers = new Map<string, number>();

  const flush = async (roomId: string): Promise<void> => {
    window.clearTimeout(timers.get(roomId));
    timers.delete(roomId);
    const signals = waiting.get(roomId) ?? [];
    waiting.delete(roomId);
    if (signals.length === 0) return;
    const send = () => api.signalSendBatch({ roomId, fromPeer: peerId, signals, token: token() });
    try {
      await send();
    } catch {
      // Um soluço de rede aqui custava 8 s até o reenvio da oferta.
      await pause(300);
      await send();
    }
  };

  return (roomId: string, signal: Outgoing): Promise<void> => {
    const list = waiting.get(roomId) ?? [];
    list.push(signal);
    waiting.set(roomId, list);
    if (signal.kind !== "ice" || list.length >= 50) return flush(roomId);
    if (!timers.has(roomId)) {
      timers.set(roomId, window.setTimeout(() => void flush(roomId).catch(() => undefined), ICE_GROUP_MS));
    }
    return Promise.resolve();
  };
}

/** Escuta os sinais de uma sala até ser parada. Devolve a função que para. */
export function listenSignals(opts: {
  roomId: string;
  peerId: string;
  token: () => string;
  cursor: { current: number };
  /** Versão da presença já conhecida; ausente para quem só assiste. */
  presenceSeq?: { current: number };
  onPresence?: (presence: VoicePresence) => void;
  onSignal: (signal: Signal) => void;
  /** Falha de rede ou reinício do servidor. */
  onError?: () => void;
}): () => void {
  const abort = new AbortController();
  const run = async () => {
    let failures = 0;
    while (!abort.signal.aborted) {
      const startedAt = performance.now();
      try {
        const res = await callWithAbort(
          "signalPoll",
          {
            roomId: opts.roomId,
            peerId: opts.peerId,
            sinceId: opts.cursor.current,
            token: opts.token(),
            waitMs: WAIT_MS,
            ...(opts.presenceSeq ? { presenceSeq: opts.presenceSeq.current } : {}),
          },
          abort.signal,
        );
        if (abort.signal.aborted) return;
        failures = 0;
        // Presença antes dos sinais: a oferta de quem acabou de entrar só
        // recebe o microfone se a pessoa já estiver na lista.
        if (res.presence) opts.onPresence?.(res.presence);
        for (const signal of res.signals) {
          opts.cursor.current = Math.max(opts.cursor.current, signal.id);
          opts.onSignal(signal);
        }
        // Resposta vazia e imediata (outra aba com o mesmo peer, por
        // exemplo) não pode virar um laço sem pausa.
        if (!res.presence && res.signals.length === 0 && performance.now() - startedAt < 500) await pause(600);
      } catch {
        if (abort.signal.aborted) return;
        failures += 1;
        opts.onError?.();
        await pause(Math.min(4000, 250 * 2 ** failures));
      }
    }
  };
  void run();
  return () => abort.abort();
}

// A espera por mudanças está respondendo: a lista da voz não precisa ser
// perguntada a cada 3 s.
let activityLive = false;
export const voiceActivityLive = (): boolean => activityLive;

/** Avisa quando alguém entra, sai ou muda de estado em qualquer canal de voz
 * do grupo. Devolve a função que para. */
export function listenVoiceActivity(groupId: string, token: string, onChange: () => void): () => void {
  const abort = new AbortController();
  const run = async () => {
    let seq: number | undefined;
    let failures = 0;
    while (!abort.signal.aborted) {
      const startedAt = performance.now();
      try {
        const res = await callWithAbort("voiceActivity", { groupId, token, waitMs: WAIT_MS, ...(seq === undefined ? {} : { seq }) }, abort.signal);
        if (abort.signal.aborted) return;
        failures = 0;
        activityLive = true;
        if (seq !== undefined && res.seq !== seq) onChange();
        else if (seq !== undefined && performance.now() - startedAt < 500) await pause(1000);
        seq = res.seq;
      } catch {
        if (abort.signal.aborted) return;
        failures += 1;
        activityLive = false;
        await pause(Math.min(30_000, 1000 * 2 ** failures));
      }
    }
  };
  void run();
  return () => {
    activityLive = false;
    abort.abort();
  };
}
