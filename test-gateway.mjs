#!/usr/bin/env node
// Auxiliar de teste do gateway do FinFo (Fase 3) — usado por
// test-api.sh, §27. NÃO faz parte do cliente (não entra no bundle).
//
// Uso:
//   node test-gateway.mjs <ws-url> <token> <modo>
//
// Modos:
//   ready    — conecta, espera Hello (op 10), identifica e espera READY.
//   message  — como ready, e depois espera um MESSAGE_CREATE (até 15 s).
//   presence — como ready, e depois espera um PRESENCE_UPDATE (até 15 s).
//   invalid  — identifica com um token ruim e espera op 9 / fechamento.
//   resume   — identifica, fecha, reconecta com op 6 e espera RESUMED.
//
// Saída: linhas legíveis (HELLO, READY session=..., MESSAGE_CREATE
// id=... text=..., INVALID_SESSION, RESUMED). Saída 0 no sucesso,
// 1 em timeout ou evento inesperado. Nunca trava: o timeout global
// é de 20 s.
const [wsUrl, token, mode] = process.argv.slice(2);
if (!wsUrl || !token || !["ready", "message", "presence", "invalid", "resume"].includes(mode)) {
  console.error("uso: node test-gateway.mjs <ws-url> <token> <ready|message|presence|invalid|resume>");
  process.exit(2);
}

const GLOBAL_TIMEOUT_MS = 20_000;
const MESSAGE_TIMEOUT_MS = 15_000;
const failTimer = setTimeout(() => {
  console.log("TIMEOUT");
  process.exit(1);
}, GLOBAL_TIMEOUT_MS);

function done(code) {
  clearTimeout(failTimer);
  process.exit(code);
}

let lastSeq = null;
let sessionId = null;
let phase = "hello"; // hello -> identified -> (resuming) -> done

function connect(resume = false) {
  const ws = new WebSocket(wsUrl);
  ws.addEventListener("open", () => console.log("OPEN"));
  ws.addEventListener("message", (e) => {
    let msg;
    try {
      msg = JSON.parse(e.data);
    } catch {
      return;
    }
    if (typeof msg.s === "number") lastSeq = msg.s;
    if (msg.op === 10 && phase === "hello") {
      console.log(`HELLO interval=${msg.d?.heartbeat_interval}`);
      if (mode === "invalid") {
        ws.send(JSON.stringify({ op: 2, d: { token: "token-invalido" } }));
      } else if (resume) {
        phase = "resuming";
        ws.send(JSON.stringify({ op: 6, d: { token, session_id: sessionId, seq: lastSeq } }));
      } else {
        phase = "identified";
        ws.send(JSON.stringify({ op: 2, d: { token } }));
      }
    } else if (msg.op === 9) {
      console.log("INVALID_SESSION");
      if (mode === "invalid") return done(0);
      return done(1);
    } else if (msg.op === 0 && msg.t === "READY") {
      sessionId = msg.d.session_id;
      console.log(`READY session=${sessionId} groups=${(msg.d.groups ?? []).join(",")}`);
      if (mode === "ready") return done(0);
      if (mode === "resume") {
        // Fecha e retoma a sessão numa conexão nova.
        phase = "hello";
        ws.close();
        setTimeout(() => connect(true), 300);
        return;
      }
      if (mode === "message") {
        // Espera MESSAGE_CREATE; o teste posta a mensagem pela API.
        setTimeout(() => {
          console.log("TIMEOUT_WAITING_MESSAGE");
          done(1);
        }, MESSAGE_TIMEOUT_MS);
      }
      if (mode === "presence") {
        // Espera PRESENCE_UPDATE; o teste define a presença pela API.
        setTimeout(() => {
          console.log("TIMEOUT_WAITING_PRESENCE");
          done(1);
        }, MESSAGE_TIMEOUT_MS);
      }
    } else if (msg.op === 0 && msg.t === "RESUMED") {
      console.log("RESUMED");
      if (mode === "resume") return done(0);
    } else if (msg.op === 0 && msg.t === "MESSAGE_CREATE") {
      console.log(`MESSAGE_CREATE id=${msg.d?.id} text=${msg.d?.text}`);
      if (mode === "message") return done(0);
    } else if (msg.op === 0 && msg.t === "PRESENCE_UPDATE") {
      const p = msg.d?.presence;
      console.log(`PRESENCE_UPDATE user=${msg.d?.user_id} group=${msg.d?.group_id} name=${p ? p.name : "null"}`);
      if (mode === "presence") return done(0);
    }
  });
  ws.addEventListener("close", () => {
    console.log("CLOSE");
    if (mode === "invalid") {
      // O servidor rejeitou o token ruim (op 9 e/ou fechamento).
      console.log("INVALID_SESSION");
      return done(0);
    }
    if (mode === "resume" && phase === "hello") return; // reconexão do resume
    if (phase !== "done") {
      // Fechou antes do esperado (ex.: resume falhou sem op 9).
      if (mode === "resume" && sessionId) return done(1);
    }
  });
  ws.addEventListener("error", (e) => console.error("WS_ERROR", e.message ?? e));
}

connect(false);
