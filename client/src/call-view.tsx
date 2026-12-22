// Peças da tela da chamada: a grade que ocupa todo o espaço com blocos 16:9
// e o vídeo ligado a um MediaStream.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";

const GAP = 8;

/** Quem está falando agora, por peerId. */
export class SpeakingStore {
  private talking = new Set<string>();
  private listeners = new Set<() => void>();

  has(id: string): boolean {
    return this.talking.has(id);
  }

  set(next: Set<string>): void {
    const same = next.size === this.talking.size && [...next].every((id) => this.talking.has(id));
    if (same) return;
    this.talking = next;
    this.listeners.forEach((notify) => notify());
  }

  subscribe = (notify: () => void): (() => void) => {
    this.listeners.add(notify);
    return () => this.listeners.delete(notify);
  };
}

/** Redesenha só este trecho quando a pessoa começa ou para de falar. */
export function WhileSpeaking({ store, id, children }: { store: SpeakingStore; id: string | null; children: (speaking: boolean) => ReactNode }) {
  const read = useCallback(() => id !== null && store.has(id), [store, id]);
  return children(useSyncExternalStore(store.subscribe, read));
}

/** Maior bloco 16:9 que cabe `count` vezes na área, testando cada número de colunas. */
export function fitTiles(width: number, height: number, count: number): { cols: number; tile: number } {
  let best = { cols: 1, tile: 0 };
  for (let cols = 1; cols <= Math.max(1, count); cols++) {
    const rows = Math.ceil(count / cols);
    const byWidth = (width - GAP * (cols - 1)) / cols;
    const byHeight = ((height - GAP * (rows - 1)) / rows) * (16 / 9);
    const tile = Math.floor(Math.min(byWidth, byHeight));
    if (tile > best.tile) best = { cols, tile };
  }
  return best;
}

export function CallGrid({ count, children }: { count: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Com muita gente os blocos param de encolher e a grade rola.
  const { cols, tile } = fitTiles(size.w, size.h, count);
  const width = Math.max(tile, Math.min(200, size.w));
  const rowWidth = width * cols + GAP * (cols - 1);
  return (
    <div ref={ref} className="w-full h-full overflow-y-auto custom-scroll flex" aria-label="Participantes da voz">
      <div
        className="m-auto flex flex-wrap justify-center"
        style={{ gap: GAP, maxWidth: Math.max(rowWidth, Math.min(size.w, 200)), "--tile-w": `${width}px` } as CSSProperties}
      >
        {children}
      </div>
    </div>
  );
}

export function StreamVideo({
  stream,
  volume = 0,
  muted = false,
  paused = false,
  applySink,
  className,
  label,
}: {
  stream: MediaStream | null;
  /** 0 a 1. */
  volume?: number;
  muted?: boolean;
  /** Segura o último quadro (a janela transmitida foi minimizada). */
  paused?: boolean;
  applySink?: (el: HTMLMediaElement) => void;
  className?: string;
  label: string;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    if (!stream) return;
    if (paused) {
      el.pause();
      return;
    }
    let retry: (() => void) | null = null;
    void el.play().catch((e: { name?: string }) => {
      // O navegador recusou o som sem um gesto: tenta no próximo clique.
      if (e?.name !== "NotAllowedError") return;
      retry = () => void el.play().catch(() => undefined);
      window.addEventListener("pointerdown", retry, { once: true });
    });
    return () => {
      if (retry) window.removeEventListener("pointerdown", retry);
    };
  }, [stream, paused]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // `muted` é propriedade do elemento: o atributo do React só vale na montagem.
    el.muted = muted;
    el.volume = Math.min(1, Math.max(0, volume));
    if (!muted) applySink?.(el);
  }, [volume, muted, applySink]);
  return <video ref={ref} autoPlay playsInline muted={muted} className={className} aria-label={label} />;
}
