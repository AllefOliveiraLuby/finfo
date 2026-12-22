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
import { takeWaited } from "./voice-bus";
import { join } from "node:path";
import { Actions, canPublishInStage, channelPermissionsFor, sweepTemporaryMembers } from "./actions";
import { db } from "./db";
import * as schema from "./schema";
import {
  canonicalOrigin,
  exchangeCodeForSession,
  getGoogleFailureReason,
  googleAuthUrl,
  googleDesktopDoneHtml,
  googleDesktopErrorHtml,
  googleNotConfiguredHtml,
  isDesktopOAuthState,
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
import {
  handleAuthorizeGet,
  handleAuthorizePost,
  handleMeGet,
  handleTokenPost,
} from "./dev-oauth";
import { handleDevApi } from "./dev-api";
import {
  handleGatewayClose,
  handleGatewayMessage,
  handleGatewayOpen,
} from "./dev-gateway";
import { handleBackupRequest } from "./backup";
import {
  getMetrics,
  logAction,
  recordAction,
  recordGatewayClose,
  recordGatewayOpen,
} from "./observability";
import { randomHex } from "./dev-platform";
import { mediaResponse, restoreMedia, wantsWire, wireResponse } from "./wire";
import { and, eq, gt, lt } from "drizzle-orm";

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
  ".wasm": "application/wasm",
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
  // Fase 0 — observabilidade: duração + ok/erro por action, sem logar
  // args, token ou segredo (ver server/src/observability.ts).
  const started = performance.now();
  const done = (action: string, ok: boolean, res: Response): Response => {
    const ms = Math.max(0, performance.now() - started - takeWaited(handledArgs));
    recordAction(action, ms, ok);
    logAction(action, ms, ok);
    return res;
  };
  let handledArgs: unknown = null;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return done("__invalid_json__", false, json({ error: "Corpo da requisição inválido (esperado JSON)." }, 400));
  }
  const { action, args } = (body ?? {}) as { action?: unknown; args?: unknown };
  if (typeof action !== "string" || !(action in Actions)) {
    return done("__unknown_action__", false, json({ error: `Action desconhecida: ${String(action ?? "")}` }, 404));
  }
  const def = Actions[action as keyof typeof Actions] as {
    request: { parse: (v: unknown) => unknown };
    handler: (ctx: unknown, args: never) => Promise<unknown>;
  };
  try {
    const wire = wantsWire(req);
    const parsedArgs = def.request.parse((wire ? await restoreMedia(args) : args) ?? {});
    handledArgs = parsedArgs;
    const data = await def.handler(ctx, parsedArgs as never);
    return done(action, true, wire ? await wireResponse(req, action, data) : json({ data }));
  } catch (err) {
    const msg = (err as { name?: string }).name === "ZodError" ? zodMessage(err) : err instanceof Error ? err.message : "Erro interno.";
    return done(action, false, json({ error: msg }, 400));
  }
}

// Texto e WASM do cliente comprimidos, guardados depois do primeiro pedido.
// A chave leva a data do arquivo: um build novo com o servidor no ar não
// serve o conteúdo velho.
const GZIP_EXT = new Set([".js", ".css", ".html", ".svg", ".wasm"]);
const gzipCache = new Map<string, Uint8Array>();

async function serveStatic(pathname: string, acceptEncoding = ""): Promise<Response> {
  // Links de convite (/invite/FNF-...) são rotas do app (SPA): servem o
  // index.html para o cliente resolver o convite na tela de entrada.
  // Outras rotas desconhecidas continuam 404.
  const rel =
    pathname === "/" || pathname === "/download" || pathname === "/conhecer" || pathname === "/invite" || pathname.startsWith("/invite/")
      ? "index.html"
      : pathname.replace(/^\/+/, "");
  if (rel.includes("..")) return new Response("Not found", { status: 404 });
  const file = Bun.file(join(CLIENT_DIST, rel));
  if (await file.exists()) {
    const ext = rel.slice(rel.lastIndexOf("."));
    const headers: Record<string, string> = {
      "content-type": MIME[ext] ?? "application/octet-stream",
      // Tudo em /assets leva o hash do conteúdo no nome: nunca muda. O
      // index.html é conferido sempre, para o app novo chegar na hora.
      "cache-control": rel.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache",
    };
    if (!GZIP_EXT.has(ext)) return new Response(file, { headers });
    headers.vary = "accept-encoding";
    if (!/\bgzip\b/.test(acceptEncoding)) return new Response(file, { headers });
    const key = `${rel}:${file.lastModified}`;
    const packed = gzipCache.get(key) ?? Bun.gzipSync(await file.bytes());
    gzipCache.set(key, packed);
    return new Response(packed, { headers: { ...headers, "content-encoding": "gzip" } });
  }
  return new Response("Not found", { status: 404 });
}

// SDK das Activities (Fase 4): client/src/activity-sdk.ts é a única fonte
// de verdade; o servidor serve o JS transpilado em /activity-sdk.js, para
// a página da atividade carregar direto com <script src>, sem build —
// no navegador e no app Electron (mesmo bundle). O resultado é guardado
// em memória depois da primeira leitura (ver docs/finfo-api.md §4.3).
let activitySdkJs: string | null = null;
async function getActivitySdkJs(): Promise<string> {
  if (activitySdkJs !== null) return activitySdkJs;
  const src = await Bun.file(join(import.meta.dir, "../../client/src/activity-sdk.ts")).text();
  activitySdkJs = new Bun.Transpiler({ loader: "ts" }).transformSync(src);
  return activitySdkJs;
}

// LGPD: Política de Privacidade e Termos de Uso em /privacidade e /termos.
// O conteúdo vem dos .md em docs/ (lidos a cada pedido, para o texto no ar
// acompanhar o arquivo sem rebuild); se o .md ainda não existir, um HTML
// mínimo com o essencial é servido — o servidor nunca falha por isso.
const LGPD_DOCS_DIR = join(import.meta.dir, "../../docs");

function escapeHtmlText(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Conversão mínima e segura de Markdown para HTML: escapa tudo primeiro
 * e só depois marca títulos, listas, negrito e links. Tabelas e citações
 * viram parágrafos — legível, sem depender de biblioteca. */
function markdownToHtml(md: string): string {
  const lines = md.split("\n");
  const out: string[] = [];
  let inList = false;
  const closeList = () => {
    if (inList) {
      out.push("</ul>");
      inList = false;
    }
  };
  const inline = (text: string) =>
    escapeHtmlText(text)
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      closeList();
      continue;
    }
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) {
      closeList();
      const level = h[1]!.length;
      out.push(`<h${level}>${inline(h[2]!)}</h${level}>`);
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      if (!inList) {
        out.push("<ul>");
        inList = true;
      }
      out.push(`<li>${inline(line.replace(/^[-*]\s+/, ""))}</li>`);
      continue;
    }
    closeList();
    out.push(`<p>${inline(line.replace(/^>\s?/, ""))}</p>`);
  }
  closeList();
  return out.join("\n");
}

function lgpdPageShell(title: string, bodyHtml: string): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtmlText(title)} — FinFo</title></head>
<body style="font-family:system-ui,sans-serif;background:#09090b;color:#fafafa;padding:32px 16px;line-height:1.6">
<main style="max-width:720px;margin:auto">
<p><a href="/" style="color:#38bdf8">← Voltar ao FinFo</a></p>
${bodyHtml}
<p style="color:#a1a1aa;font-size:13px;margin-top:32px">FinFo — Encarregado de dados (DPO): Allef Oliveira — allef.oliveira.silva@gmail.com</p>
</main></body></html>`;
}

async function lgpdDocResponse(kind: "privacidade" | "termos"): Promise<Response> {
  const file = kind === "privacidade" ? "lgpd-politica-privacidade.md" : "lgpd-termos-uso.md";
  const title = kind === "privacidade" ? "Política de Privacidade" : "Termos de Uso";
  const mdFile = Bun.file(join(LGPD_DOCS_DIR, file));
  if (await mdFile.exists()) {
    const md = await mdFile.text();
    return new Response(lgpdPageShell(title, markdownToHtml(md)), {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
  // Fallback mínimo quando o .md ainda não existe (o documento de termos
  // é escrito em paralelo por outro agente): o essencial, sem falhar.
  const fallback =
    kind === "privacidade"
      ? `<h1>Política de Privacidade — FinFo</h1><p>Versão 1.0 — O FinFo coleta apenas os dados necessários para o app funcionar: nome de exibição, nome de usuário, e-mail, data de nascimento e o registro do seu aceite desta política e dos Termos de Uso. Não vendemos dados, não exibimos publicidade e não usamos rastreamento de terceiros.</p><p>Seus direitos (LGPD): você pode exportar seus dados e excluir sua conta a qualquer momento em Configurações → Privacidade, dentro do app. Para corrigir seus dados, altere nome e avatar em Minha Conta.</p><p>Encarregado de dados (DPO): Allef Oliveira — allef.oliveira.silva@gmail.com.</p><p>O texto completo desta política está sendo publicado e aparece aqui assim que o documento for finalizado.</p>`
      : `<h1>Termos de Uso — FinFo</h1><p>Versão 1.0 — O FinFo é um aplicativo de comunidades privadas para maiores de 18 anos. Ao criar uma conta, você confirma que tem 18 anos ou mais e que leu a Política de Privacidade e estes Termos de Uso.</p><p>Você é responsável pelo que publica nas suas comunidades. O texto completo dos termos está sendo publicado e aparece aqui assim que o documento for finalizado.</p><p>Encarregado de dados (DPO): Allef Oliveira — allef.oliveira.silva@gmail.com.</p>`;
  return new Response(lgpdPageShell(title, fallback), {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

const server = Bun.serve<{ connId: string }>({
  port: PORT,
  hostname: HOST,
  // Gateway em tempo real (Fase 3): WebSocket em /gateway — ver
  // server/src/dev-gateway.ts (Hello/Identify/Heartbeat/Resume).
  websocket: {
    open(ws) {
      recordGatewayOpen();
      handleGatewayOpen(ws);
    },
    message(ws, message) {
      void handleGatewayMessage(ws, message as string | Buffer);
    },
    close(ws) {
      recordGatewayClose();
      handleGatewayClose(ws);
    },
  },
  async fetch(req) {
    const url = new URL(req.url);
    // Origem pública canônica (PUBLIC_URL > RTCLOUD_URL > x-forwarded-proto
    // > req.url): atrás do proxy da RTCloud, req.url chega como http://...,
    // mas o Google precisa do MESMO redirect_uri no pedido e na troca do
    // code — ver canonicalOrigin() em google-oauth.ts.
    const origin = canonicalOrigin(req);

    // Upgrade para o gateway: só /gateway vira WebSocket; o resto cai
    // nas rotas HTTP abaixo.
    if (url.pathname === "/gateway") {
      if (server.upgrade(req, { data: { connId: randomHex(8) } })) return;
      return json({ error: "Esperado um upgrade para WebSocket em /gateway." }, 400);
    }

    // LGPD: Política de Privacidade e Termos de Uso. Rotas explícitas do
    // servidor — antes do SPA fallback, sem quebrar /invite.
    if (req.method === "GET" && (url.pathname === "/privacidade" || url.pathname === "/termos")) {
      return lgpdDocResponse(url.pathname === "/privacidade" ? "privacidade" : "termos");
    }

    if (req.method === "GET" && url.pathname.startsWith("/media/")) return mediaResponse(url.pathname);

    if (req.method === "GET" && url.pathname === "/health") {      try {
        await db.select().from(schema.profile).limit(1);
        return json({
          ok: true,
          app: "FinFo",
          googleConfigured: isGoogleConfigured(),
          liveKitConfigured: isLiveKitConfigured(),
          liveKitUrl: isLiveKitConfigured() ? LIVEKIT_URL : null,
          db: "ok",
        });
      } catch (err) {
        return json({ ok: false, error: err instanceof Error ? err.message : "db error" }, 500);
      }
    }

    // Fase 0 — observabilidade: GET /metrics (JSON, público — só
    // contadores, latências e tamanho do banco; nenhum dado de usuário
    // nem credencial). O /health acima NÃO muda (a bateria testa ok: true).
    if (req.method === "GET" && url.pathname === "/metrics") {
      return json(getMetrics());
    }

    // Fase 0 — backup: GET /admin/backup devolve o snapshot consistente
    // do SQLite (ver server/src/backup.ts). Autenticação dentro do handler.
    if (req.method === "GET" && url.pathname === "/admin/backup") {
      return handleBackupRequest(req);
    }

    if (req.method === "GET" && url.pathname === "/auth/google") {
      // ?desktop=1 (app Electron): o token volta por deep link finfo://
      // em vez de /?token=... — ver google-oauth.ts (state com prefixo
      // "d1.") e o callback abaixo.
      const desktop = url.searchParams.get("desktop") === "1";
      const auth = googleAuthUrl(origin, { desktop });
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
      // Fluxo desktop (Electron): o login aconteceu no navegador do
      // sistema; a resposta volta para o app por deep link finfo://, nunca
      // por /?token=... (isso logaria no navegador, não no app).
      const desktop = isDesktopOAuthState(state ?? "");
      const desktopError = (motivo: "state" | "google" | "conta") =>
        new Response(googleDesktopErrorHtml(motivo), {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      if (errParam) {
        console.error("[finfo] Google recusou o login no consentimento:", errParam);
        if (desktop) return desktopError("google");
        return Response.redirect(`/?google=erro&motivo=google`, 302);
      }
      if (!code || !state) {
        console.error("[finfo] Callback do Google sem code/state.");
        if (desktop) return desktopError("state");
        return Response.redirect(`/?google=erro&motivo=state`, 302);
      }
      try {
        const token = await exchangeCodeForSession(code, state, origin, readOAuthStateCookie(req));
        if (desktop) {
          return new Response(googleDesktopDoneHtml(token), {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        }
        return Response.redirect(`/?token=${encodeURIComponent(token)}`, 302);
      } catch (err) {
        // Nunca registrar code/token/segredo — só o motivo genérico.
        console.error(
          "[finfo] Falha no callback do Google:",
          getGoogleFailureReason(err),
          err instanceof Error ? err.message : "erro desconhecido",
        );
        if (desktop) return desktopError(getGoogleFailureReason(err));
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
        publish?: unknown;
      };
      if (typeof token !== "string" || !token || typeof roomId !== "string" || !roomId) {
        return json({ error: "token e roomId são obrigatórios." }, 400);
      }
      if (typeof peerId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(peerId)) {
        return json({ error: "peerId inválido." }, 400);
      }
      // 1.0.7.1: publicar tela exige presença fresca na voz com aquele
      // peerId (o peerId é a identidade no SFU — sem o vínculo, qualquer
      // membro publicava uma tela se passando por outro). Espectador
      // recebe token só de assinatura.
      const wantsPublish = (body as { publish?: unknown } | null)?.publish === true;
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
        // Canal de voz privado: sem viewChannel não assina; publicar
        // exige também connect (cargo revogado fecha a porta do SFU).
        const voicePerms = await channelPermissionsFor(user.id, roomId);
        if (!voicePerms.has("viewChannel")) return json({ error: "Você não tem acesso a este canal." }, 403);
        if (wantsPublish && !voicePerms.has("connect")) return json({ error: "Você não tem permissão para entrar neste canal de voz." }, 403);
        if (wantsPublish) {
          // 1.0.16 (Pacote 9 — P1-3): no palco, só orador ou
          // moderador publica — a plateia recebe só assinatura, mesmo
          // com presença fresca na voz (o token de espectador não
          // publica nada).
          if (voiceRoom.type === "stage" && !(await canPublishInStage(user.id, roomId))) {
            return json({ error: "Na plateia do palco, só oradores transmitem. Peça para falar levantando a mão." }, 403);
          }
          // 1.0.12: publicar exige presença fresca na voz com aquele
          // peerId OU uma sessão de compartilhamento fresca criada pelo
          // próprio usuário (startShareSession) — o direito continua
          // amarrado a uma sessão explícita e verificada, nunca a um
          // canPublish genérico; sem nenhuma das duas, 403.
          const peerRows = await db
            .select()
            .from(schema.voiceParticipants)
            .where(
              and(
                eq(schema.voiceParticipants.roomId, roomId),
                eq(schema.voiceParticipants.peerId, peerId),
                eq(schema.voiceParticipants.userId, user.id),
                gt(schema.voiceParticipants.lastSeen, Date.now() - 25_000),
              ),
            );
          const shareRows = peerRows[0]
            ? []
            : await db
                .select()
                .from(schema.shareSessions)
                .where(
                  and(
                    eq(schema.shareSessions.roomId, roomId),
                    eq(schema.shareSessions.peerId, peerId),
                    eq(schema.shareSessions.userId, user.id),
                    gt(schema.shareSessions.lastSeen, Date.now() - 25_000),
                  ),
                );
          if (!peerRows[0] && !shareRows[0]) {
            return json({ error: "Entre na voz com este peer ou inicie uma sessão de compartilhamento para transmitir." }, 403);
          }
        }
        const jwt = await mintLiveKitToken({
          identity: peerId,
          displayName: user.displayName,
          voiceRoomId: roomId,
          canPublish: wantsPublish,
        });
        return json({ url: LIVEKIT_URL, token: jwt, room: liveKitRoomName(roomId), identity: peerId });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : "Erro interno." }, 400);
      }
    }

    if (req.method === "POST" && url.pathname === "/actions") {
      return handleAction(req);
    }

    // Webhooks (1.0.16 — Pacote 9, P1-2): POST /webhooks/:id/:token
    // aceita o formato do Discord (content, embeds, username,
    // avatar_url) e publica a mensagem no canal do webhook. Não é
    // uma action — não tem sessão de usuário; o token da URL é o
    // segredo. Id ou token errado responde 404 sem revelar qual
    // errou. O avatar_url é aceito e ignorado (o FinFo mostra o
    // peão 🔗 nas mensagens de webhook); embeds viram linhas de
    // texto (título em negrito + descrição).
    if (req.method === "POST" && url.pathname.startsWith("/webhooks/")) {
      const parts = url.pathname.split("/").filter(Boolean);
      if (parts.length === 3) {
        const [, webhookId, token] = parts as [string, string, string];
        try {
          let body: unknown;
          try {
            body = await req.json();
          } catch {
            return json({ error: "Corpo da requisição inválido (esperado JSON)." }, 400);
          }
          const data = (body ?? {}) as { content?: unknown; embeds?: unknown; username?: unknown; avatar_url?: unknown };
          const hook = (await db.select().from(schema.webhooks).where(eq(schema.webhooks.id, webhookId)))[0];
          if (!hook || hook.token !== token) return json({ error: "Webhook não encontrado." }, 404);
          const content = typeof data.content === "string" ? data.content.trim() : "";
          const embeds = Array.isArray(data.embeds) ? data.embeds.slice(0, 10) : [];
          const embedLines: string[] = [];
          for (const e of embeds) {
            if (!e || typeof e !== "object") continue;
            const em = e as { title?: unknown; description?: unknown };
            if (typeof em.title === "string" && em.title.trim()) embedLines.push(`**${em.title.trim().slice(0, 256)}**`);
            if (typeof em.description === "string" && em.description.trim()) embedLines.push(em.description.trim().slice(0, 2000));
          }
          const text = [content, ...embedLines].filter(Boolean).join("\n").slice(0, 4000);
          if (!text) return json({ error: "Envie content ou embeds." }, 400);
          const room = (await db.select().from(schema.rooms).where(eq(schema.rooms.id, hook.channelId)))[0];
          if (!room) return json({ error: "Canal do webhook não encontrado." }, 404);
          const username =
            typeof data.username === "string" && data.username.trim()
              ? data.username.trim().slice(0, 80)
              : hook.name;
          const inserted = await db
            .insert(schema.messages)
            .values({
              roomId: hook.channelId,
              senderId: `webhook-${hook.id}`,
              senderName: username,
              text,
              createdAt: Date.now(),
            })
            .returning({ id: schema.messages.id });
          return json({ ok: true, id: inserted[0]?.id ?? null, channelId: hook.channelId });
        } catch (err) {
          return json({ error: err instanceof Error ? err.message : "Erro interno." }, 400);
        }
      }
    }

    // OAuth2 da Plataforma de Desenvolvedores (Fase 1): consentimento,
    // troca de código por token e identidade do token (ver dev-oauth.ts).
    // A sessão do FinFo viaja em ?session=<token> no link de autorização
    // — o portal monta o link assim.
    if (req.method === "GET" && url.pathname === "/oauth2/authorize") {
      return handleAuthorizeGet(req, url, origin);
    }
    if (req.method === "POST" && url.pathname === "/oauth2/authorize") {
      return handleAuthorizePost(req, origin);
    }
    if (req.method === "POST" && url.pathname === "/oauth2/token") {
      return handleTokenPost(req);
    }
    if (req.method === "GET" && url.pathname === "/oauth2/@me") {
      return handleMeGet(req);
    }

    // REST API v1 da Plataforma de Desenvolvedores (Fase 2): rotas
    // /api/v1/* com Bearer auth — ver server/src/dev-api.ts.
    if (url.pathname === "/api/v1" || url.pathname.startsWith("/api/v1/")) {
      const res = await handleDevApi(req, url);
      if (res) return res;
    }

    // SDK das Activities (Fase 4): o JS transpilado de
    // client/src/activity-sdk.ts — ver getActivitySdkJs acima.
    if (req.method === "GET" && url.pathname === "/activity-sdk.js") {
      return new Response(await getActivitySdkJs(), {
        headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" },
      });
    }

    if (req.method === "GET" && url.pathname === "/favicon.ico") {
      return new Response(null, { status: 204 });
    }

    if (req.method === "GET") {
      return serveStatic(url.pathname, req.headers.get("accept-encoding") ?? "");
    }

    return new Response("Not found", { status: 404 });
  },
});

console.log(`[finfo] FinFo standalone no ar: http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}`);
console.log(`[finfo] Google OAuth configurado: ${isGoogleConfigured() ? "sim" : "NÃO (ver README)"} | LiveKit (Go Live SFU): ${isLiveKitConfigured() ? `sim (${LIVEKIT_URL})` : "não — tela via P2P"}`);

// 1.0.7.1 — faxina periódica da voz (o servidor não tinha nenhum job de
// limpeza): sinais de voz órfãos (nunca lidos) somem após 10 min e
// presenças fantasmas (crash/aba fechada sem leave) após 60 s sem
// heartbeat. A exibição já filtra por 25 s; isto limpa o banco.
// 1.0.9 — a faxina também expulsa membros temporários sem cargo e sem
// presença fresca na voz (ver sweepTemporaryMembers em actions.ts).
setInterval(() => {
  void (async () => {
    try {
      const now = Date.now();
      await sweepTemporaryMembers();
      await db.delete(schema.voiceSignals).where(lt(schema.voiceSignals.createdAt, now - 10 * 60_000));
      await db.delete(schema.voiceParticipants).where(lt(schema.voiceParticipants.lastSeen, now - 60_000));
    } catch {
      /* próxima faxina tenta de novo */
    }
  })();
}, 5 * 60_000);

// Encerramento limpo (a RTCloud reinicia o processo se ele cair; o SIGTERM
// permite fechar as conexões antes de sair).
process.on("SIGTERM", () => {
  server.stop();
  process.exit(0);
});
