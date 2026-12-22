// FinFo actions: server-backed private communities.
// Groups/tags/members/rooms/messages live in the DB; chat is persistent and
// shared; voice is real WebRTC with presence + signaling stored server-side.

import { defineAction, z, type ActionsModule, type Ctx } from "./space-sdk-shim";
import { createHash } from "node:crypto";
import { db } from "./db";
import { and, asc, desc, eq, gt, inArray, isNull, like, lt, lte, max, ne, or, sql } from "drizzle-orm";
import * as schema from "./schema";
import {
  BOT_TOKEN_TTL_MS,
  appAdminUserId,
  botMemberId,
  deleteDevAppEverywhere,
  getDevAppById,
  groupCreatorId,
  isAppAdmin,
  isBotMemberId,
  isGroupAdmin,
  isInvisibleAdminInGroup,
  publicDevActivity,
  publicDevApp,
  randomHex,
  removeBot,
  requireOwnedDevApp,
  sha256Hex,
  validActivityUrl,
} from "./dev-platform";
import {
  broadcastPresence,
  broadcastToApp,
  broadcastToGroup,
  broadcastTyping,
  gatewayMessagePayload,
  isAppConnected,
  syncIdentityGroups,
} from "./dev-gateway";
import { getPresence, parsePresenceInput, setPresence, type Presence } from "./dev-presence";
import {
  DPO_EMAIL,
  DPO_NAME,
  LGPD_POLICY_VERSION,
  lgpdConsentInfo,
  needsLgpdConsent,
  validateLgpdConsent,
} from "./lgpd";

// ---------------------------------------------------------------------------
// Powers catalog (xat powers validated on the official xat wiki + the
// original FinFo magics) — full data lives in ./powers
// ---------------------------------------------------------------------------
import { POWERS_CATALOG, COLLECTIONS, POWER_SOURCES } from "./powers";
import { getIceServers } from "./livekit";
import {
  addWaited,
  bumpPresence,
  clearJoined,
  joinedAtOf,
  markJoined,
  notifySignal,
  openPeerWaiter,
  openRoomsWaiter,
  presenceSeq,
  VOICE_WAIT_MAX_MS,
} from "./voice-bus";

export const MAGICS_CATALOG = POWERS_CATALOG;

const VOICE_STALE_MS = 25_000;
const SUPREME_PRICE = 2500;

// Início da sessão de voz por sala (1.0.16 — Pacote 5, layout Discord):
// estado efêmero em memória, sem migração — igual à presença. Marcado
// quando o primeiro usuário entra na voz da sala (voiceJoin, quando a
// sala não tinha participante fresco) e apagado quando a sala esvazia
// (voiceLeave, ou na reconciliação das leituras quando não há mais
// participante fresco). Nunca inventado: sem registro de início real,
// o valor é null e o cliente não mostra cronômetro — nem mesmo quando
// há participantes (ex.: reinício do servidor no meio de uma chamada).
const voiceSessionStartedAt = new Map<string, number>();

/** Início da sessão de voz de uma sala, reconciliado com as linhas
    frescas de presença: sala vazia apaga o registro; sala com gente
    devolve o início registrado (null sem registro — não inventa). */
function voiceSessionStart(roomId: string, hasFreshParticipants: boolean): number | null {
  if (!hasFreshParticipants) {
    voiceSessionStartedAt.delete(roomId);
    return null;
  }
  return voiceSessionStartedAt.get(roomId) ?? null;
}

export function inviteCode(): string {
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  const num = Math.floor(10 + Math.random() * 89);
  return `FNF-${rand}-${num}`;
}

// ---------------------------------------------------------------------------
// Menus de contexto estilo Discord (1.0.6)
// ---------------------------------------------------------------------------

// Código de verificação (safety number) de um usuário: SHA-256 de
// "finfo-verify:" + userId; os 16 primeiros bytes do digest viram 16
// dígitos decimais (byte % 10 cada), no formato "XXXX XXXX XXXX XXXX".
// Determinístico e estável por usuário — duas pessoas com o mesmo código
// na tela estão falando com a mesma conta.
export function verificationCodeFor(userId: string): string {
  const digest = createHash("sha256").update(`finfo-verify:${userId}`).digest();
  const digits = [...digest.subarray(0, 16)].map((b) => String(b % 10)).join("");
  return `${digits.slice(0, 4)} ${digits.slice(4, 8)} ${digits.slice(8, 12)} ${digits.slice(12, 16)}`;
}

// Origem pública do app para montar links de convite (mesma ordem do
// canonicalOrigin de google-oauth.ts, sem acesso ao Request aqui).
function publicOrigin(): string {
  const fromEnv = (process.env.PUBLIC_URL ?? process.env.RTCLOUD_URL ?? "").trim().replace(/\/+$/, "");
  return fromEnv || "https://finfo.rtsystems.app";
}

// Bloqueio (kind "block"): true quando `blockerId` bloqueou `userId`.
// O "ignore" NÃO bloqueia envio — só oculta no cliente.
async function isBlockedBy(blockerId: string, userId: string): Promise<boolean> {
  const rows = await db
    .select()
    .from(schema.userBlocks)
    .where(
      and(
        eq(schema.userBlocks.blockerId, blockerId),
        eq(schema.userBlocks.blockedUserId, userId),
        eq(schema.userBlocks.kind, "block"),
      ),
    );
  return rows.length > 0;
}

// Recusa o envio quando o destinatário bloqueou o remetente.
async function requireNotBlockedBy(recipientId: string, senderId: string): Promise<void> {
  if (await isBlockedBy(recipientId, senderId)) {
    throw new Error("Esta pessoa bloqueou você.");
  }
}

// Resolve um peerId de PV (id de conta ou id de linha de membro) para o
// id da conta dona — null quando não há conta (bot/linha legada).
async function userIdForPvPeer(peerId: string): Promise<string | null> {
  const user = (await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, peerId)))[0];
  if (user) return user.id;
  const member = (
    await db.select({ userId: schema.members.userId }).from(schema.members).where(eq(schema.members.id, peerId))
  )[0];
  return member?.userId ?? null;
}

// Chave da conversa de PV para uma mensagem do servidor ao alvo: o PV
// é endereçado pelo id com que o DESTINATÁRIO abriria a conversa — a
// linha de membro de quem envia num grupo compartilhado (o cliente abre
// o PV pela lista de membros com esse id), ou o id da conta de quem
// envia quando não há grupo em comum (o cliente abre pela lista de
// amigos com o id da conta). Assim o convite aparece na lista de
// conversas do alvo com o nome de quem convidou.
async function invitePvPeerId(fromUserId: string, targetUserId: string): Promise<string> {
  const fromRows = await db
    .select({ groupId: schema.members.groupId, id: schema.members.id })
    .from(schema.members)
    .where(eq(schema.members.userId, fromUserId));
  if (fromRows.length === 0) return fromUserId;
  const targetGroupIds = new Set(
    (
      await db
        .select({ groupId: schema.members.groupId })
        .from(schema.members)
        .where(eq(schema.members.userId, targetUserId))
    ).map((r) => r.groupId),
  );
  const shared = fromRows.find((r) => targetGroupIds.has(r.groupId));
  return shared ? shared.id : fromUserId;
}

// Envia uma mensagem PV do servidor (convite de grupo): mesma tabela do
// sendPv, com authorId de quem envia — o outro lado vê fromSelf false.
async function sendServerPv(fromUserId: string, peerId: string, text: string): Promise<void> {
  await db.insert(schema.pvMessages).values({
    peerId,
    fromSelf: 1,
    text,
    image: null,
    authorId: fromUserId,
    edited: 0,
    replyTo: null,
    usedPowers: "[]",
    createdAt: Date.now(),
  });
}

// Notificação para um usuário (stream-request, call-invite...).
async function createNotification(userId: string, kind: string, payload: Record<string, unknown>): Promise<string> {
  const id = `ntf-${Date.now()}-${randomHex(4)}`;
  await db.insert(schema.notifications).values({
    id,
    userId,
    kind,
    payload: JSON.stringify(payload),
    status: "pending",
    createdAt: Date.now(),
    readAt: null,
  });
  return id;
}

// Notificações pendentes de um usuário, mais recentes primeiro (máx. 20).
async function pendingNotifications(userId: string) {
  const rows = await db
    .select()
    .from(schema.notifications)
    .where(and(eq(schema.notifications.userId, userId), eq(schema.notifications.status, "pending")))
    .orderBy(desc(schema.notifications.createdAt))
    .limit(20);
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    payload: r.payload,
    status: r.status,
    createdAt: r.createdAt,
  }));
}

function timeLabel(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------------
// Power codes in chat: (power), (smile#r), (hat#...), #allpowers etc. only
// render for the sender when they own the required powers (or in a Supreme
// group, where every power is active). sendMessage/sendPv resolve the codes
// against the sender's owned powers and store the authorized set on the
// message row; the client renders exactly that set.
// ---------------------------------------------------------------------------
const POWER_ID_SET = new Set(POWERS_CATALOG.map((p) => p.id));
const MODIFIER_POWERS: Record<string, string> = {
  r: "red",
  g: "green",
  b: "blue",
  s: "square",
  h: "heart",
  m: "mirror",
  i: "invert",
  f: "fade",
  d: "diamond",
  o: "octogram",
  y: "cycle",
  x: "hexagon",
  c: "clear",
};

function collectionComplete(id: string, owned: Set<string>): boolean {
  const c = COLLECTIONS.find((x) => x.id === id);
  return !!c && c.requiredIds.every((r) => owned.has(r));
}

// Requirement ids for one "(...)" code token. Collection requirements are
// stored as the collection id ("allpowers" | "superfx" | "everypower") and
// the "(powers)" smilie as "powers".
function tokenRequirements(inner: string): string[] {
  const parts = inner.split("#");
  const base = (parts[0] ?? "").trim().toLowerCase();
  const reqs = new Set<string>();
  if (base === "hat") {
    reqs.add("hat");
    for (const seg of parts.slice(1)) {
      const s = seg.trim().toLowerCase();
      if (POWER_ID_SET.has(s)) reqs.add(s);
      else if (s === "e") reqs.add("allpowers"); // (hat#e) Ovo Dourado do AllPowers
      else if (s.length === 3 && s.startsWith("e")) reqs.add("everypower"); // (hat#Ehh), (hat#Ekr)…
    }
    return [...reqs];
  }
  if (base === "superfx") reqs.add("superfx");
  else if (base === "powers") reqs.add("powers");
  else if (POWER_ID_SET.has(base)) reqs.add(base);
  for (const seg of parts.slice(1)) {
    const s = seg.trim().toLowerCase();
    const mod = MODIFIER_POWERS[s];
    if (mod) reqs.add(mod);
    else if (/^-+$/.test(s) || /^\++$/.test(s)) reqs.add("light");
    else if (s === "allpowers" || s === "w1") reqs.add("allpowers");
    // A power id after the # is a layer of the smiley combination: a hat on
    // the head, e.g. (six#hat); a "back" (fundo) smilie, e.g. (smile#flower);
    // or an FX layer, e.g. (d#glitterfx): it needs that power too.
    else if (POWER_ID_SET.has(s)) reqs.add(s);
    // xat FX backs are named with a "back" suffix: (six#flame#pulsefxback)
    // needs the Pulsefx power.
    else if (s.endsWith("fxback") && POWER_ID_SET.has(s.slice(0, -4))) reqs.add(s.slice(0, -4));
  }
  return [...reqs];
}

// ---------------------------------------------------------------------------
// Nick style codes: in xat the display name itself carries the combination —
// "Nick (glow#0#grad#...) (hat#...)". FinFo stores that code per user
// (users.nick_code, desde a migração 0035) and validates every effect
// against the powers the user actually owns, exactly like chat codes.
// Returns the requirement ids.
// ---------------------------------------------------------------------------
function colorLetterReqs(token: string, reqs: Set<string>): void {
  const t = token.trim().toLowerCase();
  if (!t || t === "0") return;
  if (/^[0-9a-f]{3,6}$/.test(t)) return; // hex color: gated by the name power itself
  for (const ch of t) {
    if (ch === "r") reqs.add("red");
    else if (ch === "g") reqs.add("green");
    else if (ch === "b") reqs.add("blue");
    else if (ch === "+" || ch === "-" || ch === "w" || ch === "x") reqs.add("light");
  }
}

function nickRequirements(nickCode: string): string[] {
  const reqs = new Set<string>();
  const rest = nickCode.replace(/\((glow|hat)(#[^()]*)?\)/gi, " ").trim();
  if (rest) throw new Error("O código do nick só pode conter códigos (glow#…) e (hat#…).");
  for (const match of nickCode.matchAll(/\((glow|hat)(#[^()]*)?\)/gi)) {
    const base = (match[1] ?? "").toLowerCase();
    const inner = `${base}${match[2] ?? ""}`;
    const parts = inner.split("#").map((s) => s.trim());
    if (base === "hat") {
      for (const r of tokenRequirements(inner)) reqs.add(r);
      // Hats (uppercase hat letters) need the Hats power.
      const hatSeg = (parts[1] ?? "").trim();
      if (/^[SCPWHOGFJ]$/.test(hatSeg)) reqs.add("hats");
      continue;
    }
    // glow family
    reqs.add("nameglow");
    const glowSeg = parts[1] ?? "";
    colorLetterReqs(glowSeg, reqs);
    const second = (parts[2] ?? "").toLowerCase();
    if (second === "flag") {
      // Nameflag: (glow#GLOW#flag#xx#efeitos) — exige Namecolor + Nameglow.
      // Combinação real do xat: (glow#GLOW#flag#jewel#COR) mistura flag+jewel.
      reqs.add("namecolor");
      reqs.add("nameflag");
      if ((parts[3] ?? "").toLowerCase() === "jewel") {
        reqs.add("ruby");
        for (const seg of parts.slice(4)) colorLetterReqs(seg, reqs);
      }
      continue;
    }
    if (second === "jewel") {
      // Ruby/Jewel: (glow#GLOW#jewel#COR#efeitos) — exige Namecolor + Nameglow.
      reqs.add("namecolor");
      reqs.add("ruby");
      for (const seg of parts.slice(3)) colorLetterReqs(seg, reqs);
      continue;
    }
    if (second === "grad") {
      reqs.add("namecolor");
      reqs.add("namegrad");
      for (const seg of parts.slice(3)) {
        const s = seg.trim().toLowerCase();
        if (/^r-?\d+$/.test(s)) continue; // rotation
        if (/^o[0-3]$/.test(s) || /^f[134]$/.test(s)) {
          reqs.add("namewave");
          continue;
        }
        if (/^s\d+$/.test(s)) continue; // gradient shift
        colorLetterReqs(s, reqs);
      }
    } else if (second) {
      reqs.add("namecolor");
      colorLetterReqs(second, reqs);
    }
  }
  return [...reqs];
}

function requirementMet(req: string, owned: Set<string>): boolean {
  if (req === "powers") return owned.size >= 1;
  if (req === "allpowers" || req === "superfx" || req === "everypower") return collectionComplete(req, owned);
  return owned.has(req);
}

const FREE_FACE_BASES = new Set(["smile", "d", "yum", "angel", "six", "wink", "cool", "cry", "inlove", "sleepy", "stick", "hehe", "look", "beat", "confused", "moon", "star", "l"]);

// Avatares padrão do FinFo (client/src/avatars.ts): o valor salvo no
// perfil é "default:<id>". Esta lista é a única fonte aceita no servidor
// — se um avatar novo for criado no cliente, ele precisa entrar aqui.
const DEFAULT_AVATAR_IDS = new Set(["gamepad", "crown", "robot", "skull", "dragon", "cat", "ninja", "star", "rocket", "ghost"]);

/** Valida um valor de avatar. Aceita: vazio (limpa o avatar),
 *  "default:<id>" (avatar padrão), data URL de imagem (foto ou GIF) ou
 *  link http(s) de imagem. GIF animado é gratuito para todos desde a
 *  1.0.2 — o power Animate NÃO é mais exigido para avatar. Devolve a
 *  mensagem de erro em pt-BR, ou null quando o valor é válido. */
function validateAvatarUrl(value: string): string | null {
  if (!value) return null;
  if (value.startsWith("default:")) {
    return DEFAULT_AVATAR_IDS.has(value.slice("default:".length))
      ? null
      : "Avatar padrão desconhecido — escolha um dos avatares da lista.";
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/.test(value)) return null;
  if (/^https?:\/\/.+/i.test(value)) return null;
  return "Foto inválida: envie uma imagem, escolha um avatar padrão ou cole o link de uma imagem.";
}

export function resolveUsedPowers(text: string, owned: Set<string>): string[] {
  const used = new Set<string>();
  const authorize = (inner: string) => {
    const reqs = tokenRequirements(inner);
    if (reqs.length > 0 && reqs.every((r) => requirementMet(r, owned))) {
      for (const r of reqs) used.add(r);
    }
  };
  for (const match of text.matchAll(/\(([^()]*)\)/g)) {
    const inner = match[1] ?? "";
    if (!inner.trim()) continue;
    authorize(inner);
  }
  // Combinações soltas, sem parênteses — como os usuários escrevem: Six#hat
  for (const match of text.matchAll(/(?:^|\s)([a-zA-Z][a-zA-Z0-9]*#[a-zA-Z0-9#+.-]+)/g)) {
    const inner = (match[1] ?? "").toLowerCase();
    const base = inner.split("#")[0] ?? "";
    if (!FREE_FACE_BASES.has(base) && !POWER_ID_SET.has(base)) continue;
    authorize(inner);
  }
  return [...used];
}

function parseUsedPowers(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Shared response shapes
// ---------------------------------------------------------------------------
const tagShape = z.object({ id: z.string(), name: z.string(), color: z.string() });
// Cargo (1.0.9): cor em hex, position (menor = mais alto), hoist
// (separar por cargo) e permissions (mapa permissão -> true).
const roleShape = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string(),
  position: z.number(),
  hoist: z.boolean(),
  // 1.0.16 (Pacote 6): "Permitir que qualquer um @mencione este cargo".
  mentionable: z.boolean(),
  permissions: z.record(z.string(), z.boolean()),
});
// Convite (1.0.9): expiresAt/maxUses null = nunca/sem limite; uses null
// no convite legado (não rastreado); legacy marca o código primário do
// grupo (groups.invite_code).
const inviteShape = z.object({
  id: z.string(),
  code: z.string(),
  groupId: z.string(),
  createdBy: z.string().nullable(),
  createdByName: z.string().nullable(),
  createdAt: z.number(),
  expiresAt: z.number().nullable(),
  maxUses: z.number().nullable(),
  uses: z.number().nullable(),
  temporary: z.boolean(),
  canCreateBy: z.string(),
  legacy: z.boolean(),
});
const presenceShape = z.object({
  name: z.string(),
  details: z.string(),
  state: z.string(),
  // Presença rica (1.0.16 — Pacote 10, P1-19): jogo e música em campo
  // livre, opcionais (presenças antigas não os têm).
  game: z.string().optional(),
  music: z.string().optional(),
});
const memberShape = z.object({
  id: z.string(),
  name: z.string(),
  pawn: z.string(),
  magic: z.string().nullable(),
  isSelf: z.boolean(),
  tagIds: z.array(z.string()),
  // Cargos (1.0.9): roleIds é a fonte nova (mesmos ids das tags antigas,
  // que a migração copiou); tagIds continua por compat com o cliente.
  // highestRoleColor é a cor do cargo mais alto do membro (null sem
  // cargo) — o cliente pinta o nome com ela. temporary marca quem entrou
  // por convite temporário e ainda não tem cargo.
  roleIds: z.array(z.string()),
  highestRoleColor: z.string().nullable(),
  temporary: z.boolean(),
  // Conta dona da linha (null em linhas de bot/legadas sem dono). O
  // cliente usa para o botão "Adicionar amigo" no perfil e na lista.
  userId: z.string().nullable(),
  // Permissão de editar tags concedida pelo admin (migração 0015).
  canEditTags: z.boolean(),
  // Castigo (1.0.16 — migração 0027, P0-4): instante (ms) até o qual o
  // membro está castigado, ou null sem castigo. Valor passado já vem
  // como null (expiração automática na leitura); mods veem o selo no
  // cliente enquanto houver valor.
  timeoutUntil: z.number().nullable(),
  // Banner do perfil do membro (1.0.9 — migração 0022: users.banner_url
  // da conta dona da linha; null sem banner ou em linha sem dono). O
  // cliente usa para o fundo animado da linha na lista de membros.
  bannerUrl: z.string().nullable(),
  // Foto do membro (1.0.15): avatar por servidor (member_profiles,
  // quando existir) senão o avatar da conta (users.avatar_url); null
  // sem foto — o cliente mostra um avatar padrão por usuário.
  avatarUrl: z.string().nullable(),
  // Cor/glow do nome e peão POR USUÁRIO (migração 0035): o código
  // `(glow#...)` da conta dona da linha e o efeito do peão; null sem
  // escolha — conta nova recebe um sorteado (ver randomNickCode).
  nickCode: z.string().nullable(),
  pawnFx: z.string().nullable(),
  // Powers liberados para os 100 primeiros (migração 0016): true quando
  // a conta dona da linha está entre as 100 primeiras criadas. O card
  // de perfil mostra o selo "Liberado — primeiros 100" para qualquer
  // pessoa com o grant, não só para si mesmo.
  powersFree: z.boolean(),
  // Rich Presence (Fase 4): null quando a conta não definiu presença.
  // Linhas de bot (userId null) nunca têm presença na v1.
  presence: presenceShape.nullable(),
  // Menus de contexto (1.0.6): código de verificação da conta (null em
  // linhas sem dono), minha nota sobre a pessoa, meu apelido de amigo
  // para ela, e o nome original da linha (baseName) — `name` já vem com
  // o apelido por servidor aplicado (member_profiles.nickname).
  verificationCode: z.string().nullable(),
  note: z.string().nullable(),
  friendNickname: z.string().nullable(),
  baseName: z.string(),
  // Regras do servidor (1.0.16 — P0-8, Pacote 4): aceite das regras
  // (a coluna nasceu na 0027; o gate vive aqui) e verificação manual
  // (0029 — um admin/moderador marcou o membro como verificado e o
  // aceite deixa de ser exigido para ele). O cliente usa para a barra
  // "conclua mais algumas etapas" e a aba Membros mostra o estado.
  rulesAccepted: z.boolean(),
  verified: z.boolean(),
});
const voiceOccupantShape = z.object({
  peerId: z.string(),
  displayName: z.string(),
  pawn: z.string(),
  muted: z.boolean(),
  sharing: z.boolean(),
  // Câmera ligada (1.0.12).
  video: z.boolean(),
  // Conta dona do peer (null em linhas antigas sem user_id).
  userId: z.string().nullable(),
});
const roomShape = z.object({
  id: z.string(),
  name: z.string(),
  restricted: z.boolean(),
  allowedTagIds: z.array(z.string()),
  // Quem está na voz DESTA sala agora (foto do servidor, lastSeen
  // fresco): o Discord mostra os ocupantes embaixo do canal de voz. A
  // sala atual usa os participantes ao vivo do useVoice (com fala); as
  // outras usam este retrato, atualizado a cada refetch do estado.
  voice: z.array(voiceOccupantShape),
  // Menus de contexto (1.0.6): categoria da sala, meu silêncio nela,
  // quando chegou a última mensagem e se há algo não lido para mim.
  categoryId: z.string().nullable(),
  muted: z.boolean(),
  lastMessageAt: z.number().nullable(),
  unread: z.boolean(),
  // Faixa de não lidas (1.0.16 — Pacote 5): quantas mensagens chegaram
  // desde a minha última leitura (cap 100 — acima disso o cliente mostra
  // "99+") e quando foi essa leitura (null = nunca li a sala).
  lastReadAt: z.number().nullable(),
  unreadCount: z.number(),
  // Início da sessão de voz da sala (1.0.16 — Pacote 5): epoch ms do
  // momento em que o primeiro usuário entrou na chamada; null sem
  // chamada ativa (ou sem registro real — ver voiceSessionStartedAt).
  voiceStartedAt: z.number().nullable(),
  // 1.0.16 (P0-15/P0-10/P1-7/P0-7): tipo do canal, modo lento em
  // segundos, canal com spoiler, e se as permissões estão sincronizadas
  // com a categoria. myPermissions = as permissões de canal resolvidas
  // para quem pede o estado (ordem exata do Discord — ver
  // resolveChannelPermissions); salas sem viewChannel nem chegam aqui
  // (o loadState as filtra).
  type: z.enum(["text", "announcement", "forum", "voice", "stage"]),
  slowmodeSeconds: z.number(),
  isSpoiler: z.boolean(),
  permissionsSynced: z.boolean(),
  // 1.0.16 (Pacote 6): assunto do canal ("" = sem assunto) e restrição
  // de idade (só o campo + a escolha no modal — sem gate de idade).
  topic: z.string(),
  isAgeRestricted: z.boolean(),
  // 1.0.16 (Pacote 9 — P1-7/P1-3): opt-in de spoiler DESTA conta nesta
  // sala (user_room_settings.spoiler_opt_in), tópico do palco, palco ao
  // vivo e pedidos para falar ligados.
  spoilerOptIn: z.boolean(),
  stageTopic: z.string(),
  stageLive: z.boolean(),
  stageRequestsEnabled: z.boolean(),
  myPermissions: z.array(z.string()),
});
// Sobrescrita de permissões de um canal/categoria (1.0.16 — P0-1/P0-7):
// um alvo (cargo — "@everyone" ou id do cargo — ou membro, por id da
// conta) com listas allow/deny de chaves de ROLE_PERMISSIONS. Uma chave
// fora do modelo é descartada; presente nos dois lados, o negar vence.
const channelOverrideInput = z.object({
  targetType: z.enum(["role", "member"]),
  targetId: z.string().min(1),
  allow: z.array(z.string()).default([]),
  deny: z.array(z.string()).default([]),
});
const channelOverrideShape = z.object({
  targetType: z.enum(["role", "member"]),
  targetId: z.string(),
  allow: z.array(z.string()),
  deny: z.array(z.string()),
});
const groupShape = z.object({
  id: z.string(),
  name: z.string(),
  icon: z.string(),
  unlocked: z.boolean(),
  inviteCode: z.string(),
  isSupreme: z.boolean(),
  // Convite personalizado (1.0.16 — Pacote 10, P1-14): apelido do grupo
  // sem o prefixo FNF- (ex.: "nego" → link FNF-nego). NULL = sem
  // código personalizado.
  vanityCode: z.string().nullable(),
  // Colapso de categorias sincronizado (1.0.16 — Pacote 10, P1-17):
  // ids das categorias que EU deixei recolhidas neste grupo (o estado
  // vive no servidor e chega no getState).
  collapsedCategoryIds: z.array(z.string()),
  // Perfil do servidor (1.0.16 — P0-13): descrição, cor da faixa e
  // características/tags. A UI vem em pacotes posteriores.
  description: z.string().nullable(),
  bannerColor: z.string().nullable(),
  features: z.array(z.string()),
  // Segurança (1.0.16 — Pacote 3): canal de alerta do AutoMod e dos
  // Alertas de Atividade (null = sem canal configurado).
  alertChannelId: z.string().nullable(),
  // Regras do servidor + nível de verificação (1.0.16 — P0-8/P0-9,
  // Pacote 4): canal das regras (null = sem canal), nível 0–3 (SEM
  // nível de telefone — o FinFo não verifica telefone; ver a
  // adaptação em checkVerificationLevel) e a lista de regras do grupo
  // (em ordem — vazia = sem gate de aceite).
  rulesChannelId: z.string().nullable(),
  verificationLevel: z.number(),
  rules: z.array(z.object({ id: z.string(), position: z.number(), text: z.string() })),
  // Tag do servidor + Engajamento (1.0.16 — migração 0031, Pacote 7):
  // tag {name (máx. 4), badge (emoji), color (hex)} ou null; notificação
  // padrão do grupo (vale para quem entra depois); canal de ausentes +
  // tempo de ausência (a movimentação automática ainda não existe).
  tag: z.object({ name: z.string(), badge: z.string(), color: z.string() }).nullable(),
  defaultNotifications: z.enum(["all", "mentions", "none"]),
  afkChannelId: z.string().nullable(),
  afkTimeoutMinutes: z.number(),
  // Onboarding + solicitação de entrada + boas-vindas (1.0.16 —
  // Pacote 9): modo de entrada, canais de boas-vindas/sistema,
  // mensagem de boas-vindas editável ({user} vira o nome de quem
  // entrou), canais padrão do onboarding, perguntas com respostas e
  // minhas respostas, e se ainda falta responder alguma pergunta
  // obrigatória de antes de entrar.
  joinMode: z.enum(["invite_only", "request"]),
  welcomeChannelId: z.string().nullable(),
  systemChannelId: z.string().nullable(),
  welcomeMessage: z.string().nullable(),
  defaultChannels: z.array(z.string()),
  onboardingQuestions: z.array(
    z.object({
      id: z.string(),
      question: z.string(),
      askBeforeJoin: z.boolean(),
      allowMultiple: z.boolean(),
      required: z.boolean(),
      position: z.number(),
      answers: z.array(
        z.object({
          id: z.string(),
          label: z.string(),
          emoji: z.string(),
          channelIds: z.array(z.string()),
          roleIds: z.array(z.string()),
          position: z.number(),
        }),
      ),
      myAnswerIds: z.array(z.string()),
    }),
  ),
  myOnboardingPending: z.boolean(),
  // Tags legadas, derivadas dos cargos (1.0.9): o cliente antigo lê
  // `tags`; o novo lê `roles`. A cor volta para o nome antigo quando
  // conhecida (hex fora do mapa vira "sky").
  tags: z.array(tagShape),
  roles: z.array(roleShape),
  // Conta que criou o grupo (null em legado sem fundador identificável)
  // e ghostView: true quando o admin do app vê o grupo sem ser membro
  // (fiscalização — leitura, sem escrever).
  createdBy: z.string().nullable(),
  ghostView: z.boolean(),
  members: z.array(memberShape),
  rooms: z.array(roomShape),
  // Menus de contexto (1.0.6): categorias de salas, eventos do grupo,
  // apps instalados (atividades dos bots do grupo), se eu sou admin, e
  // minhas configurações e perfil por servidor.
  categories: z.array(z.object({ id: z.string(), name: z.string(), sort: z.number() })),
  events: z.array(
    z.object({
      id: z.string(),
      roomId: z.string().nullable(),
      name: z.string(),
      description: z.string(),
      startsAt: z.number(),
      kind: z.enum(["voice", "stage", "external"]),
      coverImage: z.string().nullable(),
      location: z.string().nullable(),
      createdBy: z.string(),
      createdByName: z.string(),
      rsvpCount: z.number(),
      myRsvp: z.enum(["going", "interested", "none"]),
    }),
  ),
  apps: z.array(
    z.object({
      appId: z.string(),
      name: z.string(),
      iconUrl: z.string().nullable(),
      activities: z.array(
        z.object({ id: z.string(), name: z.string(), description: z.string(), url: z.string() }),
      ),
    }),
  ),
  isAdmin: z.boolean(),
  mySettings: z.object({
    mutedUntil: z.number().nullable(),
    notifications: z.enum(["all", "mentions", "none"]),
    hideMutedChannels: z.boolean(),
    // Supressão de pings de cargo (1.0.16 — Pacote 9, P1-8): quando
    // true, menções a cargos (e @everyone/@here) não entram na aba
    // Menções da Caixa de Entrada deste grupo.
    suppressRoleMentions: z.boolean(),
  }),
  myServerProfile: z.object({ nickname: z.string().nullable(), avatarUrl: z.string().nullable() }),
});
const profileShape = z.object({
  coins: z.number(),
  lifetimeActive: z.boolean(),
  equippedMagic: z.string().nullable(),
  theme: z.string(),
  nickCode: z.string().nullable(),
  statusText: z.string().nullable(),
  pawnFx: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  // Banner do perfil e "sobre mim" (1.0.9 — migração 0022: por usuário,
  // em users.banner_url / users.about; sem sessão, null).
  bannerUrl: z.string().nullable(),
  about: z.string().nullable(),
  // Banners do catálogo que a conta possui (tabela owned_banners);
  // fonte da verdade da Loja de Banners (o cliente usa localStorage só
  // como fallback quando a lista não vem). [] sem sessão.
  ownedBanners: z.array(z.string()),
});
const collectionShape = z.object({
  id: z.string(),
  name: z.string(),
  icon: z.string(),
  desc: z.string(),
  requiredIds: z.array(z.string()),
  total: z.number(),
  ownedCount: z.number(),
  unlocked: z.boolean(),
  examples: z.array(z.string()),
});
const stateResponse = z.object({
  profile: profileShape,
  groups: z.array(groupShape),
  ownedMagics: z.array(z.string()),
  collections: z.array(collectionShape),
  // Powers liberados para os 100 primeiros: true quando a conta que pede
  // o estado está entre as 100 primeiras criadas (flag users.powers_free).
  // O cliente mostra "Liberado — primeiros 100" na loja e no perfil.
  powersFree: z.boolean(),
  // Banners liberados para o admin do app (1.0.11): true quando a conta
  // que pede o estado é o admin (FINFO_ADMIN_USER_ID). O cliente mostra
  // "Liberado" na Loja de Banners e todos os 85 banners como seus.
  bannersFree: z.boolean(),
  // Admin do app (1.0.13): true quando a conta que pede o estado é o
  // admin (FINFO_ADMIN_USER_ID, por id estável ou nome de usuário). O
  // cliente libera a UI de administração em todos os grupos — o bypass
  // do servidor já vale nas actions; sem este campo o cliente
  // esconderia os botões de admin de quem é admin.
  isAppAdmin: z.boolean(),
  // LGPD: true quando a conta logada ainda não registrou data de
  // nascimento + aceite da política/termos — o cliente bloqueia a
  // entrada no app e mostra a tela de aceite (primeiro login via Google
  // e contas legadas). Sem sessão, sempre false.
  needsLgpdConsent: z.boolean(),
  // LGPD: versão vigente da política, encarregado (DPO) e o registro de
  // consentimento da conta (null quando ainda não aceitou nada). A
  // versão vem do servidor (server/src/lgpd.ts) — o cliente nunca
  // decide sozinho qual versão registrar.
  lgpd: z.object({
    policyVersion: z.string(),
    dpoName: z.string(),
    dpoEmail: z.string(),
    consent: z
      .object({
        privacyAt: z.string().nullable(),
        termsAt: z.string().nullable(),
        version: z.string().nullable(),
      })
      .nullable(),
  }),
  // Menus de contexto (1.0.6): meu código de verificação, minhas pastas
  // de grupos, quem eu bloqueei/ignorei e minhas notificações pendentes.
  myVerificationCode: z.string(),
  folders: z.array(
    z.object({ id: z.string(), name: z.string(), sort: z.number(), color: z.string().nullable(), groupIds: z.array(z.string()) }),
  ),
  blockedUserIds: z.array(z.string()),
  ignoredUserIds: z.array(z.string()),
  notifications: z.array(
    z.object({
      id: z.string(),
      kind: z.string(),
      payload: z.string(),
      status: z.string(),
      createdAt: z.number(),
    }),
  ),
});
type StateResponse = z.infer<typeof stateResponse>;

// Coins pausados: as Coins serão um recurso pago futuramente; por
// enquanto nenhum gasto com Coins pode acontecer (loja, Grupo Supremo).
// O bloqueio é no servidor — o cliente só desabilita os botões. Para
// liberar, trocar para false quando as Coins lançarem.
// O top-up de teste (addCoins) continua funcionando no servidor para os
// testes automatizados; o botão "+1k" no cliente está desabilitado.
export const COINS_PAUSED = true;
export const COINS_PAUSED_MESSAGE =
  "Coins em breve: a compra com Coins ainda não foi liberada.";
function assertCoinsAvailable(): void {
  if (COINS_PAUSED) throw new Error(COINS_PAUSED_MESSAGE);
}

// Loja de Banners Animados (1.0.9): cada banner do catálogo custava
// 5.000 Coins. Desde a 1.0.14 os 85 banners são grátis para TODOS os
// usuários (liberação geral) — o preço fica aqui só como referência
// histórica. O id é o slug do catálogo do cliente (`<franquia>-<variante>`,
// ex. dragonball-1, lol-3, cs2-1 — 85 no catálogo); o servidor valida
// só o formato, não a lista (o catálogo vive no cliente).
export const BANNER_PRICE = 5000;
const BANNER_ID_RE = /^[a-z0-9]+-[1-9][0-9]*$/;
function validateBannerId(bannerId: string): string | null {
  return BANNER_ID_RE.test(bannerId) ? null : "Banner inválido.";
}

// Catálogo de banners no servidor (1.0.11): os 85 ids do catálogo do
// cliente, gerados a partir das 17 franquias × 5 variantes
// (`<slug>-<1..5>`). O servidor não guarda os GIFs, mas precisa da
// lista para liberar todos os banners ao admin do app.
const BANNER_FRANCHISE_SLUGS = [
  "dragonball", "lol", "mario", "bomberman", "tibia", "cs2", "pokemon",
  "muonline", "poe2", "mortalkombat", "gta6", "nfs", "monsterhunter",
  "valorant", "dota2", "diablo4", "cod",
] as const;
export const ALL_BANNER_IDS: string[] = BANNER_FRANCHISE_SLUGS.flatMap((slug) =>
  [1, 2, 3, 4, 5].map((v) => `${slug}-${v}`),
);

// Banners efetivos de uma conta (1.0.14): os 85 do catálogo são de
// TODOS os usuários, de graça — liberação geral decidida pelo Allef,
// igual ao grant dos 100 primeiros para os powers. A posse é virtual
// e não depende de linha em owned_banners (o buyBanner grava a linha
// quando chamado, para ficar registrado como "peguei"). O admin do
// app (FINFO_ADMIN_USER_ID) continua com tudo liberado como antes —
// o bypass de admin e as permissões não mudam; só os banners passaram
// a ser grátis para todos. Ninguém paga e ninguém é bloqueado por
// COINS_PAUSED; nada debita Coins.
export async function effectiveOwnedBanners(userId: string | null | undefined): Promise<string[]> {
  const rows = userId
    ? await db.select().from(schema.ownedBanners).where(eq(schema.ownedBanners.userId, userId))
    : [];
  const ids = new Set(rows.map((r) => r.bannerId));
  for (const id of ALL_BANNER_IDS) ids.add(id);
  return [...ids];
}

// True quando a conta possui o banner (1.0.14): qualquer id válido do
// catálogo vale para qualquer conta — a posse virtual vale para equipar.
export async function userOwnsBanner(userId: string, bannerId: string): Promise<boolean> {
  void userId;
  return validateBannerId(bannerId) === null;
}

// Cor do nome aleatória por padrão (decisão do Allef, 2026-12-11): toda
// conta nasce com uma cor sorteada desta paleta — as 20 cores padrão de
// cargo do Discord, todas legíveis sobre fundo escuro. O código guardado
// é `(glow#0#<hex>)`: sem brilho, só a cor do nome. A migração 0035
// semeia a MESMA paleta em SQL para as contas existentes — se mudar
// aqui, mude lá também (e vice-versa).
export const NAME_COLOR_PALETTE = [
  "1abc9c", "2ecc71", "3498db", "9b59b6", "e91e63",
  "f1c40f", "e67e22", "e74c3c", "95a5a6", "5865f2",
  "57f287", "fee75c", "eb459e", "ed4245", "00aff4",
  "faa61a", "43b581", "f47fff", "99aab5", "ffffff",
] as const;

export function randomNickCode(): string {
  const hex = NAME_COLOR_PALETTE[Math.floor(Math.random() * NAME_COLOR_PALETTE.length)] ?? "5865f2";
  return `(glow#0#${hex})`;
}

export function randomBannerId(): string {
  return ALL_BANNER_IDS[Math.floor(Math.random() * ALL_BANNER_IDS.length)] ?? "dragonball-1";
}

// Powers efetivos de uma conta: os comprados na loja (tabela global
// owned_magics) + todos os 171 do catálogo quando a conta tem o grant
// dos 100 primeiros (users.powers_free). É por aqui que o grant vale no
// chat, no Nick Studio, em equipar e em comprar (já possui tudo).
export async function effectiveOwnedMagics(currentUserId?: string | null): Promise<Set<string>> {
  const ownedRows = await db.select().from(schema.ownedMagics);
  const set = new Set(ownedRows.map((o) => o.magicId));
  if (currentUserId) {
    const rows = await db.select().from(schema.users).where(eq(schema.users.id, currentUserId));
    if (rows[0]?.powersFree === 1) {
      for (const p of POWERS_CATALOG) set.add(p.id);
    }
  }
  return set;
}

export async function userHasPowersFree(userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false;
  const rows = await db.select().from(schema.users).where(eq(schema.users.id, userId));
  return rows[0]?.powersFree === 1;
}

// Uma reação agrupada: emoji + quantos reagiram + nomes + se eu reagi.
const reactionShape = z.object({
  emoji: z.string(),
  count: z.number(),
  users: z.array(z.string()),
  reactedByMe: z.boolean(),
});

// Prévia da mensagem respondida (citação): texto curto + quem escreveu.
const replyPreviewShape = z.object({
  id: z.number(),
  senderName: z.string(),
  text: z.string(),
  image: z.string().nullable(),
});

const messageShape = z.object({
  id: z.number(),
  roomId: z.string(),
  senderId: z.string(),
  senderName: z.string(),
  pawn: z.string(),
  magic: z.string().nullable(),
  text: z.string(),
  image: z.string().nullable(),
  authorId: z.string().nullable(),
  edited: z.boolean(),
  replyTo: z.number().nullable(),
  reply: replyPreviewShape.nullable(),
  pinned: z.boolean(),
  reactions: z.array(reactionShape),
  usedPowers: z.array(z.string()),
  nickCode: z.string().nullable(),
  time: z.string(),
  createdAt: z.string(),
});

// Mensagem do PV: mesmo conteúdo do chat da sala (print, edição,
// resposta, reações), com fromSelf no lugar do remetente.
const pvMessageShape = z.object({
  id: z.number(),
  fromSelf: z.boolean(),
  text: z.string(),
  image: z.string().nullable(),
  authorId: z.string().nullable(),
  edited: z.boolean(),
  replyTo: z.number().nullable(),
  reply: replyPreviewShape.nullable(),
  reactions: z.array(reactionShape),
  usedPowers: z.array(z.string()),
  time: z.string(),
  createdAt: z.string(),
});

const okResponse = z.object({ ok: z.literal(true) });

// Aplicação de desenvolvedor, como o cliente e a API a veem: só campos
// públicos — o hash do segredo nunca sai do servidor.
const devAppShape = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  iconUrl: z.string().nullable(),
  clientId: z.string(),
  redirectUris: z.array(z.string()),
  isPublic: z.boolean(),
  createdAt: z.string(),
});

// Redirect URIs do OAuth2: https em qualquer host, ou http só em
// localhost (desenvolvimento local). Nada de http em host público.
function validRedirectUri(uri: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    return false;
  }
  if (parsed.protocol === "https:") return true;
  if (parsed.protocol !== "http:") return false;
  const host = parsed.hostname.toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}

// ---------------------------------------------------------------------------
// Comandos de aplicação — slash commands (Fase 3)
// ---------------------------------------------------------------------------

// Nomes de comando/opção: minúsculos, 1–32 caracteres (mesma regra do
// Discord). Tipos de opção: 3=STRING, 4=INTEGER, 5=BOOLEAN, 6=USER,
// 7=CHANNEL. Nada de ROLE/NUMBER/ATTACHMENT na v1.
const COMMAND_NAME_RE = /^[a-z0-9_-]{1,32}$/;
const COMMAND_OPTION_TYPES = new Set([3, 4, 5, 6, 7]);
const INTERACTION_TTL_MS = 15 * 60 * 1000;

const devCommandOptionShape = z.object({
  name: z.string(),
  description: z.string(),
  type: z.number(),
  required: z.boolean(),
});

const devCommandShape = z.object({
  id: z.string(),
  appId: z.string(),
  name: z.string(),
  description: z.string(),
  options: z.array(devCommandOptionShape),
});

type DevCommandOption = z.infer<typeof devCommandOptionShape>;

function parseDevCommandOptions(raw: unknown): DevCommandOption[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new Error("options precisa ser uma lista.");
  if (raw.length > 25) throw new Error("Um comando pode ter no máximo 25 opções.");
  const seen = new Set<string>();
  return raw.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("Cada opção precisa ter name, description e type.");
    }
    const opt = item as Record<string, unknown>;
    if (typeof opt.name !== "string" || !COMMAND_NAME_RE.test(opt.name)) {
      throw new Error("Nome de opção inválido: use 1–32 caracteres minúsculos (a-z, 0-9, _ ou -).");
    }
    if (seen.has(opt.name)) throw new Error(`Opção duplicada: ${opt.name}.`);
    seen.add(opt.name);
    if (typeof opt.description !== "string" || opt.description.trim().length < 1 || opt.description.length > 100) {
      throw new Error("A descrição de cada opção precisa ter de 1 a 100 caracteres.");
    }
    if (typeof opt.type !== "number" || !COMMAND_OPTION_TYPES.has(opt.type)) {
      throw new Error("Tipo de opção inválido: use 3 (texto), 4 (inteiro), 5 (verdadeiro/falso), 6 (usuário) ou 7 (sala).");
    }
    return { name: opt.name, description: opt.description.trim(), type: opt.type, required: opt.required === true };
  });
}

/** Opções guardadas no banco (JSON): o registro já validou, aqui só decodifica. */
function parseStoredCommandOptions(raw: string | null): DevCommandOption[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (o): o is DevCommandOption =>
        !!o && typeof o === "object" && typeof (o as { name?: unknown }).name === "string",
    ) as DevCommandOption[];
  } catch {
    return [];
  }
}

function publicDevCommand(row: typeof schema.devAppCommands.$inferSelect): z.infer<typeof devCommandShape> {
  return {
    id: row.id,
    appId: row.appId,
    name: row.name,
    description: row.description,
    options: parseStoredCommandOptions(row.options),
  };
}

// "Digitando..." expira sozinho depois de ~6 s sem heartbeat.
const TYPING_TTL_MS = 6000;

// Emojis permitidos nas reações (qualquer membro pode reagir).
const REACTION_EMOJIS = ["❤️", "😂", "🔥", "👍", "😮", "😢", "🎉", "😍", "👏", "🤔", "💯", "😎"] as const;

type ReactionGroup = z.infer<typeof reactionShape>;
type ReplyPreview = z.infer<typeof replyPreviewShape>;

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, n) => String.fromCodePoint(parseInt(n, 16)));
}

// Reações agrupadas por mensagem (emoji + contagem + nomes + se eu reagi).
async function reactionsFor(kind: "room" | "pv", messageIds: number[], meId: string | null): Promise<Map<number, ReactionGroup[]>> {
  const out = new Map<number, ReactionGroup[]>();
  const uniq = [...new Set(messageIds)];
  if (uniq.length === 0) return out;
  const rows = await db
    .select()
    .from(schema.messageReactions)
    .where(and(eq(schema.messageReactions.kind, kind), inArray(schema.messageReactions.messageId, uniq)));
  const byMsg = new Map<number, Map<string, { count: number; users: string[]; reactedByMe: boolean }>>();
  for (const r of rows) {
    let emojis = byMsg.get(r.messageId);
    if (!emojis) {
      emojis = new Map();
      byMsg.set(r.messageId, emojis);
    }
    let g = emojis.get(r.emoji);
    if (!g) {
      g = { count: 0, users: [], reactedByMe: false };
      emojis.set(r.emoji, g);
    }
    g.count += 1;
    g.users.push(r.userName);
    if (meId !== null && r.userId === meId) g.reactedByMe = true;
  }
  for (const [id, emojis] of byMsg) {
    out.set(
      id,
      [...emojis.entries()].map(([emoji, g]) => ({ emoji, ...g })),
    );
  }
  return out;
}

// Prévia das mensagens respondidas no chat da sala.
async function roomReplyPreviews(ids: number[]): Promise<Map<number, ReplyPreview>> {
  const out = new Map<number, ReplyPreview>();
  const uniq = [...new Set(ids.filter((n) => Number.isFinite(n)))];
  if (uniq.length === 0) return out;
  const rows = await db.select().from(schema.messages).where(inArray(schema.messages.id, uniq));
  for (const r of rows) {
    out.set(r.id, { id: r.id, senderName: stripRoleSuffix(r.senderName), text: r.text, image: r.image ?? null });
  }
  return out;
}

// Prévia das mensagens respondidas no PV (mesma conversa). O remetente da
// citação vem do autor da mensagem (authorId) comparado com quem está
// vendo — o fromSelf gravado era sempre 1 e mentia para o outro lado da
// conversa; sem authorId, vale o fromSelf gravado, como antes.
async function pvReplyPreviews(peerId: string, ids: number[], viewerId?: string | null): Promise<Map<number, ReplyPreview>> {
  const out = new Map<number, ReplyPreview>();
  const uniq = [...new Set(ids.filter((n) => Number.isFinite(n)))];
  if (uniq.length === 0) return out;
  const [rows, memberRows] = await Promise.all([
    db.select().from(schema.pvMessages).where(inArray(schema.pvMessages.id, uniq)),
    db.select().from(schema.members).where(eq(schema.members.id, peerId)),
  ]);
  // 1.0.16 (correção do print): a linha de membro legada pode trazer
  // "(Fundador)" — o nome do outro lado do PV sai limpo.
  const peerName = memberRows[0]?.name ? stripRoleSuffix(memberRows[0].name) : peerId;
  for (const r of rows) {
    if (r.peerId !== peerId) continue;
    const fromViewer = r.authorId ? r.authorId === viewerId : r.fromSelf === 1;
    out.set(r.id, { id: r.id, senderName: fromViewer ? "Você" : peerName, text: r.text, image: r.image ?? null });
  }
  return out;
}

// Campos comuns de uma mensagem da sala (a lista e as fixadas usam igual).
function roomMessageFields(r: typeof schema.messages.$inferSelect) {
  return {
    id: r.id,
    roomId: r.roomId,
    senderId: r.senderId,
    // 1.0.16 (correção do print): mensagens legadas ainda guardam o
    // "(Fundador)" no banco — quem lê sai com o nome limpo.
    senderName: stripRoleSuffix(r.senderName),
    pawn: r.pawn,
    magic: r.magic,
    text: r.text,
    image: r.image ?? null,
    authorId: r.authorId ?? null,
    edited: r.edited === 1,
    usedPowers: parseUsedPowers(r.usedPowers),
    nickCode: r.nickCode,
    time: timeLabel(r.createdAt),
    createdAt: new Date(r.createdAt).toISOString(),
  };
}

// ---------------------------------------------------------------------------
// State loading — isSelf é por usuário: quando o pedido traz a conta
// (currentUserId), "eu" é a linha de membro daquela conta; sem conta
// (tela de login / chamadas sem token), vale o isSelf gravado, como antes.
//
// Privacidade (modelo Discord): um usuário só vê os grupos em que tem
// linha de membro. Sem sessão, o estado volta VAZIO (perfil padrão, zero
// grupos, zero powers) — ninguém vê os grupos de ninguém sem entrar neles.
// ---------------------------------------------------------------------------
async function loadState(ctx: Ctx, currentUserId?: string | null): Promise<StateResponse> {
    const [
    profileRows,
    groupRows,
    roleRows,
    memberRows,
    memberRoleRows,
    roomRows,
    roomTagRows,
    voiceRows,
    userGrantRows,
    categoryRows,
    eventRows,
    eventRsvpRows,
    memberProfileRows,
    userNoteRows,
    friendNicknameRows,
    userGroupSettingRows,
    userRoomSettingRows,
    userRoomReadRows,
    groupFolderRows,
    groupFolderItemRows,
    userBlockRows,
    notificationRows,
    botMembershipRows,
    devAppRows,
    devActivityRows,
    userNameRows,
    lastMessageRows,
    userBannerRows,
    myOwnedBannerRows,
    roomOverrideRows,
    serverRuleRows,
    onboardingQuestionRows,
    onboardingAnswerRows,
    onboardingResponseRows,
  ] = await Promise.all([
    db.select().from(schema.profile),
    db.select().from(schema.groups).orderBy(asc(schema.groups.sort), asc(schema.groups.createdAt)),
    db.select().from(schema.roles),
    db.select().from(schema.members).orderBy(asc(schema.members.sort)),
    db.select().from(schema.memberRoles),
    db.select().from(schema.rooms).orderBy(asc(schema.rooms.sort)),
    db.select().from(schema.roomTags),
    db.select().from(schema.voiceParticipants),
    db.select({ id: schema.users.id, powersFree: schema.users.powersFree }).from(schema.users),
    db.select().from(schema.roomCategories).orderBy(asc(schema.roomCategories.sort)),
    db.select().from(schema.groupEvents).orderBy(asc(schema.groupEvents.startsAt)),
    db.select().from(schema.eventRsvps),
    db.select().from(schema.memberProfiles),
    db.select().from(schema.userNotes),
    db.select().from(schema.friendNicknames),
    db.select().from(schema.userGroupSettings),
    db.select().from(schema.userRoomSettings),
    db.select().from(schema.userRoomRead),
    db.select().from(schema.groupFolders).orderBy(asc(schema.groupFolders.sort)),
    db.select().from(schema.groupFolderItems).orderBy(asc(schema.groupFolderItems.sort)),
    db.select().from(schema.userBlocks),
    db
      .select()
      .from(schema.notifications)
      .orderBy(desc(schema.notifications.createdAt)),
    db.select().from(schema.botMemberships),
    db.select().from(schema.devApps),
    db.select().from(schema.devAppActivities).orderBy(asc(schema.devAppActivities.createdAt)),
    db.select({ id: schema.users.id, displayName: schema.users.displayName }).from(schema.users),
    db
      .select({ roomId: schema.messages.roomId, last: max(schema.messages.createdAt) })
      .from(schema.messages)
      .groupBy(schema.messages.roomId),
    // Banner/"sobre mim" por usuário (migração 0022), cor/glow do nome,
    // peão e status por usuário (migração 0035) e banners possuídos
    // pela conta que pede o estado (tabela owned_banners).
    db.select({ id: schema.users.id, bannerUrl: schema.users.bannerUrl, about: schema.users.about, avatarUrl: schema.users.avatarUrl, nickCode: schema.users.nickCode, pawnFx: schema.users.pawnFx, statusText: schema.users.statusText }).from(schema.users),
    currentUserId
      ? db.select().from(schema.ownedBanners).where(eq(schema.ownedBanners.userId, currentUserId))
      : Promise.resolve([] as (typeof schema.ownedBanners.$inferSelect)[]),
    // Permissões por canal (1.0.16 — P0-1/P0-7): carregadas em lote
    // para filtrar as salas sem viewChannel e expor myPermissions por
    // sala (ver o map de rooms abaixo). As da categoria não entram
    // aqui: o canal sincronizado já carrega a cópia delas.
    db.select().from(schema.roomOverrides),
    // Regras do servidor (1.0.16 — P0-8, Pacote 4): carregadas em lote
    // para expor a lista por grupo no estado (a barra de aceite e a
    // tela de regras leem daqui; sem regra, não há gate).
    db.select().from(schema.serverRules).orderBy(asc(schema.serverRules.position)),
    // Onboarding (1.0.16 — Pacote 9, P1-1): perguntas, respostas e as
    // respostas dadas por cada conta — carregadas em lote para expor
    // por grupo no estado (o fluxo de entrada e a aba "Canais e
    // Cargos" leem daqui).
    db.select().from(schema.onboardingQuestions).orderBy(asc(schema.onboardingQuestions.position)),
    db.select().from(schema.onboardingAnswers).orderBy(asc(schema.onboardingAnswers.position)),
    db.select().from(schema.onboardingResponses),
  ]);
  // Admin do app (1.0.9): vê todos os grupos; nos que não criou, é
  // invisível — a linha dele é filtrada da lista de membros, da voz e
  // das contagens (ver visibleMemberCount). O criador de cada grupo
  // vem de groups.created_by, com fallback para a linha do fundador.
  const adminUserId = await appAdminUserId();
  const viewerIsAppAdmin = !!currentUserId && adminUserId === currentUserId;
  const creatorByGroup = new Map<string, string | null>();
  for (const g of groupRows) {
    creatorByGroup.set(g.id, g.createdBy ?? null);
  }
  if (groupRows.some((g) => !g.createdBy)) {
    const founderRows = memberRows.filter((m) => m.name.endsWith(" (Fundador)") && m.userId);
    for (const g of groupRows) {
      if (creatorByGroup.get(g.id)) continue;
      const founder = founderRows.find((m) => m.groupId === g.id);
      creatorByGroup.set(g.id, founder?.userId ?? memberRows.find((m) => m.groupId === g.id)?.userId ?? null);
    }
  }
  const roomGroupById = new Map(roomRows.map((r) => [r.id, r.groupId]));
  const isHiddenInGroup = (groupId: string, memberUserId: string | null): boolean =>
    !!adminUserId && memberUserId === adminUserId && creatorByGroup.get(groupId) !== adminUserId;
  // Ocupantes da voz por sala (só os frescos — lastSeen dentro da janela
  // de 25s; o heartbeat do useVoice mantém o lastSeen atualizado).
  const voiceCutoff = Date.now() - VOICE_STALE_MS;
  const voiceByRoom = new Map<string, { peerId: string; displayName: string; pawn: string; muted: boolean; sharing: boolean; video: boolean; userId: string | null }[]>();
  for (const v of voiceRows) {
    if (v.lastSeen < voiceCutoff) continue;
    // Admin invisível não aparece na voz dos grupos que não criou.
    if (isHiddenInGroup(roomGroupById.get(v.roomId) ?? "", v.userId ?? null)) continue;
    const list = voiceByRoom.get(v.roomId) ?? [];
    list.push({ peerId: v.peerId, displayName: v.displayName, pawn: v.pawn, muted: v.muted === 1, sharing: v.sharing === 1, video: v.video === 1, userId: v.userId ?? null });
    voiceByRoom.set(v.roomId, list);
  }
  // Início da sessão de voz por sala (1.0.16 — Pacote 5): reconcilia o
  // mapa em memória com as linhas frescas — sala sem participante
  // fresco apaga o registro (cobre o crash sem voiceLeave, já que o
  // heartbeat para e a próxima leitura encontra a sala vazia).
  const freshVoiceRoomIds = new Set<string>();
  for (const v of voiceRows) if (v.lastSeen >= voiceCutoff) freshVoiceRoomIds.add(v.roomId);
  for (const roomId of [...voiceSessionStartedAt.keys()]) {
    if (!freshVoiceRoomIds.has(roomId)) voiceSessionStartedAt.delete(roomId);
  }

  // Só os grupos em que a conta tem linha de membro são visíveis. Sem
  // conta, nenhum grupo é visível (nem o perfil/powers globais). O admin
  // do app vê TODOS os grupos (fiscalização — ghostView quando não é
  // membro).
  const visibleGroupIds = currentUserId
    ? new Set(memberRows.filter((m) => m.userId === currentUserId).map((m) => m.groupId))
    : new Set<string>();
  if (viewerIsAppAdmin) {
    for (const g of groupRows) visibleGroupIds.add(g.id);
  }
  const visibleGroups = groupRows.filter((g) => visibleGroupIds.has(g.id));

  // Contas com o grant dos 100 primeiros (para o selo no card de perfil
  // de qualquer membro, não só de quem pede o estado).
  const grantedUserIds = new Set(userGrantRows.filter((u) => u.powersFree === 1).map((u) => u.id));

  // Menus de contexto (1.0.6): tabelas de apoio indexadas para o estado.
  const userNameById = new Map(userNameRows.map((u) => [u.id, u.displayName]));
  // Banner/"sobre mim" por usuário (migração 0022): banner e about de
  // cada conta, para o perfil próprio e o banner de cada membro. Desde
  // a 0035 o mesmo select traz também nickCode/pawnFx/statusText por
  // usuário — o mapa é a fonte única desses campos no estado.
  const userBannerById = new Map(userBannerRows.map((u) => [u.id, u]));
  // Avatar da conta por usuário (1.0.15): fallback quando não há avatar
  // por servidor (member_profiles.avatar_url) para a linha.
  const userAvatarById = new Map(userBannerRows.map((u) => [u.id, u.avatarUrl ?? null]));
  // Banners (1.0.14): todos os 85 do catálogo, liberados de graça
  // para TODOS os usuários — a posse é virtual (ver
  // effectiveOwnedBanners); as linhas de owned_banners só registram
  // os banners que cada um já "pegou" na loja.
  const myOwnedBanners = [...new Set([...ALL_BANNER_IDS, ...myOwnedBannerRows.map((r) => r.bannerId)])];
  const serverProfileByKey = new Map(memberProfileRows.map((p) => [`${p.groupId}:${p.userId}`, p]));
  const myNotesByTarget = new Map(
    userNoteRows.filter((n) => n.ownerId === currentUserId).map((n) => [n.targetUserId, n.note]),
  );
  const myFriendNicknames = new Map(
    friendNicknameRows.filter((n) => n.ownerId === currentUserId).map((n) => [n.friendUserId, n.nickname]),
  );
  const myGroupSettingByGroup = new Map(
    userGroupSettingRows.filter((s) => s.userId === currentUserId).map((s) => [s.groupId, s]),
  );
  const myRoomMuted = new Map(
    userRoomSettingRows.filter((s) => s.userId === currentUserId).map((s) => [s.roomId, s.muted === 1]),
  );
  // Opt-in de spoiler por sala (1.0.16 — Pacote 9, P1-7): sem linha,
  // o usuário ainda não viu o aviso do canal com spoiler.
  const myRoomSpoilerOptIn = new Map(
    userRoomSettingRows.filter((s) => s.userId === currentUserId).map((s) => [s.roomId, s.spoilerOptIn === 1]),
  );
  const myRoomRead = new Map(
    userRoomReadRows.filter((s) => s.userId === currentUserId).map((s) => [s.roomId, s.lastReadAt]),
  );
  const lastMessageByRoom = new Map(lastMessageRows.map((r) => [r.roomId, r.last ?? null]));
  // Contagem de não lidas por sala (1.0.16 — Pacote 5, faixa "N
  // mensagens novas desde HH:MM"): só para as salas com algo não lido,
  // e só até 101 linhas (cap — o cliente mostra "99+" acima de 100).
  // Mensagem efêmera de bot para outro usuário não conta para mim.
  const unreadCountByRoom = new Map<string, number>();
  if (currentUserId) {
    for (const r of roomRows) {
      const lastAt = lastMessageByRoom.get(r.id) ?? null;
      const lastRead = myRoomRead.get(r.id);
      if (lastAt === null) continue;
      if (lastRead !== undefined && lastAt <= lastRead) continue;
      const rows = await db
        .select({ id: schema.messages.id })
        .from(schema.messages)
        .where(
          and(
            eq(schema.messages.roomId, r.id),
            lastRead !== undefined ? gt(schema.messages.createdAt, lastRead) : undefined,
            or(isNull(schema.messages.ephemeralTo), eq(schema.messages.ephemeralTo, currentUserId)),
          ),
        )
        .limit(101);
      unreadCountByRoom.set(r.id, rows.length);
    }
  }
  const rsvpsByEvent = new Map<string, typeof eventRsvpRows>();
  for (const r of eventRsvpRows) {
    const list = rsvpsByEvent.get(r.eventId) ?? [];
    list.push(r);
    rsvpsByEvent.set(r.eventId, list);
  }
  // Apps do grupo (mesma regra de listGroupActivities): atividades das
  // aplicações cujo bot está instalado no grupo.
  const devAppById = new Map(devAppRows.map((a) => [a.id, a]));
  const activitiesByApp = new Map<string, typeof devActivityRows>();
  for (const a of devActivityRows) {
    const list = activitiesByApp.get(a.appId) ?? [];
    list.push(a);
    activitiesByApp.set(a.appId, list);
  }
  const appsByGroup = new Map<string, { appId: string; name: string; iconUrl: string | null; activities: { id: string; name: string; description: string; url: string }[] }[]>();
  for (const m of botMembershipRows) {
    const app = devAppById.get(m.appId);
    if (!app) continue;
    const list = appsByGroup.get(m.groupId) ?? [];
    list.push({
      appId: app.id,
      name: app.name,
      iconUrl: app.iconUrl ?? null,
      activities: (activitiesByApp.get(app.id) ?? []).map((a) => ({
        id: a.id,
        name: a.name,
        description: a.description,
        url: a.url,
      })),
    });
    appsByGroup.set(m.groupId, list);
  }

  const prof = profileRows[0];
  // Banner/"sobre mim" POR USUÁRIO (migração 0022): vêm da linha users
  // da conta que pede o estado — nunca mais da linha global profile
  // (que fica como legado sem uso). Sem sessão: null / lista vazia.
  const myUserBanner = currentUserId ? userBannerById.get(currentUserId) : undefined;
  // Foto POR USUÁRIO (1.0.15, migração 0025): só a linha users.avatar_url
  // da conta que pede o estado — nunca mais a linha global profile
  // (mesmo precedente da 0022 para banner/"sobre mim"): a linha global
  // não pode ser atribuída a nenhuma conta — quem trocava a foto por
  // último vencia para todo mundo. Conta sem foto própria → null (o
  // cliente mostra o avatar padrão determinístico).
  const myUserAvatar = currentUserId ? userAvatarById.get(currentUserId) : undefined;
  const profile: StateResponse["profile"] = !currentUserId
    ? { coins: 0, lifetimeActive: true, equippedMagic: null, theme: "dark", nickCode: null, statusText: null, pawnFx: null, avatarUrl: null, bannerUrl: null, about: null, ownedBanners: [] }
    : prof
      ? {
          coins: prof.coins,
          lifetimeActive: prof.lifetimeActive === 1,
          equippedMagic: prof.equippedMagic,
          theme: prof.theme,
          nickCode: myUserBanner?.nickCode ?? null,
          statusText: myUserBanner?.statusText ?? null,
          pawnFx: myUserBanner?.pawnFx ?? null,
          avatarUrl: myUserAvatar ?? null,
          bannerUrl: myUserBanner?.bannerUrl ?? null,
          about: myUserBanner?.about ?? null,
          ownedBanners: myOwnedBanners,
        }
      : { coins: 0, lifetimeActive: true, equippedMagic: null, theme: "dark", nickCode: null, statusText: null, pawnFx: null, avatarUrl: null, bannerUrl: null, about: null, ownedBanners: myOwnedBanners };

  const groups: StateResponse["groups"] = await Promise.all(
    visibleGroups.map(async (g) => {
    const groupRoles = [...roleRows.filter((t) => t.groupId === g.id)].sort((a, b) => a.position - b.position);
    const rolesById = new Map(groupRoles.map((r) => [r.id, { color: r.color, position: r.position }]));
    const adminRoleIds = new Set(groupRoles.filter((t) => t.name === "Admin").map((t) => t.id));
    const myMemberRow = currentUserId
      ? memberRows.find((m) => m.groupId === g.id && m.userId === currentUserId)
      : undefined;
    const myRoleIds = myMemberRow
      ? memberRoleRows
          .filter((mt) => mt.groupId === g.id && mt.memberId === myMemberRow.id)
          .map((mt) => mt.roleId)
      : [];
    // Permissões de canal resolvidas para quem pede o estado (1.0.16
    // — P0-1/P0-7): o Administrador (cargo ou admin do app) ignora as
    // sobrescritas; sem sessão o grupo nem é visível, então o mapa
    // fica vazio.
    const myServerPerms = currentUserId ? await memberPermissions(currentUserId, g.id) : new Set<RolePermission>();
    const myAdminBypass = viewerIsAppAdmin || myServerPerms.has("administrator");
    const groupRoomRows = roomRows.filter((r) => r.groupId === g.id);
    const myRoomPerms = currentUserId
      ? resolveChannelPermissionsBulk(groupRoomRows, roomOverrideRows, myRoleIds, currentUserId, myServerPerms, myAdminBypass)
      : new Map<string, Set<RolePermission>>();
    const myGroupSetting = myGroupSettingByGroup.get(g.id);
    const myProfile = currentUserId ? serverProfileByKey.get(`${g.id}:${currentUserId}`) : undefined;
    return {
      id: g.id,
      name: g.name,
      icon: g.icon,
      unlocked: g.unlocked === 1,
      inviteCode: g.inviteCode,
      isSupreme: g.isSupreme === 1,
      // Convite personalizado (1.0.16 — Pacote 10, P1-14).
      vanityCode: g.vanityCode ?? null,
      // Colapso de categorias sincronizado (1.0.16 — Pacote 10,
      // P1-17): as categorias que EU recolhi neste grupo.
      collapsedCategoryIds: parseStringArray(myGroupSetting?.collapsedCategories ?? null),
      // Perfil do servidor (1.0.16 — P0-13).
      description: g.description ?? null,
      bannerColor: g.bannerColor ?? null,
      features: parseGroupFeatures(g.features),
      // Segurança (1.0.16 — Pacote 3): canal de alerta.
      alertChannelId: g.alertChannelId ?? null,
      // Regras do servidor + nível de verificação (1.0.16 — P0-8/P0-9,
      // Pacote 4): canal das regras, nível 0–3 e a lista de regras do
      // grupo em ordem (vazia = sem gate de aceite).
      rulesChannelId: g.rulesChannelId ?? null,
      verificationLevel: g.verificationLevel ?? 0,
      rules: serverRuleRows
        .filter((r) => r.groupId === g.id)
        .map((r) => ({ id: r.id, position: r.position, text: r.text })),
      // Tag do servidor + Engajamento (1.0.16 — migração 0031, Pacote 7).
      tag:
        g.tagName && g.tagName.trim()
          ? { name: g.tagName, badge: g.tagBadge ?? "", color: g.tagColor ?? "#99aab5" }
          : null,
      defaultNotifications: (g.defaultNotifications === "mentions" || g.defaultNotifications === "none"
        ? g.defaultNotifications
        : "all") as "all" | "mentions" | "none",
      afkChannelId: g.afkChannelId ?? null,
      afkTimeoutMinutes: g.afkTimeoutMinutes ?? 15,
      // Onboarding + solicitação de entrada + boas-vindas (1.0.16 —
      // Pacote 9): modo de entrada, canais de boas-vindas/sistema,
      // mensagem editável, canais padrão e perguntas com as minhas
      // respostas. myOnboardingPending = falta responder alguma
      // pergunta obrigatória de antes de entrar (só ela trava o
      // fluxo de entrada; pergunta não-obrigatória pendente não
      // trava — o usuário responde quando quiser na aba Canais e
      // Cargos).
      joinMode: (g.joinMode === "request" ? "request" : "invite_only") as "invite_only" | "request",
      welcomeChannelId: g.welcomeChannelId ?? null,
      systemChannelId: g.systemChannelId ?? null,
      welcomeMessage: g.welcomeMessage ?? null,
      defaultChannels: parseStringArray(g.defaultChannels),
      onboardingQuestions: onboardingQuestionRows
        .filter((q) => q.groupId === g.id)
        .map((q) => ({
          id: q.id,
          question: q.question,
          askBeforeJoin: q.askBeforeJoin === 1,
          allowMultiple: q.allowMultiple === 1,
          required: q.required === 1,
          position: q.position,
          answers: onboardingAnswerRows
            .filter((a) => a.questionId === q.id)
            .map((a) => ({
              id: a.id,
              label: a.label,
              emoji: a.emoji ?? "",
              channelIds: parseStringArray(a.channelIds),
              roleIds: parseStringArray(a.roleIds),
              position: a.position,
            })),
          myAnswerIds: currentUserId
            ? parseStringArray(
                onboardingResponseRows.find(
                  (r) => r.groupId === g.id && r.userId === currentUserId && r.questionId === q.id,
                )?.answerIds ?? null,
              )
            : [],
        })),
      myOnboardingPending: currentUserId
        ? onboardingQuestionRows
            .filter((q) => q.groupId === g.id && q.askBeforeJoin === 1 && q.required === 1)
            .some((q) => {
              const mine = onboardingResponseRows.find(
                (r) => r.groupId === g.id && r.userId === currentUserId && r.questionId === q.id,
              );
              return !mine || parseStringArray(mine.answerIds).length === 0;
            })
        : false,
      // Tags legadas derivadas dos cargos (compat): a cor volta para o
      // nome antigo quando conhecida; hex fora do mapa vira "sky".
      tags: groupRoles.map((t) => ({ id: t.id, name: t.name, color: HEX_TO_TAG_COLOR[t.color.toLowerCase()] ?? "sky" })),
      roles: groupRoles.map((t) => ({
        id: t.id,
        name: t.name,
        color: t.color,
        position: t.position,
        hoist: t.hoist === 1,
        mentionable: t.mentionable === 1,
        permissions: parseRolePermissions(t.permissions),
      })),
      createdBy: creatorByGroup.get(g.id) ?? null,
      ghostView: viewerIsAppAdmin && !myMemberRow,
      members: memberRows
        .filter((m) => m.groupId === g.id)
        // Admin invisível: a linha dele não aparece nos grupos que ele
        // não criou — para todo mundo, inclusive para ele mesmo.
        .filter((m) => !isHiddenInGroup(g.id, m.userId ?? null))
        .map((m) => {
          // Apelido por servidor vale na exibição: member_profiles
          // (deste grupo + conta dona da linha) sobrepõe members.name.
          const serverNick = m.userId ? serverProfileByKey.get(`${g.id}:${m.userId}`)?.nickname : undefined;
          const memberRoleIds = memberRoleRows
            .filter((mt) => mt.groupId === g.id && mt.memberId === m.id)
            .map((mt) => mt.roleId);
          return {
            id: m.id,
            // Com a conta no pedido, só a linha daquela conta é "eu" — as
            // linhas dos outros usuários nunca aparecem como isSelf, mesmo
            // que o isSelf gravado seja 1 (linha legada "me" de outro dono).
            name: serverNick ?? m.name,
            baseName: m.name,
            pawn: m.pawn,
            magic: m.magic,
            isSelf: currentUserId ? m.userId === currentUserId : m.isSelf === 1,
            userId: m.userId ?? null,
            tagIds: memberRoleIds,
            roleIds: memberRoleIds,
            highestRoleColor: highestRoleColor(memberRoleIds, rolesById),
            temporary: m.temporary === 1,
            canEditTags: m.canEditTags === 1,
            // Castigo (1.0.16 — P0-4): só o valor ainda válido — o
            // expirado vira null aqui (expiração automática na leitura).
            timeoutUntil: m.timeoutUntil !== null && m.timeoutUntil !== undefined && m.timeoutUntil > Date.now() ? m.timeoutUntil : null,
            powersFree: m.userId ? grantedUserIds.has(m.userId) : false,
            // Banner do perfil do membro (migração 0022): o banner da
            // conta dona da linha; null sem banner ou sem dono.
            bannerUrl: m.userId ? (userBannerById.get(m.userId)?.bannerUrl ?? null) : null,
            // Cor/glow do nome e peão POR USUÁRIO (migração 0035): o
            // código da conta dona da linha; null sem escolha (conta
            // nova recebe um sorteado no cadastro).
            nickCode: m.userId ? (userBannerById.get(m.userId)?.nickCode ?? null) : null,
            pawnFx: m.userId ? (userBannerById.get(m.userId)?.pawnFx ?? null) : null,
            // Foto do membro (1.0.15): avatar por servidor vence, senão
            // o avatar da conta; null sem foto ou sem dono.
            avatarUrl: m.userId ? (serverProfileByKey.get(`${g.id}:${m.userId}`)?.avatarUrl ?? userAvatarById.get(m.userId) ?? null) : null,
            // Rich Presence (Fase 4, em memória): a linha de bot (userId
            // null) nunca tem presença na v1.
            presence: (m.userId ? getPresence(m.userId) : null) as Presence | null,
            verificationCode: m.userId ? verificationCodeFor(m.userId) : null,
            note: m.userId ? (myNotesByTarget.get(m.userId) ?? null) : null,
            // Regras do servidor (1.0.16 — P0-8, Pacote 4): aceite das
            // regras e verificação manual do membro.
            rulesAccepted: m.rulesAccepted === 1,
            verified: m.verified === 1,
            friendNickname: m.userId ? (myFriendNicknames.get(m.userId) ?? null) : null,
          };
        }),
      rooms: groupRoomRows
        // 1.0.16 (P0-1): o canal sem viewChannel para quem pede o
        // estado NÃO aparece na lista (regra do Discord — canal
        // privado some em vez de mostrar bloqueado). Sem sobrescritas
        // todo mundo tem viewChannel por padrão, então nada muda para
        // os grupos existentes.
        .filter((r) => currentUserId !== null && currentUserId !== undefined && (myRoomPerms.get(r.id)?.has("viewChannel") ?? false))
        .map((r) => {
          const lastAt = lastMessageByRoom.get(r.id) ?? null;
          const lastRead = myRoomRead.get(r.id);
          const perms = myRoomPerms.get(r.id) ?? new Set<RolePermission>();
          return {
            id: r.id,
            name: r.name,
            restricted: r.restricted === 1,
            allowedTagIds: roomTagRows.filter((rt) => rt.roomId === r.id).map((rt) => rt.tagId),
            voice: voiceByRoom.get(r.id) ?? [],
            categoryId: r.categoryId ?? null,
            muted: myRoomMuted.get(r.id) ?? false,
            lastMessageAt: lastAt,
            // Sem linha de leitura e com mensagens => não lida; sem
            // mensagens => lida; senão, compara com a última leitura.
            unread: lastAt === null ? false : lastRead === undefined ? true : lastAt > lastRead,
            lastReadAt: lastRead ?? null,
            unreadCount: unreadCountByRoom.get(r.id) ?? 0,
            voiceStartedAt: voiceSessionStartedAt.get(r.id) ?? null,
            // 1.0.16 (P0-15/P0-10/P1-7/P0-7).
            type: parseRoomType(r.type),
            slowmodeSeconds: r.slowmodeSeconds,
            isSpoiler: r.isSpoiler === 1,
            permissionsSynced: r.permissionsSynced === 1,
            // 1.0.16 (Pacote 6): assunto + restrição de idade.
            topic: r.topic ?? "",
            isAgeRestricted: r.isAgeRestricted === 1,
            // 1.0.16 (Pacote 9 — P1-7/P1-3): opt-in de spoiler DESTA
            // conta nesta sala, tópico do palco, palco ao vivo e
            // pedidos ligados.
            spoilerOptIn: myRoomSpoilerOptIn.get(r.id) ?? false,
            stageTopic: r.stageTopic ?? "",
            stageLive: r.stageLive === 1,
            stageRequestsEnabled: r.stageRequestsEnabled === 1,
            myPermissions: [...perms].sort(),
          };
        }),
      categories: categoryRows
        .filter((c) => c.groupId === g.id)
        .map((c) => ({ id: c.id, name: c.name, sort: c.sort })),
      events: eventRows
        .filter((e) => e.groupId === g.id)
        .map((e) => {
          const rsvps = rsvpsByEvent.get(e.id) ?? [];
          const mine = currentUserId ? rsvps.find((r) => r.userId === currentUserId) : undefined;
          return {
            id: e.id,
            roomId: e.roomId ?? null,
            name: e.name,
            description: e.description,
            startsAt: e.startsAt,
            kind: (e.kind === "stage" || e.kind === "external" ? e.kind : "voice") as "voice" | "stage" | "external",
            coverImage: e.coverImage ?? null,
            location: e.location ?? null,
            createdBy: e.createdBy,
            createdByName: userNameById.get(e.createdBy) ?? e.createdBy,
            rsvpCount: rsvps.length,
            myRsvp: (mine?.status === "going" || mine?.status === "interested" ? mine.status : "none") as
              | "going"
              | "interested"
              | "none",
          };
        }),
      apps: appsByGroup.get(g.id) ?? [],
      isAdmin: myRoleIds.some((t) => adminRoleIds.has(t)),
      mySettings: {
        mutedUntil: myGroupSetting?.mutedUntil ?? null,
        // Notificação padrão do grupo (1.0.16 — Pacote 7): sem linha
        // própria, vale o padrão do grupo (o padrão de fábrica é "all",
        // mas o admin pode mudar o padrão do grupo em Engajamento).
        notifications: (myGroupSetting
          ? myGroupSetting.notifications === "mentions" || myGroupSetting.notifications === "none"
            ? myGroupSetting.notifications
            : "all"
          : g.defaultNotifications === "mentions" || g.defaultNotifications === "none"
            ? g.defaultNotifications
            : "all") as "all" | "mentions" | "none",
        hideMutedChannels: (myGroupSetting?.hideMutedChannels ?? 0) === 1,
        // Supressão de pings de cargo (1.0.16 — Pacote 9, P1-8).
        suppressRoleMentions: (myGroupSetting?.suppressRoleMentions ?? 0) === 1,
      },
      myServerProfile: {
        nickname: myProfile?.nickname ?? null,
        avatarUrl: myProfile?.avatarUrl ?? null,
      },
    };
  }),
  );

  const ownedIds = currentUserId ? [...(await effectiveOwnedMagics(currentUserId))] : [];
  const ownedSet = new Set(ownedIds);
  const powersFree = await userHasPowersFree(currentUserId);
  // LGPD: a linha da conta logada decide o gate de consentimento e o
  // registro exibido em Configurações → Privacidade. Sem sessão, não há
  // conta — o gate fica desligado e o consentimento é null.
  const lgpdUser = currentUserId
    ? ((await db.select().from(schema.users).where(eq(schema.users.id, currentUserId)))[0] ?? null)
    : null;
  const collections = COLLECTIONS.map((c) => {
    const ownedCount = c.requiredIds.filter((id) => ownedSet.has(id)).length;
    return {
      id: c.id,
      name: c.name,
      icon: c.icon,
      desc: c.desc,
      requiredIds: c.requiredIds,
      total: c.requiredIds.length,
      ownedCount,
      unlocked: ownedCount >= c.requiredIds.length,
      examples: c.examples,
    };
  });

  return {
    profile,
    groups,
    ownedMagics: ownedIds,
    collections,
    powersFree,
    bannersFree: true, // 1.0.14: os 85 banners são grátis para TODOS (não só o admin).
    isAppAdmin: viewerIsAppAdmin,
    needsLgpdConsent: needsLgpdConsent(lgpdUser),
    lgpd: {
      policyVersion: LGPD_POLICY_VERSION,
      dpoName: DPO_NAME,
      dpoEmail: DPO_EMAIL,
      consent: lgpdConsentInfo(lgpdUser),
    },
    // Menus de contexto (1.0.6): sem sessão, tudo vazio.
    myVerificationCode: currentUserId ? verificationCodeFor(currentUserId) : "",
    folders: currentUserId
      ? groupFolderRows
          .filter((f) => f.userId === currentUserId)
          .map((f) => ({
            id: f.id,
            name: f.name,
            sort: f.sort,
            // Cor da pasta (1.0.16 — Pacote 10, P1-16): hex ou null.
            color: f.color ?? null,
            groupIds: groupFolderItemRows.filter((i) => i.folderId === f.id).map((i) => i.groupId),
          }))
      : [],
    blockedUserIds: currentUserId
      ? userBlockRows.filter((b) => b.blockerId === currentUserId && b.kind === "block").map((b) => b.blockedUserId)
      : [],
    ignoredUserIds: currentUserId
      ? userBlockRows.filter((b) => b.blockerId === currentUserId && b.kind === "ignore").map((b) => b.blockedUserId)
      : [],
    notifications: currentUserId
      ? notificationRows
          .filter((n) => n.userId === currentUserId && n.status === "pending")
          .slice(0, 20)
          .map((n) => ({ id: n.id, kind: n.kind, payload: n.payload, status: n.status, createdAt: n.createdAt }))
      : [],
  };
}

async function getProfileRow(ctx: Ctx) {
    const rows = await db.select().from(schema.profile);
  return rows[0] ?? null;
}

// Pedido de amizade (regra única, usada pelo envio por nome de usuário
// e pelo botão "Adicionar amigo" do perfil/lista, que envia por id):
// recusa a si mesmo, pedido duplicado (qualquer direção) e quem já é
// amigo. O erro é o mesmo nos dois caminhos.
async function createFriendRequest(
  me: typeof schema.users.$inferSelect,
  target: typeof schema.users.$inferSelect,
): Promise<{ ok: true; toDisplayName: string }> {
  if (target.id === me.id) throw new Error("Você não pode adicionar a si mesmo como amigo.");
  // Bloqueio: quem foi bloqueado não consegue pedir amizade.
  await requireNotBlockedBy(target.id, me.id);
  const existing = await db.select().from(schema.friendships).where(
    or(
      and(eq(schema.friendships.requesterId, me.id), eq(schema.friendships.addresseeId, target.id)),
      and(eq(schema.friendships.requesterId, target.id), eq(schema.friendships.addresseeId, me.id)),
    ),
  );
  const row = existing[0];
  if (row?.status === "accepted") throw new Error("Vocês já são amigos.");
  if (row) throw new Error("Já existe um pedido de amizade entre vocês.");
  await db.insert(schema.friendships).values({ requesterId: me.id, addresseeId: target.id, status: "pending", createdAt: Date.now() });
  return { ok: true as const, toDisplayName: target.displayName };
}

// ---------------------------------------------------------------------------
// Accounts & sessions (real auth: salted SHA-256 password hashes, opaque
// session tokens stored server-side, 30-day expiry)
// ---------------------------------------------------------------------------
// A sessão dura 30 dias contados da ÚLTIMA ATIVIDADE, não do login: quem
// usa o app com frequência nunca é deslogado por expiração. A renovação
// só acontece quando faltam menos de 15 dias (metade do TTL), então um uso
// normal gera no máximo um UPDATE por 15 dias por sessão — nada a cada
// requisição. A regra continua sendo 30 dias: uma conta parada por 30
// dias seguidos expira de verdade e precisa logar de novo.
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_RENEW_MS = SESSION_TTL_MS / 2;

const accountShape = z.object({
  id: z.string(),
  username: z.string(),
  email: z.string().nullable(),
  displayName: z.string(),
  provider: z.enum(["password", "google"]),
  createdAt: z.string(),
});
type Account = z.infer<typeof accountShape>;
const authResponse = z.object({ token: z.string(), account: accountShape });
type AuthResponse = z.infer<typeof authResponse>;
const sessionResponse = z.object({ account: accountShape.nullable() });

function toAccount(u: typeof schema.users.$inferSelect): Account {
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    displayName: u.displayName,
    provider: u.provider,
    createdAt: new Date(u.createdAt).toISOString(),
  };
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomHex(16);
  return `${salt}$${await sha256Hex(`${salt}:${password}`)}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, expected] = stored.split("$");
  if (!salt || !expected) return false;
  return (await sha256Hex(`${salt}:${password}`)) === expected;
}

async function createSession(userId: string): Promise<string> {
    const now = Date.now();
  const token = randomHex(32);
  await db.insert(schema.sessions).values({ token, userId, createdAt: now, expiresAt: now + SESSION_TTL_MS });
  return token;
}

async function userForToken(ctx: Ctx, token: string): Promise<typeof schema.users.$inferSelect | null> {
    const sessions = await db.select().from(schema.sessions).where(eq(schema.sessions.token, token));
  const session = sessions[0];
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    await db.delete(schema.sessions).where(eq(schema.sessions.token, token));
    return null;
  }
  // Renovação deslizante (ver SESSION_TTL_MS acima): a sessão só é
  // estendida quando já está na segunda metade da vida, então o custo é
  // de no máximo um UPDATE por 15 dias por sessão ativa. Toda ação
  // autenticada passa por aqui (getSession e requireUser), então tanto o
  // app aberto há semanas quanto o relançamento renovam.
  if (session.expiresAt - Date.now() < SESSION_RENEW_MS) {
    await db
      .update(schema.sessions)
      .set({ expiresAt: Date.now() + SESSION_TTL_MS })
      .where(eq(schema.sessions.token, token));
  }
  const users = await db.select().from(schema.users).where(eq(schema.users.id, session.userId));
  return users[0] ?? null;
}

// ---------------------------------------------------------------------------
// Privacidade (modelo Discord): entrar num grupo só criando ou por convite.
// Estas funções são o portão de todas as ações de grupo/sala: sem sessão
// válida não há identidade; sem linha de membro naquele grupo não há
// acesso — nem leitura, nem escrita, nem voz.
// ---------------------------------------------------------------------------
type UserRow = typeof schema.users.$inferSelect;

async function requireUser(ctx: Ctx, token?: string | null): Promise<UserRow> {
  if (!token) throw new Error("Sessão expirada. Faça login de novo.");
  const user = await userForToken(ctx, token);
  if (!user) throw new Error("Sessão expirada. Faça login de novo.");
  return user;
}

// A linha de membro da conta no grupo — ou o erro, sem revelar se o grupo
// existe para quem não é membro (o grupo em si é devolvido como "não
// encontrado" quando a sala não existe; aqui o grupo existe e a conta não
// é membro).
async function requireGroupMember(userId: string, groupId: string): Promise<MemberRow> {
  const group = (await db.select().from(schema.groups).where(eq(schema.groups.id, groupId)))[0];
  if (!group) throw new Error("Grupo não encontrado.");
  const row = (
    await db
      .select()
      .from(schema.members)
      .where(and(eq(schema.members.groupId, groupId), eq(schema.members.userId, userId)))
  )[0];
  if (!row) throw new Error("Você não é membro deste grupo.");
  return row;
}

async function requireRoomMember(userId: string, roomId: string): Promise<{ groupId: string; member: MemberRow }> {
  const room = (await db.select().from(schema.rooms).where(eq(schema.rooms.id, roomId)))[0];
  if (!room) throw new Error("Sala não encontrada.");
  const member = await requireGroupMember(userId, room.groupId);
  return { groupId: room.groupId, member };
}

// Leitura fantasma do admin do app (1.0.9 — fiscalização): nos grupos
// que ele NÃO criou, o admin do app lê salas/mensagens/voz mesmo sem
// linha de membro (ghost: true, member null). Escrita continua exigindo
// ser membro — só as actions de LEITURA usam este helper.
async function requireRoomMemberOrGhost(
  userId: string,
  roomId: string,
): Promise<{ groupId: string; member: MemberRow | null; ghost: boolean }> {
  const room = (await db.select().from(schema.rooms).where(eq(schema.rooms.id, roomId)))[0];
  if (!room) throw new Error("Sala não encontrada.");
  const member = (
    await db
      .select()
      .from(schema.members)
      .where(and(eq(schema.members.groupId, room.groupId), eq(schema.members.userId, userId)))
  )[0];
  if (member) return { groupId: room.groupId, member, ghost: false };
  if (await isInvisibleAdminInGroup(userId, room.groupId)) {
    return { groupId: room.groupId, member: null, ghost: true };
  }
  throw new Error("Você não é membro deste grupo.");
}

// Acesso à voz (1.0.6): salas de chamada 1:1 têm id "call-<callId>" e
// não pertencem a nenhum grupo — o acesso é pela chamada (status
// "accepted", caller ou callee). Qualquer outra sala segue a regra de
// membro do grupo. Usado por voiceJoin/heartbeat/leave/participants e
// signalSend/signalPoll.
async function requireVoiceAccess(userId: string, roomId: string): Promise<{ groupId: string | null }> {
  if (roomId.startsWith("call-")) {
    const callId = roomId.slice("call-".length);
    const call = (await db.select().from(schema.calls).where(eq(schema.calls.id, callId)))[0];
    if (!call) throw new Error("Chamada não encontrada.");
    if (call.status !== "accepted") throw new Error("A chamada ainda não foi aceita.");
    if (call.callerId !== userId && call.calleeId !== userId) {
      throw new Error("Você não participa desta chamada.");
    }
    return { groupId: null };
  }
  const { groupId } = await requireRoomMember(userId, roomId);
  return { groupId };
}

// Perfil por servidor (1.0.6): upsert da linha (grupo, usuário) com os
// campos passados — os outros campos da linha são preservados.
async function upsertMemberProfile(
  groupId: string,
  userId: string,
  patch: { nickname?: string | null; avatarUrl?: string | null },
): Promise<void> {
  const now = Date.now();
  const existing = (
    await db
      .select()
      .from(schema.memberProfiles)
      .where(and(eq(schema.memberProfiles.groupId, groupId), eq(schema.memberProfiles.userId, userId)))
  )[0];
  if (existing) {
    await db
      .update(schema.memberProfiles)
      .set({ ...patch, updatedAt: now })
      .where(and(eq(schema.memberProfiles.groupId, groupId), eq(schema.memberProfiles.userId, userId)));
    return;
  }
  await db.insert(schema.memberProfiles).values({
    groupId,
    userId,
    nickname: patch.nickname ?? null,
    avatarUrl: patch.avatarUrl ?? null,
    updatedAt: now,
  });
}

// Configurações de um usuário num grupo (1.0.6): upsert preservando os
// campos não passados (silêncio, notificações, esconder silenciados).
async function upsertGroupSettings(
  userId: string,
  groupId: string,
  patch: { mutedUntil?: number | null; notifications?: string; hideMutedChannels?: number; suppressRoleMentions?: number; collapsedCategories?: string },
): Promise<void> {
  const existing = (
    await db
      .select()
      .from(schema.userGroupSettings)
      .where(and(eq(schema.userGroupSettings.userId, userId), eq(schema.userGroupSettings.groupId, groupId)))
  )[0];
  if (existing) {
    await db
      .update(schema.userGroupSettings)
      .set(patch)
      .where(and(eq(schema.userGroupSettings.userId, userId), eq(schema.userGroupSettings.groupId, groupId)));
    return;
  }
  await db.insert(schema.userGroupSettings).values({
    userId,
    groupId,
    mutedUntil: patch.mutedUntil ?? null,
    notifications: patch.notifications ?? "all",
    hideMutedChannels: patch.hideMutedChannels ?? 0,
    suppressRoleMentions: patch.suppressRoleMentions ?? 0,
    collapsedCategories: patch.collapsedCategories ?? "[]",
  });
}

// Só o admin do grupo, com a mensagem de erro da ação que chamou.
async function requireGroupAdmin(userId: string, groupId: string, action: string): Promise<MemberRow> {
  // 1.0.13: o admin do app passa sempre (mesmo fantasma, sem linha de
  // membro) — ver o comentário do bypass acima de appAdminMemberRow.
  if (await isAppAdmin(userId)) return appAdminMemberRow(userId, groupId);
  const member = await requireGroupMember(userId, groupId);
  if (!(await isGroupAdmin(userId, groupId))) {
    throw new Error(`Só o admin do grupo pode ${action}.`);
  }
  return member;
}

// Conta alvo de uma ação entre usuários — ou o erro, sem vazar nada.
async function requireTargetUser(userId: string): Promise<UserRow> {
  const row = (await db.select().from(schema.users).where(eq(schema.users.id, userId)))[0];
  if (!row) throw new Error("Usuário não encontrado.");
  return row;
}

// A linha de membro de uma conta num grupo — ou o erro.
async function requireMemberOfGroup(userId: string, groupId: string): Promise<MemberRow> {
  const row = (
    await db
      .select()
      .from(schema.members)
      .where(and(eq(schema.members.groupId, groupId), eq(schema.members.userId, userId)))
  )[0];
  if (!row) throw new Error("O usuário não é membro deste grupo.");
  return row;
}

// Cascata de exclusão de um grupo (tudo que pertence a ele, incluindo as
// tabelas da 0019): usada pelo deleteGroup (só admin) e pelo leaveGroup
// quando o último membro sai. Não faz broadcast nem sync — quem chama
// decide o que avisar.
async function deleteGroupCascade(groupId: string): Promise<void> {
  const roomIds = (await db.select({ id: schema.rooms.id }).from(schema.rooms).where(eq(schema.rooms.groupId, groupId))).map((r) => r.id);
  if (roomIds.length > 0) {
    await db.delete(schema.messages).where(inArray(schema.messages.roomId, roomIds));
    await db.delete(schema.roomTags).where(inArray(schema.roomTags.roomId, roomIds));
    await db.delete(schema.voiceParticipants).where(inArray(schema.voiceParticipants.roomId, roomIds));
    roomIds.forEach(bumpPresence);
    await db.delete(schema.voiceSignals).where(inArray(schema.voiceSignals.roomId, roomIds));
    await db.delete(schema.typingIndicators).where(inArray(schema.typingIndicators.roomId, roomIds));
    await db.delete(schema.userRoomSettings).where(inArray(schema.userRoomSettings.roomId, roomIds));
    await db.delete(schema.userRoomRead).where(inArray(schema.userRoomRead.roomId, roomIds));
    // 1.0.16 (P0-1): sobrescritas dos canais do grupo.
    await db.delete(schema.roomOverrides).where(inArray(schema.roomOverrides.roomId, roomIds));
  }
  // 1.0.16 (P0-7): sobrescritas das categorias do grupo.
  const categoryIds = (await db.select({ id: schema.roomCategories.id }).from(schema.roomCategories).where(eq(schema.roomCategories.groupId, groupId))).map((c) => c.id);
  if (categoryIds.length > 0) {
    await db.delete(schema.categoryOverrides).where(inArray(schema.categoryOverrides.categoryId, categoryIds));
  }
  await db.delete(schema.memberRoles).where(eq(schema.memberRoles.groupId, groupId));
  await db.delete(schema.roles).where(eq(schema.roles.groupId, groupId));
  await db.delete(schema.groupInvites).where(eq(schema.groupInvites.groupId, groupId));
  // Legado (pré-1.0.9): as tabelas antigas ficam no banco; a cascata
  // limpa as linhas delas também para não deixar lixo órfão.
  await db.delete(schema.memberTags).where(eq(schema.memberTags.groupId, groupId));
  await db.delete(schema.members).where(eq(schema.members.groupId, groupId));
  await db.delete(schema.tags).where(eq(schema.tags.groupId, groupId));
  await db.delete(schema.rooms).where(eq(schema.rooms.groupId, groupId));
  await db.delete(schema.botMemberships).where(eq(schema.botMemberships.groupId, groupId));
  await db.delete(schema.devInteractions).where(eq(schema.devInteractions.groupId, groupId));
  // 1.0.16 (Pacote 7): emojis personalizados do grupo.
  await db.delete(schema.customEmojis).where(eq(schema.customEmojis.groupId, groupId));
  await db.delete(schema.roomCategories).where(eq(schema.roomCategories.groupId, groupId));
  // Eventos do grupo + seus RSVPs (os RSVPs vão antes dos eventos).
  const eventIds = (await db.select({ id: schema.groupEvents.id }).from(schema.groupEvents).where(eq(schema.groupEvents.groupId, groupId))).map((e) => e.id);
  if (eventIds.length > 0) {
    await db.delete(schema.eventRsvps).where(inArray(schema.eventRsvps.eventId, eventIds));
  }
  await db.delete(schema.groupEvents).where(eq(schema.groupEvents.groupId, groupId));
  await db.delete(schema.memberProfiles).where(eq(schema.memberProfiles.groupId, groupId));
  await db.delete(schema.userGroupSettings).where(eq(schema.userGroupSettings.groupId, groupId));
  await db.delete(schema.serverReports).where(eq(schema.serverReports.groupId, groupId));
  // 1.0.16 (P0-2/P0-3): registro de auditoria e banidos morrem com o grupo.
  await db.delete(schema.auditLog).where(eq(schema.auditLog.groupId, groupId));
  await db.delete(schema.groupBans).where(eq(schema.groupBans.groupId, groupId));
  // 1.0.16 (P0-8 — Pacote 4): regras do servidor morrem com o grupo.
  await db.delete(schema.serverRules).where(eq(schema.serverRules.groupId, groupId));
  // 1.0.16 (Pacote 9): onboarding, webhooks, palco, solicitação de
  // entrada morrem com o grupo (as respostas de onboarding e os
  // pedidos de entrada também — sem grupo, não há o que rever).
  const onboardingQIds = (
    await db.select({ id: schema.onboardingQuestions.id }).from(schema.onboardingQuestions).where(eq(schema.onboardingQuestions.groupId, groupId))
  ).map((q) => q.id);
  if (onboardingQIds.length > 0) {
    await db.delete(schema.onboardingAnswers).where(inArray(schema.onboardingAnswers.questionId, onboardingQIds));
  }
  await db.delete(schema.onboardingQuestions).where(eq(schema.onboardingQuestions.groupId, groupId));
  await db.delete(schema.onboardingResponses).where(eq(schema.onboardingResponses.groupId, groupId));
  await db.delete(schema.webhooks).where(eq(schema.webhooks.groupId, groupId));
  if (roomIds.length > 0) {
    await db.delete(schema.stageSpeakers).where(inArray(schema.stageSpeakers.roomId, roomIds));
    await db.delete(schema.stageHandRaises).where(inArray(schema.stageHandRaises.roomId, roomIds));
  }
  await db.delete(schema.joinQuestions).where(eq(schema.joinQuestions.groupId, groupId));
  await db.delete(schema.joinRequests).where(eq(schema.joinRequests.groupId, groupId));
  await db.delete(schema.groups).where(eq(schema.groups.id, groupId));
}

// Permissão de editar tags (Parte 4): só o admin do grupo (cargo
// "Admin") ou um membro com a permissão canEditTags concedida pelo admin
// (1.0.9: ou com a permissão editTags num cargo — ver requirePermission).
// Quem não tem nenhum dos dois recebe um erro claro, sem revelar nada além.
async function requireTagEditor(userId: string, groupId: string): Promise<MemberRow> {
  return requirePermission(userId, groupId, "editTags", "editar tags");
}

// ---------------------------------------------------------------------------
// Admin do app (1.0.13): o bypass vale em TODAS as checagens de permissão
// — manageRoles, editTags, manageChannels, kick, moveMembers, manageGroup
// e createInvite — mesmo quando o admin não é membro do grupo (fantasma,
// ghostView) ou não tem o cargo Admin. O reconhecimento é por
// FINFO_ADMIN_USER_ID, que casa com o ID estável da conta (usr-...) ou
// com o nome de usuário (ver dev-platform.ts / appAdminUserId).
// A linha sintética (`ghost-<userId>`) nunca é persistida: nenhum
// chamador usa o id devolvido por estes helpers para escrever — o único
// uso é o transferAdmin, cujo delete por memberId fantasma não casa com
// nenhuma linha real.
// ---------------------------------------------------------------------------
async function appAdminMemberRow(userId: string, groupId: string): Promise<MemberRow> {
  const member = (
    await db
      .select()
      .from(schema.members)
      .where(and(eq(schema.members.groupId, groupId), eq(schema.members.userId, userId)))
  )[0];
  if (member) return member;
  const user = (await db.select().from(schema.users).where(eq(schema.users.id, userId)))[0];
  return {
    groupId,
    id: `ghost-${userId}`,
    name: user?.displayName ?? "Admin",
    pawn: "👑",
    magic: null,
    isSelf: 0,
    sort: 0,
    canEditTags: 1,
    userId,
    temporary: 0,
    timeoutUntil: null,
    lastSeenAt: null,
    joinedAt: null,
    inviteCode: null,
    rulesAccepted: 0,
    verified: 0,
  };
}

// O cargo "Admin" só é atribuído/removido por quem é admin: ele é o que
// define quem manda no grupo, então nem quem tem a permissão de cargos
// pode mexer nele.
async function requireAdminForTag(userId: string, groupId: string, tagId: string): Promise<void> {
  const role = (await db.select().from(schema.roles).where(and(eq(schema.roles.groupId, groupId), eq(schema.roles.id, tagId))))[0];
  if (role?.name === "Admin" && !(await isGroupAdmin(userId, groupId)) && !(await isAppAdmin(userId))) {
    throw new Error("Só o admin pode atribuir ou remover o cargo Admin.");
  }
}

// ---------------------------------------------------------------------------
// Cargos e permissões (1.0.9 — migração 0021).
//
// Permissões de cargo (JSON em roles.permissions): createInvite
// (criar convites), manageRoles (criar/editar/apagar/atribuir cargos),
// manageChannels (criar/apagar/renomear salas e categorias),
// kick (expulsar — reservado, sem action ainda), moveMembers (mover /
// desconectar da voz), manageGroup (editar/excluir o grupo — reservado,
// as actions continuam exigindo o admin) e editTags (compat: editar
// cargos pela API antiga de tags). O cargo "Admin" tem todas.
// 1.0.16: o modelo cresceu para o de canal do Discord — ban/timeout,
// manageEvents, createPolls, bypassSlowmode, mentionRoles,
// viewAnalytics, viewAuditLog, manageWebhooks, manageExpressions e
// as de canal (viewChannel, sendMessages, ..., connect, speak, video,
// ...). As que ainda não têm action valem nas sobrescritas por
// canal/categoria e no bypass do Administrador; a action de cada uma
// chega no pacote dela.
// ---------------------------------------------------------------------------
const ROLE_PERMISSIONS = [
  // Administrador (1.0.14, regra do Discord): concede todas as
  // permissões e ignora restrições de canal (quando existirem — as
  // permissões por canal só chegam na 1.0.15).
  "administrator",
  "createInvite",
  "manageRoles",
  "manageChannels",
  "kick",
  "moveMembers",
  "manageGroup",
  "editTags",
  // 1.0.16 (P0-1): o modelo de canal do Discord. As de moderação
  // (ban, timeout) e as de recurso (manageEvents, manageWebhooks,
  // viewAuditLog, viewAnalytics, manageExpressions) ganham action
  // própria em pacotes posteriores — aqui só existem no modelo, para
  // as sobrescritas por canal/categoria já poderem usá-las.
  "ban",
  "timeout",
  "manageEvents",
  "createPolls",
  "bypassSlowmode",
  "mentionRoles",
  "viewAnalytics",
  "viewAuditLog",
  "manageWebhooks",
  "manageExpressions",
  // Permissões de canal (texto): o membro comum já as tem por padrão
  // no canal (ver DEFAULT_CHANNEL_PERMISSIONS) — a sobrescrita serve
  // para NEGAR (ex.: canal de anúncio nega sendMessages para
  // @everyone) ou para liberar um cargo específico.
  "viewChannel",
  "sendMessages",
  "sendMessagesInThreads",
  "createPublicThreads",
  "createPrivateThreads",
  "manageThreads",
  "embedLinks",
  "attachFiles",
  "addReactions",
  "useExternalEmojis",
  "useExternalStickers",
  "mentionEveryone",
  "manageMessages",
  "pinMessages",
  "readMessageHistory",
  "sendTTSMessages",
  "sendVoiceMessages",
  "useApplicationCommands",
  // Permissões de canal (voz).
  "connect",
  "speak",
  "video",
  "useSoundboard",
  "useVoiceActivity",
  "prioritySpeaker",
  "muteMembers",
  "deafenMembers",
] as const;
type RolePermission = (typeof ROLE_PERMISSIONS)[number];
const ALL_PERMISSIONS_JSON = JSON.stringify(
  Object.fromEntries(ROLE_PERMISSIONS.map((p) => [p, true])),
);

// Cores antigas das tags (nome) <-> hex dos cargos. A migração 0021
// converteu as cores para hex; o estado continua expondo `tags` com o
// nome antigo para o cliente não quebrar (ver loadState).
const TAG_COLOR_TO_HEX: Record<string, string> = {
  emerald: "#10b981",
  sky: "#0ea5e9",
  amber: "#f59e0b",
  rose: "#f43f5e",
  purple: "#a855f7",
};
const HEX_TO_TAG_COLOR: Record<string, string> = Object.fromEntries(
  Object.entries(TAG_COLOR_TO_HEX).map(([name, hex]) => [hex, name]),
);

function parseRolePermissions(raw: string | null): Record<string, boolean> {
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    if (v && typeof v === "object" && !Array.isArray(v)) {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>)
          .filter(([k, val]) => (ROLE_PERMISSIONS as readonly string[]).includes(k) && val === true)
          .map(([k]) => [k, true]),
      );
    }
  } catch {
    /* JSON inválido: sem permissões */
  }
  return {};
}

function rolePermissionsJson(perms: Partial<Record<RolePermission, boolean>>): string {
  const clean: Record<string, boolean> = {};
  for (const p of ROLE_PERMISSIONS) if (perms[p] === true) clean[p] = true;
  return JSON.stringify(clean);
}

// Cargos (ids) de uma conta num grupo.
async function memberRoleIds(userId: string, groupId: string): Promise<string[]> {
  const member = (
    await db
      .select()
      .from(schema.members)
      .where(and(eq(schema.members.groupId, groupId), eq(schema.members.userId, userId)))
  )[0];
  if (!member) return [];
  return roleIdsOfMember(groupId, member.id);
}

async function roleIdsOfMember(groupId: string, memberId: string): Promise<string[]> {
  const rows = await db
    .select()
    .from(schema.memberRoles)
    .where(and(eq(schema.memberRoles.groupId, groupId), eq(schema.memberRoles.memberId, memberId)));
  return rows.map((r) => r.roleId);
}

// União das permissões dos cargos de um membro (o cargo Admin dá todas;
// 1.0.14: um cargo com a permissão "administrator" também dá todas).
async function memberPermissions(userId: string, groupId: string): Promise<Set<RolePermission>> {
  const out = new Set<RolePermission>();
  const roleIds = await memberRoleIds(userId, groupId);
  if (roleIds.length === 0) return out;
  const roles = await db
    .select()
    .from(schema.roles)
    .where(and(eq(schema.roles.groupId, groupId), inArray(schema.roles.id, roleIds)));
  for (const r of roles) {
    if (r.name === "Admin" || parseRolePermissions(r.permissions).administrator === true) {
      for (const p of ROLE_PERMISSIONS) out.add(p);
      continue;
    }
    for (const [k, v] of Object.entries(parseRolePermissions(r.permissions))) {
      if (v) out.add(k as RolePermission);
    }
  }
  return out;
}

// Posição do cargo mais alto de uma conta num grupo (menor position =
// mais alto). null sem cargo. A hierarquia do Discord é de cima para
// baixo: só se gerencia/atribui cargos ABAIXO do próprio cargo mais alto.
// Cargos sem permissão nenhuma NÃO contam para a hierarquia — o VIP é
// de todos (1.0.14) e ficaria acima de qualquer cargo de moderação, o
// que daria poder de hierarquia a quem só tem o selo. É o equivalente
// ao @everyone do Discord, que fica embaixo e não dá posição.
async function highestRolePosition(userId: string, groupId: string): Promise<number | null> {
  const roleIds = await memberRoleIds(userId, groupId);
  if (roleIds.length === 0) return null;
  const roles = await db
    .select()
    .from(schema.roles)
    .where(and(eq(schema.roles.groupId, groupId), inArray(schema.roles.id, roleIds)));
  const standing = roles.filter(
    (r) => r.name === "Admin" || Object.keys(parseRolePermissions(r.permissions)).length > 0,
  );
  if (standing.length === 0) return null;
  return Math.min(...standing.map((r) => r.position));
}

// Hierarquia (1.0.14, regra do Discord): o ator só pode gerenciar um
// cargo estritamente ABAIXO do seu cargo mais alto (posição maior).
// O dono do grupo e o admin do app estão acima da hierarquia e passam
// sempre. newPosition, quando dado, é a posição para onde o cargo iria.
async function requireRoleBelow(
  userId: string,
  groupId: string,
  role: { position: number },
  newPosition?: number,
): Promise<void> {
  if (await isAppAdmin(userId)) return;
  if (await isGroupAdmin(userId, groupId)) return;
  const highest = await highestRolePosition(userId, groupId);
  if (highest === null) {
    throw new Error("Você só pode gerenciar cargos abaixo do seu cargo mais alto.");
  }
  if (role.position <= highest || (newPosition !== undefined && newPosition <= highest)) {
    throw new Error("Você só pode gerenciar cargos abaixo do seu cargo mais alto.");
  }
}

// Criar/editar um cargo com a permissão Administrador exige ser
// administrador (senão qualquer um com manageRoles cunharia um cargo
// admin abaixo do seu e o atribuiria a si mesmo, furando a hierarquia).
async function requireNoAdminMint(
  userId: string,
  groupId: string,
  permissions: Record<string, boolean> | undefined,
): Promise<void> {
  if (permissions?.administrator !== true) return;
  if (await isAppAdmin(userId)) return;
  if (await isGroupAdmin(userId, groupId)) return;
  const perms = await memberPermissions(userId, groupId);
  if (!perms.has("administrator")) {
    throw new Error("Só quem tem a permissão Administrador pode criar um cargo com Administrador.");
  }
}

// Checagem de permissão por cargo: admin do grupo passa sempre; senão,
// precisa da permissão num cargo. Legado (migração 0015): canEditTags
// continua valendo para editTags e manageChannels (o que ela sempre
// liberou: tags e salas/categorias) até o admin migrar para cargos.
// A mensagem mantém o trecho que os testes e o cliente esperam.
async function requirePermission(
  userId: string,
  groupId: string,
  perm: RolePermission,
  actionLabel: string,
): Promise<MemberRow> {
  // 1.0.13: o admin do app passa sempre (mesmo fantasma, sem linha de
  // membro) — ver o comentário do bypass acima de appAdminMemberRow.
  if (await isAppAdmin(userId)) return appAdminMemberRow(userId, groupId);
  const member = await requireGroupMember(userId, groupId);
  if (await isGroupAdmin(userId, groupId)) return member;
  const perms = await memberPermissions(userId, groupId);
  if (perms.has(perm)) return member;
  if (member.canEditTags === 1 && (perm === "editTags" || perm === "manageChannels")) return member;
  throw new Error(`Só o admin ou quem tem permissão pode ${actionLabel}.`);
}

// Gerenciar emojis (1.0.16 — Pacote 7, P1-13): quem tem
// manageExpressions (a permissão "Criar/gerenciar expressões" do
// Discord) ou manageGroup. Admin do app e admin do grupo passam.
async function requireEmojiManager(userId: string, groupId: string): Promise<void> {
  if (await isAppAdmin(userId)) return;
  await requireGroupMember(userId, groupId);
  if (await isGroupAdmin(userId, groupId)) return;
  const perms = await memberPermissions(userId, groupId);
  if (perms.has("manageExpressions") || perms.has("manageGroup")) return;
  throw new Error("Só o admin ou quem tem permissão pode gerenciar emojis.");
}

// ---------------------------------------------------------------------------
// Moderação (1.0.16 — P0-2/P0-3/P0-4/P0-6/P1-10).
// ---------------------------------------------------------------------------

// Durações de castigo do Discord (P0-4): 60 s, 5 min, 10 min, 1 h,
// 1 dia, 1 semana. timeoutMember só aceita uma destas (0 = remover, via
// removeTimeout). O AutoMod (Pacote 3) reutiliza timeoutMember.
export const TIMEOUT_DURATIONS_SECONDS = [60, 300, 600, 3600, 86400, 604800] as const;

// Registro de auditoria (P0-2): uma linha por ação de moderação/
// administração. targetId = id da conta (alvo membro), id do cargo ou
// do canal, código (convite), ou null quando não há alvo único.
// details é JSON livre (ex.: duração do castigo, cargo atribuído).
// Nunca falha a ação que a chama: se a gravação do log falhar, o erro
// é engolido — o log é registro, não gate. Na prática o insert é
// trivial e não falha; o try/catch existe para o log nunca derrubar
// uma moderação.
async function logAudit(
  groupId: string,
  actorId: string,
  action: string,
  targetId?: string | null,
  reason?: string | null,
  details?: Record<string, unknown>,
): Promise<void> {
  try {
    await db.insert(schema.auditLog).values({
      id: `aud-${Date.now()}-${randomHex(4)}`,
      groupId,
      actorId,
      action,
      targetId: targetId ?? null,
      reason: reason ?? null,
      details: JSON.stringify(details ?? {}),
      createdAt: Date.now(),
    });
  } catch {
    /* o log nunca derruba a ação */
  }
}

// Castigo vigente de uma conta num grupo (ms), ou null sem castigo.
// Expiração automática (P0-4): valor passado é tratado como ausente e
// limpo na linha, sem job separado — a próxima leitura já o vê nulo.
async function timeoutUntilFor(userId: string, groupId: string): Promise<number | null> {
  const member = (
    await db
      .select()
      .from(schema.members)
      .where(and(eq(schema.members.groupId, groupId), eq(schema.members.userId, userId)))
  )[0];
  if (!member || member.timeoutUntil === null || member.timeoutUntil === undefined) return null;
  if (member.timeoutUntil <= Date.now()) {
    await db
      .update(schema.members)
      .set({ timeoutUntil: null })
      .where(and(eq(schema.members.groupId, groupId), eq(schema.members.id, member.id)));
    return null;
  }
  return member.timeoutUntil;
}

async function requireNotTimedOut(userId: string, groupId: string): Promise<void> {
  const until = await timeoutUntilFor(userId, groupId);
  if (until !== null) {
    throw new Error(
      `Você está em castigo neste grupo até ${new Date(until).toLocaleString("pt-BR")}. Espere o castigo terminar para falar, reagir ou entrar na voz.`,
    );
  }
}

// ---------------------------------------------------------------------------
// Regras do servidor + níveis de verificação (1.0.16 — P0-8/P0-9,
// Pacote 4).
//
// Regras (art. 18 do Discord): enquanto o grupo tem ≥1 regra, o gate
// de aceite vale — quem não aceitou nem foi verificado manualmente
// não envia mensagem, não reage e não manda DM a membros do grupo.
// Isentos: o admin do app e o admin do grupo (quem configura as regras
// não pode ficar trancado fora do próprio grupo). Sem regra, não há
// gate — o grupo funciona como antes (o aceite de regras legadas, sem
// regras configuradas, não trava nada).
//
// Níveis de verificação (art. 43 do Discord, ADAPTADOS ao FinFo — o
// FinFo não verifica telefone, então NÃO há o nível 4 "Mais alto"):
// 0 Nenhum; 1 e-mail verificado; 2 conta criada há +5 min; 3 membro do
// grupo há +10 min. Os níveis são CUMULATIVOS, como no Discord (o 2
// exige o 1, o 3 exige o 2). E-mail verificado = conta Google (o Google
// verifica o e-mail no login); conta por usuário/senha NÃO tem e-mail
// verificado até existir confirmação por e-mail no FinFo. Isentos:
// admin do app, admin do grupo e mods (Gerenciar Servidor, Expulsar,
// Banir ou Castigar) — "admins/mods ignoram", como no Discord.
// Checado em sendMessage e voiceJoin.
// ---------------------------------------------------------------------------

const VERIFICATION_LEVEL_LABELS = [
  "Nenhum — sem verificação",
  "Baixo — e-mail verificado",
  "Médio — e-mail verificado e conta criada há mais de 5 minutos",
  "Alto — e-mail verificado, conta criada há mais de 5 minutos e membro do grupo há mais de 10 minutos",
] as const;

async function groupRulesOf(groupId: string) {
  return db
    .select()
    .from(schema.serverRules)
    .where(eq(schema.serverRules.groupId, groupId))
    .orderBy(asc(schema.serverRules.position));
}

async function rulesGateActive(groupId: string): Promise<boolean> {
  const rows = await groupRulesOf(groupId);
  return rows.length > 0;
}

// O membro cumpre o gate de regras? Admin do app e admin do grupo
// passam sempre; sem regras no grupo, todo mundo passa; o resto
// precisa ter aceitado as regras ou ter sido verificado manualmente.
async function rulesGatePassed(userId: string, groupId: string): Promise<boolean> {
  if (await isAppAdmin(userId)) return true;
  if (await isGroupAdmin(userId, groupId)) return true;
  if (!(await rulesGateActive(groupId))) return true;
  const member = (
    await db
      .select()
      .from(schema.members)
      .where(and(eq(schema.members.groupId, groupId), eq(schema.members.userId, userId)))
  )[0];
  if (!member) return false;
  return member.rulesAccepted === 1 || member.verified === 1;
}

async function requireRulesAccepted(userId: string, groupId: string): Promise<void> {
  if (await rulesGatePassed(userId, groupId)) return;
  throw new Error(
    "Você precisa aceitar as regras do servidor antes de falar, reagir ou enviar mensagens diretas a membros deste grupo.",
  );
}

// Grupos que A e B compartilham em que A está pendente no gate de
// regras (gate ativo, sem aceite e sem verificação manual, sem ser
// isento). O PV é global no FinFo, então basta UM grupo compartilhado
// com o gate pendente para o envio travar — a mesma interpretação
// conservadora do pause_dms (ver sharedPausedGroups). Amizade NÃO
// isenta: o destinatário continua sendo membro daquele grupo.
async function pendingRulesGroupsForDm(
  authorId: string,
  recipientId: string,
): Promise<Array<{ groupId: string; name: string }>> {
  const shared = await sharedGroupIds(authorId, recipientId);
  if (shared.length === 0) return [];
  const out: Array<{ groupId: string; name: string }> = [];
  for (const groupId of shared) {
    if (await rulesGatePassed(authorId, groupId)) continue;
    const g = (await db.select().from(schema.groups).where(eq(schema.groups.id, groupId)))[0];
    out.push({ groupId, name: g?.name ?? groupId });
  }
  return out;
}

async function requireRulesAcceptedForDm(authorId: string, recipientId: string): Promise<void> {
  const pending = await pendingRulesGroupsForDm(authorId, recipientId);
  const first = pending[0];
  if (!first) return;
  throw new Error(
    `Você precisa aceitar as regras do grupo "${first.name}" antes de enviar mensagens diretas a membros dele.`,
  );
}

// Isenção do nível de verificação: admin do app, admin do grupo e
// mods (Gerenciar Servidor, Expulsar, Banir ou Castigar).
async function isVerificationExempt(userId: string, groupId: string): Promise<boolean> {
  if (await isAppAdmin(userId)) return true;
  if (await isGroupAdmin(userId, groupId)) return true;
  const perms = await memberPermissions(userId, groupId);
  return ["manageGroup", "kick", "ban", "timeout"].some((p) => perms.has(p as RolePermission));
}

// O que falta para a conta cumprir o nível do grupo (null = cumpre).
// Níveis cumulativos: cada nível inclui os anteriores.
async function verificationFailureReason(userId: string, groupId: string): Promise<string | null> {
  const g = (await db.select().from(schema.groups).where(eq(schema.groups.id, groupId)))[0];
  const level = g?.verificationLevel ?? 0;
  if (level <= 0) return null;
  if (await isVerificationExempt(userId, groupId)) return null;
  const user = (await db.select().from(schema.users).where(eq(schema.users.id, userId)))[0];
  if (!user) return "uma conta válida";
  const now = Date.now();
  // Nível 1: e-mail verificado — conta Google (o Google verifica o
  // e-mail); conta por usuário/senha não tem e-mail verificado.
  if (level >= 1 && user.provider !== "google") return "um e-mail verificado";
  // Nível 2: conta criada há mais de 5 minutos.
  if (level >= 2 && now - user.createdAt < 5 * 60_000) return "uma conta criada há mais de 5 minutos";
  // Nível 3: membro do grupo há mais de 10 minutos (joined_at null —
  // linha legada sem data — conta como recém-chegado).
  if (level >= 3) {
    const member = (
      await db
        .select()
        .from(schema.members)
        .where(and(eq(schema.members.groupId, groupId), eq(schema.members.userId, userId)))
    )[0];
    if (!member?.joinedAt || now - member.joinedAt < 10 * 60_000) {
      return "ser membro do grupo há mais de 10 minutos";
    }
  }
  return null;
}

async function requireVerificationLevel(userId: string, groupId: string, actionLabel: string): Promise<void> {
  const missing = await verificationFailureReason(userId, groupId);
  if (!missing) return;
  throw new Error(`O nível de verificação deste grupo exige ${missing} para ${actionLabel}.`);
}

// Última atividade do membro (base do prune, P1-10): envio de mensagem,
// reação, entrada/heartbeat na voz. Best effort, sem falhar a ação.
async function touchMemberSeen(userId: string, groupId: string): Promise<void> {
  try {
    await db
      .update(schema.members)
      .set({ lastSeenAt: Date.now() })
      .where(and(eq(schema.members.groupId, groupId), eq(schema.members.userId, userId)));
  } catch {
    /* atividade é registro, não gate */
  }
}

// Hierarquia de moderação (P0-3/P0-4): o ator pode moderar o alvo?
// Nunca a si mesmo, nunca o dono do grupo; quem não é dono nem admin
// do app só modera quem está ESTRITAMENTE ABAIXO do seu cargo mais
// alto (mesma regra de requireRoleBelow, aplicada ao cargo mais alto
// DO ALVO). Alvo sem cargo com permissões (só VIP) está abaixo de
// qualquer um com cargo — pode ser moderado. Devolve a linha do alvo.
async function requireCanModerate(
  actorId: string,
  groupId: string,
  targetUserId: string,
  verb: string,
): Promise<MemberRow> {
  if (actorId === targetUserId) throw new Error("Você não pode moderar a si mesmo.");
  const target = await requireMemberOfGroup(targetUserId, groupId);
  const ownerId = await groupCreatorId(groupId);
  if (ownerId !== null && targetUserId === ownerId) {
    throw new Error(`Não é possível ${verb} o dono do grupo.`);
  }
  if (await isAppAdmin(actorId)) return target;
  if (await isGroupAdmin(actorId, groupId)) return target;
  const actorHighest = await highestRolePosition(actorId, groupId);
  if (actorHighest === null) {
    throw new Error("Você só pode moderar membros abaixo do seu cargo mais alto.");
  }
  const targetHighest = await highestRolePosition(targetUserId, groupId);
  if (targetHighest !== null && targetHighest <= actorHighest) {
    throw new Error("Você só pode moderar membros abaixo do seu cargo mais alto.");
  }
  return target;
}

// Acesso à Página de Membros (P0-6, regra do Discord): dono/admin ou
// quem tem gerenciar servidor/cargos, expulsar, banir ou castigar.
async function requireModerationAccess(userId: string, groupId: string): Promise<void> {
  if (await isAppAdmin(userId)) return;
  await requireGroupMember(userId, groupId);
  if (await isGroupAdmin(userId, groupId)) return;
  const perms = await memberPermissions(userId, groupId);
  for (const p of ["manageGroup", "manageRoles", "kick", "ban", "timeout"] as const) {
    if (perms.has(p)) return;
  }
  throw new Error("Só o admin ou um moderador pode ver a Página de Membros.");
}

// ---------------------------------------------------------------------------
// AutoMod + Alertas de Atividade + Ações de Segurança + Lockout de
// comandos (1.0.16 — Pacote 3, P0-5 + art. 30 + art. 32).
// ---------------------------------------------------------------------------

// As 4 regras padrão do AutoMod do Discord, na ordem e com os nomes
// inspecionados ao vivo (docs/inspecao-discord-ao-vivo-2026-12-08.md,
// seção 11). Semear em createGroup e em listAutomodRules quando o
// grupo ainda não tem nenhuma. "Palavras personalizadas" nasce
// desligada (sem palavras, não há o que bloquear — igual ao Discord,
// onde a regra só vale depois de preencher a lista). A lista de
// "palavras comumente sinalizadas" é um ponto de partida curto em
// português (golpes/spam comuns) — o admin edita à vontade; não é a
// lista do Discord (proprietária) e filtros de ML ficam fora.
const DEFAULT_AUTOMOD_RULES: Array<{
  key: string;
  name: string;
  type: "palavras" | "spam" | "link";
  pattern: string[];
  action: "block" | "warn" | "timeout";
  timeoutDuration?: number;
  enabled?: boolean;
}> = [
  { key: "mention-spam", name: "Bloquear spam de menções", type: "spam", pattern: ["mentions:5"], action: "block" },
  { key: "spam-content", name: "Conteúdo suspeito de Spam foi bloqueado", type: "spam", pattern: ["repeat:3"], action: "block" },
  {
    key: "flagged-words",
    name: "Bloquear palavras comumente sinalizadas",
    type: "palavras",
    pattern: ["ganhe dinheiro", "dinheiro fácil", "clique aqui", "promoção imperdível", "fique rico", "100% grátis"],
    action: "block",
  },
  { key: "custom-words", name: "Bloquear palavras personalizadas", type: "palavras", pattern: [], action: "block", enabled: false },
];

// Limiares da detecção de rajada (P0-5/art. 30): 5 entradas em 10 min;
// 10 DMs entre não-amigos do grupo em 10 min. Configuráveis por grupo
// em setSecuritySettings (2–100 por janela de 1–1440 min).
const DEFAULT_JOIN_BURST_THRESHOLD = 5;
const DEFAULT_JOIN_BURST_WINDOW_MINUTES = 10;
const DEFAULT_DM_BURST_THRESHOLD = 10;
const DEFAULT_DM_BURST_WINDOW_MINUTES = 10;
// Janela do "repeat" do AutoMod (spam): mesma mensagem do mesmo autor
// na mesma sala, N vezes em 60 s.
const AUTOMOD_REPEAT_WINDOW_MS = 60_000;
const LINK_RE = /(https?:\/\/|www\.)/i;
const MENTION_RE = /@\S+/g;

const automodRuleShape = z.object({
  id: z.string(),
  groupId: z.string(),
  name: z.string(),
  type: z.enum(["palavras", "spam", "link"]),
  pattern: z.array(z.string()),
  action: z.enum(["block", "warn", "timeout"]),
  timeoutDuration: z.number().nullable(),
  enabled: z.boolean(),
  createdAt: z.number(),
});

const securityActionShape = z.object({
  id: z.string(),
  groupId: z.string(),
  type: z.enum(["pause_invites", "pause_dms"]),
  until: z.number(),
  reason: z.string(),
  createdBy: z.string(),
  createdByName: z.string(),
  createdAt: z.number(),
  resolved: z.boolean(),
  resolvedBy: z.string().nullable(),
  resolvedNote: z.string().nullable(),
  resolvedAt: z.number().nullable(),
  active: z.boolean(),
});

const commandOverrideShape = z.object({
  id: z.string(),
  commandId: z.string(),
  groupId: z.string(),
  targetType: z.enum(["role", "member", "everyone"]),
  targetId: z.string(),
  targetName: z.string(),
  allow: z.boolean(),
  createdAt: z.number(),
});

function parseAutomodPattern(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function publicAutomodRule(row: typeof schema.automodRules.$inferSelect): z.infer<typeof automodRuleShape> {
  return {
    id: row.id,
    groupId: row.groupId,
    name: row.name,
    type: row.type as "palavras" | "spam" | "link",
    pattern: parseAutomodPattern(row.pattern),
    action: row.action as "block" | "warn" | "timeout",
    timeoutDuration: row.timeoutDuration ?? null,
    enabled: row.enabled === 1,
    createdAt: row.createdAt,
  };
}

// Semeia as 4 regras padrão quando o grupo ainda não tem nenhuma
// (grupos novos em createGroup; grupos legados na primeira leitura).
async function ensureAutomodDefaults(groupId: string): Promise<void> {
  const existing = await db
    .select({ id: schema.automodRules.id })
    .from(schema.automodRules)
    .where(eq(schema.automodRules.groupId, groupId))
    .limit(1);
  if (existing.length > 0) return;
  const now = Date.now();
  for (const d of DEFAULT_AUTOMOD_RULES) {
    await db.insert(schema.automodRules).values({
      id: `amr-${randomHex(8)}`,
      groupId,
      name: d.name,
      type: d.type,
      pattern: JSON.stringify(d.pattern),
      action: d.action,
      timeoutDuration: d.timeoutDuration ?? null,
      enabled: d.enabled === false ? 0 : 1,
      createdAt: now,
    });
  }
}

// Validação do pattern por tipo (usada em create/update de regra):
// - palavras: 1–50 entradas não vazias (máx. 100 chars cada).
// - spam: entradas "mentions:N" (2–50) e/ou "repeat:M" (2–10).
// - link: pattern ignorado (qualquer link dispara).
function validateAutomodPattern(type: string, pattern: string[]): string | null {
  if (type === "palavras") {
    if (pattern.length === 0) return "A regra de palavras precisa de ao menos uma palavra ou frase.";
    if (pattern.length > 50) return "A regra aceita no máximo 50 palavras.";
    if (pattern.some((p) => p.trim().length === 0 || p.length > 100)) {
      return "Cada palavra ou frase precisa ter de 1 a 100 caracteres.";
    }
    return null;
  }
  if (type === "spam") {
    if (pattern.length === 0) return "A regra de spam precisa de ao menos um limite (ex.: mentions:5).";
    for (const p of pattern) {
      const m = /^(mentions|repeat):(\d+)$/.exec(p.trim());
      if (!m) return `Limite de spam inválido: "${p}". Use mentions:N (2–50) ou repeat:M (2–10).`;
      const n = Number(m[2]);
      if (m[1] === "mentions" && (n < 2 || n > 50)) return "O limite de menções precisa estar entre 2 e 50.";
      if (m[1] === "repeat" && (n < 2 || n > 10)) return "O limite de repetição precisa estar entre 2 e 10.";
    }
    return null;
  }
  return null;
}

// Checa a mensagem contra as regras ativas do grupo, na ordem de
// criação — a primeira que casa decide. Devolve a regra e a ação, ou
// null quando nada casa. Roda em sendMessage ANTES de gravar.
async function checkAutomod(
  groupId: string,
  roomId: string,
  authorId: string,
  text: string,
): Promise<{ rule: z.infer<typeof automodRuleShape>; action: "block" | "warn" | "timeout" } | null> {
  const rows = await db
    .select()
    .from(schema.automodRules)
    .where(and(eq(schema.automodRules.groupId, groupId), eq(schema.automodRules.enabled, 1)))
    .orderBy(asc(schema.automodRules.createdAt));
  if (rows.length === 0) return null;
  const lower = text.toLowerCase();
  for (const row of rows) {
    const rule = publicAutomodRule(row);
    const pattern = rule.pattern;
    let hit = false;
    if (rule.type === "palavras") {
      hit = pattern.some((w) => w.trim().length > 0 && lower.includes(w.trim().toLowerCase()));
    } else if (rule.type === "link") {
      hit = LINK_RE.test(text);
    } else if (rule.type === "spam") {
      for (const p of pattern) {
        const m = /^(mentions|repeat):(\d+)$/.exec(p.trim());
        if (!m) continue;
        const n = Number(m[2]);
        if (m[1] === "mentions") {
          const mentions = text.match(MENTION_RE)?.length ?? 0;
          if (mentions > n) hit = true;
        } else {
          // repeat: o autor já mandou esta mesma mensagem (M-1) vezes
          // na sala nos últimos 60 s — esta seria a M-ésima.
          const prev = await db
            .select({ id: schema.messages.id })
            .from(schema.messages)
            .where(
              and(
                eq(schema.messages.roomId, roomId),
                eq(schema.messages.authorId, authorId),
                eq(schema.messages.text, text),
                gt(schema.messages.createdAt, Date.now() - AUTOMOD_REPEAT_WINDOW_MS),
              ),
            )
            .limit(n);
          if (prev.length >= n - 1) hit = true;
        }
        if (hit) break;
      }
    }
    if (hit) return { rule, action: rule.action };
  }
  return null;
}

// Mensagem do AutoMod numa sala: senderName "AutoMod", authorId null.
// Efêmera quando ephemeralTo é dado (só aquele usuário a vê —
// listMessages, API v1 e gateway filtram; o broadcast usa onlyUserId).
async function postAutomodMessage(
  groupId: string,
  roomId: string,
  text: string,
  ephemeralTo: string | null,
): Promise<typeof schema.messages.$inferSelect> {
  const now = Date.now();
  const inserted = await db
    .insert(schema.messages)
    .values({
      roomId,
      senderId: "automod",
      senderName: "AutoMod",
      pawn: "🛡️",
      magic: null,
      text,
      image: null,
      authorId: null,
      edited: 0,
      replyTo: null,
      usedPowers: "[]",
      nickCode: null,
      ephemeralTo,
      createdAt: now,
    })
    .returning();
  const row = inserted[0];
  if (!row) throw new Error("Falha ao registrar a mensagem do AutoMod.");
  if (ephemeralTo) {
    broadcastToGroup(groupId, "MESSAGE_CREATE", gatewayMessagePayload(row, groupId), { onlyUserId: ephemeralTo });
  } else {
    broadcastToGroup(groupId, "MESSAGE_CREATE", gatewayMessagePayload(row, groupId));
  }
  return row;
}

// Post do AutoMod no canal de alerta do grupo (se configurado): usado
// pelos bloqueios/avisos do AutoMod e pelos Alertas de Atividade.
// Sem canal de alerta, não há onde postar — o banner e o registro de
// auditoria continuam valendo.
async function postAutomodAlert(groupId: string, text: string): Promise<void> {
  const g = (await db.select().from(schema.groups).where(eq(schema.groups.id, groupId)))[0];
  if (!g?.alertChannelId) return;
  const room = (await db.select().from(schema.rooms).where(eq(schema.rooms.id, g.alertChannelId)))[0];
  if (!room || room.groupId !== groupId) return;
  await postAutomodMessage(groupId, room.id, text, null);
}

// Aplica o castigo (só grava a coluna); quem chama registra o audit
// com a ação certa (member_timeout na action, automod_timeout no
// AutoMod). timeoutMember continua com as próprias validações.
async function applyTimeoutInternal(groupId: string, targetUserId: string, durationSeconds: number): Promise<number> {
  const until = Date.now() + durationSeconds * 1000;
  const target = await requireMemberOfGroup(targetUserId, groupId);
  await db
    .update(schema.members)
    .set({ timeoutUntil: until })
    .where(and(eq(schema.members.groupId, groupId), eq(schema.members.id, target.id)));
  return until;
}

// Amizade aceita nos dois sentidos (mesma regra de requestStream /
// startCall, extraída para reuso no bloqueio de DMs pausadas).
async function areFriends(a: string, b: string): Promise<boolean> {
  if (a === b) return false;
  const rows = await db
    .select()
    .from(schema.friendships)
    .where(
      or(
        and(
          eq(schema.friendships.requesterId, a),
          eq(schema.friendships.addresseeId, b),
          eq(schema.friendships.status, "accepted"),
        ),
        and(
          eq(schema.friendships.requesterId, b),
          eq(schema.friendships.addresseeId, a),
          eq(schema.friendships.status, "accepted"),
        ),
      ),
    );
  return rows.length > 0;
}

// Limiares de rajada do grupo (com os padrões quando a linha é legada
// ou o campo veio nulo — a migração já backfillou com os padrões).
async function securitySettingsOf(groupId: string): Promise<{
  joinBurstThreshold: number;
  joinBurstWindowMinutes: number;
  dmBurstThreshold: number;
  dmBurstWindowMinutes: number;
}> {
  const g = (await db.select().from(schema.groups).where(eq(schema.groups.id, groupId)))[0];
  return {
    joinBurstThreshold: g?.joinBurstThreshold ?? DEFAULT_JOIN_BURST_THRESHOLD,
    joinBurstWindowMinutes: g?.joinBurstWindowMinutes ?? DEFAULT_JOIN_BURST_WINDOW_MINUTES,
    dmBurstThreshold: g?.dmBurstThreshold ?? DEFAULT_DM_BURST_THRESHOLD,
    dmBurstWindowMinutes: g?.dmBurstWindowMinutes ?? DEFAULT_DM_BURST_WINDOW_MINUTES,
  };
}

// Pausa ativa de um tipo (resolved = 0 e until no futuro). Vencida sem
// resolução conta como inativa — não há job; a leitura decide.
async function activeSecurityAction(
  groupId: string,
  type: "pause_invites" | "pause_dms",
): Promise<typeof schema.securityActions.$inferSelect | null> {
  const rows = await db
    .select()
    .from(schema.securityActions)
    .where(
      and(
        eq(schema.securityActions.groupId, groupId),
        eq(schema.securityActions.type, type),
        eq(schema.securityActions.resolved, 0),
        gt(schema.securityActions.until, Date.now()),
      ),
    )
    .orderBy(desc(schema.securityActions.createdAt))
    .limit(1);
  return rows[0] ?? null;
}

// Acesso às Ações de Segurança (art. 30): dono/admin do app, admin do
// grupo ou quem tem Gerenciar Servidor, Expulsar ou Banir. É o mesmo
// conjunto que vê o banner e a aba Segurança.
async function requireSecurityAccess(userId: string, groupId: string): Promise<void> {
  if (await isAppAdmin(userId)) return;
  await requireGroupMember(userId, groupId);
  if (await isGroupAdmin(userId, groupId)) return;
  const perms = await memberPermissions(userId, groupId);
  for (const p of ["manageGroup", "kick", "ban"] as const) {
    if (perms.has(p)) return;
  }
  throw new Error("Só o admin ou um moderador (Gerenciar Servidor, Expulsar ou Banir) pode ver as ações de segurança.");
}

async function canViewSecurity(userId: string, groupId: string): Promise<boolean> {
  try {
    await requireSecurityAccess(userId, groupId);
    return true;
  } catch {
    return false;
  }
}

// Detecção de atividade incomum a partir dos dados existentes (art. 30):
// - rajada de entradas: membros (sem o criador — a entrada dele é a
//   criação do grupo, não um ingresso) com joined_at dentro da janela.
// - rajada de DMs: PVs recentes entre duas contas que compartilham o
//   grupo e NÃO são amigas (amigos conversando muito é normal).
// A detecção é calculada na leitura (getSecurityStatus) e nos eventos
// (joinByInvite / sendPv) — o banner some sozinho quando a janela
// passa, sem job e sem marcar nada como lido.
async function detectActivityAlerts(groupId: string): Promise<
  Array<{ kind: "join_burst" | "dm_burst"; count: number; windowMinutes: number }>
> {
  const out: Array<{ kind: "join_burst" | "dm_burst"; count: number; windowMinutes: number }> = [];
  const settings = await securitySettingsOf(groupId);
  const now = Date.now();
  const creatorId = await groupCreatorId(groupId);
  const joinSince = now - settings.joinBurstWindowMinutes * 60_000;
  const joins = await db
    .select({ userId: schema.members.userId })
    .from(schema.members)
    .where(and(eq(schema.members.groupId, groupId), gt(schema.members.joinedAt, joinSince)));
  const joinCount = joins.filter((j) => j.userId !== null && j.userId !== creatorId).length;
  if (joinCount >= settings.joinBurstThreshold) {
    out.push({ kind: "join_burst", count: joinCount, windowMinutes: settings.joinBurstWindowMinutes });
  }
  const dmSince = now - settings.dmBurstWindowMinutes * 60_000;
  const memberUserIds = new Set(
    (await db.select({ userId: schema.members.userId }).from(schema.members).where(eq(schema.members.groupId, groupId)))
      .map((r) => r.userId)
      .filter((u): u is string => u !== null),
  );
  if (memberUserIds.size >= 2) {
    const recentPv = await db
      .select()
      .from(schema.pvMessages)
      .where(gt(schema.pvMessages.createdAt, dmSince))
      .orderBy(desc(schema.pvMessages.createdAt))
      .limit(500);
    const friendPairs = new Set<string>();
    const friendships = await db
      .select()
      .from(schema.friendships)
      .where(
        and(
          eq(schema.friendships.status, "accepted"),
          or(inArray(schema.friendships.requesterId, [...memberUserIds]), inArray(schema.friendships.addresseeId, [...memberUserIds])),
        ),
      );
    for (const f of friendships) {
      friendPairs.add(`${f.requesterId}|${f.addresseeId}`);
      friendPairs.add(`${f.addresseeId}|${f.requesterId}`);
    }
    const peerCache = new Map<string, string | null>();
    let dmCount = 0;
    for (const m of recentPv) {
      if (!m.authorId || !memberUserIds.has(m.authorId)) continue;
      if (!peerCache.has(m.peerId)) peerCache.set(m.peerId, await userIdForPvPeer(m.peerId));
      const recipient = peerCache.get(m.peerId);
      if (!recipient || recipient === m.authorId || !memberUserIds.has(recipient)) continue;
      if (friendPairs.has(`${m.authorId}|${recipient}`)) continue;
      dmCount++;
    }
    if (dmCount >= settings.dmBurstThreshold) {
      out.push({ kind: "dm_burst", count: dmCount, windowMinutes: settings.dmBurstWindowMinutes });
    }
  }
  return out;
}

// Post do alerta no canal de alerta, com dedup pela janela: se já há
// um post do AutoMod com o mesmo tipo dentro da janela, não reposta
// (senão cada entrada da rajada geraria um post novo).
async function maybePostActivityAlert(
  groupId: string,
  kind: "join_burst" | "dm_burst",
  count: number,
  windowMinutes: number,
): Promise<void> {
  const g = (await db.select().from(schema.groups).where(eq(schema.groups.id, groupId)))[0];
  if (!g?.alertChannelId) return;
  const marker = kind === "join_burst" ? "rajada de entradas" : "rajada de DMs";
  const recent = await db
    .select({ id: schema.messages.id })
    .from(schema.messages)
    .where(
      and(
        eq(schema.messages.roomId, g.alertChannelId),
        eq(schema.messages.senderName, "AutoMod"),
        like(schema.messages.text, `%${marker}%`),
        gt(schema.messages.createdAt, Date.now() - windowMinutes * 60_000),
      ),
    )
    .limit(1);
  if (recent.length > 0) return;
  const text =
    kind === "join_burst"
      ? `⚠️ Alerta de atividade: ${marker} — ${count} entradas no grupo nos últimos ${windowMinutes} min. Considere pausar os convites nas Ações de Segurança.`
      : `⚠️ Alerta de atividade: ${marker} — ${count} mensagens diretas entre membros que não são amigos nos últimos ${windowMinutes} min. Considere pausar as DMs nas Ações de Segurança.`;
  await postAutomodAlert(groupId, text);
  await logAudit(groupId, "automod", "security_alert", null, null, { kind, count, windowMinutes });
}

async function maybePostJoinBurstAlert(groupId: string): Promise<void> {
  const alerts = await detectActivityAlerts(groupId);
  const burst = alerts.find((a) => a.kind === "join_burst");
  if (burst) await maybePostActivityAlert(groupId, "join_burst", burst.count, burst.windowMinutes);
}

async function maybePostDmBurstAlert(groupId: string): Promise<void> {
  const alerts = await detectActivityAlerts(groupId);
  const burst = alerts.find((a) => a.kind === "dm_burst");
  if (burst) await maybePostActivityAlert(groupId, "dm_burst", burst.count, burst.windowMinutes);
}

// Grupos que A e B compartilham, com uma pausa ativa do tipo dado.
// Usado pelo bloqueio de PV (pause_dms): o PV é global no FinFo, então
// basta UM grupo compartilhado com a pausa ativa para o envio travar
// (interpretação conservadora do "pausar DMs entre membros do servidor").
async function sharedPausedGroups(
  a: string,
  b: string,
  type: "pause_dms",
): Promise<Array<{ groupId: string; name: string; until: number }>> {
  const aGroups = new Set(
    (await db.select({ groupId: schema.members.groupId }).from(schema.members).where(eq(schema.members.userId, a))).map((r) => r.groupId),
  );
  const bGroups = (await db.select({ groupId: schema.members.groupId }).from(schema.members).where(eq(schema.members.userId, b))).map(
    (r) => r.groupId,
  );
  const shared = bGroups.filter((g) => aGroups.has(g));
  if (shared.length === 0) return [];
  const pauses = await db
    .select()
    .from(schema.securityActions)
    .where(
      and(
        inArray(schema.securityActions.groupId, shared),
        eq(schema.securityActions.type, type),
        eq(schema.securityActions.resolved, 0),
        gt(schema.securityActions.until, Date.now()),
      ),
    );
  if (pauses.length === 0) return [];
  const groups = await db.select().from(schema.groups).where(inArray(schema.groups.id, pauses.map((p) => p.groupId)));
  const nameById = new Map(groups.map((g) => [g.id, g.name]));
  return pauses.map((p) => ({ groupId: p.groupId, name: nameById.get(p.groupId) ?? p.groupId, until: p.until }));
}

async function sharedGroupIds(a: string, b: string): Promise<string[]> {
  const aGroups = new Set(
    (await db.select({ groupId: schema.members.groupId }).from(schema.members).where(eq(schema.members.userId, a))).map((r) => r.groupId),
  );
  const bGroups = (await db.select({ groupId: schema.members.groupId }).from(schema.members).where(eq(schema.members.userId, b))).map(
    (r) => r.groupId,
  );
  return bGroups.filter((g) => aGroups.has(g));
}

// ---------------------------------------------------------------------------
// Lockout de comandos (art. 32): permissões por comando como exceção às
// gerais. Resolução (membro > cargo > @everyone, com allow de cargo
// vencendo deny de cargo — igual ao Discord): override de membro decide
// sozinho; senão, qualquer allow de cargo libera; senão, qualquer deny
// de cargo barra; senão vale o @everyone; sem override, liberado.
// O dono do grupo, o admin do grupo e o admin do app NUNCA se trancam:
// passam direto na resolução E nenhuma gravação pode mirá-los com deny.
// ---------------------------------------------------------------------------

async function commandOverridesFor(groupId: string, commandId: string) {
  return db
    .select()
    .from(schema.commandOverrides)
    .where(and(eq(schema.commandOverrides.groupId, groupId), eq(schema.commandOverrides.commandId, commandId)));
}

// Núcleo puro da resolução, sobre um conjunto de overrides já lido
// (permite simular uma mudança antes de gravá-la, no anti-tranca).
function resolveWithOverrides(
  userId: string,
  roleIds: string[],
  rows: Array<{ targetType: string; targetId: string; allow: number }>,
): boolean {
  const memberRow = rows.find((r) => r.targetType === "member" && r.targetId === userId);
  if (memberRow) return memberRow.allow === 1;
  const roleRows = rows.filter((r) => r.targetType === "role" && roleIds.includes(r.targetId));
  if (roleRows.some((r) => r.allow === 1)) return true;
  if (roleRows.some((r) => r.allow === 0)) return false;
  const everyone = rows.find((r) => r.targetType === "everyone");
  if (everyone) return everyone.allow === 1;
  return true;
}

async function resolveCommandAllowed(userId: string, groupId: string, commandId: string): Promise<boolean> {
  if (await isAppAdmin(userId)) return true;
  if (await isGroupAdmin(userId, groupId)) return true;
  const ownerId = await groupCreatorId(groupId);
  if (ownerId !== null && ownerId === userId) return true;
  const rows = await commandOverridesFor(groupId, commandId);
  if (rows.length === 0) return true;
  const roleIds = await memberRoleIds(userId, groupId);
  return resolveWithOverrides(userId, roleIds, rows);
}

// Simula a mudança proposta para o ATOR: se ele ficaria sem poder usar
// o comando, a mudança é recusada (o fluxo do Discord exige liberar
// explicitamente o próprio cargo antes de negar o @everyone — aqui a
// regra vale para qualquer deny que trancaria quem está configurando).
async function wouldLockOutActor(
  actorId: string,
  groupId: string,
  commandId: string,
  proposed: { targetType: string; targetId: string; allow: number },
): Promise<boolean> {
  if (await isAppAdmin(actorId)) return false;
  if (await isGroupAdmin(actorId, groupId)) return false;
  const ownerId = await groupCreatorId(groupId);
  if (ownerId !== null && ownerId === actorId) return false;
  const rows = await commandOverridesFor(groupId, commandId);
  const slim = rows.map((r) => ({ targetType: r.targetType, targetId: r.targetId, allow: r.allow }));
  const merged = slim.filter(
    (r) => !(r.targetType === proposed.targetType && r.targetId === proposed.targetId),
  );
  merged.push({ targetType: proposed.targetType, targetId: proposed.targetId, allow: proposed.allow });
  const roleIds = await memberRoleIds(actorId, groupId);
  return !resolveWithOverrides(actorId, roleIds, merged);
}

// Gate de gestão das permissões por comando: admin do app, admin do
// grupo ou quem tem Gerenciar Cargos (o Discord pede "Gerenciar Cargos"
// para editar permissões de comandos de aplicativo).
async function requireCommandManage(userId: string, groupId: string): Promise<void> {
  if (await isAppAdmin(userId)) return;
  await requireGroupMember(userId, groupId);
  if (await isGroupAdmin(userId, groupId)) return;
  const perms = await memberPermissions(userId, groupId);
  if (perms.has("manageRoles")) return;
  throw new Error("Só o admin ou quem tem Gerenciar Cargos pode gerenciar as permissões dos comandos.");
}

// ---------------------------------------------------------------------------
// PACOTE 9 da 1.0.16 (migração 0033): Onboarding, webhooks, palco,
// spoiler, menção de cargo, solicitação de entrada, boas-vindas.
// ---------------------------------------------------------------------------

// Gate do Onboarding (P1-1, art. 67): precisa Gerenciar Servidor +
// Gerenciar Cargos (ou Admin) — o Discord exige os dois juntos para
// configurar o onboarding. Admin do app passa sempre.
async function requireOnboardingManage(userId: string, groupId: string): Promise<void> {
  if (await isAppAdmin(userId)) return;
  await requireGroupMember(userId, groupId);
  if (await isGroupAdmin(userId, groupId)) return;
  const perms = await memberPermissions(userId, groupId);
  if (perms.has("manageGroup") && perms.has("manageRoles")) return;
  throw new Error("Só o admin ou quem tem Gerenciar Servidor e Gerenciar Cargos pode configurar o onboarding.");
}

// Gate dos webhooks (P1-2, art. 9): permissão "Gerenciar Webhooks"
// (chave do Pacote 1) ou admin.
async function requireWebhookManage(userId: string, groupId: string): Promise<void> {
  if (await isAppAdmin(userId)) return;
  await requireGroupMember(userId, groupId);
  if (await isGroupAdmin(userId, groupId)) return;
  const perms = await memberPermissions(userId, groupId);
  if (perms.has("manageWebhooks")) return;
  throw new Error("Só o admin ou quem tem Gerenciar Webhooks pode gerenciar webhooks.");
}

// Moderador de palco (P1-3, art. 71): no Discord, precisa Gerenciar
// canais + Silenciar membros + Mover membros. No FinFo, Gerenciar
// canais ou Mover membros bastam (o FinFo não tem "Silenciar membros"
// como permissão separada — muteMembers existe nas sobrescritas, mas
// não há ação de silenciar). Admin do grupo/app passa sempre.
async function isStageModerator(userId: string, groupId: string): Promise<boolean> {
  if (await isAppAdmin(userId)) return true;
  if (await isGroupAdmin(userId, groupId)) return true;
  const perms = await memberPermissions(userId, groupId);
  return perms.has("manageChannels") || perms.has("moveMembers");
}

async function requireStageModerator(userId: string, groupId: string): Promise<void> {
  await requireGroupMember(userId, groupId);
  if (await isStageModerator(userId, groupId)) return;
  throw new Error("Só o moderador do palco (Gerenciar canais ou Mover membros) pode fazer isso.");
}

// Sala de palco: tem que existir e ser do tipo stage.
async function requireStageRoom(roomId: string): Promise<{ room: typeof schema.rooms.$inferSelect; groupId: string }> {
  const room = (await db.select().from(schema.rooms).where(eq(schema.rooms.id, roomId)))[0];
  if (!room) throw new Error("Sala não encontrada.");
  if (room.type !== "stage") throw new Error("Esta sala não é um canal de palco.");
  return { room, groupId: room.groupId };
}

// Oradores do palco (ids das contas) + se uma conta é oradora.
// Moderador de palco é orador por definição (como no Discord, o
// moderador fala sem precisar de convite).
async function stageSpeakerIds(roomId: string): Promise<string[]> {
  const rows = await db.select().from(schema.stageSpeakers).where(eq(schema.stageSpeakers.roomId, roomId));
  return rows.map((r) => r.userId);
}

async function isStageSpeaker(userId: string, roomId: string, groupId: string): Promise<boolean> {
  if (await isStageModerator(userId, groupId)) return true;
  const rows = await db
    .select()
    .from(schema.stageSpeakers)
    .where(and(eq(schema.stageSpeakers.roomId, roomId), eq(schema.stageSpeakers.userId, userId)));
  return rows.length > 0;
}

// Limites fixos do palco no FinFo, SEM boosts (art. 71 adaptado): 50
// com vídeo/tela, 10.000 só áudio. O limite de vídeo/tela não é
// imposto no P2P (não há contador de publicadores); o de áudio é
// imposto no voiceJoin (a plateia acima de 10.000 é barrada).
export const STAGE_AUDIO_LIMIT = 10_000;
export const STAGE_VIDEO_LIMIT = 50;

// Publicar no SFU de um palco (usado pela rota /livekit/token): só
// orador ou moderador publica — a plateia recebe o token só de
// assinatura. Fora de palco, não é chamado.
export async function canPublishInStage(userId: string, roomId: string): Promise<boolean> {
  const { groupId } = await requireStageRoom(roomId);
  return isStageSpeaker(userId, roomId, groupId);
}

// Mensagem de sistema ("X entrou/saiu do grupo") no canal
// configurado — mesmo formato da mensagem de criação do grupo
// (remetente "Sistema FinFo"). Sem canal configurado, não faz nada.
async function postSystemMessage(groupId: string, channelId: string | null, text: string): Promise<void> {
  if (!channelId) return;
  const room = (await db.select().from(schema.rooms).where(and(eq(schema.rooms.id, channelId), eq(schema.rooms.groupId, groupId))))[0];
  if (!room || (room.type !== "text" && room.type !== "announcement")) return;
  await db.insert(schema.messages).values({
    roomId: channelId,
    senderId: "me",
    senderName: "Sistema FinFo",
    pawn: "✨",
    magic: "neon",
    text,
    createdAt: Date.now(),
  });
}

// Menção de cargo (P1-8, art. 37): o texto menciona @<nome do cargo>?
// Cargos não-mencionáveis só podem ser mencionados por quem tem a
// permissão mentionRoles (ou admin — o Administrador tem tudo). O
// @everyone/@here NÃO passa por aqui: mentionEveryone já está no
// DEFAULT_CHANNEL_PERMISSIONS, então todo membro pode usar por
// padrão, como no Discord (a permissão vive no @everyone).
async function requireRoleMentionAllowed(userId: string, groupId: string, roomId: string, text: string): Promise<void> {
  if (!text.includes("@")) return;
  const roles = await db.select().from(schema.roles).where(eq(schema.roles.groupId, groupId));
  const lower = text.toLowerCase();
  const hit = roles.find((r) => r.mentionable !== 1 && lower.includes(`@${r.name.toLowerCase()}`));
  if (!hit) return;
  if (await isAppAdmin(userId)) return;
  if (await isGroupAdmin(userId, groupId)) return;
  const perms = await resolveChannelPermissions(userId, roomId);
  if (perms.has("mentionRoles")) return;
  throw new Error(`O cargo @${hit.name} não permite menções — só quem tem a permissão "Mencionar cargos" pode mencioná-lo.`);
}

// Leitura do onboarding de um grupo (perguntas + respostas + canais
// padrão), na ordem de posição — usada pelo loadState (via lote) e
// pelas actions de leitura/escrita.
async function onboardingOf(groupId: string): Promise<{
  defaultChannels: string[];
  questions: {
    id: string;
    question: string;
    askBeforeJoin: boolean;
    allowMultiple: boolean;
    required: boolean;
    position: number;
    answers: { id: string; label: string; emoji: string; channelIds: string[]; roleIds: string[]; position: number }[];
  }[];
}> {
  const group = (await db.select().from(schema.groups).where(eq(schema.groups.id, groupId)))[0];
  const questions = await db
    .select()
    .from(schema.onboardingQuestions)
    .where(eq(schema.onboardingQuestions.groupId, groupId))
    .orderBy(asc(schema.onboardingQuestions.position));
  const questionIds = questions.map((q) => q.id);
  const answers =
    questionIds.length === 0
      ? []
      : await db
          .select()
          .from(schema.onboardingAnswers)
          .where(inArray(schema.onboardingAnswers.questionId, questionIds))
          .orderBy(asc(schema.onboardingAnswers.position));
  return {
    defaultChannels: parseStringArray(group?.defaultChannels ?? null),
    questions: questions.map((q) => ({
      id: q.id,
      question: q.question,
      askBeforeJoin: q.askBeforeJoin === 1,
      allowMultiple: q.allowMultiple === 1,
      required: q.required === 1,
      position: q.position,
      answers: answers
        .filter((a) => a.questionId === q.id)
        .map((a) => ({
          id: a.id,
          label: a.label,
          emoji: a.emoji ?? "",
          channelIds: parseStringArray(a.channelIds),
          roleIds: parseStringArray(a.roleIds),
          position: a.position,
        })),
    })),
  };
}

// Aplica as respostas do onboarding a um membro: atribui os cargos
// das respostas escolhidas e libera os canais (sobrescrita de membro
// com viewChannel — vale quando o canal nega @everyone; canal aberto
// continua aberto). As respostas antigas do usuário são substituídas:
// cargos/canais concedidos antes e não escolhidos agora são
// removidos — como no Discord, desmarcar tira o cargo/canal.
async function applyOnboardingAnswers(
  groupId: string,
  userId: string,
  memberId: string,
  answers: { questionId: string; answerIds: string[] }[],
): Promise<void> {
  const { questions } = await onboardingOf(groupId);
  const qById = new Map(questions.map((q) => [q.id, q]));
  const answerById = new Map(questions.flatMap((q) => q.answers.map((a) => [a.id, a])));
  // Concessões anteriores (para remover o que não foi escolhido agora).
  const prev = await db
    .select()
    .from(schema.onboardingResponses)
    .where(and(eq(schema.onboardingResponses.groupId, groupId), eq(schema.onboardingResponses.userId, userId)));
  const prevAnswerIds = new Set(prev.flatMap((r) => parseStringArray(r.answerIds)));
  const newAnswerIds = new Set(answers.flatMap((a) => a.answerIds));
  const prevRoles = new Set<string>();
  const prevChannels = new Set<string>();
  for (const id of prevAnswerIds) {
    const a = answerById.get(id);
    if (!a) continue;
    for (const r of a.roleIds) prevRoles.add(r);
    for (const c of a.channelIds) prevChannels.add(c);
  }
  const newRoles = new Set<string>();
  const newChannels = new Set<string>();
  for (const id of newAnswerIds) {
    const a = answerById.get(id);
    if (!a) continue;
    for (const r of a.roleIds) newRoles.add(r);
    for (const c of a.channelIds) newChannels.add(c);
  }
  // Remove cargos concedidos antes e não escolhidos agora.
  for (const roleId of prevRoles) {
    if (newRoles.has(roleId)) continue;
    await db
      .delete(schema.memberRoles)
      .where(
        and(
          eq(schema.memberRoles.groupId, groupId),
          eq(schema.memberRoles.memberId, memberId),
          eq(schema.memberRoles.roleId, roleId),
        ),
      );
  }
  // Atribui os cargos novos (só os que existem no grupo).
  const groupRoleIds = new Set(
    (await db.select({ id: schema.roles.id }).from(schema.roles).where(eq(schema.roles.groupId, groupId))).map((r) => r.id),
  );
  for (const roleId of newRoles) {
    if (!groupRoleIds.has(roleId)) continue;
    await db
      .insert(schema.memberRoles)
      .values({ groupId, memberId, roleId })
      .onConflictDoNothing();
  }
  // Canais: remove a sobrescrita de membro dos canais concedidos
  // antes e não escolhidos agora; cria (allow viewChannel) para os
  // novos. A sobrescrita só é criada quando o canal existe no grupo.
  const groupRoomIds = new Set(
    (await db.select({ id: schema.rooms.id }).from(schema.rooms).where(eq(schema.rooms.groupId, groupId))).map((r) => r.id),
  );
  for (const roomId of prevChannels) {
    if (newChannels.has(roomId)) continue;
    await db
      .delete(schema.roomOverrides)
      .where(
        and(
          eq(schema.roomOverrides.roomId, roomId),
          eq(schema.roomOverrides.targetType, "member"),
          eq(schema.roomOverrides.targetId, userId),
        ),
      );
  }
  for (const roomId of newChannels) {
    if (!groupRoomIds.has(roomId)) continue;
    const existing = (
      await db
        .select()
        .from(schema.roomOverrides)
        .where(
          and(
            eq(schema.roomOverrides.roomId, roomId),
            eq(schema.roomOverrides.targetType, "member"),
            eq(schema.roomOverrides.targetId, userId),
          ),
        )
    )[0];
    const allow = new Set(existing ? parseOverrideList(existing.allow) : []);
    allow.add("viewChannel");
    const deny = (existing ? parseOverrideList(existing.deny) : []).filter((k) => k !== "viewChannel");
    if (existing) {
      await db
        .update(schema.roomOverrides)
        .set({ allow: JSON.stringify([...allow]), deny: JSON.stringify(deny) })
        .where(eq(schema.roomOverrides.id, existing.id));
    } else {
      await db.insert(schema.roomOverrides).values({
        id: `ovr-onb-${roomId}-${userId}`.slice(0, 80),
        roomId,
        targetType: "member",
        targetId: userId,
        allow: JSON.stringify(["viewChannel"]),
        deny: JSON.stringify([]),
      });
    }
  }
  // Grava as respostas (substitui as antigas do usuário).
  await db
    .delete(schema.onboardingResponses)
    .where(and(eq(schema.onboardingResponses.groupId, groupId), eq(schema.onboardingResponses.userId, userId)));
  const now = Date.now();
  for (const a of answers) {
    if (!qById.has(a.questionId)) continue;
    await db.insert(schema.onboardingResponses).values({
      groupId,
      userId,
      questionId: a.questionId,
      answerIds: JSON.stringify(a.answerIds),
      createdAt: now,
    });
  }
}

// Sai do grupo como membro (kick/ban/prune): apaga cargos, perfil por
// servidor, configurações/leitura, presença na voz e a linha de
// membro. O banido mantém a linha em group_bans (é ela que barra o
// retorno); o expulso (kick/prune) não.
async function removeMemberFromGroup(userId: string, groupId: string): Promise<void> {
  const member = (
    await db
      .select()
      .from(schema.members)
      .where(and(eq(schema.members.groupId, groupId), eq(schema.members.userId, userId)))
  )[0];
  if (!member) return;
  const roomIds = (await db.select({ id: schema.rooms.id }).from(schema.rooms).where(eq(schema.rooms.groupId, groupId))).map((r) => r.id);
  if (roomIds.length > 0) {
    const gone = await db
      .delete(schema.voiceParticipants)
      .where(and(inArray(schema.voiceParticipants.roomId, roomIds), eq(schema.voiceParticipants.userId, userId)))
      .returning({ roomId: schema.voiceParticipants.roomId });
    gone.forEach((row) => bumpPresence(row.roomId));
    await db
      .delete(schema.userRoomSettings)
      .where(and(eq(schema.userRoomSettings.userId, userId), inArray(schema.userRoomSettings.roomId, roomIds)));
    await db
      .delete(schema.userRoomRead)
      .where(and(eq(schema.userRoomRead.userId, userId), inArray(schema.userRoomRead.roomId, roomIds)));
  }
  await db.delete(schema.memberRoles).where(and(eq(schema.memberRoles.groupId, groupId), eq(schema.memberRoles.memberId, member.id)));
  await db.delete(schema.memberProfiles).where(and(eq(schema.memberProfiles.groupId, groupId), eq(schema.memberProfiles.userId, userId)));
  await db.delete(schema.userGroupSettings).where(and(eq(schema.userGroupSettings.groupId, groupId), eq(schema.userGroupSettings.userId, userId)));
  await db.delete(schema.members).where(and(eq(schema.members.groupId, groupId), eq(schema.members.id, member.id)));
}

// ---------------------------------------------------------------------------
// Motor de permissões por canal (1.0.16 — P0-1, P0-7).
//
// Modelo do Discord (arts. 33/49/51 + inspeção ao vivo, seção "Editar
// canal"): cada canal (e cada categoria) tem sobrescritas por cargo e
// por membro em 3 estados — Negar (X), Padrão (herdar) e Permitir (✓).
// A resolução segue a ordem EXATA do Discord:
//
//   permissões do servidor -> negar @everyone no canal -> permitir
//   @everyone no canal -> negar todos os cargos do membro (agregado)
//   -> permitir todos os cargos do membro (agregado) -> negar membro
//   específico -> permitir membro específico.
//
// CATEGORIAS (P0-7): o canal NÃO lê as sobrescritas da categoria em
// tempo de resolução — ele tem a PRÓPRIA lista (room_overrides). Um
// canal sincronizado (permissions_synced = 1) tem uma CÓPIA das da
// categoria, atualizada quando a categoria muda (setCategoryOverrides),
// quando o canal entra na categoria (setRoomCategory) e pelo
// "Sincronizar agora" (syncRoomPermissionsNow). Um canal que diverge
// (editar as permissões dele desmarca a sincronização) ignora a
// categoria por completo — é assim que o Discord se comporta: a
// categoria é o modelo, não uma camada aplicada por cima.
// O Administrador (permissão `administrator` num cargo, cargo "Admin"
// ou admin do app) ignora tudo e recebe todas as permissões.
//
// Base do servidor: as permissões dos cargos do membro + as de canal
// que um membro comum já tem hoje (ver DEFAULT_CHANNEL_PERMISSIONS) —
// sem elas, todo canal passaria a exigir permissão explícita para ver
// e escrever, o que quebraria todos os grupos existentes. A
// sobrescrita serve para NEGAR (ex.: anúncio nega sendMessages para
// @everyone) ou para liberar um cargo específico.
// ---------------------------------------------------------------------------

// Permissões de canal que um membro comum já tem por padrão (o que o
// FinFo sempre permitiu a qualquer membro do grupo). Não inclui as de
// moderação/gestão (manageMessages, manageChannels, kick, ban, ...),
// que continuam exigindo cargo.
const DEFAULT_CHANNEL_PERMISSIONS: readonly RolePermission[] = [
  "viewChannel",
  "sendMessages",
  "sendMessagesInThreads",
  "createPublicThreads",
  "createPrivateThreads",
  "embedLinks",
  "attachFiles",
  "addReactions",
  "useExternalEmojis",
  "useExternalStickers",
  "mentionEveryone",
  "readMessageHistory",
  "sendTTSMessages",
  "sendVoiceMessages",
  "createPolls",
  "useApplicationCommands",
  "connect",
  "speak",
  "video",
  "useSoundboard",
  "useVoiceActivity",
];

type ChannelOverrideRow = {
  targetType: string;
  targetId: string;
  allow: string;
  deny: string;
};

// Uma lista allow/deny (JSON) limpa: só chaves conhecidas, e uma chave
// nunca fica nos dois lados — quando fica, o negar vence (o Discord
// nem deixa marcar os dois na UI).
function parseOverrideList(raw: string | null): RolePermission[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter((k): k is RolePermission => typeof k === "string" && (ROLE_PERMISSIONS as readonly string[]).includes(k));
  } catch {
    return [];
  }
}

function cleanOverrideLists(allow: string[], deny: string[]): { allow: RolePermission[]; deny: RolePermission[] } {
  const allowClean = allow.filter((k): k is RolePermission => (ROLE_PERMISSIONS as readonly string[]).includes(k));
  const denyClean = deny.filter((k): k is RolePermission => (ROLE_PERMISSIONS as readonly string[]).includes(k));
  const denySet = new Set(denyClean);
  return { allow: allowClean.filter((k) => !denySet.has(k)), deny: denyClean };
}

// Aplica UMA lista de sobrescritas (categoria OU canal) na ordem exata
// do Discord, sobre o conjunto que já vem do servidor / da camada
// anterior. roleIds = cargos do membro no grupo (sem o @everyone, que
// é tratado à parte).
function applyChannelOverrides(
  perms: Set<RolePermission>,
  rows: ChannelOverrideRow[],
  roleIds: string[],
  userId: string,
): void {
  const everyone = rows.find((r) => r.targetType === "role" && r.targetId === "@everyone");
  if (everyone) {
    for (const p of parseOverrideList(everyone.deny)) perms.delete(p);
    for (const p of parseOverrideList(everyone.allow)) perms.add(p);
  }
  const roleRows = rows.filter((r) => r.targetType === "role" && roleIds.includes(r.targetId));
  for (const r of roleRows) for (const p of parseOverrideList(r.deny)) perms.delete(p);
  for (const r of roleRows) for (const p of parseOverrideList(r.allow)) perms.add(p);
  const memberRow = rows.find((r) => r.targetType === "member" && r.targetId === userId);
  if (memberRow) {
    for (const p of parseOverrideList(memberRow.deny)) perms.delete(p);
    for (const p of parseOverrideList(memberRow.allow)) perms.add(p);
  }
}

// Resolve as permissões efetivas de uma conta num canal. Lança erro
// quando a sala não existe ou a conta não é membro do grupo (o admin
// do app passa mesmo fantasma, como nas demais checagens).
async function resolveChannelPermissions(userId: string, roomId: string): Promise<Set<RolePermission>> {
  const room = (await db.select().from(schema.rooms).where(eq(schema.rooms.id, roomId)))[0];
  if (!room) throw new Error("Sala não encontrada.");
  // Administrador ignora tudo (admin do app, cargo "Admin" ou cargo
  // com a permissão `administrator` — ver memberPermissions).
  if (await isAppAdmin(userId)) return new Set(ROLE_PERMISSIONS);
  const member = (
    await db
      .select()
      .from(schema.members)
      .where(and(eq(schema.members.groupId, room.groupId), eq(schema.members.userId, userId)))
  )[0];
  if (!member) throw new Error("Você não é membro deste grupo.");
  const serverPerms = await memberPermissions(userId, room.groupId);
  if (serverPerms.has("administrator")) return new Set(ROLE_PERMISSIONS);
  const roleIds = await roleIdsOfMember(room.groupId, member.id);
  const perms = new Set<RolePermission>([...serverPerms, ...DEFAULT_CHANNEL_PERMISSIONS]);
  // Só a lista DO CANAL vale aqui (ver o comentário do modelo acima):
  // um canal sincronizado já carrega a cópia das da categoria.
  const roomRows = await db.select().from(schema.roomOverrides).where(eq(schema.roomOverrides.roomId, roomId));
  applyChannelOverrides(perms, roomRows, roleIds, userId);
  return perms;
}

type RoomOverrideRow = ChannelOverrideRow & { roomId: string };

// Variante em lote para o loadState: resolve as permissões de todas as
// salas de um grupo com 1 select (sem 1 query por sala). Recebe as
// linhas já carregadas; devolve, por sala, o conjunto resolvido.
function resolveChannelPermissionsBulk(
  roomRows: { id: string; categoryId: string | null }[],
  roomOverrideRows: RoomOverrideRow[],
  roleIds: string[],
  userId: string,
  serverPerms: Set<RolePermission>,
  isAdminBypass: boolean,
): Map<string, Set<RolePermission>> {
  const out = new Map<string, Set<RolePermission>>();
  const byRoom = new Map<string, ChannelOverrideRow[]>();
  for (const r of roomOverrideRows) {
    const list = byRoom.get(r.roomId) ?? [];
    list.push(r);
    byRoom.set(r.roomId, list);
  }
  for (const room of roomRows) {
    if (isAdminBypass) {
      out.set(room.id, new Set(ROLE_PERMISSIONS));
      continue;
    }
    const perms = new Set<RolePermission>([...serverPerms, ...DEFAULT_CHANNEL_PERMISSIONS]);
    applyChannelOverrides(perms, byRoom.get(room.id) ?? [], roleIds, userId);
    out.set(room.id, perms);
  }
  return out;
}

// Exige uma permissão de canal (viewChannel, sendMessages, connect,
// ...) numa sala. O erro diz o que falta, sem revelar as sobrescritas.
async function requireChannelPermission(userId: string, roomId: string, perm: RolePermission, actionLabel: string): Promise<void> {
  const perms = await resolveChannelPermissions(userId, roomId);
  if (!perms.has(perm)) throw new Error(`Você não tem permissão para ${actionLabel} nesta sala.`);
}

// Acesso a um tópico de canal (1.0.16 — PACOTE 8): membro do grupo
// sempre lê tópico público; tópico particular só abre para o criador,
// participante, quem tem manageThreads ou admin do grupo/app.
async function requireThreadAccess(
  userId: string,
  thread: typeof schema.channelThreads.$inferSelect,
): Promise<void> {
  await requireGroupMember(userId, thread.groupId);
  if (thread.private !== 1) return;
  if (thread.createdBy === userId) return;
  if ((await isGroupAdmin(userId, thread.groupId)) || (await isAppAdmin(userId))) return;
  const perms = await memberPermissions(userId, thread.groupId);
  if (perms.has("manageThreads")) return;
  const joined = (
    await db
      .select()
      .from(schema.threadMembers)
      .where(and(eq(schema.threadMembers.threadId, thread.id), eq(schema.threadMembers.userId, userId)))
  )[0];
  if (!joined) throw new Error("Este tópico é particular — só moderadores e convidados podem ver.");
}

// Quem pode gerenciar tópicos (criar particular, arquivar, desarquivar):
// manageThreads no servidor, ou admin do grupo/app.
async function requireManageThreads(userId: string, groupId: string): Promise<void> {
  if ((await isGroupAdmin(userId, groupId)) || (await isAppAdmin(userId))) return;
  const perms = await memberPermissions(userId, groupId);
  if (!perms.has("manageThreads")) throw new Error("Você não tem permissão para gerenciar tópicos neste grupo.");
}

// Copia as sobrescritas de uma categoria para uma sala sincronizada
// (substitui as da sala). Usado ao mudar a categoria, ao sincronizar
// agora e ao mover uma sala para dentro da categoria.
async function copyCategoryOverridesToRoom(categoryId: string, roomId: string): Promise<void> {
  const catRows = await db
    .select()
    .from(schema.categoryOverrides)
    .where(eq(schema.categoryOverrides.categoryId, categoryId));
  await db.delete(schema.roomOverrides).where(eq(schema.roomOverrides.roomId, roomId));
  for (const r of catRows) {
    await db.insert(schema.roomOverrides).values({
      id: `ovr-${Date.now()}-${randomHex(4)}`,
      roomId,
      targetType: r.targetType,
      targetId: r.targetId,
      allow: r.allow,
      deny: r.deny,
    });
  }
}

// Tipo de canal (1.0.16 — P0-15): o banco guarda texto; valor fora
// dos 5 cai para "text" (salas legadas e dados antigos).
const ROOM_TYPES = ["text", "announcement", "forum", "voice", "stage"] as const;
type RoomType = (typeof ROOM_TYPES)[number];
function parseRoomType(raw: string | null): RoomType {
  return (ROOM_TYPES as readonly string[]).includes(raw ?? "") ? (raw as RoomType) : "text";
}

// Serializa linhas de sobrescrita do banco para a API (listas limpas,
// só chaves conhecidas).
function overrideRowsToJson(
  rows: { targetType: string; targetId: string; allow: string; deny: string }[],
): { targetType: "role" | "member"; targetId: string; allow: RolePermission[]; deny: RolePermission[] }[] {
  return rows.map((r) => ({
    targetType: r.targetType === "member" ? ("member" as const) : ("role" as const),
    targetId: r.targetId,
    allow: parseOverrideList(r.allow),
    deny: parseOverrideList(r.deny),
  }));
}

// Valida os alvos de uma lista de sobrescritas: cargo tem que ser
// "@everyone" ou um cargo do grupo; membro tem que ser uma conta com
// linha de membro no grupo. Alvo inexistente é erro (não vira lixo).
async function validateOverrideTargets(
  groupId: string,
  overrides: { targetType: "role" | "member"; targetId: string }[],
): Promise<void> {
  const roleIds = new Set(
    (await db.select({ id: schema.roles.id }).from(schema.roles).where(eq(schema.roles.groupId, groupId))).map((r) => r.id),
  );
  const memberUserIds = new Set(
    (await db.select({ userId: schema.members.userId }).from(schema.members).where(eq(schema.members.groupId, groupId)))
      .map((m) => m.userId)
      .filter((u): u is string => u !== null),
  );
  for (const o of overrides) {
    if (o.targetType === "role") {
      if (o.targetId !== "@everyone" && !roleIds.has(o.targetId)) {
        throw new Error("Cargo não encontrado neste grupo.");
      }
    } else if (!memberUserIds.has(o.targetId)) {
      throw new Error("Membro não encontrado neste grupo.");
    }
  }
}

// Características/tags do servidor (1.0.16 — P0-13): JSON de strings;
// JSON inválido ou fora do formato vira lista vazia.
function parseGroupFeatures(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

// Lista de strings guardada como JSON (canais/cargos do onboarding,
// respostas, etc.): o mesmo parse do parseGroupFeatures, com outro
// nome para não confundir com as características do grupo.
function parseStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

// Insere um cargo novo no grupo (posição = fim da lista). Usado por
// createGroup (Admin/VIP), createRole e createTag (compat).
async function insertRoleRow(
  groupId: string,
  name: string,
  color: string,
  opts: { hoist?: boolean; mentionable?: boolean; permissions?: Partial<Record<RolePermission, boolean>>; id?: string } = {},
): Promise<string> {
  const existing = await db.select({ position: schema.roles.position }).from(schema.roles).where(eq(schema.roles.groupId, groupId));
  const position = existing.length === 0 ? 0 : Math.max(...existing.map((r) => r.position)) + 1;
  const roleId = opts.id ?? `role-${Date.now()}-${randomHex(3)}`;
  await db.insert(schema.roles).values({
    id: roleId,
    groupId,
    name,
    color,
    position,
    hoist: opts.hoist ? 1 : 0,
    mentionable: opts.mentionable ? 1 : 0,
    permissions: rolePermissionsJson(opts.permissions ?? {}),
  });
  return roleId;
}

// VIP para todos (1.0.14): o cargo VIP é de todos os membros de todos
// os grupos — selo/cor âmbar, sem destravar permissão nenhuma (o VIP
// nunca teve permissões). Garante o cargo VIP do grupo (cria se um
// grupo legado não tiver) e o atribui ao membro — idempotente.
async function grantVipRole(groupId: string, memberId: string): Promise<void> {
  const existing = await db
    .select({ id: schema.roles.id })
    .from(schema.roles)
    .where(and(eq(schema.roles.groupId, groupId), eq(schema.roles.name, "VIP")));
  let vipRoleId = existing[0]?.id;
  if (!vipRoleId) {
    vipRoleId = await insertRoleRow(groupId, "VIP", TAG_COLOR_TO_HEX.amber!, { id: `tag-vip-${Date.now()}-${randomHex(3)}` });
  }
  await db
    .insert(schema.memberRoles)
    .values({ groupId, memberId, roleId: vipRoleId })
    .onConflictDoNothing();
}

// Cor do cargo mais alto de um membro (menor position): o cliente pinta
// o nome com ela na lista de membros e no chat. null sem cargo.
function highestRoleColor(
  roleIds: string[],
  rolesById: Map<string, { color: string; position: number }>,
): string | null {
  let best: { color: string; position: number } | null = null;
  for (const id of roleIds) {
    const r = rolesById.get(id);
    if (!r) continue;
    // VIP universal (1.0.14, `tag-vip-<grupo>`): todo mundo tem VIP, então
    // ele não pode pintar o nome — senão todos os nomes ficam âmbar. O
    // selo VIP continua existindo; só a cor do nome o ignora.
    if (id.startsWith("tag-vip-")) continue;
    if (!best || r.position < best.position) best = r;
  }
  return best ? best.color : null;
}

// ---------------------------------------------------------------------------
// Convites (1.0.9 — regras do Discord, tabela group_invites).
// ---------------------------------------------------------------------------

// Código novo, único nas duas tabelas (group_invites.code e o código
// legado groups.invite_code): mesmo formato FNF-XXXX-NN de sempre, com
// retentativas em caso de colisão (espaço de ~150M de códigos).
// 1.0.16 (Pacote 10, P1-14): o código também não pode colidir com um
// código personalizado — "FNF-<vanity>" é um link válido, então um
// FNF-XXXX-NN sorteado igual a ele seria ambíguo na resolução.
async function newInviteCode(): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = inviteCode();
    const [inInvites, inGroups] = await Promise.all([
      db.select({ id: schema.groupInvites.id }).from(schema.groupInvites).where(eq(schema.groupInvites.code, code)),
      db.select({ id: schema.groups.id }).from(schema.groups).where(eq(schema.groups.inviteCode, code)),
    ]);
    if (inInvites.length > 0 || inGroups.length > 0) continue;
    const slug = code.replace(/^FNF-/i, "").toLowerCase();
    const inVanity = await db
      .select({ id: schema.groups.id })
      .from(schema.groups)
      .where(eq(schema.groups.vanityCode, slug));
    if (inVanity.length === 0) return code;
  }
  return `FNF-${randomHex(4).toUpperCase()}-${Math.floor(10 + Math.random() * 89)}`;
}

const INVITE_EXPIRY_MS: Record<string, number | null> = {
  "30m": 30 * 60_000,
  "1h": 60 * 60_000,
  "6h": 6 * 60 * 60_000,
  "12h": 12 * 60 * 60_000,
  "1d": 24 * 60 * 60_000,
  "7d": 7 * 24 * 60 * 60_000,
  never: null,
};

type ResolvedInvite =
  | { kind: "invite"; group: typeof schema.groups.$inferSelect; row: typeof schema.groupInvites.$inferSelect }
  | { kind: "legacy"; group: typeof schema.groups.$inferSelect }
  | { kind: "vanity"; group: typeof schema.groups.$inferSelect }
  | null;

// Resolve um código nas três fontes: primeiro group_invites (com
// expiração/usos), depois o código legado do grupo, depois o código
// personalizado (vanity — 1.0.16, Pacote 10, P1-14). null = inexistente.
// O vanity aceita com ou sem o prefixo "FNF-" ("nego" ou "FNF-nego") e
// é insensível a maiúsculas/minúsculas (o cliente guarda o pendente em
// maiúsculas). A ordem importa: um convite avulso vence um vanity com
// o mesmo texto.
async function resolveInviteCode(code: string): Promise<ResolvedInvite> {
  const normalized = code.trim().toUpperCase();
  const rows = await db.select().from(schema.groupInvites);
  const row = rows.find((r) => r.code.toUpperCase() === normalized);
  if (row) {
    const group = (await db.select().from(schema.groups).where(eq(schema.groups.id, row.groupId)))[0];
    if (!group) return null;
    return { kind: "invite", group, row };
  }
  const groups = await db.select().from(schema.groups);
  const legacy = groups.find((g) => g.inviteCode.toUpperCase() === normalized);
  if (legacy) return { kind: "legacy", group: legacy };
  const slug = normalized.replace(/^FNF-/, "").toLowerCase();
  const vanity = groups.find((g) => g.vanityCode !== null && g.vanityCode.toLowerCase() === slug);
  if (vanity) return { kind: "vanity", group: vanity };
  return null;
}

// Contagem de membros visível (resolveInvite e afins): a linha do admin
// do app NÃO conta nos grupos que ele não criou (admin invisível).
async function visibleMemberCount(groupId: string): Promise<number> {
  const rows = await db.select().from(schema.members).where(eq(schema.members.groupId, groupId));
  const adminId = await appAdminUserId();
  if (!adminId) return rows.length;
  const creator = await groupCreatorId(groupId);
  if (creator === adminId) return rows.length;
  return rows.filter((m) => m.userId !== adminId).length;
}

// ---------------------------------------------------------------------------
// Membro temporário (1.0.9): quem entra por convite temporário e não tem
// cargo além do VIP é expulso ao desconectar da voz. A expulsão apaga a linha de
// membro e os dados por grupo da conta (cargos, perfil por servidor,
// silêncios e leituras) — sem apagar o grupo nem as mensagens.
// ---------------------------------------------------------------------------
async function expelTemporaryMember(userId: string, groupId: string): Promise<boolean> {
  const member = (
    await db
      .select()
      .from(schema.members)
      .where(and(eq(schema.members.groupId, groupId), eq(schema.members.userId, userId)))
  )[0];
  if (!member || member.temporary !== 1) return false;
  // VIP para todos (1.0.14): o VIP é de todo mundo e NÃO conta como
  // "ganhar cargo" — só um cargo que não seja o VIP torna o temporário
  // permanente. Sem isso, o VIP dado na entrada mataria o convite
  // temporário: ninguém seria expulso nunca.
  const nonVipRoles = await db
    .select({ roleId: schema.memberRoles.roleId })
    .from(schema.memberRoles)
    .innerJoin(schema.roles, eq(schema.memberRoles.roleId, schema.roles.id))
    .where(
      and(
        eq(schema.memberRoles.groupId, groupId),
        eq(schema.memberRoles.memberId, member.id),
        ne(schema.roles.name, "VIP"),
      ),
    );
  if (nonVipRoles.length > 0) return false; // com cargo (além do VIP), virou permanente
  // Só expulsa sem presença fresca na voz do grupo (quem ainda está
  // falando não é expulso no meio da chamada).
  const roomIds = (await db.select({ id: schema.rooms.id }).from(schema.rooms).where(eq(schema.rooms.groupId, groupId))).map(
    (r) => r.id,
  );
  if (roomIds.length > 0) {
    const fresh = await db
      .select()
      .from(schema.voiceParticipants)
      .where(
        and(
          eq(schema.voiceParticipants.userId, userId),
          inArray(schema.voiceParticipants.roomId, roomIds),
          gt(schema.voiceParticipants.lastSeen, Date.now() - VOICE_STALE_MS),
        ),
      );
    if (fresh.length > 0) return false;
  }
  await db.delete(schema.memberRoles).where(and(eq(schema.memberRoles.groupId, groupId), eq(schema.memberRoles.memberId, member.id)));
  await db.delete(schema.members).where(and(eq(schema.members.groupId, groupId), eq(schema.members.id, member.id)));
  await db
    .delete(schema.memberProfiles)
    .where(and(eq(schema.memberProfiles.groupId, groupId), eq(schema.memberProfiles.userId, userId)));
  await db
    .delete(schema.userGroupSettings)
    .where(and(eq(schema.userGroupSettings.groupId, groupId), eq(schema.userGroupSettings.userId, userId)));
  if (roomIds.length > 0) {
    await db
      .delete(schema.userRoomSettings)
      .where(and(eq(schema.userRoomSettings.userId, userId), inArray(schema.userRoomSettings.roomId, roomIds)));
    await db
      .delete(schema.userRoomRead)
      .where(and(eq(schema.userRoomRead.userId, userId), inArray(schema.userRoomRead.roomId, roomIds)));
  }
  return true;
}

// Faxina periódica (chamada pelo intervalo do server.ts, a cada 5 min):
// expulsa os membros temporários sem cargo além do VIP e sem presença fresca na voz
// do grupo. Cobre o crash/aba fechada sem voiceLeave — a presença some
// sozinha após 60 s sem heartbeat e a faxina expulsa em seguida. Quem
// entrou por convite temporário e nunca entrou na voz também é expulso
// aqui: no FinFo, a permanência temporária está amarrada à sessão de
// voz (não há "ficar online no servidor" sem voz).
export async function sweepTemporaryMembers(): Promise<number> {
  const tempMembers = await db.select().from(schema.members).where(eq(schema.members.temporary, 1));
  let expelled = 0;
  for (const m of tempMembers) {
    if (await expelTemporaryMember(m.userId ?? "", m.groupId)) expelled++;
  }
  return expelled;
}

// ---------------------------------------------------------------------------
// Ícone de grupo e banner de perfil com GIF (1.0.9).
//
// O ícone do grupo era só emoji (updateGroup limitava a 8 caracteres).
// Agora aceita também imagem: data URL (PNG/JPEG/GIF/WebP) ou link
// http(s) — o GIF animado é liberado, igual ao avatar (que já aceitava
// GIF desde a 1.0.2). Emoji curto continua valendo.
// ---------------------------------------------------------------------------
// Ícone de grupo: data URL de até 5 MB binários (~7M de caracteres em
// base64 + prefixo). O teto do zod nos actions (10M) é só sanidade de
// payload — o limite semântico com a mensagem "máx. 5 MB" vive aqui,
// para o erro que chega ao usuário dizer 5 MB.
export function validateGroupIcon(value: string): string | null {
  if (!value) return "Ícone inválido.";
  if (value.length <= 8) return null; // emoji
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/.test(value)) {
    return value.length <= 7000000 ? null : "Ícone muito grande (máx. 5 MB).";
  }
  if (/^https?:\/\/.+/i.test(value)) return null;
  return "Ícone inválido: use um emoji, uma imagem (GIF incluso) ou o link de uma imagem.";
}

// Banner do perfil: data URL de imagem (GIF incluso), link http(s) ou
// "banner:<id>" do catálogo da loja (o catálogo é trabalho do cliente).
// Vazio limpa o banner.
function validateBannerUrl(value: string): string | null {
  if (!value) return null;
  if (value.startsWith("banner:")) return value.length <= 80 ? null : "Banner inválido.";
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/.test(value)) {
    return value.length <= 450000 ? null : "Banner muito grande (máx. ~330 KB).";
  }
  if (/^https?:\/\/.+/i.test(value)) return null;
  return "Banner inválido: envie uma imagem (GIF incluso), cole o link de uma imagem ou escolha um banner da loja.";
}

// Identidade por usuário: cada conta tem a SUA linha de membro em cada
// grupo — nunca mais uma única linha "me" compartilhada, que o login
// anterior renomeava para quem acabasse de entrar (e fazia todos os
// usuários aparecerem com o mesmo nome, no chat e na lista de membros).
function memberIdForUser(userId: string): string {
  return `mem-${userId}`;
}

// Sufixo de cargo do nome ("Nome (Fundador)" -> " (Fundador)").
function roleSuffix(name: string): string {
  const idx = name.indexOf(" (");
  return idx >= 0 ? name.slice(idx) : "";
}

// Nome sem o sufixo de cargo ("Nome (Fundador)" -> "Nome", 1.0.14).
// O sufixo continua no banco nas linhas legadas — o fallback de
// createdBy em loadState usa a linha do fundador para grupos antigos
// sem groups.created_by — mas nunca aparece na interface nem em
// mensagens novas.
function stripRoleSuffix(name: string): string {
  const idx = name.indexOf(" (");
  return (idx >= 0 ? name.slice(0, idx) : name).trim();
}

type MemberRow = typeof schema.members.$inferSelect;

// Garante a linha de membro da conta num grupo:
// 1. já existe uma linha com esse userId -> só atualiza o nome (mantém o
//    sufixo de cargo);
// 2. sem ela e com claimLegacy, a primeira linha legada sem dono ("me",
//    userId NULL) do grupo é reivindicada pela conta (o UPDATE é
//    condicional no userId NULL, então só um login ganha a disputa);
// 3. senão, insere uma linha nova (peão 👤, sem tags, sem sufixo).
async function ensureMemberRowForUserInGroup(
  user: typeof schema.users.$inferSelect,
  groupId: string,
  claimLegacy: boolean,
): Promise<MemberRow> {
  const own = await db
    .select()
    .from(schema.members)
    .where(and(eq(schema.members.groupId, groupId), eq(schema.members.userId, user.id)));
  if (own[0]) {
    const next = `${user.displayName}${roleSuffix(own[0].name)}`;
    if (next !== own[0].name) {
      await db
        .update(schema.members)
        .set({ name: next })
        .where(and(eq(schema.members.groupId, groupId), eq(schema.members.id, own[0].id)));
      return { ...own[0], name: next };
    }
    return own[0];
  }
  if (claimLegacy) {
    // Linhas de bot (id `bot-*`, userId NULL) nunca são reivindicadas:
    // um bot não é conta de usuário e não pode virar a linha de ninguém.
    const legacy = (
      await db
        .select()
        .from(schema.members)
        .where(and(eq(schema.members.groupId, groupId), isNull(schema.members.userId)))
    ).filter((m) => !isBotMemberId(m.id));
    const candidate = legacy.find((m) => m.id === "me") ?? legacy[0];
    if (candidate) {
      const next = `${user.displayName}${roleSuffix(candidate.name)}`;
      await db
        .update(schema.members)
        .set({ userId: user.id, name: next })
        .where(
          and(
            eq(schema.members.groupId, groupId),
            eq(schema.members.id, candidate.id),
            isNull(schema.members.userId),
          ),
        );
      const claimed = await db
        .select()
        .from(schema.members)
        .where(and(eq(schema.members.groupId, groupId), eq(schema.members.id, candidate.id)));
      if (claimed[0]?.userId === user.id) return claimed[0];
      // Outro login reivindicou a linha primeiro: cai para a inserção.
    }
  }
  const memberId = memberIdForUser(user.id);
  const siblings = await db
    .select({ id: schema.members.id })
    .from(schema.members)
    .where(eq(schema.members.groupId, groupId));
  await db
    .insert(schema.members)
    .values({
      groupId,
      id: memberId,
      name: user.displayName,
      pawn: "👤",
      magic: null,
      isSelf: 0,
      sort: siblings.length,
      userId: user.id,
      // 1.0.16 (P0-6/P1-10): entrada + primeira atividade na criação.
      joinedAt: Date.now(),
      lastSeenAt: Date.now(),
    })
    .onConflictDoNothing();
  const row = await db
    .select()
    .from(schema.members)
    .where(and(eq(schema.members.groupId, groupId), eq(schema.members.userId, user.id)));
  if (row[0]) return row[0];
  const byId = await db
    .select()
    .from(schema.members)
    .where(and(eq(schema.members.groupId, groupId), eq(schema.members.id, memberId)));
  if (!byId[0]) throw new Error("Falha ao criar sua linha de membro no grupo.");
  return byId[0];
}

// Reivindica a linha legada sem dono de UM grupo (o primeiro login leva
// o grupo), sem nunca inserir linha nova: entrar num grupo só criando ou
// por convite. Se a conta já tem linha no grupo, só atualiza o nome.
async function claimLegacyRowForUserInGroup(
  user: typeof schema.users.$inferSelect,
  groupId: string,
): Promise<void> {
  const own = await db
    .select()
    .from(schema.members)
    .where(and(eq(schema.members.groupId, groupId), eq(schema.members.userId, user.id)));
  if (own[0]) {
    const next = `${user.displayName}${roleSuffix(own[0].name)}`;
    if (next !== own[0].name) {
      await db
        .update(schema.members)
        .set({ name: next })
        .where(and(eq(schema.members.groupId, groupId), eq(schema.members.id, own[0].id)));
    }
    return;
  }
  // Linhas de bot (id `bot-*`, userId NULL) nunca são reivindicadas.
  const legacy = (
    await db
      .select()
      .from(schema.members)
      .where(and(eq(schema.members.groupId, groupId), isNull(schema.members.userId)))
  ).filter((m) => !isBotMemberId(m.id));
  const candidate = legacy.find((m) => m.id === "me") ?? legacy[0];
  if (!candidate) return;
  const next = `${user.displayName}${roleSuffix(candidate.name)}`;
  await db
    .update(schema.members)
    .set({ userId: user.id, name: next })
    .where(
      and(
        eq(schema.members.groupId, groupId),
        eq(schema.members.id, candidate.id),
        isNull(schema.members.userId),
      ),
    );
}

// No login, a conta só reivindica as linhas legadas sem dono (grupos
// criados antes da identidade por usuário). Login NUNCA insere linha de
// membro: quem não foi convidado não entra em grupo nenhum. Um login
// nunca renomeia a linha de outra conta: cada um só toca nas suas.
export async function ensureMemberRowsForUser(user: typeof schema.users.$inferSelect): Promise<void> {
  const groupRows = await db.select({ id: schema.groups.id }).from(schema.groups);
  for (const g of groupRows) {
    await claimLegacyRowForUserInGroup(user, g.id);
  }
}

export async function startAuthSession(user: typeof schema.users.$inferSelect): Promise<AuthResponse> {
  await ensureMemberRowsForUser(user);
  const token = await createSession(user.id);
  return { token, account: toAccount(user) };
}

async function freshParticipants(ctx: Ctx, roomId: string) {
    const cutoff = Date.now() - VOICE_STALE_MS;
  const rows = await db
    .select()
    .from(schema.voiceParticipants)
    .where(eq(schema.voiceParticipants.roomId, roomId))
    .orderBy(asc(schema.voiceParticipants.displayName));
  // Admin invisível (1.0.9): o peer dele não aparece na voz dos grupos
  // que ele não criou — nem para os outros, nem para ele mesmo.
  const room = (await db.select().from(schema.rooms).where(eq(schema.rooms.id, roomId)))[0];
  const hiddenUserIds = new Set<string>();
  if (room) {
    const adminId = await appAdminUserId();
    if (adminId) {
      const creator = await groupCreatorId(room.groupId);
      if (creator !== adminId) hiddenUserIds.add(adminId);
    }
  }
  return rows
    .filter((r) => r.lastSeen >= cutoff)
    .filter((r) => !(r.userId && hiddenUserIds.has(r.userId)))
    .map((r) => ({
      peerId: r.peerId,
      displayName: r.displayName,
      pawn: r.pawn,
      muted: r.muted === 1,
      sharing: r.sharing === 1,
      video: r.video === 1,
      userId: r.userId ?? null,
      ...(joinedAtOf(roomId, r.peerId) !== null ? { joinedAt: joinedAtOf(roomId, r.peerId) ?? undefined } : {}),
    }));
}

// Início da sessão de voz a partir das linhas frescas de uma sala:
// sala vazia apaga o registro (cobre o crash sem voiceLeave — o
// heartbeat para e a leitura seguinte reconcilia). Devolve null sem
// registro real, mesmo com participantes (reinício no meio da chamada).
async function freshVoiceSessionStart(roomId: string): Promise<number | null> {
  const cutoff = Date.now() - VOICE_STALE_MS;
  const rows = await db
    .select({ lastSeen: schema.voiceParticipants.lastSeen })
    .from(schema.voiceParticipants)
    .where(eq(schema.voiceParticipants.roomId, roomId));
  return voiceSessionStart(roomId, rows.some((r) => r.lastSeen >= cutoff));
}

// Sessões de compartilhamento frescas de uma sala (last_seen < 25 s).
async function freshShareSessions(roomId: string) {
  const cutoff = Date.now() - VOICE_STALE_MS;
  const rows = await db
    .select()
    .from(schema.shareSessions)
    .where(eq(schema.shareSessions.roomId, roomId))
    .orderBy(asc(schema.shareSessions.displayName));
  return rows
    .filter((r) => r.lastSeen >= cutoff)
    .map((r) => ({ sessionId: r.id, peerId: r.peerId, displayName: r.displayName, kind: r.kind, userId: r.userId }));
}

const participantShape = z.object({
  peerId: z.string(),
  displayName: z.string(),
  pawn: z.string(),
  muted: z.boolean(),
  sharing: z.boolean(),
  video: z.boolean(),
  userId: z.string().nullable(),
  // Instante da entrada atual: muda quando a pessoa sai e volta. Ausente
  // sem registro (servidor reiniciou no meio da chamada).
  joinedAt: z.number().optional(),
});
const participantsResponse = z.object({
  participants: z.array(participantShape),
  present: z.boolean(),
  // Início da sessão de voz da sala (1.0.16 — Pacote 5): epoch ms do
  // primeiro join; null sem chamada ativa ou sem registro real.
  startedAt: z.number().nullable(),
  // Versão desta lista: o cliente descarta uma resposta mais velha que a
  // que já tem.
  presenceSeq: z.number().optional(),
});

// 1.0.7.1 — vínculo peer ↔ conta: um peerId só pode ser usado por quem
// é dono da linha de presença. Linhas legadas com userId NULL (pré-0019)
// são órfãs e podem ser assumidas por quem entrar com aquele peerId.
async function ownVoicePeerRow(roomId: string, peerId: string) {
  const rows = await db
    .select()
    .from(schema.voiceParticipants)
    .where(and(eq(schema.voiceParticipants.roomId, roomId), eq(schema.voiceParticipants.peerId, peerId)));
  return rows[0] ?? null;
}

function assertOwnPeer(row: { userId: string | null } | null, userId: string): void {
  if (row && row.userId !== null && row.userId !== userId) {
    throw new Error("Este peer pertence a outro usuário.");
  }
}

// ---------------------------------------------------------------------------
// Seed: the user's prototype initial data, imported verbatim, exactly once
// ---------------------------------------------------------------------------
async function seedIfEmpty(ctx: Ctx): Promise<boolean> {
  // STANDALONE: a produção começa com o banco LIMPO — sem os grupos,
  // membros e mensagens de demonstração do protótipo e sem nenhuma conta
  // de teste. Só garante a linha do perfil (id 1), que o resto do app
  // espera que exista. O primeiro usuário cria o próprio grupo.
  void ctx;
  const existing = await db.select().from(schema.profile);
  if (existing.length === 0) {
    await db.insert(schema.profile).values({ id: 1, coins: 0, lifetimeActive: 1, theme: "dark" });
  }
  return false;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

// Prints no chat: a imagem viaja como data URL (PNG/JPEG/GIF/WebP) dentro
// da mensagem. O cliente reduz a imagem antes de enviar (máx. ~2 MB); o
// servidor só aceita o formato esperado e o teto de tamanho — nunca confia
// no que o cliente diz que enviou.
const MAX_IMAGE_DATA_URL = 2_800_000; // ~2 MB de imagem em base64
const IMAGE_DATA_URL_RE = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/;
export function validChatImage(image: string | null | undefined): image is string {
  return typeof image === "string" && image.length <= MAX_IMAGE_DATA_URL && IMAGE_DATA_URL_RE.test(image);
}

// 1.0.7.1: chamada 1:1 em "ringing" expira após 60 s sem resposta — sem
// isso o startCall reutilizava a chamada morta e nunca re-notificava.
// Expirar também descarta o convite pendente da chamada.
async function expireStaleRinging(callId: string): Promise<void> {
  const call = (await db.select().from(schema.calls).where(eq(schema.calls.id, callId)))[0];
  if (!call || call.status !== "ringing") return;
  if (Date.now() - call.createdAt <= 60_000) return;
  await db.update(schema.calls).set({ status: "ended", endedAt: Date.now() }).where(eq(schema.calls.id, callId));
  await db
    .update(schema.notifications)
    .set({ status: "dismissed", readAt: Date.now() })
    .where(
      and(
        eq(schema.notifications.kind, "call-invite"),
        like(schema.notifications.payload, `%"callId":"${callId}"%`),
      ),
    );
}

// ---------------------------------------------------------------------------
// PACOTE 9 da 1.0.16 (migração 0033): formas das respostas de Onboarding,
// webhooks, palco e solicitação de entrada.
// ---------------------------------------------------------------------------

const onboardingAnswerShape = z.object({
  id: z.string(),
  label: z.string(),
  emoji: z.string(),
  channelIds: z.array(z.string()),
  roleIds: z.array(z.string()),
  position: z.number(),
});

const onboardingQuestionShape = z.object({
  id: z.string(),
  question: z.string(),
  askBeforeJoin: z.boolean(),
  allowMultiple: z.boolean(),
  required: z.boolean(),
  position: z.number(),
  answers: z.array(onboardingAnswerShape),
});

const webhookShape = z.object({
  id: z.string(),
  channelId: z.string(),
  channelName: z.string(),
  name: z.string(),
  avatar: z.string().nullable(),
  token: z.string(),
  createdBy: z.string().nullable(),
  createdByName: z.string().nullable(),
  createdAt: z.number(),
});

const joinRequestShape = z.object({
  id: z.string(),
  userId: z.string(),
  userName: z.string(),
  answers: z.array(z.string()),
  status: z.enum(["pending", "approved", "rejected"]),
  reviewedBy: z.string().nullable(),
  reviewedByName: z.string().nullable(),
  createdAt: z.number(),
  reviewedAt: z.number().nullable(),
});

const templateSnapshotShape = z.object({
  version: z.literal(1),
  categories: z.array(z.object({ id: z.string(), name: z.string(), sort: z.number() })),
  rooms: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      type: z.string(),
      sort: z.number(),
      categoryId: z.string().nullable(),
      restricted: z.number(),
      slowmodeSeconds: z.number(),
      isSpoiler: z.number(),
      topic: z.string().nullable(),
      permissionsSynced: z.number(),
    }),
  ),
  roles: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      color: z.string(),
      position: z.number(),
      hoist: z.number(),
      mentionable: z.number(),
      permissions: z.record(z.string(), z.boolean()),
    }),
  ),
  categoryOverrides: z.array(
    z.object({ categoryId: z.string(), targetType: z.string(), targetId: z.string(), allow: z.array(z.string()), deny: z.array(z.string()) }),
  ),
  roomOverrides: z.array(
    z.object({ roomId: z.string(), targetType: z.string(), targetId: z.string(), allow: z.array(z.string()), deny: z.array(z.string()) }),
  ),
});
type TemplateSnapshot = z.infer<typeof templateSnapshotShape>;

// Modelos de servidor (1.0.16 — Pacote 10, P1-9): o snapshot é a
// estrutura do grupo — categorias, salas, cargos e permissões (por
// canal e por categoria). NÃO guarda membros, mensagens, convites,
// webhooks, regras, eventos nem onboarding: o grupo novo nasce vazio,
// só com a estrutura. Sobrescritas por MEMBRO não transferem (o grupo
// novo não tem membros ainda) — só as de cargo e @everyone.
async function buildTemplateSnapshot(groupId: string): Promise<TemplateSnapshot> {
  const [cats, roomRows, roleRows, catOvrs, roomOvrs] = await Promise.all([
    db.select().from(schema.roomCategories).where(eq(schema.roomCategories.groupId, groupId)).orderBy(asc(schema.roomCategories.sort)),
    db.select().from(schema.rooms).where(eq(schema.rooms.groupId, groupId)).orderBy(asc(schema.rooms.sort)),
    db.select().from(schema.roles).where(eq(schema.roles.groupId, groupId)).orderBy(asc(schema.roles.position)),
    db.select().from(schema.categoryOverrides),
    db.select().from(schema.roomOverrides),
  ]);
  const catIds = new Set(cats.map((c) => c.id));
  const roomIds = new Set(roomRows.map((r) => r.id));
  return {
    version: 1,
    categories: cats.map((c) => ({ id: c.id, name: c.name, sort: c.sort })),
    rooms: roomRows.map((r) => ({
      id: r.id,
      name: r.name,
      type: r.type,
      sort: r.sort,
      categoryId: r.categoryId ?? null,
      restricted: r.restricted,
      slowmodeSeconds: r.slowmodeSeconds,
      isSpoiler: r.isSpoiler,
      topic: r.topic ?? null,
      permissionsSynced: r.permissionsSynced,
    })),
    roles: roleRows.map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      position: r.position,
      hoist: r.hoist,
      mentionable: r.mentionable,
      permissions: parseRolePermissions(r.permissions),
    })),
    categoryOverrides: catOvrs
      .filter((o) => catIds.has(o.categoryId))
      .map((o) => ({ categoryId: o.categoryId, targetType: o.targetType, targetId: o.targetId, allow: parseStringArray(o.allow), deny: parseStringArray(o.deny) })),
    roomOverrides: roomOvrs
      .filter((o) => roomIds.has(o.roomId))
      .map((o) => ({ roomId: o.roomId, targetType: o.targetType, targetId: o.targetId, allow: parseStringArray(o.allow), deny: parseStringArray(o.deny) })),
  };
}

function structureHashOfSnapshot(snapshot: TemplateSnapshot): string {
  return createHash("sha256").update(JSON.stringify(snapshot)).digest("hex").slice(0, 16);
}

function parseTemplateSnapshot(raw: string | null): TemplateSnapshot | null {
  if (!raw) return null;
  try {
    const parsed = templateSnapshotShape.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function templatePreviewOf(snapshot: TemplateSnapshot): {
  categories: { id: string; name: string }[];
  rooms: { id: string; name: string; type: string; categoryId: string | null }[];
  roles: { id: string; name: string; color: string }[];
} {
  return {
    categories: snapshot.categories.map((c) => ({ id: c.id, name: c.name })),
    rooms: snapshot.rooms.map((r) => ({ id: r.id, name: r.name, type: r.type, categoryId: r.categoryId })),
    roles: snapshot.roles.map((r) => ({ id: r.id, name: r.name, color: r.color })),
  };
}

export const Actions = {
  // -------------------------------------------------------------------------
  // Accounts: cadastro e login (usuário e senha, ou conta Google/Gmail)
  // -------------------------------------------------------------------------
  registerAccount: defineAction({
    description: "Creates a FinFo account with username, e-mail and password (stored as a salted hash) and starts a session. LGPD: requires date of birth (18+ only, verified server-side) and acceptance of the Privacy Policy and Terms of Use; the consent is stamped with the current policy version.",
    request: z.object({
      displayName: z.string().trim().min(2).max(40),
      username: z
        .string()
        .trim()
        .min(3)
        .max(20)
        .regex(/^[a-zA-Z0-9_.-]+$/, "Use apenas letras, números, ponto, traço ou sublinhado."),
      email: z.string().trim().email("E-mail inválido.").max(120),
      password: z.string().min(6).max(72),
      // LGPD: data de nascimento em ms + os dois aceites. Opcionais no
      // schema para não quebrar clientes antigos, mas obrigatórios na
      // validação abaixo (validateLgpdConsent rejeita sem eles).
      dateOfBirth: z.number().int().positive().optional(),
      acceptedPrivacy: z.boolean().optional(),
      acceptedTerms: z.boolean().optional(),
    }),
    response: authResponse,
    async handler(ctx, args): Promise<AuthResponse> {
            await seedIfEmpty(ctx);
      // LGPD: idade e aceites validados no servidor, antes de qualquer
      // outra checagem — o cliente só espelha esta validação na tela.
      const consent = validateLgpdConsent(args);
      const now = Date.now();
      const username = args.username.toLowerCase();
      const email = args.email.toLowerCase();
      const all = await db.select().from(schema.users);
      if (all.some((u) => u.username === username)) throw new Error("Este usuário já está em uso. Escolha outro.");
      if (all.some((u) => u.email === email)) throw new Error("Este e-mail já tem uma conta. Faça login.");
      // Banner aleatório + cor do nome aleatória por padrão (decisão do
      // Allef, 2026-12-11; migração 0035): a conta já nasce com um
      // banner sorteado dos 85 e uma cor sorteada da paleta — nunca
      // sobrescreve nada, porque a conta acabou de nascer. O banner
      // sorteado ganha a linha em owned_banners (registro de posse).
      const defaultBannerId = randomBannerId();
      const user: typeof schema.users.$inferSelect = {
        id: `usr-${Date.now()}-${randomHex(4)}`,
        username,
        email,
        displayName: args.displayName,
        provider: "password",
        passwordHash: await hashPassword(args.password),
        createdAt: now,
        dateOfBirth: consent.dateOfBirth,
        consentPrivacyAt: now,
        consentTermsAt: now,
        consentVersion: LGPD_POLICY_VERSION,
        // Powers liberados para os 100 primeiros: quem chega enquanto
        // ainda há menos de 100 contas ganha o grant (é a conta nº
        // all.length + 1, por ordem de criação).
        powersFree: all.length < 100 ? 1 : 0,
        bannerUrl: `banner:${defaultBannerId}`,
        about: null,
        // Avatar por conta (1.0.15, migração 0025): conta nova começa
        // sem foto — o cliente mostra o avatar padrão por id.
        avatarUrl: null,
        // Cor/glow do nome, peão e status POR USUÁRIO (migração 0035).
        nickCode: randomNickCode(),
        pawnFx: null,
        statusText: null,
      };
      await db.insert(schema.users).values(user);
      await db.insert(schema.ownedBanners).values({ userId: user.id, bannerId: defaultBannerId, boughtAt: now }).onConflictDoNothing();
      return startAuthSession(user);
    },
  }),

  confirmLgpdConsent: defineAction({
    description: "Records the signed-in account's date of birth and acceptance of the Privacy Policy and Terms of Use (18+ only, verified server-side from the birth date). Used by first Google login (Google does not provide a birth date) and by legacy accounts without consent on record. Returns the refreshed state, with needsLgpdConsent false.",
    request: z.object({
      token: z.string().min(1).max(200),
      dateOfBirth: z.number().int().positive().optional(),
      acceptedPrivacy: z.boolean().optional(),
      acceptedTerms: z.boolean().optional(),
    }),
    response: z.object({ ok: z.literal(true), state: stateResponse }),
    async handler(ctx, args): Promise<{ ok: true; state: StateResponse }> {
      const user = await requireUser(ctx, args.token);
      const consent = validateLgpdConsent(args);
      const now = Date.now();
      await db
        .update(schema.users)
        .set({
          dateOfBirth: consent.dateOfBirth,
          consentPrivacyAt: now,
          consentTermsAt: now,
          consentVersion: LGPD_POLICY_VERSION,
        })
        .where(eq(schema.users.id, user.id));
      return { ok: true as const, state: await loadState(ctx, user.id) };
    },
  }),

  loginAccount: defineAction({
    description: "Signs in with username or e-mail plus password and starts a session.",
    request: z.object({
      identifier: z.string().trim().min(1).max(120),
      password: z.string().min(1).max(72),
    }),
    response: authResponse,
    async handler(ctx, args): Promise<AuthResponse> {
            await seedIfEmpty(ctx);
      const identifier = args.identifier.toLowerCase();
      const all = await db.select().from(schema.users);
      const user = all.find((u) => u.username === identifier || u.email === identifier);
      if (!user) throw new Error("Conta não encontrada. Confira o usuário ou e-mail, ou crie uma conta.");
      if (user.provider === "google" || !user.passwordHash) {
        throw new Error("Esta conta foi criada com o Google. Use o botão \"Continuar com o Google\".");
      }
      if (!(await verifyPassword(args.password, user.passwordHash))) throw new Error("Senha incorreta. Tente de novo.");
      return startAuthSession(user);
    },
  }),

  googleSignIn: defineAction({
    description: "DESATIVADO no standalone (placeholder do login Google). O OAuth de verdade vive em /auth/google; esta action só existe para o cliente mostrar o erro explicativo.",
    request: z.object({
      name: z.string().trim().min(2).max(60),
      email: z.string().trim().email("E-mail inválido.").max(120),
    }),
    response: authResponse,
    async handler(_ctx, _args): Promise<AuthResponse> {
      // DESATIVADO no standalone: o formulário antigo aceitava qualquer
      // nome/Gmail digitado sem verificar nada no Google — qualquer pessoa
      // poderia entrar como outra pessoa. O login Google de verdade é o
      // fluxo OAuth em /auth/google (server/src/google-oauth.ts), que só
      // funciona depois que o dono criar o client ID no Google Cloud e
      // configurar GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET.
      throw new Error(
        "O login com Google ainda não está configurado neste servidor. Peça ao dono do FinFo para configurar o OAuth do Google; enquanto isso, crie sua conta com usuário e senha.",
      );
    },
  }),

  getSession: defineAction({
    description: "Returns the account behind a session token, or null when the session is missing or expired.",
    request: z.object({ token: z.string().min(1).max(200) }),
    response: sessionResponse,
    async handler(ctx, args): Promise<z.infer<typeof sessionResponse>> {
      const user = await userForToken(ctx, args.token);
      return { account: user ? toAccount(user) : null };
    },
  }),

  logout: defineAction({
    description: "Ends a session: deletes its token server-side so it can no longer be used.",
    request: z.object({ token: z.string().min(1).max(200) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
            await db.delete(schema.sessions).where(eq(schema.sessions.token, args.token));
      return { ok: true as const };
    },
  }),

  changePassword: defineAction({
    description: "Changes the signed-in password account's password after verifying the current one.",
    request: z.object({
      token: z.string().min(1).max(200),
      currentPassword: z.string().min(1).max(72),
      newPassword: z.string().min(6).max(72),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
            const user = await userForToken(ctx, args.token);
      if (!user) throw new Error("Sessão expirada. Faça login de novo.");
      if (user.provider === "google" || !user.passwordHash) {
        throw new Error("Contas do Google não usam senha no FinFo.");
      }
      if (!(await verifyPassword(args.currentPassword, user.passwordHash))) {
        throw new Error("A senha atual está incorreta.");
      }
      await db
        .update(schema.users)
        .set({ passwordHash: await hashPassword(args.newPassword) })
        .where(eq(schema.users.id, user.id));
      return { ok: true as const };
    },
  }),

  // -------------------------------------------------------------------------
  // LGPD: exportação e exclusão dos próprios dados
  // -------------------------------------------------------------------------
  exportMyData: defineAction({
    description: "Returns a JSON export with ONLY the signed-in account's own per-user data (account, consent record, group memberships, group messages sent, private chats, friends). The nick color/glow, pawn effect and status text ARE included since migration 0035 (per-user in users.nick_code / users.pawn_fx / users.status_text). Avatar, theme, Coins and powers are NOT included: they live in global tables shared by all accounts (single profile row, owned_magics without a user id) and are flagged as shared data in the export instead. Other users appear only by display name where strictly needed (e.g. the other participant of a private chat). Never includes third-party e-mails or password hashes.",
    request: z.object({ token: z.string().min(1).max(200) }),
    response: z.object({
      exportedAt: z.string(),
      policyVersion: z.string(),
      account: z.object({
        id: z.string(),
        username: z.string(),
        email: z.string().nullable(),
        displayName: z.string(),
        provider: z.enum(["password", "google"]),
        createdAt: z.string(),
        dateOfBirth: z.string().nullable(),
      }),
      consent: z
        .object({ privacyAt: z.string().nullable(), termsAt: z.string().nullable(), version: z.string().nullable() })
        .nullable(),
      // LGPD — dados COMPARTILHADOS (não são "meus dados"): nesta versão
      // do FinFo, avatar, nick, tema, Coins e powers vivem em tabelas
      // globais sem dono (profile é uma linha única id 1; owned_magics
      // só tem magicId, sem userId) e são compartilhados entre todas as
      // contas do banco. Por isso NÃO entram na exportação como dados
      // pessoais — este campo só registra o fato, para não induzir a
      // erro. Torná-los por usuário exige migração futura (ver relatório).
      sharedData: z.object({ note: z.string(), fields: z.array(z.string()) }),
      groups: z.array(z.object({ id: z.string(), name: z.string(), memberName: z.string(), tags: z.array(z.string()) })),
      groupMessages: z.array(
        z.object({
          id: z.number(),
          groupId: z.string(),
          groupName: z.string(),
          roomId: z.string(),
          roomName: z.string(),
          text: z.string(),
          hasImage: z.boolean(),
          createdAt: z.string(),
        }),
      ),
      privateMessages: z.array(
        z.object({
          id: z.number(),
          peerName: z.string(),
          direction: z.enum(["sent", "received"]),
          text: z.string(),
          hasImage: z.boolean(),
          createdAt: z.string(),
        }),
      ),
      friends: z.array(z.object({ userId: z.string(), displayName: z.string(), username: z.string(), avatarUrl: z.string().nullable() })),
      // Menus de contexto (1.0.6): notas, apelidos de amigo, bloqueios,
      // perfis por servidor, configurações de grupo/sala, leitura,
      // eventos e RSVPs, pastas, denúncias, chamadas e notificações.
      notes: z.array(
        z.object({ targetUserId: z.string(), targetName: z.string(), note: z.string(), updatedAt: z.string() }),
      ),
      friendNicknames: z.array(
        z.object({ friendUserId: z.string(), friendName: z.string(), nickname: z.string(), updatedAt: z.string() }),
      ),
      blocks: z.array(
        z.object({ blockedUserId: z.string(), blockedName: z.string(), kind: z.string(), createdAt: z.string() }),
      ),
      serverProfiles: z.array(
        z.object({
          groupId: z.string(),
          groupName: z.string(),
          nickname: z.string().nullable(),
          avatarUrl: z.string().nullable(),
          updatedAt: z.string(),
        }),
      ),
      groupSettings: z.array(
        z.object({
          groupId: z.string(),
          groupName: z.string(),
          mutedUntil: z.string().nullable(),
          notifications: z.string(),
          hideMutedChannels: z.boolean(),
        }),
      ),
      roomSettings: z.array(
        z.object({ roomId: z.string(), roomName: z.string(), groupId: z.string(), muted: z.boolean() }),
      ),
      readState: z.array(
        z.object({ roomId: z.string(), roomName: z.string(), groupId: z.string(), lastReadAt: z.string() }),
      ),
      myEvents: z.array(
        z.object({
          id: z.string(),
          groupId: z.string(),
          groupName: z.string(),
          roomId: z.string().nullable(),
          name: z.string(),
          description: z.string(),
          startsAt: z.string(),
          createdAt: z.string(),
        }),
      ),
      myRsvps: z.array(
        z.object({ eventId: z.string(), eventName: z.string(), groupId: z.string(), status: z.string() }),
      ),
      folders: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          sort: z.number(),
          groupIds: z.array(z.string()),
          createdAt: z.string(),
        }),
      ),
      myReports: z.array(
        z.object({
          id: z.string(),
          groupId: z.string(),
          groupName: z.string(),
          reason: z.string(),
          details: z.string(),
          status: z.string(),
          createdAt: z.string(),
        }),
      ),
      calls: z.array(
        z.object({
          id: z.string(),
          otherUserId: z.string(),
          otherName: z.string(),
          direction: z.enum(["outgoing", "incoming"]),
          status: z.string(),
          createdAt: z.string(),
          endedAt: z.string().nullable(),
        }),
      ),
      notifications: z.array(
        z.object({
          id: z.string(),
          kind: z.string(),
          payload: z.string(),
          status: z.string(),
          createdAt: z.string(),
          readAt: z.string().nullable(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const [groupRows, roomRows, memberRows, memberRoleRows, roleRows, userRows] = await Promise.all([
        db.select().from(schema.groups),
        db.select().from(schema.rooms),
        db.select().from(schema.members),
        db.select().from(schema.memberRoles),
        db.select().from(schema.roles),
        db.select().from(schema.users),
      ]);
      const groupById = new Map(groupRows.map((g) => [g.id, g]));
      const roomById = new Map(roomRows.map((r) => [r.id, r]));
      const tagNameById = new Map(roleRows.map((t) => [t.id, t.name]));
      const userNameById = new Map(userRows.map((u) => [u.id, u.displayName]));
      const memberNameById = new Map(memberRows.map((m) => [m.id, m.name]));
      const nameOf = (id: string): string => memberNameById.get(id) ?? userNameById.get(id) ?? id;
      // Linhas de membro DESTA conta (uma por grupo) — o id da linha é
      // o que as mensagens de grupo e os PVs usam como remetente/par.
      const ownMembers = memberRows.filter((m) => m.userId === user.id);
      const ownMemberIds = ownMembers.map((m) => m.id);
      const ownMemberIdSet = new Set(ownMemberIds);

      const groups = ownMembers
        .map((m) => {
          const g = groupById.get(m.groupId);
          if (!g) return null;
          const tags = memberRoleRows
            .filter((mt) => mt.groupId === m.groupId && mt.memberId === m.id)
            .map((mt) => tagNameById.get(mt.roleId) ?? mt.roleId);
          return { id: g.id, name: g.name, memberName: m.name, tags };
        })
        .filter((g): g is NonNullable<typeof g> => g !== null);

      // Mensagens de grupo enviadas por esta conta: authorId é a fonte
      // de verdade; mensagens legadas sem authorId entram quando o
      // remetente é uma linha de membro desta conta.
      const allMessages = await db.select().from(schema.messages);
      const groupMessages = allMessages
        .filter((m) => m.authorId === user.id || (m.authorId === null && ownMemberIdSet.has(m.senderId)))
        .map((m) => {
          const room = roomById.get(m.roomId);
          const group = room ? groupById.get(room.groupId) : undefined;
          return {
            id: m.id,
            groupId: room?.groupId ?? "",
            groupName: group?.name ?? "",
            roomId: m.roomId,
            roomName: room?.name ?? "",
            text: m.text,
            hasImage: m.image !== null,
            createdAt: new Date(m.createdAt).toISOString(),
          };
        });

      // PVs da conta: enviados por ela (authorId) ou recebidos por ela
      // (a conversa é endereçada ao seu id de conta ou de membro). O
      // outro participante aparece só pelo nome — nunca e-mail/senha.
      const pvPeerIds = [user.id, ...ownMemberIds];
      const pvRows = await db
        .select()
        .from(schema.pvMessages)
        .where(or(eq(schema.pvMessages.authorId, user.id), inArray(schema.pvMessages.peerId, pvPeerIds)))
        .orderBy(asc(schema.pvMessages.id));
      const privateMessages = pvRows.map((r) => {
        const sent = r.authorId === user.id;
        // Enviada: o outro é o peerId da conversa. Recebida: o outro é
        // quem escreveu (authorId); sem autor (legada), não dá para
        // identificar — aparece como "Desconhecido".
        const otherId = sent ? r.peerId : (r.authorId ?? null);
        return {
          id: r.id,
          peerName: otherId ? nameOf(otherId) : "Desconhecido",
          direction: (sent ? "sent" : "received") as "sent" | "received",
          text: r.text,
          hasImage: r.image !== null,
          createdAt: new Date(r.createdAt).toISOString(),
        };
      });

      const friendshipRows = await db
        .select()
        .from(schema.friendships)
        .where(
          or(
            and(eq(schema.friendships.requesterId, user.id), eq(schema.friendships.status, "accepted")),
            and(eq(schema.friendships.addresseeId, user.id), eq(schema.friendships.status, "accepted")),
          ),
        );
      const friends = friendshipRows
        .map((f) => {
          const otherId = f.requesterId === user.id ? f.addresseeId : f.requesterId;
          const other = userRows.find((u) => u.id === otherId);
          return other ? { userId: other.id, displayName: other.displayName, username: other.username, avatarUrl: other.avatarUrl ?? null } : null;
        })
        .filter((f): f is NonNullable<typeof f> => f !== null);

      // Menus de contexto (1.0.6): só as linhas DESTA conta.
      const [
        noteRows,
        friendNicknameRows,
        blockRows,
        serverProfileRows,
        groupSettingRows,
        roomSettingRows,
        readRows,
        myEventRows,
        myRsvpRows,
        folderRows,
        folderItemRows,
        myReportRows,
        callRows,
        notificationRows,
      ] = await Promise.all([
        db.select().from(schema.userNotes).where(eq(schema.userNotes.ownerId, user.id)),
        db.select().from(schema.friendNicknames).where(eq(schema.friendNicknames.ownerId, user.id)),
        db.select().from(schema.userBlocks).where(eq(schema.userBlocks.blockerId, user.id)),
        db.select().from(schema.memberProfiles).where(eq(schema.memberProfiles.userId, user.id)),
        db.select().from(schema.userGroupSettings).where(eq(schema.userGroupSettings.userId, user.id)),
        db.select().from(schema.userRoomSettings).where(eq(schema.userRoomSettings.userId, user.id)),
        db.select().from(schema.userRoomRead).where(eq(schema.userRoomRead.userId, user.id)),
        db.select().from(schema.groupEvents).where(eq(schema.groupEvents.createdBy, user.id)),
        db.select().from(schema.eventRsvps).where(eq(schema.eventRsvps.userId, user.id)),
        db.select().from(schema.groupFolders).where(eq(schema.groupFolders.userId, user.id)),
        db.select().from(schema.groupFolderItems),
        db.select().from(schema.serverReports).where(eq(schema.serverReports.reporterId, user.id)),
        db
          .select()
          .from(schema.calls)
          .where(or(eq(schema.calls.callerId, user.id), eq(schema.calls.calleeId, user.id))),
        db.select().from(schema.notifications).where(eq(schema.notifications.userId, user.id)),
      ]);
      const allEventRows = await db.select().from(schema.groupEvents);
      const allEventById = new Map(allEventRows.map((e) => [e.id, e]));
      const notes = noteRows.map((n) => ({
        targetUserId: n.targetUserId,
        targetName: userNameById.get(n.targetUserId) ?? n.targetUserId,
        note: n.note,
        updatedAt: new Date(n.updatedAt).toISOString(),
      }));
      const friendNicknames = friendNicknameRows.map((n) => ({
        friendUserId: n.friendUserId,
        friendName: userNameById.get(n.friendUserId) ?? n.friendUserId,
        nickname: n.nickname,
        updatedAt: new Date(n.updatedAt).toISOString(),
      }));
      const blocks = blockRows.map((b) => ({
        blockedUserId: b.blockedUserId,
        blockedName: userNameById.get(b.blockedUserId) ?? b.blockedUserId,
        kind: b.kind,
        createdAt: new Date(b.createdAt).toISOString(),
      }));
      const serverProfiles = serverProfileRows.map((p) => ({
        groupId: p.groupId,
        groupName: groupById.get(p.groupId)?.name ?? "",
        nickname: p.nickname ?? null,
        avatarUrl: p.avatarUrl ?? null,
        updatedAt: new Date(p.updatedAt).toISOString(),
      }));
      const groupSettings = groupSettingRows.map((s) => ({
        groupId: s.groupId,
        groupName: groupById.get(s.groupId)?.name ?? "",
        mutedUntil: s.mutedUntil === null ? null : new Date(s.mutedUntil).toISOString(),
        notifications: s.notifications,
        hideMutedChannels: s.hideMutedChannels === 1,
      }));
      const roomSettings = roomSettingRows.map((s) => {
        const room = roomById.get(s.roomId);
        return { roomId: s.roomId, roomName: room?.name ?? "", groupId: room?.groupId ?? "", muted: s.muted === 1 };
      });
      const readState = readRows.map((s) => {
        const room = roomById.get(s.roomId);
        return {
          roomId: s.roomId,
          roomName: room?.name ?? "",
          groupId: room?.groupId ?? "",
          lastReadAt: new Date(s.lastReadAt).toISOString(),
        };
      });
      const myEvents = myEventRows.map((e) => ({
        id: e.id,
        groupId: e.groupId,
        groupName: groupById.get(e.groupId)?.name ?? "",
        roomId: e.roomId ?? null,
        name: e.name,
        description: e.description,
        startsAt: new Date(e.startsAt).toISOString(),
        createdAt: new Date(e.createdAt).toISOString(),
      }));
      const myRsvps = myRsvpRows.map((r) => {
        const e = allEventById.get(r.eventId);
        return {
          eventId: r.eventId,
          eventName: e?.name ?? "",
          groupId: e?.groupId ?? "",
          status: r.status,
        };
      });
      const folders = folderRows.map((f) => ({
        id: f.id,
        name: f.name,
        sort: f.sort,
        groupIds: folderItemRows.filter((i) => i.folderId === f.id).map((i) => i.groupId),
        createdAt: new Date(f.createdAt).toISOString(),
      }));
      const myReports = myReportRows.map((r) => ({
        id: r.id,
        groupId: r.groupId,
        groupName: groupById.get(r.groupId)?.name ?? "",
        reason: r.reason,
        details: r.details,
        status: r.status,
        createdAt: new Date(r.createdAt).toISOString(),
      }));
      const calls = callRows.map((c) => {
        const outgoing = c.callerId === user.id;
        const otherId = outgoing ? c.calleeId : c.callerId;
        return {
          id: c.id,
          otherUserId: otherId,
          otherName: userNameById.get(otherId) ?? otherId,
          direction: (outgoing ? "outgoing" : "incoming") as "outgoing" | "incoming",
          status: c.status,
          createdAt: new Date(c.createdAt).toISOString(),
          endedAt: c.endedAt === null ? null : new Date(c.endedAt).toISOString(),
        };
      });
      const notifications = notificationRows.map((n) => ({
        id: n.id,
        kind: n.kind,
        payload: n.payload,
        status: n.status,
        createdAt: new Date(n.createdAt).toISOString(),
        readAt: n.readAt === null ? null : new Date(n.readAt).toISOString(),
      }));

      return {
        exportedAt: new Date().toISOString(),
        policyVersion: LGPD_POLICY_VERSION,
        account: {
          id: user.id,
          username: user.username,
          email: user.email,
          displayName: user.displayName,
          provider: user.provider,
          createdAt: new Date(user.createdAt).toISOString(),
          dateOfBirth: user.dateOfBirth === null ? null : new Date(user.dateOfBirth).toISOString(),
          // Cor/glow do nome, peão e status POR USUÁRIO (migração
          // 0035): são dados pessoais da conta e entram na exportação.
          nickCode: user.nickCode ?? null,
          pawnFx: user.pawnFx ?? null,
          statusText: user.statusText ?? null,
        },
        consent: lgpdConsentInfo(user),
        sharedData: {
          note: "Avatar, tema, Coins e powers são dados compartilhados nesta versão do FinFo (tabelas globais sem dono: profile é uma linha única e owned_magics não tem userId) — por isso não entram nesta exportação como dados pessoais.",
          fields: ["avatarUrl", "theme", "coins", "powers"],
        },
        groups,
        groupMessages,
        privateMessages,
        friends,
        notes,
        friendNicknames,
        blocks,
        serverProfiles,
        groupSettings,
        roomSettings,
        readState,
        myEvents,
        myRsvps,
        folders,
        myReports,
        calls,
        notifications,
      };
    },
  }),

  deleteMyAccount: defineAction({
    description: "Permanently deletes the signed-in account (requires confirm: true). Deletes the account, sessions, friendships, member rows/tags, private messages, the account's reactions and OAuth tokens. Group messages are ANONYMIZED (author becomes 'Usuário excluído', content kept as group history). Groups the account created are NOT deleted (they stay with the other members, or empty if it was the only member).",
    request: z.object({ token: z.string().min(1).max(200), confirm: z.boolean() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const user = await requireUser(ctx, args.token);
      if (args.confirm !== true) {
        throw new Error("Confirme a exclusão da conta para continuar — esta ação não pode ser desfeita.");
      }
      const ownMembers = await db.select().from(schema.members).where(eq(schema.members.userId, user.id));
      const ownMemberIds = ownMembers.map((m) => m.id);
      const ownMemberIdSet = new Set(ownMemberIds);

      // 1. Mensagens em grupo: ANONIMIZAR, não apagar. A tabela
      // messages guarda um snapshot do autor (sender_name) além da
      // referência (author_id): o snapshot vira "Usuário excluído", a
      // referência é quebrada (author_id NULL, sender_id "deleted") e
      // os adereços do autor (pawn, magic, nick) são limpos — o
      // conteúdo fica como histórico do grupo, sem identificar quem
      // escreveu. Entram as mensagens com authorId da conta e as
      // legadas sem authorId cujo remetente é uma linha de membro dela.
      const ownMessages = await db
        .select({ id: schema.messages.id })
        .from(schema.messages)
        .where(
          or(
            eq(schema.messages.authorId, user.id),
            and(inArray(schema.messages.senderId, ownMemberIds.length > 0 ? ownMemberIds : ["__none__"]), isNull(schema.messages.authorId)),
          ),
        );
      for (const m of ownMessages) {
        await db
          .update(schema.messages)
          .set({ senderId: "deleted", senderName: "Usuário excluído", pawn: "👤", magic: null, nickCode: null, authorId: null })
          .where(eq(schema.messages.id, m.id));
      }

      // 2. PVs: apagar as mensagens da conta. A tabela pv_messages é
      // por conversa (peer_id = o outro lado): apagam-se as enviadas
      // por ela (authorId) e todas as linhas das conversas endereçadas
      // a ela (peerId = id de conta ou de membro dela) — ou seja, tanto
      // as que ela enviou quanto as que recebeu nessas conversas. As
      // reações nessas mensagens vão junto.
      const ownPvRows = await db
        .select({ id: schema.pvMessages.id })
        .from(schema.pvMessages)
        .where(
          or(
            eq(schema.pvMessages.authorId, user.id),
            inArray(schema.pvMessages.peerId, [user.id, ...ownMemberIds]),
          ),
        );
      const ownPvIds = ownPvRows.map((r) => r.id);
      if (ownPvIds.length > 0) {
        await db.delete(schema.messageReactions).where(and(eq(schema.messageReactions.kind, "pv"), inArray(schema.messageReactions.messageId, ownPvIds)));
        await db.delete(schema.pvMessages).where(inArray(schema.pvMessages.id, ownPvIds));
      }

      // 3. Reações da conta em qualquer mensagem (sala ou PV).
      await db.delete(schema.messageReactions).where(eq(schema.messageReactions.userId, user.id));
      // 4. Presença efêmera: "digitando..." e Rich Presence em memória.
      await db.delete(schema.typingIndicators).where(eq(schema.typingIndicators.userId, user.id));
      setPresence(user.id, null);
      // 5. Amizades (pedidos e aceitas, nos dois sentidos).
      await db.delete(schema.friendships).where(or(eq(schema.friendships.requesterId, user.id), eq(schema.friendships.addresseeId, user.id)));
      // 6. (removido na 1.0.13 com o sistema de trade: a tabela trades
      // fica dormente no banco — sem ação que a escreva, não há nada
      // para limpar aqui; linhas antigas ficam como histórico órfão.)
      // 7. Cargos e linhas de membro da conta em todos os grupos.
      if (ownMemberIds.length > 0) {
        await db.delete(schema.memberRoles).where(inArray(schema.memberRoles.memberId, ownMemberIds));
        await db.delete(schema.memberTags).where(inArray(schema.memberTags.memberId, ownMemberIds));
      }
      await db.delete(schema.members).where(eq(schema.members.userId, user.id));
      // 7b. Menus de contexto (1.0.6): todas as linhas novas com a conta.
      await db.delete(schema.userNotes).where(
        or(eq(schema.userNotes.ownerId, user.id), eq(schema.userNotes.targetUserId, user.id)),
      );
      await db.delete(schema.friendNicknames).where(
        or(eq(schema.friendNicknames.ownerId, user.id), eq(schema.friendNicknames.friendUserId, user.id)),
      );
      await db.delete(schema.userBlocks).where(
        or(eq(schema.userBlocks.blockerId, user.id), eq(schema.userBlocks.blockedUserId, user.id)),
      );
      await db.delete(schema.memberProfiles).where(eq(schema.memberProfiles.userId, user.id));
      await db.delete(schema.userGroupSettings).where(eq(schema.userGroupSettings.userId, user.id));
      await db.delete(schema.userRoomSettings).where(eq(schema.userRoomSettings.userId, user.id));
      await db.delete(schema.userRoomRead).where(eq(schema.userRoomRead.userId, user.id));
      // Eventos criados pela conta (+ seus RSVPs) e RSVPs dela em
      // eventos alheios.
      const ownEventIds = (
        await db.select({ id: schema.groupEvents.id }).from(schema.groupEvents).where(eq(schema.groupEvents.createdBy, user.id))
      ).map((e) => e.id);
      if (ownEventIds.length > 0) {
        await db.delete(schema.eventRsvps).where(inArray(schema.eventRsvps.eventId, ownEventIds));
      }
      await db.delete(schema.groupEvents).where(eq(schema.groupEvents.createdBy, user.id));
      await db.delete(schema.eventRsvps).where(eq(schema.eventRsvps.userId, user.id));
      // Pastas da conta (+ itens) — os grupos continuam existindo.
      const ownFolderIds = (
        await db.select({ id: schema.groupFolders.id }).from(schema.groupFolders).where(eq(schema.groupFolders.userId, user.id))
      ).map((f) => f.id);
      if (ownFolderIds.length > 0) {
        await db.delete(schema.groupFolderItems).where(inArray(schema.groupFolderItems.folderId, ownFolderIds));
      }
      await db.delete(schema.groupFolders).where(eq(schema.groupFolders.userId, user.id));
      await db.delete(schema.serverReports).where(eq(schema.serverReports.reporterId, user.id));
      await db.delete(schema.calls).where(or(eq(schema.calls.callerId, user.id), eq(schema.calls.calleeId, user.id)));
      await db.delete(schema.notifications).where(eq(schema.notifications.userId, user.id));
      // 8. Tokens OAuth2 da conta (acesso/bot) e códigos pendentes.
      await db.delete(schema.oauthTokens).where(eq(schema.oauthTokens.userId, user.id));
      await db.delete(schema.oauthCodes).where(eq(schema.oauthCodes.userId, user.id));
      // 9. Todas as sessões da conta (a atual inclusive) — invalidadas.
      await db.delete(schema.sessions).where(eq(schema.sessions.userId, user.id));
      // 10. A conta.
      await db.delete(schema.users).where(eq(schema.users.id, user.id));
      // NÃO apagados, de propósito (ver relatório): a tabela profile é
      // uma linha única global (id 1) compartilhada por todas as contas
      // e owned_magics é uma coleção global sem coluna de dono — apagar
      // qualquer das duas afetaria os outros usuários. Os grupos criados
      // pela conta também ficam: seguem com os demais membros (ou vazios,
      // se ela era a única). Participantes de voz são efêmeros (expiram
      // em ~25 s sem heartbeat) e o peerId da voz é gerado no cliente,
      // sem vínculo com a conta — nada a apagar ali.
      void ownMemberIdSet;
      return { ok: true as const };
    },
  }),

  updateDisplayName: defineAction({
    description: "Changes the signed-in account's display name (1–30 chars) and reflects it everywhere: only the account's OWN member rows in every group (keeping the role suffix) and the sender name of the messages already sent by that account. Other users' rows and messages never change.",
    request: z.object({
      token: z.string().min(1).max(200),
      displayName: z.string().trim().min(1, "Digite um nome de exibição.").max(30, "O nome de exibição tem no máximo 30 caracteres."),
    }),
    response: z.object({ account: accountShape }),
    async handler(ctx, args): Promise<{ account: Account }> {
            const user = await userForToken(ctx, args.token);
      if (!user) throw new Error("Sessão expirada. Faça login de novo.");
      const displayName = args.displayName;
      await db.update(schema.users).set({ displayName }).where(eq(schema.users.id, user.id));
      // Garante as linhas da conta antes de renomear (reivindica as
      // linhas legadas sem dono, ex.: grupo criado antes deste login).
      await ensureMemberRowsForUser(user);
      // Só as linhas de membro DESTA conta acompanham o nome novo (mantém
      // o sufixo de cargo, ex.: "Nome (Fundador)"). As linhas dos outros
      // usuários ficam exatamente como estão.
      const ownRows = await db.select().from(schema.members).where(eq(schema.members.userId, user.id));
      const nameByGroup = new Map<string, string>();
      for (const row of ownRows) {
        const next = `${displayName}${roleSuffix(row.name)}`;
        nameByGroup.set(row.groupId, next);
        if (next !== row.name) {
          await db
            .update(schema.members)
            .set({ name: next })
            .where(and(eq(schema.members.groupId, row.groupId), eq(schema.members.id, row.id)));
        }
      }
      // Mensagens já enviadas passam a mostrar o nome novo, com o mesmo
      // sufixo de cargo das mensagens novas. Só as mensagens DESTA conta
      // (authorId) — e as antigas sem autor, que viajavam com o remetente
      // "me" compartilhado e pertenciam ao único usuário da época. As
      // mensagens do sistema ("Sistema FinFo") não são do usuário e ficam
      // como estão.
      const allRooms = await db.select().from(schema.rooms);
      const groupByRoom = new Map(allRooms.map((r) => [r.id, r.groupId]));
      const oldMessages = await db
        .select({ id: schema.messages.id, roomId: schema.messages.roomId })
        .from(schema.messages)
        .where(
          and(
            or(eq(schema.messages.authorId, user.id), and(eq(schema.messages.senderId, "me"), isNull(schema.messages.authorId))),
            ne(schema.messages.senderName, "Sistema FinFo"),
          ),
        );
      for (const m of oldMessages) {
        const name = nameByGroup.get(groupByRoom.get(m.roomId) ?? "");
        if (name) {
          // O nome gravado na mensagem é o nome limpo (1.0.14): a linha
          // de membro legada pode ainda ter o sufixo "(Fundador)".
          await db.update(schema.messages).set({ senderName: stripRoleSuffix(name) }).where(eq(schema.messages.id, m.id));
        }
      }
      const updated = await db.select().from(schema.users).where(eq(schema.users.id, user.id));
      const row = updated[0];
      if (!row) throw new Error("Conta não encontrada.");
      return { account: toAccount(row) };
    },
  }),

  bootstrap: defineAction({
    description: "Imports the FinFo prototype's initial data into the database exactly once and returns the full app state.",
    request: z.object({}),
    response: z.object({ seeded: z.boolean(), state: stateResponse }),
    async handler(ctx): Promise<{ seeded: boolean; state: StateResponse }> {
      const seeded = await seedIfEmpty(ctx);
      const state = await loadState(ctx);
      return { seeded, state };
    },
  }),

  getState: defineAction({
    description: "Returns the full FinFo state: profile (coins, lifetime, theme), groups with tags, members and rooms, and owned magics. With a session token, isSelf marks the requesting account's own member rows.",
    request: z.object({ token: z.string().max(200).optional() }),
    response: stateResponse,
    async handler(ctx, args): Promise<StateResponse> {
      await seedIfEmpty(ctx);
      const me = args.token ? await userForToken(ctx, args.token) : null;
      return loadState(ctx, me?.id ?? null);
    },
  }),

  listMessages: defineAction({
    description: "Lists the persisted chat messages of one room, oldest first (with reply quotes, pins and grouped reactions). Only group members can read a room.",
    request: z.object({ roomId: z.string().min(1), limit: z.number().int().positive().max(300).default(200), token: z.string().min(1).max(200) }),
    response: z.object({ messages: z.array(messageShape) }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      // Leitura fantasma do admin do app (1.0.9): ver requireRoomMemberOrGhost.
      await requireRoomMemberOrGhost(me.id, args.roomId);
      // 1.0.16 (P0-1): ler o chat exige Ver canal (o admin passa pelo
      // bypass do resolver, mesmo fantasma).
      await requireChannelPermission(me.id, args.roomId, "viewChannel", "ver as mensagens desta sala");
      // Resposta efêmera (Fase 3): só quem invocou o comando vê a
      // mensagem (ephemeral_to = id da conta); os outros não a recebem.
      const rows = await db
        .select()
        .from(schema.messages)
        .where(
          and(
            eq(schema.messages.roomId, args.roomId),
            // 1.0.16 (PACOTE 8): mensagens de tópico vivem na mesma
            // tabela marcadas com thread_id — a lista da sala não as
            // mostra (elas saem em listThreadMessages).
            isNull(schema.messages.threadId),
            or(isNull(schema.messages.ephemeralTo), eq(schema.messages.ephemeralTo, me.id)),
          ),
        )
        .orderBy(asc(schema.messages.id))
        .limit(args.limit);
      const ids = rows.map((r) => r.id);
      const reactions = await reactionsFor("room", ids, me?.id ?? null);
      const replyIds = rows.map((r) => r.replyTo).filter((n): n is number => n !== null);
      const replies = await roomReplyPreviews(replyIds);
      return {
        messages: rows.map((r) => ({
          ...roomMessageFields(r),
          replyTo: r.replyTo ?? null,
          reply: r.replyTo ? (replies.get(r.replyTo) ?? null) : null,
          pinned: r.pinned === 1,
          reactions: reactions.get(r.id) ?? [],
        })),
      };
    },
  }),

  sendMessage: defineAction({
    description: "Sends a chat message to a room as the current user and persists it for everyone. Accepts text, an image (print), or both. Only group members can write in a room — membership comes from creating the group or joining via invite, never from sending a message.",
    request: z.object({
      groupId: z.string().min(1),
      roomId: z.string().min(1),
      text: z.string().trim().max(2000).default(""),
      image: z.string().max(MAX_IMAGE_DATA_URL).nullable().optional(),
      // Sessão de quem envia: registra o autor da mensagem (Task 5 — só o
      // autor apaga/edita). Obrigatória: sem sessão não há remetente.
      token: z.string().min(1).max(200),
      // Resposta a outra mensagem da mesma sala (citação).
      replyTo: z.number().int().positive().optional(),
      // Tópico de canal (1.0.16 — PACOTE 8): quando preenchido, a
      // mensagem vai para dentro do tópico em vez da sala.
      threadId: z.string().min(1).optional(),
    }),
    response: z.object({ message: messageShape }),
    async handler(ctx, args) {
      const author = await requireUser(ctx, args.token);
      const authorId = author.id;
      const { member } = await requireRoomMember(author.id, args.roomId);
      // 1.0.16 (P0-1): escrever exige Ver canal + Enviar mensagens no
      // canal (o Administrador ignora as sobrescritas).
      await requireChannelPermission(author.id, args.roomId, "viewChannel", "ver as mensagens desta sala");
      await requireChannelPermission(author.id, args.roomId, "sendMessages", "enviar mensagens");
      // 1.0.16 (P0-4): castigo bloqueia o envio (quem está castigado
      // continua lendo tudo, só não fala/reage/entra na voz).
      await requireNotTimedOut(author.id, args.groupId);
      // 1.0.16 (P0-8/P0-9 — Pacote 4): regras do servidor (aceite ou
      // verificação manual, salvo admin) e nível de verificação do
      // grupo (admins/mods ignoram) travam o envio.
      await requireRulesAccepted(author.id, args.groupId);
      await requireVerificationLevel(author.id, args.groupId, "enviar mensagens");
      const state = await loadState(ctx, authorId);
      const group = state.groups.find((g) => g.id === args.groupId);
      if (!group) throw new Error("Grupo não encontrado.");
      const room = group.rooms.find((r) => r.id === args.roomId);
      if (!room) throw new Error("Sala não encontrada.");
      // 1.0.16 (P0-10): modo lento — cooldown por usuário no canal.
      // Quem tem bypassSlowmode (ou Administrador, que tem tudo) ignora.
      // O erro traz o tempo restante em segundos, para o cliente
      // mostrar o contador no input.
      if (room.slowmodeSeconds > 0) {
        const perms = await resolveChannelPermissions(author.id, args.roomId);
        if (!perms.has("bypassSlowmode")) {
          const last = (
            await db
              .select({ createdAt: schema.messages.createdAt })
              .from(schema.messages)
              .where(and(eq(schema.messages.roomId, args.roomId), eq(schema.messages.authorId, author.id)))
              .orderBy(desc(schema.messages.createdAt))
              .limit(1)
          )[0];
          if (last) {
            const waitMs = room.slowmodeSeconds * 1000 - (Date.now() - last.createdAt);
            if (waitMs > 0) {
              throw new Error(`Modo lento ativo — espere ${Math.ceil(waitMs / 1000)}s para enviar outra mensagem.`);
            }
          }
        }
      }
      const image = args.image ?? null;
      if (image !== null && !validChatImage(image)) {
        throw new Error("Imagem inválida: envie um print em PNG, JPEG, GIF ou WebP com no máximo 2 MB.");
      }
      if (!args.text && !image) {
        throw new Error("Escreva uma mensagem ou anexe um print.");
      }
      // 1.0.16 (Pacote 9 — P1-8): menção de cargo — cargo
      // não-mencionável só pode ser mencionado por quem tem a
      // permissão mentionRoles (ou admin). Checado antes de gravar.
      if (args.text) {
        await requireRoleMentionAllowed(author.id, args.groupId, args.roomId, args.text);
      }
      let replyTarget: typeof schema.messages.$inferSelect | null = null;
      if (args.replyTo !== undefined) {
        const target = await db.select().from(schema.messages).where(eq(schema.messages.id, args.replyTo));
        const t = target[0];
        if (!t || t.roomId !== args.roomId) throw new Error("Mensagem respondida não encontrada nesta sala.");
        replyTarget = t;
      }
      // 1.0.16 (PACOTE 8): enviar dentro de um tópico — o tópico tem
      // que existir, pertencer a esta sala e não estar arquivado; o
      // tópico privado só abre para participante, criador ou quem tem
      // manageThreads (admin do grupo/app passa); escrever no tópico
      // exige sendMessagesInThreads no canal.
      let thread: typeof schema.channelThreads.$inferSelect | null = null;
      if (args.threadId !== undefined) {
        thread = (
          await db.select().from(schema.channelThreads).where(eq(schema.channelThreads.id, args.threadId))
        )[0] ?? null;
        if (!thread || thread.roomId !== args.roomId || thread.groupId !== args.groupId) {
          throw new Error("Tópico não encontrado nesta sala.");
        }
        if (thread.archived === 1) throw new Error("Este tópico está arquivado — desarquive para continuar a conversa.");
        await requireThreadAccess(author.id, thread);
        await requireChannelPermission(author.id, args.roomId, "sendMessagesInThreads", "enviar mensagens em tópicos");
        if (replyTarget && replyTarget.threadId !== args.threadId) {
          throw new Error("Mensagem respondida não encontrada neste tópico.");
        }
      } else if (replyTarget && replyTarget.threadId !== null) {
        throw new Error("Mensagem respondida não encontrada nesta sala.");
      }
      // Remetente = a linha de membro DESTA conta no grupo (a associação
      // foi verificada acima). Sem linha de membro, o envio é rejeitado —
      // enviar mensagem nunca cria a associação. Os cargos vêm do banco
      // quando a linha não está no estado (admin invisível: a linha dele
      // é filtrada da lista de membros dos grupos que não criou).
      const inState = group.members.find((m) => m.id === member.id);
      const sender: { id: string; name: string; pawn: string; tagIds: string[] } = {
        id: member.id,
        name: member.name,
        pawn: member.pawn,
        tagIds: inState?.tagIds ?? (await roleIdsOfMember(args.groupId, member.id)),
      };
      if (room.restricted && room.allowedTagIds.length > 0 && !room.allowedTagIds.some((t) => sender.tagIds.includes(t))) {
        throw new Error("Você não possui a Tag necessária para falar nesta sala.");
      }
      // 1.0.16 (P0-5 — Pacote 3): AutoMod — checado ANTES de gravar.
      // block/timeout: a mensagem NÃO é gravada; o autor recebe uma
      // resposta efêmera (só ele vê), o canal de alerta recebe o post
      // do AutoMod e o registro de auditoria ganha a linha. warn: a
      // mensagem passa e o aviso vai depois da gravação (ver abaixo).
      const now = Date.now();
      const automodHit = await checkAutomod(args.groupId, args.roomId, author.id, args.text);
      if (automodHit && automodHit.action !== "warn") {
        const rule = automodHit.rule;
        const authorName = stripRoleSuffix(sender.name);
        let timeoutUntil: number | null = null;
        if (automodHit.action === "timeout" && rule.timeoutDuration) {
          // O AutoMod não castiga o dono do grupo nem o admin do app
          // (como no Discord, o castigo automático não atinge quem tem
          // Administrador) — nesses casos a mensagem só é bloqueada.
          const isProtected =
            (await isGroupAdmin(author.id, args.groupId)) ||
            (await isAppAdmin(author.id)) ||
            (await groupCreatorId(args.groupId)) === author.id;
          if (!isProtected) {
            timeoutUntil = await applyTimeoutInternal(args.groupId, author.id, rule.timeoutDuration);
            await logAudit(args.groupId, "automod", "automod_timeout", author.id, `AutoMod: regra "${rule.name}"`, {
              ruleId: rule.id,
              ruleName: rule.name,
              roomId: args.roomId,
              durationSeconds: rule.timeoutDuration,
              timeoutUntil,
              text: args.text.slice(0, 200),
            });
          }
        }
        const notice =
          timeoutUntil !== null
            ? `🛡️ AutoMod: sua mensagem foi bloqueada pela regra "${rule.name}" e você está em castigo até ${new Date(timeoutUntil).toLocaleString("pt-BR")}.`
            : `🛡️ AutoMod: sua mensagem foi bloqueada pela regra "${rule.name}".`;
        const ephemeral = await postAutomodMessage(args.groupId, args.roomId, notice, author.id);
        await postAutomodAlert(
          args.groupId,
          `🛡️ AutoMod: mensagem de ${authorName} bloqueada pela regra "${rule.name}" na sala #${room.name}.`,
        );
        await logAudit(args.groupId, "automod", "automod_block", author.id, `AutoMod: regra "${rule.name}"`, {
          ruleId: rule.id,
          ruleName: rule.name,
          roomId: args.roomId,
          text: args.text.slice(0, 200),
        });
        return {
          message: {
            id: ephemeral.id,
            roomId: args.roomId,
            senderId: "automod",
            senderName: "AutoMod",
            pawn: "🛡️",
            magic: null,
            text: notice,
            image: null,
            authorId: null,
            edited: false,
            replyTo: null,
            reply: null,
            pinned: false,
            reactions: [],
            usedPowers: [],
            nickCode: null,
            time: timeLabel(now),
            createdAt: new Date(now).toISOString(),
          },
        };
      }
      const magic = state.profile.lifetimeActive || group.isSupreme ? state.profile.equippedMagic : null;
      // Power codes typed in the message only take effect for powers the
      // sender owns; in a Supreme group every power is active.
      const usableOwned = group.isSupreme
        ? new Set(POWERS_CATALOG.map((p) => p.id))
        : new Set(state.ownedMagics);
      const usedPowers = resolveUsedPowers(args.text, usableOwned);
      // The sender's saved nick style (glow/hat codes) travels with the
      // message, like the styled display name does in a xat conversation.
      // POR USUÁRIO (migração 0035): o código da linha users do autor —
      // nunca mais o da linha global profile (que carimbava a cor de
      // quem salvou por último nas mensagens de todo mundo).
      const authorRow = (await db.select().from(schema.users).where(eq(schema.users.id, author.id)))[0];
      const nickCode = authorRow?.nickCode ?? null;
      const inserted = await db
        .insert(schema.messages)
        .values({
          roomId: args.roomId,
          senderId: sender.id,
          senderName: stripRoleSuffix(sender.name),
          pawn: sender.pawn,
          magic,
          text: args.text,
          image,
          authorId,
          edited: 0,
          replyTo: replyTarget?.id ?? null,
          threadId: thread?.id ?? null,
          usedPowers: JSON.stringify(usedPowers),
          nickCode,
          createdAt: now,
        })
        .returning({ id: schema.messages.id });
      const row = inserted[0];
      if (!row) throw new Error("Falha ao salvar a mensagem.");
      if (thread) {
        await db
          .update(schema.channelThreads)
          .set({ lastActivityAt: now })
          .where(eq(schema.channelThreads.id, thread.id));
        await db
          .insert(schema.threadMembers)
          .values({ threadId: thread.id, userId: author.id, joinedAt: now })
          .onConflictDoNothing();
      }
      // Gateway (Fase 3): a mensagem chega em tempo real a quem está
      // conectado no grupo.
      const saved = (await db.select().from(schema.messages).where(eq(schema.messages.id, row.id)))[0];
      if (saved) broadcastToGroup(args.groupId, "MESSAGE_CREATE", gatewayMessagePayload(saved, args.groupId));
      // 1.0.16 (P1-10): enviar mensagem é atividade — alimenta o prune.
      await touchMemberSeen(author.id, args.groupId);
      // 1.0.16 (Pacote 5): quem envia marca a própria sala como lida —
      // igual ao Discord, a própria mensagem não cria faixa de não
      // lidas para quem escreveu (antes, o envio deixava a sala com
      // o selo de não lida para o próprio autor).
      await db
        .insert(schema.userRoomRead)
        .values({ userId: author.id, roomId: args.roomId, lastReadAt: now })
        .onConflictDoUpdate({ target: [schema.userRoomRead.userId, schema.userRoomRead.roomId], set: { lastReadAt: now } });
      // 1.0.16 (P0-5 — Pacote 3): regra de aviso — a mensagem passou,
      // mas o autor recebe o aviso efêmero, o canal de alerta recebe o
      // post do AutoMod e o registro ganha a linha.
      if (automodHit && automodHit.action === "warn") {
        const rule = automodHit.rule;
        await postAutomodMessage(
          args.groupId,
          args.roomId,
          `🛡️ AutoMod: sua mensagem acionou a regra "${rule.name}". Revise o conteúdo antes de enviar de novo.`,
          author.id,
        );
        await postAutomodAlert(
          args.groupId,
          `🛡️ AutoMod: mensagem de ${stripRoleSuffix(sender.name)} acionou a regra "${rule.name}" (aviso) na sala #${room.name}.`,
        );
        await logAudit(args.groupId, "automod", "automod_warn", author.id, `AutoMod: regra "${rule.name}"`, {
          ruleId: rule.id,
          ruleName: rule.name,
          roomId: args.roomId,
          text: args.text.slice(0, 200),
        });
      }
      return {
        message: {
          id: row.id,
          roomId: args.roomId,
          senderId: sender.id,
          // 1.0.16 (correção do print): o nome de retorno é o limpo,
          // igual ao gravado — a versão crua com "(Fundador)" vazava
          // aqui e aparecia no chat logo após o envio.
          senderName: stripRoleSuffix(sender.name),
          pawn: sender.pawn,
          magic,
          text: args.text,
          image,
          authorId,
          edited: false,
          replyTo: replyTarget?.id ?? null,
          reply: replyTarget ? { id: replyTarget.id, senderName: stripRoleSuffix(replyTarget.senderName), text: replyTarget.text, image: replyTarget.image ?? null } : null,
          pinned: false,
          reactions: [],
          usedPowers,
          nickCode,
          time: timeLabel(now),
          createdAt: new Date(now).toISOString(),
        },
      };
    },
  }),

  deleteMessage: defineAction({
    description: "Deletes a room message, author only: the session token must belong to the account that sent the message. The message is removed from the database for everyone.",
    request: z.object({ token: z.string().min(1).max(200), messageId: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
            const user = await userForToken(ctx, args.token);
      if (!user) throw new Error("Sessão expirada. Faça login de novo.");
      const rows = await db.select().from(schema.messages).where(eq(schema.messages.id, args.messageId));
      const msg = rows[0];
      if (!msg) throw new Error("Mensagem não encontrada.");
      const { groupId } = await requireRoomMember(user.id, msg.roomId);
      // 1.0.16 (P0-2): apagar também é ação de moderação — quem tem
      // Gerenciar mensagens apaga a mensagem dos outros; o autor
      // continua apagando a sua. Toda exclusão vai para o registro de
      // auditoria (antes: só o autor podia apagar, e nada era logado).
      if (msg.authorId === null || msg.authorId !== user.id) {
        const isMod =
          (await isAppAdmin(user.id)) ||
          (await isGroupAdmin(user.id, groupId)) ||
          (await memberPermissions(user.id, groupId)).has("manageMessages");
        if (!isMod) throw new Error("Só quem escreveu a mensagem pode apagá-la.");
      }
      await db.delete(schema.messages).where(eq(schema.messages.id, args.messageId));
      await logAudit(groupId, user.id, "message_delete", msg.authorId ?? null, null, {
        messageId: msg.id,
        roomId: msg.roomId,
        text: (msg.text ?? "").slice(0, 200),
        byModerator: msg.authorId !== user.id,
      });
      broadcastToGroup(groupId, "MESSAGE_DELETE", { id: msg.id, room_id: msg.roomId, group_id: groupId });
      return { ok: true as const };
    },
  }),

  editMessage: defineAction({
    description: "Edits the text of a room message, author only: the session token must belong to the account that sent the message. An attached print is kept; the message is marked as edited and its time becomes the edit time.",
    request: z.object({
      token: z.string().min(1).max(200),
      messageId: z.number().int().positive(),
      text: z.string().trim().min(1, "Escreva o texto da mensagem.").max(2000),
    }),
    response: z.object({ message: messageShape }),
    async handler(ctx, args): Promise<{ message: z.infer<typeof messageShape> }> {
            const user = await userForToken(ctx, args.token);
      if (!user) throw new Error("Sessão expirada. Faça login de novo.");
      const rows = await db.select().from(schema.messages).where(eq(schema.messages.id, args.messageId));
      const msg = rows[0];
      if (!msg) throw new Error("Mensagem não encontrada.");
      const { groupId } = await requireRoomMember(user.id, msg.roomId);
      if (msg.authorId === null || msg.authorId !== user.id) {
        throw new Error("Só quem escreveu a mensagem pode editá-la.");
      }
      const now = Date.now();
      await db
        .update(schema.messages)
        .set({ text: args.text, edited: 1, createdAt: now })
        .where(eq(schema.messages.id, args.messageId));
      const updated = await db.select().from(schema.messages).where(eq(schema.messages.id, args.messageId));
      const row = updated[0];
      if (!row) throw new Error("Mensagem não encontrada.");
      broadcastToGroup(groupId, "MESSAGE_UPDATE", gatewayMessagePayload(row, groupId));
      const reactionMap = await reactionsFor("room", [row.id], user.id);
      const replyMap = row.replyTo ? await roomReplyPreviews([row.replyTo]) : new Map<number, ReplyPreview>();
      return {
        message: {
          ...roomMessageFields(row),
          edited: true,
          replyTo: row.replyTo ?? null,
          reply: row.replyTo ? (replyMap.get(row.replyTo) ?? null) : null,
          pinned: row.pinned === 1,
          reactions: reactionMap.get(row.id) ?? [],
          time: timeLabel(now),
          createdAt: new Date(now).toISOString(),
        },
      };
    },
  }),

  toggleReaction: defineAction({
    description: "Toggles an emoji reaction on a room or PV message: any signed-in member can react; clicking again removes your own reaction.",
    request: z.object({
      token: z.string().min(1).max(200),
      kind: z.enum(["room", "pv"]),
      messageId: z.number().int().positive(),
      emoji: z.string().min(1).max(8),
    }),
    response: z.object({ ok: z.literal(true), reacted: z.boolean(), reactions: z.array(reactionShape) }),
    async handler(ctx, args): Promise<{ ok: true; reacted: boolean; reactions: ReactionGroup[] }> {
      const user = await userForToken(ctx, args.token);
      if (!user) throw new Error("Sessão expirada. Faça login de novo.");
      if (!(REACTION_EMOJIS as readonly string[]).includes(args.emoji)) throw new Error("Emoji de reação inválido.");
      const table = args.kind === "room" ? schema.messages : schema.pvMessages;
      const target = await db.select().from(table).where(eq(table.id, args.messageId));
      if (!target[0]) throw new Error("Mensagem não encontrada.");
      if (args.kind === "room") {
        const roomId = (target[0] as unknown as { roomId?: string }).roomId;
        if (!roomId) throw new Error("Mensagem não encontrada.");
        const { groupId } = await requireRoomMember(user.id, roomId);
        // 1.0.16 (P0-4): castigo bloqueia reações novas (reagir a
        // reações já existentes continua proibido no FinFo — não há
        // distinção; o bloqueio é total, como no envio).
        await requireNotTimedOut(user.id, groupId);
        // 1.0.16 (P0-8 — Pacote 4): sem aceitar as regras do grupo
        // (ou verificação manual), não há reação.
        await requireRulesAccepted(user.id, groupId);
        await touchMemberSeen(user.id, groupId);
      } else {
        // 1.0.16 (P0-8 — Pacote 4): reagir num PV também é falar com
        // um membro — o gate de regras vale quando os dois compartilham
        // um grupo em que o autor está pendente.
        const peerId = (target[0] as unknown as { peerId?: string }).peerId;
        const recipientId = peerId ? await userIdForPvPeer(peerId) : null;
        if (recipientId && recipientId !== user.id) {
          await requireRulesAcceptedForDm(user.id, recipientId);
        }
      }
      const key = and(
        eq(schema.messageReactions.messageId, args.messageId),
        eq(schema.messageReactions.kind, args.kind),
        eq(schema.messageReactions.emoji, args.emoji),
        eq(schema.messageReactions.userId, user.id),
      );
      const existing = await db.select().from(schema.messageReactions).where(key);
      let reacted: boolean;
      if (existing[0]) {
        await db.delete(schema.messageReactions).where(key);
        reacted = false;
      } else {
        await db.insert(schema.messageReactions).values({
          messageId: args.messageId,
          kind: args.kind,
          emoji: args.emoji,
          userId: user.id,
          userName: user.displayName,
          createdAt: Date.now(),
        });
        reacted = true;
      }
      const map = await reactionsFor(args.kind, [args.messageId], user.id);
      return { ok: true as const, reacted, reactions: map.get(args.messageId) ?? [] };
    },
  }),

  togglePin: defineAction({
    description: "Pins or unpins a room message. The author, anyone with the pinMessages or manageMessages channel permission, or a group/app admin can pin; other members are refused (Discord: only who has 'Fixar mensagens' pins via the context menu).",
    request: z.object({ token: z.string().min(1).max(200), messageId: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true), pinned: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: true; pinned: boolean }> {
      const user = await userForToken(ctx, args.token);
      if (!user) throw new Error("Sessão expirada. Faça login de novo.");
      const rows = await db.select().from(schema.messages).where(eq(schema.messages.id, args.messageId));
      const msg = rows[0];
      if (!msg) throw new Error("Mensagem não encontrada.");
      const { groupId } = await requireRoomMember(user.id, msg.roomId);
      // 1.0.16 (PACOTE 8): fixar exige a permissão — autor da mensagem,
      // pinMessages/manageMessages no canal, ou admin do grupo/app.
      // (Antes qualquer membro fixava; o §18 continua passando porque
      // o autor do teste é o fundador/admin do grupo.)
      const isAuthor = msg.authorId === user.id;
      const isAdmin = (await isGroupAdmin(user.id, groupId)) || (await isAppAdmin(user.id));
      if (!isAuthor && !isAdmin) {
        const perms = await resolveChannelPermissions(user.id, msg.roomId);
        if (!perms.has("pinMessages") && !perms.has("manageMessages")) {
          throw new Error("Você não tem permissão para fixar mensagens nesta sala.");
        }
      }
      const pinned = msg.pinned !== 1;
      await db.update(schema.messages).set({ pinned: pinned ? 1 : 0 }).where(eq(schema.messages.id, args.messageId));
      return { ok: true as const, pinned };
    },
  }),

  listPinned: defineAction({
    description: "Lists the pinned messages of a room, newest first. Only group members can read a room.",
    request: z.object({ roomId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: z.object({ messages: z.array(messageShape) }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      // Leitura fantasma do admin do app (1.0.9).
      await requireRoomMemberOrGhost(me.id, args.roomId);
      const rows = await db
        .select()
        .from(schema.messages)
        .where(
          and(
            eq(schema.messages.roomId, args.roomId),
            eq(schema.messages.pinned, 1),
            or(isNull(schema.messages.ephemeralTo), eq(schema.messages.ephemeralTo, me.id)),
          ),
        )
        .orderBy(desc(schema.messages.id));
      const ids = rows.map((r) => r.id);
      const reactions = await reactionsFor("room", ids, me.id);
      const replyIds = rows.map((r) => r.replyTo).filter((n): n is number => n !== null);
      const replies = await roomReplyPreviews(replyIds);
      return {
        messages: rows.map((r) => ({
          ...roomMessageFields(r),
          replyTo: r.replyTo ?? null,
          reply: r.replyTo ? (replies.get(r.replyTo) ?? null) : null,
          pinned: true,
          reactions: reactions.get(r.id) ?? [],
        })),
      };
    },
  }),

  setTyping: defineAction({
    description: "Typing heartbeat: marks that the signed-in user is typing in this room. The mark expires on its own after ~6 s without a new heartbeat.",
    request: z.object({ token: z.string().min(1).max(200), roomId: z.string().min(1) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const user = await userForToken(ctx, args.token);
      if (!user) throw new Error("Sessão expirada. Faça login de novo.");
      const { groupId } = await requireRoomMember(user.id, args.roomId);
      const now = Date.now();
      await db.delete(schema.typingIndicators).where(lt(schema.typingIndicators.updatedAt, now - TYPING_TTL_MS));
      await db
        .insert(schema.typingIndicators)
        .values({ roomId: args.roomId, userId: user.id, displayName: user.displayName, updatedAt: now })
        .onConflictDoUpdate({
          target: [schema.typingIndicators.roomId, schema.typingIndicators.userId],
          set: { displayName: user.displayName, updatedAt: now },
        });
      // Gateway (Fase 3): TYPING_START em tempo real, com throttle de 3 s
      // no hub — nada além da linha que já existia é persistido.
      broadcastTyping(groupId, args.roomId, user.id, user.displayName);
      return { ok: true as const };
    },
  }),

  listTyping: defineAction({
    description: "Lists who is typing in a room right now (marks older than ~6 s are gone). Only group members can see it.",
    request: z.object({ roomId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: z.object({ typing: z.array(z.object({ displayName: z.string() })) }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requireRoomMember(me.id, args.roomId);
      const now = Date.now();
      await db.delete(schema.typingIndicators).where(lt(schema.typingIndicators.updatedAt, now - TYPING_TTL_MS));
      const rows = await db.select().from(schema.typingIndicators).where(eq(schema.typingIndicators.roomId, args.roomId));
      return { typing: rows.filter((r) => r.userId !== me.id).map((r) => ({ displayName: r.displayName })) };
    },
  }),

  searchMessages: defineAction({
    description: "Searches room messages, newest first (max 50), with the Discord filters: free text plus de: (author user id), em: (room id), tem: (link, anexo ou arquivo), menciona: (user id), before/after (epoch ms) and authorType (user = conta real, bot = sistema/AutoMod, sem authorId). roomId scopes to one room; without it, groupId scopes to the whole group. Only group members can search.",
    request: z.object({
      roomId: z.string().min(1).optional(),
      groupId: z.string().min(1).optional(),
      query: z.string().trim().max(100).optional(),
      fromUserId: z.string().min(1).optional(),
      inRoomId: z.string().min(1).optional(),
      has: z.enum(["link", "attachment", "file"]).optional(),
      mentionsUserId: z.string().min(1).optional(),
      before: z.number().int().optional(),
      after: z.number().int().optional(),
      authorType: z.enum(["user", "bot"]).optional(),
      token: z.string().min(1).max(200),
    }),
    response: z.object({
      messages: z.array(
        z.object({
          id: z.number(),
          roomId: z.string(),
          roomName: z.string(),
          senderName: z.string(),
          text: z.string(),
          image: z.string().nullable(),
          time: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      const q = (args.query ?? "").replace(/[%_]/g, "").trim();
      const hasFilter =
        args.fromUserId !== undefined ||
        args.inRoomId !== undefined ||
        args.has !== undefined ||
        args.mentionsUserId !== undefined ||
        args.before !== undefined ||
        args.after !== undefined ||
        args.authorType !== undefined;
      if (!q && !hasFilter) throw new Error("Digite uma palavra para buscar ou escolha um filtro.");
      // Escopo: em: (canal) vence; senão a sala pedida; senão o grupo
      // inteiro (exige groupId). Cada sala do escopo precisa de
      // membresia + Ver canal (o admin fantasma passa).
      let roomIds: string[];
      let groupId: string;
      if (args.inRoomId) {
        const { groupId: gid } = await requireRoomMemberOrGhost(me.id, args.inRoomId);
        await requireChannelPermission(me.id, args.inRoomId, "viewChannel", "ver as mensagens desta sala");
        roomIds = [args.inRoomId];
        groupId = gid;
      } else if (args.roomId) {
        const { groupId: gid } = await requireRoomMemberOrGhost(me.id, args.roomId);
        await requireChannelPermission(me.id, args.roomId, "viewChannel", "ver as mensagens desta sala");
        roomIds = [args.roomId];
        groupId = gid;
      } else if (args.groupId) {
        await requireGroupMember(me.id, args.groupId);
        groupId = args.groupId;
        roomIds = (
          await db.select({ id: schema.rooms.id }).from(schema.rooms).where(eq(schema.rooms.groupId, groupId))
        ).map((r) => r.id);
        const visible: string[] = [];
        for (const rid of roomIds) {
          try {
            await requireChannelPermission(me.id, rid, "viewChannel", "ver as mensagens desta sala");
            visible.push(rid);
          } catch {
            /* sem Ver canal: fora da busca */
          }
        }
        roomIds = visible;
      } else {
        throw new Error("Informe a sala ou o grupo para buscar.");
      }
      if (roomIds.length === 0) return { messages: [] };
      const conds: ReturnType<typeof eq>[] = [inArray(schema.messages.roomId, roomIds)];
      if (q) conds.push(like(schema.messages.text, `%${q}%`));
      if (args.fromUserId) conds.push(eq(schema.messages.authorId, args.fromUserId));
      if (args.has === "link") {
        conds.push(
          or(
            like(schema.messages.text, "%http://%"),
            like(schema.messages.text, "%https://%"),
            like(schema.messages.text, "%www.%"),
          )!,
        );
      }
      if (args.has === "attachment" || args.has === "file") {
        // O FinFo não tem anexo de arquivo genérico — "arquivo" e
        // "anexo" são os prints (image). Nada inventado.
        conds.push(sql`${schema.messages.image} IS NOT NULL`);
      }
      if (args.mentionsUserId) {
        const target = (
          await db.select().from(schema.users).where(eq(schema.users.id, args.mentionsUserId))
        )[0];
        const member = (
          await db
            .select()
            .from(schema.members)
            .where(and(eq(schema.members.groupId, groupId), eq(schema.members.userId, args.mentionsUserId)))
        )[0];
        const names = [target?.displayName, target?.username, member?.name].filter(
          (n): n is string => typeof n === "string" && n.length > 0,
        );
        if (names.length === 0) throw new Error("Usuário mencionado não encontrado.");
        const mentionConds = names.map((n) => like(schema.messages.text, `%@${n.replace(/[%_]/g, "")}%`));
        conds.push(or(...mentionConds)!);
      }
      if (args.before !== undefined) conds.push(lt(schema.messages.createdAt, args.before));
      if (args.after !== undefined) conds.push(gt(schema.messages.createdAt, args.after));
      if (args.authorType === "bot") conds.push(isNull(schema.messages.authorId));
      if (args.authorType === "user") conds.push(sql`${schema.messages.authorId} IS NOT NULL`);
      // Tópicos não entram na busca da sala (são outro contexto).
      conds.push(isNull(schema.messages.threadId));
      const rows = await db
        .select()
        .from(schema.messages)
        .where(
          and(
            ...conds,
            or(isNull(schema.messages.ephemeralTo), eq(schema.messages.ephemeralTo, me.id)),
          ),
        )
        .orderBy(desc(schema.messages.id))
        .limit(50);
      const roomNames = new Map(
        (
          await db.select().from(schema.rooms).where(inArray(schema.rooms.id, roomIds))
        ).map((r) => [r.id, r.name]),
      );
      return {
        messages: rows.map((r) => ({
          id: r.id,
          roomId: r.roomId,
          roomName: roomNames.get(r.roomId) ?? "",
          senderName: stripRoleSuffix(r.senderName),
          text: r.text,
          image: r.image ?? null,
          time: timeLabel(r.createdAt),
          createdAt: new Date(r.createdAt).toISOString(),
        })),
      };
    },
  }),

  // -----------------------------------------------------------------------
  // Tópicos de canal, favoritos, lembretes, encaminhamento, "marcar
  // como não lido", Caixa de Entrada e eventos (1.0.16 — PACOTE 8).
  // -----------------------------------------------------------------------

  createThread: defineAction({
    description: "Creates a channel thread (public or private) in a text room. Public needs the createPublicThreads channel permission, private needs createPrivateThreads (or manageThreads / group or app admin). The creator joins as the first participant.",
    request: z.object({
      groupId: z.string().min(1),
      roomId: z.string().min(1),
      name: z.string().trim().min(1).max(100),
      private: z.boolean().default(false),
      token: z.string().min(1).max(200),
    }),
    response: z.object({
      thread: z.object({
        id: z.string(),
        groupId: z.string(),
        roomId: z.string(),
        name: z.string(),
        private: z.boolean(),
        createdBy: z.string(),
        createdByName: z.string(),
        lastActivityAt: z.number(),
        archived: z.boolean(),
        createdAt: z.number(),
        participantCount: z.number(),
        participantNames: z.array(z.string()),
      }),
    }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requireRoomMember(me.id, args.roomId);
      const room = (
        await db.select().from(schema.rooms).where(and(eq(schema.rooms.groupId, args.groupId), eq(schema.rooms.id, args.roomId)))
      )[0];
      if (!room) throw new Error("Sala não encontrada neste grupo.");
      const isAdmin = (await isGroupAdmin(me.id, args.groupId)) || (await isAppAdmin(me.id));
      if (!isAdmin) {
        const perms = await memberPermissions(me.id, args.groupId);
        if (perms.has("manageThreads")) {
          /* gerencia tópicos: cria público e particular */
        } else if (args.private) {
          await requireChannelPermission(me.id, args.roomId, "createPrivateThreads", "criar tópicos particulares");
        } else {
          await requireChannelPermission(me.id, args.roomId, "createPublicThreads", "criar tópicos");
        }
      }
      const now = Date.now();
      const threadId = `thr-${now}-${randomHex(4)}`;
      await db.insert(schema.channelThreads).values({
        id: threadId,
        groupId: args.groupId,
        roomId: args.roomId,
        name: args.name,
        private: args.private ? 1 : 0,
        createdBy: me.id,
        createdByName: me.displayName,
        lastActivityAt: now,
        archived: 0,
        createdAt: now,
      });
      await db.insert(schema.threadMembers).values({ threadId, userId: me.id, joinedAt: now });
      await logAudit(args.groupId, me.id, "thread_create", threadId, `Tópico "${args.name}" criado`, {
        roomId: args.roomId,
        private: args.private,
      });
      return {
        thread: {
          id: threadId,
          groupId: args.groupId,
          roomId: args.roomId,
          name: args.name,
          private: args.private,
          createdBy: me.id,
          createdByName: me.displayName,
          lastActivityAt: now,
          archived: false,
          createdAt: now,
          participantCount: 1,
          participantNames: [me.displayName],
        },
      };
    },
  }),

  listThreads: defineAction({
    description: "Lists a room's channel threads, most recently active first. Private threads are only listed for their creator, participants, thread managers and group/app admins. Archived threads are excluded unless includeArchived is true.",
    request: z.object({ roomId: z.string().min(1), includeArchived: z.boolean().default(false), token: z.string().min(1).max(200) }),
    response: z.object({
      threads: z.array(
        z.object({
          id: z.string(),
          groupId: z.string(),
          roomId: z.string(),
          name: z.string(),
          private: z.boolean(),
          createdBy: z.string(),
          createdByName: z.string(),
          lastActivityAt: z.number(),
          archived: z.boolean(),
          createdAt: z.number(),
          participantCount: z.number(),
          participantNames: z.array(z.string()),
        }),
      ),
    }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      const { groupId } = await requireRoomMemberOrGhost(me.id, args.roomId);
      await requireChannelPermission(me.id, args.roomId, "viewChannel", "ver as mensagens desta sala");
      const rows = await db
        .select()
        .from(schema.channelThreads)
        .where(
          and(
            eq(schema.channelThreads.roomId, args.roomId),
            args.includeArchived ? undefined : eq(schema.channelThreads.archived, 0),
          ),
        )
        .orderBy(desc(schema.channelThreads.lastActivityAt));
      const isAdmin = (await isGroupAdmin(me.id, groupId)) || (await isAppAdmin(me.id));
      const perms = isAdmin ? null : await memberPermissions(me.id, groupId);
      const [memberRows, userRows] = await Promise.all([
        db.select().from(schema.threadMembers),
        db.select({ id: schema.users.id, displayName: schema.users.displayName }).from(schema.users),
      ]);
      const nameById = new Map(userRows.map((u) => [u.id, u.displayName]));
      const out = [];
      for (const t of rows) {
        if (t.private === 1 && !isAdmin && !(perms?.has("manageThreads")) && t.createdBy !== me.id) {
          const joined = memberRows.some((m) => m.threadId === t.id && m.userId === me.id);
          if (!joined) continue;
        }
        const parts = memberRows.filter((m) => m.threadId === t.id);
        out.push({
          id: t.id,
          groupId: t.groupId,
          roomId: t.roomId,
          name: t.name,
          private: t.private === 1,
          createdBy: t.createdBy,
          createdByName: t.createdByName,
          lastActivityAt: t.lastActivityAt,
          archived: t.archived === 1,
          createdAt: t.createdAt,
          participantCount: parts.length,
          participantNames: parts.slice(0, 5).map((p) => nameById.get(p.userId) ?? p.userId),
        });
      }
      return { threads: out };
    },
  }),

  archiveThread: defineAction({
    description: "Archives (closes) or reopens a channel thread. The creator or anyone with manageThreads (or group/app admin) can do it.",
    request: z.object({ threadId: z.string().min(1), archived: z.boolean(), token: z.string().min(1).max(200) }),
    response: z.object({ ok: z.literal(true), archived: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: true; archived: boolean }> {
      const me = await requireUser(ctx, args.token);
      const thread = (
        await db.select().from(schema.channelThreads).where(eq(schema.channelThreads.id, args.threadId))
      )[0];
      if (!thread) throw new Error("Tópico não encontrado.");
      await requireGroupMember(me.id, thread.groupId);
      const isAdmin = (await isGroupAdmin(me.id, thread.groupId)) || (await isAppAdmin(me.id));
      if (thread.createdBy !== me.id && !isAdmin) {
        await requireManageThreads(me.id, thread.groupId);
      }
      await db
        .update(schema.channelThreads)
        .set({ archived: args.archived ? 1 : 0, lastActivityAt: Date.now() })
        .where(eq(schema.channelThreads.id, args.threadId));
      await logAudit(thread.groupId, me.id, args.archived ? "thread_archive" : "thread_reopen", thread.id, `Tópico "${thread.name}" ${args.archived ? "arquivado" : "reaberto"}`, { roomId: thread.roomId });
      return { ok: true as const, archived: args.archived };
    },
  }),

  listThreadMessages: defineAction({
    description: "Lists the messages inside a channel thread, oldest first (with reply quotes, pins and reactions). Only group members with access to the thread can read it.",
    request: z.object({ threadId: z.string().min(1), limit: z.number().int().positive().max(300).default(200), token: z.string().min(1).max(200) }),
    response: z.object({ messages: z.array(messageShape) }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      const thread = (
        await db.select().from(schema.channelThreads).where(eq(schema.channelThreads.id, args.threadId))
      )[0];
      if (!thread) throw new Error("Tópico não encontrado.");
      await requireThreadAccess(me.id, thread);
      await requireChannelPermission(me.id, thread.roomId, "viewChannel", "ver as mensagens desta sala");
      // Abrir o tópico entra para os participantes (o Discord adiciona
      // quem abre um tópico público; no particular só quem já podia ver).
      await db
        .insert(schema.threadMembers)
        .values({ threadId: thread.id, userId: me.id, joinedAt: Date.now() })
        .onConflictDoNothing();
      const rows = await db
        .select()
        .from(schema.messages)
        .where(
          and(
            eq(schema.messages.threadId, args.threadId),
            or(isNull(schema.messages.ephemeralTo), eq(schema.messages.ephemeralTo, me.id)),
          ),
        )
        .orderBy(asc(schema.messages.id))
        .limit(args.limit);
      const ids = rows.map((r) => r.id);
      const reactions = await reactionsFor("room", ids, me.id);
      const replyIds = rows.map((r) => r.replyTo).filter((n): n is number => n !== null);
      const replies = await roomReplyPreviews(replyIds);
      return {
        messages: rows.map((r) => ({
          ...roomMessageFields(r),
          replyTo: r.replyTo ?? null,
          reply: r.replyTo ? (replies.get(r.replyTo) ?? null) : null,
          pinned: r.pinned === 1,
          reactions: reactions.get(r.id) ?? [],
        })),
      };
    },
  }),

  toggleFavorite: defineAction({
    description: "Favorites or unfavorites a room or PV message for me (Inbox > Favoritos).",
    request: z.object({ kind: z.enum(["room", "pv"]), messageId: z.number().int().positive(), token: z.string().min(1).max(200) }),
    response: z.object({ ok: z.literal(true), favorited: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: true; favorited: boolean }> {
      const me = await requireUser(ctx, args.token);
      const table = args.kind === "room" ? schema.messages : schema.pvMessages;
      const target = await db.select().from(table).where(eq(table.id, args.messageId));
      if (!target[0]) throw new Error("Mensagem não encontrada.");
      if (args.kind === "room") {
        const roomId = (target[0] as unknown as { roomId?: string }).roomId;
        if (!roomId) throw new Error("Mensagem não encontrada.");
        await requireRoomMemberOrGhost(me.id, roomId);
      }
      const key = and(
        eq(schema.messageFavorites.userId, me.id),
        eq(schema.messageFavorites.kind, args.kind),
        eq(schema.messageFavorites.messageId, args.messageId),
      );
      const existing = await db.select().from(schema.messageFavorites).where(key);
      if (existing[0]) {
        await db.delete(schema.messageFavorites).where(key);
        return { ok: true as const, favorited: false };
      }
      await db.insert(schema.messageFavorites).values({ userId: me.id, kind: args.kind, messageId: args.messageId, createdAt: Date.now() });
      return { ok: true as const, favorited: true };
    },
  }),

  listFavorites: defineAction({
    description: "Lists my favorited messages (room + PV), newest first, with the original text, author, room and time.",
    request: z.object({ token: z.string().min(1).max(200) }),
    response: z.object({
      favorites: z.array(
        z.object({
          kind: z.enum(["room", "pv"]),
          messageId: z.number(),
          text: z.string(),
          image: z.string().nullable(),
          senderName: z.string(),
          roomId: z.string().nullable(),
          roomName: z.string().nullable(),
          createdAt: z.string(),
          favoritedAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      const favs = await db
        .select()
        .from(schema.messageFavorites)
        .where(eq(schema.messageFavorites.userId, me.id))
        .orderBy(desc(schema.messageFavorites.createdAt));
      const out: {
        kind: "room" | "pv";
        messageId: number;
        text: string;
        image: string | null;
        senderName: string;
        roomId: string | null;
        roomName: string | null;
        createdAt: string;
        favoritedAt: string;
      }[] = [];
      for (const f of favs) {
        if (f.kind === "room") {
          const row = (
            await db.select().from(schema.messages).where(eq(schema.messages.id, f.messageId))
          )[0];
          if (!row) continue;
          const room = (
            await db.select().from(schema.rooms).where(eq(schema.rooms.id, row.roomId))
          )[0];
          out.push({
            kind: "room",
            messageId: f.messageId,
            text: row.text,
            image: row.image ?? null,
            senderName: stripRoleSuffix(row.senderName),
            roomId: row.roomId,
            roomName: room?.name ?? null,
            createdAt: new Date(row.createdAt).toISOString(),
            favoritedAt: new Date(f.createdAt).toISOString(),
          });
        } else {
          const row = (
            await db.select().from(schema.pvMessages).where(eq(schema.pvMessages.id, f.messageId))
          )[0];
          if (!row) continue;
          out.push({
            kind: "pv",
            messageId: f.messageId,
            text: row.text,
            image: row.image ?? null,
            senderName: "",
            roomId: null,
            roomName: null,
            createdAt: new Date(row.createdAt).toISOString(),
            favoritedAt: new Date(f.createdAt).toISOString(),
          });
        }
      }
      return { favorites: out };
    },
  }),

  createReminder: defineAction({
    description: "Creates a reminder for a room or PV message (remindAt is epoch ms; options in the client are 1h, tomorrow, next week or a custom time). No background job: listReminders checks expiry on read.",
    request: z.object({
      kind: z.enum(["room", "pv"]),
      messageId: z.number().int().positive(),
      remindAt: z.number().int(),
      token: z.string().min(1).max(200),
    }),
    response: z.object({ ok: z.literal(true), reminderId: z.string() }),
    async handler(ctx, args): Promise<{ ok: true; reminderId: string }> {
      const me = await requireUser(ctx, args.token);
      if (args.remindAt <= Date.now()) throw new Error("O lembrete precisa ser no futuro.");
      const table = args.kind === "room" ? schema.messages : schema.pvMessages;
      const target = await db.select().from(table).where(eq(table.id, args.messageId));
      if (!target[0]) throw new Error("Mensagem não encontrada.");
      if (args.kind === "room") {
        const roomId = (target[0] as unknown as { roomId?: string }).roomId;
        if (!roomId) throw new Error("Mensagem não encontrada.");
        await requireRoomMemberOrGhost(me.id, roomId);
      }
      const text = (target[0] as unknown as { text?: string }).text ?? "";
      const id = `rem-${Date.now()}-${randomHex(4)}`;
      await db.insert(schema.messageReminders).values({
        id,
        userId: me.id,
        kind: args.kind,
        messageId: args.messageId,
        text: text.slice(0, 200),
        remindAt: args.remindAt,
        createdAt: Date.now(),
      });
      return { ok: true as const, reminderId: id };
    },
  }),

  listReminders: defineAction({
    description: "Lists my message reminders, newest first. `due` is true when remindAt has passed (checked on read — there is no background job).",
    request: z.object({ token: z.string().min(1).max(200) }),
    response: z.object({
      reminders: z.array(
        z.object({
          id: z.string(),
          kind: z.enum(["room", "pv"]),
          messageId: z.number(),
          text: z.string(),
          remindAt: z.number(),
          due: z.boolean(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      const rows = await db
        .select()
        .from(schema.messageReminders)
        .where(eq(schema.messageReminders.userId, me.id))
        .orderBy(desc(schema.messageReminders.remindAt));
      const now = Date.now();
      return {
        reminders: rows.map((r) => ({
          id: r.id,
          kind: r.kind === "pv" ? ("pv" as const) : ("room" as const),
          messageId: r.messageId,
          text: r.text,
          remindAt: r.remindAt,
          due: r.remindAt <= now,
          createdAt: new Date(r.createdAt).toISOString(),
        })),
      };
    },
  }),

  deleteReminder: defineAction({
    description: "Deletes one of my message reminders.",
    request: z.object({ reminderId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      const row = (
        await db.select().from(schema.messageReminders).where(eq(schema.messageReminders.id, args.reminderId))
      )[0];
      if (!row) throw new Error("Lembrete não encontrado.");
      if (row.userId !== me.id) throw new Error("Só quem criou o lembrete pode apagá-lo.");
      await db.delete(schema.messageReminders).where(eq(schema.messageReminders.id, args.reminderId));
      return { ok: true as const };
    },
  }),

  forwardMessage: defineAction({
    description: "Forwards a room or PV message to a room (as a new message, marked 'Encaminhada de …') or to a PV (as a new private message). The forwarder must be able to read the original and to write in the target.",
    request: z.object({
      kind: z.enum(["room", "pv"]),
      messageId: z.number().int().positive(),
      targetType: z.enum(["room", "pv"]),
      targetId: z.string().min(1),
      token: z.string().min(1).max(200),
    }),
    response: z.object({ ok: z.literal(true), messageId: z.number().nullable() }),
    async handler(ctx, args): Promise<{ ok: true; messageId: number | null }> {
      const me = await requireUser(ctx, args.token);
      const table = args.kind === "room" ? schema.messages : schema.pvMessages;
      const target = await db.select().from(table).where(eq(table.id, args.messageId));
      if (!target[0]) throw new Error("Mensagem não encontrada.");
      const src = target[0] as unknown as { text?: string; image?: string | null; senderName?: string; roomId?: string };
      if (args.kind === "room") {
        if (!src.roomId) throw new Error("Mensagem não encontrada.");
        await requireRoomMemberOrGhost(me.id, src.roomId);
      }
      const fromName = src.senderName ? stripRoleSuffix(src.senderName) : "alguém";
      const text = `↪️ Encaminhada de ${fromName}:\n${src.text ?? ""}`.slice(0, 2000);
      if (args.targetType === "room") {
        const { groupId } = await requireRoomMember(me.id, args.targetId);
        await requireChannelPermission(me.id, args.targetId, "viewChannel", "ver as mensagens desta sala");
        await requireChannelPermission(me.id, args.targetId, "sendMessages", "enviar mensagens");
        await requireNotTimedOut(me.id, groupId);
        await requireRulesAccepted(me.id, groupId);
        const member = (
          await db
            .select()
            .from(schema.members)
            .where(and(eq(schema.members.groupId, groupId), eq(schema.members.userId, me.id)))
        )[0];
        if (!member) throw new Error("Você não é membro deste grupo.");
        const now = Date.now();
        const inserted = await db
          .insert(schema.messages)
          .values({
            roomId: args.targetId,
            senderId: member.id,
            senderName: stripRoleSuffix(member.name),
            pawn: member.pawn,
            magic: null,
            text,
            image: src.image ?? null,
            authorId: me.id,
            edited: 0,
            replyTo: null,
            usedPowers: "[]",
            nickCode: null,
            createdAt: now,
          })
          .returning({ id: schema.messages.id });
        const saved = inserted[0];
        if (saved) {
          const row = (await db.select().from(schema.messages).where(eq(schema.messages.id, saved.id)))[0];
          if (row) broadcastToGroup(groupId, "MESSAGE_CREATE", gatewayMessagePayload(row, groupId));
        }
        return { ok: true as const, messageId: saved?.id ?? null };
      }
      // Alvo PV: o peer é o id da conta de destino (mesmo modelo do
      // sendPv — peerId = conta). Reaproveita as travas de sendPv por
      // dentro da própria checagem mínima aqui: bloqueio e DM pausada.
      const recipientId = args.targetId;
      if (recipientId === me.id) throw new Error("Você não pode encaminhar para si mesmo.");
      const recipient = (await db.select().from(schema.users).where(eq(schema.users.id, recipientId)))[0];
      if (!recipient) throw new Error("Destinatário não encontrado.");
      await requireNotBlockedBy(recipientId, me.id);
      if (!(await areFriends(me.id, recipientId))) {
        const paused = await sharedPausedGroups(me.id, recipientId, "pause_dms");
        if (paused[0]) throw new Error("As mensagens diretas entre vocês estão pausadas neste momento.");
      }
      const now = Date.now();
      const inserted = await db
        .insert(schema.pvMessages)
        .values({
          peerId: recipientId,
          fromSelf: 1,
          text,
          image: src.image ?? null,
          authorId: me.id,
          edited: 0,
          replyTo: null,
          usedPowers: "[]",
          createdAt: now,
        })
        .returning({ id: schema.pvMessages.id });
      return { ok: true as const, messageId: inserted[0]?.id ?? null };
    },
  }),

  markMessageUnread: defineAction({
    description: "Marks a room message as unread for me (moves my lastReadAt to just before that message, so the room shows the unread stripe again).",
    request: z.object({ roomId: z.string().min(1), messageId: z.number().int().positive(), token: z.string().min(1).max(200) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      await requireRoomMember(me.id, args.roomId);
      const msg = (
        await db.select().from(schema.messages).where(eq(schema.messages.id, args.messageId))
      )[0];
      if (!msg || msg.roomId !== args.roomId) throw new Error("Mensagem não encontrada nesta sala.");
      const lastReadAt = Math.max(0, msg.createdAt - 1);
      await db
        .insert(schema.userRoomRead)
        .values({ userId: me.id, roomId: args.roomId, lastReadAt })
        .onConflictDoUpdate({
          target: [schema.userRoomRead.userId, schema.userRoomRead.roomId],
          set: { lastReadAt },
        });
      return { ok: true as const };
    },
  }),

  listInbox: defineAction({
    description: "Inbox data for the 'Não lidas' and 'Menções' tabs: rooms with unread messages (room, group, unread count, last message time) and recent messages that mention me (@displayName or @username), newest first.",
    request: z.object({ token: z.string().min(1).max(200) }),
    response: z.object({
      unread: z.array(
        z.object({
          roomId: z.string(),
          roomName: z.string(),
          groupId: z.string(),
          groupName: z.string(),
          unreadCount: z.number(),
          lastAt: z.string(),
        }),
      ),
      mentions: z.array(
        z.object({
          messageId: z.number(),
          roomId: z.string(),
          roomName: z.string(),
          groupId: z.string(),
          groupName: z.string(),
          senderName: z.string(),
          text: z.string(),
          createdAt: z.string(),
          // Pings de cargo (1.0.16 — Pacote 9, P1-8): true quando a
          // menção veio por @everyone/@here ou por um cargo que eu
          // tenho — e NÃO por @meu nome. A supressão de pings de
          // cargo esconde estes itens.
          viaRole: z.boolean(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      const memberships = await db
        .select({ groupId: schema.members.groupId })
        .from(schema.members)
        .where(eq(schema.members.userId, me.id));
      const groupIds = memberships.map((m) => m.groupId);
      if (groupIds.length === 0) return { unread: [], mentions: [] };
      const [rooms, reads, groups] = await Promise.all([
        db.select().from(schema.rooms).where(inArray(schema.rooms.groupId, groupIds)),
        db.select().from(schema.userRoomRead).where(eq(schema.userRoomRead.userId, me.id)),
        db.select().from(schema.groups).where(inArray(schema.groups.id, groupIds)),
      ]);
      const readByRoom = new Map(reads.map((r) => [r.roomId, r.lastReadAt]));
      const groupNameById = new Map(groups.map((g) => [g.id, g.name]));
      const unread: { roomId: string; roomName: string; groupId: string; groupName: string; unreadCount: number; lastAt: string }[] = [];
      for (const room of rooms) {
        const lastRead = readByRoom.get(room.id) ?? 0;
        const countRows = await db
          .select({ c: sql<number>`count(*)` })
          .from(schema.messages)
          .where(
            and(
              eq(schema.messages.roomId, room.id),
              gt(schema.messages.createdAt, lastRead),
              isNull(schema.messages.threadId),
              or(isNull(schema.messages.ephemeralTo), eq(schema.messages.ephemeralTo, me.id)),
            ),
          );
        const count = Number(countRows[0]?.c ?? 0);
        if (count === 0) continue;
        const last = (
          await db
            .select({ createdAt: schema.messages.createdAt })
            .from(schema.messages)
            .where(eq(schema.messages.roomId, room.id))
            .orderBy(desc(schema.messages.createdAt))
            .limit(1)
        )[0];
        unread.push({
          roomId: room.id,
          roomName: room.name,
          groupId: room.groupId,
          groupName: groupNameById.get(room.groupId) ?? room.groupId,
          unreadCount: count,
          lastAt: new Date(last?.createdAt ?? lastRead).toISOString(),
        });
      }
      unread.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
      // Menções (1.0.16 — Pacote 9, P1-8): @meu nome / @meu usuário
      // (diretas) + @everyone / @here + @cargo que eu tenho (pings de
      // cargo). Cada item ganha viaRole — quando a supressão de pings
      // de cargo está ligada no grupo, os viaRole somem da lista.
      const displayName = me.displayName;
      const username = me.username ?? "";
      const myMemberRows = await db
        .select()
        .from(schema.members)
        .where(and(inArray(schema.members.groupId, groupIds), eq(schema.members.userId, me.id)));
      const myMemberIds = myMemberRows.map((m) => m.id);
      const myRoleRows =
        myMemberIds.length === 0
          ? []
          : await db
              .select()
              .from(schema.memberRoles)
              .where(
                and(
                  inArray(schema.memberRoles.groupId, groupIds),
                  inArray(schema.memberRoles.memberId, myMemberIds),
                ),
              );
      const roleById = new Map(
        (await db.select().from(schema.roles).where(inArray(schema.roles.groupId, groupIds))).map((r) => [r.id, r]),
      );
      const myRoleNames = [
        ...new Set(myRoleRows.map((r) => roleById.get(r.roleId)?.name).filter((n): n is string => !!n)),
      ];
      const suppressByGroup = new Map(
        (
          await db
            .select()
            .from(schema.userGroupSettings)
            .where(and(eq(schema.userGroupSettings.userId, me.id), inArray(schema.userGroupSettings.groupId, groupIds)))
        ).map((s) => [s.groupId, s.suppressRoleMentions === 1]),
      );
      const likeOf = (needle: string) => like(schema.messages.text, `%@${needle.replace(/[%_]/g, "")}%`);
      const mentionConditions = [
        likeOf(displayName),
        ...(username ? [likeOf(username)] : []),
        likeOf("everyone"),
        likeOf("here"),
        ...myRoleNames.map((n) => likeOf(n)),
      ];
      const mentionRows = await db
        .select()
        .from(schema.messages)
        .where(
          and(
            or(...mentionConditions),
            isNull(schema.messages.threadId),
            or(isNull(schema.messages.ephemeralTo), eq(schema.messages.ephemeralTo, me.id)),
          ),
        )
        .orderBy(desc(schema.messages.id))
        .limit(50);
      const roomById = new Map(rooms.map((r) => [r.id, r]));
      const lowerHas = (text: string, needle: string) => text.toLowerCase().includes(`@${needle.toLowerCase()}`);
      const mentions = mentionRows
        .filter((m) => m.authorId !== me.id && roomById.has(m.roomId))
        .map((m) => {
          const room = roomById.get(m.roomId)!;
          const direct = lowerHas(m.text, displayName) || (username ? lowerHas(m.text, username) : false);
          const viaRole =
            !direct &&
            (lowerHas(m.text, "everyone") || lowerHas(m.text, "here") || myRoleNames.some((n) => lowerHas(m.text, n)));
          return {
            messageId: m.id,
            roomId: m.roomId,
            roomName: room.name,
            groupId: room.groupId,
            groupName: groupNameById.get(room.groupId) ?? room.groupId,
            senderName: stripRoleSuffix(m.senderName),
            text: m.text,
            createdAt: new Date(m.createdAt).toISOString(),
            viaRole,
          };
        })
        .filter((m) => !(m.viaRole && suppressByGroup.get(m.groupId) === true));
      return { unread, mentions };
    },
  }),

  listEvents: defineAction({
    description: "Lists a group's events with kind, cover, location, RSVP counts and the interested users' names. `started` is true once startsAt has passed — the client shows the 'event started' notice to interested users from this read (no background job sends it).",
    request: z.object({ groupId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: z.object({
      events: z.array(
        z.object({
          id: z.string(),
          roomId: z.string().nullable(),
          name: z.string(),
          description: z.string(),
          startsAt: z.number(),
          kind: z.enum(["voice", "stage", "external"]),
          coverImage: z.string().nullable(),
          location: z.string().nullable(),
          createdBy: z.string(),
          createdByName: z.string(),
          rsvpCount: z.number(),
          interestedNames: z.array(z.string()),
          myRsvp: z.enum(["going", "interested", "none"]),
          started: z.boolean(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requireGroupMember(me.id, args.groupId);
      const [eventRows, rsvpRows, userRows] = await Promise.all([
        db.select().from(schema.groupEvents).where(eq(schema.groupEvents.groupId, args.groupId)).orderBy(asc(schema.groupEvents.startsAt)),
        db.select().from(schema.eventRsvps),
        db.select({ id: schema.users.id, displayName: schema.users.displayName }).from(schema.users),
      ]);
      const nameById = new Map(userRows.map((u) => [u.id, u.displayName]));
      const now = Date.now();
      return {
        events: eventRows.map((e) => {
          const rsvps = rsvpRows.filter((r) => r.eventId === e.id);
          const mine = rsvps.find((r) => r.userId === me.id);
          return {
            id: e.id,
            roomId: e.roomId ?? null,
            name: e.name,
            description: e.description,
            startsAt: e.startsAt,
            kind: (e.kind === "stage" || e.kind === "external" ? e.kind : "voice") as "voice" | "stage" | "external",
            coverImage: e.coverImage ?? null,
            location: e.location ?? null,
            createdBy: e.createdBy,
            createdByName: nameById.get(e.createdBy) ?? e.createdBy,
            rsvpCount: rsvps.length,
            interestedNames: rsvps.filter((r) => r.status === "interested").map((r) => nameById.get(r.userId) ?? r.userId),
            myRsvp: (mine?.status === "going" || mine?.status === "interested" ? mine.status : "none") as
              | "going"
              | "interested"
              | "none",
            started: e.startsAt <= now,
          };
        }),
      };
    },
  }),

  updateEvent: defineAction({
    description: "Edits a scheduled event (name, description, room, start, kind, cover image, location). The creator or anyone with manageEvents (or group/app admin) can edit.",
    request: z.object({
      groupId: z.string().min(1),
      eventId: z.string().min(1),
      name: z.string().trim().min(1).max(80).optional(),
      description: z.string().trim().max(500).optional(),
      roomId: z.string().nullable().optional(),
      startsAt: z.number().int().optional(),
      kind: z.enum(["voice", "stage", "external"]).optional(),
      coverImage: z.string().max(2000).nullable().optional(),
      location: z.string().trim().max(120).nullable().optional(),
      token: z.string().min(1).max(200),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const me = await requireUser(ctx, args.token);
      await requireGroupMember(me.id, args.groupId);
      const event = (
        await db
          .select()
          .from(schema.groupEvents)
          .where(and(eq(schema.groupEvents.groupId, args.groupId), eq(schema.groupEvents.id, args.eventId)))
      )[0];
      if (!event) throw new Error("Evento não encontrado neste grupo.");
      const isAdmin = (await isGroupAdmin(me.id, args.groupId)) || (await isAppAdmin(me.id));
      if (event.createdBy !== me.id && !isAdmin) {
        const perms = await memberPermissions(me.id, args.groupId);
        if (!perms.has("manageEvents")) throw new Error("Você não tem permissão para gerenciar eventos neste grupo.");
      }
      if (args.startsAt !== undefined && args.startsAt <= Date.now()) {
        throw new Error("O evento precisa começar no futuro.");
      }
      if (args.roomId !== undefined && args.roomId !== null) {
        const room = (
          await db
            .select()
            .from(schema.rooms)
            .where(and(eq(schema.rooms.groupId, args.groupId), eq(schema.rooms.id, args.roomId)))
        )[0];
        if (!room) throw new Error("Sala não encontrada neste grupo.");
      }
      if (args.kind === "external" && args.location === undefined && !event.location) {
        throw new Error("Evento externo precisa de um local.");
      }
      if (args.coverImage !== undefined && args.coverImage !== null) {
        if (!/^https?:\/\//.test(args.coverImage) && !args.coverImage.startsWith("data:image/")) {
          throw new Error("A capa precisa ser uma URL http(s) ou uma imagem embutida.");
        }
      }
      await db
        .update(schema.groupEvents)
        .set({
          name: args.name ?? event.name,
          description: args.description ?? event.description,
          roomId: args.roomId !== undefined ? args.roomId : event.roomId,
          startsAt: args.startsAt ?? event.startsAt,
          kind: args.kind ?? event.kind,
          coverImage: args.coverImage !== undefined ? args.coverImage : event.coverImage,
          location: args.location !== undefined ? args.location : event.location,
        })
        .where(eq(schema.groupEvents.id, args.eventId));
      return { ok: true as const };
    },
  }),

  linkPreview: defineAction({
    description: "Fetches a link's page title, description and og:image for the chat link card. Returns only the domain + URL when the page cannot be read — never invents a title.",
    request: z.object({ url: z.string().trim().min(1).max(2000).url() }),
    response: z.object({ url: z.string(), domain: z.string(), title: z.string().nullable(), description: z.string().nullable(), image: z.string().nullable() }),
    async handler(ctx, args) {
      void ctx;
      const u = new URL(args.url);
      if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Só links http(s) têm pré-visualização.");
      const host = u.hostname.toLowerCase();
      if (
        host === "localhost" ||
        host.endsWith(".local") ||
        host === "0.0.0.0" ||
        host === "::1" ||
        /^127\./.test(host) ||
        /^10\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(host)
      ) {
        throw new Error("Link interno não tem pré-visualização.");
      }
      const domain = u.hostname;
      try {
        const res = await fetch(args.url, {
          signal: AbortSignal.timeout(5000),
          headers: { "user-agent": "FinFo-link-preview/1.0", accept: "text/html,*/*" },
          redirect: "follow",
        });
        if (!res.ok) return { url: args.url, domain, title: null, description: null, image: null };
        const len = Number(res.headers.get("content-length") ?? "0");
        if (len > 512_000) return { url: args.url, domain, title: null, description: null, image: null };
        const html = await res.text();
        const head = html.slice(0, 200_000);
        const titleMatch = /<title[^>]*>([^<]{1,200})<\/title>/i.exec(head);
        const ogMatch =
          /<meta[^>]+property=["']og:image["'][^>]*content=["']([^"']{1,2000})["']/i.exec(head) ??
          /<meta[^>]+content=["']([^"']{1,2000})["'][^>]*property=["']og:image["']/i.exec(head);
        // Descrição (1.0.16 — Pacote 5): og:description primeiro, senão
        // meta name=description; sem nenhuma das duas, null (o cartão
        // mostra só título + domínio).
        const descMatch =
          /<meta[^>]+property=["']og:description["'][^>]*content=["']([^"']{1,500})["']/i.exec(head) ??
          /<meta[^>]+content=["']([^"']{1,500})["'][^>]*property=["']og:description["']/i.exec(head) ??
          /<meta[^>]+name=["']description["'][^>]*content=["']([^"']{1,500})["']/i.exec(head) ??
          /<meta[^>]+content=["']([^"']{1,500})["'][^>]*name=["']description["']/i.exec(head);
        const title = titleMatch ? decodeHtmlEntities((titleMatch[1] ?? "").trim()) : null;
        const description = descMatch ? decodeHtmlEntities((descMatch[1] ?? "").trim()) || null : null;
        const image = ogMatch ? (ogMatch[1] ?? "").trim() : null;
        return { url: args.url, domain, title, description, image: image && /^https?:\/\//.test(image) ? image : null };
      } catch {
        return { url: args.url, domain, title: null, description: null, image: null };
      }
    },
  }),

  createGroup: defineAction({
    description: "Creates a new private group with its own invite code, default roles (Admin + VIP) and a main room; the supreme tier costs 2500 coins. The founder member row belongs to the creating account — a session is required.",
    request: z.object({
      name: z.string().trim().min(1).max(60),
      icon: z.string().min(1).max(10000000),
      tier: z.enum(["standard", "supreme"]),
      token: z.string().min(1).max(200),
    }),
    response: z.object({ groupId: z.string(), inviteCode: z.string(), state: stateResponse }),
    async handler(ctx, args) {
            await seedIfEmpty(ctx);
      const creator = await requireUser(ctx, args.token);
      const prof = await getProfileRow(ctx);
      if (!prof) throw new Error("Perfil não encontrado.");
      const isSupreme = args.tier === "supreme";
      if (isSupreme) assertCoinsAvailable();
      if (isSupreme && prof.coins < SUPREME_PRICE) throw new Error("Coins insuficientes para Grupo Supremo (2.500 Coins).");
      // Ícone do grupo (1.0.9): emoji curto ou imagem (GIF incluso).
      const iconErr = validateGroupIcon(args.icon);
      if (iconErr) throw new Error(iconErr);
      const stamp = Date.now();
      const groupId = `grp-${stamp}`;
      const roomId = `room-${stamp}`;
      const code = inviteCode();
      const sortRows = await db.select().from(schema.groups);
      await db.insert(schema.groups).values({
        id: groupId,
        name: args.name,
        icon: args.icon,
        unlocked: 1,
        inviteCode: code,
        isSupreme: isSupreme ? 1 : 0,
        sort: sortRows.length,
        createdAt: stamp,
        createdBy: creator.id,
      });
      // Cargos padrão (1.0.9): Admin (todas as permissões, hoist) + VIP.
      const adminRoleId = await insertRoleRow(groupId, "Admin", TAG_COLOR_TO_HEX.rose!, {
        id: `tag-admin-${stamp}`,
        hoist: true,
        permissions: Object.fromEntries(ROLE_PERMISSIONS.map((p) => [p, true])),
      });
      const vipRoleId = await insertRoleRow(groupId, "VIP", TAG_COLOR_TO_HEX.amber!, { id: `tag-vip-${stamp}` });
      // A linha do fundador pertence a quem criou o grupo (com o nome da
      // conta, sem sufixo — 1.0.14: o "(Fundador)" saiu do nome e virou
      // um selo discreto no cartão de perfil); a sessão é obrigatória,
      // então não existe mais grupo sem dono.
      const founderId = memberIdForUser(creator.id);
      const founderName = creator.displayName;
      await db.insert(schema.members).values({
        groupId,
        id: founderId,
        name: founderName,
        pawn: "👑",
        magic: prof.equippedMagic,
        isSelf: 1,
        sort: 0,
        userId: creator.id,
        // 1.0.16 (P0-6/P1-10): entrada do fundador + convite primário.
        joinedAt: stamp,
        lastSeenAt: stamp,
        inviteCode: code,
      });
      await db.insert(schema.memberRoles).values([
        { groupId, memberId: founderId, roleId: adminRoleId },
        { groupId, memberId: founderId, roleId: vipRoleId },
      ]);
      // O código primário do grupo também é um convite da tabela nova
      // (sem expiração, sem limite de usos) — listInvites o mostra.
      await db.insert(schema.groupInvites).values({
        id: `inv-${groupId}`,
        groupId,
        code,
        createdBy: creator.id,
        createdAt: stamp,
        expiresAt: null,
        maxUses: null,
        uses: 0,
        temporary: 0,
        canCreateBy: "admin",
      });
      await db.insert(schema.rooms).values({ id: roomId, groupId, name: "Sala Principal", restricted: 0, sort: 0 });
      // 1.0.16 (Pacote 3 — P0-5): o grupo nasce com as 4 regras padrão
      // do AutoMod do Discord (a de palavras personalizadas, desligada).
      await ensureAutomodDefaults(groupId);
      await db.insert(schema.messages).values({
        roomId,
        senderId: "me",
        senderName: "Sistema FinFo",
        pawn: "✨",
        magic: "neon",
        text: `Grupo privado "${args.name}" criado! Chame seus amigos com o convite do grupo (veja o código atual no diálogo de convite).`,
        createdAt: stamp,
      });
      // Gateway (Fase 3): as conexões do criador passam a ver o grupo
      // novo e recebem a entrada do fundador.
      await syncIdentityGroups({ kind: "user", userId: creator.id, username: creator.username, displayName: creator.displayName, bot: false });
      broadcastToGroup(groupId, "GROUP_MEMBER_ADD", { group_id: groupId, user_id: creator.id, member_id: founderId, name: founderName });
      if (isSupreme) {
        await db.update(schema.profile).set({ coins: prof.coins - SUPREME_PRICE }).where(eq(schema.profile.id, 1));
      }
            return { groupId, inviteCode: code, state: await loadState(ctx, creator.id) };
    },
  }),

  joinByInvite: defineAction({
    description: "Joins a private group using its invite code (a row of group_invites or the group's legacy primary code). The joining account gets its own member row in the group (with its display name) if it doesn't have one yet. Expired or exhausted invites are rejected; a temporary invite marks the member as temporary (expelled on voice disconnect while having no role other than VIP). A session is required — the invite alone grants nothing.",
    request: z.object({ code: z.string().trim().min(1).max(40), token: z.string().min(1).max(200) }),
    response: z.object({ groupId: z.string(), groupName: z.string(), temporary: z.boolean(), state: stateResponse }),
    async handler(ctx, args) {
            await seedIfEmpty(ctx);
      const resolved = await resolveInviteCode(args.code);
      if (!resolved) throw new Error("Convite inválido ou revogado.");
      const target = resolved.group;
      // 1.0.16 (Pacote 3 — art. 30): convites pausados barram a entrada
      // — antes de consumir um uso do convite.
      const invitePause = await activeSecurityAction(target.id, "pause_invites");
      if (invitePause) {
        throw new Error(
          `Os convites deste grupo estão pausados até ${new Date(invitePause.until).toLocaleString("pt-BR")}.`,
        );
      }
      const now = Date.now();
      let temporary = false;
      if (resolved.kind === "invite") {
        const row = resolved.row;
        if (row.expiresAt !== null && now > row.expiresAt) throw new Error("Convite expirado.");
        if (row.maxUses !== null && row.uses >= row.maxUses) throw new Error("Convite esgotado.");
        temporary = row.temporary === 1;
        await db
          .update(schema.groupInvites)
          .set({ uses: row.uses + 1 })
          .where(eq(schema.groupInvites.id, row.id));
      }
      await db.update(schema.groups).set({ unlocked: 1 }).where(eq(schema.groups.id, target.id));
      const user = await requireUser(ctx, args.token);
      // 1.0.16 (P0-3): banido não entra por convite — nem pelo primário
      // nem por convite avulso. O banimento só sai com unbanMember.
      const ban = (
        await db
          .select()
          .from(schema.groupBans)
          .where(and(eq(schema.groupBans.groupId, target.id), eq(schema.groupBans.userId, user.id)))
      )[0];
      if (ban) throw new Error("Você foi banido deste grupo.");
      // 1.0.16 (Pacote 9 — P1-11): modo "Mediante solicitação" — quem
      // ainda não é membro não entra direto pelo convite: precisa
      // pedir (requestToJoin) e aguardar aprovação. EXCEÇÕES (links
      // que ignoram o processo, como no Discord): convite criado por
      // quem tem Expulsar (ou admin/dono) e o código primário do grupo
      // (criado pelo fundador). Quem JÁ é membro reentra sem travar.
      const alreadyMember = (
        await db
          .select()
          .from(schema.members)
          .where(and(eq(schema.members.groupId, target.id), eq(schema.members.userId, user.id)))
      )[0];
      if (!alreadyMember && target.joinMode === "request") {
        // O código personalizado (vanity) é o link público do grupo —
        // como o primário, ignora o processo de solicitação (é o
        // "link principal" do grupo, não um convite avulso).
        let bypass = resolved.kind === "legacy" || resolved.kind === "vanity";
        if (!bypass && resolved.kind === "invite" && resolved.row.createdBy) {
          const creatorId = resolved.row.createdBy;
          bypass =
            (await isAppAdmin(creatorId)) ||
            (await isGroupAdmin(creatorId, target.id)) ||
            (await groupCreatorId(target.id)) === creatorId ||
            (await memberPermissions(creatorId, target.id)).has("kick");
        }
        if (!bypass) {
          throw new Error(
            "Este grupo exige solicitação de entrada — responda as perguntas do grupo e aguarde a aprovação de um administrador.",
          );
        }
      }
      // Linha nova para quem entra — sem reivindicar a linha legada do
      // fundador (isso só acontece no login).
      const member = await ensureMemberRowForUserInGroup(user, target.id, false);
      // 1.0.16 (P0-6): registra o convite usado (o código resolvido —
      // avulso, primário legado ou personalizado), para a Página de
      // Membros. O vanity é registrado como "FNF-<slug>".
      const usedCode =
        resolved.kind === "invite"
          ? resolved.row.code
          : resolved.kind === "vanity"
            ? `FNF-${target.vanityCode ?? ""}`
            : target.inviteCode;
      if (member.inviteCode !== usedCode) {
        await db
          .update(schema.members)
          .set({ inviteCode: usedCode })
          .where(and(eq(schema.members.groupId, target.id), eq(schema.members.id, member.id)));
      }
      // VIP para todos (1.0.14): quem entra já nasce com o cargo VIP.
      await grantVipRole(target.id, member.id);
      if (temporary) {
        await db
          .update(schema.members)
          .set({ temporary: 1 })
          .where(and(eq(schema.members.groupId, target.id), eq(schema.members.id, member.id)));
      }
      // Gateway (Fase 3): as conexões de quem entrou passam a ver o
      // grupo e recebem a entrada do membro — EXCETO o admin do app
      // entrando num grupo que não criou: ele é invisível, sem aviso.
      await syncIdentityGroups({ kind: "user", userId: user.id, username: user.username, displayName: user.displayName, bot: false });
      if (!(await isInvisibleAdminInGroup(user.id, target.id))) {
        broadcastToGroup(target.id, "GROUP_MEMBER_ADD", { group_id: target.id, user_id: user.id, member_id: member.id, name: member.name });
      }
      // 1.0.16 (Pacote 3 — art. 30): rajada de entradas — o alerta vai
      // para o canal de alerta (com dedup pela janela) quando dispara.
      await maybePostJoinBurstAlert(target.id);
      // 1.0.16 (Pacote 9 — P1-15): mensagens de sistema e de
      // boas-vindas — só para quem entra DE VERDADE (reentrar não
      // reposta). O texto da boas-vinda é editável em setWelcomeSettings
      // ({user} vira o nome de quem entrou); sem texto configurado,
      // vale o padrão.
      if (!alreadyMember) {
        const groupFresh = (await db.select().from(schema.groups).where(eq(schema.groups.id, target.id)))[0];
        if (groupFresh) {
          await postSystemMessage(target.id, groupFresh.systemChannelId ?? null, `${user.displayName} entrou no grupo.`);
          const welcome = groupFresh.welcomeMessage?.trim() || "Bem-vindo(a) ao grupo, {user}!";
          await postSystemMessage(target.id, groupFresh.welcomeChannelId ?? null, welcome.replaceAll("{user}", user.displayName));
        }
      }
            return { groupId: target.id, groupName: target.name, temporary, state: await loadState(ctx, user.id) };
    },
  }),

  // -------------------------------------------------------------------------
  // Convite por LINK (task 2): a landing do link só precisa do essencial
  // para mostrar o convite — nome, ícone e quantos membros. Nada de salas,
  // mensagens, lista de membros ou qualquer outro dado do grupo. E o link
  // sozinho não dá acesso nenhum: entrar exige joinByInvite com sessão.
  // O link continua /invite/<code>; o cliente oferece "Abrir no
  // aplicativo" (deep link finfo://invite/<code>) ou "Continuar no
  // navegador" — o servidor só resolve o código (aqui).
  // -------------------------------------------------------------------------
  resolveInvite: defineAction({
    description: "Resolves an invite code to the group's public preview (name, icon, member count) for the invite landing screen. Public and unauthenticated: reveals nothing else about the group and grants no access. Expired or exhausted invites resolve as invalid.",
    request: z.object({ code: z.string().trim().min(1).max(40) }),
    response: z.object({
      group: z.object({ name: z.string(), icon: z.string(), memberCount: z.number() }),
    }),
    async handler(ctx, args) {
      void ctx;
      const resolved = await resolveInviteCode(args.code);
      if (!resolved) throw new Error("Convite inválido ou expirado.");
      if (resolved.kind === "invite") {
        const row = resolved.row;
        if (row.expiresAt !== null && Date.now() > row.expiresAt) throw new Error("Convite inválido ou expirado.");
        if (row.maxUses !== null && row.uses >= row.maxUses) throw new Error("Convite inválido ou expirado.");
      }
      const memberCount = await visibleMemberCount(resolved.group.id);
      return { group: { name: resolved.group.name, icon: resolved.group.icon, memberCount } };
    },
  }),

  regenerateInvite: defineAction({
    description: "Generates a new invite code for a group, revoking ALL previous invites of the group (table rows and the legacy primary code). Only the group admin or a member with the createInvite role permission can do it.",
    request: z.object({ groupId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: z.object({ inviteCode: z.string() }),
    async handler(ctx, args) {
            const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "createInvite", "gerenciar convites");
      const code = await newInviteCode();
      // Invalida todos os convites anteriores do grupo (tabela + legado)
      // e registra o novo como primário nas duas fontes.
      await db.delete(schema.groupInvites).where(eq(schema.groupInvites.groupId, args.groupId));
      await db.update(schema.groups).set({ inviteCode: code }).where(eq(schema.groups.id, args.groupId));
      await db.insert(schema.groupInvites).values({
        id: `inv-${args.groupId}-${Date.now()}`,
        groupId: args.groupId,
        code,
        createdBy: user.id,
        createdAt: Date.now(),
        expiresAt: null,
        maxUses: null,
        uses: 0,
        temporary: 0,
        canCreateBy: (await isGroupAdmin(user.id, args.groupId)) || (await isAppAdmin(user.id)) ? "admin" : "role",
      });
      // 1.0.16 (P0-2): regenerar revoga todos os convites anteriores.
      await logAudit(args.groupId, user.id, "invite_regenerate", code, null, {});
            return { inviteCode: code };
    },
  }),

  // -----------------------------------------------------------------------
  // Convite personalizado (1.0.16 — Pacote 10, P1-14): código FNF
  // próprio do grupo (ex.: "nego" → link FNF-nego). Sem boosts — no
  // Discord isto exigiria impulso N3; no FinFo é grátis para o admin.
  // Regras: minúsculas, números e hífen, 3–25 caracteres, sem hífen no
  // início/fim; único no mundo inteiro (e sem colidir com nenhum
  // convite FNF-XXXX-NN existente). NULL limpa o código.
  // -----------------------------------------------------------------------

  setVanityCode: defineAction({
    description: "Sets or clears a group's custom invite code (vanity): 3–25 chars, lowercase letters, numbers and hyphens, no leading/trailing hyphen. The link becomes FNF-<code> (finfo://invite/FNF-<code> and the web /invite/FNF-<code> URL). Globally unique and must not collide with any existing FNF invite code. Admin only; null clears it.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      code: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z0-9]([a-z0-9-]{1,23}[a-z0-9])?$/, "O código precisa ter 3–25 caracteres: só minúsculas, números e hífen, sem hífen no início ou no fim.")
        .nullable(),
    }),
    response: z.object({ vanityCode: z.string().nullable(), state: stateResponse }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requireGroupAdmin(me.id, args.groupId, "definir o código de convite personalizado");
      if (args.code !== null) {
        // Unicidade global: outro grupo com o mesmo vanity, ou um
        // convite FNF-XXXX-NN igual a "FNF-<slug>".
        const clashVanity = (
          await db
            .select({ id: schema.groups.id })
            .from(schema.groups)
            .where(and(eq(schema.groups.vanityCode, args.code), ne(schema.groups.id, args.groupId)))
        )[0];
        if (clashVanity) throw new Error("Este código já está em uso por outro grupo.");
        const clashInvite = (
          await db
            .select({ id: schema.groupInvites.id })
            .from(schema.groupInvites)
            .where(eq(schema.groupInvites.code, `FNF-${args.code.toUpperCase()}`))
        )[0];
        if (clashInvite) throw new Error("Este código colide com um convite existente.");
        const clashLegacy = (
          await db
            .select({ id: schema.groups.id })
            .from(schema.groups)
            .where(eq(schema.groups.inviteCode, `FNF-${args.code.toUpperCase()}`))
        )[0];
        if (clashLegacy) throw new Error("Este código colide com um convite existente.");
      }
      await db.update(schema.groups).set({ vanityCode: args.code }).where(eq(schema.groups.id, args.groupId));
      await logAudit(args.groupId, me.id, "vanity_code", args.groupId, null, { code: args.code });
      return { vanityCode: args.code, state: await loadState(ctx, me.id) };
    },
  }),

  createInvite: defineAction({
    description: "Creates a new invite for a group with Discord-style rules: expiry (30m/1h/6h/12h/1d/7d/never), max uses (1/5/10/25/50/100/unlimited) and temporary membership (joins with no role besides VIP are expelled on voice disconnect). Only the group admin or a member with the createInvite role permission can do it.",
    request: z.object({
      groupId: z.string().min(1),
      expiresIn: z.enum(["30m", "1h", "6h", "12h", "1d", "7d", "never"]),
      maxUses: z.union([z.literal(1), z.literal(5), z.literal(10), z.literal(25), z.literal(50), z.literal(100), z.null()]),
      temporary: z.boolean(),
      token: z.string().min(1).max(200),
    }),
    response: z.object({ invite: inviteShape, url: z.string() }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "createInvite", "criar convites");
      const group = (await db.select().from(schema.groups).where(eq(schema.groups.id, args.groupId)))[0];
      if (!group) throw new Error("Grupo não encontrado.");
      const code = await newInviteCode();
      const now = Date.now();
      const ttl = INVITE_EXPIRY_MS[args.expiresIn] ?? null;
      const inviteId = `inv-${Date.now()}-${randomHex(4)}`;
      const canCreateBy = (await isGroupAdmin(user.id, args.groupId)) || (await isAppAdmin(user.id)) ? "admin" : "role";
      await db.insert(schema.groupInvites).values({
        id: inviteId,
        groupId: args.groupId,
        code,
        createdBy: user.id,
        createdAt: now,
        expiresAt: ttl === null ? null : now + ttl,
        maxUses: args.maxUses,
        uses: 0,
        temporary: args.temporary ? 1 : 0,
        canCreateBy,
      });
      const invite = {
        id: inviteId,
        code,
        groupId: args.groupId,
        createdBy: user.id,
        createdByName: user.displayName,
        createdAt: now,
        expiresAt: ttl === null ? null : now + ttl,
        maxUses: args.maxUses,
        uses: 0,
        temporary: args.temporary,
        canCreateBy,
        legacy: false,
      };
      // 1.0.16 (P0-2): criação de convite vai para o registro.
      await logAudit(args.groupId, user.id, "invite_create", code, null, {
        expiresAt: invite.expiresAt,
        maxUses: args.maxUses,
        temporary: args.temporary,
      });
      return { invite, url: `${publicOrigin()}/invite/${code}` };
    },
  }),

  listInvites: defineAction({
    description: "Lists the group's active invites (not expired, not exhausted) with creator, uses and expiry, plus the group's legacy primary code. Only the group admin or a member with the createInvite role permission can see it.",
    request: z.object({ groupId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: z.object({ invites: z.array(inviteShape) }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "createInvite", "ver os convites");
      const group = (await db.select().from(schema.groups).where(eq(schema.groups.id, args.groupId)))[0];
      if (!group) throw new Error("Grupo não encontrado.");
      const now = Date.now();
      const rows = await db
        .select()
        .from(schema.groupInvites)
        .where(eq(schema.groupInvites.groupId, args.groupId))
        .orderBy(desc(schema.groupInvites.createdAt));
      const userNameById = new Map(
        (await db.select({ id: schema.users.id, displayName: schema.users.displayName }).from(schema.users)).map((u) => [u.id, u.displayName]),
      );
      const invites: z.infer<typeof inviteShape>[] = rows
        .filter((r) => (r.expiresAt === null || r.expiresAt > now) && (r.maxUses === null || r.uses < r.maxUses))
        .map((r) => ({
          id: r.id,
          code: r.code,
          groupId: r.groupId,
          createdBy: r.createdBy,
          createdByName: r.createdBy ? (userNameById.get(r.createdBy) ?? null) : null,
          createdAt: r.createdAt,
          expiresAt: r.expiresAt,
          maxUses: r.maxUses,
          uses: r.uses,
          temporary: r.temporary === 1,
          canCreateBy: r.canCreateBy,
          legacy: false,
        }));
      // O código primário legado aparece junto (é a mesma linha da
      // tabela quando o grupo foi criado/regenerado pela 1.0.9; em
      // grupos migrados de antes, a linha importada já o cobre — o
      // `some` abaixo evita duplicar).
      if (!invites.some((i) => i.code.toUpperCase() === group.inviteCode.toUpperCase())) {
        const creatorId = await groupCreatorId(args.groupId);
        invites.unshift({
          id: `legacy-${group.id}`,
          code: group.inviteCode,
          groupId: group.id,
          createdBy: creatorId,
          createdByName: creatorId ? (userNameById.get(creatorId) ?? null) : null,
          createdAt: group.createdAt,
          expiresAt: null,
          maxUses: null,
          uses: null,
          temporary: false,
          canCreateBy: "admin",
          legacy: true,
        });
      }
      return { invites };
    },
  }),

  revokeInvite: defineAction({
    description: "Revokes one invite by code: it stops working immediately. Revoking the group's legacy primary code rotates the primary to a fresh code so the group always has a working invite. Only the group admin or a member with the createInvite role permission can do it.",
    request: z.object({ groupId: z.string().min(1), code: z.string().trim().min(1).max(40), token: z.string().min(1).max(200) }),
    response: z.object({ ok: z.literal(true), inviteCode: z.string() }),
    async handler(ctx, args): Promise<{ ok: true; inviteCode: string }> {
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "createInvite", "revogar convites");
      const group = (await db.select().from(schema.groups).where(eq(schema.groups.id, args.groupId)))[0];
      if (!group) throw new Error("Grupo não encontrado.");
      const normalized = args.code.trim().toUpperCase();
      const rows = await db.select().from(schema.groupInvites).where(eq(schema.groupInvites.groupId, args.groupId));
      const row = rows.find((r) => r.code.toUpperCase() === normalized);
      if (!row && group.inviteCode.toUpperCase() !== normalized) {
        throw new Error("Convite não encontrado neste grupo.");
      }
      if (row) {
        await db.delete(schema.groupInvites).where(eq(schema.groupInvites.id, row.id));
      }
      // Revogar o primário: gira o código legado para um novo (e o
      // registra na tabela) para o grupo continuar com um convite.
      if (group.inviteCode.toUpperCase() === normalized) {
        const code = await newInviteCode();
        await db.update(schema.groups).set({ inviteCode: code }).where(eq(schema.groups.id, args.groupId));
        await db.insert(schema.groupInvites).values({
          id: `inv-${args.groupId}-${Date.now()}`,
          groupId: args.groupId,
          code,
          createdBy: user.id,
          createdAt: Date.now(),
          expiresAt: null,
          maxUses: null,
          uses: 0,
          temporary: 0,
          canCreateBy: (await isGroupAdmin(user.id, args.groupId)) || (await isAppAdmin(user.id)) ? "admin" : "role",
        });
        // 1.0.16 (P0-2): revogar o primário revoga + gira o código.
        await logAudit(args.groupId, user.id, "invite_revoke", normalized, null, { rotatedTo: code });
        return { ok: true as const, inviteCode: code };
      }
      // 1.0.16 (P0-2): revogação de convite avulso.
      await logAudit(args.groupId, user.id, "invite_revoke", normalized, null, {});
      return { ok: true as const, inviteCode: group.inviteCode };
    },
  }),

  upgradeSupreme: defineAction({
    description: "Upgrades a group to Grupo Supremo for 2500 coins, activating all magics for its members. Only group members can do it.",
    request: z.object({ groupId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
            const user = await requireUser(ctx, args.token);
      await requireGroupMember(user.id, args.groupId);
      assertCoinsAvailable();
      const prof = await getProfileRow(ctx);
      if (!prof) throw new Error("Perfil não encontrado.");
      if (prof.coins < SUPREME_PRICE) throw new Error("Você precisa de 2.500 Coins para o Grupo Supremo.");
      await db.update(schema.groups).set({ isSupreme: 1 }).where(eq(schema.groups.id, args.groupId));
      await db.update(schema.profile).set({ coins: prof.coins - SUPREME_PRICE }).where(eq(schema.profile.id, 1));
            return { state: await loadState(ctx, user.id) };
    },
  }),

  saveRoom: defineAction({
    description: "Creates or edits a room (linked text + voice) with optional tag-restricted access. Only the group admin or a member with tag-edit permission can do it.",
    request: z.object({
      groupId: z.string().min(1),
      roomId: z.string().nullable(),
      name: z.string().trim().min(1).max(60),
      restricted: z.boolean(),
      allowedTagIds: z.array(z.string()),
      token: z.string().min(1).max(200),
      // 1.0.16 (P0-15/P0-10/P1-7): tipo do canal, modo lento em
      // segundos (0–21600, 0 = desligado) e canal com spoiler. O tipo
      // só vale na criação ou na edição explícita; sem ele, a sala
      // mantém o tipo que já tem (text nas novas).
      type: z.enum(["text", "announcement", "forum", "voice", "stage"]).optional(),
      slowmodeSeconds: z.number().int().min(0).max(21600).optional(),
      isSpoiler: z.boolean().optional(),
      // 1.0.16 (Pacote 6): assunto do canal (máx. 1024 chars — o
      // contador do modal) e restrição de idade (só o campo).
      topic: z.string().max(1024).optional(),
      isAgeRestricted: z.boolean().optional(),
    }),
    response: z.object({ roomId: z.string(), state: stateResponse }),
    async handler(ctx, args) {
            const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "manageChannels", "criar ou editar salas");
      let roomId = args.roomId;
      if (roomId) {
        const patch: { name: string; restricted: number; type?: RoomType; slowmodeSeconds?: number; isSpoiler?: number; topic?: string | null; isAgeRestricted?: number } = {
          name: args.name,
          restricted: args.restricted ? 1 : 0,
        };
        if (args.type !== undefined) patch.type = args.type;
        if (args.slowmodeSeconds !== undefined) patch.slowmodeSeconds = args.slowmodeSeconds;
        if (args.isSpoiler !== undefined) patch.isSpoiler = args.isSpoiler ? 1 : 0;
        if (args.topic !== undefined) patch.topic = args.topic;
        if (args.isAgeRestricted !== undefined) patch.isAgeRestricted = args.isAgeRestricted ? 1 : 0;
        await db
          .update(schema.rooms)
          .set(patch)
          .where(eq(schema.rooms.id, roomId));
        await db.delete(schema.roomTags).where(eq(schema.roomTags.roomId, roomId));
      } else {
        roomId = `room-${Date.now()}`;
        const existing = await db.select().from(schema.rooms).where(eq(schema.rooms.groupId, args.groupId));
        const roomType = args.type ?? "text";
        await db.insert(schema.rooms).values({
          id: roomId,
          groupId: args.groupId,
          name: args.name,
          restricted: args.restricted ? 1 : 0,
          sort: existing.length,
          type: roomType,
          slowmodeSeconds: args.slowmodeSeconds ?? 0,
          isSpoiler: args.isSpoiler ? 1 : 0,
          topic: args.topic ?? null,
          isAgeRestricted: args.isAgeRestricted ? 1 : 0,
        });
        // 1.0.16 (P0-15): canal de anúncio nasce com Enviar mensagens
        // negado para @everyone — só quem tem a permissão (cargo ou
        // membro) posta. Ver o canal continua liberado.
        if (roomType === "announcement") {
          await db.insert(schema.roomOverrides).values({
            id: `ovr-${Date.now()}-${randomHex(4)}`,
            roomId,
            targetType: "role",
            targetId: "@everyone",
            allow: "[]",
            deny: JSON.stringify(["sendMessages"]),
          });
        }
        await db.insert(schema.messages).values({
          roomId,
          senderId: "me",
          senderName: "Sistema FinFo",
          pawn: "✨",
          magic: "neon",
          text: `Sala "${args.name}" criada com chat de texto e voz vinculados.`,
          createdAt: Date.now(),
        });
      }
      if (args.restricted && args.allowedTagIds.length > 0) {
        await db.insert(schema.roomTags).values(args.allowedTagIds.map((tagId) => ({ roomId: roomId as string, tagId })));
      }
      // 1.0.16 (P0-2): criar/editar sala vai para o registro.
      await logAudit(args.groupId, user.id, args.roomId ? "channel_update" : "channel_create", roomId, null, {
        name: args.name,
        type: args.type ?? null,
        slowmodeSeconds: args.slowmodeSeconds ?? null,
        isSpoiler: args.isSpoiler ?? null,
        topic: args.topic ?? null,
        isAgeRestricted: args.isAgeRestricted ?? null,
      });
            return { roomId, state: await loadState(ctx, user.id) };
    },
  }),

  deleteRoom: defineAction({
    description: "Deletes a room and its messages; a group always keeps at least one room. Only the group admin or a member with tag-edit permission can do it.",
    request: z.object({ groupId: z.string().min(1), roomId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
            const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "manageChannels", "apagar salas");
      const rooms = await db.select().from(schema.rooms).where(eq(schema.rooms.groupId, args.groupId));
      if (rooms.length <= 1) throw new Error("O grupo precisa de pelo menos uma sala.");
      const doomed = rooms.find((r) => r.id === args.roomId);
      await db.delete(schema.messages).where(eq(schema.messages.roomId, args.roomId));
      await db.delete(schema.roomTags).where(eq(schema.roomTags.roomId, args.roomId));
      // 1.0.16 (P0-1): as sobrescritas do canal morrem com ele.
      await db.delete(schema.roomOverrides).where(eq(schema.roomOverrides.roomId, args.roomId));
      await db.delete(schema.rooms).where(eq(schema.rooms.id, args.roomId));
      // 1.0.16 (P0-2): apagar sala vai para o registro.
      await logAudit(args.groupId, user.id, "channel_delete", args.roomId, null, { name: doomed?.name ?? null });
            return { state: await loadState(ctx, user.id) };
    },
  }),

  deleteGroup: defineAction({
    description: "Deletes a group and everything in it (rooms, messages, members, tags, invites, bots and dev data of the group). Only the group admin can do it.",
    request: z.object({ groupId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
            const user = await requireUser(ctx, args.token);
      const group = (await db.select().from(schema.groups).where(eq(schema.groups.id, args.groupId)))[0];
      if (!group) throw new Error("Grupo não encontrado.");
      // 1.0.13: o admin do app exclui qualquer grupo, mesmo fantasma
      // (sem linha de membro) — o bypass vale aqui como nas demais
      // checagens de permissão.
      const isAppAdminUser = await isAppAdmin(user.id);
      if (!isAppAdminUser) await requireGroupMember(user.id, args.groupId);
      if (!(await isGroupAdmin(user.id, args.groupId)) && !isAppAdminUser) {
        throw new Error("Só o admin do grupo pode excluir o grupo.");
      }
      // Avisa quem está conectado no grupo antes de apagar (o cliente
      // web recarrega o estado pela resposta; bots recebem o evento).
      broadcastToGroup(args.groupId, "GROUP_DELETE", { group_id: args.groupId });
      await deleteGroupCascade(args.groupId);
      // Gateway (Fase 3): as conexões de quem excluiu deixam de ver o
      // grupo; os outros membros o perdem no próximo estado carregado.
      await syncIdentityGroups({ kind: "user", userId: user.id, username: user.username, displayName: user.displayName, bot: false });
            return { state: await loadState(ctx, user.id) };
    },
  }),

  // -------------------------------------------------------------------------
  // Tags (API antiga) — compat: desde a 1.0.9 as tags SÃO cargos (tabela
  // `roles`). Estas actions continuam existindo para o cliente antigo e
  // delegam para os cargos: a cor em nome vira hex, o id do cargo é o
  // tagId devolvido. As actions novas (createRole etc.) são as canônicas.
  // -------------------------------------------------------------------------
  createTag: defineAction({
    description: "Creates a new tag/role in a group. Only the group admin or a member with tag-edit permission can do it.",
    request: z.object({
      groupId: z.string().min(1),
      name: z.string().trim().min(1).max(30),
      color: z.enum(["emerald", "sky", "amber", "rose", "purple"]),
      token: z.string().min(1).max(200),
    }),
    response: z.object({ tagId: z.string(), state: stateResponse }),
    async handler(ctx, args) {
            const user = await requireUser(ctx, args.token);
      await requireTagEditor(user.id, args.groupId);
      const tagId = await insertRoleRow(args.groupId, args.name, TAG_COLOR_TO_HEX[args.color]!, { id: `tag-${Date.now()}` });
      // 1.0.16 (P0-2): a tag legada É um cargo — o log usa role_create.
      await logAudit(args.groupId, user.id, "role_create", tagId, null, { name: args.name });
            return { tagId, state: await loadState(ctx, user.id) };
    },
  }),

  toggleMemberTag: defineAction({
    description: "Assigns or removes a tag on a group member. Only the group admin or a member with tag-edit permission can do it; the Admin tag itself can only be assigned or removed by an admin.",
    request: z.object({ groupId: z.string().min(1), memberId: z.string().min(1), tagId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
            const user = await requireUser(ctx, args.token);
      await requireTagEditor(user.id, args.groupId);
      await requireAdminForTag(user.id, args.groupId, args.tagId);
      const existing = await db
        .select()
        .from(schema.memberRoles)
        .where(
          and(
            eq(schema.memberRoles.groupId, args.groupId),
            eq(schema.memberRoles.memberId, args.memberId),
            eq(schema.memberRoles.roleId, args.tagId),
          ),
        );
      if (existing.length > 0) {
        await db
          .delete(schema.memberRoles)
          .where(
            and(
              eq(schema.memberRoles.groupId, args.groupId),
              eq(schema.memberRoles.memberId, args.memberId),
              eq(schema.memberRoles.roleId, args.tagId),
            ),
          );
      } else {
        await db.insert(schema.memberRoles).values({ groupId: args.groupId, memberId: args.memberId, roleId: args.tagId });
      }
      // 1.0.16 (P0-2): atribuir/remover tag (cargo) vai para o registro.
      const tagged = (
        await db
          .select()
          .from(schema.members)
          .where(and(eq(schema.members.groupId, args.groupId), eq(schema.members.id, args.memberId)))
      )[0];
      await logAudit(args.groupId, user.id, existing.length > 0 ? "role_remove" : "role_assign", tagged?.userId ?? null, null, {
        memberId: args.memberId,
        roleId: args.tagId,
      });
            return { state: await loadState(ctx, user.id) };
    },
  }),

  deleteTag: defineAction({
    description: "Deletes a tag from a group (and its assignments to members and rooms). Only the group admin or a member with tag-edit permission can do it; the Admin tag itself can never be deleted.",
    request: z.object({ groupId: z.string().min(1), tagId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
            const user = await requireUser(ctx, args.token);
      await requireTagEditor(user.id, args.groupId);
      const tag = (await db.select().from(schema.roles).where(and(eq(schema.roles.groupId, args.groupId), eq(schema.roles.id, args.tagId))))[0];
      if (!tag) throw new Error("Tag não encontrada.");
      if (tag.name === "Admin") throw new Error("A tag Admin não pode ser apagada.");
      await db.delete(schema.memberRoles).where(and(eq(schema.memberRoles.groupId, args.groupId), eq(schema.memberRoles.roleId, args.tagId)));
      await db.delete(schema.roomTags).where(eq(schema.roomTags.tagId, args.tagId));
      await db.delete(schema.roles).where(and(eq(schema.roles.groupId, args.groupId), eq(schema.roles.id, args.tagId)));
      // 1.0.16 (P0-2): apagar tag (cargo) vai para o registro.
      await logAudit(args.groupId, user.id, "role_delete", args.tagId, null, { name: tag.name });
            return { state: await loadState(ctx, user.id) };
    },
  }),

  // -------------------------------------------------------------------------
  // Cargos (1.0.9 — Tags viram Cargos, igual ao Discord): criar, editar,
  // apagar, reordenar (hierarquia), atribuir/tirar de membro e definir
  // permissões. Só o admin ou quem tem a permissão manageRoles num cargo.
  // O cargo "Admin" não pode ser renomeado nem apagado (ele define quem
  // manda no grupo); a cor, a posição e o hoist dele podem mudar.
  // -------------------------------------------------------------------------
  createRole: defineAction({
    description: "Creates a role in a group (name, hex color, hoist, permissions). Only the group admin or a member with the manageRoles role permission can do it; only an administrator can create a role with the administrator permission.",
    request: z.object({
      groupId: z.string().min(1),
      name: z.string().trim().min(1).max(30),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "A cor precisa ser hex (#rrggbb)."),
      hoist: z.boolean().optional(),
      mentionable: z.boolean().optional(),
      permissions: z.record(z.string(), z.boolean()).optional(),
      token: z.string().min(1).max(200),
    }),
    response: z.object({ roleId: z.string(), state: stateResponse }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "manageRoles", "gerenciar cargos");
      if (args.name === "Admin") throw new Error("Já existe o cargo Admin neste grupo.");
      await requireNoAdminMint(user.id, args.groupId, args.permissions);
      const roleId = await insertRoleRow(args.groupId, args.name, args.color.toLowerCase(), {
        hoist: args.hoist ?? false,
        mentionable: args.mentionable ?? false,
        permissions: args.permissions ?? {},
      });
      // 1.0.16 (P0-2): criar cargo vai para o registro.
      await logAudit(args.groupId, user.id, "role_create", roleId, null, { name: args.name, color: args.color.toLowerCase() });
      return { roleId, state: await loadState(ctx, user.id) };
    },
  }),

  updateRole: defineAction({
    description: "Edits a role (name, hex color, hoist, position). The Admin role cannot be renamed. Only the group admin or a member with the manageRoles role permission can do it.",
    request: z.object({
      groupId: z.string().min(1),
      roleId: z.string().min(1),
      name: z.string().trim().min(1).max(30).optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "A cor precisa ser hex (#rrggbb).").optional(),
      hoist: z.boolean().optional(),
      mentionable: z.boolean().optional(),
      position: z.number().int().min(0).optional(),
      token: z.string().min(1).max(200),
    }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "manageRoles", "gerenciar cargos");
      const role = (await db.select().from(schema.roles).where(and(eq(schema.roles.groupId, args.groupId), eq(schema.roles.id, args.roleId))))[0];
      if (!role) throw new Error("Cargo não encontrado.");
      if (role.name === "Admin" && args.name !== undefined && args.name !== "Admin") {
        throw new Error("O cargo Admin não pode ser renomeado.");
      }
      // Hierarquia (1.0.14): só abaixo do próprio cargo mais alto — vale
      // para o cargo atual e para a posição nova, se pedida.
      await requireRoleBelow(user.id, args.groupId, role, args.position);
      const patch: { name?: string; color?: string; hoist?: number; mentionable?: number; position?: number } = {};
      if (args.name !== undefined) patch.name = args.name;
      if (args.color !== undefined) patch.color = args.color.toLowerCase();
      if (args.hoist !== undefined) patch.hoist = args.hoist ? 1 : 0;
      if (args.mentionable !== undefined) patch.mentionable = args.mentionable ? 1 : 0;
      if (args.position !== undefined) patch.position = args.position;
      if (Object.keys(patch).length > 0) {
        await db.update(schema.roles).set(patch).where(and(eq(schema.roles.groupId, args.groupId), eq(schema.roles.id, args.roleId)));
      }
      // 1.0.16 (P0-2): editar cargo vai para o registro.
      await logAudit(args.groupId, user.id, "role_update", args.roleId, null, { name: role.name, fields: Object.keys(patch) });
      return { state: await loadState(ctx, user.id) };
    },
  }),

  deleteRole: defineAction({
    description: "Deletes a role (and its assignments to members and rooms). The Admin role can never be deleted. Only the group admin or a member with the manageRoles role permission can do it.",
    request: z.object({ groupId: z.string().min(1), roleId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "manageRoles", "gerenciar cargos");
      const role = (await db.select().from(schema.roles).where(and(eq(schema.roles.groupId, args.groupId), eq(schema.roles.id, args.roleId))))[0];
      if (!role) throw new Error("Cargo não encontrado.");
      if (role.name === "Admin") throw new Error("O cargo Admin não pode ser apagado.");
      await requireRoleBelow(user.id, args.groupId, role);
      await db.delete(schema.memberRoles).where(and(eq(schema.memberRoles.groupId, args.groupId), eq(schema.memberRoles.roleId, args.roleId)));
      await db.delete(schema.roomTags).where(eq(schema.roomTags.tagId, args.roleId));
      await db.delete(schema.roles).where(and(eq(schema.roles.groupId, args.groupId), eq(schema.roles.id, args.roleId)));
      // 1.0.16 (P0-2): apagar cargo vai para o registro.
      await logAudit(args.groupId, user.id, "role_delete", args.roleId, null, { name: role.name });
      return { state: await loadState(ctx, user.id) };
    },
  }),

  reorderRoles: defineAction({
    description: "Reorders the group's roles (hierarchy): roleIds in order, first = highest (position 0). Only the group admin or a member with the manageRoles role permission can do it.",
    request: z.object({ groupId: z.string().min(1), roleIds: z.array(z.string().min(1)).min(1), token: z.string().min(1).max(200) }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "manageRoles", "gerenciar cargos");
      const roles = await db.select().from(schema.roles).where(eq(schema.roles.groupId, args.groupId));
      const known = new Set(roles.map((r) => r.id));
      const seen = new Set<string>();
      for (const id of args.roleIds) {
        if (!known.has(id)) throw new Error("Cargo não encontrado neste grupo.");
        if (seen.has(id)) throw new Error("Cargo repetido na ordem.");
        seen.add(id);
      }
      if (seen.size !== roles.length) throw new Error("A ordem precisa incluir todos os cargos do grupo.");
      // Hierarquia (1.0.14): os cargos no nível ou acima do cargo mais
      // alto do ator não podem mudar de lugar — só a parte de baixo da
      // lista pode ser reordenada. O dono do grupo e o admin do app
      // passam sempre.
      if (!(await isAppAdmin(user.id)) && !(await isGroupAdmin(user.id, args.groupId))) {
        const highest = await highestRolePosition(user.id, args.groupId);
        if (highest === null) {
          throw new Error("Você só pode gerenciar cargos abaixo do seu cargo mais alto.");
        }
        const atPosition = new Map(roles.map((r) => [r.position, r.id]));
        for (let i = 0; i <= highest; i++) {
          if (args.roleIds[i] !== atPosition.get(i)) {
            throw new Error("Você só pode reordenar cargos abaixo do seu cargo mais alto.");
          }
        }
      }
      for (let i = 0; i < args.roleIds.length; i++) {
        await db
          .update(schema.roles)
          .set({ position: i })
          .where(and(eq(schema.roles.groupId, args.groupId), eq(schema.roles.id, args.roleIds[i]!)));
      }
      // 1.0.16 (P0-2): reordenar cargos vai para o registro.
      await logAudit(args.groupId, user.id, "role_reorder", null, null, { roleIds: args.roleIds });
      return { state: await loadState(ctx, user.id) };
    },
  }),

  assignRole: defineAction({
    description: "Gives or removes a role on a group member (assign true/false; omitted toggles). Only the group admin or a member with the manageRoles role permission can do it, and only for roles below their highest role; the Admin role itself can only be assigned or removed by an admin. Giving any role other than the universal VIP to a temporary member makes them permanent.",
    request: z.object({
      groupId: z.string().min(1),
      memberId: z.string().min(1),
      roleId: z.string().min(1),
      assign: z.boolean().optional(),
      token: z.string().min(1).max(200),
    }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "manageRoles", "gerenciar cargos");
      await requireAdminForTag(user.id, args.groupId, args.roleId);
      const role = (await db.select().from(schema.roles).where(and(eq(schema.roles.groupId, args.groupId), eq(schema.roles.id, args.roleId))))[0];
      if (!role) throw new Error("Cargo não encontrado.");
      // Hierarquia (1.0.14): só se atribui/remove cargo abaixo do
      // próprio cargo mais alto.
      await requireRoleBelow(user.id, args.groupId, role);
      const target = (
        await db
          .select()
          .from(schema.members)
          .where(and(eq(schema.members.groupId, args.groupId), eq(schema.members.id, args.memberId)))
      )[0];
      if (!target) throw new Error("Membro não encontrado neste grupo.");
      const existing = await db
        .select()
        .from(schema.memberRoles)
        .where(
          and(
            eq(schema.memberRoles.groupId, args.groupId),
            eq(schema.memberRoles.memberId, args.memberId),
            eq(schema.memberRoles.roleId, args.roleId),
          ),
        );
      const shouldAssign = args.assign ?? existing.length === 0;
      if (shouldAssign && existing.length === 0) {
        await db.insert(schema.memberRoles).values({ groupId: args.groupId, memberId: args.memberId, roleId: args.roleId });
      } else if (!shouldAssign && existing.length > 0) {
        await db
          .delete(schema.memberRoles)
          .where(
            and(
              eq(schema.memberRoles.groupId, args.groupId),
              eq(schema.memberRoles.memberId, args.memberId),
              eq(schema.memberRoles.roleId, args.roleId),
            ),
          );
      }
      // 1.0.16 (P0-2): atribuir/remover cargo vai para o registro.
      await logAudit(args.groupId, user.id, shouldAssign ? "role_assign" : "role_remove", target.userId ?? null, null, {
        memberId: args.memberId,
        roleId: args.roleId,
        roleName: role.name,
      });
      return { state: await loadState(ctx, user.id) };
    },
  }),

  setRolePermissions: defineAction({
    description: "Replaces a role's permissions (administrator, createInvite, manageRoles, manageChannels, kick, moveMembers, manageGroup, editTags). The Admin role always has all permissions. Only the group admin or a member with the manageRoles role permission can do it; only below their highest role, and only an administrator can grant administrator.",
    request: z.object({
      groupId: z.string().min(1),
      roleId: z.string().min(1),
      permissions: z.record(z.string(), z.boolean()),
      token: z.string().min(1).max(200),
    }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "manageRoles", "gerenciar cargos");
      const role = (await db.select().from(schema.roles).where(and(eq(schema.roles.groupId, args.groupId), eq(schema.roles.id, args.roleId))))[0];
      if (!role) throw new Error("Cargo não encontrado.");
      if (role.name === "Admin") throw new Error("O cargo Admin já tem todas as permissões.");
      // Hierarquia (1.0.14): só abaixo do próprio cargo mais alto; e só
      // um administrador pode conceder a permissão Administrador.
      await requireRoleBelow(user.id, args.groupId, role);
      await requireNoAdminMint(user.id, args.groupId, args.permissions);
      await db
        .update(schema.roles)
        .set({ permissions: rolePermissionsJson(args.permissions) })
        .where(and(eq(schema.roles.groupId, args.groupId), eq(schema.roles.id, args.roleId)));
      // 1.0.16 (P0-2): mudar as permissões de um cargo vai para o registro.
      await logAudit(args.groupId, user.id, "role_permissions", args.roleId, null, {
        roleName: role.name,
        permissions: args.permissions,
      });
      return { state: await loadState(ctx, user.id) };
    },
  }),

  setTagPermission: defineAction({
    description: "Grants or revokes a member's permission to edit tags (create/delete/assign). Only the group admin can do it.",
    request: z.object({ groupId: z.string().min(1), memberId: z.string().min(1), canEditTags: z.boolean(), token: z.string().min(1).max(200) }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
            const user = await requireUser(ctx, args.token);
      // 1.0.13: o admin do app concede a permissão em qualquer grupo,
      // mesmo fantasma — mesmo bypass das demais checagens.
      const isAppAdminUser = await isAppAdmin(user.id);
      if (!isAppAdminUser) await requireGroupMember(user.id, args.groupId);
      if (!(await isGroupAdmin(user.id, args.groupId)) && !isAppAdminUser) {
        throw new Error("Só o admin do grupo pode conceder a permissão de editar tags.");
      }
      const target = (
        await db
          .select()
          .from(schema.members)
          .where(and(eq(schema.members.groupId, args.groupId), eq(schema.members.id, args.memberId)))
      )[0];
      if (!target) throw new Error("Membro não encontrado neste grupo.");
      await db
        .update(schema.members)
        .set({ canEditTags: args.canEditTags ? 1 : 0 })
        .where(and(eq(schema.members.groupId, args.groupId), eq(schema.members.id, args.memberId)));
      // 1.0.16 (P0-2): conceder/revogar "editar tags" vai para o registro.
      await logAudit(args.groupId, user.id, "member_tag_permission", target.userId ?? null, null, {
        memberId: args.memberId,
        canEditTags: args.canEditTags,
      });
            return { state: await loadState(ctx, user.id) };
    },
  }),

  // -----------------------------------------------------------------------
  // Moderação (1.0.16 — P0-2/P0-3/P0-4/P0-6/P1-10, Pacote 2).
  //
  // - kick/ban/timeout: permissão por cargo (kick/ban/timeout), nunca
  //   o dono, nunca a si mesmo, nunca acima do próprio cargo mais alto
  //   (requireCanModerate). Motivo obrigatório em kick/ban/timeout.
  // - Banimento em massa na Página de Membros: o cliente pede para
  //   digitar o nome do grupo antes de chamar banMember em loop — o
  //   FinFo não tem 2FA (ver plano, seção 8) e nunca inventa um.
  // - Toda ação aqui escreve uma linha no registro de auditoria
  //   (P0-2) e removeMemberFromGroup tira o membro do grupo e da voz.
  // -----------------------------------------------------------------------
  kickMember: defineAction({
    description: "Expels a member from a group (they can return with a new invite). Requires the kick role permission; never the owner, never yourself, never someone above your highest role. The reason is required and goes to the audit log.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      targetUserId: z.string().min(1),
      reason: z.string().trim().min(1, "O motivo é obrigatório.").max(500),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "kick", "expulsar membros");
      const target = await requireCanModerate(user.id, args.groupId, args.targetUserId, "expulsar");
      await removeMemberFromGroup(args.targetUserId, args.groupId);
      await logAudit(args.groupId, user.id, "member_kick", args.targetUserId, args.reason, {
        memberId: target.id,
        name: target.name,
      });
      return { ok: true as const };
    },
  }),

  banMember: defineAction({
    description: "Bans a member from a group: their membership is removed and the ban blocks rejoining by invite until unbanMember. Requires the ban role permission; never the owner, never yourself, never someone above your highest role. The reason is required and goes to the audit log.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      targetUserId: z.string().min(1),
      reason: z.string().trim().min(1, "O motivo é obrigatório.").max(500),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "ban", "banir membros");
      // O banimento existente é checado ANTES da hierarquia: o alvo já
      // banido não tem mais linha de membro, e requireCanModerate
      // diria "não é membro" em vez de "já está banido".
      const existing = (
        await db
          .select()
          .from(schema.groupBans)
          .where(and(eq(schema.groupBans.groupId, args.groupId), eq(schema.groupBans.userId, args.targetUserId)))
      )[0];
      if (existing) throw new Error("Este usuário já está banido neste grupo.");
      const target = await requireCanModerate(user.id, args.groupId, args.targetUserId, "banir");
      await db.insert(schema.groupBans).values({
        groupId: args.groupId,
        userId: args.targetUserId,
        reason: args.reason,
        bannedBy: user.id,
        createdAt: Date.now(),
      });
      await removeMemberFromGroup(args.targetUserId, args.groupId);
      await logAudit(args.groupId, user.id, "member_ban", args.targetUserId, args.reason, {
        memberId: target.id,
        name: target.name,
      });
      return { ok: true as const };
    },
  }),

  unbanMember: defineAction({
    description: "Removes a group's ban so the user can join by invite again. Requires the ban role permission.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1), targetUserId: z.string().min(1) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "ban", "desbanir membros");
      const row = (
        await db
          .select()
          .from(schema.groupBans)
          .where(and(eq(schema.groupBans.groupId, args.groupId), eq(schema.groupBans.userId, args.targetUserId)))
      )[0];
      if (!row) throw new Error("Este usuário não está banido neste grupo.");
      await db
        .delete(schema.groupBans)
        .where(and(eq(schema.groupBans.groupId, args.groupId), eq(schema.groupBans.userId, args.targetUserId)));
      await logAudit(args.groupId, user.id, "member_unban", args.targetUserId, null, { reason: row.reason });
      return { ok: true as const };
    },
  }),

  listBans: defineAction({
    description: "Lists a group's banned users with who banned them, the reason and the date. Requires the ban role permission.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1) }),
    response: z.object({
      bans: z.array(
        z.object({
          userId: z.string(),
          userName: z.string(),
          reason: z.string(),
          bannedBy: z.string(),
          bannedByName: z.string(),
          createdAt: z.number(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "ban", "ver os banidos");
      const rows = await db
        .select()
        .from(schema.groupBans)
        .where(eq(schema.groupBans.groupId, args.groupId))
        .orderBy(desc(schema.groupBans.createdAt));
      const users = await db.select({ id: schema.users.id, displayName: schema.users.displayName }).from(schema.users);
      const nameById = new Map(users.map((u) => [u.id, u.displayName]));
      return {
        bans: rows.map((r) => ({
          userId: r.userId,
          userName: nameById.get(r.userId) ?? r.userId,
          reason: r.reason,
          bannedBy: r.bannedBy,
          bannedByName: nameById.get(r.bannedBy) ?? r.bannedBy,
          createdAt: r.createdAt,
        })),
      };
    },
  }),

  timeoutMember: defineAction({
    description: "Times out a member (they can still read everything, but cannot send messages, react, join voice or share screen/video) for 60s, 5min, 10min, 1h, 1 day or 1 week. Requires the timeout role permission; never the owner, never yourself, never someone above your highest role. The reason is required and goes to the audit log. Reusable by AutoMod (Pacote 3).",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      targetUserId: z.string().min(1),
      durationSeconds: z.number().int(),
      reason: z.string().trim().min(1, "O motivo é obrigatório.").max(500),
    }),
    response: z.object({ ok: z.literal(true), timeoutUntil: z.number() }),
    async handler(ctx, args): Promise<{ ok: true; timeoutUntil: number }> {
      const user = await requireUser(ctx, args.token);
      if (!(TIMEOUT_DURATIONS_SECONDS as readonly number[]).includes(args.durationSeconds)) {
        throw new Error("Duração de castigo inválida. Use 60s, 5min, 10min, 1h, 1 dia ou 1 semana.");
      }
      await requirePermission(user.id, args.groupId, "timeout", "castigar membros");
      const target = await requireCanModerate(user.id, args.groupId, args.targetUserId, "castigar");
      const until = await applyTimeoutInternal(args.groupId, args.targetUserId, args.durationSeconds);
      await logAudit(args.groupId, user.id, "member_timeout", args.targetUserId, args.reason, {
        memberId: target.id,
        name: target.name,
        durationSeconds: args.durationSeconds,
        timeoutUntil: until,
      });
      return { ok: true as const, timeoutUntil: until };
    },
  }),

  removeTimeout: defineAction({
    description: "Removes a member's timeout immediately. Requires the timeout role permission; same hierarchy rules as timeoutMember.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1), targetUserId: z.string().min(1) }),
    response: z.object({ ok: z.literal(true), timeoutUntil: z.number().nullable() }),
    async handler(ctx, args): Promise<{ ok: true; timeoutUntil: null }> {
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "timeout", "remover castigos");
      const target = await requireCanModerate(user.id, args.groupId, args.targetUserId, "remover o castigo de");
      await db
        .update(schema.members)
        .set({ timeoutUntil: null })
        .where(and(eq(schema.members.groupId, args.groupId), eq(schema.members.id, target.id)));
      await logAudit(args.groupId, user.id, "member_timeout_remove", args.targetUserId, null, {
        memberId: target.id,
        name: target.name,
      });
      return { ok: true as const, timeoutUntil: null };
    },
  }),

  listAuditLog: defineAction({
    description: "Lists a group's audit log (newest first) with filter by action and actor plus pagination. Requires the viewAuditLog role permission.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      action: z.string().trim().min(1).max(60).optional(),
      actorId: z.string().trim().min(1).max(80).optional(),
      limit: z.number().int().min(1).max(100).optional(),
      offset: z.number().int().min(0).optional(),
    }),
    response: z.object({
      entries: z.array(
        z.object({
          id: z.string(),
          action: z.string(),
          actorId: z.string(),
          actorName: z.string(),
          targetId: z.string().nullable(),
          targetName: z.string().nullable(),
          reason: z.string().nullable(),
          details: z.record(z.string(), z.unknown()),
          createdAt: z.number(),
        }),
      ),
      total: z.number(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "viewAuditLog", "ver o registro de auditoria");
      const limit = args.limit ?? 50;
      const offset = args.offset ?? 0;
      const rows = await db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.groupId, args.groupId))
        .orderBy(desc(schema.auditLog.createdAt));
      const filtered = rows.filter(
        (r) =>
          (args.action === undefined || r.action === args.action) &&
          (args.actorId === undefined || r.actorId === args.actorId),
      );
      const users = await db.select({ id: schema.users.id, displayName: schema.users.displayName }).from(schema.users);
      const nameById = new Map(users.map((u) => [u.id, u.displayName]));
      const parseDetails = (raw: string): Record<string, unknown> => {
        try {
          const v: unknown = JSON.parse(raw);
          return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
        } catch {
          return {};
        }
      };
      return {
        entries: filtered.slice(offset, offset + limit).map((r) => ({
          id: r.id,
          action: r.action,
          actorId: r.actorId,
          actorName: nameById.get(r.actorId) ?? r.actorId,
          targetId: r.targetId,
          targetName: r.targetId ? (nameById.get(r.targetId) ?? null) : null,
          reason: r.reason,
          details: parseDetails(r.details),
          createdAt: r.createdAt,
        })),
        total: filtered.length,
      };
    },
  }),

  // -----------------------------------------------------------------------
  // AutoMod (1.0.16 — Pacote 3, P0-5): regras por grupo, checadas em
  // sendMessage antes de gravar. Gestão exige Gerenciar Servidor
  // (manageGroup) — no Discord, o AutoMod vive em Configurações do
  // Servidor e pede essa permissão.
  // -----------------------------------------------------------------------

  listAutomodRules: defineAction({
    description: "Lists a group's AutoMod rules (seeding Discord's 4 default rules when the group has none yet). Requires the manageGroup role permission.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1) }),
    response: z.object({ rules: z.array(automodRuleShape) }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "manageGroup", "configurar o AutoMod");
      await ensureAutomodDefaults(args.groupId);
      const rows = await db
        .select()
        .from(schema.automodRules)
        .where(eq(schema.automodRules.groupId, args.groupId))
        .orderBy(asc(schema.automodRules.createdAt));
      return { rules: rows.map(publicAutomodRule) };
    },
  }),

  createAutomodRule: defineAction({
    description: "Creates an AutoMod rule: type palavras (word/phrase list), spam (mentions:N / repeat:M limits) or link (any link triggers); action block, warn or timeout (timeout needs a Discord duration). Requires the manageGroup role permission.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      name: z.string().trim().min(1).max(60),
      type: z.enum(["palavras", "spam", "link"]),
      pattern: z.array(z.string().max(100)).max(50),
      action: z.enum(["block", "warn", "timeout"]),
      timeoutDuration: z.number().int().optional(),
      enabled: z.boolean().optional(),
    }),
    response: z.object({ rule: automodRuleShape }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "manageGroup", "configurar o AutoMod");
      const patternErr = validateAutomodPattern(args.type, args.pattern);
      if (patternErr) throw new Error(patternErr);
      let timeoutDuration: number | null = null;
      if (args.action === "timeout") {
        if (args.timeoutDuration === undefined || !(TIMEOUT_DURATIONS_SECONDS as readonly number[]).includes(args.timeoutDuration)) {
          throw new Error("A ação de castigo precisa de uma duração válida (60s, 5min, 10min, 1h, 1 dia ou 1 semana).");
        }
        timeoutDuration = args.timeoutDuration;
      }
      const rule = {
        id: `amr-${randomHex(8)}`,
        groupId: args.groupId,
        name: args.name,
        type: args.type,
        pattern: JSON.stringify(args.type === "link" ? [] : args.pattern),
        action: args.action,
        timeoutDuration,
        enabled: args.enabled === false ? 0 : 1,
        createdAt: Date.now(),
      };
      await db.insert(schema.automodRules).values(rule);
      await logAudit(args.groupId, user.id, "automod_rule_create", rule.id, null, {
        name: rule.name,
        type: rule.type,
        action: rule.action,
      });
      return { rule: publicAutomodRule(rule) };
    },
  }),

  updateAutomodRule: defineAction({
    description: "Updates an AutoMod rule (name, pattern, action, timeout duration, enabled). The type never changes. Requires the manageGroup role permission.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      ruleId: z.string().min(1),
      name: z.string().trim().min(1).max(60).optional(),
      pattern: z.array(z.string().max(100)).max(50).optional(),
      action: z.enum(["block", "warn", "timeout"]).optional(),
      timeoutDuration: z.number().int().optional(),
      enabled: z.boolean().optional(),
    }),
    response: z.object({ rule: automodRuleShape }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "manageGroup", "configurar o AutoMod");
      const existing = (
        await db
          .select()
          .from(schema.automodRules)
          .where(and(eq(schema.automodRules.groupId, args.groupId), eq(schema.automodRules.id, args.ruleId)))
      )[0];
      if (!existing) throw new Error("Regra do AutoMod não encontrada.");
      const nextAction = args.action ?? (existing.action as "block" | "warn" | "timeout");
      // O pattern só é validado quando é ele que está mudando — sem
      // isso, só desligar a regra "palavras personalizadas" (que nasce
      // com a lista vazia) seria rejeitado.
      if (args.pattern !== undefined) {
        const patternErr = validateAutomodPattern(existing.type, args.pattern);
        if (patternErr) throw new Error(patternErr);
      }
      let timeoutDuration: number | null = existing.timeoutDuration ?? null;
      if (nextAction === "timeout") {
        const wanted = args.timeoutDuration ?? existing.timeoutDuration ?? undefined;
        if (wanted === undefined || !(TIMEOUT_DURATIONS_SECONDS as readonly number[]).includes(wanted)) {
          throw new Error("A ação de castigo precisa de uma duração válida (60s, 5min, 10min, 1h, 1 dia ou 1 semana).");
        }
        timeoutDuration = wanted;
      } else {
        timeoutDuration = null;
      }
      const patch: Partial<typeof existing> = {};
      if (args.name !== undefined) patch.name = args.name;
      if (args.pattern !== undefined) patch.pattern = JSON.stringify(existing.type === "link" ? [] : args.pattern);
      if (args.action !== undefined) patch.action = args.action;
      patch.timeoutDuration = timeoutDuration;
      if (args.enabled !== undefined) patch.enabled = args.enabled ? 1 : 0;
      await db.update(schema.automodRules).set(patch).where(eq(schema.automodRules.id, existing.id));
      const updated = (await db.select().from(schema.automodRules).where(eq(schema.automodRules.id, existing.id)))[0];
      await logAudit(args.groupId, user.id, "automod_rule_update", existing.id, null, {
        name: updated?.name ?? existing.name,
        fields: Object.keys(patch),
      });
      return { rule: publicAutomodRule(updated ?? existing) };
    },
  }),

  deleteAutomodRule: defineAction({
    description: "Deletes an AutoMod rule. Requires the manageGroup role permission.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1), ruleId: z.string().min(1) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      void ctx;
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "manageGroup", "configurar o AutoMod");
      const existing = (
        await db
          .select()
          .from(schema.automodRules)
          .where(and(eq(schema.automodRules.groupId, args.groupId), eq(schema.automodRules.id, args.ruleId)))
      )[0];
      if (!existing) throw new Error("Regra do AutoMod não encontrada.");
      await db.delete(schema.automodRules).where(eq(schema.automodRules.id, existing.id));
      await logAudit(args.groupId, user.id, "automod_rule_delete", existing.id, null, { name: existing.name });
      return { ok: true as const };
    },
  }),

  // -----------------------------------------------------------------------
  // Alertas de Atividade e Ações de Segurança (1.0.16 — Pacote 3,
  // art. 30): canal de alerta, limiares de rajada, pausas de convites e
  // de DMs entre não-amigos, marcar como resolvido com nota. Visível só
  // para quem tem Administrador, Expulsar, Banir ou Gerenciar Servidor.
  // -----------------------------------------------------------------------

  setAlertChannel: defineAction({
    description: "Sets (or clears, with null) the group's alert channel: the room that receives AutoMod posts and activity-alert messages. Requires the manageGroup role permission.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      roomId: z.string().min(1).nullable(),
    }),
    response: z.object({ ok: z.literal(true), alertChannelId: z.string().nullable() }),
    async handler(ctx, args): Promise<{ ok: true; alertChannelId: string | null }> {
      void ctx;
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "manageGroup", "configurar o canal de alerta");
      if (args.roomId !== null) {
        const room = (
          await db
            .select()
            .from(schema.rooms)
            .where(and(eq(schema.rooms.groupId, args.groupId), eq(schema.rooms.id, args.roomId)))
        )[0];
        if (!room) throw new Error("Sala não encontrada neste grupo.");
      }
      await db.update(schema.groups).set({ alertChannelId: args.roomId }).where(eq(schema.groups.id, args.groupId));
      await logAudit(args.groupId, user.id, "security_alert_channel", args.roomId, null, {});
      return { ok: true as const, alertChannelId: args.roomId };
    },
  }),

  setSecuritySettings: defineAction({
    description: "Configures the activity-burst thresholds: how many joins / DMs between non-friends inside a window count as a burst (defaults: 5 joins in 10 min, 10 DMs in 10 min). Requires the manageGroup role permission.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      joinBurstThreshold: z.number().int().min(2).max(100).optional(),
      joinBurstWindowMinutes: z.number().int().min(1).max(1440).optional(),
      dmBurstThreshold: z.number().int().min(2).max(100).optional(),
      dmBurstWindowMinutes: z.number().int().min(1).max(1440).optional(),
    }),
    response: z.object({
      settings: z.object({
        joinBurstThreshold: z.number(),
        joinBurstWindowMinutes: z.number(),
        dmBurstThreshold: z.number(),
        dmBurstWindowMinutes: z.number(),
      }),
    }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "manageGroup", "configurar os alertas de atividade");
      const patch: Record<string, number> = {};
      if (args.joinBurstThreshold !== undefined) patch.joinBurstThreshold = args.joinBurstThreshold;
      if (args.joinBurstWindowMinutes !== undefined) patch.joinBurstWindowMinutes = args.joinBurstWindowMinutes;
      if (args.dmBurstThreshold !== undefined) patch.dmBurstThreshold = args.dmBurstThreshold;
      if (args.dmBurstWindowMinutes !== undefined) patch.dmBurstWindowMinutes = args.dmBurstWindowMinutes;
      if (Object.keys(patch).length > 0) {
        await db.update(schema.groups).set(patch).where(eq(schema.groups.id, args.groupId));
      }
      const settings = await securitySettingsOf(args.groupId);
      await logAudit(args.groupId, user.id, "security_settings", null, null, { ...patch });
      return { settings };
    },
  }),

  getSecurityStatus: defineAction({
    description: "Reads a group's security status for the banner: active burst alerts (computed from joins and DMs right now), active invite/DM pauses, thresholds and the alert channel. Only members with Administrator, kick, ban or manageGroup see the details; everyone else gets canView false.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1) }),
    response: z.object({
      canView: z.boolean(),
      alerts: z.array(
        z.object({ kind: z.enum(["join_burst", "dm_burst"]), count: z.number(), windowMinutes: z.number() }),
      ),
      actions: z.array(securityActionShape),
      settings: z
        .object({
          joinBurstThreshold: z.number(),
          joinBurstWindowMinutes: z.number(),
          dmBurstThreshold: z.number(),
          dmBurstWindowMinutes: z.number(),
        })
        .nullable(),
      alertChannelId: z.string().nullable(),
    }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      await requireGroupMember(user.id, args.groupId);
      if (!(await canViewSecurity(user.id, args.groupId))) {
        return { canView: false as const, alerts: [], actions: [], settings: null, alertChannelId: null };
      }
      const [alerts, settings] = await Promise.all([detectActivityAlerts(args.groupId), securitySettingsOf(args.groupId)]);
      const g = (await db.select().from(schema.groups).where(eq(schema.groups.id, args.groupId)))[0];
      const rows = await db
        .select()
        .from(schema.securityActions)
        .where(
          and(
            eq(schema.securityActions.groupId, args.groupId),
            eq(schema.securityActions.resolved, 0),
            gt(schema.securityActions.until, Date.now()),
          ),
        )
        .orderBy(desc(schema.securityActions.createdAt));
      const users = await db.select({ id: schema.users.id, displayName: schema.users.displayName }).from(schema.users);
      const nameById = new Map(users.map((u) => [u.id, u.displayName]));
      return {
        canView: true as const,
        alerts,
        actions: rows.map((r) => ({
          id: r.id,
          groupId: r.groupId,
          type: r.type as "pause_invites" | "pause_dms",
          until: r.until,
          reason: r.reason,
          createdBy: r.createdBy,
          createdByName: nameById.get(r.createdBy) ?? r.createdBy,
          createdAt: r.createdAt,
          resolved: false,
          resolvedBy: null,
          resolvedNote: null,
          resolvedAt: null,
          active: true,
        })),
        settings,
        alertChannelId: g?.alertChannelId ?? null,
      };
    },
  }),

  // -------------------------------------------------------------------------
  // Regras do servidor + níveis de verificação (1.0.16 — P0-8/P0-9,
  // Pacote 4).
  //
  // setServerRules: substitui a lista inteira de regras do grupo
  // (máx. 16, texto 1–500 chars cada — o limite do Discord) e o canal
  // de regras (uma sala de texto do grupo, ou null para limpar). Lista
  // vazia = sem regras = gate desligado. Exige Gerenciar Servidor.
  // acceptServerRules: o próprio membro aceita as regras do grupo
  // (só faz sentido com regras configuradas). verifyMember: verificação
  // manual — um moderador marca o membro como verificado e o aceite
  // deixa de ser exigido para ele (nunca o dono do grupo, nunca a si
  // mesmo, só abaixo do próprio cargo mais alto — mesma hierarquia do
  // kick/ban/timeout). setVerificationLevel: nível 0–3 do grupo.
  // Tudo com linha no registro de auditoria.
  // -------------------------------------------------------------------------
  setServerRules: defineAction({
    description: "Replaces a group's server rules (max 16, 1-500 chars each) and its rules channel (a text room of the group, or null to clear). An empty list removes the rules gate. Requires the manageGroup role permission.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      rules: z.array(z.string().trim().min(1).max(500)).max(16),
      rulesChannelId: z.string().min(1).nullable().optional(),
    }),
    response: z.object({
      rules: z.array(z.object({ id: z.string(), position: z.number(), text: z.string() })),
      rulesChannelId: z.string().nullable(),
    }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "manageGroup", "configurar as regras do servidor");
      let rulesChannelId: string | null | undefined = undefined;
      if (args.rulesChannelId !== undefined) {
        if (args.rulesChannelId === null) {
          rulesChannelId = null;
        } else {
          const room = (await db.select().from(schema.rooms).where(eq(schema.rooms.id, args.rulesChannelId)))[0];
          if (!room || room.groupId !== args.groupId || room.type !== "text") {
            throw new Error("O canal de regras precisa ser uma sala de texto deste grupo.");
          }
          rulesChannelId = args.rulesChannelId;
        }
      }
      await db.delete(schema.serverRules).where(eq(schema.serverRules.groupId, args.groupId));
      const now = Date.now();
      const rows = args.rules.map((text, i) => ({
        id: `rule-${args.groupId}-${now}-${i}`,
        groupId: args.groupId,
        position: i,
        text,
      }));
      if (rows.length > 0) {
        await db.insert(schema.serverRules).values(rows);
      }
      if (rulesChannelId !== undefined) {
        await db.update(schema.groups).set({ rulesChannelId }).where(eq(schema.groups.id, args.groupId));
      }
      const g = (await db.select().from(schema.groups).where(eq(schema.groups.id, args.groupId)))[0];
      await logAudit(args.groupId, user.id, "rules_update", null, null, {
        rulesCount: rows.length,
        rulesChannelId: g?.rulesChannelId ?? null,
      });
      return {
        rules: rows.map((r) => ({ id: r.id, position: r.position, text: r.text })),
        rulesChannelId: g?.rulesChannelId ?? null,
      };
    },
  }),

  acceptServerRules: defineAction({
    description: "Accepts a group's server rules for the signed-in member: sets rulesAccepted so the member can send messages, react and DM members of the group. Fails when the group has no rules configured.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1) }),
    response: z.object({ ok: z.literal(true), rulesAccepted: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: true; rulesAccepted: boolean }> {
      void ctx;
      const user = await requireUser(ctx, args.token);
      const member = await requireMemberOfGroup(user.id, args.groupId);
      if (!(await rulesGateActive(args.groupId))) {
        throw new Error("Este grupo não tem regras para aceitar.");
      }
      await db
        .update(schema.members)
        .set({ rulesAccepted: 1 })
        .where(and(eq(schema.members.groupId, args.groupId), eq(schema.members.id, member.id)));
      await logAudit(args.groupId, user.id, "rules_accept", user.id, null, {});
      return { ok: true as const, rulesAccepted: true };
    },
  }),

  verifyMember: defineAction({
    description: "Manually verifies a member (Discord manual verification): the member no longer needs to accept the server rules. Requires moderation access and the same hierarchy as kick/ban/timeout (never yourself, never the group owner). Pass verified: false to remove the manual verification.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      targetUserId: z.string().min(1),
      verified: z.boolean(),
    }),
    response: z.object({ ok: z.literal(true), verified: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: true; verified: boolean }> {
      void ctx;
      const user = await requireUser(ctx, args.token);
      await requireModerationAccess(user.id, args.groupId);
      const target = await requireCanModerate(user.id, args.groupId, args.targetUserId, "verificar manualmente");
      await db
        .update(schema.members)
        .set({ verified: args.verified ? 1 : 0 })
        .where(and(eq(schema.members.groupId, args.groupId), eq(schema.members.id, target.id)));
      await logAudit(args.groupId, user.id, "member_verify", args.targetUserId, null, { verified: args.verified });
      return { ok: true as const, verified: args.verified };
    },
  }),

  setVerificationLevel: defineAction({
    description: "Sets a group's verification level (0 None, 1 verified e-mail, 2 account created 5+ min ago, 3 member of the group 10+ min ago). Levels are cumulative, as in Discord. There is NO phone level in FinFo (FinFo does not verify phones). Requires the manageGroup role permission.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      level: z.number().int().min(0).max(3),
    }),
    response: z.object({ verificationLevel: z.number(), label: z.string() }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "manageGroup", "configurar o nível de verificação do servidor");
      await db.update(schema.groups).set({ verificationLevel: args.level }).where(eq(schema.groups.id, args.groupId));
      await logAudit(args.groupId, user.id, "verification_level", null, null, { level: args.level });
      return { verificationLevel: args.level, label: VERIFICATION_LEVEL_LABELS[args.level] ?? VERIFICATION_LEVEL_LABELS[0] };
    },
  }),

  pauseInvites: defineAction({
    description: "Pauses invites for a group for a set time (5 min to 7 days): joinByInvite is rejected while the pause is active. Requires Administrator, kick, ban or manageGroup. One active pause per type — resolve it before pausing again.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      durationMinutes: z.number().int().min(5).max(10080),
      reason: z.string().trim().max(500).optional(),
    }),
    response: z.object({ action: securityActionShape }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      await requireSecurityAccess(user.id, args.groupId);
      const existing = await activeSecurityAction(args.groupId, "pause_invites");
      if (existing) {
        throw new Error(
          `Já há uma pausa de convites ativa neste grupo (até ${new Date(existing.until).toLocaleString("pt-BR")}). Resolva-a antes de pausar de novo.`,
        );
      }
      const now = Date.now();
      const until = now + args.durationMinutes * 60_000;
      const row = {
        id: `sec-${randomHex(8)}`,
        groupId: args.groupId,
        type: "pause_invites",
        until,
        reason: args.reason ?? "",
        createdBy: user.id,
        createdAt: now,
        resolved: 0,
        resolvedBy: null,
        resolvedNote: null,
        resolvedAt: null,
      };
      await db.insert(schema.securityActions).values(row);
      await logAudit(args.groupId, user.id, "security_pause_invites", null, args.reason ?? null, {
        until,
        durationMinutes: args.durationMinutes,
      });
      await postAutomodAlert(
        args.groupId,
        `⏸️ Convites pausados por ${user.displayName} por ${args.durationMinutes} min (até ${new Date(until).toLocaleString("pt-BR")}).${args.reason ? ` Motivo: ${args.reason}` : ""}`,
      );
      return {
        action: {
          id: row.id,
          groupId: row.groupId,
          type: "pause_invites" as const,
          until: row.until,
          reason: row.reason,
          createdBy: row.createdBy,
          createdByName: user.displayName,
          createdAt: row.createdAt,
          resolved: false,
          resolvedBy: null,
          resolvedNote: null,
          resolvedAt: null,
          active: true,
        },
      };
    },
  }),

  pauseDMs: defineAction({
    description: "Pauses DMs between members of a group who are not friends for a set time (5 min to 7 days): sendPv between non-friends sharing the group is rejected while the pause is active. Requires Administrator, kick, ban or manageGroup. One active pause per type — resolve it before pausing again.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      durationMinutes: z.number().int().min(5).max(10080),
      reason: z.string().trim().max(500).optional(),
    }),
    response: z.object({ action: securityActionShape }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      await requireSecurityAccess(user.id, args.groupId);
      const existing = await activeSecurityAction(args.groupId, "pause_dms");
      if (existing) {
        throw new Error(
          `Já há uma pausa de DMs ativa neste grupo (até ${new Date(existing.until).toLocaleString("pt-BR")}). Resolva-a antes de pausar de novo.`,
        );
      }
      const now = Date.now();
      const until = now + args.durationMinutes * 60_000;
      const row = {
        id: `sec-${randomHex(8)}`,
        groupId: args.groupId,
        type: "pause_dms",
        until,
        reason: args.reason ?? "",
        createdBy: user.id,
        createdAt: now,
        resolved: 0,
        resolvedBy: null,
        resolvedNote: null,
        resolvedAt: null,
      };
      await db.insert(schema.securityActions).values(row);
      await logAudit(args.groupId, user.id, "security_pause_dms", null, args.reason ?? null, {
        until,
        durationMinutes: args.durationMinutes,
      });
      await postAutomodAlert(
        args.groupId,
        `⏸️ DMs entre membros que não são amigos pausadas por ${user.displayName} por ${args.durationMinutes} min (até ${new Date(until).toLocaleString("pt-BR")}).${args.reason ? ` Motivo: ${args.reason}` : ""}`,
      );
      return {
        action: {
          id: row.id,
          groupId: row.groupId,
          type: "pause_dms" as const,
          until: row.until,
          reason: row.reason,
          createdBy: row.createdBy,
          createdByName: user.displayName,
          createdAt: row.createdAt,
          resolved: false,
          resolvedBy: null,
          resolvedNote: null,
          resolvedAt: null,
          active: true,
        },
      };
    },
  }),

  resolveSecurityAction: defineAction({
    description: "Marks a security action (invite/DM pause) as resolved, with a required note. Requires Administrator, kick, ban or manageGroup.",
    request: z.object({
      token: z.string().min(1).max(200),
      actionId: z.string().min(1),
      note: z.string().trim().min(1, "A nota de resolução é obrigatória.").max(500),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      void ctx;
      const user = await requireUser(ctx, args.token);
      const row = (await db.select().from(schema.securityActions).where(eq(schema.securityActions.id, args.actionId)))[0];
      if (!row) throw new Error("Ação de segurança não encontrada.");
      await requireSecurityAccess(user.id, row.groupId);
      if (row.resolved === 1) throw new Error("Esta ação já foi marcada como resolvida.");
      await db
        .update(schema.securityActions)
        .set({ resolved: 1, resolvedBy: user.id, resolvedNote: args.note, resolvedAt: Date.now() })
        .where(eq(schema.securityActions.id, row.id));
      await logAudit(row.groupId, user.id, "security_resolve", null, args.note, { actionId: row.id, type: row.type });
      return { ok: true as const };
    },
  }),

  listSecurityActions: defineAction({
    description: "Lists a group's security actions (pauses), newest first, including resolved ones unless activeOnly is true. Requires Administrator, kick, ban or manageGroup.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      activeOnly: z.boolean().optional(),
    }),
    response: z.object({ actions: z.array(securityActionShape) }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      await requireSecurityAccess(user.id, args.groupId);
      const rows = await db
        .select()
        .from(schema.securityActions)
        .where(eq(schema.securityActions.groupId, args.groupId))
        .orderBy(desc(schema.securityActions.createdAt))
        .limit(50);
      const users = await db.select({ id: schema.users.id, displayName: schema.users.displayName }).from(schema.users);
      const nameById = new Map(users.map((u) => [u.id, u.displayName]));
      const now = Date.now();
      const mapped = rows.map((r) => ({
        id: r.id,
        groupId: r.groupId,
        type: r.type as "pause_invites" | "pause_dms",
        until: r.until,
        reason: r.reason,
        createdBy: r.createdBy,
        createdByName: nameById.get(r.createdBy) ?? r.createdBy,
        createdAt: r.createdAt,
        resolved: r.resolved === 1,
        resolvedBy: r.resolvedBy,
        resolvedNote: r.resolvedNote,
        resolvedAt: r.resolvedAt,
        active: r.resolved === 0 && r.until > now,
      }));
      return { actions: args.activeOnly ? mapped.filter((a) => a.active) : mapped };
    },
  }),

  // -----------------------------------------------------------------------
  // Lockout de comandos (1.0.16 — Pacote 3, art. 32): permissões por
  // comando de aplicativo como exceção às gerais. Gestão exige
  // Gerenciar Cargos (manageRoles) ou admin; o dono/admin nunca se
  // tranca (bypass na resolução + rejeição na gravação).
  // -----------------------------------------------------------------------

  listCommandOverrides: defineAction({
    description: "Lists the per-command permission overrides of a group (one command at a time). Requires the manageRoles role permission or admin.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1), commandId: z.string().min(1) }),
    response: z.object({ overrides: z.array(commandOverrideShape) }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      await requireCommandManage(user.id, args.groupId);
      const rows = await commandOverridesFor(args.groupId, args.commandId);
      const roles = await db.select().from(schema.roles).where(eq(schema.roles.groupId, args.groupId));
      const members = await db
        .select()
        .from(schema.members)
        .where(eq(schema.members.groupId, args.groupId));
      const roleName = new Map(roles.map((r) => [r.id, r.name]));
      const memberName = new Map(members.map((m) => [m.userId ?? "", m.name]));
      return {
        overrides: rows.map((r) => ({
          id: r.id,
          commandId: r.commandId,
          groupId: r.groupId,
          targetType: r.targetType as "role" | "member" | "everyone",
          targetId: r.targetId,
          targetName:
            r.targetType === "everyone" ? "@everyone" : r.targetType === "role" ? (roleName.get(r.targetId) ?? r.targetId) : (memberName.get(r.targetId) ?? r.targetId),
          allow: r.allow === 1,
          createdAt: r.createdAt,
        })),
      };
    },
  }),

  setCommandOverride: defineAction({
    description: "Sets a per-command permission override (allow or deny) for a role, a member or @everyone in a group. Anti-lockout: denying the owner or the app admin is rejected, and any deny that would lock out the actor themself is rejected — first explicitly allow your own role, then deny @everyone. Requires the manageRoles role permission or admin.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      commandId: z.string().min(1),
      targetType: z.enum(["role", "member", "everyone"]),
      targetId: z.string().min(1).max(100),
      allow: z.boolean(),
    }),
    response: z.object({ override: commandOverrideShape }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      await requireCommandManage(user.id, args.groupId);
      const command = (
        await db.select().from(schema.devAppCommands).where(eq(schema.devAppCommands.id, args.commandId))
      )[0];
      if (!command) throw new Error("Comando não encontrado.");
      const installed = (
        await db
          .select()
          .from(schema.botMemberships)
          .where(and(eq(schema.botMemberships.appId, command.appId), eq(schema.botMemberships.groupId, args.groupId)))
      )[0];
      if (!installed) throw new Error("O bot deste comando não está instalado neste grupo.");
      const targetId = args.targetType === "everyone" ? "@everyone" : args.targetId;
      let targetName = "@everyone";
      if (args.targetType === "role") {
        const role = (
          await db
            .select()
            .from(schema.roles)
            .where(and(eq(schema.roles.groupId, args.groupId), eq(schema.roles.id, args.targetId)))
        )[0];
        if (!role) throw new Error("Cargo não encontrado neste grupo.");
        targetName = role.name;
      } else if (args.targetType === "member") {
        const member = (
          await db
            .select()
            .from(schema.members)
            .where(and(eq(schema.members.groupId, args.groupId), eq(schema.members.userId, args.targetId)))
        )[0];
        if (!member) throw new Error("Membro não encontrado neste grupo.");
        targetName = member.name;
        // Anti-tranca (1): o dono do grupo e o admin do app nunca
        // podem ser impedidos de usar comandos.
        const ownerId = await groupCreatorId(args.groupId);
        if (!args.allow && (args.targetId === ownerId || (await isAppAdmin(args.targetId)))) {
          throw new Error("O dono do grupo e o admin do app nunca podem ser impedidos de usar comandos.");
        }
      }
      // Anti-tranca (2): negar sem um permitir explícito para o próprio
      // cargo trancaria quem está configurando — o Discord exige liberar
      // o próprio cargo antes de negar o @everyone.
      if (!args.allow) {
        const locked = await wouldLockOutActor(user.id, args.groupId, args.commandId, {
          targetType: args.targetType,
          targetId,
          allow: 0,
        });
        if (locked) {
          throw new Error(
            `Isso impediria você de usar /${command.name}. Libere explicitamente o seu cargo (ou você mesmo) antes de negar.`,
          );
        }
      }
      const now = Date.now();
      const existing = (
        await db
          .select()
          .from(schema.commandOverrides)
          .where(
            and(
              eq(schema.commandOverrides.commandId, args.commandId),
              eq(schema.commandOverrides.groupId, args.groupId),
              eq(schema.commandOverrides.targetType, args.targetType),
              eq(schema.commandOverrides.targetId, targetId),
            ),
          )
      )[0];
      if (existing) {
        await db.update(schema.commandOverrides).set({ allow: args.allow ? 1 : 0 }).where(eq(schema.commandOverrides.id, existing.id));
        await logAudit(args.groupId, user.id, "command_override", args.commandId, null, {
          commandName: command.name,
          targetType: args.targetType,
          targetId,
          allow: args.allow,
        });
        return {
          override: {
            id: existing.id,
            commandId: args.commandId,
            groupId: args.groupId,
            targetType: args.targetType,
            targetId,
            targetName,
            allow: args.allow,
            createdAt: existing.createdAt,
          },
        };
      }
      const row = {
        id: `cmdovr-${randomHex(8)}`,
        commandId: args.commandId,
        groupId: args.groupId,
        targetType: args.targetType,
        targetId,
        allow: args.allow ? 1 : 0,
        createdAt: now,
      };
      await db.insert(schema.commandOverrides).values(row);
      await logAudit(args.groupId, user.id, "command_override", args.commandId, null, {
        commandName: command.name,
        targetType: args.targetType,
        targetId,
        allow: args.allow,
      });
      return {
        override: {
          id: row.id,
          commandId: row.commandId,
          groupId: row.groupId,
          targetType: row.targetType as "role" | "member" | "everyone",
          targetId: row.targetId,
          targetName,
          allow: args.allow,
          createdAt: row.createdAt,
        },
      };
    },
  }),

  deleteCommandOverride: defineAction({
    description: "Removes a per-command permission override (the command falls back to the general permissions). Requires the manageRoles role permission or admin.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      commandId: z.string().min(1),
      targetType: z.enum(["role", "member", "everyone"]),
      targetId: z.string().min(1).max(100),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      void ctx;
      const user = await requireUser(ctx, args.token);
      await requireCommandManage(user.id, args.groupId);
      const targetId = args.targetType === "everyone" ? "@everyone" : args.targetId;
      const existing = (
        await db
          .select()
          .from(schema.commandOverrides)
          .where(
            and(
              eq(schema.commandOverrides.commandId, args.commandId),
              eq(schema.commandOverrides.groupId, args.groupId),
              eq(schema.commandOverrides.targetType, args.targetType),
              eq(schema.commandOverrides.targetId, targetId),
            ),
          )
      )[0];
      if (!existing) throw new Error("Permissão de comando não encontrada.");
      await db.delete(schema.commandOverrides).where(eq(schema.commandOverrides.id, existing.id));
      await logAudit(args.groupId, user.id, "command_override_delete", args.commandId, null, {
        targetType: args.targetType,
        targetId,
      });
      return { ok: true as const };
    },
  }),

  pruneMembers: defineAction({
    description: "Removes inactive members in bulk (Discord prune): members with no recorded activity in the last 7 or 30 days, optionally filtered by role. Without confirm it only returns the count and a preview (the client confirms with the count); with confirm true it removes them. Never the group owner, never anyone with the administrator permission, never bots. Requires the kick role permission. One audit-log line records the whole prune.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      days: z.union([z.literal(7), z.literal(30)]),
      roleIds: z.array(z.string().min(1)).max(50).optional(),
      confirm: z.boolean().optional(),
    }),
    response: z.object({
      count: z.number(),
      pruned: z.number(),
      preview: z.array(
        z.object({
          userId: z.string(),
          memberId: z.string(),
          name: z.string(),
          lastSeenAt: z.number().nullable(),
          joinedAt: z.number().nullable(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      await requirePermission(user.id, args.groupId, "kick", "remover membros inativos");
      const now = Date.now();
      const cutoff = now - args.days * 24 * 60 * 60 * 1000;
      const ownerId = await groupCreatorId(args.groupId);
      const memberRows = await db.select().from(schema.members).where(eq(schema.members.groupId, args.groupId));
      const roleFilter = args.roleIds && args.roleIds.length > 0 ? new Set(args.roleIds) : null;
      const candidates: { userId: string; memberId: string; name: string; lastSeenAt: number | null; joinedAt: number | null }[] = [];
      for (const m of memberRows) {
        if (!m.userId) continue; // bots e linhas sem dono nunca entram no prune
        if (ownerId !== null && m.userId === ownerId) continue;
        const lastSeen = m.lastSeenAt ?? null;
        // Sem atividade registrada (NULL) conta como inativo — a
        // migração 0027 preencheu os antigos com o instante dela, então
        // só membros sem nenhuma atividade desde a 1.0.16 caem aqui.
        if (lastSeen !== null && lastSeen >= cutoff) continue;
        if (roleFilter) {
          const ids = await roleIdsOfMember(args.groupId, m.id);
          if (!ids.some((id) => roleFilter.has(id))) continue;
        }
        // Segurança: quem tem Administrador nunca é podado em massa.
        if ((await memberPermissions(m.userId, args.groupId)).has("administrator")) continue;
        candidates.push({
          userId: m.userId,
          memberId: m.id,
          name: m.name,
          lastSeenAt: lastSeen,
          joinedAt: m.joinedAt ?? null,
        });
      }
      const preview = candidates.slice(0, 50);
      if (args.confirm !== true) {
        return { count: candidates.length, pruned: 0, preview };
      }
      for (const c of candidates) {
        await removeMemberFromGroup(c.userId, args.groupId);
      }
      await logAudit(args.groupId, user.id, "member_prune", null, null, {
        days: args.days,
        roleIds: args.roleIds ?? [],
        count: candidates.length,
        userIds: candidates.map((c) => c.userId),
      });
      return { count: candidates.length, pruned: candidates.length, preview };
    },
  }),

  listMembersAdmin: defineAction({
    description: "Moderation view of a group's members (Discord Members page): joined date, account creation date, invite used, roles, message count, rules acceptance and manual verification (P0-8) and signals (active timeout, reports received, new account). Search, sort and filters plus pagination. Owner/admin or anyone with manageGroup/manageRoles/kick/ban/timeout.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      query: z.string().trim().max(80).optional(),
      sortBy: z.enum(["joined", "accountCreated", "messages", "name"]).optional(),
      sortDir: z.enum(["asc", "desc"]).optional(),
      filter: z.enum(["all", "timedOut", "newAccount", "reported"]).optional(),
      limit: z.number().int().min(1).max(100).optional(),
      offset: z.number().int().min(0).optional(),
    }),
    response: z.object({
      members: z.array(
        z.object({
          memberId: z.string(),
          userId: z.string().nullable(),
          name: z.string(),
          joinedAt: z.number().nullable(),
          lastSeenAt: z.number().nullable(),
          accountCreatedAt: z.number().nullable(),
          inviteCode: z.string().nullable(),
          roleIds: z.array(z.string()),
          messageCount: z.number(),
          rulesAccepted: z.boolean(),
          verified: z.boolean(),
          timeoutUntil: z.number().nullable(),
          reportsCount: z.number(),
          signals: z.array(z.string()),
        }),
      ),
      total: z.number(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      await requireModerationAccess(user.id, args.groupId);
      const now = Date.now();
      const limit = args.limit ?? 50;
      const offset = args.offset ?? 0;
      const group = (await db.select().from(schema.groups).where(eq(schema.groups.id, args.groupId)))[0];
      if (!group) throw new Error("Grupo não encontrado.");
      const adminUserId = await appAdminUserId();
      const creatorId = group.createdBy ?? (await groupCreatorId(args.groupId));
      const roomIds = (await db.select({ id: schema.rooms.id }).from(schema.rooms).where(eq(schema.rooms.groupId, args.groupId))).map((r) => r.id);
      const memberRows = await db.select().from(schema.members).where(eq(schema.members.groupId, args.groupId));
      const users = await db.select().from(schema.users);
      const userById = new Map(users.map((u) => [u.id, u]));
      // Contagem de mensagens por autor nas salas do grupo.
      const msgCounts = new Map<string, number>();
      if (roomIds.length > 0) {
        const counts = await db
          .select({ authorId: schema.messages.authorId, n: sql<number>`count(*)` })
          .from(schema.messages)
          .where(inArray(schema.messages.roomId, roomIds))
          .groupBy(schema.messages.authorId);
        for (const c of counts) if (c.authorId) msgCounts.set(c.authorId, c.n);
      }
      // Denúncias abertas do grupo. server_reports não tem coluna de
      // alvo (ver P0-6 no plano): o sinal é heurístico — a denúncia
      // menciona o id ou o nome de exibição do membro nos detalhes.
      const reports = await db
        .select()
        .from(schema.serverReports)
        .where(and(eq(schema.serverReports.groupId, args.groupId), eq(schema.serverReports.status, "open")));
      const reportCountByUser = new Map<string, number>();
      for (const r of reports) {
        for (const m of memberRows) {
          if (!m.userId) continue;
          const u = userById.get(m.userId);
          if (r.details.includes(m.userId) || (u && r.details.includes(u.displayName))) {
            reportCountByUser.set(m.userId, (reportCountByUser.get(m.userId) ?? 0) + 1);
          }
        }
      }
      const roleRows = await db.select().from(schema.memberRoles).where(eq(schema.memberRoles.groupId, args.groupId));
      const rolesByMember = new Map<string, string[]>();
      for (const rr of roleRows) {
        const list = rolesByMember.get(rr.memberId) ?? [];
        list.push(rr.roleId);
        rolesByMember.set(rr.memberId, list);
      }
      const rows = memberRows
        // Admin do app invisível não aparece nem na visão de moderação
        // dos grupos que não criou (mesma regra do loadState).
        .filter((m) => !(adminUserId && m.userId === adminUserId && creatorId !== adminUserId))
        .map((m) => {
          const u = m.userId ? userById.get(m.userId) : undefined;
          const timeoutUntil = m.timeoutUntil !== null && m.timeoutUntil !== undefined && m.timeoutUntil > now ? m.timeoutUntil : null;
          const reportsCount = m.userId ? (reportCountByUser.get(m.userId) ?? 0) : 0;
          const isNewAccount = u ? u.createdAt > now - 7 * 24 * 60 * 60 * 1000 : false;
          const signals: string[] = [];
          if (timeoutUntil !== null) signals.push("timeout");
          if (reportsCount > 0) signals.push("reported");
          if (isNewAccount) signals.push("newAccount");
          return {
            memberId: m.id,
            userId: m.userId ?? null,
            name: m.name,
            joinedAt: m.joinedAt ?? null,
            lastSeenAt: m.lastSeenAt ?? null,
            accountCreatedAt: u ? u.createdAt : null,
            inviteCode: m.inviteCode ?? null,
            roleIds: rolesByMember.get(m.id) ?? [],
            messageCount: m.userId ? (msgCounts.get(m.userId) ?? 0) : 0,
            rulesAccepted: m.rulesAccepted === 1,
            verified: m.verified === 1,
            timeoutUntil,
            reportsCount,
            signals,
          };
        });
      const q = args.query?.toLowerCase() ?? "";
      const filtered = rows.filter((r) => {
        if (q) {
          const u = r.userId ? userById.get(r.userId) : undefined;
          const hay = `${r.name} ${u?.username ?? ""} ${u?.displayName ?? ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (args.filter === "timedOut" && r.timeoutUntil === null) return false;
        if (args.filter === "newAccount" && !r.signals.includes("newAccount")) return false;
        if (args.filter === "reported" && r.reportsCount === 0) return false;
        return true;
      });
      const sortBy = args.sortBy ?? "joined";
      const dir = args.sortDir ?? "desc";
      const key = (r: (typeof filtered)[number]): number | string => {
        if (sortBy === "accountCreated") return r.accountCreatedAt ?? 0;
        if (sortBy === "messages") return r.messageCount;
        if (sortBy === "name") return r.name.toLowerCase();
        return r.joinedAt ?? 0;
      };
      filtered.sort((a, b) => {
        const ka = key(a);
        const kb = key(b);
        const cmp = typeof ka === "string" ? ka.localeCompare(kb as string) : ka - (kb as number);
        return dir === "asc" ? cmp : -cmp;
      });
      return { members: filtered.slice(offset, offset + limit), total: filtered.length };
    },
  }),

  getPowersCatalog: defineAction({
    description: "Returns the full FinFo powers store catalog (xat powers validated on the official xat wiki, with combination rules and collection requirements) and its sources.",
    request: z.object({}),
    response: z.object({
      powers: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          price: z.number(),
          icon: z.string(),
          desc: z.string(),
          previewClass: z.string(),
          category: z.string(),
          limited: z.boolean(),
          requires: z.array(z.string()),
          combo: z.string(),
        }),
      ),
      sources: z.array(z.object({ label: z.string(), url: z.string() })),
    }),
    async handler() {
      return { powers: POWERS_CATALOG.map((m) => ({ ...m })), sources: POWER_SOURCES.map((x) => ({ ...x })) };
    },
  }),

  buyMagic: defineAction({
    description: "Buys a power from the FinFo store catalog with coins and equips it.",
    request: z.object({ magicId: z.string().min(1), token: z.string().max(200).optional() }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      assertCoinsAvailable();
      const magic = MAGICS_CATALOG.find((m) => m.id === args.magicId);
      if (!magic) throw new Error("Power não encontrado na loja.");
      const me = args.token ? await userForToken(ctx, args.token) : null;
      const owned = await effectiveOwnedMagics(me?.id ?? null);
      if (owned.has(magic.id)) throw new Error("Você já possui este Power.");
      const prof = await getProfileRow(ctx);
      if (!prof) throw new Error("Perfil não encontrado.");
      if (prof.coins < magic.price) throw new Error("Coins insuficientes!");
      await db.insert(schema.ownedMagics).values({ magicId: magic.id });
      await db
        .update(schema.profile)
        .set({ coins: prof.coins - magic.price, equippedMagic: magic.id })
        .where(eq(schema.profile.id, 1));
      return { state: await loadState(ctx, me?.id ?? null) };
    },
  }),

  buyBanner: defineAction({
    description: "Gets an animated banner from the FinFo store catalog for MY account (owned_banners). Since 1.0.14 all 85 banners are free for EVERY user (like the first-100 powers grant) — no Coins are charged and COINS_PAUSED never blocks it. Does not equip it — use setProfileBanner with \"banner:<id>\" to equip. Idempotent: getting a banner twice is not an error.",
    request: z.object({ bannerId: z.string().min(1).max(80), token: z.string().max(200).optional() }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      const fmtErr = validateBannerId(args.bannerId);
      if (fmtErr) throw new Error(fmtErr);
      const me = await requireUser(ctx, args.token);
      // 1.0.14: banners grátis para todos — sem bloqueio de
      // COINS_PAUSED e sem débito de Coins para ninguém (nem admin,
      // nem usuário comum). A posse é registrada como antes, para
      // ficar igual para todos os usuários.
      const already = (
        await db
          .select()
          .from(schema.ownedBanners)
          .where(
            and(eq(schema.ownedBanners.userId, me.id), eq(schema.ownedBanners.bannerId, args.bannerId)),
          )
      )[0];
      if (already) {
        // Pegar de novo o mesmo banner não dá erro (idempotente).
        return { state: await loadState(ctx, me.id) };
      }
      await db
        .insert(schema.ownedBanners)
        .values({ userId: me.id, bannerId: args.bannerId, boughtAt: Date.now() });
      return { state: await loadState(ctx, me.id) };
    },
  }),

  buyAllPowers: defineAction({
    description: "Buys every power in the FinFo store catalog that the user does not own yet, in one purchase, deducting the combined price in coins.",
    request: z.object({ token: z.string().max(200).optional() }),
    response: z.object({ state: stateResponse, boughtCount: z.number(), totalSpent: z.number() }),
    async handler(ctx, args) {
      assertCoinsAvailable();
      const meAll = args.token ? await userForToken(ctx, args.token) : null;
      const ownedSet = await effectiveOwnedMagics(meAll?.id ?? null);
      const missing = POWERS_CATALOG.filter((p) => !ownedSet.has(p.id));
      if (missing.length === 0) throw new Error("Você já possui todos os powers da loja.");
      const total = missing.reduce((sum, p) => sum + p.price, 0);
      const prof = await getProfileRow(ctx);
      if (!prof) throw new Error("Perfil não encontrado.");
      if (prof.coins < total) {
        throw new Error(
          `Coins insuficientes para comprar todos os powers: faltam ${missing.length} powers por ${total.toLocaleString("pt-BR")} Coins e seu saldo é ${prof.coins.toLocaleString("pt-BR")} Coins.`,
        );
      }
      // STANDALONE (bun:sqlite): o driver não tem db.batch — insere em
      // sequência. São poucos powers por compra; se falhar no meio, o
      // usuário tenta de novo e só faltam os restantes.
      for (const p of missing) {
        await db.insert(schema.ownedMagics).values({ magicId: p.id });
      }
      await db.update(schema.profile).set({ coins: prof.coins - total }).where(eq(schema.profile.id, 1));
      return { state: await loadState(ctx, meAll?.id ?? null), boughtCount: missing.length, totalSpent: total };
    },
  }),

  equipMagic: defineAction({
    description: "Equips an owned power so it styles the user's name in chat and member lists.",
    request: z.object({ magicId: z.string().min(1), token: z.string().max(200).optional() }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      const me = args.token ? await userForToken(ctx, args.token) : null;
      const owned = await effectiveOwnedMagics(me?.id ?? null);
      if (!owned.has(args.magicId)) throw new Error("Você não possui este Power.");
      await db.update(schema.profile).set({ equippedMagic: args.magicId }).where(eq(schema.profile.id, 1));
      return { state: await loadState(ctx, me?.id ?? null) };
    },
  }),

  updateNickStyle: defineAction({
    description: "Saves the user's xat-style nick combination (glow/namecolor/namegrad/namewave + hat codes), status text, pawn effect (Purple/Pink/Blueman/Gold/AllPowers/EveryPower) and avatar photo on the user's OWN account (users.nick_code / users.status_text / users.pawn_fx — per-user since migration 0035, never the global profile row), after validating every effect against the powers the user owns. Nameglow e Namecolor são gratuitos para todos desde a 1.0.19 (como os banners na 1.0.14) — só os demais efeitos do nick exigem o power. Avatar (foto, GIF animado ou avatar padrão) é gratuito para todos.",
    request: z.object({
      nickCode: z.string().trim().max(240),
      statusText: z.string().trim().max(110),
      pawnFx: z.enum(["none", "purple", "pink", "blueman", "gold", "allpowers", "everypower"]),
      avatarUrl: z.string().trim().max(450000),
      token: z.string().max(200).optional(),
    }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      await seedIfEmpty(ctx);
      const prof = await getProfileRow(ctx);
      if (!prof) throw new Error("Perfil não encontrado.");
      // O nick é POR USUÁRIO (migração 0035): sem conta não há onde
      // gravar — o caminho antigo sem token escrevia na linha global
      // profile (quem salvava por último vencia para todo mundo).
      const me = await requireUser(ctx, args.token);
      const owned = await effectiveOwnedMagics(me.id);
      // 1.0.19: Nameglow e Namecolor são gratuitos para TODOS (como os
      // banners na 1.0.14) — qualquer conta pode salvar brilho e cor do
      // nome no Estúdio de Nick, sem o grant dos 100 primeiros e sem
      // comprar os powers. Vale só para o nick: os demais efeitos
      // (Namegrad, Namewave, Nameflag, Ruby, cores de letra, hats,
      // Status e peões) continuam exigindo o power, e os códigos de
      // chat continuam valendo só para quem possui o power.
      const nickOwned = new Set(owned);
      nickOwned.add("nameglow");
      nickOwned.add("namecolor");
      const nameOf = (id: string) => POWERS_CATALOG.find((p) => p.id === id)?.name ?? id;
      if (args.nickCode) {
        const reqs = nickRequirements(args.nickCode);
        const missing = reqs.filter((r) => !requirementMet(r, nickOwned));
        if (missing.length > 0) {
          const labels = missing.map((r) =>
            r === "allpowers" ? "AllPowers (conjunto completo)" : r === "everypower" ? "EveryPower (conjunto completo)" : r === "superfx" ? "Superfx (coleção completa)" : nameOf(r),
          );
          throw new Error(`Para usar essa combinação no nick você precisa de: ${labels.join(", ")}. Compre na Loja de Powers.`);
        }
      }
      if (args.statusText && !owned.has("status")) {
        throw new Error("Para mostrar um status abaixo do seu nome você precisa do power Status. Compre na Loja de Powers.");
      }
      // Status com cores, sintaxe do xat: TEXTO#GLOW#COR (e #fx:NOME para o
      // Statusfx). O brilho exige Statusglow; a cor do texto exige
      // Statuscolor; um efeito animado exige Statusfx.
      if (args.statusText) {
        const statusParts = args.statusText.split("#");
        const fxMatch = /fx:([a-z-]+)/i.exec(args.statusText);
        if (fxMatch && !owned.has("statusfx")) {
          throw new Error("Status animado (efeito fx) precisa do power Statusfx. Compre na Loja de Powers ou remova o efeito.");
        }
        if (statusParts.length >= 2 && !owned.has("statusglow")) {
          throw new Error("Status com brilho precisa do power Statusglow. Compre na Loja de Powers ou remova a cor do brilho.");
        }
        if (statusParts.length >= 3 && !owned.has("statuscolor")) {
          throw new Error("Status com cor no texto precisa do power Statuscolor (que exige Status + Statusglow). Compre na Loja de Powers.");
        }
      }
      // Pawn effects (the "bonequinho"): each one is gated by its power or set.
      const PAWN_FX_REQS: Record<string, string> = {
        purple: "purple",
        pink: "pink",
        blueman: "blueman",
        gold: "goldpawn",
        allpowers: "allpowers",
        everypower: "everypower",
      };
      const pawnReq = PAWN_FX_REQS[args.pawnFx];
      if (pawnReq && !requirementMet(pawnReq, owned)) {
        const label =
          pawnReq === "allpowers"
            ? "o conjunto AllPowers completo"
            : pawnReq === "everypower"
              ? "o conjunto EveryPower completo"
              : `o power ${nameOf(pawnReq)}`;
        throw new Error(`Para usar esse efeito no seu peão você precisa de ${label}.`);
      }
      // Avatar: foto, GIF animado ou avatar padrão — tudo gratuito para
      // todos desde a 1.0.2 (a exigência do power Animate para GIF caiu).
      if (args.avatarUrl) {
        const err = validateAvatarUrl(args.avatarUrl);
        if (err) throw new Error(err);
      }
      // Cor/glow do nome, peão e status POR USUÁRIO (migração 0035):
      // gravam na linha users da conta — nunca mais na linha global
      // profile (quem salvava por último vencia para todo mundo). O
      // avatar mantém o dual-write (global + users), como setAvatar.
      await db
        .update(schema.users)
        .set({
          nickCode: args.nickCode || null,
          statusText: args.statusText || null,
          pawnFx: args.pawnFx === "none" ? null : args.pawnFx,
          avatarUrl: args.avatarUrl || null,
        })
        .where(eq(schema.users.id, me.id));
      await db
        .update(schema.profile)
        .set({ avatarUrl: args.avatarUrl || null })
        .where(eq(schema.profile.id, 1));
            return { state: await loadState(ctx, me.id) };
    },
  }),

  setAvatar: defineAction({
    description: "Troca só a foto de avatar do perfil, sem mexer no nick: foto, GIF animado ou um avatar padrão (\"default:<id>\"). GIF animado é gratuito para todos — não precisa do power Animate. Valor vazio limpa o avatar.",
    request: z.object({
      avatarUrl: z.string().trim().max(450000),
      token: z.string().max(200).optional(),
    }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
            await seedIfEmpty(ctx);
      const prof = await getProfileRow(ctx);
      if (!prof) throw new Error("Perfil não encontrado.");
      const err = validateAvatarUrl(args.avatarUrl);
      if (err) throw new Error(err);
      await db
        .update(schema.profile)
        .set({ avatarUrl: args.avatarUrl || null })
        .where(eq(schema.profile.id, 1));
      const me = args.token ? await userForToken(ctx, args.token) : null;
      // Avatar por conta (1.0.15, migração 0025): grava também em
      // users.avatar_url, para os outros usuários verem a foto.
      if (me) await db.update(schema.users).set({ avatarUrl: args.avatarUrl || null }).where(eq(schema.users.id, me.id));
            return { state: await loadState(ctx, me?.id ?? null) };
    },
  }),

  setProfileBanner: defineAction({
    description: "Sets MY profile banner (card background): an image (GIF included, data URL or http(s) link) or a store banner id (\"banner:<id>\"). A store banner can only be equipped if I own it (owned_banners). Empty clears it. Per-user since migration 0022 — the global profile row is no longer written.",
    request: z.object({
      bannerUrl: z.string().trim().max(450000),
      token: z.string().max(200).optional(),
    }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      await seedIfEmpty(ctx);
      const me = await requireUser(ctx, args.token);
      const err = validateBannerUrl(args.bannerUrl);
      if (err) throw new Error(err);
      // Banner do catálogo só equipa com posse (owned_banners) — desde
      // a 1.0.14 TODOS os banners do catálogo são de todos (posse
      // virtual, ver userOwnsBanner); URL direta / data URL continua
      // livre (é imagem do próprio usuário).
      if (args.bannerUrl.startsWith("banner:")) {
        const bannerId = args.bannerUrl.slice("banner:".length);
        if (!(await userOwnsBanner(me.id, bannerId))) throw new Error("Você ainda não possui este banner.");
      }
      await db
        .update(schema.users)
        .set({ bannerUrl: args.bannerUrl || null })
        .where(eq(schema.users.id, me.id));
      return { state: await loadState(ctx, me.id) };
    },
  }),

  setProfileAbout: defineAction({
    description: "Sets MY profile \"about me\" text (max 200 chars). Empty clears it. Per-user since migration 0022 (users.about).",
    request: z.object({
      about: z.string().trim().max(200),
      token: z.string().max(200).optional(),
    }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      await seedIfEmpty(ctx);
      const me = await requireUser(ctx, args.token);
      await db
        .update(schema.users)
        .set({ about: args.about || null })
        .where(eq(schema.users.id, me.id));
      return { state: await loadState(ctx, me.id) };
    },
  }),

  addCoins: defineAction({
    description: "Adds coins to the user's balance (the prototype's +1000 test top-up).",
    request: z.object({ amount: z.number().int().positive().max(100000) }),
    response: z.object({ coins: z.number() }),
    async handler(ctx, args) {
            const prof = await getProfileRow(ctx);
      if (!prof) throw new Error("Perfil não encontrado.");
      const coins = prof.coins + args.amount;
      await db.update(schema.profile).set({ coins }).where(eq(schema.profile.id, 1));
            return { coins };
    },
  }),

  toggleLifetime: defineAction({
    description: "Toggles the lifetime pass status; while off, owned magics stop styling the user's name outside supreme groups.",
    request: z.object({}),
    response: z.object({ lifetimeActive: z.boolean() }),
    async handler(ctx) {
            const prof = await getProfileRow(ctx);
      if (!prof) throw new Error("Perfil não encontrado.");
      const next = prof.lifetimeActive === 1 ? 0 : 1;
      await db.update(schema.profile).set({ lifetimeActive: next }).where(eq(schema.profile.id, 1));
            return { lifetimeActive: next === 1 };
    },
  }),

  setTheme: defineAction({
    description: "Sets the app visual theme (dark, graphite or nebula).",
    request: z.object({ theme: z.enum(["dark", "graphite", "nebula"]) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
            await db.update(schema.profile).set({ theme: args.theme }).where(eq(schema.profile.id, 1));
      return { ok: true as const };
    },
  }),

  listPv: defineAction({
    description: "Lists the private chat history with one member (prints, edits, replies and reactions included). With a session token, fromSelf is computed from the message author, so two accounts on the same server see the thread correctly.",
    request: z.object({ peerId: z.string().min(1), token: z.string().max(200).optional() }),
    response: z.object({ messages: z.array(pvMessageShape) }),
    async handler(ctx, args) {
      const me = args.token ? await userForToken(ctx, args.token) : null;
      const rows = await db
        .select()
        .from(schema.pvMessages)
        .where(eq(schema.pvMessages.peerId, args.peerId))
        .orderBy(asc(schema.pvMessages.id));
      const ids = rows.map((r) => r.id);
      const reactions = await reactionsFor("pv", ids, me?.id ?? null);
      const replyIds = rows.map((r) => r.replyTo).filter((n): n is number => n !== null);
      const replies = await pvReplyPreviews(args.peerId, replyIds, me?.id ?? null);
      return {
        messages: rows.map((r) => ({
          id: r.id,
          fromSelf: r.authorId ? r.authorId === me?.id : r.fromSelf === 1,
          text: r.text,
          image: r.image ?? null,
          authorId: r.authorId ?? null,
          edited: r.edited === 1,
          replyTo: r.replyTo ?? null,
          reply: r.replyTo ? (replies.get(r.replyTo) ?? null) : null,
          reactions: reactions.get(r.id) ?? [],
          usedPowers: parseUsedPowers(r.usedPowers),
          time: timeLabel(r.createdAt),
          createdAt: new Date(r.createdAt).toISOString(),
        })),
      };
    },
  }),

  sendPv: defineAction({
    description: "Sends a private message to a member and persists the thread; power codes in the text take effect only for powers the sender owns. Accepts text, a print, or both, plus an optional reply.",
    request: z.object({
      peerId: z.string().min(1),
      text: z.string().trim().max(2000).default(""),
      image: z.string().max(MAX_IMAGE_DATA_URL).nullable().optional(),
      replyTo: z.number().int().positive().optional(),
      token: z.string().max(200).optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const image = args.image ?? null;
      if (image !== null && !validChatImage(image)) {
        throw new Error("Imagem inválida: envie um print em PNG, JPEG, GIF ou WebP com no máximo 2 MB.");
      }
      if (!args.text && !image) throw new Error("Escreva uma mensagem ou anexe um print.");
      let replyTo: number | null = null;
      if (args.replyTo !== undefined) {
        const target = await db.select().from(schema.pvMessages).where(eq(schema.pvMessages.id, args.replyTo));
        const t = target[0];
        if (!t || t.peerId !== args.peerId) throw new Error("Mensagem respondida não encontrada nesta conversa.");
        replyTo = t.id;
      }
      const author = args.token ? await userForToken(ctx, args.token) : null;
      // Bloqueio: quem foi bloqueado não consegue mandar PV.
      if (author) {
        const recipientUserId = await userIdForPvPeer(args.peerId);
        if (recipientUserId) await requireNotBlockedBy(recipientUserId, author.id);
        // 1.0.16 (Pacote 3 — art. 30): DMs pausadas entre membros de um
        // grupo que não são amigos barram a criação do PV.
        if (recipientUserId && recipientUserId !== author.id && !(await areFriends(author.id, recipientUserId))) {
          const paused = await sharedPausedGroups(author.id, recipientUserId, "pause_dms");
          const first = paused[0];
          if (first) {
            throw new Error(
              `As mensagens diretas entre membros do grupo "${first.name}" estão pausadas até ${new Date(first.until).toLocaleString("pt-BR")}.`,
            );
          }
        }
        // 1.0.16 (P0-8 — Pacote 4): sem aceitar as regras de um grupo
        // compartilhado (ou verificação manual), o membro pendente não
        // manda DM a membros daquele grupo. Amizade não isenta.
        if (recipientUserId && recipientUserId !== author.id) {
          await requireRulesAcceptedForDm(author.id, recipientUserId);
        }
      }
      const ownedRows = await db.select().from(schema.ownedMagics);
      const usedPowers = resolveUsedPowers(args.text, new Set(ownedRows.map((o) => o.magicId)));
      await db.insert(schema.pvMessages).values({
        peerId: args.peerId,
        fromSelf: 1,
        text: args.text,
        image,
        authorId: author?.id ?? null,
        edited: 0,
        replyTo,
        usedPowers: JSON.stringify(usedPowers),
        createdAt: Date.now(),
      });
      // 1.0.16 (Pacote 3 — art. 30): rajada de DMs entre não-amigos —
      // o alerta vai para o canal de alerta dos grupos compartilhados
      // (com dedup pela janela) quando dispara.
      if (author) {
        const recipientUserId = await userIdForPvPeer(args.peerId);
        if (recipientUserId && recipientUserId !== author.id && !(await areFriends(author.id, recipientUserId))) {
          for (const gid of await sharedGroupIds(author.id, recipientUserId)) {
            await maybePostDmBurstAlert(gid);
          }
        }
      }
      return { ok: true as const };
    },
  }),

  deletePvMessage: defineAction({
    description: "Deletes a private message, author only (same rule as room chat).",
    request: z.object({ token: z.string().min(1).max(200), messageId: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const user = await userForToken(ctx, args.token);
      if (!user) throw new Error("Sessão expirada. Faça login de novo.");
      const rows = await db.select().from(schema.pvMessages).where(eq(schema.pvMessages.id, args.messageId));
      const msg = rows[0];
      if (!msg) throw new Error("Mensagem não encontrada.");
      if (msg.authorId === null || msg.authorId !== user.id) {
        throw new Error("Só quem escreveu a mensagem pode apagá-la.");
      }
      await db.delete(schema.pvMessages).where(eq(schema.pvMessages.id, args.messageId));
      return { ok: true as const };
    },
  }),

  editPvMessage: defineAction({
    description: "Edits the text of a private message, author only; an attached print is kept and the message is marked as edited.",
    request: z.object({
      token: z.string().min(1).max(200),
      messageId: z.number().int().positive(),
      text: z.string().trim().min(1, "Escreva o texto da mensagem.").max(2000),
    }),
    response: z.object({ message: pvMessageShape }),
    async handler(ctx, args): Promise<{ message: z.infer<typeof pvMessageShape> }> {
      const user = await userForToken(ctx, args.token);
      if (!user) throw new Error("Sessão expirada. Faça login de novo.");
      const rows = await db.select().from(schema.pvMessages).where(eq(schema.pvMessages.id, args.messageId));
      const msg = rows[0];
      if (!msg) throw new Error("Mensagem não encontrada.");
      if (msg.authorId === null || msg.authorId !== user.id) {
        throw new Error("Só quem escreveu a mensagem pode editá-la.");
      }
      const now = Date.now();
      await db
        .update(schema.pvMessages)
        .set({ text: args.text, edited: 1, createdAt: now })
        .where(eq(schema.pvMessages.id, args.messageId));
      const updated = await db.select().from(schema.pvMessages).where(eq(schema.pvMessages.id, args.messageId));
      const row = updated[0];
      if (!row) throw new Error("Mensagem não encontrada.");
      const reactions = await reactionsFor("pv", [row.id], user.id);
      const replies = row.replyTo ? await pvReplyPreviews(row.peerId, [row.replyTo], user.id) : new Map<number, ReplyPreview>();
      return {
        message: {
          id: row.id,
          fromSelf: true,
          text: row.text,
          image: row.image ?? null,
          authorId: row.authorId ?? null,
          edited: true,
          replyTo: row.replyTo ?? null,
          reply: row.replyTo ? (replies.get(row.replyTo) ?? null) : null,
          reactions: reactions.get(row.id) ?? [],
          usedPowers: parseUsedPowers(row.usedPowers),
          time: timeLabel(now),
          createdAt: new Date(now).toISOString(),
        },
      };
    },
  }),

  listPvThreads: defineAction({
    description: "Lists recent private conversations (one per peer): peer name, last message, last message id and time, newest first.",
    request: z.object({}),
    response: z.object({
      threads: z.array(
        z.object({ peerId: z.string(), peerName: z.string(), lastText: z.string(), lastId: z.number(), lastAt: z.string(), count: z.number() }),
      ),
    }),
    async handler(ctx) {
      void ctx;
      const [rows, memberRows, userRows] = await Promise.all([
        db.select().from(schema.pvMessages).orderBy(asc(schema.pvMessages.id)),
        db.select().from(schema.members),
        db.select().from(schema.users),
      ]);
      const nameById = new Map<string, string>();
      for (const m of memberRows) if (!nameById.has(m.id)) nameById.set(m.id, m.name);
      // Conversas com amigos usam o id da conta como peerId.
      for (const u of userRows) if (!nameById.has(u.id)) nameById.set(u.id, u.displayName);
      const byPeer = new Map<string, typeof rows>();
      for (const r of rows) {
        const list = byPeer.get(r.peerId) ?? [];
        list.push(r);
        byPeer.set(r.peerId, list);
      }
      const threads = [...byPeer.entries()].map(([peerId, list]) => {
        const last = list[list.length - 1];
        if (!last) {
          return { peerId, peerName: nameById.get(peerId) ?? peerId, lastText: "", lastId: 0, lastAt: new Date(0).toISOString(), count: 0 };
        }
        return {
          peerId,
          peerName: nameById.get(peerId) ?? peerId,
          lastText: last.text.slice(0, 120) || (last.image ? "📷 Print" : ""),
          lastId: last.id,
          lastAt: new Date(last.createdAt).toISOString(),
          count: list.length,
        };
      });
      threads.sort((a, b) => b.lastId - a.lastId);
      return { threads };
    },
  }),

  // -------------------------------------------------------------------------
  // Amigos (Task 10): pedidos, aceitar/recusar, remover, online
  // -------------------------------------------------------------------------
  sendFriendRequest: defineAction({
    description: "Sends a friend request by username. Rejects adding yourself, unknown users and duplicated requests.",
    request: z.object({ token: z.string().min(1).max(200), username: z.string().trim().min(1).max(20) }),
    response: z.object({ ok: z.literal(true), toDisplayName: z.string() }),
    async handler(ctx, args): Promise<{ ok: true; toDisplayName: string }> {
      const me = await userForToken(ctx, args.token);
      if (!me) throw new Error("Sessão expirada. Faça login de novo.");
      const target = (await db.select().from(schema.users)).find((u) => u.username === args.username.toLowerCase());
      if (!target) throw new Error("Usuário não encontrado. Confira o nome de usuário.");
      return createFriendRequest(me, target);
    },
  }),

  sendFriendRequestByUserId: defineAction({
    description: "Sends a friend request by account id — o botão \"Adicionar amigo\" do perfil e da lista de membros. Mesmas regras do envio por nome de usuário.",
    request: z.object({ token: z.string().min(1).max(200), userId: z.string().min(1).max(100) }),
    response: z.object({ ok: z.literal(true), toDisplayName: z.string() }),
    async handler(ctx, args): Promise<{ ok: true; toDisplayName: string }> {
      const me = await userForToken(ctx, args.token);
      if (!me) throw new Error("Sessão expirada. Faça login de novo.");
      const rows = await db.select().from(schema.users).where(eq(schema.users.id, args.userId));
      const target = rows[0];
      if (!target) throw new Error("Usuário não encontrado.");
      return createFriendRequest(me, target);
    },
  }),

  listFriends: defineAction({
    description: "Lists accepted friends with online status (active session) and whether they are in voice right now.",
    request: z.object({ token: z.string().min(1).max(200) }),
    response: z.object({
      friends: z.array(
        z.object({ userId: z.string(), displayName: z.string(), username: z.string(), online: z.boolean(), inVoice: z.boolean(), avatarUrl: z.string().nullable() }),
      ),
    }),
    async handler(ctx, args) {
      const me = await userForToken(ctx, args.token);
      if (!me) throw new Error("Sessão expirada. Faça login de novo.");
      const rows = await db.select().from(schema.friendships).where(
        or(
          and(eq(schema.friendships.requesterId, me.id), eq(schema.friendships.status, "accepted")),
          and(eq(schema.friendships.addresseeId, me.id), eq(schema.friendships.status, "accepted")),
        ),
      );
      const users = await db.select().from(schema.users);
      const byId = new Map(users.map((u) => [u.id, u]));
      const now = Date.now();
      const sessions = await db.select().from(schema.sessions);
      const onlineIds = new Set(sessions.filter((x) => x.expiresAt > now).map((x) => x.userId));
      const cutoff = now - VOICE_STALE_MS;
      const voiceRows = await db.select().from(schema.voiceParticipants);
      const inVoiceNames = new Set(
        voiceRows.filter((x) => x.lastSeen >= cutoff).map((x) => x.displayName),
      );
      const friends = rows
        .map((r) => byId.get(r.requesterId === me.id ? r.addresseeId : r.requesterId))
        .filter((u): u is typeof users[number] => Boolean(u))
        .map((u) => ({
          userId: u.id,
          displayName: u.displayName,
          username: u.username,
          online: onlineIds.has(u.id),
          inVoice: inVoiceNames.has(u.displayName),
          avatarUrl: u.avatarUrl ?? null,
        }));
      friends.sort((a, b) => Number(b.online) - Number(a.online) || a.displayName.localeCompare(b.displayName, "pt-BR"));
      return { friends };
    },
  }),

  listFriendRequests: defineAction({
    description: "Lists incoming and outgoing pending friend requests.",
    request: z.object({ token: z.string().min(1).max(200) }),
    response: z.object({
      incoming: z.array(z.object({ fromUserId: z.string(), fromDisplayName: z.string(), fromUsername: z.string(), createdAt: z.string() })),
      outgoing: z.array(z.object({ toUserId: z.string(), toDisplayName: z.string(), toUsername: z.string(), createdAt: z.string() })),
    }),
    async handler(ctx, args) {
      const me = await userForToken(ctx, args.token);
      if (!me) throw new Error("Sessão expirada. Faça login de novo.");
      const users = await db.select().from(schema.users);
      const byId = new Map(users.map((u) => [u.id, u]));
      const rows = await db.select().from(schema.friendships).where(eq(schema.friendships.status, "pending"));
      const incoming = rows
        .filter((r) => r.addresseeId === me.id)
        .map((r) => byId.get(r.requesterId))
        .filter((u): u is typeof users[number] => Boolean(u))
        .map((u) => ({ fromUserId: u.id, fromDisplayName: u.displayName, fromUsername: u.username, createdAt: "" }));
      const outgoing = rows
        .filter((r) => r.requesterId === me.id)
        .map((r) => byId.get(r.addresseeId))
        .filter((u): u is typeof users[number] => Boolean(u))
        .map((u) => ({ toUserId: u.id, toDisplayName: u.displayName, toUsername: u.username, createdAt: "" }));
      // createdAt real do pedido:
      const createdByPair = new Map(rows.map((r) => [`${r.requesterId}:${r.addresseeId}`, r.createdAt]));
      for (const x of incoming) {
        const when = createdByPair.get(`${x.fromUserId}:${me.id}`);
        x.createdAt = when ? new Date(when).toISOString() : "";
      }
      for (const x of outgoing) {
        const when = createdByPair.get(`${me.id}:${x.toUserId}`);
        x.createdAt = when ? new Date(when).toISOString() : "";
      }
      return { incoming, outgoing };
    },
  }),

  respondFriendRequest: defineAction({
    description: "Accepts or declines an incoming friend request.",
    request: z.object({ token: z.string().min(1).max(200), fromUserId: z.string().min(1), accept: z.boolean() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await userForToken(ctx, args.token);
      if (!me) throw new Error("Sessão expirada. Faça login de novo.");
      const rows = await db
        .select()
        .from(schema.friendships)
        .where(
          and(
            eq(schema.friendships.requesterId, args.fromUserId),
            eq(schema.friendships.addresseeId, me.id),
            eq(schema.friendships.status, "pending"),
          ),
        );
      if (!rows[0]) throw new Error("Pedido de amizade não encontrado.");
      if (args.accept) {
        await db
          .update(schema.friendships)
          .set({ status: "accepted" })
          .where(
            and(eq(schema.friendships.requesterId, args.fromUserId), eq(schema.friendships.addresseeId, me.id)),
          );
      } else {
        await db
          .delete(schema.friendships)
          .where(
            and(eq(schema.friendships.requesterId, args.fromUserId), eq(schema.friendships.addresseeId, me.id)),
          );
      }
      return { ok: true as const };
    },
  }),

  removeFriend: defineAction({
    description: "Removes an accepted friend.",
    request: z.object({ token: z.string().min(1).max(200), friendUserId: z.string().min(1) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await userForToken(ctx, args.token);
      if (!me) throw new Error("Sessão expirada. Faça login de novo.");
      await db.delete(schema.friendships).where(
        or(
          and(
            eq(schema.friendships.requesterId, me.id),
            eq(schema.friendships.addresseeId, args.friendUserId),
            eq(schema.friendships.status, "accepted"),
          ),
          and(
            eq(schema.friendships.requesterId, args.friendUserId),
            eq(schema.friendships.addresseeId, me.id),
            eq(schema.friendships.status, "accepted"),
          ),
        ),
      );
      return { ok: true as const };
    },
  }),

  // -------------------------------------------------------------------------
  // Real voice: presence + WebRTC signaling
  // -------------------------------------------------------------------------
  voiceJoin: defineAction({
    description: "Joins a room's voice call: registers this peer's presence and returns who else is in the call. Only group members can join a room's voice.",
    request: z.object({
      roomId: z.string().min(1),
      peerId: z.string().min(1).max(80),
      displayName: z.string().min(1).max(80),
      pawn: z.string().min(1).max(8),
      token: z.string().min(1).max(200),
    }),
    // signalCursor: maior sinal que já existia para este peer antes de ele
    // entrar. O cliente começa a ouvir depois dele, sem uma ida extra ao
    // servidor só para descartar o que era da sessão anterior.
    response: participantsResponse.extend({ signalCursor: z.number().optional() }),
    async handler(ctx, args) {
            const user = await requireUser(ctx, args.token);
      const { groupId } = await requireVoiceAccess(user.id, args.roomId);
      // 1.0.16 (P0-1): entrar na voz exige Ver canal + Conectar.
      // Chamadas 1:1 (call-...) não têm canal — o acesso é só pela
      // chamada.
      if (groupId !== null) {
        await requireChannelPermission(user.id, args.roomId, "viewChannel", "ver esta sala");
        await requireChannelPermission(user.id, args.roomId, "connect", "entrar na voz desta sala");
        // 1.0.16 (P0-4): castigo bloqueia entrar na voz.
        await requireNotTimedOut(user.id, groupId);
        // 1.0.16 (P0-9 — Pacote 4): o nível de verificação do grupo
        // trava a entrada na voz (admins/mods ignoram). O gate de
        // regras (P0-8) NÃO trava a voz: no Discord, a triagem trava
        // falar/reagir/DM — a voz é do nível de verificação.
        await requireVerificationLevel(user.id, groupId, "entrar na voz");
        await touchMemberSeen(user.id, groupId);
        // 1.0.16 (Pacote 9 — P1-3): limite de plateia do palco —
        // 10.000 só áudio (o limite fixo do FinFo sem boosts).
        // Oradores e moderadores não contam para o limite (entram
        // sempre); a plateia acima de 10.000 é barrada.
        const stageRoom = (await db.select().from(schema.rooms).where(eq(schema.rooms.id, args.roomId)))[0];
        if (stageRoom?.type === "stage" && !(await isStageSpeaker(user.id, args.roomId, groupId))) {
          const countRows = await db
            .select({ c: sql<number>`count(*)` })
            .from(schema.voiceParticipants)
            .where(
              and(
                eq(schema.voiceParticipants.roomId, args.roomId),
                gt(schema.voiceParticipants.lastSeen, Date.now() - VOICE_STALE_MS),
              ),
            );
          if (Number(countRows[0]?.c ?? 0) >= STAGE_AUDIO_LIMIT) {
            throw new Error("Este palco já tem 10.000 pessoas na plateia — limite do FinFo sem impulsos.");
          }
        }
      }
      const now = Date.now();
      // 1.0.7.1: o peerId pertence a quem já tem a linha — outro usuário
      // não pode roubar a identidade do peer nem herdar seus sinais.
      const existingRow = await ownVoicePeerRow(args.roomId, args.peerId);
      assertOwnPeer(existingRow, user.id);
      // Rejoin limpo: apagar os sinais antigos ANTES de inserir a
      // presença — na ordem inversa, uma oferta enviada na janela entre
      // o insert e o delete era apagada e o remetente achava que tinha
      // sido entregue (o watchdog do cliente mitigava, mas a race era
      // do servidor). Só sinais WebRTC são apagados: um sinal de
      // controle (move/disconnect) que chegou junto com o move precisa
      // sobreviver ao rejoin, senão o alvo nunca recebe a ordem.
      await db
        .delete(schema.voiceSignals)
        .where(
          and(
            eq(schema.voiceSignals.roomId, args.roomId),
            eq(schema.voiceSignals.toPeer, args.peerId),
            inArray(schema.voiceSignals.kind, ["offer", "answer", "ice"]),
          ),
        );
      const lastSignal = await db
        .select({ id: max(schema.voiceSignals.id) })
        .from(schema.voiceSignals)
        .where(and(eq(schema.voiceSignals.roomId, args.roomId), eq(schema.voiceSignals.toPeer, args.peerId)));
      await db
        .insert(schema.voiceParticipants)
        .values({ roomId: args.roomId, peerId: args.peerId, displayName: args.displayName, pawn: args.pawn, muted: 0, sharing: 0, video: 0, lastSeen: now, userId: user.id })
        .onConflictDoUpdate({
          target: [schema.voiceParticipants.roomId, schema.voiceParticipants.peerId],
          // Rejoin zera mudo/transmissão: a sessão anterior pode ter
          // crashado transmitindo e a flag fantasma ficava até o
          // primeiro heartbeat corrigir (até 4 s de selo errado).
          set: { displayName: args.displayName, pawn: args.pawn, lastSeen: now, userId: user.id, muted: 0, sharing: 0, video: 0 },
        });
      // Início da sessão de voz (1.0.16 — Pacote 5): se a sala não
      // tinha participante fresco antes deste join, ESTE join abre a
      // sessão (o cronômetro do Discord conta daqui). Com gente na
      // sala, o início registrado fica — o joiner não reinicia a
      // chamada dos outros.
      if (!voiceSessionStartedAt.has(args.roomId)) {
        const freshBefore = await db
          .select({ peerId: schema.voiceParticipants.peerId, lastSeen: schema.voiceParticipants.lastSeen })
          .from(schema.voiceParticipants)
          .where(eq(schema.voiceParticipants.roomId, args.roomId));
        const othersFresh = freshBefore.some((r) => r.peerId !== args.peerId && r.lastSeen >= now - VOICE_STALE_MS);
        if (!othersFresh) voiceSessionStartedAt.set(args.roomId, now);
      }
      markJoined(args.roomId, args.peerId);
      bumpPresence(args.roomId);
      const seq = presenceSeq(args.roomId);
      return {
        participants: await freshParticipants(ctx, args.roomId),
        present: true,
        startedAt: voiceSessionStartedAt.get(args.roomId) ?? null,
        presenceSeq: seq,
        signalCursor: lastSignal[0]?.id ?? 0,
      };
    },
  }),

  voiceHeartbeat: defineAction({
    description: "Keeps a voice peer's presence alive with its mute/share state and returns the room's current call participants. Only group members.",
    request: z.object({
      roomId: z.string().min(1),
      peerId: z.string().min(1).max(80),
      muted: z.boolean(),
      sharing: z.boolean(),
      // Câmera ligada (1.0.12): opcional para compat com clientes antigos.
      video: z.boolean().optional(),
      token: z.string().min(1).max(200),
    }),
    response: participantsResponse,
    async handler(ctx, args) {
            const user = await requireUser(ctx, args.token);
      await requireVoiceAccess(user.id, args.roomId);
      // 1.0.7.1: o heartbeat só vale para o próprio peer — sem isso
      // qualquer membro mantinha um fantasma de outro usuário vivo (ou
      // desligava os flags dele). Se a linha sumiu (expulso, chamada
      // encerrada, move), o cliente recebe present:false e sai da UI da
      // voz em vez de virar zumbi com o microfone aberto.
      const row = await ownVoicePeerRow(args.roomId, args.peerId);
      assertOwnPeer(row, user.id);
      if (row) {
        await db
          .update(schema.voiceParticipants)
          .set({ lastSeen: Date.now(), muted: args.muted ? 1 : 0, sharing: args.sharing ? 1 : 0, video: args.video ? 1 : 0, userId: user.id })
          .where(and(eq(schema.voiceParticipants.roomId, args.roomId), eq(schema.voiceParticipants.peerId, args.peerId)));
        const flags = [args.muted, args.sharing, args.video === true].map(Number);
        const changed = [row.muted, row.sharing, row.video].some((v, i) => v !== flags[i]);
        // Voltou depois de sumir da lista por falta de heartbeat.
        const returned = row.lastSeen < Date.now() - VOICE_STALE_MS;
        if (changed || returned) bumpPresence(args.roomId);
        // 1.0.16 (P1-10): estar na voz é atividade — alimenta o prune.
        const room = (await db.select().from(schema.rooms).where(eq(schema.rooms.id, args.roomId)))[0];
        if (room) await touchMemberSeen(user.id, room.groupId);
      }
      const seq = presenceSeq(args.roomId);
      return {
        participants: await freshParticipants(ctx, args.roomId),
        present: row !== null,
        startedAt: await freshVoiceSessionStart(args.roomId),
        presenceSeq: seq,
      };
    },
  }),

  voiceLeave: defineAction({
    description: "Leaves a room's voice call: removes the peer's presence and its pending signals. Only group members.",
    request: z.object({ roomId: z.string().min(1), peerId: z.string().min(1).max(80), token: z.string().min(1).max(200) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
            const user = await requireUser(ctx, args.token);
      await requireVoiceAccess(user.id, args.roomId);
      // 1.0.7.1: só o dono do peer pode tirá-lo da voz (antes qualquer
      // membro apagava a presença de outro com o peerId dele).
      const row = await ownVoicePeerRow(args.roomId, args.peerId);
      assertOwnPeer(row, user.id);
      await db
        .delete(schema.voiceParticipants)
        .where(and(eq(schema.voiceParticipants.roomId, args.roomId), eq(schema.voiceParticipants.peerId, args.peerId)));
      await db
        .delete(schema.voiceSignals)
        .where(and(eq(schema.voiceSignals.roomId, args.roomId), eq(schema.voiceSignals.fromPeer, args.peerId)));
      await db
        .delete(schema.voiceSignals)
        .where(and(eq(schema.voiceSignals.roomId, args.roomId), eq(schema.voiceSignals.toPeer, args.peerId)));
      clearJoined(args.roomId, args.peerId);
      bumpPresence(args.roomId);
      // Início da sessão de voz (1.0.16 — Pacote 5): se a sala
      // esvaziou, a sessão acabou — o próximo join abre outra.
      await freshVoiceSessionStart(args.roomId);
      // Membro temporário (1.0.9): sem cargo, sair da voz é sair do
      // grupo — expulso aqui; com cargo, fica. A faxina periódica cobre
      // o crash/aba fechada sem leave.
      const room = (await db.select().from(schema.rooms).where(eq(schema.rooms.id, args.roomId)))[0];
      if (room) {
        await expelTemporaryMember(user.id, room.groupId);
      }
      return { ok: true as const };
    },
  }),

  voiceParticipants: defineAction({
    description: "Lists who is currently in a room's voice call (presence fresher than 25 seconds). Only group members can see it.",
    request: z.object({ roomId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: participantsResponse,
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      // Leitura fantasma do admin do app (1.0.9): ver a voz sem estar
      // nela. Entrar na voz continua exigindo ser membro (voiceJoin).
      if (args.roomId.startsWith("call-")) {
        await requireVoiceAccess(user.id, args.roomId);
      } else {
        await requireRoomMemberOrGhost(user.id, args.roomId);
        // 1.0.16 (P0-1): ver quem está na voz exige Ver canal.
        await requireChannelPermission(user.id, args.roomId, "viewChannel", "ver quem está na voz desta sala");
      }
      // 1.0.7.1: present diz se quem chamou tem presença fresca nesta
      // sala (espectador não tem — e está tudo bem, ele só lista).
      const mine = await db
        .select()
        .from(schema.voiceParticipants)
        .where(and(eq(schema.voiceParticipants.roomId, args.roomId), eq(schema.voiceParticipants.userId, user.id)));
      const present = mine.some((r) => r.lastSeen >= Date.now() - VOICE_STALE_MS);
      return { participants: await freshParticipants(ctx, args.roomId), present, startedAt: await freshVoiceSessionStart(args.roomId) };
    },
  }),

  // Sessões de compartilhamento sem voz (1.0.12): transmitir tela ou
  // vídeo sem entrar na voz. O direito de publicar no SFU continua
  // amarrado a uma sessão explícita e verificada — a sessão é criada
  // pelo próprio usuário (user_id + peer_id gravados), só o dono pode
  // renová-la/encerrá-la, e /livekit/token só minta canPublish quando
  // há sessão fresca (last_seen < 25 s) com aquele room/peer/usuário.
  // Sem sessão (e sem presença na voz), o token sai só de assinatura.
  // Uma sessão por (sala, usuário): recriar substitui a anterior.
  startShareSession: defineAction({
    description: "Starts an explicit screen/video share session in a voice room without joining voice. Only group members; the session is owned by the caller (user + peer) and is what authorizes a publish token — never a generic canPublish.",
    request: z.object({
      roomId: z.string().min(1),
      peerId: z.string().min(1).max(80),
      kind: z.enum(["screen", "video"]),
      displayName: z.string().min(1).max(80),
      token: z.string().min(1).max(200),
    }),
    response: z.object({ sessionId: z.string(), sessions: z.array(z.object({ sessionId: z.string(), peerId: z.string(), displayName: z.string(), kind: z.string(), userId: z.string() })) }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const { groupId } = await requireVoiceAccess(user.id, args.roomId);
      // 1.0.16 (P0-1): transmitir tela/vídeo exige Ver canal + Vídeo.
      // Chamadas 1:1 não têm canal.
      if (groupId !== null) {
        await requireChannelPermission(user.id, args.roomId, "viewChannel", "ver esta sala");
        await requireChannelPermission(user.id, args.roomId, "video", "transmitir vídeo ou tela nesta sala");
        // 1.0.16 (P0-4): castigo bloqueia transmitir tela/vídeo.
        await requireNotTimedOut(user.id, groupId);
      }
      // O peerId não pode ser o de outro usuário na voz desta sala.
      const peerRow = await ownVoicePeerRow(args.roomId, args.peerId);
      assertOwnPeer(peerRow, user.id);
      const now = Date.now();
      const sessionId = `share-${now}-${Math.random().toString(36).slice(2, 8)}`;
      // Uma sessão por usuário/sala: a anterior (se houver) é substituída.
      await db.delete(schema.shareSessions).where(and(eq(schema.shareSessions.roomId, args.roomId), eq(schema.shareSessions.userId, user.id)));
      await db.insert(schema.shareSessions).values({
        id: sessionId, roomId: args.roomId, userId: user.id, peerId: args.peerId,
        kind: args.kind, displayName: args.displayName, createdAt: now, lastSeen: now,
      });
      return { sessionId, sessions: await freshShareSessions(args.roomId) };
    },
  }),

  shareHeartbeat: defineAction({
    description: "Keeps a share session alive (owner only). Returns whether the session is still active.",
    request: z.object({ sessionId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: z.object({ active: z.boolean() }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const rows = await db.select().from(schema.shareSessions).where(eq(schema.shareSessions.id, args.sessionId));
      const row = rows[0];
      if (!row || row.userId !== user.id) return { active: false };
      await db.update(schema.shareSessions).set({ lastSeen: Date.now() }).where(eq(schema.shareSessions.id, args.sessionId));
      return { active: true };
    },
  }),

  endShareSession: defineAction({
    description: "Ends a share session (owner only).",
    request: z.object({ sessionId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const user = await requireUser(ctx, args.token);
      const rows = await db.select().from(schema.shareSessions).where(eq(schema.shareSessions.id, args.sessionId));
      const row = rows[0];
      if (row && row.userId !== user.id) throw new Error("Só o dono da sessão pode encerrá-la.");
      await db.delete(schema.shareSessions).where(eq(schema.shareSessions.id, args.sessionId));
      return { ok: true as const };
    },
  }),

  roomShareSessions: defineAction({
    description: "Lists active (fresh) share sessions in a voice room, including sharers who are not in voice. Only group members.",
    request: z.object({ roomId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: z.object({ sessions: z.array(z.object({ sessionId: z.string(), peerId: z.string(), displayName: z.string(), kind: z.string(), userId: z.string() })) }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      await requireVoiceAccess(user.id, args.roomId);
      return { sessions: await freshShareSessions(args.roomId) };
    },
  }),

  signalSend: defineAction({
    description: "Stores one WebRTC signaling message (offer, answer or ICE candidate) for another peer in the same voice room. Only group members.",
    request: z.object({
      roomId: z.string().min(1),
      fromPeer: z.string().min(1).max(80),
      toPeer: z.string().min(1).max(80),
      kind: z.enum(["offer", "answer", "ice", "move", "disconnect", "call-end"]),
      payload: z.string().min(1).max(60000),
      token: z.string().min(1).max(200),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
            const user = await requireUser(ctx, args.token);
      const { groupId } = await requireVoiceAccess(user.id, args.roomId);
      // 1.0.16 (P0-1): sinalizar exige Conectar no canal (só quem pode
      // entrar na voz fala com os pares). Chamadas 1:1 não têm canal.
      if (groupId !== null) {
        await requireChannelPermission(user.id, args.roomId, "connect", "entrar na voz desta sala");
        // 1.0.16 (P0-4): castigado não estabelece voz (nem reentra com
        // sinal novo). Quem já estava na voz quando foi castigado
        // continua com os pares antigos até sair — o bloqueio vale para
        // novas conexões (limite documentado no TEST-REPORT).
        await requireNotTimedOut(user.id, groupId);
      }
      // 1.0.7.1: sinais de controle (move/disconnect/call-end) só podem
      // ser inseridos pelo próprio servidor (moveVoiceUser/endCall) — o
      // cliente confiava só no kind e qualquer membro forjava um
      // "disconnect" com fromPeer "server" e derrubava outro da voz.
      if (args.kind === "move" || args.kind === "disconnect" || args.kind === "call-end") {
        throw new Error("Sinais de controle só podem ser enviados pelo servidor.");
      }
      // 1.0.7.1: o fromPeer tem que ser um peer do próprio chamador (ou
      // um peer sem linha de presença, caso do espectador) — nunca o peer
      // de outro usuário.
      const fromRow = await ownVoicePeerRow(args.roomId, args.fromPeer);
      assertOwnPeer(fromRow, user.id);
      await db.insert(schema.voiceSignals).values({
        roomId: args.roomId,
        fromPeer: args.fromPeer,
        toPeer: args.toPeer,
        kind: args.kind,
        payload: args.payload,
        createdAt: Date.now(),
      });
      notifySignal(args.roomId, args.toPeer);
      return { ok: true as const };
    },
  }),

  signalPoll: defineAction({
    description: "Returns WebRTC signaling messages addressed to this peer in a voice room since the given signal id. With waitMs, holds the request until a signal arrives or the room's presence changes. Only group members.",
    request: z.object({
      roomId: z.string().min(1),
      peerId: z.string().min(1).max(80),
      sinceId: z.number().int().min(0),
      token: z.string().min(1).max(200),
      // Segura a resposta até haver novidade. Sem ele, responde na hora.
      waitMs: z.number().int().min(0).max(VOICE_WAIT_MAX_MS).optional(),
      // Versão da presença que o cliente já tem: se mudou, a lista nova
      // volta junto em "presence".
      presenceSeq: z.number().optional(),
    }),
    response: z.object({
      signals: z.array(
        z.object({ id: z.number(), fromPeer: z.string(), kind: z.string(), payload: z.string() }),
      ),
      presence: participantsResponse.optional(),
    }),
    async handler(ctx, args) {
      const signalsForMe = and(eq(schema.voiceSignals.roomId, args.roomId), eq(schema.voiceSignals.toPeer, args.peerId));
      // Refeita depois de cada espera: quem perdeu o acesso enquanto
      // esperava não recebe mais nada da sala.
      const authorize = async () => {
        const user = await requireUser(ctx, args.token);
        const { groupId } = await requireVoiceAccess(user.id, args.roomId);
        // 1.0.16 (P0-1): ler os sinais exige Ver canal. Chamadas 1:1 não
        // têm canal.
        if (groupId !== null) {
          await requireChannelPermission(user.id, args.roomId, "viewChannel", "ver quem está na voz desta sala");
        }
        // 1.0.7.1: só o dono do peer lê os sinais dele (o SDP carrega
        // ice-ufrag/ice-pwd). Espectador não tem linha de presença — passa
        // quando não há linha para o peerId.
        const row = await ownVoicePeerRow(args.roomId, args.peerId);
        assertOwnPeer(row, user.id);
        return row;
      };
      const read = () =>
        db
          .select()
          .from(schema.voiceSignals)
          .where(and(signalsForMe, gt(schema.voiceSignals.id, args.sinceId)))
          .orderBy(asc(schema.voiceSignals.id))
          .limit(100);
      const shape = (rows: Awaited<ReturnType<typeof read>>) =>
        rows.map((r) => ({ id: r.id, fromPeer: r.fromPeer, kind: r.kind, payload: r.payload }));

      let row = await authorize();
      if (args.waitMs === undefined) {
        const rows = await read();
        // 1.0.7.1: o sinal entregue é apagado — a tabela não cresce sem
        // fim e o poll não varre lixo antigo. O cursor do cliente
        // (sinceId) já avançou para o maior id visto.
        if (rows.length > 0) {
          await db.delete(schema.voiceSignals).where(inArray(schema.voiceSignals.id, rows.map((r) => r.id)));
        }
        return { signals: shape(rows) };
      }

      // Com espera, o sinal só é apagado quando o cliente confirma, pelo
      // cursor da consulta seguinte: se a conexão cair com a resposta no
      // caminho, ele vem de novo.
      await db.delete(schema.voiceSignals).where(and(signalsForMe, lte(schema.voiceSignals.id, args.sinceId)));
      const waiter = openPeerWaiter(args.roomId, args.peerId);
      const deadline = Date.now() + args.waitMs;
      try {
        for (;;) {
          const seq = presenceSeq(args.roomId);
          const presenceChanged = args.presenceSeq !== undefined && args.presenceSeq !== seq;
          const rows = await read();
          if (rows.length > 0 || presenceChanged) {
            if (!presenceChanged) return { signals: shape(rows) };
            return {
              signals: shape(rows),
              presence: {
                participants: await freshParticipants(ctx, args.roomId),
                present: row !== null,
                startedAt: await freshVoiceSessionStart(args.roomId),
                presenceSeq: seq,
              },
            };
          }
          const from = Date.now();
          const why = await waiter.wait(deadline - from);
          addWaited(args, Date.now() - from);
          if (why !== "news") return { signals: [] };
          row = await authorize();
        }
      } finally {
        waiter.close();
      }
    },
  }),

  signalSendBatch: defineAction({
    description: "Stores several WebRTC signaling messages at once (offers, answers and ICE candidates), possibly for different peers in the same voice room. Same rules as signalSend.",
    request: z.object({
      roomId: z.string().min(1),
      fromPeer: z.string().min(1).max(80),
      signals: z
        .array(
          z.object({
            toPeer: z.string().min(1).max(80),
            kind: z.enum(["offer", "answer", "ice"]),
            payload: z.string().min(1).max(60000),
          }),
        )
        .min(1)
        .max(100),
      token: z.string().min(1).max(200),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const user = await requireUser(ctx, args.token);
      const { groupId } = await requireVoiceAccess(user.id, args.roomId);
      if (groupId !== null) {
        await requireChannelPermission(user.id, args.roomId, "connect", "entrar na voz desta sala");
        await requireNotTimedOut(user.id, groupId);
      }
      assertOwnPeer(await ownVoicePeerRow(args.roomId, args.fromPeer), user.id);
      const createdAt = Date.now();
      await db.insert(schema.voiceSignals).values(
        args.signals.map((s) => ({ roomId: args.roomId, fromPeer: args.fromPeer, toPeer: s.toPeer, kind: s.kind, payload: s.payload, createdAt })),
      );
      for (const to of new Set(args.signals.map((s) => s.toPeer))) notifySignal(args.roomId, to);
      return { ok: true as const };
    },
  }),

  voiceActivity: defineAction({
    description: "Holds the request until someone joins, leaves or changes state in any voice room of the group, so the channel list updates right away. Only group members.",
    request: z.object({
      groupId: z.string().min(1),
      seq: z.number().optional(),
      waitMs: z.number().int().min(0).max(VOICE_WAIT_MAX_MS),
      token: z.string().min(1).max(200),
    }),
    response: z.object({ seq: z.number() }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      await requireGroupMember(user.id, args.groupId);
      const roomIds = (
        await db.select({ id: schema.rooms.id }).from(schema.rooms).where(eq(schema.rooms.groupId, args.groupId))
      ).map((r) => r.id);
      const waiter = openRoomsWaiter(roomIds);
      const deadline = Date.now() + args.waitMs;
      const latest = () => roomIds.reduce((acc, id) => Math.max(acc, presenceSeq(id)), 0);
      try {
        while (args.seq === latest()) {
          const from = Date.now();
          const why = await waiter.wait(deadline - from);
          addWaited(args, Date.now() - from);
          if (why !== "news") break;
        }
        return { seq: latest() };
      } finally {
        waiter.close();
      }
    },
  }),

  getIceServers: defineAction({
    description: "Returns the ICE servers for P2P voice: public STUN always, plus the LiveKit VPS TURN relay (short-lived credentials minted server-side) when LiveKit is configured. Any logged-in user; the TURN secret never leaves the server.",
    request: z.object({ token: z.string().min(1).max(200) }),
    response: z.object({
      iceServers: z.array(
        z.object({
          urls: z.array(z.string()),
          username: z.string().optional(),
          credential: z.string().optional(),
        }),
      ),
      turnConfigured: z.boolean(),
      // Expiração unix (s) da credencial TURN; null sem TURN.
      expiresAt: z.number().nullable(),
    }),
    async handler(ctx, args) {
      await requireUser(ctx, args.token);
      return getIceServers();
    },
  }),

  // -------------------------------------------------------------------------
  // Plataforma de Desenvolvedores (Fase 1): aplicações, segredos e bots.
  // Segredos e tokens de bot são mostrados em claro UMA vez, no retorno da
  // ação que os cria/regenera — o banco guarda só o hash SHA-256.
  // -------------------------------------------------------------------------
  createDevApp: defineAction({
    description: "Registers a developer application: generates a public client_id (finfo_...) and a client secret shown in plain text only once here. The secret is stored only as a hash.",
    request: z.object({
      name: z.string().trim().min(1).max(80),
      description: z.string().trim().max(500).optional(),
      iconUrl: z.string().trim().max(500).optional(),
      token: z.string().min(1).max(200),
    }),
    response: z.object({
      app: devAppShape,
      clientSecret: z.string(),
    }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      const now = Date.now();
      const appId = `app-${now}-${randomHex(4)}`;
      const clientId = `finfo_${randomHex(12)}`;
      const clientSecret = randomHex(32);
      const app = {
        id: appId,
        ownerUserId: user.id,
        name: args.name,
        description: args.description ?? "",
        iconUrl: args.iconUrl ?? null,
        clientId,
        clientSecretHash: await sha256Hex(clientSecret),
        redirectUris: "[]",
        isPublic: 0,
        createdAt: now,
      };
      await db.insert(schema.devApps).values(app);
      return { app: publicDevApp(app), clientSecret };
    },
  }),

  listDevApps: defineAction({
    description: "Lists the calling user's developer applications (public fields only — never secret hashes).",
    request: z.object({ token: z.string().min(1).max(200) }),
    response: z.object({ apps: z.array(devAppShape) }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      const rows = await db
        .select()
        .from(schema.devApps)
        .where(eq(schema.devApps.ownerUserId, user.id))
        .orderBy(desc(schema.devApps.createdAt));
      return { apps: rows.map(publicDevApp) };
    },
  }),

  getDevApp: defineAction({
    description: "Returns one developer application (owner only).",
    request: z.object({ appId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: z.object({ app: devAppShape }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      const app = await requireOwnedDevApp(user.id, args.appId);
      return { app: publicDevApp(app) };
    },
  }),

  updateDevApp: defineAction({
    description: "Updates a developer application's name, description, icon or redirect URIs (owner only). Redirect URIs must be https URLs or http://localhost URLs, at most 10.",
    request: z.object({
      appId: z.string().min(1),
      name: z.string().trim().min(1).max(80).optional(),
      description: z.string().trim().max(500).optional(),
      iconUrl: z.string().trim().max(500).nullable().optional(),
      redirectUris: z.array(z.string().max(500)).max(10).optional(),
      token: z.string().min(1).max(200),
    }),
    response: z.object({ app: devAppShape }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      const app = await requireOwnedDevApp(user.id, args.appId);
      const patch: Partial<typeof app> = {};
      if (args.name !== undefined) patch.name = args.name;
      if (args.description !== undefined) patch.description = args.description;
      if (args.iconUrl !== undefined) patch.iconUrl = args.iconUrl;
      if (args.redirectUris !== undefined) {
        for (const uri of args.redirectUris) {
          if (!validRedirectUri(uri)) {
            throw new Error(`Redirect URI inválido: ${uri}. Use https://... ou http://localhost...`);
          }
        }
        patch.redirectUris = JSON.stringify([...new Set(args.redirectUris)]);
      }
      if (Object.keys(patch).length > 0) {
        await db.update(schema.devApps).set(patch).where(eq(schema.devApps.id, app.id));
      }
      const updated = await db.select().from(schema.devApps).where(eq(schema.devApps.id, app.id));
      return { app: publicDevApp(updated[0] ?? app) };
    },
  }),

  regenerateDevAppSecret: defineAction({
    description: "Generates a new client secret for an application (owner only). The new secret is shown in plain text only once here; the old one stops working immediately.",
    request: z.object({ appId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: z.object({ clientSecret: z.string() }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      const app = await requireOwnedDevApp(user.id, args.appId);
      const clientSecret = randomHex(32);
      await db
        .update(schema.devApps)
        .set({ clientSecretHash: await sha256Hex(clientSecret) })
        .where(eq(schema.devApps.id, app.id));
      return { clientSecret };
    },
  }),

  deleteDevApp: defineAction({
    description: "Deletes a developer application and everything attached to it: authorization codes, tokens, bot memberships and the bot member rows in groups (owner only).",
    request: z.object({ appId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      void ctx;
      const user = await requireUser(ctx, args.token);
      const app = await requireOwnedDevApp(user.id, args.appId);
      const memberships = await db.select().from(schema.botMemberships).where(eq(schema.botMemberships.appId, app.id));
      await deleteDevAppEverywhere(app.id);
      // Gateway (Fase 3): os grupos perdem o bot (e as conexões do bot
      // deixam de vê-los).
      await syncIdentityGroups({ kind: "bot", appId: app.id, username: app.name, displayName: app.name, bot: true });
      for (const m of memberships) {
        broadcastToGroup(m.groupId, "GROUP_MEMBER_REMOVE", { group_id: m.groupId, user_id: null, member_id: botMemberId(app.id) });
      }
      return { ok: true as const };
    },
  }),

  rotateBotToken: defineAction({
    description: "Creates or rotates the application's bot token (owner only). The token is shown in plain text only once here; the previous bot token stops working. Bot tokens are long-lived (10 years) and authenticate as the bot, not as a user.",
    request: z.object({ appId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: z.object({ botToken: z.string() }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      const app = await requireOwnedDevApp(user.id, args.appId);
      const botToken = randomHex(32);
      const now = Date.now();
      // Um bot tem um único token ativo por vez: apaga o anterior.
      await db
        .delete(schema.oauthTokens)
        .where(and(eq(schema.oauthTokens.appId, app.id), eq(schema.oauthTokens.kind, "bot")));
      await db.insert(schema.oauthTokens).values({
        tokenHash: await sha256Hex(botToken),
        appId: app.id,
        userId: null,
        scopes: "bot",
        kind: "bot",
        refreshHash: null,
        expiresAt: now + BOT_TOKEN_TTL_MS,
        createdAt: now,
      });
      return { botToken };
    },
  }),

  listBotGroups: defineAction({
    description: "Lists the groups a bot is installed in (owner only).",
    request: z.object({ appId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: z.object({
      groups: z.array(z.object({ id: z.string(), name: z.string(), icon: z.string() })),
    }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      const app = await requireOwnedDevApp(user.id, args.appId);
      const memberships = await db
        .select()
        .from(schema.botMemberships)
        .where(eq(schema.botMemberships.appId, app.id));
      const groupIds = memberships.map((m) => m.groupId);
      if (groupIds.length === 0) return { groups: [] };
      const groups = await db.select().from(schema.groups).where(inArray(schema.groups.id, groupIds));
      return {
        groups: groups.map((g) => ({ id: g.id, name: g.name, icon: g.icon })),
      };
    },
  }),

  // -----------------------------------------------------------------------
  // Comandos de aplicação — slash commands (Fase 3)
  // -----------------------------------------------------------------------

  registerDevAppCommand: defineAction({
    description: "Registers a slash command for an application (owner only). Same name twice updates the command (upsert by app + name): the name must be lowercase, 1–32 chars (a-z, 0-9, _ or -), the description 1–100 chars, at most 25 options of types 3=STRING, 4=INTEGER, 5=BOOLEAN, 6=USER or 7=CHANNEL.",
    request: z.object({
      appId: z.string().min(1),
      name: z.string().min(1).max(32),
      description: z.string().min(1).max(100),
      options: z.array(z.unknown()).optional(),
      token: z.string().min(1).max(200),
    }),
    response: z.object({ command: devCommandShape }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      const app = await requireOwnedDevApp(user.id, args.appId);
      if (!COMMAND_NAME_RE.test(args.name)) {
        throw new Error("Nome de comando inválido: use 1–32 caracteres minúsculos (a-z, 0-9, _ ou -).");
      }
      // O limite de 25 opções é validado aqui (não no zod), para a
      // mensagem de erro dizer o limite em português.
      const options = parseDevCommandOptions(args.options);
      const now = Date.now();
      const existing = (
        await db
          .select()
          .from(schema.devAppCommands)
          .where(and(eq(schema.devAppCommands.appId, app.id), eq(schema.devAppCommands.name, args.name)))
      )[0];
      if (existing) {
        await db
          .update(schema.devAppCommands)
          .set({ description: args.description, options: JSON.stringify(options) })
          .where(eq(schema.devAppCommands.id, existing.id));
        const updated = (await db.select().from(schema.devAppCommands).where(eq(schema.devAppCommands.id, existing.id)))[0];
        return { command: publicDevCommand(updated ?? existing) };
      }
      const id = `cmd-${randomHex(8)}`;
      await db.insert(schema.devAppCommands).values({
        id,
        appId: app.id,
        name: args.name,
        description: args.description,
        options: JSON.stringify(options),
        createdAt: now,
      });
      return { command: { id, appId: app.id, name: args.name, description: args.description, options } };
    },
  }),

  listDevAppCommands: defineAction({
    description: "Lists an application's slash commands (owner only).",
    request: z.object({ appId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: z.object({ commands: z.array(devCommandShape) }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      const app = await requireOwnedDevApp(user.id, args.appId);
      const rows = await db
        .select()
        .from(schema.devAppCommands)
        .where(eq(schema.devAppCommands.appId, app.id))
        .orderBy(asc(schema.devAppCommands.createdAt));
      return { commands: rows.map(publicDevCommand) };
    },
  }),

  deleteDevAppCommand: defineAction({
    description: "Deletes one of an application's slash commands (owner only).",
    request: z.object({ appId: z.string().min(1), commandId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      void ctx;
      const user = await requireUser(ctx, args.token);
      const app = await requireOwnedDevApp(user.id, args.appId);
      const existing = (
        await db
          .select()
          .from(schema.devAppCommands)
          .where(and(eq(schema.devAppCommands.appId, app.id), eq(schema.devAppCommands.id, args.commandId)))
      )[0];
      if (!existing) throw new Error("Comando não encontrado.");
      await db.delete(schema.devAppCommands).where(eq(schema.devAppCommands.id, existing.id));
      return { ok: true as const };
    },
  }),

  listGroupCommands: defineAction({
    description: "Lists the slash commands of the bots installed in a group, for the client's '/' picker (group members only).",
    request: z.object({ groupId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: z.object({
      commands: z.array(
        z.object({
          id: z.string(),
          appId: z.string(),
          appName: z.string(),
          name: z.string(),
          description: z.string(),
          options: z.array(devCommandOptionShape),
          // 1.0.16 (Pacote 3 — art. 32): se quem pede pode usar o
          // comando neste grupo (overrides; dono/admin sempre true).
          allowed: z.boolean(),
        }),
      ),
    }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      await requireGroupMember(user.id, args.groupId);
      const memberships = await db
        .select()
        .from(schema.botMemberships)
        .where(eq(schema.botMemberships.groupId, args.groupId));
      if (memberships.length === 0) return { commands: [] };
      const appIds = memberships.map((m) => m.appId);
      const [commands, apps] = await Promise.all([
        db.select().from(schema.devAppCommands).where(inArray(schema.devAppCommands.appId, appIds)).orderBy(asc(schema.devAppCommands.createdAt)),
        db.select().from(schema.devApps).where(inArray(schema.devApps.id, appIds)),
      ]);
      const names = new Map(apps.map((a) => [a.id, a.name]));
      // 1.0.16 (Pacote 3 — art. 32): `allowed` diz se quem pede pode
      // usar o comando neste grupo (overrides; dono/admin sempre true)
      // — o seletor "/" do cliente esconde o que está negado.
      const allowedById = new Map<string, boolean>();
      for (const c of commands) {
        allowedById.set(c.id, await resolveCommandAllowed(user.id, args.groupId, c.id));
      }
      return {
        commands: commands.map((c) => ({
          ...publicDevCommand(c),
          appName: names.get(c.appId) ?? c.appId,
          allowed: allowedById.get(c.id) ?? true,
        })),
      };
    },
  }),

  runAppCommand: defineAction({
    description: "Runs a slash command in a room: creates an interaction (15 min) and delivers INTERACTION_CREATE to the bot over the gateway. The bot answers via POST /api/v1/interactions/:id/callback; the reply is what the user sees — the invocation itself posts nothing to chat. Fails with a clear error when the bot is not connected to the gateway.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      roomId: z.string().min(1),
      commandName: z.string().min(1).max(32),
      options: z.record(z.string(), z.unknown()).optional(),
    }),
    response: z.object({
      interaction: z.object({
        id: z.string(),
        appId: z.string(),
        commandName: z.string(),
        expiresAt: z.string(),
      }),
    }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      const { groupId } = await requireRoomMember(user.id, args.roomId);
      if (groupId !== args.groupId) throw new Error("A sala não pertence a este grupo.");
      const memberships = await db
        .select()
        .from(schema.botMemberships)
        .where(eq(schema.botMemberships.groupId, args.groupId));
      if (memberships.length === 0) throw new Error("Nenhum bot instalado neste grupo.");
      const appIds = memberships.map((m) => m.appId);
      const candidates = await db
        .select()
        .from(schema.devAppCommands)
        .where(and(inArray(schema.devAppCommands.appId, appIds), eq(schema.devAppCommands.name, args.commandName)))
        .orderBy(asc(schema.devAppCommands.createdAt));
      const command = candidates[0];
      if (!command) throw new Error(`Comando /${args.commandName} não encontrado neste grupo.`);
      // 1.0.16 (Pacote 3 — art. 32): permissão por comando — o dono, o
      // admin do grupo e o admin do app nunca se trancam; os demais
      // seguem os overrides (membro > cargo > @everyone).
      if (!(await resolveCommandAllowed(user.id, args.groupId, command.id))) {
        throw new Error(`Você não tem permissão para usar /${command.name} neste grupo.`);
      }
      // Sem conexão viva do bot, não há para quem entregar a interação:
      // falha agora, em vez de criar uma interação órfã.
      if (!isAppConnected(command.appId)) {
        throw new Error("O bot não está conectado ao gateway.");
      }
      const declared = parseStoredCommandOptions(command.options);
      const given = args.options ?? {};
      const validated: Record<string, unknown> = {};
      const resolved: { users: Record<string, { id: string; name: string }>; channels: Record<string, { id: string; name: string }> } = {
        users: {},
        channels: {},
      };
      for (const opt of declared) {
        const value = given[opt.name];
        if (value === undefined) {
          if (opt.required) throw new Error(`A opção ${opt.name} é obrigatória.`);
          continue;
        }
        if (opt.type === 3) {
          if (typeof value !== "string") throw new Error(`A opção ${opt.name} precisa ser um texto.`);
          validated[opt.name] = value;
        } else if (opt.type === 4) {
          if (typeof value !== "number" || !Number.isInteger(value)) throw new Error(`A opção ${opt.name} precisa ser um número inteiro.`);
          validated[opt.name] = value;
        } else if (opt.type === 5) {
          if (typeof value !== "boolean") throw new Error(`A opção ${opt.name} precisa ser verdadeiro ou falso.`);
          validated[opt.name] = value;
        } else if (opt.type === 6) {
          if (typeof value !== "string") throw new Error(`A opção ${opt.name} precisa ser o id de um usuário.`);
          validated[opt.name] = value;
          const hit = (
            await db
              .select()
              .from(schema.members)
              .where(
                and(
                  eq(schema.members.groupId, args.groupId),
                  or(eq(schema.members.id, value), eq(schema.members.userId, value)),
                ),
              )
          )[0];
          if (hit) resolved.users[value] = { id: hit.id, name: hit.name };
        } else if (opt.type === 7) {
          if (typeof value !== "string") throw new Error(`A opção ${opt.name} precisa ser o id de uma sala.`);
          validated[opt.name] = value;
          const hit = (
            await db
              .select()
              .from(schema.rooms)
              .where(and(eq(schema.rooms.groupId, args.groupId), eq(schema.rooms.id, value)))
          )[0];
          if (hit) resolved.channels[value] = { id: hit.id, name: hit.name };
        }
      }
      for (const key of Object.keys(given)) {
        if (!declared.some((d) => d.name === key)) throw new Error(`Opção desconhecida: ${key}.`);
      }
      const now = Date.now();
      const interactionId = `int-${randomHex(12)}`;
      const interactionToken = randomHex(32);
      await db.insert(schema.devInteractions).values({
        id: interactionId,
        tokenHash: await sha256Hex(interactionToken),
        appId: command.appId,
        groupId: args.groupId,
        roomId: args.roomId,
        userId: user.id,
        commandName: command.name,
        options: JSON.stringify(validated),
        status: "pending",
        createdAt: now,
        expiresAt: now + INTERACTION_TTL_MS,
      });
      broadcastToApp(command.appId, "INTERACTION_CREATE", {
        id: interactionId,
        application_id: command.appId,
        type: 2,
        data: { id: command.id, name: command.name, options: validated, resolved },
        group_id: args.groupId,
        room_id: args.roomId,
        user: { id: user.id, username: user.username, displayName: user.displayName },
        token: interactionToken,
      });
      return {
        interaction: {
          id: interactionId,
          appId: command.appId,
          commandName: command.name,
          expiresAt: new Date(now + INTERACTION_TTL_MS).toISOString(),
        },
      };
    },
  }),

  removeBotFromGroup: defineAction({
    description: "Removes a bot from a group (the application owner or a group admin). Deletes the bot member row and its tags in that group.",
    request: z.object({ appId: z.string().min(1), groupId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      void ctx;
      const user = await requireUser(ctx, args.token);
      const app = await db.select().from(schema.devApps).where(eq(schema.devApps.id, args.appId));
      if (!app[0]) throw new Error("Aplicação não encontrada.");
      const isOwner = app[0].ownerUserId === user.id;
      const isAdmin = (await isGroupAdmin(user.id, args.groupId)) || (await isAppAdmin(user.id));
      if (!isOwner && !isAdmin) {
        throw new Error("Só o dono da aplicação ou um admin do grupo pode remover o bot.");
      }
      await removeBot(args.appId, args.groupId);
      // Gateway (Fase 3): as conexões do bot deixam de ver o grupo e
      // os membros recebem a saída do bot.
      await syncIdentityGroups({ kind: "bot", appId: args.appId, username: app[0].name, displayName: app[0].name, bot: true });
      broadcastToGroup(args.groupId, "GROUP_MEMBER_REMOVE", { group_id: args.groupId, user_id: null, member_id: botMemberId(args.appId) });
      return { ok: true as const };
    },
  }),

  // -----------------------------------------------------------------------
  // Activities + Rich Presence (Fase 4)
  //
  // Uma atividade é uma página web (nome + URL) registrada na aplicação
  // e aberta num iframe dentro do FinFo, a partir da barra de voz de
  // uma sala. Regra de disponibilidade (a mais simples, igual à dos
  // slash commands): só as atividades das aplicações cujo bot está
  // instalado no grupo aparecem para os membros dele. A página da
  // atividade fala com o FinFo pelo SDK (client/src/activity-sdk.ts,
  // servido em /activity-sdk.js) via postMessage.
  // -----------------------------------------------------------------------

  registerDevAppActivity: defineAction({
    description: "Registers an activity for an application (owner only): a web page (name + URL) opened in an iframe inside FinFo. Same name twice updates the activity (upsert by app + name). The URL must be https://... or http://localhost... (max 2048 chars); the name 1–60 chars.",
    request: z.object({
      appId: z.string().min(1),
      name: z.string().trim().min(1).max(60),
      description: z.string().trim().max(200).optional(),
      url: z.string().trim().min(1).max(2048),
      token: z.string().min(1).max(200),
    }),
    response: z.object({
      activity: z.object({
        id: z.string(),
        appId: z.string(),
        name: z.string(),
        description: z.string(),
        url: z.string(),
        createdAt: z.string(),
      }),
    }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      const app = await requireOwnedDevApp(user.id, args.appId);
      if (!validActivityUrl(args.url)) {
        throw new Error(`URL da atividade inválida: ${args.url}. Use https://... ou http://localhost...`);
      }
      const now = Date.now();
      const existing = (
        await db
          .select()
          .from(schema.devAppActivities)
          .where(and(eq(schema.devAppActivities.appId, app.id), eq(schema.devAppActivities.name, args.name)))
      )[0];
      if (existing) {
        await db
          .update(schema.devAppActivities)
          .set({ description: args.description ?? existing.description, url: args.url })
          .where(eq(schema.devAppActivities.id, existing.id));
        const updated = (await db.select().from(schema.devAppActivities).where(eq(schema.devAppActivities.id, existing.id)))[0];
        return { activity: publicDevActivity(updated ?? existing) };
      }
      const row = {
        id: `act-${now}-${randomHex(4)}`,
        appId: app.id,
        name: args.name,
        description: args.description ?? "",
        url: args.url,
        createdAt: now,
      };
      await db.insert(schema.devAppActivities).values(row);
      return { activity: publicDevActivity(row) };
    },
  }),

  listDevAppActivities: defineAction({
    description: "Lists the activities registered for an application (owner only).",
    request: z.object({ appId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: z.object({
      activities: z.array(
        z.object({
          id: z.string(),
          appId: z.string(),
          name: z.string(),
          description: z.string(),
          url: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      const app = await requireOwnedDevApp(user.id, args.appId);
      const rows = await db
        .select()
        .from(schema.devAppActivities)
        .where(eq(schema.devAppActivities.appId, app.id))
        .orderBy(asc(schema.devAppActivities.createdAt));
      return { activities: rows.map(publicDevActivity) };
    },
  }),

  deleteDevAppActivity: defineAction({
    description: "Deletes an activity of an application (owner only).",
    request: z.object({ appId: z.string().min(1), activityId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      void ctx;
      const user = await requireUser(ctx, args.token);
      const app = await requireOwnedDevApp(user.id, args.appId);
      const existing = (
        await db
          .select()
          .from(schema.devAppActivities)
          .where(and(eq(schema.devAppActivities.appId, app.id), eq(schema.devAppActivities.id, args.activityId)))
      )[0];
      if (!existing) throw new Error("Atividade não encontrada.");
      await db.delete(schema.devAppActivities).where(eq(schema.devAppActivities.id, existing.id));
      return { ok: true as const };
    },
  }),

  listGroupActivities: defineAction({
    description: "Lists the activities available in a group, for the voice bar's launch menu (group members only): the activities of the applications whose bot is installed in the group.",
    request: z.object({ groupId: z.string().min(1), token: z.string().min(1).max(200) }),
    response: z.object({
      activities: z.array(
        z.object({
          id: z.string(),
          appId: z.string(),
          appName: z.string(),
          name: z.string(),
          description: z.string(),
          url: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      await requireGroupMember(user.id, args.groupId);
      const memberships = await db
        .select()
        .from(schema.botMemberships)
        .where(eq(schema.botMemberships.groupId, args.groupId));
      if (memberships.length === 0) return { activities: [] };
      const appIds = memberships.map((m) => m.appId);
      const [activities, apps] = await Promise.all([
        db.select().from(schema.devAppActivities).where(inArray(schema.devAppActivities.appId, appIds)).orderBy(asc(schema.devAppActivities.createdAt)),
        db.select().from(schema.devApps).where(inArray(schema.devApps.id, appIds)),
      ]);
      const names = new Map(apps.map((a) => [a.id, a.name]));
      return {
        activities: activities.map((a) => ({
          ...publicDevActivity(a),
          appName: names.get(a.appId) ?? a.appId,
        })),
      };
    },
  }),

  setMyPresence: defineAction({
    description: "Sets or clears the calling user's Rich Presence ({name, details?, state?}; empty body clears it). Rich presence (1.0.16 — Pacote 10, P1-19): {game?, music?} in free text — what the user chooses to share (no automatic detection, no Spotify). The presence is shown on the member list and dispatched as PRESENCE_UPDATE on the gateway to every group the user is in.",
    request: z.object({
      name: z.string().trim().max(128).optional(),
      details: z.string().trim().max(128).optional(),
      state: z.string().trim().max(128).optional(),
      // Presença rica (1.0.16 — Pacote 10, P1-19): jogo atual e música,
      // em campo livre (sem detecção automática, sem Spotify).
      game: z.string().trim().max(128).optional(),
      music: z.string().trim().max(128).optional(),
      token: z.string().min(1).max(200),
    }),
    response: z.object({
      presence: z
        .object({ name: z.string(), details: z.string(), state: z.string(), game: z.string().optional(), music: z.string().optional() })
        .nullable(),
    }),
    async handler(ctx, args) {
      void ctx;
      const user = await requireUser(ctx, args.token);
      const parsed = parsePresenceInput({ name: args.name, details: args.details, state: args.state, game: args.game, music: args.music });
      if (parsed.kind === "error") throw new Error(parsed.message);
      const presence = parsed.kind === "set" ? parsed.presence : null;
      setPresence(user.id, presence);
      // Gateway (Fase 4): PRESENCE_UPDATE para cada grupo do usuário —
      // exceto os grupos em que o admin do app é invisível (1.0.9).
      const memberships = await db
        .select({ groupId: schema.members.groupId })
        .from(schema.members)
        .where(eq(schema.members.userId, user.id));
      for (const m of memberships) {
        if (await isInvisibleAdminInGroup(user.id, m.groupId)) continue;
        broadcastPresence(m.groupId, user.id, presence);
      }
      return { presence };
    },
  }),
  // -----------------------------------------------------------------------
  // PACOTE 10 da 1.0.16: modelos de servidor (P1-9), análises (P1-12),
  // Central do Servidor (P1-18) e colapso de categorias (P1-17).
  //
  // - Modelos: clonar categorias, salas, cargos e permissões para criar
  //   um grupo novo. Precisa Gerenciar Servidor (manageGroup). O
  //   snapshot NÃO leva membros, mensagens, convites, webhooks, regras,
  //   eventos nem onboarding; sobrescritas por membro não transferem.
  // - Análises: só dados que já existem (entradas, mensagens, atividade,
  //   retenção). Sem limite de 500 membros e SEM localização — o FinFo
  //   não coleta localização (e não deve coletar): a resposta não tem
  //   nenhum campo de localização.
  // - Central: página do grupo (descrição, membros em destaque, jogos
  //   que a galera joga — só o que cada um optou por compartilhar).
  //   Whiteboard fica fora (muito custo para pouco uso em grupos
  //   privados).
  // -----------------------------------------------------------------------

  createTemplate: defineAction({
    description: "Creates a server template from a group (snapshot of categories, rooms, roles and permissions — no members, messages or invites). Requires the manageGroup role permission. Max 10 templates per group.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      name: z.string().trim().min(1).max(60),
      description: z.string().trim().max(500).optional(),
    }),
    response: z.object({ templateId: z.string() }),
    async handler(ctx, args) {
      void ctx;
      const me = await requireUser(ctx, args.token);
      await requirePermission(me.id, args.groupId, "manageGroup", "criar modelos do servidor");
      const existing = await db.select({ id: schema.serverTemplates.id }).from(schema.serverTemplates).where(eq(schema.serverTemplates.groupId, args.groupId));
      if (existing.length >= 10) throw new Error("Este grupo já tem 10 modelos — apague um antes de criar outro.");
      const snapshot = await buildTemplateSnapshot(args.groupId);
      const now = Date.now();
      const templateId = `tpl-${now}-${randomHex(4)}`;
      await db.insert(schema.serverTemplates).values({
        id: templateId,
        groupId: args.groupId,
        name: args.name,
        description: args.description ?? "",
        snapshot: JSON.stringify(snapshot),
        sourceHash: structureHashOfSnapshot(snapshot),
        createdBy: me.id,
        createdAt: now,
        updatedAt: now,
      });
      await logAudit(args.groupId, me.id, "template_create", templateId, null, { name: args.name });
      return { templateId };
    },
  }),

  listTemplates: defineAction({
    description: "Lists a group's server templates with a preview summary (category/room/role counts) and whether the template is outdated (the source group changed since the template was created or last synced). Group members only.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1) }),
    response: z.object({
      templates: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          description: z.string(),
          createdBy: z.string().nullable(),
          createdAt: z.number(),
          updatedAt: z.number(),
          categories: z.number(),
          rooms: z.number(),
          roles: z.number(),
          outdated: z.boolean(),
        }),
      ),
    }),
    async handler(ctx, args) {
      void ctx;
      const me = await requireUser(ctx, args.token);
      await requireGroupMember(me.id, args.groupId);
      const rows = await db
        .select()
        .from(schema.serverTemplates)
        .where(eq(schema.serverTemplates.groupId, args.groupId))
        .orderBy(desc(schema.serverTemplates.updatedAt));
      const current = await buildTemplateSnapshot(args.groupId);
      const currentHash = structureHashOfSnapshot(current);
      return {
        templates: rows.map((t) => {
          const snap = parseTemplateSnapshot(t.snapshot);
          return {
            id: t.id,
            name: t.name,
            description: t.description,
            createdBy: t.createdBy ?? null,
            createdAt: t.createdAt,
            updatedAt: t.updatedAt,
            categories: snap ? snap.categories.length : 0,
            rooms: snap ? snap.rooms.length : 0,
            roles: snap ? snap.roles.length : 0,
            outdated: t.sourceHash !== currentHash,
          };
        }),
      };
    },
  }),

  getTemplatePreview: defineAction({
    description: "Previews a server template before creating a group from it: the template's name/description plus the category, room and role names it will create. Group members only.",
    request: z.object({ token: z.string().min(1).max(200), templateId: z.string().min(1) }),
    response: z.object({
      template: z.object({
        id: z.string(),
        groupId: z.string(),
        name: z.string(),
        description: z.string(),
        updatedAt: z.number(),
        categories: z.array(z.object({ id: z.string(), name: z.string() })),
        rooms: z.array(z.object({ id: z.string(), name: z.string(), type: z.string(), categoryId: z.string().nullable() })),
        roles: z.array(z.object({ id: z.string(), name: z.string(), color: z.string() })),
      }),
    }),
    async handler(ctx, args) {
      void ctx;
      const me = await requireUser(ctx, args.token);
      const row = (await db.select().from(schema.serverTemplates).where(eq(schema.serverTemplates.id, args.templateId)))[0];
      if (!row) throw new Error("Modelo não encontrado.");
      await requireGroupMember(me.id, row.groupId);
      const snap = parseTemplateSnapshot(row.snapshot);
      if (!snap) throw new Error("Modelo corrompido — apague e crie de novo.");
      const preview = templatePreviewOf(snap);
      return {
        template: {
          id: row.id,
          groupId: row.groupId,
          name: row.name,
          description: row.description,
          updatedAt: row.updatedAt,
          categories: preview.categories,
          rooms: preview.rooms,
          roles: preview.roles,
        },
      };
    },
  }),

  syncTemplate: defineAction({
    description: "Re-syncs a server template with its source group (rebuilds the snapshot from the group's current categories, rooms, roles and permissions). Requires the manageGroup role permission.",
    request: z.object({ token: z.string().min(1).max(200), templateId: z.string().min(1) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      void ctx;
      const me = await requireUser(ctx, args.token);
      const row = (await db.select().from(schema.serverTemplates).where(eq(schema.serverTemplates.id, args.templateId)))[0];
      if (!row) throw new Error("Modelo não encontrado.");
      await requirePermission(me.id, row.groupId, "manageGroup", "sincronizar modelos do servidor");
      const snapshot = await buildTemplateSnapshot(row.groupId);
      await db
        .update(schema.serverTemplates)
        .set({ snapshot: JSON.stringify(snapshot), sourceHash: structureHashOfSnapshot(snapshot), updatedAt: Date.now() })
        .where(eq(schema.serverTemplates.id, args.templateId));
      await logAudit(row.groupId, me.id, "template_sync", args.templateId, null, { name: row.name });
      return { ok: true as const };
    },
  }),

  deleteTemplate: defineAction({
    description: "Deletes a server template (the source group is untouched). Requires the manageGroup role permission.",
    request: z.object({ token: z.string().min(1).max(200), templateId: z.string().min(1) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      void ctx;
      const me = await requireUser(ctx, args.token);
      const row = (await db.select().from(schema.serverTemplates).where(eq(schema.serverTemplates.id, args.templateId)))[0];
      if (!row) throw new Error("Modelo não encontrado.");
      await requirePermission(me.id, row.groupId, "manageGroup", "apagar modelos do servidor");
      await db.delete(schema.serverTemplates).where(eq(schema.serverTemplates.id, args.templateId));
      await logAudit(row.groupId, me.id, "template_delete", args.templateId, null, { name: row.name });
      return { ok: true as const };
    },
  }),

  useTemplate: defineAction({
    description: "Creates a new group from a server template (categories, rooms, roles and role/@everyone permission overrides — member overrides don't transfer and the new group starts empty, with me as founder/admin). The group name is chosen now; the template's name is only a label.",
    request: z.object({
      token: z.string().min(1).max(200),
      templateId: z.string().min(1),
      name: z.string().trim().min(2).max(60),
    }),
    response: z.object({ groupId: z.string(), inviteCode: z.string(), state: stateResponse }),
    async handler(ctx, args) {
      await seedIfEmpty(ctx);
      const me = await requireUser(ctx, args.token);
      const row = (await db.select().from(schema.serverTemplates).where(eq(schema.serverTemplates.id, args.templateId)))[0];
      if (!row) throw new Error("Modelo não encontrado.");
      await requireGroupMember(me.id, row.groupId);
      const snap = parseTemplateSnapshot(row.snapshot);
      if (!snap) throw new Error("Modelo corrompido — apague e crie de novo.");
      const prof = await getProfileRow(ctx);
      if (!prof) throw new Error("Perfil não encontrado.");
      const stamp = Date.now();
      const groupId = `grp-${stamp}`;
      const code = await newInviteCode();
      const sortRows = await db.select().from(schema.groups);
      await db.insert(schema.groups).values({
        id: groupId,
        name: args.name,
        icon: "🛡️",
        unlocked: 1,
        inviteCode: code,
        isSupreme: 0,
        sort: sortRows.length,
        createdAt: stamp,
        createdBy: me.id,
      });
      // Cargos do modelo (posições preservadas), com ids novos. Sem
      // Admin/VIP no modelo, os padrões são criados como no createGroup.
      const roleIdMap = new Map<string, string>();
      for (const r of snap.roles) {
        const newId = `role-${stamp}-${randomHex(3)}`;
        roleIdMap.set(r.id, newId);
        await db.insert(schema.roles).values({
          id: newId,
          groupId,
          name: r.name,
          color: r.color,
          position: r.position,
          hoist: r.hoist,
          mentionable: r.mentionable,
          permissions: rolePermissionsJson(r.permissions),
        });
      }
      let adminRoleId = snap.roles.find((r) => r.name === "Admin") ? roleIdMap.get(snap.roles.find((r) => r.name === "Admin")!.id)! : null;
      let vipRoleId = snap.roles.find((r) => r.name === "VIP") ? roleIdMap.get(snap.roles.find((r) => r.name === "VIP")!.id)! : null;
      if (!adminRoleId) {
        adminRoleId = await insertRoleRow(groupId, "Admin", TAG_COLOR_TO_HEX.rose!, {
          id: `tag-admin-${stamp}`,
          hoist: true,
          permissions: Object.fromEntries(ROLE_PERMISSIONS.map((p) => [p, true])),
        });
      }
      if (!vipRoleId) {
        vipRoleId = await insertRoleRow(groupId, "VIP", TAG_COLOR_TO_HEX.amber!, { id: `tag-vip-${stamp}` });
      }
      const founderId = memberIdForUser(me.id);
      await db.insert(schema.members).values({
        groupId,
        id: founderId,
        name: me.displayName,
        pawn: "👑",
        magic: prof.equippedMagic,
        isSelf: 1,
        sort: 0,
        userId: me.id,
        joinedAt: stamp,
        lastSeenAt: stamp,
        inviteCode: code,
      });
      await db.insert(schema.memberRoles).values([
        { groupId, memberId: founderId, roleId: adminRoleId },
        { groupId, memberId: founderId, roleId: vipRoleId },
      ]);
      await db.insert(schema.groupInvites).values({
        id: `inv-${groupId}`,
        groupId,
        code,
        createdBy: me.id,
        createdAt: stamp,
        expiresAt: null,
        maxUses: null,
        uses: 0,
        temporary: 0,
        canCreateBy: "admin",
      });
      // Categorias do modelo, com ids novos.
      const catIdMap = new Map<string, string>();
      for (const c of snap.categories) {
        const newId = `cat-${stamp}-${randomHex(3)}`;
        catIdMap.set(c.id, newId);
        await db.insert(schema.roomCategories).values({ id: newId, groupId, name: c.name, sort: c.sort, createdAt: stamp });
      }
      // Salas do modelo (categoria remapeada; sem sala, nasce a Sala
      // Principal para o grupo não ficar sem canal).
      const roomIdMap = new Map<string, string>();
      const roomsToCreate = snap.rooms.length > 0 ? snap.rooms : [{ id: "none", name: "Sala Principal", type: "text", sort: 0, categoryId: null, restricted: 0, slowmodeSeconds: 0, isSpoiler: 0, topic: null, permissionsSynced: 1 }];
      let firstRoomId = "";
      for (const r of roomsToCreate) {
        const newId = `room-${stamp}-${randomHex(3)}`;
        roomIdMap.set(r.id, newId);
        if (!firstRoomId) firstRoomId = newId;
        await db.insert(schema.rooms).values({
          id: newId,
          groupId,
          name: r.name,
          restricted: r.restricted,
          sort: r.sort,
          categoryId: r.categoryId ? (catIdMap.get(r.categoryId) ?? null) : null,
          type: r.type,
          slowmodeSeconds: r.slowmodeSeconds,
          isSpoiler: r.isSpoiler,
          permissionsSynced: r.permissionsSynced,
          topic: r.topic ?? null,
        });
      }
      // Sobrescritas do modelo: só cargo e @everyone transferem (as de
      // membro são descartadas — o grupo novo não tem membros). Alvos
      // de cargo são remapeados para os ids novos.
      for (const o of snap.categoryOverrides) {
        const newCatId = catIdMap.get(o.categoryId);
        if (!newCatId) continue;
        const newTarget = o.targetType === "role" ? (o.targetId === "@everyone" ? "@everyone" : roleIdMap.get(o.targetId)) : null;
        if (!newTarget) continue;
        await db.insert(schema.categoryOverrides).values({
          id: `covr-${stamp}-${randomHex(3)}`,
          categoryId: newCatId,
          targetType: o.targetType,
          targetId: newTarget,
          allow: JSON.stringify(o.allow),
          deny: JSON.stringify(o.deny),
        });
      }
      for (const o of snap.roomOverrides) {
        const newRoomId = roomIdMap.get(o.roomId);
        if (!newRoomId) continue;
        const newTarget = o.targetType === "role" ? (o.targetId === "@everyone" ? "@everyone" : roleIdMap.get(o.targetId)) : null;
        if (!newTarget) continue;
        await db.insert(schema.roomOverrides).values({
          id: `rovr-${stamp}-${randomHex(3)}`,
          roomId: newRoomId,
          targetType: o.targetType,
          targetId: newTarget,
          allow: JSON.stringify(o.allow),
          deny: JSON.stringify(o.deny),
        });
      }
      await ensureAutomodDefaults(groupId);
      await db.insert(schema.messages).values({
        roomId: firstRoomId,
        senderId: "me",
        senderName: "Sistema FinFo",
        pawn: "✨",
        magic: "neon",
        text: `Grupo privado "${args.name}" criado a partir do modelo "${row.name}"! Chame seus amigos com o convite do grupo (veja o código atual no diálogo de convite).`,
        createdAt: stamp,
      });
      await syncIdentityGroups({ kind: "user", userId: me.id, username: me.username, displayName: me.displayName, bot: false });
      broadcastToGroup(groupId, "GROUP_MEMBER_ADD", { group_id: groupId, user_id: me.id, member_id: founderId, name: me.displayName });
      await logAudit(groupId, me.id, "template_use", args.templateId, null, { templateName: row.name, sourceGroupId: row.groupId });
      return { groupId, inviteCode: code, state: await loadState(ctx, me.id) };
    },
  }),

  getServerAnalytics: defineAction({
    description: "Basic server analytics from data that already exists (no 500-member limit, no location — FinFo does not collect location and must not collect it, so the response has no location field): joins per day, messages per channel, active members and 7/30-day retention. Requires the viewAnalytics role permission or manageGroup.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      days: z.union([z.literal(7), z.literal(30)]).optional(),
    }),
    response: z.object({
      groupId: z.string(),
      days: z.number(),
      memberCount: z.number(),
      totalMessages: z.number(),
      activeMembers: z.number(),
      joinsByDay: z.array(z.object({ day: z.string(), count: z.number() })),
      messagesByRoom: z.array(z.object({ roomId: z.string(), roomName: z.string(), type: z.string(), count: z.number() })),
      retention7: z.object({ eligible: z.number(), retained: z.number(), pct: z.number() }),
      retention30: z.object({ eligible: z.number(), retained: z.number(), pct: z.number() }),
    }),
    async handler(ctx, args) {
      void ctx;
      const me = await requireUser(ctx, args.token);
      const perms = await memberPermissions(me.id, args.groupId);
      if (!(await isAppAdmin(me.id)) && !perms.has("viewAnalytics") && !perms.has("manageGroup") && !(await isGroupAdmin(me.id, args.groupId))) {
        throw new Error("Só quem pode ver as análises do servidor pode abrir esta aba.");
      }
      const group = (await db.select().from(schema.groups).where(eq(schema.groups.id, args.groupId)))[0];
      if (!group) throw new Error("Grupo não encontrado.");
      const days = args.days ?? 30;
      const now = Date.now();
      const windowStart = now - days * 24 * 60 * 60 * 1000;
      const roomRows = await db.select().from(schema.rooms).where(eq(schema.rooms.groupId, args.groupId));
      const roomIds = roomRows.map((r) => r.id);
      const memberRows = await db.select().from(schema.members).where(eq(schema.members.groupId, args.groupId));
      const dayKey = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
      const joinsByDayMap = new Map<string, number>();
      for (let i = days - 1; i >= 0; i--) joinsByDayMap.set(dayKey(now - i * 24 * 60 * 60 * 1000), 0);
      for (const m of memberRows) {
        if (m.joinedAt === null || m.joinedAt < windowStart) continue;
        const k = dayKey(m.joinedAt);
        if (joinsByDayMap.has(k)) joinsByDayMap.set(k, (joinsByDayMap.get(k) ?? 0) + 1);
      }
      let totalMessages = 0;
      const messagesByRoom: { roomId: string; roomName: string; type: string; count: number }[] = [];
      let activeMembers = 0;
      if (roomIds.length > 0) {
        const perRoom = await db
          .select({ roomId: schema.messages.roomId, n: sql<number>`count(*)` })
          .from(schema.messages)
          .where(and(inArray(schema.messages.roomId, roomIds), gt(schema.messages.createdAt, windowStart)))
          .groupBy(schema.messages.roomId);
        const perRoomMap = new Map(perRoom.map((r) => [r.roomId, r.n]));
        for (const r of roomRows) {
          const n = perRoomMap.get(r.id) ?? 0;
          totalMessages += n;
          messagesByRoom.push({ roomId: r.id, roomName: r.name, type: r.type, count: n });
        }
        messagesByRoom.sort((a, b) => b.count - a.count);
        const active = await db
          .select({ authorId: schema.messages.authorId, n: sql<number>`count(*)` })
          .from(schema.messages)
          .where(
            and(
              inArray(schema.messages.roomId, roomIds),
              gt(schema.messages.createdAt, windowStart),
              sql`${schema.messages.authorId} IS NOT NULL`,
            ),
          )
          .groupBy(schema.messages.authorId);
        activeMembers = active.length;
      }
      const retention = (windowDays: number): { eligible: number; retained: number; pct: number } => {
        const cutoff = now - windowDays * 24 * 60 * 60 * 1000;
        const eligible = memberRows.filter((m) => m.joinedAt !== null && m.joinedAt <= cutoff);
        const retained = eligible.filter((m) => m.lastSeenAt !== null && m.lastSeenAt >= cutoff);
        return { eligible: eligible.length, retained: retained.length, pct: eligible.length === 0 ? 0 : Math.round((retained.length / eligible.length) * 100) };
      };
      return {
        groupId: args.groupId,
        days,
        memberCount: memberRows.length,
        totalMessages,
        activeMembers,
        joinsByDay: [...joinsByDayMap.entries()].map(([day, count]) => ({ day, count })),
        messagesByRoom,
        retention7: retention(7),
        retention30: retention(30),
      };
    },
  }),

  getServerHub: defineAction({
    description: "Server Hub (reduced version, 1.0.16 — Pacote 10, P1-18): the group's page — description, featured members (founder first, then most active by message count) and the games people are playing right now (only what each member chose to share via Rich Presence — free text, no automatic detection). No whiteboard. Group members only.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1) }),
    response: z.object({
      group: z.object({
        id: z.string(),
        name: z.string(),
        icon: z.string(),
        description: z.string().nullable(),
        bannerColor: z.string().nullable(),
        features: z.array(z.string()),
      }),
      memberCount: z.number(),
      featuredMembers: z.array(
        z.object({
          userId: z.string(),
          name: z.string(),
          avatarUrl: z.string().nullable(),
          bannerUrl: z.string().nullable(),
          messageCount: z.number(),
          isFounder: z.boolean(),
          isAdmin: z.boolean(),
        }),
      ),
      gamesNow: z.array(z.object({ game: z.string(), count: z.number(), members: z.array(z.string()) })),
      musicNow: z.array(z.object({ music: z.string(), count: z.number(), members: z.array(z.string()) })),
    }),
    async handler(ctx, args) {
      void ctx;
      const me = await requireUser(ctx, args.token);
      await requireGroupMember(me.id, args.groupId);
      const group = (await db.select().from(schema.groups).where(eq(schema.groups.id, args.groupId)))[0];
      if (!group) throw new Error("Grupo não encontrado.");
      const memberRows = await db.select().from(schema.members).where(eq(schema.members.groupId, args.groupId));
      const roomRows = await db.select({ id: schema.rooms.id }).from(schema.rooms).where(eq(schema.rooms.groupId, args.groupId));
      const roomIds = roomRows.map((r) => r.id);
      const counts = new Map<string, number>();
      if (roomIds.length > 0) {
        const perAuthor = await db
          .select({ authorId: schema.messages.authorId, n: sql<number>`count(*)` })
          .from(schema.messages)
          .where(and(inArray(schema.messages.roomId, roomIds), sql`${schema.messages.authorId} IS NOT NULL`))
          .groupBy(schema.messages.authorId);
        for (const r of perAuthor) if (r.authorId) counts.set(r.authorId, r.n);
      }
      const userRows = await db
        .select({ id: schema.users.id, avatarUrl: schema.users.avatarUrl, bannerUrl: schema.users.bannerUrl })
        .from(schema.users);
      const userById = new Map(userRows.map((u) => [u.id, u]));
      const creatorId = await groupCreatorId(args.groupId);
      const featured: { userId: string; name: string; avatarUrl: string | null; bannerUrl: string | null; messageCount: number; isFounder: boolean; isAdmin: boolean }[] = [];
      for (const m of memberRows) {
        if (!m.userId) continue;
        const perms = await memberPermissions(m.userId, args.groupId);
        featured.push({
          userId: m.userId,
          name: m.name,
          avatarUrl: userById.get(m.userId)?.avatarUrl ?? null,
          bannerUrl: userById.get(m.userId)?.bannerUrl ?? null,
          messageCount: counts.get(m.userId) ?? 0,
          isFounder: m.userId === creatorId,
          isAdmin: perms.has("administrator"),
        });
      }
      featured.sort((a, b) => (b.isFounder ? 1 : 0) - (a.isFounder ? 1 : 0) || b.messageCount - a.messageCount);
      // Jogos/música agora: só o que cada membro optou por compartilhar
      // (presença rica em memória — game/music em campo livre; o `name`
      // legado da atividade de app também conta como jogo).
      const gamesMap = new Map<string, string[]>();
      const musicMap = new Map<string, string[]>();
      for (const m of memberRows) {
        if (!m.userId) continue;
        const p = getPresence(m.userId);
        if (!p) continue;
        const game = (p.game ?? "").trim() || (p.name ?? "").trim();
        if (game) {
          const list = gamesMap.get(game) ?? [];
          if (list.length < 5) list.push(m.name);
          gamesMap.set(game, list);
        }
        const music = (p.music ?? "").trim();
        if (music) {
          const list = musicMap.get(music) ?? [];
          if (list.length < 5) list.push(m.name);
          musicMap.set(music, list);
        }
      }
      const gamesNow = [...gamesMap.entries()].map(([game, members]) => ({ game, count: members.length, members })).sort((a, b) => b.count - a.count);
      const musicNow = [...musicMap.entries()].map(([music, members]) => ({ music, count: members.length, members })).sort((a, b) => b.count - a.count);
      return {
        group: {
          id: group.id,
          name: group.name,
          icon: group.icon,
          description: group.description ?? null,
          bannerColor: group.bannerColor ?? null,
          features: parseGroupFeatures(group.features),
        },
        memberCount: memberRows.length,
        featuredMembers: featured.slice(0, 8),
        gamesNow,
        musicNow,
      };
    },
  }),

  setCategoryCollapsed: defineAction({
    description: "Syncs a category's collapsed/expanded state for me in a group (1.0.16 — Pacote 10, P1-17): the state lives on the server and comes back in getState, so another client shows the same collapse. Group members only.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      categoryId: z.string().min(1),
      collapsed: z.boolean(),
    }),
    response: z.object({ collapsedCategoryIds: z.array(z.string()) }),
    async handler(ctx, args) {
      void ctx;
      const me = await requireUser(ctx, args.token);
      await requireGroupMember(me.id, args.groupId);
      const cat = (
        await db
          .select()
          .from(schema.roomCategories)
          .where(and(eq(schema.roomCategories.id, args.categoryId), eq(schema.roomCategories.groupId, args.groupId)))
      )[0];
      if (!cat) throw new Error("Categoria não encontrada neste grupo.");
      const existing = (
        await db
          .select()
          .from(schema.userGroupSettings)
          .where(and(eq(schema.userGroupSettings.userId, me.id), eq(schema.userGroupSettings.groupId, args.groupId)))
      )[0];
      const current = new Set(parseStringArray(existing?.collapsedCategories ?? null));
      if (args.collapsed) current.add(args.categoryId);
      else current.delete(args.categoryId);
      const next = [...current];
      await upsertGroupSettings(me.id, args.groupId, { collapsedCategories: JSON.stringify(next) });
      return { collapsedCategoryIds: next };
    },
  }),
  // -----------------------------------------------------------------------
  // Menus de contexto estilo Discord (1.0.6): notas, apelidos, bloqueios,
  // perfil por servidor, categorias, eventos, pastas, denúncias, chamadas
  // 1:1, pedidos de transmissão e notificações.
  // -----------------------------------------------------------------------

  setUserNote: defineAction({
    description: "Saves a private note about another user (max 500 chars), shown on their profile and member card. An empty note deletes it. Cannot be about yourself; the target must be an existing user.",
    request: z.object({
      token: z.string().min(1).max(200),
      targetUserId: z.string().min(1),
      note: z.string().max(500),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      await requireTargetUser(args.targetUserId);
      if (args.targetUserId === me.id) throw new Error("Você não pode escrever uma nota sobre si mesmo.");
      const note = args.note.trim();
      if (!note) {
        await db
          .delete(schema.userNotes)
          .where(and(eq(schema.userNotes.ownerId, me.id), eq(schema.userNotes.targetUserId, args.targetUserId)));
      } else {
        await db
          .insert(schema.userNotes)
          .values({ ownerId: me.id, targetUserId: args.targetUserId, note, updatedAt: Date.now() })
          .onConflictDoUpdate({
            target: [schema.userNotes.ownerId, schema.userNotes.targetUserId],
            set: { note, updatedAt: Date.now() },
          });
      }
      return { ok: true as const };
    },
  }),

  setFriendNickname: defineAction({
    description: "Saves a friend nickname for another user (max 32 chars), shown instead of their display name for you. An empty nickname deletes it. Cannot be about yourself.",
    request: z.object({
      token: z.string().min(1).max(200),
      friendUserId: z.string().min(1),
      nickname: z.string().max(32),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      await requireTargetUser(args.friendUserId);
      if (args.friendUserId === me.id) throw new Error("Você não pode criar um apelido para si mesmo.");
      const nickname = args.nickname.trim();
      if (!nickname) {
        await db
          .delete(schema.friendNicknames)
          .where(and(eq(schema.friendNicknames.ownerId, me.id), eq(schema.friendNicknames.friendUserId, args.friendUserId)));
      } else {
        await db
          .insert(schema.friendNicknames)
          .values({ ownerId: me.id, friendUserId: args.friendUserId, nickname, updatedAt: Date.now() })
          .onConflictDoUpdate({
            target: [schema.friendNicknames.ownerId, schema.friendNicknames.friendUserId],
            set: { nickname, updatedAt: Date.now() },
          });
      }
      return { ok: true as const };
    },
  }),

  blockUser: defineAction({
    description: "Blocks or ignores another user (block also refuses their private messages, friend requests, calls and stream requests; ignore only hides them for you). Switching block/ignore replaces the row. Cannot block yourself.",
    request: z.object({
      token: z.string().min(1).max(200),
      targetUserId: z.string().min(1),
      kind: z.enum(["block", "ignore"]),
    }),
    response: z.object({ ok: z.literal(true), state: stateResponse }),
    async handler(ctx, args): Promise<{ ok: true; state: StateResponse }> {
      const me = await requireUser(ctx, args.token);
      await requireTargetUser(args.targetUserId);
      if (args.targetUserId === me.id) throw new Error("Você não pode bloquear a si mesmo.");
      await db
        .insert(schema.userBlocks)
        .values({ blockerId: me.id, blockedUserId: args.targetUserId, kind: args.kind, createdAt: Date.now() })
        .onConflictDoUpdate({
          target: [schema.userBlocks.blockerId, schema.userBlocks.blockedUserId],
          set: { kind: args.kind },
        });
      return { ok: true as const, state: await loadState(ctx, me.id) };
    },
  }),

  unblockUser: defineAction({
    description: "Removes a block or ignore on another user.",
    request: z.object({ token: z.string().min(1).max(200), targetUserId: z.string().min(1) }),
    response: z.object({ ok: z.literal(true), state: stateResponse }),
    async handler(ctx, args): Promise<{ ok: true; state: StateResponse }> {
      const me = await requireUser(ctx, args.token);
      await db
        .delete(schema.userBlocks)
        .where(and(eq(schema.userBlocks.blockerId, me.id), eq(schema.userBlocks.blockedUserId, args.targetUserId)));
      return { ok: true as const, state: await loadState(ctx, me.id) };
    },
  }),

  listBlocks: defineAction({
    description: "Lists users I blocked or ignored (kind block|ignore) with their display names, for the message-permissions settings tab.",
    request: z.object({ token: z.string().min(1).max(200) }),
    response: z.object({
      blocks: z.array(
        z.object({ targetUserId: z.string(), kind: z.enum(["block", "ignore"]), name: z.string(), username: z.string() }),
      ),
    }),
    async handler(ctx, args) {
      void ctx;
      const me = await requireUser(ctx, args.token);
      const rows = await db
        .select()
        .from(schema.userBlocks)
        .where(eq(schema.userBlocks.blockerId, me.id))
        .orderBy(desc(schema.userBlocks.createdAt));
      const users = await db.select().from(schema.users).where(
        inArray(
          schema.users.id,
          rows.map((r) => r.blockedUserId),
        ),
      );
      const byId = new Map(users.map((u) => [u.id, u]));
      return {
        blocks: rows.map((r) => ({
          targetUserId: r.blockedUserId,
          kind: (r.kind === "ignore" ? "ignore" : "block") as "block" | "ignore",
          name: byId.get(r.blockedUserId)?.displayName ?? r.blockedUserId,
          username: byId.get(r.blockedUserId)?.username ?? "",
        })),
      };
    },
  }),

  setServerNickname: defineAction({
    description: "Sets another member's nickname in a group (shown instead of their display name in that group). Admin only; an empty nickname clears it. The target must be a member.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      targetUserId: z.string().min(1),
      nickname: z.string().max(32),
    }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requireGroupAdmin(me.id, args.groupId, "mudar o apelido de um membro");
      await requireMemberOfGroup(args.targetUserId, args.groupId);
      await upsertMemberProfile(args.groupId, args.targetUserId, { nickname: args.nickname.trim() || null });
      return { state: await loadState(ctx, me.id) };
    },
  }),

  setMyServerProfile: defineAction({
    description: "Sets my own per-server profile (nickname and avatar) in a group. Either field may be null to clear it.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      nickname: z.string().trim().max(32).nullable(),
      avatarUrl: z.string().trim().max(450000).nullable(),
    }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requireGroupMember(me.id, args.groupId);
      const nickname = args.nickname?.trim() || null;
      const avatarUrl = args.avatarUrl?.trim() || null;
      if (avatarUrl) {
        const err = validateAvatarUrl(avatarUrl);
        if (err) throw new Error(err);
      }
      await upsertMemberProfile(args.groupId, me.id, { nickname, avatarUrl });
      return { state: await loadState(ctx, me.id) };
    },
  }),

  updateGroup: defineAction({
    description: "Edits a group's name (2–60 chars) and/or icon (emoji or image — GIF included). Admin only.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      name: z.string().trim().min(2).max(60).optional(),
      icon: z.string().min(1).max(10000000).optional(),
      // 1.0.16 (P0-13): perfil do servidor — descrição (máx. 1024),
      // cor da faixa (hex #rrggbb ou null para limpar) e
      // características/tags (máx. 20, 30 chars cada). A UI vem em
      // pacotes posteriores; aqui só o servidor/dados.
      description: z.string().trim().max(1024).nullable().optional(),
      bannerColor: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/, "A cor da faixa precisa ser hex (#rrggbb).")
        .nullable()
        .optional(),
      features: z.array(z.string().trim().min(1).max(30)).max(20).optional(),
    }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requireGroupAdmin(me.id, args.groupId, "editar o grupo");
      const patch: { name?: string; icon?: string; description?: string | null; bannerColor?: string | null; features?: string } = {};
      if (args.name !== undefined) patch.name = args.name;
      if (args.icon !== undefined) {
        const iconErr = validateGroupIcon(args.icon);
        if (iconErr) throw new Error(iconErr);
        patch.icon = args.icon;
      }
      if (args.description !== undefined) patch.description = args.description;
      if (args.bannerColor !== undefined) patch.bannerColor = args.bannerColor;
      if (args.features !== undefined) patch.features = JSON.stringify(args.features);
      if (Object.keys(patch).length > 0) {
        await db.update(schema.groups).set(patch).where(eq(schema.groups.id, args.groupId));
      }
      // 1.0.16 (P0-2): editar o grupo (nome/ícone/perfil) vai para o registro.
      await logAudit(args.groupId, me.id, "group_update", args.groupId, null, { fields: Object.keys(patch) });
      return { state: await loadState(ctx, me.id) };
    },
  }),

  // -----------------------------------------------------------------------
  // Tag do servidor + Engajamento + emojis personalizados (1.0.16 —
  // Pacote 7). Tag: nome até 4 caracteres + insígnia + cor, GRÁTIS no
  // FinFo (no Discord precisa de boost; aqui não há boosts). Engajamento:
  // notificação padrão do grupo e canal de ausentes + tempo. Emojis:
  // gestão (upload, nome, listar, excluir) sem paywall — o USO no chat
  // (:nome:) é 1.1.0.
  // -----------------------------------------------------------------------

  setServerTag: defineAction({
    description: "Sets or clears a group's server tag (name up to 4 chars, badge emoji, hex color). Free in FinFo — Discord gates it behind boosts, which FinFo doesn't have. Requires the manageGroup role permission.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      name: z.string().trim().max(4).nullable().optional(),
      badge: z.string().trim().max(8).nullable().optional(),
      color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/, "A cor da tag precisa ser hex (#rrggbb).")
        .nullable()
        .optional(),
    }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requirePermission(me.id, args.groupId, "manageGroup", "editar a tag do servidor");
      const patch: { tagName?: string | null; tagBadge?: string | null; tagColor?: string | null } = {};
      if (args.name !== undefined) {
        if (args.name === null || args.name === "") {
          patch.tagName = null;
          patch.tagBadge = null;
          patch.tagColor = null;
        } else {
          patch.tagName = args.name;
        }
      }
      if (args.badge !== undefined) patch.tagBadge = args.badge === "" ? null : args.badge;
      if (args.color !== undefined) patch.tagColor = args.color;
      if (Object.keys(patch).length > 0) {
        await db.update(schema.groups).set(patch).where(eq(schema.groups.id, args.groupId));
      }
      await logAudit(args.groupId, me.id, "server_tag", args.groupId, null, { fields: Object.keys(patch) });
      return { state: await loadState(ctx, me.id) };
    },
  }),

  setServerEngagement: defineAction({
    description: "Sets a group's engagement settings: default notification level for members who join afterwards, AFK voice channel and AFK timeout (1/5/15/30/60 min). The automatic move to the AFK channel does not exist yet (no voice job on the server) — the channel and timeout are stored and shown. Requires the manageGroup role permission.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      defaultNotifications: z.enum(["all", "mentions", "none"]).optional(),
      afkChannelId: z.string().min(1).nullable().optional(),
      afkTimeoutMinutes: z.union([z.literal(1), z.literal(5), z.literal(15), z.literal(30), z.literal(60)]).optional(),
    }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requirePermission(me.id, args.groupId, "manageGroup", "editar o engajamento do servidor");
      const patch: { defaultNotifications?: string; afkChannelId?: string | null; afkTimeoutMinutes?: number } = {};
      if (args.defaultNotifications !== undefined) patch.defaultNotifications = args.defaultNotifications;
      if (args.afkTimeoutMinutes !== undefined) patch.afkTimeoutMinutes = args.afkTimeoutMinutes;
      if (args.afkChannelId !== undefined) {
        if (args.afkChannelId === null) {
          patch.afkChannelId = null;
        } else {
          const room = (
            await db
              .select()
              .from(schema.rooms)
              .where(and(eq(schema.rooms.groupId, args.groupId), eq(schema.rooms.id, args.afkChannelId)))
          )[0];
          if (!room) throw new Error("Sala não encontrada neste grupo.");
          if (room.type !== "voice" && room.type !== "stage") throw new Error("O canal de ausentes precisa ser um canal de voz.");
          patch.afkChannelId = args.afkChannelId;
        }
      }
      if (Object.keys(patch).length > 0) {
        await db.update(schema.groups).set(patch).where(eq(schema.groups.id, args.groupId));
      }
      await logAudit(args.groupId, me.id, "server_engagement", args.groupId, null, { fields: Object.keys(patch) });
      return { state: await loadState(ctx, me.id) };
    },
  }),

  listCustomEmojis: defineAction({
    description: "Lists a group's custom emojis (name + image). Any group member can list; managing them needs manageExpressions or manageGroup. Chat use of custom emojis arrives in 1.1.0 — this is management only.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1) }),
    response: z.object({
      emojis: z.array(
        z.object({ id: z.string(), name: z.string(), imageUrl: z.string(), createdBy: z.string().nullable(), createdAt: z.number() }),
      ),
    }),
    async handler(ctx, args) {
      void ctx;
      const me = await requireUser(ctx, args.token);
      await requireGroupMember(me.id, args.groupId);
      const rows = await db
        .select()
        .from(schema.customEmojis)
        .where(eq(schema.customEmojis.groupId, args.groupId))
        .orderBy(asc(schema.customEmojis.createdAt));
      return {
        emojis: rows.map((r) => ({ id: r.id, name: r.name, imageUrl: r.imageUrl, createdBy: r.createdBy, createdAt: r.createdAt })),
      };
    },
  }),

  createCustomEmoji: defineAction({
    description: "Uploads a custom emoji for a group (name 2-32 chars [a-z0-9_], image as data URL up to 256 KB, max 50 per group). Requires manageExpressions or manageGroup. No paywall — the group's own emojis are free for members.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      name: z.string().trim().min(2).max(32),
      imageUrl: z.string().min(1).max(400000),
    }),
    response: z.object({
      emoji: z.object({ id: z.string(), name: z.string(), imageUrl: z.string(), createdBy: z.string().nullable(), createdAt: z.number() }),
    }),
    async handler(ctx, args) {
      void ctx;
      const me = await requireUser(ctx, args.token);
      await requireEmojiManager(me.id, args.groupId);
      const name = args.name.toLowerCase();
      if (!/^[a-z0-9_]{2,32}$/.test(name)) throw new Error("O nome do emoji precisa ter 2–32 caracteres (letras minúsculas, números e _).");
      if (!/^data:image\/(png|jpeg|gif|webp);base64,/.test(args.imageUrl)) throw new Error("A imagem do emoji precisa ser PNG, JPEG, GIF ou WebP.");
      if (args.imageUrl.length > 350000) throw new Error("A imagem do emoji precisa ter no máximo 256 KB.");
      const existingCount = (
        await db
          .select({ id: schema.customEmojis.id })
          .from(schema.customEmojis)
          .where(eq(schema.customEmojis.groupId, args.groupId))
      ).length;
      if (existingCount >= 50) throw new Error("Este grupo já tem 50 emojis personalizados (o limite do FinFo, igual ao nível grátis do Discord).");
      const existing = (
        await db
          .select()
          .from(schema.customEmojis)
          .where(and(eq(schema.customEmojis.groupId, args.groupId), eq(schema.customEmojis.name, name)))
      )[0];
      if (existing) throw new Error(`Já existe um emoji chamado :${name}: neste grupo.`);
      const row = { id: `emo-${randomHex(8)}`, groupId: args.groupId, name, imageUrl: args.imageUrl, createdBy: me.id, createdAt: Date.now() };
      await db.insert(schema.customEmojis).values(row);
      await logAudit(args.groupId, me.id, "custom_emoji_create", row.id, null, { name });
      return { emoji: { id: row.id, name: row.name, imageUrl: row.imageUrl, createdBy: row.createdBy, createdAt: row.createdAt } };
    },
  }),

  deleteCustomEmoji: defineAction({
    description: "Deletes a group's custom emoji. Requires manageExpressions or manageGroup.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1), emojiId: z.string().min(1) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      void ctx;
      const me = await requireUser(ctx, args.token);
      await requireEmojiManager(me.id, args.groupId);
      const existing = (
        await db
          .select()
          .from(schema.customEmojis)
          .where(and(eq(schema.customEmojis.groupId, args.groupId), eq(schema.customEmojis.id, args.emojiId)))
      )[0];
      if (!existing) throw new Error("Emoji não encontrado neste grupo.");
      await db.delete(schema.customEmojis).where(eq(schema.customEmojis.id, args.emojiId));
      await logAudit(args.groupId, me.id, "custom_emoji_delete", args.emojiId, null, { name: existing.name });
      return { ok: true as const };
    },
  }),

  leaveGroup: defineAction({
    description: "Leaves a group: removes my member row, roles, per-server profile, read state and settings in that group. The only admin cannot leave (transfer the Admin role or delete the group instead). When the last member leaves, the whole group is deleted.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1) }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      const member = await requireGroupMember(me.id, args.groupId);
      // Único admin não sai: alguém precisa ficar com o grupo.
      if (await isGroupAdmin(me.id, args.groupId)) {
        const adminRoles = await db
          .select()
          .from(schema.roles)
          .where(and(eq(schema.roles.groupId, args.groupId), eq(schema.roles.name, "Admin")));
        const adminRoleIds = adminRoles.map((t) => t.id);
        if (adminRoleIds.length > 0) {
          const holders = await db
            .select()
            .from(schema.memberRoles)
            .where(and(eq(schema.memberRoles.groupId, args.groupId), inArray(schema.memberRoles.roleId, adminRoleIds)));
          const holderIds = new Set(holders.map((h) => h.memberId));
          if (holderIds.size === 1 && holderIds.has(member.id)) {
            throw new Error(
              "Você é o único admin deste grupo. Transfira o cargo de Admin para outro membro ou exclua o grupo.",
            );
          }
        }
      }
      await db
        .delete(schema.memberRoles)
        .where(and(eq(schema.memberRoles.groupId, args.groupId), eq(schema.memberRoles.memberId, member.id)));
      await db.delete(schema.members).where(and(eq(schema.members.groupId, args.groupId), eq(schema.members.id, member.id)));
      await db
        .delete(schema.memberProfiles)
        .where(and(eq(schema.memberProfiles.groupId, args.groupId), eq(schema.memberProfiles.userId, me.id)));
      await db
        .delete(schema.userGroupSettings)
        .where(and(eq(schema.userGroupSettings.groupId, args.groupId), eq(schema.userGroupSettings.userId, me.id)));
      const roomIds = (
        await db.select({ id: schema.rooms.id }).from(schema.rooms).where(eq(schema.rooms.groupId, args.groupId))
      ).map((r) => r.id);
      if (roomIds.length > 0) {
        await db
          .delete(schema.userRoomSettings)
          .where(and(eq(schema.userRoomSettings.userId, me.id), inArray(schema.userRoomSettings.roomId, roomIds)));
        await db
          .delete(schema.userRoomRead)
          .where(and(eq(schema.userRoomRead.userId, me.id), inArray(schema.userRoomRead.roomId, roomIds)));
      }
      // Sai das minhas pastas: o grupo some da lista, mas continua existindo.
      const myFolderIds = (
        await db.select({ id: schema.groupFolders.id }).from(schema.groupFolders).where(eq(schema.groupFolders.userId, me.id))
      ).map((f) => f.id);
      if (myFolderIds.length > 0) {
        await db
          .delete(schema.groupFolderItems)
          .where(
            and(
              eq(schema.groupFolderItems.groupId, args.groupId),
              inArray(schema.groupFolderItems.folderId, myFolderIds),
            ),
          );
      }
      const remaining = await db
        .select({ id: schema.members.id })
        .from(schema.members)
        .where(eq(schema.members.groupId, args.groupId));
      // 1.0.16 (Pacote 9 — P1-15): "X saiu do grupo" no canal de
      // sistema — só quando o grupo sobrevive (sem membros, o grupo
      // é apagado e a mensagem morreria junto).
      if (remaining.length > 0) {
        const groupRow = (await db.select().from(schema.groups).where(eq(schema.groups.id, args.groupId)))[0];
        if (groupRow) {
          await postSystemMessage(args.groupId, groupRow.systemChannelId ?? null, `${stripRoleSuffix(member.name)} saiu do grupo.`);
        }
      }
      if (remaining.length === 0) {
        await deleteGroupCascade(args.groupId);
      }
      return { state: await loadState(ctx, me.id) };
    },
  }),

  transferAdmin: defineAction({
    description: "Transfers the Admin role to another member: removes my Admin role and gives it to the target. Admin only; the target must be a member. Creates the Admin role when the group has none.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1), targetUserId: z.string().min(1) }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      const myMember = await requireGroupAdmin(me.id, args.groupId, "transferir o cargo de Admin");
      if (args.targetUserId === me.id) throw new Error("Você já é o admin deste grupo.");
      const targetMember = await requireMemberOfGroup(args.targetUserId, args.groupId);
      let adminRole = (
        await db
          .select()
          .from(schema.roles)
          .where(and(eq(schema.roles.groupId, args.groupId), eq(schema.roles.name, "Admin")))
      )[0];
      if (!adminRole) {
        const roleId = await insertRoleRow(args.groupId, "Admin", TAG_COLOR_TO_HEX.rose!, {
          id: `tag-admin-${Date.now()}`,
          hoist: true,
          permissions: Object.fromEntries(ROLE_PERMISSIONS.map((p) => [p, true])),
        });
        adminRole = { id: roleId, groupId: args.groupId, name: "Admin", color: TAG_COLOR_TO_HEX.rose!, position: 0, hoist: 1, mentionable: 0, permissions: ALL_PERMISSIONS_JSON };
      }
      await db
        .delete(schema.memberRoles)
        .where(
          and(
            eq(schema.memberRoles.groupId, args.groupId),
            eq(schema.memberRoles.memberId, myMember.id),
            eq(schema.memberRoles.roleId, adminRole.id),
          ),
        );
      await db
        .insert(schema.memberRoles)
        .values({ groupId: args.groupId, memberId: targetMember.id, roleId: adminRole.id })
        .onConflictDoNothing();
      // 1.0.16 (P0-2): transferir o admin vai para o registro.
      await logAudit(args.groupId, me.id, "admin_transfer", args.targetUserId, null, { memberId: targetMember.id });
      return { state: await loadState(ctx, me.id) };
    },
  }),

  createCategory: defineAction({
    description: "Creates a room category in a group. Admin or the manageChannels role permission.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      name: z.string().trim().min(1).max(30),
    }),
    response: z.object({ categoryId: z.string(), state: stateResponse }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requirePermission(me.id, args.groupId, "manageChannels", "criar categorias");
      const existing = await db.select().from(schema.roomCategories).where(eq(schema.roomCategories.groupId, args.groupId));
      const categoryId = `cat-${Date.now()}-${randomHex(4)}`;
      await db.insert(schema.roomCategories).values({
        id: categoryId,
        groupId: args.groupId,
        name: args.name,
        sort: existing.length,
        createdAt: Date.now(),
      });
      // 1.0.16 (P0-2): criar categoria vai para o registro.
      await logAudit(args.groupId, me.id, "category_create", categoryId, null, { name: args.name });
      return { categoryId, state: await loadState(ctx, me.id) };
    },
  }),

  renameCategory: defineAction({
    description: "Renames a room category. Admin or the manageChannels role permission.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      categoryId: z.string().min(1),
      name: z.string().trim().min(1).max(30),
    }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requirePermission(me.id, args.groupId, "manageChannels", "renomear categorias");
      const category = (
        await db
          .select()
          .from(schema.roomCategories)
          .where(and(eq(schema.roomCategories.groupId, args.groupId), eq(schema.roomCategories.id, args.categoryId)))
      )[0];
      if (!category) throw new Error("Categoria não encontrada neste grupo.");
      await db.update(schema.roomCategories).set({ name: args.name }).where(eq(schema.roomCategories.id, args.categoryId));
      // 1.0.16 (P0-2): renomear categoria vai para o registro.
      await logAudit(args.groupId, me.id, "category_rename", args.categoryId, null, { name: args.name });
      return { state: await loadState(ctx, me.id) };
    },
  }),

  deleteCategory: defineAction({
    description: "Deletes a room category; its rooms become uncategorized. Admin or the manageChannels role permission.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1), categoryId: z.string().min(1) }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requirePermission(me.id, args.groupId, "manageChannels", "apagar categorias");
      const category = (
        await db
          .select()
          .from(schema.roomCategories)
          .where(and(eq(schema.roomCategories.groupId, args.groupId), eq(schema.roomCategories.id, args.categoryId)))
      )[0];
      if (!category) throw new Error("Categoria não encontrada neste grupo.");
      // 1.0.16 (P0-7): as salas viram sem categoria e ficam com as
      // permissões que tinham (a cópia da categoria continua nelas);
      // sem categoria, a sincronização não significa nada.
      await db
        .update(schema.rooms)
        .set({ categoryId: null, permissionsSynced: 0 })
        .where(eq(schema.rooms.categoryId, args.categoryId));
      await db.delete(schema.categoryOverrides).where(eq(schema.categoryOverrides.categoryId, args.categoryId));
      await db.delete(schema.roomCategories).where(eq(schema.roomCategories.id, args.categoryId));
      // 1.0.16 (P0-2): apagar categoria vai para o registro.
      await logAudit(args.groupId, me.id, "category_delete", args.categoryId, null, { name: category.name });
      return { state: await loadState(ctx, me.id) };
    },
  }),

  setRoomCategory: defineAction({
    description: "Moves a room into a category (or back to uncategorized with null). Admin or the manageChannels role permission; the category must belong to the group.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      roomId: z.string().min(1),
      categoryId: z.string().nullable(),
    }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requirePermission(me.id, args.groupId, "manageChannels", "mover salas para categorias");
      const room = (
        await db
          .select()
          .from(schema.rooms)
          .where(and(eq(schema.rooms.groupId, args.groupId), eq(schema.rooms.id, args.roomId)))
      )[0];
      if (!room) throw new Error("Sala não encontrada neste grupo.");
      if (args.categoryId !== null) {
        const category = (
          await db
            .select()
            .from(schema.roomCategories)
            .where(and(eq(schema.roomCategories.groupId, args.groupId), eq(schema.roomCategories.id, args.categoryId)))
        )[0];
        if (!category) throw new Error("Categoria não encontrada neste grupo.");
      }
      // 1.0.16 (P0-7): entrar numa categoria sincroniza a sala (copia
      // as permissões da categoria); sair dela desmarca a sincronização
      // e mantém as permissões que a sala tinha.
      if (args.categoryId !== null) {
        await copyCategoryOverridesToRoom(args.categoryId, args.roomId);
        await db.update(schema.rooms).set({ categoryId: args.categoryId, permissionsSynced: 1 }).where(eq(schema.rooms.id, args.roomId));
      } else {
        await db.update(schema.rooms).set({ categoryId: null, permissionsSynced: 0 }).where(eq(schema.rooms.id, args.roomId));
      }
      // 1.0.16 (P0-2): mover sala de categoria vai para o registro.
      await logAudit(args.groupId, me.id, "channel_category", args.roomId, null, { categoryId: args.categoryId });
      return { state: await loadState(ctx, me.id) };
    },
  }),

  // -----------------------------------------------------------------------
  // Permissões por canal e por categoria (1.0.16 — P0-1/P0-7).
  //
  // As sobrescritas seguem o modelo de 3 estados do Discord (ver a
  // seção "Editar canal" da inspeção ao vivo): Negar, Padrão (herdar)
  // e Permitir. A lista é substituída inteira a cada gravação; o que
  // não vem na lista some (volta a Padrão). Quem grava precisa de
  // manageChannels (o Discord pede "Gerenciar permissões" — no FinFo
  // ela vive dentro de Gerenciar salas e categorias).
  // -----------------------------------------------------------------------
  setRoomOverrides: defineAction({
    description: "Replaces a room's permission overwrites (roles — '@everyone' or a role id — and members, each with allow/deny lists). Editing a room's overwrites marks it as not synced with its category. Admin or the manageChannels role permission.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      roomId: z.string().min(1),
      overrides: z.array(channelOverrideInput),
    }),
    response: z.object({ overrides: z.array(channelOverrideShape), state: stateResponse }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requirePermission(me.id, args.groupId, "manageChannels", "editar as permissões das salas");
      const room = (
        await db
          .select()
          .from(schema.rooms)
          .where(and(eq(schema.rooms.groupId, args.groupId), eq(schema.rooms.id, args.roomId)))
      )[0];
      if (!room) throw new Error("Sala não encontrada neste grupo.");
      await validateOverrideTargets(args.groupId, args.overrides);
      await db.delete(schema.roomOverrides).where(eq(schema.roomOverrides.roomId, args.roomId));
      for (const o of args.overrides) {
        const { allow, deny } = cleanOverrideLists(o.allow, o.deny);
        await db.insert(schema.roomOverrides).values({
          id: `ovr-${Date.now()}-${randomHex(4)}`,
          roomId: args.roomId,
          targetType: o.targetType,
          targetId: o.targetId,
          allow: JSON.stringify(allow),
          deny: JSON.stringify(deny),
        });
      }
      // Editar a permissão do canal desmarca a sincronização com a
      // categoria (regra do Discord — o canal divergiu).
      if (room.categoryId) {
        await db.update(schema.rooms).set({ permissionsSynced: 0 }).where(eq(schema.rooms.id, args.roomId));
      }
      const rows = await db.select().from(schema.roomOverrides).where(eq(schema.roomOverrides.roomId, args.roomId));
      // 1.0.16 (P0-2): mudar as permissões do canal vai para o registro.
      await logAudit(args.groupId, me.id, "channel_permissions", args.roomId, null, { overrides: args.overrides.length });
      return { overrides: overrideRowsToJson(rows), state: await loadState(ctx, me.id) };
    },
  }),

  getRoomOverrides: defineAction({
    description: "Returns a room's permission overwrites plus its category's overwrites and whether the room is synced with the category. Admin or the manageChannels role permission.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      roomId: z.string().min(1),
    }),
    response: z.object({
      overrides: z.array(channelOverrideShape),
      categoryOverrides: z.array(channelOverrideShape),
      categoryId: z.string().nullable(),
      permissionsSynced: z.boolean(),
    }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requirePermission(me.id, args.groupId, "manageChannels", "ver as permissões das salas");
      const room = (
        await db
          .select()
          .from(schema.rooms)
          .where(and(eq(schema.rooms.groupId, args.groupId), eq(schema.rooms.id, args.roomId)))
      )[0];
      if (!room) throw new Error("Sala não encontrada neste grupo.");
      const rows = await db.select().from(schema.roomOverrides).where(eq(schema.roomOverrides.roomId, args.roomId));
      const catRows = room.categoryId
        ? await db.select().from(schema.categoryOverrides).where(eq(schema.categoryOverrides.categoryId, room.categoryId))
        : [];
      return {
        overrides: overrideRowsToJson(rows),
        categoryOverrides: overrideRowsToJson(catRows),
        categoryId: room.categoryId ?? null,
        permissionsSynced: room.permissionsSynced === 1,
      };
    },
  }),

  setCategoryOverrides: defineAction({
    description: "Replaces a category's permission overwrites (same 3-state model as rooms) and propagates them to every room of the category that is still synced. Admin or the manageChannels role permission.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      categoryId: z.string().min(1),
      overrides: z.array(channelOverrideInput),
    }),
    response: z.object({ overrides: z.array(channelOverrideShape), state: stateResponse }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requirePermission(me.id, args.groupId, "manageChannels", "editar as permissões das categorias");
      const category = (
        await db
          .select()
          .from(schema.roomCategories)
          .where(and(eq(schema.roomCategories.groupId, args.groupId), eq(schema.roomCategories.id, args.categoryId)))
      )[0];
      if (!category) throw new Error("Categoria não encontrada neste grupo.");
      await validateOverrideTargets(args.groupId, args.overrides);
      await db.delete(schema.categoryOverrides).where(eq(schema.categoryOverrides.categoryId, args.categoryId));
      for (const o of args.overrides) {
        const { allow, deny } = cleanOverrideLists(o.allow, o.deny);
        await db.insert(schema.categoryOverrides).values({
          id: `ovr-${Date.now()}-${randomHex(4)}`,
          categoryId: args.categoryId,
          targetType: o.targetType,
          targetId: o.targetId,
          allow: JSON.stringify(allow),
          deny: JSON.stringify(deny),
        });
      }
      // Propagação: só os canais sincronizados herdam a mudança; os
      // que divergiram mantêm as permissões deles.
      const syncedRooms = await db
        .select({ id: schema.rooms.id })
        .from(schema.rooms)
        .where(and(eq(schema.rooms.categoryId, args.categoryId), eq(schema.rooms.permissionsSynced, 1)));
      for (const r of syncedRooms) {
        await copyCategoryOverridesToRoom(args.categoryId, r.id);
      }
      const rows = await db.select().from(schema.categoryOverrides).where(eq(schema.categoryOverrides.categoryId, args.categoryId));
      // 1.0.16 (P0-2): mudar as permissões da categoria vai para o registro.
      await logAudit(args.groupId, me.id, "category_permissions", args.categoryId, null, { overrides: args.overrides.length });
      return { overrides: overrideRowsToJson(rows), state: await loadState(ctx, me.id) };
    },
  }),

  getCategoryOverrides: defineAction({
    description: "Returns a category's permission overwrites. Admin or the manageChannels role permission.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      categoryId: z.string().min(1),
    }),
    response: z.object({ overrides: z.array(channelOverrideShape) }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requirePermission(me.id, args.groupId, "manageChannels", "ver as permissões das categorias");
      const category = (
        await db
          .select()
          .from(schema.roomCategories)
          .where(and(eq(schema.roomCategories.groupId, args.groupId), eq(schema.roomCategories.id, args.categoryId)))
      )[0];
      if (!category) throw new Error("Categoria não encontrada neste grupo.");
      const rows = await db.select().from(schema.categoryOverrides).where(eq(schema.categoryOverrides.categoryId, args.categoryId));
      return { overrides: overrideRowsToJson(rows) };
    },
  }),

  syncRoomPermissionsNow: defineAction({
    description: "Copies the category's permission overwrites into a room and marks it as synced (the 'Sincronizar agora' button of the Discord channel editor). The room must be in a category. Admin or the manageChannels role permission.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      roomId: z.string().min(1),
    }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requirePermission(me.id, args.groupId, "manageChannels", "sincronizar as permissões das salas");
      const room = (
        await db
          .select()
          .from(schema.rooms)
          .where(and(eq(schema.rooms.groupId, args.groupId), eq(schema.rooms.id, args.roomId)))
      )[0];
      if (!room) throw new Error("Sala não encontrada neste grupo.");
      if (!room.categoryId) throw new Error("A sala não está em nenhuma categoria.");
      await copyCategoryOverridesToRoom(room.categoryId, args.roomId);
      await db.update(schema.rooms).set({ permissionsSynced: 1 }).where(eq(schema.rooms.id, args.roomId));
      // 1.0.16 (P0-2): sincronizar o canal com a categoria vai para o registro.
      await logAudit(args.groupId, me.id, "channel_permissions_sync", args.roomId, null, { categoryId: room.categoryId });
      return { state: await loadState(ctx, me.id) };
    },
  }),

  setRoomMuted: defineAction({
    description: "Mutes or unmutes one room for me.",
    request: z.object({ token: z.string().min(1).max(200), roomId: z.string().min(1), muted: z.boolean() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      await requireRoomMember(me.id, args.roomId);
      await db
        .insert(schema.userRoomSettings)
        .values({ userId: me.id, roomId: args.roomId, muted: args.muted ? 1 : 0 })
        .onConflictDoUpdate({
          target: [schema.userRoomSettings.userId, schema.userRoomSettings.roomId],
          set: { muted: args.muted ? 1 : 0 },
        });
      return { ok: true as const };
    },
  }),

  markRoomRead: defineAction({
    description: "Marks one room as read for me (clears its unread badge).",
    request: z.object({ token: z.string().min(1).max(200), roomId: z.string().min(1) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      await requireRoomMember(me.id, args.roomId);
      const now = Date.now();
      await db
        .insert(schema.userRoomRead)
        .values({ userId: me.id, roomId: args.roomId, lastReadAt: now })
        .onConflictDoUpdate({
          target: [schema.userRoomRead.userId, schema.userRoomRead.roomId],
          set: { lastReadAt: now },
        });
      return { ok: true as const };
    },
  }),

  markGroupRead: defineAction({
    description: "Marks every room of a group as read for me.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      await requireGroupMember(me.id, args.groupId);
      const rooms = await db.select({ id: schema.rooms.id }).from(schema.rooms).where(eq(schema.rooms.groupId, args.groupId));
      const now = Date.now();
      for (const r of rooms) {
        await db
          .insert(schema.userRoomRead)
          .values({ userId: me.id, roomId: r.id, lastReadAt: now })
          .onConflictDoUpdate({
            target: [schema.userRoomRead.userId, schema.userRoomRead.roomId],
            set: { lastReadAt: now },
          });
      }
      return { ok: true as const };
    },
  }),

  setGroupMute: defineAction({
    description: "Mutes a group for me until a timestamp (null clears the mute).",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      mutedUntil: z.number().int().nullable(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      await requireGroupMember(me.id, args.groupId);
      await upsertGroupSettings(me.id, args.groupId, { mutedUntil: args.mutedUntil });
      return { ok: true as const };
    },
  }),

  setGroupNotifications: defineAction({
    description: "Sets my notification level for a group: all, mentions only, or none. Optionally also sets suppressRoleMentions (when true, role pings and @everyone/@here don't reach the Mentions tab of this group).",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      level: z.enum(["all", "mentions", "none"]),
      // Supressão de pings de cargo (1.0.16 — Pacote 9, P1-8):
      // opcional para compat — sem ele, só o nível muda.
      suppressRoleMentions: z.boolean().optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      await requireGroupMember(me.id, args.groupId);
      await upsertGroupSettings(me.id, args.groupId, {
        notifications: args.level,
        ...(args.suppressRoleMentions !== undefined ? { suppressRoleMentions: args.suppressRoleMentions ? 1 : 0 } : {}),
      });
      return { ok: true as const };
    },
  }),

  setHideMutedChannels: defineAction({
    description: "Hides or shows muted channels of a group for me.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1), hide: z.boolean() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      await requireGroupMember(me.id, args.groupId);
      await upsertGroupSettings(me.id, args.groupId, { hideMutedChannels: args.hide ? 1 : 0 });
      return { ok: true as const };
    },
  }),

  createEvent: defineAction({
    description: "Creates a group event (name, optional room and description, start in the future). Any member can create one. kind is voice (default, in a voice room), stage (in a stage room) or external (needs a location); coverImage is an http(s) URL or embedded image.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      roomId: z.string().nullable().optional(),
      name: z.string().trim().min(1).max(80),
      description: z.string().trim().max(500).optional(),
      startsAt: z.number().int(),
      kind: z.enum(["voice", "stage", "external"]).optional(),
      location: z.string().trim().max(120).optional(),
      coverImage: z.string().max(2000).optional(),
    }),
    response: z.object({ eventId: z.string(), state: stateResponse }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requireGroupMember(me.id, args.groupId);
      if (args.startsAt <= Date.now()) throw new Error("O evento precisa começar no futuro.");
      const kind = args.kind ?? "voice";
      if (kind === "external" && !args.location?.trim()) throw new Error("Evento externo precisa de um local.");
      if (kind !== "external" && args.location?.trim()) throw new Error("O local só vale para evento externo.");
      if (args.coverImage && !/^https?:\/\//.test(args.coverImage) && !args.coverImage.startsWith("data:image/")) {
        throw new Error("A capa precisa ser uma URL http(s) ou uma imagem embutida.");
      }
      const roomId = args.roomId ?? null;
      if (roomId !== null) {
        const room = (
          await db
            .select()
            .from(schema.rooms)
            .where(and(eq(schema.rooms.groupId, args.groupId), eq(schema.rooms.id, roomId)))
        )[0];
        if (!room) throw new Error("Sala não encontrada neste grupo.");
      }
      const eventId = `evt-${Date.now()}-${randomHex(4)}`;
      await db.insert(schema.groupEvents).values({
        id: eventId,
        groupId: args.groupId,
        roomId,
        name: args.name,
        description: args.description ?? "",
        startsAt: args.startsAt,
        createdBy: me.id,
        createdAt: Date.now(),
        kind,
        coverImage: args.coverImage ?? null,
        location: args.location?.trim() ?? null,
      });
      return { eventId, state: await loadState(ctx, me.id) };
    },
  }),

  deleteEvent: defineAction({
    description: "Deletes a group event (and its RSVPs). The creator or a group admin can do it.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1), eventId: z.string().min(1) }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requireGroupMember(me.id, args.groupId);
      const event = (
        await db
          .select()
          .from(schema.groupEvents)
          .where(and(eq(schema.groupEvents.groupId, args.groupId), eq(schema.groupEvents.id, args.eventId)))
      )[0];
      if (!event) throw new Error("Evento não encontrado neste grupo.");
      if (event.createdBy !== me.id && !(await isGroupAdmin(me.id, args.groupId)) && !(await isAppAdmin(me.id))) {
        throw new Error("Só quem criou o evento ou o admin pode apagá-lo.");
      }
      await db.delete(schema.eventRsvps).where(eq(schema.eventRsvps.eventId, args.eventId));
      await db.delete(schema.groupEvents).where(eq(schema.groupEvents.id, args.eventId));
      return { state: await loadState(ctx, me.id) };
    },
  }),

  rsvpEvent: defineAction({
    description: "RSVPs to a group event (going or interested); 'none' removes the RSVP. Only group members can RSVP.",
    request: z.object({
      token: z.string().min(1).max(200),
      eventId: z.string().min(1),
      status: z.enum(["going", "interested", "none"]),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      const event = (await db.select().from(schema.groupEvents).where(eq(schema.groupEvents.id, args.eventId)))[0];
      if (!event) throw new Error("Evento não encontrado.");
      await requireGroupMember(me.id, event.groupId);
      if (args.status === "none") {
        await db
          .delete(schema.eventRsvps)
          .where(and(eq(schema.eventRsvps.eventId, args.eventId), eq(schema.eventRsvps.userId, me.id)));
      } else {
        await db
          .insert(schema.eventRsvps)
          .values({ eventId: args.eventId, userId: me.id, status: args.status })
          .onConflictDoUpdate({
            target: [schema.eventRsvps.eventId, schema.eventRsvps.userId],
            set: { status: args.status },
          });
      }
      return { ok: true as const };
    },
  }),

  reportServer: defineAction({
    description: "Reports a group to the moderators (reason + optional details). Any member can report.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      reason: z.string().trim().min(1).max(80),
      details: z.string().trim().max(500).optional(),
    }),
    response: z.object({ ok: z.literal(true), reportId: z.string() }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requireGroupMember(me.id, args.groupId);
      const reportId = `rep-${Date.now()}-${randomHex(4)}`;
      await db.insert(schema.serverReports).values({
        id: reportId,
        groupId: args.groupId,
        reporterId: me.id,
        reason: args.reason,
        details: args.details ?? "",
        status: "open",
        createdAt: Date.now(),
      });
      return { ok: true as const, reportId };
    },
  }),

  listServerReports: defineAction({
    description: "Lists a group's reports (newest first). Admin only.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1) }),
    response: z.object({
      reports: z.array(
        z.object({
          id: z.string(),
          reporterId: z.string(),
          reporterName: z.string(),
          reason: z.string(),
          details: z.string(),
          status: z.string(),
          createdAt: z.number(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      await requireGroupAdmin(me.id, args.groupId, "ver as denúncias do grupo");
      const rows = await db
        .select()
        .from(schema.serverReports)
        .where(eq(schema.serverReports.groupId, args.groupId))
        .orderBy(desc(schema.serverReports.createdAt));
      const users = await db.select({ id: schema.users.id, displayName: schema.users.displayName }).from(schema.users);
      const nameById = new Map(users.map((u) => [u.id, u.displayName]));
      return {
        reports: rows.map((r) => ({
          id: r.id,
          reporterId: r.reporterId,
          reporterName: nameById.get(r.reporterId) ?? r.reporterId,
          reason: r.reason,
          details: r.details,
          status: r.status,
          createdAt: r.createdAt,
        })),
      };
    },
  }),

  resolveServerReport: defineAction({
    description: "Resolves or dismisses a group's report. Admin only.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      reportId: z.string().min(1),
      status: z.enum(["resolved", "dismissed"]),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      await requireGroupAdmin(me.id, args.groupId, "resolver as denúncias do grupo");
      const report = (
        await db
          .select()
          .from(schema.serverReports)
          .where(and(eq(schema.serverReports.groupId, args.groupId), eq(schema.serverReports.id, args.reportId)))
      )[0];
      if (!report) throw new Error("Denúncia não encontrada neste grupo.");
      await db.update(schema.serverReports).set({ status: args.status }).where(eq(schema.serverReports.id, args.reportId));
      // 1.0.16 (P0-2): resolver/dispensar denúncia vai para o registro.
      await logAudit(args.groupId, me.id, "report_resolve", args.reportId, null, { status: args.status, reason: report.reason });
      return { ok: true as const };
    },
  }),

  createGroupFolder: defineAction({
    description: "Creates a group folder for me (organizes my group list). Optional color (hex #rrggbb) tints the folder button on the rail.",
    request: z.object({
      token: z.string().min(1).max(200),
      name: z.string().trim().min(1).max(30),
      color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/, "A cor da pasta precisa ser hex (#rrggbb).")
        .nullable()
        .optional(),
    }),
    response: z.object({ folderId: z.string() }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      const existing = await db.select().from(schema.groupFolders).where(eq(schema.groupFolders.userId, me.id));
      const folderId = `fld-${Date.now()}-${randomHex(4)}`;
      await db.insert(schema.groupFolders).values({
        id: folderId,
        userId: me.id,
        name: args.name,
        sort: existing.length,
        createdAt: Date.now(),
        // Cor da pasta (1.0.16 — Pacote 10, P1-16).
        color: args.color ?? null,
      });
      return { folderId };
    },
  }),

  setGroupFolderColor: defineAction({
    description: "Sets or clears the color of one of my group folders (hex #rrggbb, or null for the default gray). Only the owner can do it.",
    request: z.object({
      token: z.string().min(1).max(200),
      folderId: z.string().min(1),
      color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/, "A cor da pasta precisa ser hex (#rrggbb).")
        .nullable(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      const folder = (
        await db
          .select()
          .from(schema.groupFolders)
          .where(and(eq(schema.groupFolders.id, args.folderId), eq(schema.groupFolders.userId, me.id)))
      )[0];
      if (!folder) throw new Error("Pasta não encontrada.");
      await db.update(schema.groupFolders).set({ color: args.color }).where(eq(schema.groupFolders.id, args.folderId));
      return { ok: true as const };
    },
  }),

  markFolderRead: defineAction({
    description: "Marks every room of every group in one of my folders as read (clears the folder's unread badge). Only the owner can do it.",
    request: z.object({ token: z.string().min(1).max(200), folderId: z.string().min(1) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      const folder = (
        await db
          .select()
          .from(schema.groupFolders)
          .where(and(eq(schema.groupFolders.id, args.folderId), eq(schema.groupFolders.userId, me.id)))
      )[0];
      if (!folder) throw new Error("Pasta não encontrada.");
      const items = await db.select().from(schema.groupFolderItems).where(eq(schema.groupFolderItems.folderId, args.folderId));
      const groupIds = items.map((i) => i.groupId);
      if (groupIds.length === 0) return { ok: true as const };
      const rooms = await db.select({ id: schema.rooms.id }).from(schema.rooms).where(inArray(schema.rooms.groupId, groupIds));
      const now = Date.now();
      for (const r of rooms) {
        await db
          .insert(schema.userRoomRead)
          .values({ userId: me.id, roomId: r.id, lastReadAt: now })
          .onConflictDoUpdate({
            target: [schema.userRoomRead.userId, schema.userRoomRead.roomId],
            set: { lastReadAt: now },
          });
      }
      return { ok: true as const };
    },
  }),

  renameGroupFolder: defineAction({
    description: "Renames one of my group folders. Only the owner can do it.",
    request: z.object({ token: z.string().min(1).max(200), folderId: z.string().min(1), name: z.string().trim().min(1).max(30) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      const folder = (
        await db
          .select()
          .from(schema.groupFolders)
          .where(and(eq(schema.groupFolders.id, args.folderId), eq(schema.groupFolders.userId, me.id)))
      )[0];
      if (!folder) throw new Error("Pasta não encontrada.");
      await db.update(schema.groupFolders).set({ name: args.name }).where(eq(schema.groupFolders.id, args.folderId));
      return { ok: true as const };
    },
  }),

  deleteGroupFolder: defineAction({
    description: "Deletes one of my group folders (its items go away; the groups keep existing, without a folder). Only the owner can do it.",
    request: z.object({ token: z.string().min(1).max(200), folderId: z.string().min(1) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      const folder = (
        await db
          .select()
          .from(schema.groupFolders)
          .where(and(eq(schema.groupFolders.id, args.folderId), eq(schema.groupFolders.userId, me.id)))
      )[0];
      if (!folder) throw new Error("Pasta não encontrada.");
      await db.delete(schema.groupFolderItems).where(eq(schema.groupFolderItems.folderId, args.folderId));
      await db.delete(schema.groupFolders).where(eq(schema.groupFolders.id, args.folderId));
      return { ok: true as const };
    },
  }),

  moveGroupToFolder: defineAction({
    description: "Moves a group into one of my folders (null removes it from any folder). I must be a member of the group and the folder (when given) must be mine.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      folderId: z.string().nullable(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      await requireGroupMember(me.id, args.groupId);
      if (args.folderId !== null) {
        const folder = (
          await db
            .select()
            .from(schema.groupFolders)
            .where(and(eq(schema.groupFolders.id, args.folderId), eq(schema.groupFolders.userId, me.id)))
        )[0];
        if (!folder) throw new Error("Pasta não encontrada.");
      }
      // Sai de qualquer pasta anterior (só as minhas).
      const myFolderIds = (
        await db.select({ id: schema.groupFolders.id }).from(schema.groupFolders).where(eq(schema.groupFolders.userId, me.id))
      ).map((f) => f.id);
      if (myFolderIds.length > 0) {
        await db
          .delete(schema.groupFolderItems)
          .where(
            and(eq(schema.groupFolderItems.groupId, args.groupId), inArray(schema.groupFolderItems.folderId, myFolderIds)),
          );
      }
      if (args.folderId !== null) {
        const siblings = await db
          .select()
          .from(schema.groupFolderItems)
          .where(eq(schema.groupFolderItems.folderId, args.folderId));
        await db.insert(schema.groupFolderItems).values({
          folderId: args.folderId,
          groupId: args.groupId,
          sort: siblings.length,
        });
      }
      return { ok: true as const };
    },
  }),

  requestStream: defineAction({
    description: "Asks another user to stream (go live): they get a stream-request notification. The target must share a group with me or be my friend, and must not have blocked me.",
    request: z.object({
      token: z.string().min(1).max(200),
      targetUserId: z.string().min(1),
      groupId: z.string().optional(),
      roomId: z.string().optional(),
    }),
    response: z.object({ ok: z.literal(true), notificationId: z.string() }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      const target = await requireTargetUser(args.targetUserId);
      if (target.id === me.id) throw new Error("Você não pode pedir uma transmissão para si mesmo.");
      await requireNotBlockedBy(target.id, me.id);
      const myGroups = new Set(
        (await db.select({ groupId: schema.members.groupId }).from(schema.members).where(eq(schema.members.userId, me.id))).map(
          (r) => r.groupId,
        ),
      );
      const targetGroups = await db
        .select({ groupId: schema.members.groupId })
        .from(schema.members)
        .where(eq(schema.members.userId, target.id));
      const sharesGroup = targetGroups.some((r) => myGroups.has(r.groupId));
      let isFriend = false;
      if (!sharesGroup) {
        const rows = await db
          .select()
          .from(schema.friendships)
          .where(
            or(
              and(
                eq(schema.friendships.requesterId, me.id),
                eq(schema.friendships.addresseeId, target.id),
                eq(schema.friendships.status, "accepted"),
              ),
              and(
                eq(schema.friendships.requesterId, target.id),
                eq(schema.friendships.addresseeId, me.id),
                eq(schema.friendships.status, "accepted"),
              ),
            ),
          );
        isFriend = rows.length > 0;
      }
      if (!sharesGroup && !isFriend) {
        throw new Error("Vocês precisam compartilhar um grupo ou serem amigos para pedir uma transmissão.");
      }
      const payload: Record<string, unknown> = { fromUserId: me.id, fromName: me.displayName };
      if (args.groupId !== undefined) payload.groupId = args.groupId;
      if (args.roomId !== undefined) payload.roomId = args.roomId;
      const notificationId = await createNotification(target.id, "stream-request", payload);
      return { ok: true as const, notificationId };
    },
  }),

  respondStreamRequest: defineAction({
    description: "Accepts or declines a stream request notification. Only the notification owner can answer it, and only while it is pending.",
    request: z.object({ token: z.string().min(1).max(200), notificationId: z.string().min(1), accept: z.boolean() }),
    response: z.object({
      ok: z.literal(true),
      payload: z.object({
        fromUserId: z.string(),
        fromName: z.string(),
        groupId: z.string().optional(),
        roomId: z.string().optional(),
      }),
    }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      const row = (await db.select().from(schema.notifications).where(eq(schema.notifications.id, args.notificationId)))[0];
      if (!row || row.userId !== me.id) throw new Error("Notificação não encontrada.");
      if (row.kind !== "stream-request") throw new Error("Esta notificação não é um pedido de transmissão.");
      if (row.status !== "pending") throw new Error("Este pedido já foi respondido.");
      await db
        .update(schema.notifications)
        .set({ status: args.accept ? "accepted" : "declined", readAt: Date.now() })
        .where(eq(schema.notifications.id, args.notificationId));
      let parsed: { fromUserId?: unknown; fromName?: unknown; groupId?: unknown; roomId?: unknown } = {};
      try {
        parsed = JSON.parse(row.payload) as typeof parsed;
      } catch {
        parsed = {};
      }
      const payload: { fromUserId: string; fromName: string; groupId?: string; roomId?: string } = {
        fromUserId: typeof parsed.fromUserId === "string" ? parsed.fromUserId : "",
        fromName: typeof parsed.fromName === "string" ? parsed.fromName : "",
      };
      if (typeof parsed.groupId === "string") payload.groupId = parsed.groupId;
      if (typeof parsed.roomId === "string") payload.roomId = parsed.roomId;
      return { ok: true as const, payload };
    },
  }),

  listNotifications: defineAction({
    description: "Lists my pending notifications, newest first (max 20).",
    request: z.object({ token: z.string().min(1).max(200) }),
    response: z.object({
      notifications: z.array(
        z.object({
          id: z.string(),
          kind: z.string(),
          payload: z.string(),
          status: z.string(),
          createdAt: z.number(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      return { notifications: await pendingNotifications(me.id) };
    },
  }),

  startCall: defineAction({
    description: "Starts a 1:1 call: creates a ringing call and a call-invite notification for the other user. A ringing/accepted call between the two of us is reused instead of duplicated. The other user must not have blocked me.",
    request: z.object({ token: z.string().min(1).max(200), targetUserId: z.string().min(1) }),
    response: z.object({ callId: z.string() }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      const target = await requireTargetUser(args.targetUserId);
      if (target.id === me.id) throw new Error("Você não pode ligar para si mesmo.");
      await requireNotBlockedBy(target.id, me.id);
      // 1.0.7.1: igual ao requestStream — só liga para quem compartilha
      // um grupo comigo ou é meu amigo (antes bastava adivinhar o userId
      // e a vítima recebia convites sem fim, que nunca expiravam).
      const myGroups = new Set(
        (await db.select({ groupId: schema.members.groupId }).from(schema.members).where(eq(schema.members.userId, me.id))).map(
          (r) => r.groupId,
        ),
      );
      const targetGroups = await db
        .select({ groupId: schema.members.groupId })
        .from(schema.members)
        .where(eq(schema.members.userId, target.id));
      const sharesGroup = targetGroups.some((r) => myGroups.has(r.groupId));
      let isFriend = false;
      if (!sharesGroup) {
        const rows = await db
          .select()
          .from(schema.friendships)
          .where(
            or(
              and(
                eq(schema.friendships.requesterId, me.id),
                eq(schema.friendships.addresseeId, target.id),
                eq(schema.friendships.status, "accepted"),
              ),
              and(
                eq(schema.friendships.requesterId, target.id),
                eq(schema.friendships.addresseeId, me.id),
                eq(schema.friendships.status, "accepted"),
              ),
            ),
          );
        isFriend = rows.length > 0;
      }
      if (!sharesGroup && !isFriend) {
        throw new Error("Vocês precisam compartilhar um grupo ou serem amigos para ligar.");
      }
      let existing = (
        await db
          .select()
          .from(schema.calls)
          .where(
            and(
              or(
                and(eq(schema.calls.callerId, me.id), eq(schema.calls.calleeId, target.id)),
                and(eq(schema.calls.callerId, target.id), eq(schema.calls.calleeId, me.id)),
              ),
              inArray(schema.calls.status, ["ringing", "accepted"]),
            ),
          )
      )[0];
      // 1.0.7.1: um ringing morto (> 60 s) expira antes de reutilizar —
      // senão o segundo telefonema devolvia a mesma chamada esquecida e
      // o outro lado nunca recebia um novo convite.
      if (existing && existing.status === "ringing") {
        await expireStaleRinging(existing.id);
        existing = (
          await db.select().from(schema.calls).where(eq(schema.calls.id, existing.id))
        )[0];
      }
      if (existing && (existing.status === "ringing" || existing.status === "accepted")) {
        return { callId: existing.id };
      }
      const callId = `call-${Date.now()}-${randomHex(4)}`;
      await db.insert(schema.calls).values({
        id: callId,
        callerId: me.id,
        calleeId: target.id,
        status: "ringing",
        createdAt: Date.now(),
        endedAt: null,
      });
      await createNotification(target.id, "call-invite", {
        callId,
        fromUserId: me.id,
        fromName: me.displayName,
      });
      return { callId };
    },
  }),

  respondCall: defineAction({
    description: "Accepts or declines an incoming 1:1 call. Only the callee can answer, and only while it is ringing.",
    request: z.object({ token: z.string().min(1).max(200), callId: z.string().min(1), accept: z.boolean() }),
    response: z.object({ ok: z.literal(true), status: z.enum(["accepted", "declined"]) }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      const call = (await db.select().from(schema.calls).where(eq(schema.calls.id, args.callId)))[0];
      if (!call) throw new Error("Chamada não encontrada.");
      if (call.calleeId !== me.id) throw new Error("Só quem recebeu a chamada pode respondê-la.");
      // 1.0.7.1: ringing expira após 60 s sem resposta.
      await expireStaleRinging(call.id);
      const fresh = (await db.select().from(schema.calls).where(eq(schema.calls.id, args.callId)))[0];
      if (!fresh || fresh.status !== "ringing") throw new Error("A chamada expirou ou já foi respondida.");
      const status: "accepted" | "declined" = args.accept ? "accepted" : "declined";
      await db
        .update(schema.calls)
        .set({ status, endedAt: args.accept ? null : Date.now() })
        .where(eq(schema.calls.id, args.callId));
      return { ok: true as const, status };
    },
  }),

  endCall: defineAction({
    description: "Ends a 1:1 call (caller or callee). Best-effort: sends a call-end signal to the other party's voice peer in the call room and removes the call's voice participants.",
    request: z.object({ token: z.string().min(1).max(200), callId: z.string().min(1) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      const call = (await db.select().from(schema.calls).where(eq(schema.calls.id, args.callId)))[0];
      if (!call) throw new Error("Chamada não encontrada.");
      if (call.callerId !== me.id && call.calleeId !== me.id) {
        throw new Error("Você não participa desta chamada.");
      }
      await db
        .update(schema.calls)
        .set({ status: "ended", endedAt: Date.now() })
        .where(eq(schema.calls.id, args.callId));
      // Sinal de fim para o outro lado (best-effort: só quando os dois
      // peers estão na sala da chamada com user_id gravado).
      const roomId = `call-${args.callId}`;
      const otherId = call.callerId === me.id ? call.calleeId : call.callerId;
      const peers = await db.select().from(schema.voiceParticipants).where(eq(schema.voiceParticipants.roomId, roomId));
      const myPeer = peers.find((p) => p.userId === me.id);
      const otherPeer = peers.find((p) => p.userId === otherId);
      await db.delete(schema.voiceParticipants).where(eq(schema.voiceParticipants.roomId, roomId));
      // 1.0.7.1: os sinais antigos da sala da chamada não têm mais
      // leitor — sem isto viravam órfãos para sempre (o poll nunca os
      // apaga). A limpeza vem ANTES do insert do call-end: apagar
      // depois apagaria o próprio sinal de fim e o outro lado nunca
      // saberia que a chamada acabou.
      await db.delete(schema.voiceSignals).where(eq(schema.voiceSignals.roomId, roomId));
      if (myPeer && otherPeer) {
        await db.insert(schema.voiceSignals).values({
          roomId,
          fromPeer: "server",
          toPeer: otherPeer.peerId,
          kind: "call-end",
          payload: "{}",
          createdAt: Date.now(),
        });
        notifySignal(roomId, otherPeer.peerId);
      }
      bumpPresence(roomId);
      return { ok: true as const };
    },
  }),

  moveVoiceUser: defineAction({
    description: "Moves another user to a different voice room of the group (or disconnects them with null): inserts a move/disconnect signal in their current voice room, addressed to their peer. Admin or tag-edit permission; the target must be in a voice room of this group.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      targetUserId: z.string().min(1),
      toRoomId: z.string().nullable(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      await requirePermission(me.id, args.groupId, "moveMembers", "mover ou desconectar membros da voz");
      const roomIds = (
        await db.select({ id: schema.rooms.id }).from(schema.rooms).where(eq(schema.rooms.groupId, args.groupId))
      ).map((r) => r.id);
      if (roomIds.length === 0) throw new Error("O usuário não está em nenhuma sala de voz deste grupo.");
      const current = (
        await db
          .select()
          .from(schema.voiceParticipants)
          .where(
            and(
              eq(schema.voiceParticipants.userId, args.targetUserId),
              inArray(schema.voiceParticipants.roomId, roomIds),
            ),
          )
      )[0];
      if (!current) throw new Error("O usuário não está em nenhuma sala de voz deste grupo.");
      if (args.toRoomId !== null && !roomIds.includes(args.toRoomId)) {
        throw new Error("Sala de destino não encontrada neste grupo.");
      }
      await db.insert(schema.voiceSignals).values({
        roomId: current.roomId,
        fromPeer: "server",
        toPeer: current.peerId,
        kind: args.toRoomId === null ? "disconnect" : "move",
        payload: args.toRoomId === null ? "{}" : JSON.stringify({ toRoomId: args.toRoomId }),
        createdAt: Date.now(),
      });
      // 1.0.7.1: o move/disconnect passa a ter efeito no servidor — a
      // execução não depende mais só do cliente do alvo obedecer o
      // sinal (cliente modificado ou offline ignorava e o alvo ficava
      // listado na sala antiga para sempre). Desconectar apaga a
      // presença; mover troca a sala da linha (a transmissão não viaja
      // junto — sharing zera e o alvo pode transmitir de novo).
      await db
        .delete(schema.voiceParticipants)
        .where(and(eq(schema.voiceParticipants.roomId, current.roomId), eq(schema.voiceParticipants.peerId, current.peerId)));
      if (args.toRoomId !== null) {
        await db.insert(schema.voiceParticipants).values({
          roomId: args.toRoomId,
          peerId: current.peerId,
          displayName: current.displayName,
          pawn: current.pawn,
          muted: current.muted,
          sharing: 0,
          lastSeen: Date.now(),
          userId: current.userId,
        });
      } else {
        // Desconectado pelo admin (1.0.9): membro temporário sem cargo é
        // expulso do grupo, igual ao voiceLeave.
        await expelTemporaryMember(args.targetUserId, args.groupId);
      }
      clearJoined(current.roomId, current.peerId);
      notifySignal(current.roomId, current.peerId);
      bumpPresence(current.roomId);
      if (args.toRoomId !== null) bumpPresence(args.toRoomId);
      // 1.0.16 (P0-2): mover/desconectar na voz vai para o registro.
      await logAudit(args.groupId, me.id, "member_voice_move", args.targetUserId, null, {
        fromRoomId: current.roomId,
        toRoomId: args.toRoomId,
      });
      return { ok: true as const };
    },
  }),

  inviteUserToGroup: defineAction({
    description: "Invites another user to a group with a private message containing the invite link. I must be a member; the target must not have blocked me.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1), targetUserId: z.string().min(1) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      await requireGroupMember(me.id, args.groupId);
      const target = await requireTargetUser(args.targetUserId);
      await requireNotBlockedBy(target.id, me.id);
      const group = (await db.select().from(schema.groups).where(eq(schema.groups.id, args.groupId)))[0];
      if (!group) throw new Error("Grupo não encontrado.");
      const link = `${publicOrigin()}/invite/${group.inviteCode}`;
      const peerId = await invitePvPeerId(me.id, target.id);
      await sendServerPv(me.id, peerId, `Entra no meu grupo "${group.name}": ${link}`);
      return { ok: true as const };
    },
  }),

  dismissNotification: defineAction({
    description: "Dismisses one of my notifications (status dismissed). Only the owner can dismiss it.",
    request: z.object({ token: z.string().min(1).max(200), notificationId: z.string().min(1) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      const row = (await db.select().from(schema.notifications).where(eq(schema.notifications.id, args.notificationId)))[0];
      if (!row || row.userId !== me.id) throw new Error("Notificação não encontrada.");
      await db
        .update(schema.notifications)
        .set({ status: "dismissed", readAt: Date.now() })
        .where(eq(schema.notifications.id, args.notificationId));
      return { ok: true as const };
    },
  }),

  // -----------------------------------------------------------------------
  // PACOTE 9 da 1.0.16 — P1-1 Onboarding (arts. 67/68).
  // -----------------------------------------------------------------------

  setOnboarding: defineAction({
    description: "Configures a group's onboarding: default channels + customization questions whose answers grant channels and/or roles. Requires Manage Server + Manage Roles (or admin). Replaces the whole configuration; answers to removed questions are pruned, the rest is kept.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      defaultChannels: z.array(z.string()).max(50).default([]),
      questions: z
        .array(
          z.object({
            id: z.string().optional(),
            question: z.string().trim().min(1).max(200),
            askBeforeJoin: z.boolean().default(true),
            allowMultiple: z.boolean().default(false),
            required: z.boolean().default(false),
            answers: z
              .array(
                z.object({
                  id: z.string().optional(),
                  label: z.string().trim().min(1).max(100),
                  emoji: z.string().max(8).default(""),
                  channelIds: z.array(z.string()).default([]),
                  roleIds: z.array(z.string()).default([]),
                }),
              )
              .min(1)
              .max(6),
          }),
        )
        .max(10)
        .default([]),
    }),
    response: z.object({ defaultChannels: z.array(z.string()), questions: z.array(onboardingQuestionShape) }),
    async handler(ctx, args) {
      void ctx;
      const me = await requireUser(ctx, args.token);
      await requireOnboardingManage(me.id, args.groupId);
      const group = (await db.select().from(schema.groups).where(eq(schema.groups.id, args.groupId)))[0];
      if (!group) throw new Error("Grupo não encontrado.");
      // Validação: canais têm que ser salas de texto do grupo; cargos
      // têm que existir no grupo. O FinFo NÃO impõe o mínimo de 7
      // canais padrão do Discord (grupos pequenos teriam que inventar
      // canais) — documentado na migração 0033.
      const rooms = await db.select().from(schema.rooms).where(eq(schema.rooms.groupId, args.groupId));
      const textRoomIds = new Set(rooms.filter((r) => r.type === "text" || r.type === "announcement" || r.type === "forum").map((r) => r.id));
      for (const c of args.defaultChannels) {
        if (!textRoomIds.has(c)) throw new Error("Canal padrão inválido: precisa ser uma sala de texto deste grupo.");
      }
      const roleIds = new Set(
        (await db.select({ id: schema.roles.id }).from(schema.roles).where(eq(schema.roles.groupId, args.groupId))).map((r) => r.id),
      );
      for (const q of args.questions) {
        for (const a of q.answers) {
          for (const c of a.channelIds) {
            if (!textRoomIds.has(c)) throw new Error(`Resposta "${a.label}": canal inválido — precisa ser uma sala de texto deste grupo.`);
          }
          for (const r of a.roleIds) {
            if (!roleIds.has(r)) throw new Error(`Resposta "${a.label}": cargo inválido neste grupo.`);
          }
          if (a.channelIds.length === 0 && a.roleIds.length === 0) {
            throw new Error(`Resposta "${a.label}": precisa atribuir ao menos um canal ou um cargo.`);
          }
        }
      }
      const now = Date.now();
      const existing = await db
        .select()
        .from(schema.onboardingQuestions)
        .where(eq(schema.onboardingQuestions.groupId, args.groupId));
      const existingIds = new Set(existing.map((q) => q.id));
      const newIds = new Set(args.questions.map((q) => q.id).filter((id): id is string => !!id));
      // Apaga perguntas removidas (e as respostas + respostas dadas a elas).
      for (const q of existing) {
        if (newIds.has(q.id)) continue;
        await db.delete(schema.onboardingAnswers).where(eq(schema.onboardingAnswers.questionId, q.id));
        await db.delete(schema.onboardingQuestions).where(eq(schema.onboardingQuestions.id, q.id));
        await db.delete(schema.onboardingResponses).where(eq(schema.onboardingResponses.questionId, q.id));
      }
      const survivingAnswerIds = new Set<string>();
      for (let qi = 0; qi < args.questions.length; qi++) {
        const q = args.questions[qi]!;
        const qid = q.id && existingIds.has(q.id) ? q.id : `onb-q-${now}-${randomHex(4)}`;
        if (q.id && existingIds.has(q.id)) {
          await db
            .update(schema.onboardingQuestions)
            .set({
              question: q.question,
              askBeforeJoin: q.askBeforeJoin ? 1 : 0,
              allowMultiple: q.allowMultiple ? 1 : 0,
              required: q.required ? 1 : 0,
              position: qi,
            })
            .where(eq(schema.onboardingQuestions.id, qid));
        } else {
          await db.insert(schema.onboardingQuestions).values({
            id: qid,
            groupId: args.groupId,
            question: q.question,
            askBeforeJoin: q.askBeforeJoin ? 1 : 0,
            allowMultiple: q.allowMultiple ? 1 : 0,
            required: q.required ? 1 : 0,
            position: qi,
            createdAt: now,
          });
        }
        const oldAnswers = await db
          .select()
          .from(schema.onboardingAnswers)
          .where(eq(schema.onboardingAnswers.questionId, qid));
        const oldAnswerIds = new Set(oldAnswers.map((a) => a.id));
        const newAnswerIds = new Set(q.answers.map((a) => a.id).filter((id): id is string => !!id));
        for (const a of oldAnswers) {
          if (newAnswerIds.has(a.id)) continue;
          await db.delete(schema.onboardingAnswers).where(eq(schema.onboardingAnswers.id, a.id));
        }
        for (let ai = 0; ai < q.answers.length; ai++) {
          const a = q.answers[ai]!;
          const aid = a.id && oldAnswerIds.has(a.id) ? a.id : `onb-a-${now}-${randomHex(4)}`;
          survivingAnswerIds.add(aid);
          if (a.id && oldAnswerIds.has(a.id)) {
            await db
              .update(schema.onboardingAnswers)
              .set({
                label: a.label,
                emoji: a.emoji,
                channelIds: JSON.stringify(a.channelIds),
                roleIds: JSON.stringify(a.roleIds),
                position: ai,
              })
              .where(eq(schema.onboardingAnswers.id, aid));
          } else {
            await db.insert(schema.onboardingAnswers).values({
              id: aid,
              questionId: qid,
              label: a.label,
              emoji: a.emoji,
              channelIds: JSON.stringify(a.channelIds),
              roleIds: JSON.stringify(a.roleIds),
              position: ai,
            });
          }
        }
      }
      // Poda respostas dadas que apontam para respostas apagadas.
      const responses = await db
        .select()
        .from(schema.onboardingResponses)
        .where(eq(schema.onboardingResponses.groupId, args.groupId));
      for (const r of responses) {
        const kept = parseStringArray(r.answerIds).filter((id) => survivingAnswerIds.has(id));
        if (kept.length === parseStringArray(r.answerIds).length) continue;
        if (kept.length === 0) {
          await db
            .delete(schema.onboardingResponses)
            .where(
              and(
                eq(schema.onboardingResponses.groupId, args.groupId),
                eq(schema.onboardingResponses.userId, r.userId),
                eq(schema.onboardingResponses.questionId, r.questionId),
              ),
            );
        } else {
          await db
            .update(schema.onboardingResponses)
            .set({ answerIds: JSON.stringify(kept) })
            .where(
              and(
                eq(schema.onboardingResponses.groupId, args.groupId),
                eq(schema.onboardingResponses.userId, r.userId),
                eq(schema.onboardingResponses.questionId, r.questionId),
              ),
            );
        }
      }
      await db
        .update(schema.groups)
        .set({ defaultChannels: JSON.stringify(args.defaultChannels) })
        .where(eq(schema.groups.id, args.groupId));
      await logAudit(args.groupId, me.id, "onboarding_set", null, null, {
        defaultChannels: args.defaultChannels,
        questionCount: args.questions.length,
      });
      const fresh = await onboardingOf(args.groupId);
      return { defaultChannels: fresh.defaultChannels, questions: fresh.questions };
    },
  }),

  listOnboarding: defineAction({
    description: "Lists a group's onboarding configuration with my answers. Group members only.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1) }),
    response: z.object({
      defaultChannels: z.array(z.string()),
      questions: z.array(onboardingQuestionShape.extend({ myAnswerIds: z.array(z.string()) })),
    }),
    async handler(ctx, args) {
      void ctx;
      const me = await requireUser(ctx, args.token);
      await requireGroupMember(me.id, args.groupId);
      const fresh = await onboardingOf(args.groupId);
      const mine = await db
        .select()
        .from(schema.onboardingResponses)
        .where(and(eq(schema.onboardingResponses.groupId, args.groupId), eq(schema.onboardingResponses.userId, me.id)));
      const mineByQ = new Map(mine.map((r) => [r.questionId, parseStringArray(r.answerIds)]));
      return {
        defaultChannels: fresh.defaultChannels,
        questions: fresh.questions.map((q) => ({ ...q, myAnswerIds: mineByQ.get(q.id) ?? [] })),
      };
    },
  }),

  submitOnboarding: defineAction({
    description: "Answers onboarding questions (at join time or later, in 'Canais e Cargos'). The chosen answers grant their channels and roles; un-chosen previous grants are removed. Required 'ask before join' questions are what make myOnboardingPending true until answered — the client blocks finishing the flow without them, the server does not block chat.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      answers: z
        .array(z.object({ questionId: z.string().min(1), answerIds: z.array(z.string()).max(6) }))
        .max(20)
        .default([]),
    }),
    response: z.object({ state: stateResponse }),
    async handler(ctx, args) {
      const me = await requireUser(ctx, args.token);
      const member = await requireGroupMember(me.id, args.groupId);
      const { questions } = await onboardingOf(args.groupId);
      const qById = new Map(questions.map((q) => [q.id, q]));
      for (const a of args.answers) {
        const q = qById.get(a.questionId);
        if (!q) throw new Error("Pergunta de onboarding não encontrada neste grupo.");
        if (!q.allowMultiple && a.answerIds.length > 1) {
          throw new Error(`A pergunta "${q.question}" aceita só uma resposta.`);
        }
        const valid = new Set(q.answers.map((x) => x.id));
        for (const id of a.answerIds) {
          if (!valid.has(id)) throw new Error("Resposta de onboarding inválida.");
        }
      }
      await applyOnboardingAnswers(args.groupId, me.id, member.id, args.answers);
      return { state: await loadState(ctx, me.id) };
    },
  }),

  // -----------------------------------------------------------------------
  // PACOTE 9 da 1.0.16 — P1-2 Webhooks + página de Integrações (art. 9).
  // O endpoint POST /webhooks/:id/:token vive em server.ts (não é uma
  // action — não tem sessão de usuário, tem o token do webhook).
  // -----------------------------------------------------------------------

  listWebhooks: defineAction({
    description: "Lists a group's webhooks (name, channel, creator, token — the token is part of the URL the client copies). Requires Manage Webhooks or admin.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1) }),
    response: z.object({ webhooks: z.array(webhookShape) }),
    async handler(ctx, args) {
      void ctx;
      const me = await requireUser(ctx, args.token);
      await requireWebhookManage(me.id, args.groupId);
      const rows = await db
        .select()
        .from(schema.webhooks)
        .where(eq(schema.webhooks.groupId, args.groupId))
        .orderBy(asc(schema.webhooks.createdAt));
      const [rooms, users] = await Promise.all([
        db.select().from(schema.rooms).where(eq(schema.rooms.groupId, args.groupId)),
        db.select({ id: schema.users.id, displayName: schema.users.displayName }).from(schema.users),
      ]);
      const roomName = new Map(rooms.map((r) => [r.id, r.name]));
      const userName = new Map(users.map((u) => [u.id, u.displayName]));
      return {
        webhooks: rows.map((w) => ({
          id: w.id,
          channelId: w.channelId,
          channelName: roomName.get(w.channelId) ?? w.channelId,
          name: w.name,
          avatar: w.avatar ?? null,
          token: w.token,
          createdBy: w.createdBy ?? null,
          createdByName: w.createdBy ? (userName.get(w.createdBy) ?? null) : null,
          createdAt: w.createdAt,
        })),
      };
    },
  }),

  createWebhook: defineAction({
    description: "Creates a webhook in a text channel of the group (max 50 per group, like Discord). Requires Manage Webhooks or admin. Returns the webhook with its token — the client builds the URL /webhooks/:id/:token.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      channelId: z.string().min(1),
      name: z.string().trim().min(1).max(80),
      avatar: z.string().max(2000).nullable().optional(),
    }),
    response: z.object({ webhook: webhookShape }),
    async handler(ctx, args) {
      void ctx;
      const me = await requireUser(ctx, args.token);
      await requireWebhookManage(me.id, args.groupId);
      const room = (
        await db
          .select()
          .from(schema.rooms)
          .where(and(eq(schema.rooms.groupId, args.groupId), eq(schema.rooms.id, args.channelId)))
      )[0];
      if (!room) throw new Error("Sala não encontrada neste grupo.");
      if (room.type !== "text" && room.type !== "announcement") {
        throw new Error("Webhooks só publicam em canais de texto.");
      }
      const count = (
        await db
          .select({ c: sql<number>`count(*)` })
          .from(schema.webhooks)
          .where(eq(schema.webhooks.groupId, args.groupId))
      )[0];
      if (Number(count?.c ?? 0) >= 50) throw new Error("Este grupo já tem 50 webhooks — o limite do Discord.");
      const now = Date.now();
      const id = `wh-${now}-${randomHex(4)}`;
      const token = randomHex(24);
      await db.insert(schema.webhooks).values({
        id,
        groupId: args.groupId,
        channelId: args.channelId,
        name: args.name,
        avatar: args.avatar ?? null,
        token,
        createdBy: me.id,
        createdAt: now,
      });
      await logAudit(args.groupId, me.id, "webhook_create", id, null, { name: args.name, channelId: args.channelId });
      return {
        webhook: {
          id,
          channelId: args.channelId,
          channelName: room.name,
          name: args.name,
          avatar: args.avatar ?? null,
          token,
          createdBy: me.id,
          createdByName: me.displayName,
          createdAt: now,
        },
      };
    },
  }),

  updateWebhook: defineAction({
    description: "Renames a webhook, moves it to another text channel or changes its avatar. Requires Manage Webhooks or admin.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      webhookId: z.string().min(1),
      name: z.string().trim().min(1).max(80).optional(),
      channelId: z.string().min(1).optional(),
      avatar: z.string().max(2000).nullable().optional(),
    }),
    response: z.object({ webhook: webhookShape }),
    async handler(ctx, args) {
      void ctx;
      const me = await requireUser(ctx, args.token);
      await requireWebhookManage(me.id, args.groupId);
      const row = (
        await db
          .select()
          .from(schema.webhooks)
          .where(and(eq(schema.webhooks.groupId, args.groupId), eq(schema.webhooks.id, args.webhookId)))
      )[0];
      if (!row) throw new Error("Webhook não encontrado neste grupo.");
      let channelName: string | null = null;
      if (args.channelId !== undefined) {
        const room = (
          await db
            .select()
            .from(schema.rooms)
            .where(and(eq(schema.rooms.groupId, args.groupId), eq(schema.rooms.id, args.channelId)))
        )[0];
        if (!room) throw new Error("Sala não encontrada neste grupo.");
        if (room.type !== "text" && room.type !== "announcement") {
          throw new Error("Webhooks só publicam em canais de texto.");
        }
        channelName = room.name;
      }
      const patch: { name?: string; channelId?: string; avatar?: string | null } = {};
      if (args.name !== undefined) patch.name = args.name;
      if (args.channelId !== undefined) patch.channelId = args.channelId;
      if (args.avatar !== undefined) patch.avatar = args.avatar;
      if (Object.keys(patch).length > 0) {
        await db.update(schema.webhooks).set(patch).where(eq(schema.webhooks.id, row.id));
      }
      await logAudit(args.groupId, me.id, "webhook_update", row.id, null, patch);
      const fresh = (await db.select().from(schema.webhooks).where(eq(schema.webhooks.id, row.id)))[0]!;
      const room = (
        await db.select().from(schema.rooms).where(eq(schema.rooms.id, fresh.channelId))
      )[0];
      return {
        webhook: {
          id: fresh.id,
          channelId: fresh.channelId,
          channelName: channelName ?? room?.name ?? fresh.channelId,
          name: fresh.name,
          avatar: fresh.avatar ?? null,
          token: fresh.token,
          createdBy: fresh.createdBy ?? null,
          createdByName: me.displayName,
          createdAt: fresh.createdAt,
        },
      };
    },
  }),

  deleteWebhook: defineAction({
    description: "Deletes a webhook (its URL stops working immediately). Requires Manage Webhooks or admin.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1), webhookId: z.string().min(1) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      void ctx;
      const me = await requireUser(ctx, args.token);
      await requireWebhookManage(me.id, args.groupId);
      const row = (
        await db
          .select()
          .from(schema.webhooks)
          .where(and(eq(schema.webhooks.groupId, args.groupId), eq(schema.webhooks.id, args.webhookId)))
      )[0];
      if (!row) throw new Error("Webhook não encontrado neste grupo.");
      await db.delete(schema.webhooks).where(eq(schema.webhooks.id, row.id));
      await logAudit(args.groupId, me.id, "webhook_delete", row.id, null, { name: row.name });
      return { ok: true as const };
    },
  }),

  // -----------------------------------------------------------------------
  // PACOTE 9 da 1.0.16 — P1-3 Canais de palco (art. 71). A voz do palco
  // reaproveita o P2P/SFU existente: a plateia entra na voz (voiceJoin)
  // mas NÃO envia áudio — o cliente não adquire o microfone para a
  // plateia e a rota /livekit/token só minta canPublish para orador
  // ou moderador (ver canPublishInStage). Sem sons de entrada/saída
  // no palco: o cliente não toca os sons de voz quando a sala é stage.
  // -----------------------------------------------------------------------

  getStageState: defineAction({
    description: "Reads a stage channel's state: topic, live, whether hand-raises are enabled, speakers, hand-raises and audience (fresh voice participants minus speakers). Includes the fixed FinFo limits (50 with video/screen, 10000 audio-only).",
    request: z.object({ token: z.string().min(1).max(200), roomId: z.string().min(1) }),
    response: z.object({
      roomId: z.string(),
      topic: z.string(),
      live: z.boolean(),
      requestsEnabled: z.boolean(),
      speakers: z.array(z.object({ userId: z.string(), name: z.string(), isModerator: z.boolean() })),
      handRaises: z.array(z.object({ userId: z.string(), name: z.string() })),
      audience: z.array(z.object({ userId: z.string(), name: z.string() })),
      limits: z.object({ audio: z.number(), video: z.number() }),
      amSpeaker: z.boolean(),
      amModerator: z.boolean(),
    }),
    async handler(ctx, args) {
      void ctx;
      const me = await requireUser(ctx, args.token);
      const { room, groupId } = await requireStageRoom(args.roomId);
      await requireGroupMember(me.id, groupId);
      const [speakerIds, raises, participants, members] = await Promise.all([
        stageSpeakerIds(args.roomId),
        db.select().from(schema.stageHandRaises).where(eq(schema.stageHandRaises.roomId, args.roomId)).orderBy(asc(schema.stageHandRaises.createdAt)),
        db
          .select()
          .from(schema.voiceParticipants)
          .where(and(eq(schema.voiceParticipants.roomId, args.roomId), gt(schema.voiceParticipants.lastSeen, Date.now() - VOICE_STALE_MS))),
        db.select().from(schema.members).where(eq(schema.members.groupId, groupId)),
      ]);
      const memberName = new Map(members.map((m) => [m.userId, stripRoleSuffix(m.name)]));
      const speakerSet = new Set(speakerIds);
      const speakers = [];
      for (const id of speakerIds) {
        speakers.push({
          userId: id,
          name: memberName.get(id) ?? participants.find((p) => p.userId === id)?.displayName ?? id,
          isModerator: await isStageModerator(id, groupId),
        });
      }
      const handRaises = raises.map((r) => ({
        userId: r.userId,
        name: memberName.get(r.userId) ?? participants.find((p) => p.userId === r.userId)?.displayName ?? r.userId,
      }));
      const audience = participants
        .filter((p) => p.userId && !speakerSet.has(p.userId))
        .map((p) => ({ userId: p.userId!, name: memberName.get(p.userId!) ?? p.displayName }));
      return {
        roomId: args.roomId,
        topic: room.stageTopic ?? "",
        live: room.stageLive === 1,
        requestsEnabled: room.stageRequestsEnabled === 1,
        speakers,
        handRaises,
        audience,
        limits: { audio: STAGE_AUDIO_LIMIT, video: STAGE_VIDEO_LIMIT },
        amSpeaker: await isStageSpeaker(me.id, args.roomId, groupId),
        amModerator: await isStageModerator(me.id, groupId),
      };
    },
  }),

  setStageTopic: defineAction({
    description: "Sets a stage channel's topic (shown at the top of the channel list while live). Stage moderator only.",
    request: z.object({ token: z.string().min(1).max(200), roomId: z.string().min(1), topic: z.string().trim().max(200) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      void ctx;
      const me = await requireUser(ctx, args.token);
      const { groupId } = await requireStageRoom(args.roomId);
      await requireStageModerator(me.id, groupId);
      await db.update(schema.rooms).set({ stageTopic: args.topic }).where(eq(schema.rooms.id, args.roomId));
      await logAudit(groupId, me.id, "stage_topic", args.roomId, null, { topic: args.topic });
      return { ok: true as const };
    },
  }),

  setStageLive: defineAction({
    description: "Starts or ends a stage (live badge + topic shown). Stage moderator only.",
    request: z.object({ token: z.string().min(1).max(200), roomId: z.string().min(1), live: z.boolean() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      void ctx;
      const me = await requireUser(ctx, args.token);
      const { groupId } = await requireStageRoom(args.roomId);
      await requireStageModerator(me.id, groupId);
      await db.update(schema.rooms).set({ stageLive: args.live ? 1 : 0 }).where(eq(schema.rooms.id, args.roomId));
      await logAudit(groupId, me.id, "stage_live", args.roomId, null, { live: args.live });
      return { ok: true as const };
    },
  }),

  setStageRequests: defineAction({
    description: "Enables or disables hand-raises on a stage. Stage moderator only.",
    request: z.object({ token: z.string().min(1).max(200), roomId: z.string().min(1), enabled: z.boolean() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      void ctx;
      const me = await requireUser(ctx, args.token);
      const { groupId } = await requireStageRoom(args.roomId);
      await requireStageModerator(me.id, groupId);
      await db
        .update(schema.rooms)
        .set({ stageRequestsEnabled: args.enabled ? 1 : 0 })
        .where(eq(schema.rooms.id, args.roomId));
      return { ok: true as const };
    },
  }),

  raiseHand: defineAction({
    description: "Raises my hand on a stage to ask to speak. I must be in the stage's voice (audience) and hand-raises must be enabled. Speakers and moderators don't raise hands — they already speak.",
    request: z.object({ token: z.string().min(1).max(200), roomId: z.string().min(1) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      void ctx;
      const me = await requireUser(ctx, args.token);
      const { room, groupId } = await requireStageRoom(args.roomId);
      await requireGroupMember(me.id, groupId);
      if (room.stageRequestsEnabled !== 1) throw new Error("Os pedidos para falar estão desligados neste palco.");
      if (await isStageSpeaker(me.id, args.roomId, groupId)) {
        throw new Error("Você já está falando neste palco — não precisa levantar a mão.");
      }
      const present = (
        await db
          .select()
          .from(schema.voiceParticipants)
          .where(
            and(
              eq(schema.voiceParticipants.roomId, args.roomId),
              eq(schema.voiceParticipants.userId, me.id),
              gt(schema.voiceParticipants.lastSeen, Date.now() - VOICE_STALE_MS),
            ),
          )
      )[0];
      if (!present) throw new Error("Entre na voz do palco para levantar a mão.");
      await db
        .insert(schema.stageHandRaises)
        .values({ roomId: args.roomId, userId: me.id, createdAt: Date.now() })
        .onConflictDoNothing();
      return { ok: true as const };
    },
  }),

  lowerHand: defineAction({
    description: "Lowers my raised hand on a stage.",
    request: z.object({ token: z.string().min(1).max(200), roomId: z.string().min(1) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      void ctx;
      const me = await requireUser(ctx, args.token);
      const { groupId } = await requireStageRoom(args.roomId);
      await requireGroupMember(me.id, groupId);
      await db
        .delete(schema.stageHandRaises)
        .where(and(eq(schema.stageHandRaises.roomId, args.roomId), eq(schema.stageHandRaises.userId, me.id)));
      return { ok: true as const };
    },
  }),

  inviteToSpeak: defineAction({
    description: "Invites an audience member to speak on a stage (moves them to speakers and clears their hand-raise). Stage moderator only; the target must be in the stage's voice.",
    request: z.object({ token: z.string().min(1).max(200), roomId: z.string().min(1), userId: z.string().min(1) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      void ctx;
      const me = await requireUser(ctx, args.token);
      const { groupId } = await requireStageRoom(args.roomId);
      await requireStageModerator(me.id, groupId);
      await requireMemberOfGroup(args.userId, groupId);
      const present = (
        await db
          .select()
          .from(schema.voiceParticipants)
          .where(
            and(
              eq(schema.voiceParticipants.roomId, args.roomId),
              eq(schema.voiceParticipants.userId, args.userId),
              gt(schema.voiceParticipants.lastSeen, Date.now() - VOICE_STALE_MS),
            ),
          )
      )[0];
      if (!present) throw new Error("O usuário precisa estar na voz do palco (plateia) para ser convidado a falar.");
      await db
        .insert(schema.stageSpeakers)
        .values({ roomId: args.roomId, userId: args.userId, createdAt: Date.now() })
        .onConflictDoNothing();
      await db
        .delete(schema.stageHandRaises)
        .where(and(eq(schema.stageHandRaises.roomId, args.roomId), eq(schema.stageHandRaises.userId, args.userId)));
      await logAudit(groupId, me.id, "stage_invite_speak", args.roomId, null, { userId: args.userId });
      return { ok: true as const };
    },
  }),

  moveToAudience: defineAction({
    description: "Moves a speaker back to the audience on a stage. Stage moderator only. Moderators always speak — moving one requires removing their moderator permission first.",
    request: z.object({ token: z.string().min(1).max(200), roomId: z.string().min(1), userId: z.string().min(1) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      void ctx;
      const me = await requireUser(ctx, args.token);
      const { groupId } = await requireStageRoom(args.roomId);
      await requireStageModerator(me.id, groupId);
      if (await isStageModerator(args.userId, groupId)) {
        throw new Error("Moderadores do palco sempre falam — tire a permissão de moderador para movê-lo para a plateia.");
      }
      await db
        .delete(schema.stageSpeakers)
        .where(and(eq(schema.stageSpeakers.roomId, args.roomId), eq(schema.stageSpeakers.userId, args.userId)));
      await logAudit(groupId, me.id, "stage_move_audience", args.roomId, null, { userId: args.userId });
      return { ok: true as const };
    },
  }),

  // -----------------------------------------------------------------------
  // PACOTE 9 da 1.0.16 — P1-7 Canais com spoiler (art. 15). O aviso e o
  // conteúdo borrado são do cliente; aqui só o opt-in por usuário+sala.
  // Diferente de restrição de idade: não há verificação de idade.
  // -----------------------------------------------------------------------

  setSpoilerOptIn: defineAction({
    description: "Opts me in (or out) of a spoiler channel: after opting in, the client renders the channel's content. The room must be flagged as a spoiler channel.",
    request: z.object({ token: z.string().min(1).max(200), roomId: z.string().min(1), optIn: z.boolean() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const me = await requireUser(ctx, args.token);
      const { groupId } = await requireRoomMember(me.id, args.roomId);
      void groupId;
      const room = (await db.select().from(schema.rooms).where(eq(schema.rooms.id, args.roomId)))[0];
      if (!room) throw new Error("Sala não encontrada.");
      if (room.isSpoiler !== 1) throw new Error("Esta sala não é um canal com spoiler.");
      await db
        .insert(schema.userRoomSettings)
        .values({ userId: me.id, roomId: args.roomId, muted: 0, spoilerOptIn: args.optIn ? 1 : 0 })
        .onConflictDoUpdate({
          target: [schema.userRoomSettings.userId, schema.userRoomSettings.roomId],
          set: { spoilerOptIn: args.optIn ? 1 : 0 },
        });
      return { ok: true as const };
    },
  }),

  // -----------------------------------------------------------------------
  // PACOTE 9 da 1.0.16 — P1-11 Solicitação de membros (art. 16).
  // -----------------------------------------------------------------------

  setJoinMode: defineAction({
    description: "Sets a group's entry mode: invite_only (default) or request (join requests with questions, approved by an admin or someone with Kick). Requires Manage Server or admin.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      mode: z.enum(["invite_only", "request"]),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      void ctx;
      const me = await requireUser(ctx, args.token);
      await requirePermission(me.id, args.groupId, "manageGroup", "mudar o modo de entrada do grupo");
      await db.update(schema.groups).set({ joinMode: args.mode }).where(eq(schema.groups.id, args.groupId));
      await logAudit(args.groupId, me.id, "join_mode", null, null, { mode: args.mode });
      return { ok: true as const };
    },
  }),

  listJoinQuestions: defineAction({
    description: "Lists a group's join-request questions, in order. Group members only.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1) }),
    response: z.object({ questions: z.array(z.object({ id: z.string(), question: z.string(), position: z.number() })) }),
    async handler(ctx, args) {
      void ctx;
      const me = await requireUser(ctx, args.token);
      await requireGroupMember(me.id, args.groupId);
      const rows = await db
        .select()
        .from(schema.joinQuestions)
        .where(eq(schema.joinQuestions.groupId, args.groupId))
        .orderBy(asc(schema.joinQuestions.position));
      return { questions: rows.map((r) => ({ id: r.id, question: r.question, position: r.position })) };
    },
  }),

  setJoinQuestions: defineAction({
    description: "Replaces a group's join-request questions (max 10, each 1-200 chars; empty clears them). Requires Manage Server or admin.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      questions: z.array(z.string().trim().min(1).max(200)).max(10).default([]),
    }),
    response: z.object({ questions: z.array(z.object({ id: z.string(), question: z.string(), position: z.number() })) }),
    async handler(ctx, args) {
      void ctx;
      const me = await requireUser(ctx, args.token);
      await requirePermission(me.id, args.groupId, "manageGroup", "configurar as perguntas de entrada do grupo");
      await db.delete(schema.joinQuestions).where(eq(schema.joinQuestions.groupId, args.groupId));
      const now = Date.now();
      for (let i = 0; i < args.questions.length; i++) {
        await db.insert(schema.joinQuestions).values({
          id: `jq-${now}-${randomHex(4)}`,
          groupId: args.groupId,
          question: args.questions[i]!,
          position: i,
          createdAt: now,
        });
      }
      await logAudit(args.groupId, me.id, "join_questions", null, null, { count: args.questions.length });
      const rows = await db
        .select()
        .from(schema.joinQuestions)
        .where(eq(schema.joinQuestions.groupId, args.groupId))
        .orderBy(asc(schema.joinQuestions.position));
      return { questions: rows.map((r) => ({ id: r.id, question: r.question, position: r.position })) };
    },
  }),

  getJoinForm: defineAction({
    description: "Public join form for an invite code: group preview + entry mode + join-request questions (when the group requires requests). Like resolveInvite — reveals nothing else and grants no access.",
    request: z.object({ code: z.string().trim().min(1).max(40) }),
    response: z.object({
      groupId: z.string(),
      groupName: z.string(),
      icon: z.string(),
      memberCount: z.number(),
      joinMode: z.enum(["invite_only", "request"]),
      questions: z.array(z.string()),
    }),
    async handler(ctx, args) {
      void ctx;
      const resolved = await resolveInviteCode(args.code);
      if (!resolved) throw new Error("Convite inválido ou expirado.");
      const group = resolved.group;
      const questions =
        group.joinMode === "request"
          ? (
              await db
                .select()
                .from(schema.joinQuestions)
                .where(eq(schema.joinQuestions.groupId, group.id))
                .orderBy(asc(schema.joinQuestions.position))
            ).map((r) => r.question)
          : [];
      return {
        groupId: group.id,
        groupName: group.name,
        icon: group.icon,
        memberCount: await visibleMemberCount(group.id),
        joinMode: group.joinMode === "request" ? ("request" as const) : ("invite_only" as const),
        questions,
      };
    },
  }),

  requestToJoin: defineAction({
    description: "Requests to join a group in 'request' mode, answering its questions (one non-empty answer per question, max 500 chars each). Banned users cannot request; members and duplicate pending requests are rejected. Reviewers are notified.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      answers: z.array(z.string().trim().min(1).max(500)).max(10).default([]),
    }),
    response: z.object({ requestId: z.string(), status: z.enum(["pending"]) }),
    async handler(ctx, args) {
      void ctx;
      const me = await requireUser(ctx, args.token);
      const group = (await db.select().from(schema.groups).where(eq(schema.groups.id, args.groupId)))[0];
      if (!group) throw new Error("Grupo não encontrado.");
      if (group.joinMode !== "request") throw new Error("Este grupo só aceita entrada por convite.");
      const ban = (
        await db
          .select()
          .from(schema.groupBans)
          .where(and(eq(schema.groupBans.groupId, args.groupId), eq(schema.groupBans.userId, me.id)))
      )[0];
      if (ban) throw new Error("Você foi banido deste grupo e não pode solicitar entrada.");
      const member = (
        await db
          .select()
          .from(schema.members)
          .where(and(eq(schema.members.groupId, args.groupId), eq(schema.members.userId, me.id)))
      )[0];
      if (member) throw new Error("Você já é membro deste grupo.");
      const pending = (
        await db
          .select()
          .from(schema.joinRequests)
          .where(
            and(
              eq(schema.joinRequests.groupId, args.groupId),
              eq(schema.joinRequests.userId, me.id),
              eq(schema.joinRequests.status, "pending"),
            ),
          )
      )[0];
      if (pending) throw new Error("Você já tem uma solicitação pendente neste grupo.");
      const questions = await db
        .select()
        .from(schema.joinQuestions)
        .where(eq(schema.joinQuestions.groupId, args.groupId))
        .orderBy(asc(schema.joinQuestions.position));
      if (args.answers.length !== questions.length) {
        throw new Error(`Responda todas as ${questions.length} ${questions.length === 1 ? "pergunta" : "perguntas"} do grupo.`);
      }
      const now = Date.now();
      const requestId = `jr-${now}-${randomHex(4)}`;
      await db.insert(schema.joinRequests).values({
        id: requestId,
        groupId: args.groupId,
        userId: me.id,
        answers: JSON.stringify(args.answers),
        status: "pending",
        createdAt: now,
      });
      // Notifica quem pode aprovar: o criador + quem tem Expulsar.
      const reviewers = new Set<string>();
      const creator = await groupCreatorId(args.groupId);
      if (creator) reviewers.add(creator);
      const members = await db.select().from(schema.members).where(eq(schema.members.groupId, args.groupId));
      for (const m of members) {
        if (!m.userId) continue;
        if ((await memberPermissions(m.userId, args.groupId)).has("kick")) reviewers.add(m.userId);
      }
      for (const reviewerId of reviewers) {
        if (reviewerId === me.id) continue;
        await createNotification(reviewerId, "join-request", {
          groupId: args.groupId,
          groupName: group.name,
          requestId,
          userId: me.id,
          userName: me.displayName,
        });
      }
      return { requestId, status: "pending" as const };
    },
  }),

  listJoinRequests: defineAction({
    description: "Lists a group's join requests (pending first, then reviewed, newest first). Admin or Kick permission only.",
    request: z.object({ token: z.string().min(1).max(200), groupId: z.string().min(1) }),
    response: z.object({ requests: z.array(joinRequestShape) }),
    async handler(ctx, args) {
      void ctx;
      const me = await requireUser(ctx, args.token);
      await requireGroupMember(me.id, args.groupId);
      const canReview =
        (await isAppAdmin(me.id)) ||
        (await isGroupAdmin(me.id, args.groupId)) ||
        (await memberPermissions(me.id, args.groupId)).has("kick");
      if (!canReview) throw new Error("Só o admin ou quem tem Expulsar pode ver as solicitações de entrada.");
      const rows = await db
        .select()
        .from(schema.joinRequests)
        .where(eq(schema.joinRequests.groupId, args.groupId))
        .orderBy(desc(schema.joinRequests.createdAt))
        .limit(100);
      const users = await db.select({ id: schema.users.id, displayName: schema.users.displayName }).from(schema.users);
      const userName = new Map(users.map((u) => [u.id, u.displayName]));
      const pendingFirst = [...rows].sort((a, b) => {
        if (a.status === "pending" && b.status !== "pending") return -1;
        if (a.status !== "pending" && b.status === "pending") return 1;
        return b.createdAt - a.createdAt;
      });
      return {
        requests: pendingFirst.map((r) => ({
          id: r.id,
          userId: r.userId,
          userName: userName.get(r.userId) ?? r.userId,
          answers: parseStringArray(r.answers),
          status: (r.status === "approved" || r.status === "rejected" ? r.status : "pending") as
            | "pending"
            | "approved"
            | "rejected",
          reviewedBy: r.reviewedBy ?? null,
          reviewedByName: r.reviewedBy ? (userName.get(r.reviewedBy) ?? null) : null,
          createdAt: r.createdAt,
          reviewedAt: r.reviewedAt ?? null,
        })),
      };
    },
  }),

  reviewJoinRequest: defineAction({
    description: "Approves or rejects a pending join request. Approving adds the user as a member (with VIP, system + welcome messages) and notifies them; rejecting notifies them too. Admin or Kick permission only.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      requestId: z.string().min(1),
      approve: z.boolean(),
    }),
    response: z.object({ status: z.enum(["approved", "rejected"]) }),
    async handler(ctx, args) {
      void ctx;
      const me = await requireUser(ctx, args.token);
      await requireGroupMember(me.id, args.groupId);
      const canReview =
        (await isAppAdmin(me.id)) ||
        (await isGroupAdmin(me.id, args.groupId)) ||
        (await memberPermissions(me.id, args.groupId)).has("kick");
      if (!canReview) throw new Error("Só o admin ou quem tem Expulsar pode revisar solicitações de entrada.");
      const row = (
        await db
          .select()
          .from(schema.joinRequests)
          .where(and(eq(schema.joinRequests.groupId, args.groupId), eq(schema.joinRequests.id, args.requestId)))
      )[0];
      if (!row) throw new Error("Solicitação não encontrada neste grupo.");
      if (row.status !== "pending") throw new Error("Esta solicitação já foi revisada.");
      const now = Date.now();
      const status = (args.approve ? "approved" : "rejected") as "approved" | "rejected";
      await db
        .update(schema.joinRequests)
        .set({ status, reviewedBy: me.id, reviewedAt: now })
        .where(eq(schema.joinRequests.id, row.id));
      const group = (await db.select().from(schema.groups).where(eq(schema.groups.id, args.groupId)))[0];
      const target = (await db.select().from(schema.users).where(eq(schema.users.id, row.userId)))[0];
      if (args.approve && target && group) {
        const member = await ensureMemberRowForUserInGroup(target, args.groupId, false);
        await grantVipRole(args.groupId, member.id);
        await syncIdentityGroups({ kind: "user", userId: target.id, username: target.username, displayName: target.displayName, bot: false });
        broadcastToGroup(args.groupId, "GROUP_MEMBER_ADD", { group_id: args.groupId, user_id: target.id, member_id: member.id, name: member.name });
        await postSystemMessage(args.groupId, group.systemChannelId ?? null, `${target.displayName} entrou no grupo.`);
        const welcome = group.welcomeMessage?.trim() || "Bem-vindo(a) ao grupo, {user}!";
        await postSystemMessage(args.groupId, group.welcomeChannelId ?? null, welcome.replaceAll("{user}", target.displayName));
        await maybePostJoinBurstAlert(args.groupId);
      }
      if (target) {
        await createNotification(target.id, args.approve ? "join-request-approved" : "join-request-rejected", {
          groupId: args.groupId,
          groupName: group?.name ?? args.groupId,
        });
      }
      await logAudit(args.groupId, me.id, "join_request_review", row.id, null, {
        userId: row.userId,
        status,
      });
      return { status };
    },
  }),

  // -----------------------------------------------------------------------
  // PACOTE 9 da 1.0.16 — P1-15 Canal de boas-vindas + mensagens de sistema.
  // NÃO há Tela de Boas-vindas legada — o fluxo de entrada é o Onboarding
  // (P1-1). As mensagens "X entrou/saiu" são postadas por joinByInvite /
  // reviewJoinRequest / leaveGroup quando o canal está configurado.
  // -----------------------------------------------------------------------

  setWelcomeSettings: defineAction({
    description: "Sets a group's welcome + system channels and the editable welcome message ({user} becomes the joiner's name; empty/null keeps the default). Requires Manage Server or admin.",
    request: z.object({
      token: z.string().min(1).max(200),
      groupId: z.string().min(1),
      welcomeChannelId: z.string().nullable(),
      systemChannelId: z.string().nullable(),
      welcomeMessage: z.string().trim().max(500).nullable(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      void ctx;
      const me = await requireUser(ctx, args.token);
      await requirePermission(me.id, args.groupId, "manageGroup", "configurar as boas-vindas do grupo");
      for (const channelId of [args.welcomeChannelId, args.systemChannelId]) {
        if (channelId === null) continue;
        const room = (
          await db
            .select()
            .from(schema.rooms)
            .where(and(eq(schema.rooms.groupId, args.groupId), eq(schema.rooms.id, channelId)))
        )[0];
        if (!room) throw new Error("Sala não encontrada neste grupo.");
        if (room.type !== "text" && room.type !== "announcement") {
          throw new Error("Os canais de boas-vindas e de sistema precisam ser canais de texto.");
        }
      }
      await db
        .update(schema.groups)
        .set({
          welcomeChannelId: args.welcomeChannelId,
          systemChannelId: args.systemChannelId,
          welcomeMessage: args.welcomeMessage && args.welcomeMessage.length > 0 ? args.welcomeMessage : null,
        })
        .where(eq(schema.groups.id, args.groupId));
      await logAudit(args.groupId, me.id, "welcome_settings", null, null, {
        welcomeChannelId: args.welcomeChannelId,
        systemChannelId: args.systemChannelId,
      });
      return { ok: true as const };
    },
  }),
} satisfies ActionsModule;
