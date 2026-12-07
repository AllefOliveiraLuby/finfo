#!/usr/bin/env node
// ping-bot — bot de exemplo da Plataforma de Desenvolvedores do FinFo
// (Fase 3). Só usa o que já vem no Node 20+: fetch global + WebSocket
// global. Sem dependências.
//
// O que ele faz:
// - descobre o gateway em GET /api/v1/gateway;
// - identifica com o token do bot (op 2) e mantém o heartbeat (op 1);
// - ao receber INTERACTION_CREATE de /ping, responde "Pong! 🏓" via
//   POST /api/v1/interactions/:id/callback (type 4);
// - /ping-eph responde com flags 64 (só quem invocou vê);
// - /ping-slow adia (type 5) e responde 1 s depois (type 4);
// - outros comandos são ignorados (o exemplo só prova o ciclo).
// - se a conexão cair, tenta retomar a sessão (op 6, resume).
//
// Uso (ver README.md nesta pasta):
//   FINFO_URL=http://127.0.0.1:3000 FINFO_BOT_TOKEN=<token do bot> \
//   FINFO_APP_ID=<id da app> node index.mjs

const BASE = (process.env.FINFO_URL ?? "http://127.0.0.1:3000").replace(/\/+$/, "");
const BOT_TOKEN = process.env.FINFO_BOT_TOKEN ?? "";
const APP_ID = process.env.FINFO_APP_ID ?? "";

if (!BOT_TOKEN || !APP_ID) {
  console.error("[ping-bot] faltam FINFO_BOT_TOKEN e/ou FINFO_APP_ID. Veja o README.md.");
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function gatewayUrl() {
  const res = await fetch(`${BASE}/api/v1/gateway`);
  if (!res.ok) throw new Error(`GET /api/v1/gateway -> HTTP ${res.status}`);
  const { url } = await res.json();
  // Servidor local sem TLS: wss:// não conecta; o endpoint já devolve
  // ws:// em origem http, mas a troca aqui cobre proxies no meio.
  return BASE.startsWith("http://") ? String(url).replace("wss://", "ws://") : url;
}

async function callback(interactionId, type, data) {
  const res = await fetch(`${BASE}/api/v1/interactions/${interactionId}/callback`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${BOT_TOKEN}` },
    body: JSON.stringify({ type, data }),
  });
  if (!res.ok) {
    console.error(`[ping-bot] callback ${interactionId} type ${type} -> HTTP ${res.status}: ${await res.text()}`);
  }
  return res.ok;
}

async function handleInteraction(ev) {
  const name = ev?.data?.name;
  console.log(`[ping-bot] INTERACTION_CREATE /${name} de ${ev?.user?.displayName ?? "?"} (app ${APP_ID})`);
  if (name === "ping") {
    await callback(ev.id, 4, { content: "Pong! 🏓" });
  } else if (name === "ping-eph") {
    await callback(ev.id, 4, { content: "Pong secreto! 🤫 Só você vê esta resposta.", flags: 64 });
  } else if (name === "ping-slow") {
    await callback(ev.id, 5, {});
    await sleep(1000);
    await callback(ev.id, 4, { content: "Pong devagar! 🐢 (resposta adiada)" });
  } else {
    console.log(`[ping-bot] comando /${name} ignorado — o exemplo só responde ping, ping-eph e ping-slow.`);
  }
}

let ws = null;
let lastSeq = null;
let sessionId = null;
let heartbeatTimer = null;

function connect(url, resume = false) {
  ws = new WebSocket(url);
  ws.addEventListener("open", () => console.log("[ping-bot] conectado ao gateway"));
  ws.addEventListener("message", (e) => {
    let msg;
    try {
      msg = JSON.parse(e.data);
    } catch {
      return;
    }
    if (typeof msg.s === "number") lastSeq = msg.s;
    if (msg.op === 10) {
      // Hello: começa o heartbeat e identifica (ou retoma a sessão).
      const interval = msg.d?.heartbeat_interval ?? 30000;
      heartbeatTimer = setInterval(() => {
        if (ws.readyState === 1) ws.send(JSON.stringify({ op: 1, d: lastSeq }));
      }, interval);
      if (resume && sessionId) {
        ws.send(JSON.stringify({ op: 6, d: { token: BOT_TOKEN, session_id: sessionId, seq: lastSeq } }));
      } else {
        ws.send(JSON.stringify({ op: 2, d: { token: BOT_TOKEN } }));
      }
    } else if (msg.op === 11) {
      // Heartbeat ACK: nada a fazer.
    } else if (msg.op === 9) {
      console.error("[ping-bot] sessão inválida (op 9) — confira o token do bot.");
      process.exit(1);
    } else if (msg.op === 0 && msg.t === "READY") {
      sessionId = msg.d.session_id;
      console.log(`[ping-bot] pronto! sessão ${sessionId}, grupos: ${(msg.d.groups ?? []).join(", ") || "(nenhum)"}`);
    } else if (msg.op === 0 && msg.t === "RESUMED") {
      console.log("[ping-bot] sessão retomada (resume).");
    } else if (msg.op === 0 && msg.t === "INTERACTION_CREATE") {
      void handleInteraction(msg.d);
    }
  });
  ws.addEventListener("close", () => {
    console.log("[ping-bot] conexão caiu — reconectando em 3 s (resume)...");
    clearInterval(heartbeatTimer);
    setTimeout(() => connect(url, true), 3000);
  });
  ws.addEventListener("error", (e) => console.error("[ping-bot] erro no WebSocket:", e.message ?? e));
}

const url = await gatewayUrl();
console.log(`[ping-bot] gateway: ${url}`);
connect(url);
