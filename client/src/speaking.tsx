// Quem está falando muda várias vezes por segundo. Fica fora do estado do
// App para redesenhar só o anel da pessoa, e não a tela inteira.
import { useCallback, useSyncExternalStore, type ReactNode } from "react";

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
