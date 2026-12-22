// Smoke Go Live/câmera/espectador (dois usuários simulados):
// presença de voz com video/sharing, token SFU de espectador sem
// publicação (canPublish=false) e de transmissor com publicação,
// e asserções no bundle servido (restrictOwnAudio, sem aba Voz&Tela,
// câmera entra na sala SFU). Uso:
//   LIVEKIT_URL=wss://127.0.0.1:7880 LIVEKIT_API_KEY=devkey \
//   LIVEKIT_API_SECRET=devsecret1234567890 PORT=3918 HOST=127.0.0.1 \
//   DB_PATH=/tmp/x.db bun ./server/src/server.ts &
//   bun scripts/smoke-stream.mjs http://127.0.0.1:3918
const BASE = process.argv[2] ?? "http://127.0.0.1:3918";
const suffix = Date.now().toString(36);
let failures = 0;
const check = (name, ok, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
  if (!ok) failures += 1;
};
async function action(name, args) {
  const res = await fetch(`${BASE}/actions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(`${name} HTTP ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
  return data.data;
}
const dob = Date.UTC(1990, 0, 1);
async function register(name, user) {
  return action("registerAccount", {
    displayName: name, username: `${user}_${suffix}`,
    email: `${user}_${suffix}@example.com`, password: "senha-smoke-1",
    dateOfBirth: dob, acceptedPrivacy: true, acceptedTerms: true,
  });
}
const a = await register("Alice Stream", "alice");
const b = await register("Beto Espectador", "beto");
const created = await action("createGroup", { name: "Servidor Stream", icon: "🛡️", token: a.token });
const group = created.state.groups.find((g) => g.id === created.groupId);
const roomId = group.rooms[0].id;
await action("joinByInvite", { code: created.inviteCode, token: b.token });

// A entra na voz e liga câmera + tela (presença)
await action("voiceJoin", { roomId, peerId: "peer-a", displayName: "Alice Stream", token: a.token });
const hb = await action("voiceHeartbeat", { roomId, peerId: "peer-a", muted: false, sharing: true, video: true, token: a.token });
const pa = hb.participants.find((p) => p.peerId === "peer-a");
check("presença A sharing+video", pa?.sharing === true && pa?.video === true, JSON.stringify(pa));

// B (espectador, fora da voz) vê a presença e pede token SFU sem publicar
const seen = await action("voiceParticipants", { roomId, token: b.token });
check("B vê A transmitindo com câmera", seen.participants.some((p) => p.peerId === "peer-a" && p.sharing && p.video));
async function lkToken(token, peerId, publish) {
  const res = await fetch(`${BASE}/livekit/token`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ token, roomId, peerId, publish }),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
function jwtVideo(jwt) {
  const payload = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString());
  return payload.video ?? {};
}
const spec = await lkToken(b.token, "peer-b", false);
check("token espectador emitido", spec.status === 200 && Boolean(spec.body.token), `HTTP ${spec.status}`);
if (spec.body.token) {
  const v = jwtVideo(spec.body.token);
  check("espectador canPublish=false (não publica mic/câmera/tela)", v.canPublish === false && v.canSubscribe === true, JSON.stringify(v));
  check("espectador canPublishData=true (screen-watch)", v.canPublishData === true);
}
const pub = await lkToken(a.token, "peer-a", true);
check("token transmissor emitido", pub.status === 200 && Boolean(pub.body.token), `HTTP ${pub.status}`);
if (pub.body.token) {
  const v = jwtVideo(pub.body.token);
  check("transmissor canPublish=true", v.canPublish === true, JSON.stringify(v));
}
const forged = await lkToken(b.token, "peer-b", true);
check("espectador fora da voz não forja publish", forged.status === 403, `HTTP ${forged.status}`);

// Bundle servido: correções presentes, aba removida
const html = await fetch(`${BASE}/`).then((r) => r.text());
const jsPath = html.match(/src="([^"]+\.js)"/)?.[1];
check("bundle referenciado", Boolean(jsPath), jsPath ?? "");
if (jsPath) {
  // O app é dividido em vários arquivos: junta todos os que ele carrega,
  // inclusive os que só entram sob demanda.
  const files = new Map();
  const queue = [new URL(jsPath, BASE).pathname];
  while (queue.length > 0) {
    const path = queue.pop();
    if (files.has(path)) continue;
    const code = await fetch(new URL(path, BASE)).then((r) => (r.ok ? r.text() : ""));
    files.set(path, code);
    for (const [, name] of code.matchAll(/["'](?:\.\/|\/assets\/)([\w.-]+\.js)["']/g)) queue.push(`/assets/${name}`);
  }
  const js = [...files.values()].join("\n");
  check("restrictOwnAudio no bundle (voz do canal fora da stream)", js.includes("restrictOwnAudio"));
  check("sem aba Voz & Tela", !js.includes("Voz & Tela"));
  check("marcador finfoSpectator (P2P recvonly)", js.includes("finfoSpectator"));
  check("Compartilhar áudio no seletor", js.includes("Compartilhar áudio"));
}
console.log(failures === 0 ? "SMOKE STREAM OK" : `SMOKE STREAM FALHOU (${failures})`);
process.exit(failures === 0 ? 0 : 1);
