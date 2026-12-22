// Privacidade DM com 3 usuários: C (terceiro) não pode ver lista,
// histórico nem receber gateway da conversa A<->B. Também: A não vê
// C->B, B vê A->B e C->B separados.
// Uso: PORT=3919 HOST=127.0.0.1 DB_PATH=/tmp/x.db bun ./server/src/server.ts &
//      bun scripts/smoke-dm-privacy.mjs http://127.0.0.1:3919
const BASE = process.argv[2] ?? "http://127.0.0.1:3919";
const suffix = Date.now().toString(36);
let failures = 0;
const check = (name, ok, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
  if (!ok) failures += 1;
};
async function action(name, args, expectFail = false) {
  const res = await fetch(`${BASE}/actions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  const data = await res.json().catch(() => ({}));
  if (expectFail) return { failed: !res.ok || Boolean(data.error), data };
  if (!res.ok || data.error) throw new Error(`${name} HTTP ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
  return data.data;
}
function connectGateway(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${BASE.replace(/^http/, "ws")}/gateway`);
    const events = [];
    const timer = setTimeout(() => reject(new Error("gateway timeout")), 10000);
    ws.onmessage = (msg) => {
      const p = JSON.parse(String(msg.data));
      if (p.op === 10) { ws.send(JSON.stringify({ op: 2, d: { token } })); return; }
      if (p.op === 0) {
        events.push(p);
        if (p.t === "READY") { clearTimeout(timer); resolve({ ws, events }); }
      }
    };
    ws.onerror = (e) => reject(new Error(`gateway erro: ${e.message ?? e}`));
  });
}
const dob = Date.UTC(1990, 0, 1);
async function register(name) {
  return action("registerAccount", {
    displayName: name, username: `${name.toLowerCase()}_${suffix}`,
    email: `${name.toLowerCase()}_${suffix}@example.com`,
    password: "senha-smoke-1", dateOfBirth: dob, acceptedPrivacy: true, acceptedTerms: true,
  });
}
const A = await register("Ana");
const B = await register("Beto");
const C = await register("Caio");
const secret = `segredo-AB-${suffix}`;
const secretCB = `segredo-CB-${suffix}`;

const gwC = await connectGateway(C.token);
const gwB = await connectGateway(B.token);
await action("sendPv", { peerId: B.account.id, text: secret, token: A.token });
await action("sendPv", { peerId: B.account.id, text: secretCB, token: C.token });
await new Promise((r) => setTimeout(r, 600));

// Gateway: C não recebe DM_CREATE da conversa A->B; B recebe.
check("gateway C sem DM alheia", !gwC.events.some((e) => e.t === "DM_CREATE" && JSON.stringify(e).includes(secret)),
  JSON.stringify(gwC.events.filter((e) => e.t === "DM_CREATE")).slice(0, 200));
check("gateway B recebe DM", gwB.events.some((e) => e.t === "DM_CREATE" && JSON.stringify(e).includes(secret)));

// Lista de conversas: exige token e só as próprias.
const threadsNoToken = await action("listPvThreads", {}, true);
check("listPvThreads sem token recusado", threadsNoToken.failed, JSON.stringify(threadsNoToken.data).slice(0, 160));
const threadsC = await action("listPvThreads", { token: C.token });
check("lista C sem conversa A-B", !JSON.stringify(threadsC).includes(secret), JSON.stringify(threadsC).slice(0, 240));
check("lista C tem conversa C-B", JSON.stringify(threadsC).includes(secretCB));
const threadsA = await action("listPvThreads", { token: A.token });
check("lista A tem conversa A-B", JSON.stringify(threadsA).includes(secret));
check("lista A sem conversa C-B", !JSON.stringify(threadsA).includes(secretCB));

// Histórico: terceiro não lê; participantes leem só a sua conversa.
const histCwithB = await action("listPv", { peerId: B.account.id, token: C.token });
check("C lendo peer B só vê C-B", JSON.stringify(histCwithB).includes(secretCB) && !JSON.stringify(histCwithB).includes(secret),
  JSON.stringify(histCwithB).slice(0, 240));
const histAwithB = await action("listPv", { peerId: B.account.id, token: A.token });
check("A lendo peer B só vê A-B", JSON.stringify(histAwithB).includes(secret) && !JSON.stringify(histAwithB).includes(secretCB));
const histBwithA = await action("listPv", { peerId: A.account.id, token: B.token });
check("B lendo peer A vê A-B", JSON.stringify(histBwithA).includes(secret) && !JSON.stringify(histBwithA).includes(secretCB));
const histNoToken = await action("listPv", { peerId: B.account.id }, true);
check("listPv sem token recusado", histNoToken.failed, JSON.stringify(histNoToken.data).slice(0, 160));
const sendNoToken = await action("sendPv", { peerId: B.account.id, text: "anon" }, true);
check("sendPv sem token recusado", sendNoToken.failed, JSON.stringify(sendNoToken.data).slice(0, 160));

// Resposta B->A aparece para A, não para C.
await action("sendPv", { peerId: A.account.id, text: `resposta-BA-${suffix}`, token: B.token });
const histA2 = await action("listPv", { peerId: B.account.id, token: A.token });
check("A vê resposta de B", JSON.stringify(histA2).includes(`resposta-BA-${suffix}`));
const histC2 = await action("listPv", { peerId: B.account.id, token: C.token });
check("C não vê resposta B-A", !JSON.stringify(histC2).includes(`resposta-BA-${suffix}`));

gwB.ws.close(); gwC.ws.close();

// Resume: C desconecta, A manda DM p/ B, C retoma com seq 0 — o replay
// não pode vazar DM alheia (onlyUserId no ring buffer).
{
  const readyC = gwC.events.find((e) => e.t === "READY");
  const sessionId = readyC?.d?.session_id;
  gwC.ws.close();
  await new Promise((r) => setTimeout(r, 300));
  const secret2 = `segredo-resume-${suffix}`;
  await action("sendPv", { peerId: B.account.id, text: secret2, token: A.token });
  const replay = await new Promise((resolve) => {
    const ws = new WebSocket(`${BASE.replace(/^http/, "ws")}/gateway`);
    const evs = [];
    ws.onmessage = (msg) => {
      const p = JSON.parse(String(msg.data));
      if (p.op === 10) { ws.send(JSON.stringify({ op: 6, d: { token: C.token, session_id: sessionId, seq: 0 } })); return; }
      if (p.op === 0) evs.push(p);
      if (p.t === "RESUMED" || p.op === 9) setTimeout(() => { ws.close(); resolve(evs); }, 300);
    };
    setTimeout(() => resolve(evs), 5000);
  });
  check("resume de C sem DM alheia no replay", !JSON.stringify(replay).includes(secret2) && !JSON.stringify(replay).includes(secret),
    JSON.stringify(replay.map((e) => e.t)));
}
console.log(failures === 0 ? "DM PRIVACY OK" : `DM PRIVACY FALHOU (${failures})`);
process.exit(failures === 0 ? 0 : 1);
