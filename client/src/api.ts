// Cliente RPC standalone do FinFo.
//
// Mesmo protocolo do espaço Hatch, sem o SDK: POST /actions com
// { action, args } -> { data } | { error }. O servidor é a mesma origem
// (o Bun serve o cliente compilado), então o caminho relativo funciona
// no navegador, na Railway e dentro do app Tauri (que carrega a URL
// hospedada). Nada de credenciais aqui: a sessão viaja no corpo das
// actions, como antes (token opaco guardado no localStorage).
import type { z } from "zod";
import type * as ServerActions from "../../server/src/actions";

type Actions = typeof ServerActions.Actions;

type Req<K extends keyof Actions> = z.infer<Actions[K]["request"]>;
type Res<K extends keyof Actions> = z.infer<Actions[K]["response"]>;

async function callAction(name: string, args: unknown, signal?: AbortSignal): Promise<unknown> {
  const res = await fetch("/actions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: name, args: args ?? {} }),
    signal,
  });
  const body: unknown = await res.json().catch(() => ({}));
  const err =
    body && typeof body === "object" && "error" in body
      ? (body as { error?: unknown }).error
      : undefined;
  if (!res.ok || typeof err === "string") {
    throw new Error(typeof err === "string" && err ? err : `Falha na ação ${name} (HTTP ${res.status}).`);
  }
  return (body as { data: unknown }).data;
}

/** Uma action que pode ser cancelada no meio (consultas que esperam). */
export function callWithAbort<K extends keyof Actions & string>(name: K, args: Req<K>, signal: AbortSignal): Promise<Res<K>> {
  return callAction(name, args, signal) as Promise<Res<K>>;
}

export const api = new Proxy(
  {},
  {
    get(_target, name: string) {
      if (typeof name !== "string") return undefined;
      if (name === "then" || name === "catch" || name === "finally") return undefined;
      return (args: unknown) => callAction(name, args);
    },
  },
) as {
  [K in keyof Actions]: (args: Req<K>) => Promise<Res<K>>;
};

// Tipos de conveniência, com a mesma forma que o SDK expunha.
export type ApiRequest<
  C extends Record<string, (args: never) => Promise<unknown>>,
  K extends keyof C,
> = Parameters<C[K]>[0];
export type ApiResponse<
  C extends Record<string, (args: never) => Promise<unknown>>,
  K extends keyof C,
> = Awaited<ReturnType<C[K]>>;
