// Fotos do usuário até 10 MB (1.1.2): avatar, banner de perfil, ícone
// de grupo e avatar por servidor aceitam arquivo de ~9 MB e de 10 MB
// exatos (GIF inteiro, sem recompressão no servidor) e recusam acima
// de 10 MB com mensagem clara em pt-BR.
// Uso: PORT=3919 HOST=127.0.0.1 DB_PATH=/tmp/x.db bun ./server/src/server.ts &
//      bun scripts/smoke-user-photos.mjs http://127.0.0.1:3919
const BASE = process.argv[2] ?? "http://127.0.0.1:3919";
const suffix = Date.now().toString(36);
const MiB = 1024 * 1024;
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
  if (expectFail) return { failed: !res.ok || Boolean(data.error), error: data.error ?? "", data };
  if (!res.ok || data.error) throw new Error(`${name} HTTP ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
  return data.data;
}
// Data URL com exatamente `bytes` binários (cabeçalho GIF + enchimento).
function gifDataUrl(bytes) {
  const buf = Buffer.alloc(bytes, 0x61);
  buf.write("GIF89a", 0, "ascii");
  return `data:image/gif;base64,${buf.toString("base64")}`;
}
const dob = Date.UTC(1990, 0, 1);
const me = await action("registerAccount", {
  displayName: "Foto",
  username: `foto_${suffix}`,
  email: `foto_${suffix}@example.com`,
  password: "senha-smoke-1",
  dateOfBirth: dob,
  acceptedPrivacy: true,
  acceptedTerms: true,
});
const token = me.token;

// Avatar: 9 MB entra inteiro (GIF preservado byte a byte no estado).
const gif9 = gifDataUrl(9 * MiB);
let st = (await action("setAvatar", { avatarUrl: gif9, token })).state;
check("avatar GIF 9 MB aceito e preservado", st.profile.avatarUrl === gif9, `len=${st.profile.avatarUrl?.length}`);

// Avatar: 10 MB exatos entram.
const gif10 = gifDataUrl(10 * MiB);
st = (await action("setAvatar", { avatarUrl: gif10, token })).state;
check("avatar 10 MB exatos aceito", st.profile.avatarUrl === gif10, `len=${st.profile.avatarUrl?.length}`);

// Avatar: 10 MB + 1 byte e 11 MB recusados com mensagem clara.
for (const [label, bytes] of [["10 MB + 1 byte", 10 * MiB + 1], ["11 MB", 11 * MiB], ["13 MB", 13 * MiB]]) {
  const r = await action("setAvatar", { avatarUrl: gifDataUrl(bytes), token }, true);
  check(`avatar ${label} recusado claro`, r.failed && /até 10 MB/.test(r.error), r.error.slice(0, 120));
}
// Recusa não apaga o avatar anterior.
st = await action("getState", { token });
check("avatar anterior intacto após recusas", st.profile.avatarUrl === gif10);

// Banner: 9 MB entra, 11 MB recusa claro.
const banner9 = gifDataUrl(9 * MiB);
st = (await action("setProfileBanner", { bannerUrl: banner9, token })).state;
check("banner GIF 9 MB aceito e preservado", st.profile.bannerUrl === banner9, `len=${st.profile.bannerUrl?.length}`);
const rb = await action("setProfileBanner", { bannerUrl: gifDataUrl(11 * MiB), token }, true);
check("banner 11 MB recusado claro", rb.failed && /Banner muito grande.*até 10 MB/.test(rb.error), rb.error.slice(0, 120));

// Ícone de grupo: criar já com 9 MB; trocar para 11 MB recusa claro.
const icon9 = gifDataUrl(9 * MiB);
const created = await action("createGroup", { name: "Grupo Foto", icon: icon9, token });
st = await action("getState", { token });
const g = st.groups.find((x) => x.id === created.groupId);
check("ícone de grupo 9 MB aceito e preservado", g?.icon === icon9, `len=${g?.icon?.length}`);
const ri = await action("updateGroup", { groupId: created.groupId, icon: gifDataUrl(11 * MiB), token }, true);
check("ícone de grupo 11 MB recusado claro", ri.failed && /Ícone muito grande.*até 10 MB/.test(ri.error), ri.error.slice(0, 120));

// Avatar por servidor: mesmo limite.
st = (await action("setMyServerProfile", { groupId: created.groupId, nickname: null, avatarUrl: gif9, token })).state;
const g2 = st.groups.find((x) => x.id === created.groupId);
check("avatar por servidor 9 MB aceito", g2?.myServerProfile.avatarUrl === gif9, `len=${g2?.myServerProfile.avatarUrl?.length}`);
const rs = await action("setMyServerProfile", { groupId: created.groupId, nickname: null, avatarUrl: gifDataUrl(11 * MiB), token }, true);
check("avatar por servidor 11 MB recusado claro", rs.failed && /até 10 MB/.test(rs.error), rs.error.slice(0, 120));

// Regressão: avatar pequeno, padrão e limpar continuam funcionando.
st = (await action("setAvatar", { avatarUrl: "default:cat", token })).state;
check("avatar padrão continua", st.profile.avatarUrl === "default:cat");
st = (await action("setAvatar", { avatarUrl: "", token })).state;
check("limpar avatar continua", !st.profile.avatarUrl);

console.log(failures === 0 ? "SMOKE FOTOS OK" : `SMOKE FOTOS ${failures} FAIL`);
process.exit(failures === 0 ? 0 : 1);
