// Smoke local FinFo→Discord: health, registro/login, guild/canal,
// mensagem, DM e gateway WebSocket (MESSAGE_CREATE/DM_CREATE/
// PRESENCE_UPDATE com token de sessão). Uso:
//   PORT=3917 HOST=127.0.0.1 DB_PATH=/tmp/x.db bun ./server/src/server.ts &
//   bun scripts/smoke-discord.mjs http://127.0.0.1:3917
const BASE = process.argv[2] ?? "http://127.0.0.1:3917";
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

function connectGateway(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${BASE.replace(/^http/, "ws")}/gateway`);
    const events = [];
    const waiters = [];
    const timer = setTimeout(() => reject(new Error("gateway timeout")), 10000);
    ws.onmessage = (msg) => {
      const p = JSON.parse(String(msg.data));
      if (p.op === 10) {
        ws.send(JSON.stringify({ op: 2, d: { token } }));
        return;
      }
      if (p.op === 0) {
        events.push(p);
        for (let i = waiters.length - 1; i >= 0; i -= 1) {
          if (waiters[i].t === p.t) {
            waiters[i].resolve(p);
            waiters.splice(i, 1);
          }
        }
        if (p.t === "READY") {
          clearTimeout(timer);
          resolve({
            ws,
            events,
            waitFor: (t, ms = 8000) =>
              events.find((e) => e.t === t) ??
              new Promise((res, rej) => {
                const w = { t, resolve: res };
                waiters.push(w);
                setTimeout(() => rej(new Error(`timeout esperando ${t}`)), ms);
              }),
          });
        }
      }
    };
    ws.onerror = (e) => reject(new Error(`gateway erro: ${e.message ?? e}`));
  });
}

const dob = Date.UTC(1990, 0, 1);
const health = await fetch(`${BASE}/health`).then((r) => r.json());
check("health", health.ok === true, JSON.stringify(health));

const a = await action("registerAccount", {
  displayName: "Alice Smoke",
  username: `alice_${suffix}`,
  email: `alice_${suffix}@example.com`,
  password: "senha-smoke-1",
  dateOfBirth: dob,
  acceptedPrivacy: true,
  acceptedTerms: true,
});
check("registro A", Boolean(a.token && a.account?.id));

const login = await action("loginAccount", { identifier: `alice_${suffix}`, password: "senha-smoke-1" });
check("login A", Boolean(login.token));

const b = await action("registerAccount", {
  displayName: "Beto Smoke",
  username: `beto_${suffix}`,
  email: `beto_${suffix}@example.com`,
  password: "senha-smoke-2",
  dateOfBirth: dob,
  acceptedPrivacy: true,
  acceptedTerms: true,
});
check("registro B", Boolean(b.token && b.account?.id));

const created = await action("createGroup", { name: "Servidor Smoke", icon: "🛡️", token: a.token });
check("criar guild", Boolean(created.groupId && created.inviteCode), created.inviteCode);
const group = created.state.groups.find((g) => g.id === created.groupId);
check("guild sem isSupreme/powers", group && !("isSupreme" in group) && !("ownedMagics" in created.state) && !("coins" in created.state.profile));
const mainRoom = group.rooms[0];
check("canal principal existe", Boolean(mainRoom?.id), mainRoom?.name);

const roomRes = await action("saveRoom", {
  groupId: created.groupId,
  roomId: null,
  name: "geral-smoke",
  token: a.token,
});
const roomId = roomRes.roomId ?? roomRes.state?.groups.find((g) => g.id === created.groupId)?.rooms.find((r) => r.name === "geral-smoke")?.id;
check("criar canal", Boolean(roomId), JSON.stringify(Object.keys(roomRes)));

const joined = await action("joinByInvite", { code: created.inviteCode, token: b.token });
check("B entra por convite", joined.groupId === created.groupId);

const gwB = await connectGateway(b.token);
check("gateway READY (token de sessão)", gwB.events.some((e) => e.t === "READY"));

const msgPromise = gwB.waitFor("MESSAGE_CREATE");
await action("sendMessage", { groupId: created.groupId, roomId, text: "olá do smoke 👋", token: a.token });
const msgEvent = await msgPromise;
check("WS MESSAGE_CREATE", msgEvent.d.text === "olá do smoke 👋" && !("pawn" in msgEvent.d), JSON.stringify(msgEvent.d).slice(0, 200));

const dmPromise = gwB.waitFor("DM_CREATE");
await action("sendPv", { peerId: b.account.id, text: "dm do smoke", token: a.token });
const dmEvent = await dmPromise;
check("WS DM_CREATE", dmEvent.d.text === "dm do smoke", JSON.stringify(dmEvent.d).slice(0, 200));

const presencePromise = gwB.waitFor("PRESENCE_UPDATE");
const st = await action("setMyStatus", { status: "dnd", token: a.token });
check("setMyStatus dnd", st.status === "dnd" && st.state.profile.status === "dnd");
const presence = await presencePromise;
check("WS PRESENCE_UPDATE", presence.d.status === "dnd" && presence.d.user_id === a.account.id);

const custom = await action("setCustomStatus", { statusText: "testando o gateway", token: a.token });
check("setCustomStatus", custom.state.profile.statusText === "testando o gateway");

const banner = await action("setProfileBanner", { bannerUrl: "https://example.com/banner.png", token: a.token });
check("banner grátis por URL", banner.state.profile.bannerUrl === "https://example.com/banner.png");

const gwA = await connectGateway(a.token);
const stateB = await action("getState", { token: b.token });
const memberA = stateB.groups.find((g) => g.id === created.groupId)?.members.find((m) => m.userId === a.account.id);
check("presença do A vista pelo B", memberA?.status === "dnd" && memberA?.statusText === "testando o gateway", JSON.stringify({ status: memberA?.status, statusText: memberA?.statusText }));

gwA.ws.close();
gwB.ws.close();
console.log(failures === 0 ? "SMOKE OK" : `SMOKE FALHOU (${failures})`);
process.exit(failures === 0 ? 0 : 1);
