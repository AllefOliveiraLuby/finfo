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

// Última resposta das consultas que se repetem. O pedido leva a versão que
// já temos; se nada mudou, o servidor responde 204 sem corpo e o mesmo
// objeto volta daqui: nada para baixar, ler ou redesenhar.
const REPEATED = /^(get|list|voiceParticipants|roomShareSessions)/;
const KEEP_RESPONSES = 40;
const lastResponses = new Map<string, { etag: string; data: unknown }>();

async function callAction(name: string, args: unknown, signal?: AbortSignal): Promise<unknown> {
  const request = JSON.stringify({ action: name, args: args ?? {} });
  const known = REPEATED.test(name) ? lastResponses.get(request) : undefined;
  const res = await fetch("/actions", {
    method: "POST",
    // x-finfo-wire: fotos vêm como endereço, não em base64 (server/src/wire.ts).
    headers: { "content-type": "application/json", "x-finfo-wire": "1", ...(known ? { "x-finfo-have": known.etag } : {}) },
    body: request,
    signal,
  });
  if (res.status === 204 && known) return known.data;
  const body: unknown = await res.json().catch(() => ({}));
  const err =
    body && typeof body === "object" && "error" in body
      ? (body as { error?: unknown }).error
      : undefined;
  if (!res.ok || typeof err === "string") {
    throw new Error(typeof err === "string" && err ? err : `Falha na ação ${name} (HTTP ${res.status}).`);
  }
  const data = (body as { data: unknown }).data;
  const etag = res.headers.get("x-finfo-etag");
  if (etag && REPEATED.test(name)) {
    lastResponses.delete(request);
    lastResponses.set(request, { etag, data });
    if (lastResponses.size > KEEP_RESPONSES) lastResponses.delete(lastResponses.keys().next().value!);
  }
  return data;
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
