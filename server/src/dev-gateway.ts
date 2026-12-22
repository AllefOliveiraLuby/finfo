// Gateway em tempo real do FinFo (Fase 3) — WebSocket em /gateway.
//
// Protocolo espelhado no gateway do Discord, com nomes FinFo: JSON só,
// sem compressão, sem sharding, sem codificação binária.
//
// Ciclo de vida:
// 1. Ao conectar, o servidor envia Hello (op 10) com heartbeat_interval.
// 2. O cliente envia Identify (op 2) com o token (bot ou Bearer de
//    usuário); o servidor responde Ready (dispatch op 0, t=READY) com
//    session_id, a identidade e os grupos que ela vê.
// 3. Heartbeat (op 1, com o último seq) -> Heartbeat ACK (op 11).
//    Quem não recebe ACKs reconecta (lado do cliente; aqui só
//    respondemos).
// 4. Depois, o servidor empurra Dispatch (op 0) com {t, s, d}.
// 5. Ao cair, o cliente pode tentar Resume (op 6) com session_id + seq:
//    a sessão vive só em memória por 5 min após o disconnect (best
//    effort na v1 — um restart do servidor mata as sessões) e os
//    eventos perdidos são repetidos de um ring buffer dos últimos 200.
//
// Regra de entrega: uma conexão só recebe eventos dos grupos em que a
// identidade é membro (bot: só os grupos com bot_memberships). A
// exceção é INTERACTION_CREATE, que vai só para as conexões do bot da
// aplicação (broadcastToApp).
//
// Este módulo é um singleton simples e NÃO importa actions.ts,
// dev-api.ts nem dev-oauth.ts (sem import circular): só schema/db e
// validateOAuthToken de dev-platform.ts. Quem emite eventos importa
// daqui (broadcastToGroup / broadcastToApp / broadcastPresence).
import type { ServerWebSocket } from "bun";
import { eq } from "drizzle-orm";
import { db } from "./db";
import * as schema from "./schema";
import { appAdminUserId, botMemberId, randomHex, validateOAuthToken } from "./dev-platform";

export type GatewaySocket = ServerWebSocket<{ connId: string }>;

export type GatewayIdentity =
  | { kind: "user"; userId: string; username: string; displayName: string; bot: false }
  | { kind: "bot"; appId: string; username: string; displayName: string; bot: true };

interface GatewayConnection {
  connId: string;
  ws: GatewaySocket;
  identity: GatewayIdentity;
  groupIds: Set<string>;
  /** Último seq enviado a esta conexão (para o resume). */
  lastSeq: number;
  sessionId: string;
  /** O app do FinFo usa os eventos só como aviso: não precisa das imagens
   * em base64 que os bots recebem dentro deles. */
  compact: boolean;
}

interface StoredSession {
  identity: GatewayIdentity;
  groupIds: string[];
  lastSeq: number;
  /** Quando a conexão caiu (0 = ainda conectada). */
  disconnectedAt: number;
  connId: string | null;
}

interface RingEntry {
  s: number;
  t: string;
  d: unknown;
  groupId?: string;
  appId?: string;
  onlyUserId?: string;
  /** Só estas contas (ex.: quem tem viewChannel num canal privado). */
  onlyUserIds?: string[];
  /** Só estes bots/aplicações (bots instalados que veem o canal). */
  onlyAppIds?: string[];
}

export const GATEWAY_HEARTBEAT_INTERVAL_MS = 30_000;
const SESSION_TTL_MS = 5 * 60 * 1000;
const RING_MAX = 200;
const TYPING_BROADCAST_MIN_MS = 3_000;

let globalSeq = 0;
const connections = new Map<string, GatewayConnection>();
const sessions = new Map<string, StoredSession>();
const ring: RingEntry[] = [];
const lastTypingBroadcast = new Map<string, number>();

function pruneSessions(): void {
  const now = Date.now();
  for (const [id, s] of sessions) {
    if (s.disconnectedAt !== 0 && now - s.disconnectedAt > SESSION_TTL_MS) sessions.delete(id);
  }
}

function send(ws: GatewaySocket, payload: unknown): void {
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // Conexão já caída: o close() limpa o resto.
  }
}

function hello(ws: GatewaySocket): void {
  send(ws, { op: 10, d: { heartbeat_interval: GATEWAY_HEARTBEAT_INTERVAL_MS } });
}

function invalidSession(ws: GatewaySocket): void {
  send(ws, { op: 9, d: false });
  try {
    ws.close(4000, "Invalid Session");
  } catch {
    // Já fechada.
  }
}

function identityId(identity: GatewayIdentity): string {
  return identity.kind === "user" ? identity.userId : botMemberId(identity.appId);
}

async function groupsForIdentity(identity: GatewayIdentity): Promise<string[]> {
  if (identity.kind === "user") {
    const rows = await db
      .select({ groupId: schema.members.groupId })
      .from(schema.members)
      .where(eq(schema.members.userId, identity.userId));
    const ids = rows.map((r) => r.groupId);
    // Admin invisível (1.0.9): a conexão dele recebe eventos de TODOS
    // os grupos (fiscalização em tempo real, não só no REST).
    const adminId = await appAdminUserId();
    if (adminId === identity.userId) {
      const all = await db.select({ id: schema.groups.id }).from(schema.groups);
      for (const g of all) if (!ids.includes(g.id)) ids.push(g.id);
    }
    return ids;
  }
  const rows = await db
    .select({ groupId: schema.botMemberships.groupId })
    .from(schema.botMemberships)
    .where(eq(schema.botMemberships.appId, identity.appId));
  return rows.map((r) => r.groupId);
}

/** Converte uma origem http(s) na URL do gateway ws(s)://.../gateway. */
export function getGatewayUrl(origin: string): string {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return "ws://127.0.0.1:3000/gateway";
  }
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/gateway";
  url.search = "";
  url.hash = "";
  return url.toString();
}

// ---------------------------------------------------------------------------
// Ciclo de vida da conexão (chamado pelos handlers do Bun.serve)
// ---------------------------------------------------------------------------


/** Resolve um token de Identify/Resume: bot/OAuth (dev platform) ou
    token de sessão do cliente web (tabela sessions, não expirado). */
async function identityForToken(token: string): Promise<GatewayIdentity | null> {
  const valid = await validateOAuthToken(token);
  if (valid) {
    if (valid.token.kind === "bot") {
      return { kind: "bot", appId: valid.app.id, username: valid.app.name, displayName: valid.app.name, bot: true };
    }
    if (valid.user) {
      return { kind: "user", userId: valid.user.id, username: valid.user.username, displayName: valid.user.displayName, bot: false };
    }
    return null;
  }
  const rows = await db.select().from(schema.sessions).where(eq(schema.sessions.token, token));
  const session = rows[0];
  if (!session || session.expiresAt < Date.now()) return null;
  const users = await db.select().from(schema.users).where(eq(schema.users.id, session.userId));
  const user = users[0];
  if (!user) return null;
  return { kind: "user", userId: user.id, username: user.username, displayName: user.displayName, bot: false };
}

export function handleGatewayOpen(ws: GatewaySocket): void {
  hello(ws);
}

/** Nº de conexões identificadas no gateway (Fase 0 — observabilidade). */
export function gatewayConnectionCount(): number {
  return connections.size;
}

export function handleGatewayClose(ws: GatewaySocket): void {
  const conn = connections.get(ws.data.connId);
  if (!conn) return;
  connections.delete(ws.data.connId);
  const stored = sessions.get(conn.sessionId);
  if (stored && stored.connId === conn.connId) {
    stored.connId = null;
    stored.lastSeq = conn.lastSeq;
    stored.disconnectedAt = Date.now();
  }
}

export async function handleGatewayMessage(ws: GatewaySocket, raw: string | Buffer): Promise<void> {
  let msg: unknown;
  try {
    msg = JSON.parse(typeof raw === "string" ? raw : raw.toString("utf-8"));
  } catch {
    return;
  }
  if (!msg || typeof msg !== "object") return;
  const { op, d } = msg as { op?: unknown; d?: unknown };
  if (typeof op !== "number" || !d || typeof d !== "object") return;
  const data = d as Record<string, unknown>;

  if (op === 1) {
    // Heartbeat: responde ACK (o cliente usa a falta de ACK para
    // decidir reconectar; o servidor só responde).
    send(ws, { op: 11, d: null });
    return;
  }

  if (op === 2) {
    // Identify: token de bot ou Bearer de usuário. Token de aplicação
    // (client credentials, sem usuário) não identifica ninguém no
    // gateway: sessão inválida.
    if (connections.has(ws.data.connId)) return; // já identificado
    const token = data.token;
    if (typeof token !== "string" || !token) return invalidSession(ws);
    const identity = await identityForToken(token);
    if (!identity) return invalidSession(ws);
    const groupIds = await groupsForIdentity(identity);
    const sessionId = `sess-${randomHex(12)}`;
    const conn: GatewayConnection = {
      connId: ws.data.connId,
      ws,
      identity,
      groupIds: new Set(groupIds),
      lastSeq: globalSeq,
      sessionId,
      compact: data.compact === true,
    };
    connections.set(conn.connId, conn);
    sessions.set(sessionId, { identity, groupIds, lastSeq: globalSeq, disconnectedAt: 0, connId: conn.connId });
    send(ws, {
      op: 0,
      t: "READY",
      s: globalSeq,
      d: {
        session_id: sessionId,
        user: { id: identityId(identity), username: identity.username, displayName: identity.displayName, bot: identity.bot },
        groups: groupIds,
      },
    });
    return;
  }

  if (op === 6) {
    // Resume: reanexa a conexão a uma sessão recente e repete os
    // eventos perdidos (só os que a identidade pode ver).
    if (connections.has(ws.data.connId)) return;
    const token = data.token;
    const sessionId = data.session_id;
    const seq = data.seq;
    if (typeof token !== "string" || !token || typeof sessionId !== "string" || typeof seq !== "number") {
      return invalidSession(ws);
    }
    pruneSessions();
    const stored = sessions.get(sessionId);
    if (!stored || stored.disconnectedAt === 0 || Date.now() - stored.disconnectedAt > SESSION_TTL_MS) {
      return invalidSession(ws);
    }
    const resumeIdentity = await identityForToken(token);
    if (!resumeIdentity) return invalidSession(ws);
    const matches =
      stored.identity.kind === "bot"
        ? resumeIdentity.kind === "bot" && resumeIdentity.appId === stored.identity.appId
        : resumeIdentity.kind === "user" && resumeIdentity.userId === stored.identity.userId;
    if (!matches) return invalidSession(ws);
    // A conexão antiga (se ainda viva) é substituída por esta.
    if (stored.connId) {
      const old = connections.get(stored.connId);
      if (old) {
        connections.delete(stored.connId);
        try {
          old.ws.close(4000, "Replaced by resume");
        } catch {
          // Já fechada.
        }
      }
    }
    const groupIds = await groupsForIdentity(stored.identity);
    const conn: GatewayConnection = {
      connId: ws.data.connId,
      ws,
      identity: stored.identity,
      groupIds: new Set(groupIds),
      lastSeq: globalSeq,
      sessionId,
      compact: data.compact === true,
    };
    connections.set(conn.connId, conn);
    stored.connId = conn.connId;
    stored.disconnectedAt = 0;
    stored.groupIds = groupIds;
    // Repete os eventos com seq maior que o do cliente, filtrados
    // pelo que a identidade pode ver.
    for (const entry of ring) {
      if (entry.s <= seq) continue;
      if (entry.onlyUserId && !(conn.identity.kind === "user" && conn.identity.userId === entry.onlyUserId)) continue;
      if ((entry.onlyUserIds || entry.onlyAppIds) && !(
        (conn.identity.kind === "user" && (entry.onlyUserIds ?? []).includes(conn.identity.userId)) ||
        (conn.identity.kind === "bot" && (entry.onlyAppIds ?? []).includes(conn.identity.appId))
      )) continue;
      if (entry.groupId && !conn.groupIds.has(entry.groupId)) continue;
      if (entry.appId && !(conn.identity.kind === "bot" && conn.identity.appId === entry.appId)) continue;
      send(ws, { op: 0, t: entry.t, s: entry.s, d: conn.compact ? withoutImage(entry.d) : entry.d });
      conn.lastSeq = entry.s;
    }
    send(ws, { op: 0, t: "RESUMED", s: globalSeq, d: { session_id: sessionId } });
    return;
  }

  // Op 7 (Reconnect, pedido pelo cliente) e qualquer outro op: ignorado
  // na v1 — o servidor nunca pede reconnect por conta própria.
}

// ---------------------------------------------------------------------------
// Emissão de eventos (quem muda o estado chama daqui)
// ---------------------------------------------------------------------------

interface EmitOptions {
  groupId?: string;
  appId?: string;
  /** Só conexões desta conta recebem (respostas efêmeras). */
  onlyUserId?: string;
  onlyUserIds?: string[];
  onlyAppIds?: string[];
}

function withoutImage(d: unknown): unknown {
  return d && typeof d === "object" && typeof (d as { image?: unknown }).image === "string" ? { ...d, image: null } : d;
}

function emit(t: string, d: unknown, opts: EmitOptions): void {
  globalSeq += 1;
  const envelope = { op: 0, t, s: globalSeq, d };
  ring.push({ s: globalSeq, t, d, groupId: opts.groupId, appId: opts.appId, onlyUserId: opts.onlyUserId, onlyUserIds: opts.onlyUserIds, onlyAppIds: opts.onlyAppIds });
  if (ring.length > RING_MAX) ring.splice(0, ring.length - RING_MAX);
  for (const conn of [...connections.values()]) {
    if (opts.onlyUserId !== undefined) {
      if (conn.identity.kind !== "user" || conn.identity.userId !== opts.onlyUserId) continue;
    } else if (opts.onlyUserIds !== undefined || opts.onlyAppIds !== undefined) {
      const allowed =
        (conn.identity.kind === "user" && (opts.onlyUserIds ?? []).includes(conn.identity.userId)) ||
        (conn.identity.kind === "bot" && (opts.onlyAppIds ?? []).includes(conn.identity.appId));
      if (!allowed) continue;
      if (opts.groupId !== undefined && !conn.groupIds.has(opts.groupId)) continue;
    } else if (opts.groupId !== undefined) {
      if (!conn.groupIds.has(opts.groupId)) continue;
    } else if (opts.appId !== undefined) {
      if (conn.identity.kind !== "bot" || conn.identity.appId !== opts.appId) continue;
    } else {
      continue;
    }
    conn.lastSeq = globalSeq;
    send(conn.ws, conn.compact ? { ...envelope, d: withoutImage(d) } : envelope);
  }
}

/** Um evento de um grupo, para todos os membros conectados (bots inclusos). */
export function broadcastToGroup(
  groupId: string,
  eventName: string,
  data: unknown,
  opts: { onlyUserId?: string; onlyUserIds?: string[]; onlyAppIds?: string[] } = {},
): void {
  emit(eventName, data, { groupId, onlyUserId: opts.onlyUserId, onlyUserIds: opts.onlyUserIds, onlyAppIds: opts.onlyAppIds });
}

/** Um evento para uma aplicação: só as conexões do bot dela recebem. */
export function broadcastToApp(appId: string, eventName: string, data: unknown): void {
  emit(eventName, data, { appId });
}

/** Há pelo menos uma conexão viva do bot desta aplicação? */
export function isAppConnected(appId: string): boolean {
  for (const conn of connections.values()) {
    if (conn.identity.kind === "bot" && conn.identity.appId === appId) return true;
  }
  return false;
}

/**
 * Uma identidade ganhou/perdeu um grupo depois de identificar (entrou
 * por convite, criou um grupo, instalou/removeu um bot): atualiza os
 * grupos que as conexões vivas dela enxergam, sem exigir re-Identify.
 * Quem chama é quem mudou a membership (actions.ts / dev-oauth.ts).
 */
export async function syncIdentityGroups(identity: GatewayIdentity): Promise<void> {
  const groupIds = await groupsForIdentity(identity);
  for (const conn of connections.values()) {
    let same = false;
    if (identity.kind === "user" && conn.identity.kind === "user") {
      same = conn.identity.userId === identity.userId;
    } else if (identity.kind === "bot" && conn.identity.kind === "bot") {
      same = conn.identity.appId === identity.appId;
    }
    if (same) conn.groupIds = new Set(groupIds);
  }
}

/**
 * PRESENCE_UPDATE (Fase 4): quando um usuário define ou limpa a
 * presença (POST /api/v1/users/@me/presence ou setMyPresence), o
 * evento vai para todos os membros conectados do grupo, com a presença
 * nova (`presence` null = presença limpa).
 */
export function broadcastPresence(
  groupId: string,
  userId: string,
  presence: { name?: string; details?: string; state?: string } | null,
): void {
  broadcastToGroup(groupId, "PRESENCE_UPDATE", { user_id: userId, group_id: groupId, presence });
}

/** TYPING_START com throttle em memória (3 s por usuário/sala). */
export function broadcastTyping(groupId: string, roomId: string, userId: string, displayName: string): void {
  const key = `${roomId}:${userId}`;
  const now = Date.now();
  if (now - (lastTypingBroadcast.get(key) ?? 0) < TYPING_BROADCAST_MIN_MS) return;
  lastTypingBroadcast.set(key, now);
  broadcastToGroup(groupId, "TYPING_START", { user_id: userId, display_name: displayName, room_id: roomId, group_id: groupId });
}

// ---------------------------------------------------------------------------
// Formas públicas dos eventos de mensagem (snake_case, estilo Discord)
// ---------------------------------------------------------------------------

export type GatewayMessageRow = typeof schema.messages.$inferSelect;

/** Payload de MESSAGE_CREATE / MESSAGE_UPDATE a partir da linha. */
export function gatewayMessagePayload(row: GatewayMessageRow, groupId: string): Record<string, unknown> {
  return {
    id: row.id,
    room_id: row.roomId,
    group_id: groupId,
    sender_id: row.senderId,
    sender_name: row.senderName,
    text: row.text,
    image: row.image ?? null,
    author_id: row.authorId ?? null,
    edited: row.edited === 1,
    created_at: new Date(row.createdAt).toISOString(),
  };
}

/** Um evento só para as conexões de uma conta (DMs, notificações). */
export function broadcastToUser(userId: string, eventName: string, data: unknown): void {
  emit(eventName, data, { onlyUserId: userId });
}

/** A conta tem pelo menos uma conexão viva no gateway? (presença) */
export function isUserConnected(userId: string): boolean {
  for (const conn of connections.values()) {
    if (conn.identity.kind === "user" && conn.identity.userId === userId) return true;
  }
  return false;
}
