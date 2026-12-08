// Plataforma de Desenvolvedores do FinFo (Fase 1) — utilidades partilhadas
// entre as actions (actions.ts) e as rotas OAuth2 (dev-oauth.ts).
//
// - Segredos e tokens são gerados com randomHex e guardados só como
//   SHA-256 (sha256Hex), mostrados em claro uma única vez.
// - Um bot é uma linha de membro com id `bot-<appId>` e userId NULL: não
//   é conta de usuário, não faz login e nunca é reivindicado pelo caminho
//   de reivindicação de linha legada (actions.ts filtra ids `bot-*`).
import { and, asc, eq } from "drizzle-orm";
import { db } from "./db";
import * as schema from "./schema";

export function randomHex(bytes: number): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Validade do token de bot: 10 anos. */
export const BOT_TOKEN_TTL_MS = 10 * 365 * 24 * 60 * 60 * 1000;

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------------------------------------------------------------------------
// Scopes OAuth2 (Fase 1). `bot` não é um acesso a dados: é a instalação do
// bot da aplicação num grupo, feita na tela de consentimento.
// ---------------------------------------------------------------------------
export const DEV_SCOPES = [
  "identify",
  "groups.read",
  "groups.join",
  "messages.read",
  "messages.write",
  "members.read",
  "bot",
] as const;
export type DevScope = (typeof DEV_SCOPES)[number];

export const DEV_SCOPE_DESCRIPTIONS: Record<DevScope, string> = {
  identify: "Ver seu perfil básico (nome de usuário e nome de exibição).",
  "groups.read": "Ver a lista dos seus grupos.",
  "groups.join": "Adicionar você a grupos (só com o seu consentimento).",
  "messages.read": "Ler mensagens das salas dos grupos em que você está.",
  "messages.write": "Enviar mensagens em seu nome nas salas dos grupos em que você está.",
  "members.read": "Ver a lista de membros dos seus grupos.",
  bot: "Adicionar o bot desta aplicação a um grupo seu (o bot vira um membro do grupo).",
};

export function parseScopes(raw: string | null | undefined): DevScope[] {
  if (!raw) return [];
  const seen = new Set<DevScope>();
  for (const part of raw.split(/\s+/)) {
    const s = part.trim();
    if ((DEV_SCOPES as readonly string[]).includes(s)) seen.add(s as DevScope);
  }
  return [...seen];
}

export function scopesToString(scopes: DevScope[]): string {
  return scopes.join(" ");
}

// ---------------------------------------------------------------------------
// Aplicações
// ---------------------------------------------------------------------------
export type DevAppRow = typeof schema.devApps.$inferSelect;

export function publicDevApp(app: DevAppRow): {
  id: string;
  name: string;
  description: string;
  iconUrl: string | null;
  clientId: string;
  redirectUris: string[];
  isPublic: boolean;
  createdAt: string;
} {
  let redirectUris: string[] = [];
  try {
    const parsed: unknown = JSON.parse(app.redirectUris);
    if (Array.isArray(parsed)) redirectUris = parsed.filter((u): u is string => typeof u === "string");
  } catch {
    redirectUris = [];
  }
  return {
    id: app.id,
    name: app.name,
    description: app.description,
    iconUrl: app.iconUrl,
    clientId: app.clientId,
    redirectUris,
    isPublic: app.isPublic === 1,
    createdAt: new Date(app.createdAt).toISOString(),
  };
}

export async function getDevAppById(appId: string): Promise<DevAppRow | null> {
  const rows = await db.select().from(schema.devApps).where(eq(schema.devApps.id, appId));
  return rows[0] ?? null;
}

export async function getDevAppByClientId(clientId: string): Promise<DevAppRow | null> {
  const rows = await db.select().from(schema.devApps).where(eq(schema.devApps.clientId, clientId));
  return rows[0] ?? null;
}

// ---------------------------------------------------------------------------
// Activities (Fase 4): uma atividade é nome + URL de uma página web,
// aberta num iframe dentro do FinFo (ver client/src/activity-sdk.ts).
// ---------------------------------------------------------------------------
export type DevAppActivityRow = typeof schema.devAppActivities.$inferSelect;

export function publicDevActivity(row: DevAppActivityRow): {
  id: string;
  appId: string;
  name: string;
  description: string;
  url: string;
  createdAt: string;
} {
  return {
    id: row.id,
    appId: row.appId,
    name: row.name,
    description: row.description,
    url: row.url,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

/** A URL de uma atividade precisa ser https://... ou http://localhost... */
export function validActivityUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol === "https:") return true;
  if (parsed.protocol !== "http:") return false;
  const host = parsed.hostname.toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}

export async function requireOwnedDevApp(userId: string, appId: string): Promise<DevAppRow> {
  const app = await getDevAppById(appId);
  if (!app) throw new Error("Aplicação não encontrada.");
  if (app.ownerUserId !== userId) throw new Error("Só o dono da aplicação pode fazer isso.");
  return app;
}

// ---------------------------------------------------------------------------
// Admin de grupo: quem tem o cargo "Admin" do grupo (1.0.9: cargos vivem
// em `roles`/`member_roles`; a migração 0021 copiou as tags para lá com
// o mesmo id). O fundador recebe o cargo na criação do grupo
// (actions.ts / createGroup), então criador = admin.
// ---------------------------------------------------------------------------
export async function isGroupAdmin(userId: string, groupId: string): Promise<boolean> {
  const member = (
    await db
      .select()
      .from(schema.members)
      .where(and(eq(schema.members.groupId, groupId), eq(schema.members.userId, userId)))
  )[0];
  if (!member) return false;
  const adminRoles = await db
    .select()
    .from(schema.roles)
    .where(and(eq(schema.roles.groupId, groupId), eq(schema.roles.name, "Admin")));
  if (adminRoles.length === 0) return false;
  const adminRoleIds = new Set(adminRoles.map((r) => r.id));
  const memberRoles = await db
    .select()
    .from(schema.memberRoles)
    .where(and(eq(schema.memberRoles.groupId, groupId), eq(schema.memberRoles.memberId, member.id)));
  return memberRoles.some((mr) => adminRoleIds.has(mr.roleId));
}

// ---------------------------------------------------------------------------
// Admin do app (1.0.9 — "admin invisível"): a conta do Allef, identificada
// pela variável de ambiente FINFO_ADMIN_USER_ID.
// Casa, nesta ordem (1.0.13):
//   1. pelo ID ESTÁVEL da conta (o `id` da tabela users, `usr-<ms>-<hex>`,
//      gerado na criação e nunca muda) — é o valor canônico: o nome de
//      usuário pode mudar/confundir, o id não;
//   2. pelo nome de usuário (username, minúsculo — o que o login mostra
//      com @, ex. `allef.oliveira.s`).
// E-mail NÃO casa: FINFO_ADMIN_USER_ID com e-mail não reconhece ninguém.
// Sem a variável, o recurso fica desligado. A resolução é por chamada
// (sem cache): o usuário pode ser criado depois do servidor subir e
// passar a ser reconhecido.
// ---------------------------------------------------------------------------
export async function appAdminUserId(): Promise<string | null> {
  const raw = (process.env.FINFO_ADMIN_USER_ID ?? "").trim();
  if (!raw) return null;
  const byId = (await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, raw)))[0];
  if (byId) return byId.id;
  const byName = (
    await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.username, raw.toLowerCase()))
  )[0];
  return byName?.id ?? null;
}

export async function isAppAdmin(userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false;
  const adminId = await appAdminUserId();
  return adminId !== null && adminId === userId;
}

// Conta que criou o grupo: groups.created_by (migração 0021, com
// backfill). Sem ele (grupo legado sem fundador identificável), cai
// para a linha do fundador (" (Fundador)") ou o membro de menor sort.
export async function groupCreatorId(groupId: string): Promise<string | null> {
  const group = (await db.select({ createdBy: schema.groups.createdBy }).from(schema.groups).where(eq(schema.groups.id, groupId)))[0];
  if (group?.createdBy) return group.createdBy;
  const founder = (
    await db.select().from(schema.members).where(eq(schema.members.groupId, groupId)).orderBy(asc(schema.members.sort))
  ).find((m) => m.name.endsWith(" (Fundador)") && m.userId);
  if (founder?.userId) return founder.userId;
  const first = (await db.select().from(schema.members).where(eq(schema.members.groupId, groupId)).orderBy(asc(schema.members.sort)))[0];
  return first?.userId ?? null;
}

// True quando o usuário é o admin do app E não criou este grupo: ele vê
// o grupo mas é invisível nele (não aparece na lista de membros, sem
// presença, sem aviso de entrada, fora das contagens).
export async function isInvisibleAdminInGroup(userId: string, groupId: string): Promise<boolean> {
  if (!(await isAppAdmin(userId))) return false;
  const creator = await groupCreatorId(groupId);
  return creator !== userId;
}

// ---------------------------------------------------------------------------
// Bots: linha de membro `bot-<appId>` (userId NULL) + bot_memberships.
// ---------------------------------------------------------------------------
export function botMemberId(appId: string): string {
  return `bot-${appId}`;
}

export function isBotMemberId(memberId: string): boolean {
  return memberId.startsWith("bot-");
}

/** Instala o bot da aplicação num grupo (idempotente). */
export async function installBot(app: DevAppRow, groupId: string, addedByUserId: string): Promise<void> {
  const now = Date.now();
  const memberId = botMemberId(app.id);
  const existing = await db
    .select()
    .from(schema.members)
    .where(and(eq(schema.members.groupId, groupId), eq(schema.members.id, memberId)));
  if (!existing[0]) {
    const siblings = await db.select({ id: schema.members.id }).from(schema.members).where(eq(schema.members.groupId, groupId));
    await db.insert(schema.members).values({
      groupId,
      id: memberId,
      name: app.name,
      pawn: "🤖",
      magic: null,
      isSelf: 0,
      sort: siblings.length,
      userId: null,
    });
  } else if (existing[0].name !== app.name) {
    // O nome do bot acompanha o nome da aplicação.
    await db
      .update(schema.members)
      .set({ name: app.name })
      .where(and(eq(schema.members.groupId, groupId), eq(schema.members.id, memberId)));
  }
  await db
    .insert(schema.botMemberships)
    .values({ appId: app.id, groupId, addedBy: addedByUserId, joinedAt: now })
    .onConflictDoNothing();
}

/** Remove o bot de um grupo: linha de membro, seus cargos e a membership. */
export async function removeBot(appId: string, groupId: string): Promise<void> {
  const memberId = botMemberId(appId);
  await db
    .delete(schema.memberRoles)
    .where(and(eq(schema.memberRoles.groupId, groupId), eq(schema.memberRoles.memberId, memberId)));
  await db
    .delete(schema.members)
    .where(and(eq(schema.members.groupId, groupId), eq(schema.members.id, memberId)));
  await db
    .delete(schema.botMemberships)
    .where(and(eq(schema.botMemberships.appId, appId), eq(schema.botMemberships.groupId, groupId)));
}

/** Apaga tudo de uma aplicação: códigos, tokens, comandos, interações, memberships e bots. */
export async function deleteDevAppEverywhere(appId: string): Promise<void> {
  const memberships = await db.select().from(schema.botMemberships).where(eq(schema.botMemberships.appId, appId));
  for (const m of memberships) await removeBot(appId, m.groupId);
  await db.delete(schema.devAppCommands).where(eq(schema.devAppCommands.appId, appId));
  await db.delete(schema.devAppActivities).where(eq(schema.devAppActivities.appId, appId));
  await db.delete(schema.devInteractions).where(eq(schema.devInteractions.appId, appId));
  await db.delete(schema.oauthCodes).where(eq(schema.oauthCodes.appId, appId));
  await db.delete(schema.oauthTokens).where(eq(schema.oauthTokens.appId, appId));
  await db.delete(schema.botMemberships).where(eq(schema.botMemberships.appId, appId));
  await db.delete(schema.devApps).where(eq(schema.devApps.id, appId));
}

// ---------------------------------------------------------------------------
// Tokens OAuth2 (para GET /oauth2/@me e validações futuras da API v1).
// ---------------------------------------------------------------------------
export interface ValidOAuthToken {
  token: typeof schema.oauthTokens.$inferSelect;
  app: DevAppRow;
  user: typeof schema.users.$inferSelect | null;
}

export async function validateOAuthToken(rawToken: string): Promise<ValidOAuthToken | null> {
  const hash = await sha256Hex(rawToken);
  const rows = await db.select().from(schema.oauthTokens).where(eq(schema.oauthTokens.tokenHash, hash));
  const token = rows[0];
  if (!token) return null;
  // Expirado: não apaga a linha — o refresh_hash dela ainda vale por 30
  // dias a partir da criação (a troca por refresh_token apaga a linha
  // antiga ao rotacionar). Apagar aqui mataria o refresh junto com o
  // access token.
  if (token.expiresAt < Date.now()) return null;
  const app = await getDevAppById(token.appId);
  if (!app) return null;
  let user: typeof schema.users.$inferSelect | null = null;
  if (token.userId) {
    const users = await db.select().from(schema.users).where(eq(schema.users.id, token.userId));
    user = users[0] ?? null;
    if (!user) return null;
  }
  return { token, app, user };
}
