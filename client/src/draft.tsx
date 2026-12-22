// Texto que está sendo digitado, fora do estado do App: cada tecla redesenha
// só o campo, não a tela inteira. Cada canal ou conversa guarda o seu
// rascunho enquanto o app está aberto.
import { memo, useSyncExternalStore, type ReactNode } from "react";

export class DraftStore {
  private texts = new Map<string, string>();
  private listeners = new Set<() => void>();
  private key = "";

  /** Troca de canal ou conversa. */
  select(key: string): void {
    if (key === this.key) return;
    this.key = key;
    this.listeners.forEach((fn) => fn());
  }

  get = (): string => this.texts.get(this.key) ?? "";

  set = (value: string | ((current: string) => string), key = this.key): void => {
    const next = typeof value === "function" ? value(this.texts.get(key) ?? "") : value;
    if (next) this.texts.set(key, next);
    else this.texts.delete(key);
    this.listeners.forEach((fn) => fn());
  };

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
}

/** Redesenha só o conteúdo quando o rascunho muda. */
export function WithDraft({ draft, children }: { draft: DraftStore; children: (text: string) => ReactNode }) {
  return <>{children(useSyncExternalStore(draft.subscribe, draft.get))}</>;
}

/** Trecho caro que só redesenha quando algo em `deps` muda. Tudo o que
 * `render` lê e que pode mudar precisa estar em `deps`. */
export const Frozen = memo(
  function Frozen({ render }: { deps: readonly unknown[]; render: () => ReactNode }) {
    return <>{render()}</>;
  },
  (a, b) => a.deps.length === b.deps.length && a.deps.every((d, i) => Object.is(d, b.deps[i])),
);
