// Login com Google DE VERDADE (OAuth 2.0) — só funciona depois que o dono
// criar o client ID no Google Cloud Console e configurar
// GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET (ver .env.example e README).
//
// Fluxo: GET /auth/google -> Google (tela de escolha de conta) ->
// GET /auth/google/callback?code=... -> troca o code por tokens,
// verifica o id_token no tokeninfo do Google (aud tem que ser o nosso
// client ID, email tem que estar verificado) -> cria ou reusa a conta
// provider=google -> cria sessão de 30 dias -> redireciona para /?token=...
// O cliente guarda o token no localStorage (mesma chave de antes).
//
// Sem as variáveis configuradas, /auth/google responde 503 explicando
// o que falta — e a action antiga googleSignIn (nome/Gmail digitados,
// sem verificação) está DESATIVADA em actions.ts: ela aceitava qualquer
// Gmail digitado, o que deixaria qualquer pessoa entrar como outra pessoa.
import { eq } from "drizzle-orm";
import { db } from "./db";
import * as schema from "./schema";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function isGoogleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

function randomHex(bytes: number): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

// state anti-CSRF do OAuth (memória; vale 10 min; servidor é instância única)
const states = new Map<string, number>();

export function googleAuthUrl(origin: string): string | null {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId || !process.env.GOOGLE_CLIENT_SECRET) return null;
  const state = randomHex(16);
  states.set(state, Date.now());
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${origin}/auth/google/callback`,
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export function googleNotConfiguredHtml(): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>FinFo — Google não configurado</title></head>
<body style="font-family:sans-serif;background:#09090b;color:#fafafa;padding:40px;max-width:640px;margin:auto">
<h1>Login com Google ainda não configurado</h1>
<p>O dono do FinFo precisa criar o client ID no Google Cloud Console e configurar
<code>GOOGLE_CLIENT_ID</code> e <code>GOOGLE_CLIENT_SECRET</code> no servidor (ver README).
Enquanto isso, crie sua conta com usuário e senha na tela de login.</p>
<p><a href="/" style="color:#38bdf8">Voltar ao FinFo</a></p>
</body></html>`;
}

interface TokenInfo {
  aud?: string;
  email?: string;
  email_verified?: string;
  name?: string;
  sub?: string;
}

/** Troca o code do Google por uma sessão FinFo. Devolve o token ou lança erro. */
export async function exchangeCodeForSession(code: string, state: string, origin: string): Promise<string> {
  const created = states.get(state);
  states.delete(state);
  if (!created || Date.now() - created > 10 * 60 * 1000) {
    throw new Error("Sessão do Google expirada ou inválida (state). Tente entrar de novo.");
  }
  const clientId = process.env.GOOGLE_CLIENT_ID ?? "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET ?? "";
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: `${origin}/auth/google/callback`,
      grant_type: "authorization_code",
    }),
  });
  if (!tokenRes.ok) throw new Error("O Google recusou a troca do código de login.");
  const tokens = (await tokenRes.json()) as { id_token?: string };
  if (!tokens.id_token) throw new Error("O Google não devolveu o token de identidade.");
  const infoRes = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(tokens.id_token)}`,
  );
  if (!infoRes.ok) throw new Error("Não foi possível verificar a conta Google.");
  const info = (await infoRes.json()) as TokenInfo;
  if (info.aud !== clientId) throw new Error("Token do Google inválido para este app.");
  if (info.email_verified !== "true" || !info.email) {
    throw new Error("O Google não confirmou o e-mail desta conta.");
  }
  const email = info.email.toLowerCase();
  const displayName = info.name?.trim() || email.split("@")[0] || "Usuário Google";
  const now = Date.now();

  const existing = await db.select().from(schema.users).where(eq(schema.users.email, email));
  let user = existing[0];
  if (!user) {
    const prefix =
      (email.split("@")[0] ?? "usuario").toLowerCase().replace(/[^a-z0-9_.-]/g, "").slice(0, 16) || "usuario";
    const all = await db.select().from(schema.users);
    let username = prefix;
    let n = 1;
    while (all.some((u) => u.username === username)) {
      n += 1;
      username = `${prefix}${n}`;
    }
    user = {
      id: `usr-${Date.now()}-${randomHex(4)}`,
      username,
      email,
      displayName,
      provider: "google" as const,
      passwordHash: null,
      createdAt: now,
    };
    await db.insert(schema.users).values(user);
  }

  const token = randomHex(32);
  await db
    .insert(schema.sessions)
    .values({ token, userId: user.id, createdAt: now, expiresAt: now + SESSION_TTL_MS });
  return token;
}
