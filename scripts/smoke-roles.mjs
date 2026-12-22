// Auditoria de cargos com 3 usuários (dono, moderador, membro):
// criar/editar/apagar, atribuir/remover, hierarquia, cor, permissões
// servidor e canal (3 estados), @everyone, categoria sync, persistência.
// Uso: bun scripts/smoke-roles.mjs http://127.0.0.1:3919
const BASE = process.argv[2] ?? "http://127.0.0.1:3919";
const suffix = Date.now().toString(36);
let failures = 0;
const check = (name, ok, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
  if (!ok) failures += 1;
};
async function action(name, args, expectFail = false) {
  const res = await fetch(`${BASE}/actions`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  const data = await res.json().catch(() => ({}));
  if (expectFail) return { failed: !res.ok || Boolean(data.error), data };
  if (!res.ok || data.error) throw new Error(`${name} HTTP ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
  return data.data;
}
const dob = Date.UTC(1990, 0, 1);
async function register(name) {
  return action("registerAccount", {
    displayName: name, username: `${name.toLowerCase()}_${suffix}`,
    email: `${name.toLowerCase()}_${suffix}@example.com`,
    password: "senha-smoke-1", dateOfBirth: dob, acceptedPrivacy: true, acceptedTerms: true,
  });
}
const owner = await register("Dono");
const mod = await register("Mod");
const member = await register("Membro");
const created = await action("createGroup", { name: "Servidor Cargos", icon: "🛡️", token: owner.token });
const gid = created.groupId;
await action("joinByInvite", { code: created.inviteCode, token: mod.token });
await action("joinByInvite", { code: created.inviteCode, token: member.token });
let st = await action("getState", { token: owner.token });
let g = st.groups.find((x) => x.id === gid);
const memberIdOf = (uid) => g.members.find((m) => m.userId === uid)?.id;
const modMemberId = memberIdOf(mod.account.id);
const memberMemberId = memberIdOf(member.account.id);
check("grupo com cargo Admin", g.roles.some((r) => r.name === "Admin"), JSON.stringify(g.roles.map((r) => [r.name, r.position])));

// Criar cargo com cor/permissões/hoist/mentionable
const r1 = await action("createRole", { groupId: gid, name: "Moderador", color: "#e67e22", hoist: true, mentionable: true, permissions: { manageRoles: true, kick: true }, token: owner.token });
check("criar cargo Moderador", Boolean(r1.roleId));
const r2 = await action("createRole", { groupId: gid, name: "VIP", color: "#f1c40f", permissions: {}, token: owner.token });
check("criar cargo VIP", Boolean(r2.roleId));

// Membro comum não cria cargo
const denied = await action("createRole", { groupId: gid, name: "Hacker", color: "#000000", token: member.token }, true);
check("membro comum não cria cargo", denied.failed, JSON.stringify(denied.data).slice(0, 160));

// Atribuir Moderador ao mod, VIP ao membro
await action("assignRole", { groupId: gid, memberId: modMemberId, roleId: r1.roleId, assign: true, token: owner.token });
await action("assignRole", { groupId: gid, memberId: memberMemberId, roleId: r2.roleId, assign: true, token: owner.token });
st = await action("getState", { token: member.token });
g = st.groups.find((x) => x.id === gid);
const meMember = g.members.find((m) => m.userId === member.account.id);
check("VIP atribuído e cor do nome", meMember.roleIds.includes(r2.roleId) && meMember.highestRoleColor === "#f1c40f",
  JSON.stringify({ roleIds: meMember.roleIds, color: meMember.highestRoleColor }));

// Editar nome/cor/hoist
await action("updateRole", { groupId: gid, roleId: r2.roleId, name: "VIP Ouro", color: "#ffd700", hoist: true, token: owner.token });
st = await action("getState", { token: owner.token });
g = st.groups.find((x) => x.id === gid);
const vip = g.roles.find((r) => r.id === r2.roleId);
check("editar cargo nome/cor/hoist", vip.name === "VIP Ouro" && vip.color === "#ffd700" && vip.hoist === true, JSON.stringify(vip));

// Hierarquia: mod (manageRoles) não edita cargo acima/igual, não atribui Admin, não cunha administrator
const adminRole = g.roles.find((r) => r.name === "Admin");
const hier1 = await action("updateRole", { groupId: gid, roleId: adminRole.id, color: "#111111", token: mod.token }, true);
check("mod não edita Admin", hier1.failed, JSON.stringify(hier1.data).slice(0, 160));
const hier2 = await action("assignRole", { groupId: gid, memberId: memberMemberId, roleId: adminRole.id, assign: true, token: mod.token }, true);
check("mod não atribui Admin", hier2.failed);
const hier3 = await action("createRole", { groupId: gid, name: "Super", color: "#123456", permissions: { administrator: true }, token: mod.token }, true);
check("mod não cunha administrator", hier3.failed);
const hier4 = await action("updateRole", { groupId: gid, roleId: r1.roleId, name: "Mod2", token: mod.token }, true);
check("mod não edita o próprio cargo (igual na hierarquia)", hier4.failed, JSON.stringify(hier4.data).slice(0, 160));

// Mod gerencia cargo abaixo: cria e atribui
const r3 = await action("createRole", { groupId: gid, name: "Ajudante", color: "#2ecc71", permissions: {}, token: mod.token });
check("mod cria cargo abaixo", Boolean(r3.roleId));
await action("assignRole", { groupId: gid, memberId: memberMemberId, roleId: r3.roleId, assign: true, token: mod.token });
st = await action("getState", { token: owner.token });
g = st.groups.find((x) => x.id === gid);
check("mod atribuiu Ajudante", g.members.find((m) => m.userId === member.account.id).roleIds.includes(r3.roleId));

// Permissões do cargo: setRolePermissions persiste
await action("setRolePermissions", { groupId: gid, roleId: r3.roleId, permissions: { createInvite: true, manageChannels: true }, token: owner.token });
st = await action("getState", { token: owner.token });
g = st.groups.find((x) => x.id === gid);
const ajudante = g.roles.find((r) => r.id === r3.roleId);
check("permissões persistem", ajudante.permissions.createInvite === true && ajudante.permissions.manageChannels === true, JSON.stringify(ajudante.permissions));
// membro com manageChannels cria canal
const roomRes = await action("saveRoom", { groupId: gid, roomId: null, name: "canal-do-ajudante", token: member.token });
check("manageChannels funciona p/ membro", Boolean(roomRes.roomId), JSON.stringify(Object.keys(roomRes)));

// Reordenar: dono inverte VIP/Ajudante mantendo Admin topo
const order = [...g.roles].sort((a, b) => a.position - b.position).map((r) => r.id);
const reordered = [order[0], ...order.slice(1).reverse()];
await action("reorderRoles", { groupId: gid, roleIds: reordered, token: owner.token });
st = await action("getState", { token: owner.token });
g = st.groups.find((x) => x.id === gid);
const positions = [...g.roles].sort((a, b) => a.position - b.position).map((r) => r.id);
check("reordenar persiste", JSON.stringify(positions) === JSON.stringify(reordered), JSON.stringify(positions));

// Remover cargo do membro + apagar cargo
await action("assignRole", { groupId: gid, memberId: memberMemberId, roleId: r3.roleId, assign: false, token: owner.token });
st = await action("getState", { token: owner.token });
g = st.groups.find((x) => x.id === gid);
check("remover cargo do membro", !g.members.find((m) => m.userId === member.account.id).roleIds.includes(r3.roleId));
await action("deleteRole", { groupId: gid, roleId: r3.roleId, token: owner.token });
st = await action("getState", { token: owner.token });
g = st.groups.find((x) => x.id === gid);
check("apagar cargo", !g.roles.some((r) => r.id === r3.roleId));
const delAdmin = await action("deleteRole", { groupId: gid, roleId: adminRole.id, token: owner.token }, true);
check("Admin não apaga", delAdmin.failed);

// Canal privado via overrides: @everyone deny view, VIP allow
const priv = await action("saveRoom", { groupId: gid, roomId: null, name: "privado-vip", token: owner.token });
const privId = priv.roomId;
st = await action("getState", { token: mod.token });
g = st.groups.find((x) => x.id === gid);
check("canal privado criado (antes override)", g.rooms.some((r) => r.id === privId));

// 3 estados: @everyone deny viewChannel, VIP allow viewChannel
await action("setRoomOverrides", { groupId: gid, roomId: privId, token: owner.token, overrides: [
  { targetType: "role", targetId: "@everyone", allow: [], deny: ["viewChannel"] },
  { targetType: "role", targetId: r2.roleId, allow: ["viewChannel"], deny: [] },
]});
st = await action("getState", { token: mod.token });
g = st.groups.find((x) => x.id === gid);
check("mod sem VIP não vê canal privado na lista", !g.rooms.some((r) => r.id === privId));
st = await action("getState", { token: member.token });
g = st.groups.find((x) => x.id === gid);
check("membro VIP vê canal privado", g.rooms.some((r) => r.id === privId));
const readDenied = await action("listMessages", { roomId: privId, token: mod.token }, true);
check("mod não lê canal privado via API", readDenied.failed, JSON.stringify(readDenied.data).slice(0,160));
const sendDenied = await action("sendMessage", { groupId: gid, roomId: privId, text: "invasao", token: mod.token }, true);
check("mod não envia em canal privado", sendDenied.failed);
await action("sendMessage", { groupId: gid, roomId: privId, text: "ola vip", token: member.token });
const msgs = await action("listMessages", { roomId: privId, token: member.token });
check("VIP lê/envia no privado", msgs.messages.some((m) => m.text === "ola vip"));

// deny sendMessages p/ @everyone, allow p/ VIP (anúncio)
const ann = await action("saveRoom", { groupId: gid, roomId: null, name: "anuncios", token: owner.token });
await action("setRoomOverrides", { groupId: gid, roomId: ann.roomId, token: owner.token, overrides: [
  { targetType: "role", targetId: "@everyone", allow: [], deny: ["sendMessages"] },
]});
const annDenied = await action("sendMessage", { groupId: gid, roomId: ann.roomId, text: "spam", token: member.token }, true);
check("@everyone deny sendMessages bloqueia", annDenied.failed);
await action("setRoomOverrides", { groupId: gid, roomId: ann.roomId, token: owner.token, overrides: [
  { targetType: "role", targetId: "@everyone", allow: [], deny: ["sendMessages"] },
  { targetType: "role", targetId: r2.roleId, allow: ["sendMessages"], deny: [] },
]});
await action("sendMessage", { groupId: gid, roomId: ann.roomId, text: "vip pode", token: member.token });
check("allow do cargo vence deny @everyone", true);
// override de membro deny vence allow de cargo
await action("setRoomOverrides", { groupId: gid, roomId: ann.roomId, token: owner.token, overrides: [
  { targetType: "role", targetId: "@everyone", allow: [], deny: ["sendMessages"] },
  { targetType: "role", targetId: r2.roleId, allow: ["sendMessages"], deny: [] },
  { targetType: "member", targetId: member.account.id, allow: [], deny: ["sendMessages"] },
]});
const memberDeny = await action("sendMessage", { groupId: gid, roomId: ann.roomId, text: "nao", token: member.token }, true);
check("deny de membro vence allow de cargo", memberDeny.failed);

// Categoria: criar, mover canal (sync), mudar categoria propaga, divergir para
const cat = await action("createCategory", { groupId: gid, name: "Equipe", token: owner.token });
const catId = cat.categoryId ?? cat.id;
check("criar categoria", Boolean(catId), JSON.stringify(Object.keys(cat)));
const teamRoom = await action("saveRoom", { groupId: gid, roomId: null, name: "equipe-geral", token: owner.token });
await action("setRoomCategory", { groupId: gid, roomId: teamRoom.roomId, categoryId: catId, token: owner.token });
await action("setCategoryOverrides", { groupId: gid, categoryId: catId, token: owner.token, overrides: [
  { targetType: "role", targetId: "@everyone", allow: [], deny: ["viewChannel"] },
  { targetType: "role", targetId: r1.roleId, allow: ["viewChannel"], deny: [] },
]});
st = await action("getState", { token: member.token });
g = st.groups.find((x) => x.id === gid);
check("sync categoria: membro sem Mod não vê canal sincronizado", !g.rooms.some((r) => r.id === teamRoom.roomId));
st = await action("getState", { token: mod.token });
g = st.groups.find((x) => x.id === gid);
check("sync categoria: Mod vê canal sincronizado", g.rooms.some((r) => r.id === teamRoom.roomId));
// divergir: editar override do canal desmarca sync; mudar categoria não sobrescreve
await action("setRoomOverrides", { groupId: gid, roomId: teamRoom.roomId, token: owner.token, overrides: [] });
const ov = await action("getRoomOverrides", { groupId: gid, roomId: teamRoom.roomId, token: owner.token });
check("editar canal desmarca sync", ov.permissionsSynced === false);
await action("setCategoryOverrides", { groupId: gid, categoryId: catId, token: owner.token, overrides: [
  { targetType: "role", targetId: "@everyone", allow: [], deny: ["viewChannel", "sendMessages"] },
]});
st = await action("getState", { token: member.token });
g = st.groups.find((x) => x.id === gid);
check("canal divergente ignora categoria", g.rooms.some((r) => r.id === teamRoom.roomId));
// sincronizar agora volta a herdar
await action("syncRoomPermissionsNow", { groupId: gid, roomId: teamRoom.roomId, token: owner.token });
st = await action("getState", { token: member.token });
g = st.groups.find((x) => x.id === gid);
check("sincronizar agora herda categoria", !g.rooms.some((r) => r.id === teamRoom.roomId));



// @everyone editável: tirar sendMessages da base bloqueia membro sem
// cargo que permita; devolver libera. Administrator nunca entra.
{
  const st0 = await action("getState", { token: owner.token });
  const base = st0.groups.find((x) => x.id === gid).everyonePermissions;
  check("@everyone base exposta", Array.isArray(base) && base.includes("viewChannel") && base.includes("sendMessages"), JSON.stringify(base));
  const mainRoom = st0.groups.find((x) => x.id === gid).rooms[0];
  await action("setEveryonePermissions", { groupId: gid, permissions: [...base.filter((x) => x !== "sendMessages"), "administrator"], token: owner.token });
  const st1 = await action("getState", { token: owner.token });
  const after = st1.groups.find((x) => x.id === gid).everyonePermissions;
  check("@everyone sem sendMessages e sem administrator", !after.includes("sendMessages") && !after.includes("administrator"));
  const deniedSend = await action("sendMessage", { groupId: gid, roomId: mainRoom.id, text: "sem permissao base", token: mod.token }, true);
  check("membro bloqueado sem sendMessages na base", deniedSend.failed, JSON.stringify(deniedSend.data).slice(0, 160));
  await action("setEveryonePermissions", { groupId: gid, permissions: base, token: owner.token });
  await action("sendMessage", { groupId: gid, roomId: mainRoom.id, text: "base restaurada", token: mod.token });
  check("@everyone restaurado libera envio", true);
}

// Tempo real: membro conectado recebe GUILD_ROLE_CREATE/UPDATE e
// GUILD_MEMBER_UPDATE sem polling.
{
  const gw = await new Promise((resolve, reject) => {
    const ws = new WebSocket(`${BASE.replace(/^http/, "ws")}/gateway`);
    const events = [];
    const timer = setTimeout(() => reject(new Error("gateway timeout")), 10000);
    ws.onmessage = (msg) => {
      const p = JSON.parse(String(msg.data));
      if (p.op === 10) { ws.send(JSON.stringify({ op: 2, d: { token: member.token } })); return; }
      if (p.op === 0) { events.push(p); if (p.t === "READY") { clearTimeout(timer); resolve({ ws, events }); } }
    };
    ws.onerror = (e) => reject(new Error(`gateway erro: ${e.message ?? e}`));
  });
  const rt = await action("createRole", { groupId: gid, name: "TempoReal", color: "#123abc", token: owner.token });
  await action("assignRole", { groupId: gid, memberId: memberMemberId, roleId: rt.roleId, assign: true, token: owner.token });
  await new Promise((r) => setTimeout(r, 600));
  check("gateway GUILD_ROLE_CREATE em tempo real", gw.events.some((e) => e.t === "GUILD_ROLE_CREATE"));
  check("gateway GUILD_MEMBER_UPDATE em tempo real", gw.events.some((e) => e.t === "GUILD_MEMBER_UPDATE"));
  gw.ws.close();
}

// P0 auditoria dev sr: renomear p/ Admin, conceder o que não tem,
// onboarding com Admin, inbox/gateway de canal privado, dono sem
// perder Admin, reorder após apagar.
{
  const rename = await action("updateRole", { groupId: gid, roleId: r2.roleId, name: "Admin", token: owner.token }, true);
  check("renomear cargo para Admin bloqueado", rename.failed);
  const grant = await action("createRole", { groupId: gid, name: "Escalada", color: "#111111", permissions: { banMembers: true, manageRoles: true }, token: mod.token }, true);
  check("conceder permissão que não tem bloqueado", grant.failed, JSON.stringify(grant.data).slice(0, 160));
  const stO = await action("getState", { token: owner.token });
  const gO = stO.groups.find((x) => x.id === gid);
  const adminRole = gO.roles.find((r) => r.name === "Admin");
  const mainRoom = gO.rooms[0];
  const onb = await action("setOnboarding", {
    groupId: gid, enabled: true, defaultChannels: [mainRoom.id],
    questions: [{ question: "Quer admin?", required: false, allowMultiple: false, askBeforeJoin: false,
      answers: [{ label: "Sim", emoji: "", channelIds: [], roleIds: [adminRole.id] }] }],
    token: owner.token,
  }, true);
  check("onboarding concedendo Admin bloqueado", onb.failed, JSON.stringify(onb.data).slice(0, 160));
  // dono não perde Admin
  const ownerMemberId = gO.members.find((m) => m.isSelf).id;
  const strip = await action("assignRole", { groupId: gid, memberId: ownerMemberId, roleId: adminRole.id, assign: false, token: owner.token }, true);
  check("dono não perde o Admin", strip.failed);
  // inbox não vaza canal privado
  await action("sendMessage", { groupId: gid, roomId: privId, text: "segredo inbox @Mod", token: owner.token });
  const inbox = await action("listInbox", { token: mod.token });
  check("inbox sem menção de canal privado", !inbox.mentions.some((m) => m.roomId === privId));
  check("inbox sem não-lida de canal privado", !inbox.unread.some((u) => u.roomId === privId));
  // gateway: membro sem acesso não recebe MESSAGE_CREATE do privado
  const gw = await new Promise((resolve, reject) => {
    const ws = new WebSocket(`${BASE.replace(/^http/, "ws")}/gateway`);
    const events = [];
    const timer = setTimeout(() => reject(new Error("gateway timeout")), 10000);
    ws.onmessage = (msg) => {
      const p = JSON.parse(String(msg.data));
      if (p.op === 10) { ws.send(JSON.stringify({ op: 2, d: { token: mod.token } })); return; }
      if (p.op === 0) { events.push(p); if (p.t === "READY") { clearTimeout(timer); resolve({ ws, events }); } }
    };
    ws.onerror = (e) => reject(new Error(`gateway erro: ${e.message ?? e}`));
  });
  await action("sendMessage", { groupId: gid, roomId: privId, text: "segredo gateway", token: owner.token });
  await action("sendMessage", { groupId: gid, roomId: mainRoom.id, text: "publico gateway", token: owner.token });
  await new Promise((r) => setTimeout(r, 700));
  const texts = gw.events.filter((e) => e.t === "MESSAGE_CREATE").map((e) => e.d?.text);
  check("gateway não vaza canal privado", !texts.includes("segredo gateway"), JSON.stringify(texts));
  check("gateway entrega canal público", texts.includes("publico gateway"), JSON.stringify(texts));
  gw.ws.close();
  // reorder após apagar cargo (buraco de posição)
  const tmp = await action("createRole", { groupId: gid, name: "Temporario", color: "#222222", token: owner.token });
  await action("deleteRole", { groupId: gid, roleId: tmp.roleId, token: owner.token });
  const stR = await action("getState", { token: owner.token });
  const ids = stR.groups.find((x) => x.id === gid).roles.sort((a, b) => a.position - b.position).map((r) => r.id);
  const re = await action("reorderRoles", { groupId: gid, roleIds: ids, token: owner.token }, true);
  check("reordenar após apagar cargo", !re.failed, JSON.stringify(re.data).slice(0, 160));
}

console.log(failures === 0 ? "ROLES OK" : `ROLES FALHOU (${failures})`);
process.exit(failures === 0 ? 0 : 1);
