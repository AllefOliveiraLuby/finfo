// OAuth2 do FinFo (Fase 1 da Plataforma de Desenvolvedores) — rotas HTTP
// de verdade, não actions: GET /oauth2/authorize (tela de consentimento),
// POST /oauth2/authorize (aprovar/negar), POST /oauth2/token e
// GET /oauth2/@me. Forma espelhada no OAuth2 do Discord, com nomes FinFo.
//
// - O usuário autoriza com a sessão do FinFo: o portal monta o link com
//   ?session=<token da sessão> (o token viaja na URL só nesse passo, como
//   o login do Google viaja em /?token=...).
// - Códigos: uso único, 10 min, guardados só como hash. Access tokens:
//   1 h; refresh tokens: 30 dias contados da criação da linha (o refresh
//   vive na linha do access token — ver dev-platform.ts).
// - Bot: autorizar com scope `bot` + group_id instala o bot no grupo
//   (só admin do grupo) além de emitir o código.
// - CSRF: a tela de consentimento carrega um nonce de uso único num
//   cookie HttpOnly (mesmo padrão do state do Google em google-oauth.ts)
//   e o formulário devolve o mesmo nonce — sem ele, o POST é recusado.
// - Nada de segredo vai para log nem para página de erro.
import { and, eq } from "drizzle-orm";
import { db } from "./db";
import * as schema from "./schema";
import {
  DEV_SCOPES,
  DEV_SCOPE_DESCRIPTIONS,
  botMemberId,
  getDevAppByClientId,
  installBot,
  isGroupAdmin,
  parseScopes,
  publicDevApp,
  randomHex,
  scopesToString,
  sha256Hex,
  validateOAuthToken,
  type DevAppRow,
  type DevScope,
} from "./dev-platform";
import { broadcastToGroup, syncIdentityGroups } from "./dev-gateway";

const CODE_TTL_MS = 10 * 60 * 1000;
const ACCESS_TTL_MS = 60 * 60 * 1000;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const OAUTH_NONCE_COOKIE = "finfo_oauth_nonce";

function nonceCookie(nonce: string, origin: string): string {
  const secure = origin.startsWith("https://") ? "; Secure" : "";
  return `${OAUTH_NONCE_COOKIE}=${encodeURIComponent(nonce)}; HttpOnly; Path=/oauth2/authorize; Max-Age=600; SameSite=Lax${secure}`;
}

function readNonceCookie(req: Request): string | null {
  const cookie = req.headers.get("cookie") ?? "";
  const match = new RegExp(`(?:^|;\\s*)${OAUTH_NONCE_COOKIE}=([^;]+)`).exec(cookie);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function page(title: string, body: string, status = 200): Response {
  return new Response(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>FinFo — ${escapeHtml(title)}</title></head>
<body style="font-family:system-ui,sans-serif;background:#09090b;color:#fafafa;padding:32px 16px;margin:0">
<main style="max-width:560px;margin:0 auto">
<h1 style="font-size:20px;margin:0 0 8px">FinFo</h1>
${body}
</main></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}

function errorPage(title: string, message: string): Response {
  return page(
    title,
    `<h2 style="font-size:18px;margin:0 0 8px">${escapeHtml(title)}</h2>
<p style="color:#a1a1aa;line-height:1.5">${escapeHtml(message)}</p>
<p><a href="/" style="color:#38bdf8">Voltar ao FinFo</a></p>`,
    400,
  );
}

function oauthJsonError(error: string, status = 400, description?: string): Response {
  return new Response(
    JSON.stringify(description ? { error, error_description: description } : { error }),
    { status, headers: { "content-type": "application/json; charset=utf-8" } },
  );
}

async function userForSessionToken(token: string): Promise<typeof schema.users.$inferSelect | null> {
  if (!token) return null;
  const rows = await db.select().from(schema.sessions).where(eq(schema.sessions.token, token));
  const session = rows[0];
  if (!session || session.expiresAt < Date.now()) return null;
  const users = await db.select().from(schema.users).where(eq(schema.users.id, session.userId));
  return users[0] ?? null;
}

function redirectUriWithParams(redirectUri: string, params: Record<string, string>): string {
  const sep = redirectUri.includes("?") ? "&" : "?";
  return `${redirectUri}${sep}${new URLSearchParams(params).toString()}`;
}

interface AuthorizeParams {
  clientId: string;
  redirectUri: string;
  responseType: string;
  scopeRaw: string;
  state: string;
  groupId: string;
  sessionToken: string;
}

function readAuthorizeParams(search: URLSearchParams, body?: URLSearchParams): AuthorizeParams {
  const get = (k: string) => (body?.get(k) ?? search.get(k) ?? "").trim();
  return {
    clientId: get("client_id"),
    redirectUri: get("redirect_uri"),
    responseType: get("response_type"),
    scopeRaw: get("scope"),
    state: get("state"),
    groupId: get("group_id"),
    sessionToken: get("session"),
  };
}

/** Valida cliente + redirect_uri + response_type; devolve o app ou o erro. */
async function validateAuthorizeRequest(
  params: AuthorizeParams,
): Promise<{ app: DevAppRow; redirectUris: string[] } | Response> {
  if (!params.clientId) return errorPage("Aplicação inválida", "Falta o client_id na URL de autorização.");
  const app = await getDevAppByClientId(params.clientId);
  if (!app) return errorPage("Aplicação inválida", "Nenhuma aplicação FinFo com esse client_id.");
  const redirectUris = publicDevApp(app).redirectUris;
  if (!params.redirectUri || !redirectUris.includes(params.redirectUri)) {
    return errorPage(
      "redirect_uri inválido",
      "O endereço de retorno não está registrado para esta aplicação. O dono da aplicação precisa cadastrá-lo no Portal do Desenvolvedor.",
    );
  }
  if (params.responseType !== "code") {
    return errorPage("response_type inválido", "Este servidor só aceita response_type=code.");
  }
  const unknown = params.scopeRaw
    .split(/\s+/)
    .map((s) => s.trim())
    .filter((s) => s && !(DEV_SCOPES as readonly string[]).includes(s));
  if (unknown.length > 0) {
    return errorPage("Scope inválido", `A aplicação pediu permissões desconhecidas: ${unknown.join(", ")}.`);
  }
  return { app, redirectUris };
}

function consentPage(
  app: DevAppRow,
  scopes: DevScope[],
  params: AuthorizeParams,
  group: typeof schema.groups.$inferSelect | null,
  userDisplayName: string,
  nonce: string,
  origin: string,
): Response {
  const scopeItems = scopes
    .map(
      (s) =>
        `<li style="margin:6px 0;line-height:1.4"><strong>${escapeHtml(s)}</strong> — ${escapeHtml(DEV_SCOPE_DESCRIPTIONS[s])}</li>`,
    )
    .join("");
  const hidden = (name: string, value: string) =>
    `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
  const fields = [
    hidden("client_id", params.clientId),
    hidden("redirect_uri", params.redirectUri),
    hidden("response_type", params.responseType),
    hidden("scope", params.scopeRaw),
    hidden("state", params.state),
    hidden("group_id", params.groupId),
    hidden("session", params.sessionToken),
    hidden("nonce", nonce),
  ].join("\n");
  const botLine = group
    ? `<p style="background:#18181b;border:1px solid #27272a;border-radius:12px;padding:12px;line-height:1.5">🤖 O bot <strong>${escapeHtml(app.name)}</strong> será adicionado ao grupo <strong>${escapeHtml(group.name)}</strong> ${escapeHtml(group.icon)} e aparecerá na lista de membros.</p>`
    : scopes.includes("bot")
      ? `<p style="background:#18181b;border:1px solid #27272a;border-radius:12px;padding:12px;line-height:1.5">🤖 O bot desta aplicação será instalado no grupo escolhido — nenhum grupo foi informado nesta autorização.</p>`
      : "";
  const html = page(
    "Autorizar aplicação",
    `<h2 style="font-size:18px;margin:0 0 4px">Autorizar <strong>${escapeHtml(app.name)}</strong>?</h2>
<p style="color:#a1a1aa;line-height:1.5;margin:0 0 12px">Você está logado como <strong style="color:#fafafa">${escapeHtml(userDisplayName)}</strong>. A aplicação quer:</p>
<ul style="padding-left:20px;color:#d4d4d8">${scopeItems || "<li>Nenhuma permissão pedida.</li>"}</ul>
${botLine}
<form method="post" action="/oauth2/authorize" style="display:flex;gap:8px;margin-top:16px">
${fields}
<button type="submit" name="decision" value="approve" style="flex:1;background:#38bdf8;color:#09090b;border:0;border-radius:10px;padding:10px 14px;font-weight:700;cursor:pointer">Autorizar</button>
<button type="submit" name="decision" value="deny" style="flex:1;background:#27272a;color:#fafafa;border:1px solid #3f3f46;border-radius:10px;padding:10px 14px;font-weight:600;cursor:pointer">Negar</button>
</form>
<p style="color:#71717a;font-size:12px;line-height:1.5">Só autorize aplicações em que você confia. Você pode revogar o acesso apagando a aplicação no Portal do Desenvolvedor.</p>`,
  );
  html.headers.set("set-cookie", nonceCookie(nonce, origin));
  return html;
}

export async function handleAuthorizeGet(req: Request, url: URL, origin: string): Promise<Response> {
  const params = readAuthorizeParams(url.searchParams);
  const validated = await validateAuthorizeRequest(params);
  if (validated instanceof Response) return validated;
  const { app } = validated;
  const user = await userForSessionToken(params.sessionToken);
  if (!user) {
    return errorPage(
      "Faça login no FinFo",
      "Para autorizar esta aplicação, abra o link de autorização já logado no FinFo (o Portal do Desenvolvedor monta o link com a sua sessão).",
    );
  }
  const scopes = parseScopes(params.scopeRaw);
  let group: typeof schema.groups.$inferSelect | null = null;
  if (scopes.includes("bot") && params.groupId) {
    const groups = await db.select().from(schema.groups).where(eq(schema.groups.id, params.groupId));
    group = groups[0] ?? null;
    if (!group) return errorPage("Grupo não encontrado", "O grupo informado para instalar o bot não existe.");
    const member = (
      await db
        .select()
        .from(schema.members)
        .where(and(eq(schema.members.groupId, group.id), eq(schema.members.userId, user.id)))
    )[0];
    if (!member) return errorPage("Você não é membro deste grupo", "Só membros do grupo podem instalar bots nele.");
    if (!(await isGroupAdmin(user.id, group.id))) {
      return errorPage(
        "Só um admin pode instalar bots",
        "A instalação de bots no grupo exige a tag Admin. Peça a um admin do grupo para autorizar, ou autorize sem instalar o bot.",
      );
    }
  }
  return consentPage(app, scopes, params, group, user.displayName, randomHex(16), origin);
}

export async function handleAuthorizePost(req: Request, origin: string): Promise<Response> {
  let form: URLSearchParams;
  try {
    form = new URLSearchParams(await req.text());
  } catch {
    return errorPage("Requisição inválida", "Não foi possível ler o formulário de autorização.");
  }
  const params = readAuthorizeParams(new URLSearchParams(), form);
  // CSRF: o nonce do formulário tem que ser o mesmo do cookie HttpOnly.
  const cookieNonce = readNonceCookie(req);
  const formNonce = form.get("nonce") ?? "";
  if (!cookieNonce || !formNonce || cookieNonce !== formNonce) {
    return errorPage("Sessão de autorização expirada", "Abra o link de autorização de novo e confirme na tela de consentimento.");
  }
  const validated = await validateAuthorizeRequest(params);
  if (validated instanceof Response) return validated;
  const { app } = validated;
  const user = await userForSessionToken(params.sessionToken);
  if (!user) return errorPage("Faça login no FinFo", "Sua sessão expirou. Entre no FinFo e abra o link de autorização de novo.");
  const decision = form.get("decision") ?? "";
  const redirectParams: Record<string, string> = {};
  if (params.state) redirectParams.state = params.state;
  if (decision === "deny") {
    return Response.redirect(
      redirectUriWithParams(params.redirectUri, { error: "access_denied", ...redirectParams }),
      302,
    );
  }
  if (decision !== "approve") return errorPage("Decisão inválida", "Escolha Autorizar ou Negar na tela de consentimento.");
  const scopes = parseScopes(params.scopeRaw);
  // Bot: instala no grupo (o GET já checou admin; revalida aqui, pois o
  // POST é o passo que realmente instala).
  if (scopes.includes("bot") && params.groupId) {
    const groups = await db.select().from(schema.groups).where(eq(schema.groups.id, params.groupId));
    const group = groups[0];
    if (!group) return errorPage("Grupo não encontrado", "O grupo informado para instalar o bot não existe.");
    if (!(await isGroupAdmin(user.id, group.id))) {
      return errorPage("Só um admin pode instalar bots", "A instalação de bots no grupo exige a tag Admin.");
    }
    await installBot(app, group.id, user.id);
    // Gateway (Fase 3): as conexões do bot passam a ver o grupo e os
    // membros recebem a entrada do bot.
    await syncIdentityGroups({ kind: "bot", appId: app.id, username: app.name, displayName: app.name, bot: true });
    broadcastToGroup(group.id, "GROUP_MEMBER_ADD", { group_id: group.id, user_id: null, member_id: botMemberId(app.id), name: app.name });
  }
  const now = Date.now();
  const code = randomHex(32);
  await db.insert(schema.oauthCodes).values({
    codeHash: await sha256Hex(code),
    appId: app.id,
    userId: user.id,
    scopes: scopesToString(scopes),
    redirectUri: params.redirectUri,
    expiresAt: now + CODE_TTL_MS,
    createdAt: now,
  });
  return Response.redirect(
    redirectUriWithParams(params.redirectUri, { code, ...redirectParams }),
    302,
  );
}

interface ClientAuth {
  clientId: string;
  clientSecret: string;
}

function readClientAuth(req: Request, body: URLSearchParams): ClientAuth | null {
  const authHeader = req.headers.get("authorization") ?? "";
  if (authHeader.startsWith("Basic ")) {
    try {
      const decoded = atob(authHeader.slice("Basic ".length).trim());
      const idx = decoded.indexOf(":");
      if (idx > 0) return { clientId: decoded.slice(0, idx), clientSecret: decoded.slice(idx + 1) };
    } catch {
      return null;
    }
  }
  const clientId = body.get("client_id") ?? "";
  const clientSecret = body.get("client_secret") ?? "";
  if (clientId && clientSecret) return { clientId, clientSecret };
  return null;
}

async function verifyClientAuth(auth: ClientAuth | null): Promise<DevAppRow | null> {
  if (!auth) return null;
  const app = await getDevAppByClientId(auth.clientId);
  if (!app) return null;
  const hash = await sha256Hex(auth.clientSecret);
  return hash === app.clientSecretHash ? app : null;
}

async function issueAccessToken(
  app: DevAppRow,
  userId: string | null,
  scopes: DevScope[],
  kind: "bearer" | "bot",
): Promise<{ accessToken: string; refreshToken: string | null }> {
  const now = Date.now();
  const accessToken = randomHex(32);
  const refreshToken = kind === "bearer" ? randomHex(32) : null;
  await db.insert(schema.oauthTokens).values({
    tokenHash: await sha256Hex(accessToken),
    appId: app.id,
    userId,
    scopes: scopesToString(scopes),
    kind,
    refreshHash: refreshToken ? await sha256Hex(refreshToken) : null,
    expiresAt: now + ACCESS_TTL_MS,
    createdAt: now,
  });
  return { accessToken, refreshToken };
}

export async function handleTokenPost(req: Request): Promise<Response> {
  let body: URLSearchParams;
  const contentType = req.headers.get("content-type") ?? "";
  try {
    if (contentType.includes("application/json")) {
      const parsed = (await req.json()) as Record<string, unknown>;
      body = new URLSearchParams();
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === "string") body.set(k, v);
      }
    } else {
      body = new URLSearchParams(await req.text());
    }
  } catch {
    return oauthJsonError("invalid_request", 400, "Corpo da requisição inválido.");
  }
  const grantType = body.get("grant_type") ?? "";
  const auth = readClientAuth(req, body);

  if (grantType === "authorization_code") {
    const app = await verifyClientAuth(auth);
    if (!app) return oauthJsonError("invalid_client", 401, "client_id ou client_secret inválido.");
    const code = body.get("code") ?? "";
    const redirectUri = body.get("redirect_uri") ?? "";
    if (!code || !redirectUri) return oauthJsonError("invalid_request", 400, "code e redirect_uri são obrigatórios.");
    const codeHash = await sha256Hex(code);
    const rows = await db.select().from(schema.oauthCodes).where(eq(schema.oauthCodes.codeHash, codeHash));
    const stored = rows[0];
    // Uso único: apaga o código antes de qualquer outra validação — um
    // código reutilizado nunca vale duas vezes.
    if (stored) await db.delete(schema.oauthCodes).where(eq(schema.oauthCodes.codeHash, codeHash));
    if (!stored || stored.appId !== app.id) return oauthJsonError("invalid_grant", 400, "Código de autorização inválido.");
    if (stored.expiresAt < Date.now()) return oauthJsonError("invalid_grant", 400, "Código de autorização expirado.");
    if (stored.redirectUri !== redirectUri) return oauthJsonError("invalid_grant", 400, "redirect_uri não confere com o da autorização.");
    const scopes = parseScopes(stored.scopes);
    const { accessToken, refreshToken } = await issueAccessToken(app, stored.userId, scopes, "bearer");
    return new Response(
      JSON.stringify({
        access_token: accessToken,
        token_type: "Bearer",
        expires_in: ACCESS_TTL_MS / 1000,
        refresh_token: refreshToken,
        scope: scopesToString(scopes),
      }),
      { status: 200, headers: { "content-type": "application/json; charset=utf-8" } },
    );
  }

  if (grantType === "refresh_token") {
    const app = await verifyClientAuth(auth);
    if (!app) return oauthJsonError("invalid_client", 401, "client_id ou client_secret inválido.");
    const refreshToken = body.get("refresh_token") ?? "";
    if (!refreshToken) return oauthJsonError("invalid_request", 400, "refresh_token é obrigatório.");
    const refreshHash = await sha256Hex(refreshToken);
    const rows = await db.select().from(schema.oauthTokens).where(eq(schema.oauthTokens.refreshHash, refreshHash));
    const stored = rows[0];
    if (!stored || stored.appId !== app.id) return oauthJsonError("invalid_grant", 400, "Refresh token inválido.");
    // Refresh vale 30 dias contados da criação da linha.
    if (stored.createdAt + REFRESH_TTL_MS < Date.now()) {
      await db.delete(schema.oauthTokens).where(eq(schema.oauthTokens.tokenHash, stored.tokenHash));
      return oauthJsonError("invalid_grant", 400, "Refresh token expirado.");
    }
    // Rotação: o refresh antigo morre junto com a linha.
    await db.delete(schema.oauthTokens).where(eq(schema.oauthTokens.tokenHash, stored.tokenHash));
    const scopes = parseScopes(stored.scopes);
    const issued = await issueAccessToken(app, stored.userId, scopes, "bearer");
    return new Response(
      JSON.stringify({
        access_token: issued.accessToken,
        token_type: "Bearer",
        expires_in: ACCESS_TTL_MS / 1000,
        refresh_token: issued.refreshToken,
        scope: scopesToString(scopes),
      }),
      { status: 200, headers: { "content-type": "application/json; charset=utf-8" } },
    );
  }

  if (grantType === "client_credentials") {
    const app = await verifyClientAuth(auth);
    if (!app) return oauthJsonError("invalid_client", 401, "client_id ou client_secret inválido.");
    const requested = parseScopes(body.get("scope")).filter((s) => s !== "bot");
    const { accessToken } = await issueAccessToken(app, null, requested, "bearer");
    return new Response(
      JSON.stringify({
        access_token: accessToken,
        token_type: "Bearer",
        expires_in: ACCESS_TTL_MS / 1000,
        scope: scopesToString(requested),
      }),
      { status: 200, headers: { "content-type": "application/json; charset=utf-8" } },
    );
  }

  return oauthJsonError("unsupported_grant_type", 400, `grant_type não suportado: ${grantType || "(vazio)"}.`);
}

export async function handleMeGet(req: Request): Promise<Response> {
  const authHeader = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/.exec(authHeader);
  if (!match?.[1]) {
    return oauthJsonError("invalid_token", 401, "Envie Authorization: Bearer <access_token>.");
  }
  const valid = await validateOAuthToken(match[1].trim());
  if (!valid) return oauthJsonError("invalid_token", 401, "Token inválido ou expirado.");
  const scopes = parseScopes(valid.token.scopes);
  return new Response(
    JSON.stringify({
      user: valid.user
        ? { id: valid.user.id, username: valid.user.username, displayName: valid.user.displayName }
        : null,
      app: { id: valid.app.id, name: valid.app.name },
      scopes,
      bot: valid.token.kind === "bot",
    }),
    { status: 200, headers: { "content-type": "application/json; charset=utf-8" } },
  );
}
