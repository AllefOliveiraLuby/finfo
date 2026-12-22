// Banner catálogo + nameglow (1.1.4): equipar banner:<id> grátis, outro
// usuário vê banner+nameStyle no membro; inválidos recusados; limpar volta
// ao padrão. Sem Coins/loja/powers envolvidos.
// Uso: PORT=3921 HOST=127.0.0.1 DB_PATH=/tmp/x.db bun ./server/src/server.ts &
//      bun scripts/smoke-banner-nameglow.mjs http://127.0.0.1:3921
const BASE = process.argv[2] ?? "http://127.0.0.1:3921";
const suffix = Date.now().toString(36);
let failures = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`); if (!ok) failures += 1; };
async function action(name, args, expectFail = false) {
  const res = await fetch(`${BASE}/actions`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: name, args }) });
  const data = await res.json().catch(() => ({}));
  if (expectFail) return { failed: !res.ok || Boolean(data.error), error: data.error ?? "" };
  if (!res.ok || data.error) throw new Error(`${name} HTTP ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
  return data.data;
}
const dob = Date.UTC(1990, 0, 1);
const reg = (n) => action("registerAccount", { displayName: n, username: `${n.toLowerCase()}_${suffix}`, email: `${n.toLowerCase()}_${suffix}@example.com`, password: "senha-smoke-1", dateOfBirth: dob, acceptedPrivacy: true, acceptedTerms: true });
const a = await reg("Allef");
const b = await reg("Magri");
const created = await action("createGroup", { name: "Nego Smoke", icon: "🛡️", token: a.token });
await action("joinByInvite", { code: created.inviteCode, token: b.token });

// Banner do catálogo grátis
let st = (await action("setProfileBanner", { bannerUrl: "banner:pokemon-3", token: a.token })).state;
check("equipar banner do catálogo", st.profile.bannerUrl === "banner:pokemon-3", st.profile.bannerUrl);
const bad = await action("setProfileBanner", { bannerUrl: "banner:../etc", token: a.token }, true);
check("banner inválido recusado", bad.failed, bad.error.slice(0, 80));

// Nameglow preset (gradiente+onda+glow)
const style = JSON.stringify({ glow: "#00ffff", color: null, grad: ["#00f3ff", "#199aaf", "#7b2ff7"], wave: true });
st = (await action("setNameStyle", { nameStyle: style, token: a.token })).state;
check("nameglow salvo no perfil", st.profile.nameStyle === style, st.profile.nameStyle);
const badStyle = await action("setNameStyle", { nameStyle: JSON.stringify({ glow: "red" }), token: a.token }, true);
check("nameglow inválido recusado", badStyle.failed, badStyle.error.slice(0, 80));
const badJson = await action("setNameStyle", { nameStyle: "nao-json", token: a.token }, true);
check("nameglow não-JSON recusado", badJson.failed);

// Outro usuário vê banner + nameglow no membro (chat/membros/perfil)
const stateB = await action("getState", { token: b.token });
const group = stateB.groups.find((g) => g.id === created.groupId);
const memberA = group?.members.find((m) => m.userId === a.account.id);
check("outro vê banner do membro", memberA?.bannerUrl === "banner:pokemon-3", memberA?.bannerUrl);
check("outro vê nameglow do membro", memberA?.nameStyle === style, memberA?.nameStyle);

// Persistência: relogar mantém
const login = await action("loginAccount", { identifier: `allef_${suffix}`, password: "senha-smoke-1" });
const st2 = await action("getState", { token: login.token });
check("persistiu após relogar", st2.profile.bannerUrl === "banner:pokemon-3" && st2.profile.nameStyle === style);

// Limpar volta ao padrão
st = (await action("setNameStyle", { nameStyle: "", token: a.token })).state;
check("remover nameglow", st.profile.nameStyle === null);
st = (await action("setProfileBanner", { bannerUrl: "", token: a.token })).state;
check("remover banner", st.profile.bannerUrl === null);

console.log(failures ? `\n${failures} FAIL` : "\nTODOS PASS");
process.exit(failures ? 1 : 0);
