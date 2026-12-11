// REST API v1 da Plataforma de Desenvolvedores do FinFo (Fase 2).
//
// Rotas versionadas sob /api/v1, com autenticação Bearer (tokens OAuth2
// de usuário da Fase 1 e tokens de bot) e erros em JSON no estilo do
// Discord: { code, message } com o status HTTP correspondente
// (400 validação, 401 token inválido/expirado, 403 sem scope ou sem
// acesso, 404 não encontrado, 429 rate limit).
//
// Segurança: a associação (membership) é o limite — um token de usuário
// só vê os grupos em que a conta tem linha de membro; um token de bot
// só vê/age nos grupos em que o bot foi instalado (bot_memberships).
// Grupo/sala/mensagem fora do alcance do token responde 404, sem
// revelar se existe ("Grupo não encontrado." / "Sala não encontrada.").
//
// Scopes: os endpoints pedem os scopes da Fase 1 (groups.read,
// members.read, messages.read, messages.write). O token de bot guarda
// só o scope `bot` no banco; para os endpoints, `bot` vale como os
// scopes de dados dentro dos grupos em que o bot está instalado
// (groups.read, messages.read, messages.write, members.read) — um bot
// não cria grupos nem salas e nunca é admin (ver BOT_DATA_SCOPES).
// Tokens de aplicação (client credentials, sem usuário) valem como
// identidade da aplicação: veem só /users/@me (a própria aplicação) e
// nenhuma lista de grupos.
//
// Rate limiting: balde em memória por token, 120 requisições/minuto
// (ver RATE_LIMIT_MAX). Passou do limite: 429 + header Retry-After.
//
// Mensagens: escritas na mesma tabela `messages` que o chat normal
// usa (mesmo caminho de inserção do sendMessage), então aparecem no
// chat do FinFo e são despachadas no gateway da Fase 3 como
// MESSAGE_CREATE (ver dev-gateway.ts).
// authorId é o id da conta (usuário) ou NULL (bot); senderId é a linha
// de membro que enviou. Bots não possuem powers: os códigos no texto
// ficam como texto puro (usedPowers vazio).
import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { db } from "./db";
import * as schema from "./schema";
import { POWERS_CATALOG } from "./powers";
import { broadcastPresence, broadcastToGroup, gatewayMessagePayload, getGatewayUrl } from "./dev-gateway";
import { getPresence, parsePresenceInput, presencesForUserIds, setPresence } from "./dev-presence";
import {
  appAdminUserId,
  botMemberId,
  groupCreatorId,
  isBotMemberId,
  isGroupAdmin,
  parseScopes,
  randomHex,
  validateOAuthToken,
  type DevScope,
  type ValidOAuthToken,
} from "./dev-platform";
import { effectiveOwnedMagics, inviteCode, resolveUsedPowers, validChatImage, validateGroupIcon } from "./actions";

type UserRow = typeof schema.users.$inferSelect;
type GroupRow = typeof schema.groups.$inferSelect;
type MemberRow = typeof schema.members.$inferSelect;
type RoomRow = typeof schema.rooms.$inferSelect;
type MessageRow = typeof schema.messages.$inferSelect;

// O scope `bot` vale como estes scopes de dados, só dentro dos grupos
// em que o bot está instalado (ver o comentário no topo do arquivo).
const BOT_DATA_SCOPES: DevScope[] = ["groups.read", "messages.read", "messages.write", "members.read"];

// ---------------------------------------------------------------------------
// Rate limiting (em memória, por token)
// ---------------------------------------------------------------------------
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 120;
const rateBuckets = new Map<string, number[]>();

function checkRateLimit(key: string): { allowed: boolean; retryAfter: number } {
  const now = Date.now();
  const hits = (rateBuckets.get(key) ?? []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (hits.length >= RATE_LIMIT_MAX) {
    const retryAfter = Math.max(1, Math.ceil((hits[0]! + RATE_LIMIT_WINDOW_MS - now) / 1000));
    rateBuckets.set(key, hits);
    return { allowed: false, retryAfter };
  }
  hits.push(now);
  rateBuckets.set(key, hits);
  return { allowed: true, retryAfter: 0 };
}

// ---------------------------------------------------------------------------
// Erros e respostas
// ---------------------------------------------------------------------------
class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function apiJson(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...extraHeaders },
  });
}

function apiError(status: number, message: string): Response {
  return apiJson({ code: status, message }, status);
}

// ---------------------------------------------------------------------------
// Autenticação: Bearer -> identidade (usuário, bot ou aplicação)
// ---------------------------------------------------------------------------
type Identity =
  | { kind: "user"; valid: ValidOAuthToken; user: UserRow; scopes: Set<DevScope> }
  | { kind: "bot"; valid: ValidOAuthToken; scopes: Set<DevScope> }
  | { kind: "app"; valid: ValidOAuthToken; scopes: Set<DevScope> };

async function authenticate(req: Request): Promise<Identity> {
  const authHeader = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/.exec(authHeader);
  if (!match?.[1]) throw new ApiError(401, "Envie Authorization: Bearer <access_token>.");
  const valid = await validateOAuthToken(match[1].trim());
  if (!valid) throw new ApiError(401, "Token inválido ou expirado.");
  if (valid.token.kind === "bot") {
    return { kind: "bot", valid, scopes: new Set<DevScope>(["bot", ...BOT_DATA_SCOPES]) };
  }
  if (valid.user) {
    return { kind: "user", valid, user: valid.user, scopes: new Set(parseScopes(valid.token.scopes)) };
  }
  // Token de aplicação (client credentials): sem usuário, sem grupos.
  return { kind: "app", valid, scopes: new Set(parseScopes(valid.token.scopes)) };
}

function requireScope(ident: Identity, scope: DevScope): void {
  if (!ident.scopes.has(scope)) {
    throw new ApiError(403, `Este token não tem o scope ${scope}.`);
  }
}

/** Id público da identidade (para /users/@me e comparações de "eu"). */
function identityId(ident: Identity): string {
  if (ident.kind === "user") return ident.user.id;
  if (ident.kind === "bot") return botMemberId(ident.valid.app.id);
  return `app-${ident.valid.app.id}`;
}

// ---------------------------------------------------------------------------
// Membership: o portão de tudo. Fora do alcance -> 404, sem revelar
// se o grupo/sala existe.
// ---------------------------------------------------------------------------
async function groupForIdentity(ident: Identity, groupId: string): Promise<GroupRow> {
  const group = (await db.select().from(schema.groups).where(eq(schema.groups.id, groupId)))[0];
  if (!group) throw new ApiError(404, "Grupo não encontrado.");
  if (ident.kind === "user") {
    const row = (
      await db
        .select()
        .from(schema.members)
        .where(and(eq(schema.members.groupId, groupId), eq(schema.members.userId, ident.user.id)))
    )[0];
    if (!row) throw new ApiError(404, "Grupo não encontrado.");
    return group;
  }
  if (ident.kind === "bot") {
    const row = (
      await db
        .select()
        .from(schema.botMemberships)
        .where(and(eq(schema.botMemberships.appId, ident.valid.app.id), eq(schema.botMemberships.groupId, groupId)))
    )[0];
    if (!row) throw new ApiError(404, "Grupo não encontrado.");
    return group;
  }
  throw new ApiError(404, "Grupo não encontrado.");
}

/** A linha de membro da identidade num grupo (o portão já passou). */
async function memberRowForIdentity(ident: Identity, groupId: string): Promise<MemberRow> {
  if (ident.kind === "user") {
    const row = (
      await db
        .select()
        .from(schema.members)
        .where(and(eq(schema.members.groupId, groupId), eq(schema.members.userId, ident.user.id)))
    )[0];
    if (!row) throw new ApiError(404, "Grupo não encontrado.");
    return row;
  }
  if (ident.kind === "bot") {
    const memberId = botMemberId(ident.valid.app.id);
    const row = (
      await db
        .select()
        .from(schema.members)
        .where(and(eq(schema.members.groupId, groupId), eq(schema.members.id, memberId)))
    )[0];
    if (!row) throw new ApiError(404, "Grupo não encontrado.");
    return row;
  }
  throw new ApiError(404, "Grupo não encontrado.");
}

async function roomForIdentity(ident: Identity, roomId: string): Promise<{ room: RoomRow; group: GroupRow }> {
  const room = (await db.select().from(schema.rooms).where(eq(schema.rooms.id, roomId)))[0];
  if (!room) throw new ApiError(404, "Sala não encontrada.");
  const group = await groupForIdentity(ident, room.groupId);
  return { room, group };
}

// ---------------------------------------------------------------------------
// Formas públicas
// ---------------------------------------------------------------------------
function publicGroup(g: GroupRow): { id: string; name: string; icon: string; isSupreme: boolean } {
  return { id: g.id, name: g.name, icon: g.icon, isSupreme: g.isSupreme === 1 };
}

// Nome sem o sufixo de cargo ("Nome (Fundador)" -> "Nome", 1.0.14).
// Espelho local do stripRoleSuffix de actions.ts: o sufixo continua no
// banco nas linhas legadas, mas nunca aparece na interface nem em
// mensagens novas (1.0.16, correção do print do Allef).
function stripRoleSuffix(name: string): string {
  const idx = name.indexOf(" (");
  return (idx >= 0 ? name.slice(0, idx) : name).trim();
}

function publicMessage(m: MessageRow): {
  id: number;
  senderId: string;
  senderName: string;
  pawn: string;
  text: string;
  image: string | null;
  edited: boolean;
  createdAt: string;
  usedPowers: string[];
} {
  let usedPowers: string[] = [];
  try {
    const parsed: unknown = JSON.parse(m.usedPowers ?? "[]");
    if (Array.isArray(parsed)) usedPowers = parsed.filter((x): x is string => typeof x === "string");
  } catch {
    usedPowers = [];
  }
  return {
    id: m.id,
    senderId: m.senderId,
    senderName: stripRoleSuffix(m.senderName),
    pawn: m.pawn,
    text: m.text,
    image: m.image ?? null,
    edited: m.edited === 1,
    createdAt: new Date(m.createdAt).toISOString(),
    usedPowers,
  };
}

async function readJsonBody(req: Request): Promise<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = await req.json();
  } catch {
    throw new ApiError(400, "Corpo da requisição inválido (esperado JSON).");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ApiError(400, "Corpo da requisição inválido (esperado um objeto JSON).");
  }
  return parsed as Record<string, unknown>;
}

function validName(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length < 1 || value.trim().length > 60) {
    throw new ApiError(400, `${field} precisa ter de 1 a 60 caracteres.`);
  }
  return value.trim();
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------
async function handleGetMe(ident: Identity): Promise<Response> {
  if (ident.kind === "user") {
    return apiJson({ id: ident.user.id, username: ident.user.username, displayName: ident.user.displayName });
  }
  if (ident.kind === "bot") {
    const app = ident.valid.app;
    return apiJson({ id: botMemberId(app.id), username: app.name, displayName: app.name, bot: true });
  }
  const app = ident.valid.app;
  return apiJson({ id: `app-${app.id}`, username: app.name, displayName: app.name, bot: false });
}

async function handleGetUser(ident: Identity, targetId: string): Promise<Response> {
  if (targetId === identityId(ident)) return await handleGetMe(ident);
  const target = (await db.select().from(schema.users).where(eq(schema.users.id, targetId)))[0];
  if (!target) throw new ApiError(404, "Usuário não encontrado.");
  // Só quem compartilha pelo menos um grupo com o alvo pode vê-lo.
  let sharesGroup = false;
  if (ident.kind === "user") {
    const mine = await db
      .select({ groupId: schema.members.groupId })
      .from(schema.members)
      .where(eq(schema.members.userId, ident.user.id));
    const mineIds = new Set(mine.map((m) => m.groupId));
    if (mineIds.size > 0) {
      const theirs = await db
        .select({ groupId: schema.members.groupId })
        .from(schema.members)
        .where(and(eq(schema.members.userId, target.id), inArray(schema.members.groupId, [...mineIds])));
      sharesGroup = theirs.length > 0;
    }
  } else if (ident.kind === "bot") {
    const botGroups = await db
      .select({ groupId: schema.botMemberships.groupId })
      .from(schema.botMemberships)
      .where(eq(schema.botMemberships.appId, ident.valid.app.id));
    const botGroupIds = botGroups.map((g) => g.groupId);
    if (botGroupIds.length > 0) {
      const theirs = await db
        .select({ groupId: schema.members.groupId })
        .from(schema.members)
        .where(and(eq(schema.members.userId, target.id), inArray(schema.members.groupId, botGroupIds)));
      sharesGroup = theirs.length > 0;
    }
  }
  if (!sharesGroup) throw new ApiError(404, "Usuário não encontrado.");
  return apiJson({ id: target.id, username: target.username, displayName: target.displayName });
}

async function handleListGroups(ident: Identity): Promise<Response> {
  requireScope(ident, "groups.read");
  let groupIds: string[] = [];
  if (ident.kind === "user") {
    const rows = await db
      .select({ groupId: schema.members.groupId })
      .from(schema.members)
      .where(eq(schema.members.userId, ident.user.id));
    groupIds = rows.map((r) => r.groupId);
  } else if (ident.kind === "bot") {
    const rows = await db
      .select({ groupId: schema.botMemberships.groupId })
      .from(schema.botMemberships)
      .where(eq(schema.botMemberships.appId, ident.valid.app.id));
    groupIds = rows.map((r) => r.groupId);
  }
  if (groupIds.length === 0) return apiJson([]);
  const groups = await db
    .select()
    .from(schema.groups)
    .where(inArray(schema.groups.id, groupIds))
    .orderBy(asc(schema.groups.sort), asc(schema.groups.createdAt));
  return apiJson(groups.map(publicGroup));
}

async function handleCreateGroup(ident: Identity, req: Request): Promise<Response> {
  requireScope(ident, "groups.read");
  if (ident.kind === "bot") throw new ApiError(403, "Bots não podem criar grupos.");
  if (ident.kind === "app") throw new ApiError(403, "Tokens de aplicação não podem criar grupos.");
  const body = await readJsonBody(req);
  const name = validName(body.name, "name");
  // Ícone (1.0.9): emoji curto ou imagem (GIF incluso), como no createGroup.
  const icon = typeof body.icon === "string" && body.icon.length >= 1 ? body.icon : "🛡️";
  if (body.icon !== undefined) {
    if (typeof body.icon !== "string" || body.icon.length < 1 || body.icon.length > 450000) {
      throw new ApiError(400, "icon precisa ter de 1 a 450000 caracteres.");
    }
    const iconErr = validateGroupIcon(body.icon);
    if (iconErr) throw new ApiError(400, iconErr);
  }
  // Mesmo esqueleto do createGroup (tier standard): sem custo em Coins,
  // o criador vira fundador (cargo Admin + VIP) e ganha a Sala Principal.
  const stamp = Date.now();
  const groupId = `grp-${stamp}`;
  const roomId = `room-${stamp}`;
  const code = inviteCode();
  const sortRows = await db.select().from(schema.groups);
  await db.insert(schema.groups).values({
    id: groupId,
    name,
    icon,
    unlocked: 1,
    inviteCode: code,
    isSupreme: 0,
    sort: sortRows.length,
    createdAt: stamp,
    createdBy: ident.user.id,
  });
  await db.insert(schema.roles).values([
    { id: `tag-admin-${stamp}`, groupId, name: "Admin", color: "#f43f5e", position: 0, hoist: 1, permissions: '{"createInvite":true,"manageRoles":true,"manageChannels":true,"kick":true,"moveMembers":true,"manageGroup":true,"editTags":true}' },
    { id: `tag-vip-${stamp}`, groupId, name: "VIP", color: "#f59e0b", position: 1, hoist: 0, permissions: "{}" },
  ]);
  const founderId = `mem-${ident.user.id}`;
  // 1.0.16 (correção do print): sem o sufixo — igual ao createGroup de
  // actions.ts (1.0.14). O selo de fundador vive no cartão de perfil.
  const founderName = ident.user.displayName;
  await db.insert(schema.members).values({
    groupId,
    id: founderId,
    name: founderName,
    pawn: "👑",
    magic: null,
    isSelf: 1,
    sort: 0,
    userId: ident.user.id,
  });
  await db.insert(schema.memberRoles).values([
    { groupId, memberId: founderId, roleId: `tag-admin-${stamp}` },
    { groupId, memberId: founderId, roleId: `tag-vip-${stamp}` },
  ]);
  await db.insert(schema.groupInvites).values({
    id: `inv-${groupId}`,
    groupId,
    code,
    createdBy: ident.user.id,
    createdAt: stamp,
    expiresAt: null,
    maxUses: null,
    uses: 0,
    temporary: 0,
    canCreateBy: "admin",
  });
  await db.insert(schema.rooms).values({ id: roomId, groupId, name: "Sala Principal", restricted: 0, sort: 0 });
  await db.insert(schema.messages).values({
    roomId,
    senderId: "me",
    senderName: "Sistema FinFo",
    pawn: "✨",
    magic: "neon",
    text: `Grupo privado "${name}" criado! Convite exclusivo: ${code}`,
    createdAt: stamp,
  });
  return apiJson({ id: groupId, name, icon, inviteCode: code, isSupreme: false }, 201);
}

async function handleGetGroup(ident: Identity, groupId: string): Promise<Response> {
  requireScope(ident, "groups.read");
  const group = await groupForIdentity(ident, groupId);
  const memberRows = await db
    .select({ id: schema.members.id, userId: schema.members.userId })
    .from(schema.members)
    .where(eq(schema.members.groupId, group.id));
  // Admin invisível (1.0.9): a linha dele não conta nos grupos que ele
  // não criou.
  const adminId = await appAdminUserId();
  const creator = adminId ? await groupCreatorId(group.id) : null;
  const memberCount = memberRows.filter((m) => !(adminId && creator !== adminId && m.userId === adminId)).length;
  return apiJson({ ...publicGroup(group), inviteCode: group.inviteCode, memberCount });
}

async function handleListMembers(ident: Identity, groupId: string): Promise<Response> {
  requireScope(ident, "members.read");
  const group = await groupForIdentity(ident, groupId);
  const allRows = await db
    .select()
    .from(schema.members)
    .where(eq(schema.members.groupId, group.id))
    .orderBy(asc(schema.members.sort));
  // Admin invisível (1.0.9): fora da lista nos grupos que não criou.
  const adminId = await appAdminUserId();
  const creator = adminId ? await groupCreatorId(group.id) : null;
  const rows = allRows.filter((m) => !(adminId && creator !== adminId && m.userId === adminId));
  // Rich Presence (Fase 4, em memória): linhas de bot (userId null)
  // nunca têm presença na v1.
  const presences = presencesForUserIds(rows.map((m) => m.userId).filter((u): u is string => u !== null));
  return apiJson(
    rows.map((m) => ({
      id: m.id,
      name: m.name,
      pawn: m.pawn,
      isBot: isBotMemberId(m.id),
      userId: m.userId ?? null,
      presence: m.userId ? (presences.get(m.userId) ?? null) : null,
    })),
  );
}

async function handleListRooms(ident: Identity, groupId: string): Promise<Response> {
  requireScope(ident, "groups.read");
  const group = await groupForIdentity(ident, groupId);
  const rows = await db
    .select()
    .from(schema.rooms)
    .where(eq(schema.rooms.groupId, group.id))
    .orderBy(asc(schema.rooms.sort));
  return apiJson(rows.map((r) => ({ id: r.id, name: r.name, restricted: r.restricted === 1 })));
}

async function handleCreateRoom(ident: Identity, groupId: string, req: Request): Promise<Response> {
  requireScope(ident, "groups.read");
  if (ident.kind === "bot") throw new ApiError(403, "Bots não podem criar salas.");
  if (ident.kind === "app") throw new ApiError(403, "Tokens de aplicação não podem criar salas.");
  const group = await groupForIdentity(ident, groupId);
  if (!(await isGroupAdmin(ident.user.id, group.id))) {
    throw new ApiError(403, "Só um admin do grupo pode criar salas.");
  }
  const body = await readJsonBody(req);
  const name = validName(body.name, "name");
  const roomId = `room-${Date.now()}-${randomHex(4)}`;
  const existing = await db.select().from(schema.rooms).where(eq(schema.rooms.groupId, group.id));
  await db.insert(schema.rooms).values({ id: roomId, groupId: group.id, name, restricted: 0, sort: existing.length });
  await db.insert(schema.messages).values({
    roomId,
    senderId: "me",
    senderName: "Sistema FinFo",
    pawn: "✨",
    magic: "neon",
    text: `Sala "${name}" criada com chat de texto e voz vinculados.`,
    createdAt: Date.now(),
  });
  return apiJson({ id: roomId, groupId: group.id, name, restricted: false }, 201);
}

async function handleListMessages(ident: Identity, roomId: string, url: URL): Promise<Response> {
  requireScope(ident, "messages.read");
  const { room } = await roomForIdentity(ident, roomId);
  const rawLimit = url.searchParams.get("limit");
  let limit = 50;
  if (rawLimit !== null) {
    if (!/^\d+$/.test(rawLimit)) throw new ApiError(400, "limit precisa ser um número inteiro.");
    limit = Number(rawLimit);
    if (limit < 1 || limit > 200) throw new ApiError(400, "limit precisa estar entre 1 e 200.");
  }
  // As `limit` mais recentes, em ordem cronológica (id crescente).
  // Resposta efêmera (Fase 3): só quem invocou o comando vê a mensagem
  // (ephemeral_to = id da conta); bots e os outros membros não a recebem.
  const ephemeralFilter =
    ident.kind === "user"
      ? or(isNull(schema.messages.ephemeralTo), eq(schema.messages.ephemeralTo, ident.user.id))
      : isNull(schema.messages.ephemeralTo);
  const rows = await db
    .select()
    .from(schema.messages)
    .where(and(eq(schema.messages.roomId, room.id), ephemeralFilter))
    .orderBy(desc(schema.messages.id))
    .limit(limit);
  rows.reverse();
  return apiJson(rows.map(publicMessage));
}

async function handleSendMessage(ident: Identity, roomId: string, req: Request): Promise<Response> {
  requireScope(ident, "messages.write");
  const { room, group } = await roomForIdentity(ident, roomId);
  const sender = await memberRowForIdentity(ident, room.groupId);
  const body = await readJsonBody(req);
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (typeof body.text !== "undefined" && typeof body.text !== "string") {
    throw new ApiError(400, "text precisa ser uma string.");
  }
  if (text.length > 2000) throw new ApiError(400, "text precisa ter no máximo 2000 caracteres.");
  const image = typeof body.image === "string" ? body.image : null;
  if (body.image !== undefined && body.image !== null && typeof body.image !== "string") {
    throw new ApiError(400, "image precisa ser uma data URL.");
  }
  if (image !== null && !validChatImage(image)) {
    throw new ApiError(400, "Imagem inválida: envie um print em PNG, JPEG, GIF ou WebP com no máximo 2 MB.");
  }
  if (!text && !image) throw new ApiError(400, "Escreva uma mensagem ou anexe um print.");
  // Sala restrita: mesma regra do chat normal — sem o cargo exigido, não
  // fala (bots não têm cargos, então também não falam nessas salas).
  if (room.restricted === 1) {
    const allowed = await db.select().from(schema.roomTags).where(eq(schema.roomTags.roomId, room.id));
    if (allowed.length > 0) {
      const mine = await db
        .select()
        .from(schema.memberRoles)
        .where(and(eq(schema.memberRoles.groupId, group.id), eq(schema.memberRoles.memberId, sender.id)));
      const allowedIds = new Set(allowed.map((t) => t.tagId));
      if (!mine.some((mt) => allowedIds.has(mt.roleId))) {
        throw new ApiError(403, "Você não possui o cargo necessário para falar nesta sala.");
      }
    }
  }
  // Powers: só valem os que o remetente possui (em Grupo Supremo, todos).
  // Bots não possuem powers: os códigos ficam como texto puro.
  let usedPowers: string[] = [];
  let magic: string | null = null;
  let nickCode: string | null = null;
  let authorId: string | null = null;
  if (ident.kind === "user") {
    authorId = ident.user.id;
    const usableOwned = group.isSupreme === 1
      ? new Set(POWERS_CATALOG.map((p) => p.id))
      : await effectiveOwnedMagics(ident.user.id);
    usedPowers = resolveUsedPowers(text, usableOwned);
    const profRow = (await db.select().from(schema.profile).limit(1))[0];
    magic = profRow && (profRow.lifetimeActive === 1 || group.isSupreme === 1) ? profRow.equippedMagic : null;
    // Cor/glow do nome POR USUÁRIO (migração 0035): o código da linha
    // users de quem envia — nunca mais o da linha global profile.
    const authorRow = (await db.select().from(schema.users).where(eq(schema.users.id, ident.user.id)))[0];
    nickCode = authorRow?.nickCode ?? null;
  }
  const now = Date.now();
  const inserted = await db
    .insert(schema.messages)
    .values({
      roomId: room.id,
      senderId: sender.id,
      senderName: stripRoleSuffix(sender.name),
      pawn: sender.pawn,
      magic,
      text,
      image,
      authorId,
      edited: 0,
      replyTo: null,
      usedPowers: JSON.stringify(usedPowers),
      nickCode,
      createdAt: now,
    })
    .returning({ id: schema.messages.id });
  const row = inserted[0];
  if (!row) throw new ApiError(500, "Falha ao salvar a mensagem.");
  const saved = (await db.select().from(schema.messages).where(eq(schema.messages.id, row.id)))[0];
  if (!saved) throw new ApiError(500, "Falha ao salvar a mensagem.");
  // Gateway (Fase 3): a mensagem chega em tempo real a quem está
  // conectado no grupo.
  broadcastToGroup(group.id, "MESSAGE_CREATE", gatewayMessagePayload(saved, group.id));
  return apiJson(publicMessage(saved), 201);
}

async function handleDeleteMessage(ident: Identity, roomId: string, messageIdRaw: string): Promise<Response> {
  requireScope(ident, "messages.write");
  if (!/^\d+$/.test(messageIdRaw)) throw new ApiError(400, "messageId precisa ser um número inteiro.");
  const messageId = Number(messageIdRaw);
  const { room } = await roomForIdentity(ident, roomId);
  const msg = (await db.select().from(schema.messages).where(eq(schema.messages.id, messageId)))[0];
  if (!msg || msg.roomId !== room.id) throw new ApiError(404, "Mensagem não encontrada.");
  if (ident.kind === "bot") {
    // Um bot só apaga as próprias mensagens, nunca as dos outros.
    if (msg.senderId !== botMemberId(ident.valid.app.id)) {
      throw new ApiError(403, "Bots só podem apagar as próprias mensagens.");
    }
  } else if (ident.kind === "user") {
    const isAuthor = msg.authorId !== null && msg.authorId === ident.user.id;
    const isAdmin = await isGroupAdmin(ident.user.id, room.groupId);
    if (!isAuthor && !isAdmin) {
      throw new ApiError(403, "Só quem escreveu a mensagem ou um admin do grupo pode apagá-la.");
    }
  } else {
    throw new ApiError(403, "Tokens de aplicação não podem apagar mensagens.");
  }
  await db.delete(schema.messages).where(eq(schema.messages.id, messageId));
  broadcastToGroup(room.groupId, "MESSAGE_DELETE", { id: messageId, room_id: room.id, group_id: room.groupId });
  return apiJson({ ok: true });
}

// ---------------------------------------------------------------------------
// Rich Presence (Fase 4): POST/GET/DELETE /api/v1/users/@me/presence e
// GET /api/v1/groups/:id/presence.
//
// A presença é estado em memória (ver dev-presence.ts): um restart do
// servidor limpa tudo. Só token de usuário define a própria presença
// (bots não têm presença na v1); qualquer mudança despacha
// PRESENCE_UPDATE no gateway para cada grupo do usuário, e a presença
// aparece na lista de membros (GET /api/v1/groups/:id/members e no
// getState do cliente).
// ---------------------------------------------------------------------------

/** Grupos de uma conta de usuário, para despachar PRESENCE_UPDATE. */
async function groupIdsForUser(userId: string): Promise<string[]> {
  const rows = await db
    .select({ groupId: schema.members.groupId })
    .from(schema.members)
    .where(eq(schema.members.userId, userId));
  const ids = rows.map((r) => r.groupId);
  // Admin invisível (1.0.9): a presença dele NÃO é anunciada nos grupos
  // que ele não criou.
  const adminId = await appAdminUserId();
  if (adminId === userId) {
    const visible: string[] = [];
    for (const groupId of ids) {
      if ((await groupCreatorId(groupId)) === userId) visible.push(groupId);
    }
    return visible;
  }
  return ids;
}

async function broadcastMyPresence(userId: string, presence: { name: string; details: string; state: string } | null): Promise<void> {
  for (const groupId of await groupIdsForUser(userId)) {
    broadcastPresence(groupId, userId, presence);
  }
}

function requireUserIdentity(ident: Identity): asserts ident is Extract<Identity, { kind: "user" }> {
  if (ident.kind !== "user") {
    throw new ApiError(403, "Só um token de usuário define presença.");
  }
}

async function handleGetMyPresence(ident: Identity): Promise<Response> {
  requireUserIdentity(ident);
  return apiJson({ presence: getPresence(ident.user.id) });
}

async function handleSetMyPresence(ident: Identity, req: Request): Promise<Response> {
  requireUserIdentity(ident);
  // Corpo vazio (sem JSON) também limpa a presença — é o "clear" da v1.
  let body: unknown = {};
  const text = await req.text();
  if (text.trim()) {
    try {
      body = JSON.parse(text);
    } catch {
      throw new ApiError(400, "Corpo da requisição inválido (esperado JSON).");
    }
  }
  const parsed = parsePresenceInput(body);
  if (parsed.kind === "error") throw new ApiError(400, parsed.message);
  const presence = parsed.kind === "set" ? parsed.presence : null;
  setPresence(ident.user.id, presence);
  await broadcastMyPresence(ident.user.id, presence);
  return apiJson({ presence });
}

async function handleClearMyPresence(ident: Identity): Promise<Response> {
  requireUserIdentity(ident);
  setPresence(ident.user.id, null);
  await broadcastMyPresence(ident.user.id, null);
  return apiJson({ presence: null });
}

async function handleListGroupPresence(ident: Identity, groupId: string): Promise<Response> {
  requireScope(ident, "members.read");
  const group = await groupForIdentity(ident, groupId);
  const allRows = await db
    .select()
    .from(schema.members)
    .where(eq(schema.members.groupId, group.id))
    .orderBy(asc(schema.members.sort));
  // Admin invisível (1.0.9): sem presença nos grupos que não criou.
  const adminId = await appAdminUserId();
  const creator = adminId ? await groupCreatorId(group.id) : null;
  const rows = allRows.filter((m) => !(adminId && creator !== adminId && m.userId === adminId));
  const presences = presencesForUserIds(rows.map((m) => m.userId).filter((u): u is string => u !== null));
  const out: { user_id: string; member_id: string; presence: { name: string; details: string; state: string } }[] = [];
  for (const m of rows) {
    if (!m.userId) continue;
    const p = presences.get(m.userId);
    if (p) out.push({ user_id: m.userId, member_id: m.id, presence: p });
  }
  return apiJson(out);
}

// ---------------------------------------------------------------------------
// Callback de interação (Fase 3): POST /api/v1/interactions/:id/callback
//
// O bot responde a um comando com type 4 (responde agora) ou type 5
// (adiei, respondo depois). Autenticação: o token do BOT da mesma
// aplicação (Bearer) — o token da interação, que viaja no evento
// INTERACTION_CREATE do gateway, NÃO é a credencial do callback
// (ele é só o identificador de continuação da interação).
// Exatamente uma resposta por interação: o segundo type 4 é 400.
// Expirada (15 min): 410.
// type 4 com flags 64 (efêmero): a mensagem é gravada com
// ephemeral_to = quem invocou — só ele a vê (listMessages, API v1 e
// gateway filtram para os outros).
// ---------------------------------------------------------------------------
const INTERACTION_CALLBACK_TYPES = new Set([4, 5]);

async function handleInteractionCallback(ident: Identity, interactionId: string, req: Request): Promise<Response> {
  if (ident.kind !== "bot") {
    throw new ApiError(403, "Só o bot da aplicação responde a interações.");
  }
  const interaction = (
    await db.select().from(schema.devInteractions).where(eq(schema.devInteractions.id, interactionId))
  )[0];
  if (!interaction) throw new ApiError(404, "Interação não encontrada.");
  // A posse é checada antes do estado/expiração: um bot alheio recebe
  // 403 mesmo que a interação já tenha sido respondida ou expirado.
  if (interaction.appId !== ident.valid.app.id) {
    throw new ApiError(403, "Esta interação pertence a outra aplicação.");
  }
  const body = await readJsonBody(req);
  const type = body.type;
  if (typeof type !== "number" || !INTERACTION_CALLBACK_TYPES.has(type)) {
    throw new ApiError(400, "type precisa ser 4 (responder) ou 5 (adiar).");
  }
  if (interaction.expiresAt < Date.now()) {
    throw new ApiError(410, "Interação expirada: o comando foi invocado há mais de 15 minutos.");
  }
  if (type === 5) {
    if (interaction.status !== "pending") {
      throw new ApiError(400, "Esta interação já foi adiada ou respondida.");
    }
    await db
      .update(schema.devInteractions)
      .set({ status: "deferred" })
      .where(eq(schema.devInteractions.id, interaction.id));
    return apiJson({ ok: true, deferred: true });
  }
  // type 4: responder (de pending ou de deferred — uma única vez).
  if (interaction.status === "replied") {
    throw new ApiError(400, "Esta interação já foi respondida.");
  }
  const data = body.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new ApiError(400, "data precisa ser um objeto com content e/ou flags.");
  }
  const content = (data as Record<string, unknown>).content;
  if (content !== undefined && typeof content !== "string") {
    throw new ApiError(400, "content precisa ser uma string.");
  }
  const text = typeof content === "string" ? content.trim() : "";
  if (text.length > 2000) throw new ApiError(400, "content precisa ter no máximo 2000 caracteres.");
  if (!text) throw new ApiError(400, "Escreva um content para responder.");
  const flags = (data as Record<string, unknown>).flags;
  if (flags !== undefined && (typeof flags !== "number" || !Number.isInteger(flags) || flags < 0)) {
    throw new ApiError(400, "flags precisa ser um número inteiro.");
  }
  const ephemeral = typeof flags === "number" && (flags & 64) === 64;
  // O bot precisa continuar instalado no grupo para responder nele.
  const membership = (
    await db
      .select()
      .from(schema.botMemberships)
      .where(and(eq(schema.botMemberships.appId, interaction.appId), eq(schema.botMemberships.groupId, interaction.groupId)))
  )[0];
  if (!membership) throw new ApiError(410, "O bot não está mais neste grupo.");
  const sender = (
    await db
      .select()
      .from(schema.members)
      .where(and(eq(schema.members.groupId, interaction.groupId), eq(schema.members.id, botMemberId(interaction.appId))))
  )[0];
  if (!sender) throw new ApiError(410, "O bot não está mais neste grupo.");
  const now = Date.now();
  const inserted = await db
    .insert(schema.messages)
    .values({
      roomId: interaction.roomId,
      senderId: sender.id,
      senderName: stripRoleSuffix(sender.name),
      pawn: sender.pawn,
      magic: null,
      text,
      image: null,
      authorId: null,
      edited: 0,
      replyTo: null,
      usedPowers: "[]",
      nickCode: null,
      ephemeralTo: ephemeral ? interaction.userId : null,
      createdAt: now,
    })
    .returning({ id: schema.messages.id });
  const saved = inserted[0] ? (await db.select().from(schema.messages).where(eq(schema.messages.id, inserted[0].id)))[0] : undefined;
  if (!saved) throw new ApiError(500, "Falha ao salvar a resposta.");
  await db
    .update(schema.devInteractions)
    .set({ status: "replied" })
    .where(eq(schema.devInteractions.id, interaction.id));
  if (ephemeral) {
    // Só quem invocou recebe a resposta efêmera no gateway.
    broadcastToGroup(interaction.groupId, "MESSAGE_CREATE", gatewayMessagePayload(saved, interaction.groupId), {
      onlyUserId: interaction.userId,
    });
  } else {
    broadcastToGroup(interaction.groupId, "MESSAGE_CREATE", gatewayMessagePayload(saved, interaction.groupId));
  }
  return apiJson({ ok: true, message: publicMessage(saved) });
}

// ---------------------------------------------------------------------------
// Roteador /api/v1 (chamado pelo server.ts; devolve null quando o caminho
// não é da API, para o servidor cair no resto das rotas).
// ---------------------------------------------------------------------------
export async function handleDevApi(req: Request, url: URL): Promise<Response | null> {
  const pathname = url.pathname;
  if (!pathname.startsWith("/api/v1")) return null;
  // GET /api/v1/gateway: descoberta do gateway (Fase 3) — sem auth.
  // ws:// em origem http (localhost), wss:// em origem https.
  if (pathname === "/api/v1/gateway") {
    if (req.method !== "GET") return apiError(405, "Método não permitido.");
    return apiJson({ url: getGatewayUrl(`${url.protocol}//${url.host}`) });
  }
  try {
    const ident = await authenticate(req);
    // Rate limit por token (só depois de autenticar: o balde é por token).
    const limit = checkRateLimit(ident.valid.token.tokenHash);
    if (!limit.allowed) {
      return apiJson(
        { code: 429, message: "Muitas requisições. Tente de novo em instantes." },
        429,
        { "retry-after": String(limit.retryAfter) },
      );
    }
    const parts = pathname.replace(/\/+$/, "").split("/").filter(Boolean); // ["api","v1",...]
    const method = req.method;
    // GET /api/v1/users/@me
    if (parts.length === 4 && parts[2] === "users" && parts[3] === "@me" && method === "GET") {
      return await handleGetMe(ident);
    }
    if (parts.length === 4 && parts[2] === "users" && method === "GET") {
      return await handleGetUser(ident, decodeURIComponent(parts[3]!));
    }
    if (parts.length === 3 && parts[2] === "groups" && method === "GET") {
      return await handleListGroups(ident);
    }
    if (parts.length === 3 && parts[2] === "groups" && method === "POST") {
      return await handleCreateGroup(ident, req);
    }
    if (parts.length === 4 && parts[2] === "groups" && method === "GET") {
      return await handleGetGroup(ident, decodeURIComponent(parts[3]!));
    }
    if (parts.length === 5 && parts[2] === "groups" && parts[4] === "members" && method === "GET") {
      return await handleListMembers(ident, decodeURIComponent(parts[3]!));
    }
    if (parts.length === 5 && parts[2] === "groups" && parts[4] === "presence" && method === "GET") {
      return await handleListGroupPresence(ident, decodeURIComponent(parts[3]!));
    }
    if (parts.length === 5 && parts[2] === "users" && parts[3] === "@me" && parts[4] === "presence" && method === "GET") {
      return await handleGetMyPresence(ident);
    }
    if (parts.length === 5 && parts[2] === "users" && parts[3] === "@me" && parts[4] === "presence" && method === "POST") {
      return await handleSetMyPresence(ident, req);
    }
    if (parts.length === 5 && parts[2] === "users" && parts[3] === "@me" && parts[4] === "presence" && method === "DELETE") {
      return await handleClearMyPresence(ident);
    }
    if (parts.length === 5 && parts[2] === "groups" && parts[4] === "rooms" && method === "GET") {
      return await handleListRooms(ident, decodeURIComponent(parts[3]!));
    }
    if (parts.length === 5 && parts[2] === "groups" && parts[4] === "rooms" && method === "POST") {
      return await handleCreateRoom(ident, decodeURIComponent(parts[3]!), req);
    }
    if (parts.length === 5 && parts[2] === "rooms" && parts[4] === "messages" && method === "GET") {
      return await handleListMessages(ident, decodeURIComponent(parts[3]!), url);
    }
    if (parts.length === 5 && parts[2] === "rooms" && parts[4] === "messages" && method === "POST") {
      return await handleSendMessage(ident, decodeURIComponent(parts[3]!), req);
    }
    if (parts.length === 6 && parts[2] === "rooms" && parts[4] === "messages" && method === "DELETE") {
      return await handleDeleteMessage(ident, decodeURIComponent(parts[3]!), decodeURIComponent(parts[5]!));
    }
    if (parts.length === 5 && parts[2] === "interactions" && parts[4] === "callback" && method === "POST") {
      return await handleInteractionCallback(ident, decodeURIComponent(parts[3]!), req);
    }
    return apiError(404, "Rota não encontrada.");
  } catch (err) {
    if (err instanceof ApiError) return apiError(err.status, err.message);
    console.error("[finfo] Erro na API v1:", err instanceof Error ? err.message : err);
    return apiError(500, "Erro interno.");
  }
}
