// Servidor standalone do FinFo (Bun).
//
// - Serve o cliente React compilado (client/dist) e expõe POST /actions,
//   o mesmo protocolo que o cliente já usava no espaço Hatch:
//   POST { action, args } -> { data } | { error } (HTTP 400).
// - GET /health para a RTCloud/monitoramento.
// - GET /auth/google + /auth/google/callback: OAuth de verdade (ver
//   google-oauth.ts). Sem GOOGLE_CLIENT_ID configurado, /auth/google
//   responde 503 explicativo.
// - Voz continua WebRTC peer-to-peer com STUN público; o servidor só faz
//   presença + sinalização, como antes. A TELA (Go Live) usa o SFU LiveKit
//   quando configurado (POST /livekit/token) e cai para P2P quando não.
import { join } from "node:path";
import { Actions } from "./actions";
import { db } from "./db";
import { POWERS_CATALOG } from "./powers";
import * as schema from "./schema";
import {
  canonicalOrigin,
  exchangeCodeForSession,
  getGoogleFailureReason,
  googleAuthUrl,
  googleNotConfiguredHtml,
  isGoogleConfigured,
  oauthStateCookie,
  readOAuthStateCookie,
} from "./google-oauth";
import {
  LIVEKIT_URL,
  isLiveKitConfigured,
  liveKitRoomName,
  mintLiveKitToken,
} from "./livekit";
import { and, eq, gt } from "drizzle-orm";

const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? "0.0.0.0";
// Na RTCloud, a plataforma procura o site na porta 80 (PORT=80, HOST=0.0.0.0
// nas variáveis de ambiente). Localmente o padrão é 3000.
const CLIENT_DIST = join(import.meta.dir, "../../client/dist");

// O ctx que os handlers esperam: o banco agora é o módulo ./db e não há
// invalidação de queries do lado do servidor (o cliente usa React Query).
const ctx = { db: () => db, invalidateQueries: () => {} } as never;

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function zodMessage(err: unknown): string {
  const issues = (err as { issues?: { path: (string | number)[]; message: string }[] }).issues;
  if (Array.isArray(issues) && issues.length > 0) {
    return issues.map((i) => `${i.path.join(".") || "campo"}: ${i.message}`).join("; ");
  }
  return err instanceof Error ? err.message : "Requisição inválida.";
}

async function handleAction(req: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Corpo da requisição inválido (esperado JSON)." }, 400);
  }
  const { action, args } = (body ?? {}) as { action?: unknown; args?: unknown };
  if (typeof action !== "string" || !(action in Actions)) {
    return json({ error: `Action desconhecida: ${String(action ?? "")}` }, 404);
  }
  const def = Actions[action as keyof typeof Actions] as {
    request: { parse: (v: unknown) => unknown };
    handler: (ctx: unknown, args: never) => Promise<unknown>;
  };
  try {
    const parsedArgs = def.request.parse(args ?? {});
    const data = await def.handler(ctx, parsedArgs as never);
    return json({ data });
  } catch (err) {
    const msg = (err as { name?: string }).name === "ZodError" ? zodMessage(err) : err instanceof Error ? err.message : "Erro interno.";
    return json({ error: msg }, 400);
  }
}

async function serveStatic(pathname: string): Promise<Response> {
  // Links de convite (/invite/FNF-...) são rotas do app (SPA): servem o
  // index.html para o cliente resolver o convite na tela de entrada.
  // Outras rotas desconhecidas continuam 404.
  const rel =
    pathname === "/" || pathname === "/invite" || pathname.startsWith("/invite/")
      ? "index.html"
      : pathname.replace(/^\/+/, "");
  if (rel.includes("..")) return new Response("Not found", { status: 404 });
  const file = Bun.file(join(CLIENT_DIST, rel));
  if (await file.exists()) {
    const ext = rel.slice(rel.lastIndexOf("."));
    return new Response(file, {
      headers: { "content-type": MIME[ext] ?? "application/octet-stream" },
    });
  }
  return new Response("Not found", { status: 404 });
}

const server = Bun.serve({
  port: PORT,
  hostname: HOST,
  async fetch(req) {
    const url = new URL(req.url);
    // Origem pública canônica (PUBLIC_URL > RTCLOUD_URL > x-forwarded-proto
    // > req.url): atrás do proxy da RTCloud, req.url chega como http://...,
    // mas o Google precisa do MESMO redirect_uri no pedido e na troca do
    // code — ver canonicalOrigin() em google-oauth.ts.
    const origin = canonicalOrigin(req);

    if (req.method === "GET" && url.pathname === "/health") {
      try {
        await db.select().from(schema.profile).limit(1);
        return json({
          ok: true,
          app: "FinFo",
          powers: POWERS_CATALOG.length,
          googleConfigured: isGoogleConfigured(),
          liveKitConfigured: isLiveKitConfigured(),
          liveKitUrl: isLiveKitConfigured() ? LIVEKIT_URL : null,
          db: "ok",
        });
      } catch (err) {
        return json({ ok: false, error: err instanceof Error ? err.message : "db error" }, 500);
      }
    }

    if (req.method === "GET" && url.pathname === "/auth/google") {
      const auth = googleAuthUrl(origin);
      if (!auth) {
        return new Response(googleNotConfiguredHtml(), {
          status: 503,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
      // O state vai também num cookie HttpOnly de 10 min: se o processo
      // reiniciar entre este pedido e o callback, o login não morre.
      return new Response(null, {
        status: 302,
        headers: {
          location: auth.url,
          "set-cookie": oauthStateCookie(auth.state, origin),
        },
      });
    }

    if (req.method === "GET" && url.pathname === "/auth/google/callback") {
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      const errParam = url.searchParams.get("error");
      if (errParam) {
        console.error("[finfo] Google recusou o login no consentimento:", errParam);
        return Response.redirect(`/?google=erro&motivo=google`, 302);
      }
      if (!code || !state) {
        console.error("[finfo] Callback do Google sem code/state.");
        return Response.redirect(`/?google=erro&motivo=state`, 302);
      }
      try {
        const token = await exchangeCodeForSession(code, state, origin, readOAuthStateCookie(req));
        return Response.redirect(`/?token=${encodeURIComponent(token)}`, 302);
      } catch (err) {
        // Nunca registrar code/token/segredo — só o motivo genérico.
        console.error(
          "[finfo] Falha no callback do Google:",
          getGoogleFailureReason(err),
          err instanceof Error ? err.message : "erro desconhecido",
        );
        return Response.redirect(`/?google=erro&motivo=${getGoogleFailureReason(err)}`, 302);
      }
    }

    if (req.method === "POST" && url.pathname === "/livekit/token") {
      // Token de acesso à sala de tela no SFU (LiveKit). Só quem tem uma
      // sessão válida do FinFo recebe o token; sem LiveKit configurado,
      // 503 — o cliente cai para o P2P direto.
      if (!isLiveKitConfigured()) {
        return json(
          { error: "Go Live via SFU não configurado no servidor (LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET)." },
          503,
        );
      }
      let body: unknown;
      try {
        body = await req.json();
      } catch {
        return json({ error: "Corpo da requisição inválido (esperado JSON)." }, 400);
      }
      const { token, roomId, peerId } = (body ?? {}) as {
        token?: unknown;
        roomId?: unknown;
        peerId?: unknown;
      };
      if (typeof token !== "string" || !token || typeof roomId !== "string" || !roomId) {
        return json({ error: "token e roomId são obrigatórios." }, 400);
      }
      if (typeof peerId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(peerId)) {
        return json({ error: "peerId inválido." }, 400);
      }
      try {
        const rows = await db
          .select()
          .from(schema.sessions)
          .where(and(eq(schema.sessions.token, token), gt(schema.sessions.expiresAt, Date.now())));
        const session = rows[0];
        if (!session) return json({ error: "Sessão expirada. Faça login de novo." }, 401);
        const users = await db.select().from(schema.users).where(eq(schema.users.id, session.userId));
        const user = users[0];
        if (!user) return json({ error: "Sessão expirada. Faça login de novo." }, 401);
        // Privacidade: o token SFU só vale para a sala de voz de um grupo
        // em que a conta é membro — assistir à tela alheia sem convite não
        // existe, nem pelo SFU.
        const roomRows = await db.select().from(schema.rooms).where(eq(schema.rooms.id, roomId));
        const voiceRoom = roomRows[0];
        if (!voiceRoom) return json({ error: "Sala não encontrada." }, 404);
        const memberRows = await db
          .select()
          .from(schema.members)
          .where(and(eq(schema.members.groupId, voiceRoom.groupId), eq(schema.members.userId, user.id)));
        if (!memberRows[0]) return json({ error: "Você não é membro deste grupo." }, 403);
        const jwt = await mintLiveKitToken({
          identity: peerId,
          displayName: user.displayName,
          voiceRoomId: roomId,
        });
        return json({ url: LIVEKIT_URL, token: jwt, room: liveKitRoomName(roomId), identity: peerId });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : "Erro interno." }, 400);
      }
    }

    if (req.method === "POST" && url.pathname === "/actions") {
      return handleAction(req);
    }

    if (req.method === "GET" && url.pathname === "/favicon.ico") {
      return new Response(null, { status: 204 });
    }

    if (req.method === "GET") {
      return serveStatic(url.pathname);
    }

    return new Response("Not found", { status: 404 });
  },
});

console.log(`[finfo] FinFo standalone no ar: http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}`);
console.log(`[finfo] Powers no catálogo: ${POWERS_CATALOG.length} | Google OAuth configurado: ${isGoogleConfigured() ? "sim" : "NÃO (ver README)"} | LiveKit (Go Live SFU): ${isLiveKitConfigured() ? `sim (${LIVEKIT_URL})` : "não — tela via P2P"}`);

// Encerramento limpo (a RTCloud reinicia o processo se ele cair; o SIGTERM
// permite fechar as conexões antes de sair).
process.on("SIGTERM", () => {
  server.stop();
  process.exit(0);
});
