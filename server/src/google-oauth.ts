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
// ATENÇÃO — origem por trás de proxy: o FinFo roda atrás do proxy da
// RTCloud na porta 80, então req.url chega como http://... e o Google
// rejeita a troca do code se o redirect_uri da troca for diferente do
// usado no pedido de autorização (redirect_uri_mismatch). Por isso a
// origem canônica é sempre a mesma nos dois passos: PUBLIC_URL (se
// definida) > RTCLOUD_URL (a RTCloud preenche com https://...) >
// cabeçalho x-forwarded-proto do proxy > req.url. E o state anti-CSRF
// vai também num cookie HttpOnly de curta duração, para não depender
// só do Map em memória (um restart entre /auth/google e o callback
// mataria o login).
//
// Sem as variáveis configuradas, /auth/google responde 503 explicando
// o que falta — e a action antiga googleSignIn (nome/Gmail digitados,
// sem verificação) está DESATIVADA em actions.ts: ela aceitava qualquer
// Gmail digitado, o que deixaria qualquer pessoa entrar como outra pessoa.
import { eq } from "drizzle-orm";
import { db } from "./db";
import * as schema from "./schema";
import { randomBannerId, randomNickCode, startAuthSession } from "./actions";

export function isGoogleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

/** Motivos genéricos de falha do login Google (vão para ?google=erro&motivo=...). */
export type GoogleFailureReason = "state" | "google" | "conta";

function oauthError(message: string, motivo: GoogleFailureReason): Error & { motivo: GoogleFailureReason } {
  const err = new Error(message) as Error & { motivo: GoogleFailureReason };
  err.motivo = motivo;
  return err;
}

export function getGoogleFailureReason(err: unknown): GoogleFailureReason {
  const motivo = (err as { motivo?: unknown } | null)?.motivo;
  return motivo === "state" || motivo === "conta" ? motivo : "google";
}

/** Origem pública canônica do FinFo — a MESMA nos dois passos do OAuth. */
export function canonicalOrigin(req: Request): string {
  const fromEnv = (process.env.PUBLIC_URL ?? process.env.RTCLOUD_URL ?? "").trim().replace(/\/+$/, "");
  if (fromEnv) return fromEnv;
  const url = new URL(req.url);
  const forwardedProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto = forwardedProto || url.protocol.replace(":", "");
  return `${proto}://${url.host}`;
}

function randomHex(bytes: number): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

// state anti-CSRF do OAuth (memória; vale 10 min; servidor é instância única)
const states = new Map<string, number>();

const OAUTH_STATE_COOKIE = "finfo_oauth_state";

/** Cookie HttpOnly com o state — sobrevive a restart do processo. */
export function oauthStateCookie(state: string, origin: string): string {
  const secure = origin.startsWith("https://") ? "; Secure" : "";
  return `${OAUTH_STATE_COOKIE}=${encodeURIComponent(state)}; HttpOnly; Path=/auth/google/callback; Max-Age=600; SameSite=Lax${secure}`;
}

export function readOAuthStateCookie(req: Request): string | null {
  const cookie = req.headers.get("cookie") ?? "";
  const match = new RegExp(`(?:^|;\\s*)${OAUTH_STATE_COOKIE}=([^;]+)`).exec(cookie);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

export function googleAuthUrl(
  origin: string,
  opts?: { desktop?: boolean },
): { url: string; state: string } | null {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId || !process.env.GOOGLE_CLIENT_SECRET) return null;
  // Fluxo desktop (app Electron): o state ganha o prefixo "d1." — ele
  // sobrevive à ida e volta ao Google (e ao cookie HttpOnly), então o
  // callback sabe que deve devolver o token por deep link finfo:// em
  // vez de redirecionar para /?token=... O prefixo não afeta a validação
  // do state (cookie e query carregam o mesmo valor).
  const state = opts?.desktop ? `d1.${randomHex(16)}` : randomHex(16);
  states.set(state, Date.now());
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${origin}/auth/google/callback`,
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  return {
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    state,
  };
}

/** true quando o state do OAuth veio do fluxo desktop (prefixo "d1."). */
export function isDesktopOAuthState(state: string): boolean {
  return state.startsWith("d1.");
}

function escapeHtmlAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Página intermediária do fluxo desktop (Electron): o login aconteceu no
 * navegador do sistema, então o callback não pode redirecionar para
 * /?token=... (isso abriria a sessão no navegador, não no app). A página
 * volta sozinha para o app pelo deep link finfo://auth?token=... e, se o
 * navegador bloquear o redirecionamento automático, mostra o botão para
 * abrir o FinFo manualmente. O token é a sessão do próprio usuário, servida
 * por HTTPS — a mesma exposição do /?token=... do fluxo web.
 */
export function googleDesktopDoneHtml(token: string): string {
  const link = `finfo://auth?token=${encodeURIComponent(token)}`;
  const safe = escapeHtmlAttr(link);
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${safe}"><title>FinFo — Login concluído</title></head>
<body style="font-family:sans-serif;background:#09090b;color:#fafafa;padding:40px;max-width:640px;margin:auto;text-align:center">
<h1>Login concluído!</h1>
<p>Você já pode voltar para o aplicativo FinFo.</p>
<p><a href="${safe}" style="display:inline-block;background:#7c3aed;color:#fff;padding:12px 24px;border-radius:10px;text-decoration:none;font-weight:bold">Abrir o FinFo</a></p>
<p style="color:#a1a1aa;font-size:13px">Se o aplicativo não abrir sozinho, toque no botão acima. Você pode fechar esta aba.</p>
<script>window.location.replace(${JSON.stringify(link)});</script>
</body></html>`;
}

/** Página intermediária do fluxo desktop quando o login com o Google falha. */
export function googleDesktopErrorHtml(motivo: GoogleFailureReason): string {
  const message =
    motivo === "state"
      ? "A sessão do login com o Google expirou. Tente entrar de novo."
      : motivo === "conta"
        ? "O Google não confirmou o e-mail desta conta. Use outra conta ou usuário e senha."
        : "O login com o Google falhou. Tente de novo ou entre com usuário e senha.";
  const link = `finfo://auth?error=${encodeURIComponent(motivo)}`;
  const safe = escapeHtmlAttr(link);
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${safe}"><title>FinFo — Falha no login</title></head>
<body style="font-family:sans-serif;background:#09090b;color:#fafafa;padding:40px;max-width:640px;margin:auto;text-align:center">
<h1>Não foi possível entrar com o Google</h1>
<p>${message}</p>
<p><a href="${safe}" style="display:inline-block;background:#7c3aed;color:#fff;padding:12px 24px;border-radius:10px;text-decoration:none;font-weight:bold">Voltar ao FinFo</a></p>
<p style="color:#a1a1aa;font-size:13px">Você pode fechar esta aba.</p>
<script>window.location.replace(${JSON.stringify(link)});</script>
</body></html>`;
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
  // O tokeninfo do Google devolve email_verified como a string "true"
  // (alguns endpoints devolvem booleano) — aceitar os dois formatos.
  email_verified?: string | boolean;
  name?: string;
  sub?: string;
}

/**
 * Troca o code do Google por uma sessão FinFo. Devolve o token ou lança erro
 * (com `motivo`: "state" | "google" | "conta" — ver getGoogleFailureReason).
 * O state é validado primeiro contra o cookie HttpOnly (sobrevive a restart)
 * e, sem cookie, contra o Map em memória.
 */
export async function exchangeCodeForSession(
  code: string,
  state: string,
  origin: string,
  cookieState: string | null,
): Promise<string> {
  const stateFromCookie = cookieState !== null && cookieState !== "";
  if (stateFromCookie) {
    if (cookieState !== state) {
      throw oauthError("Sessão do Google expirada ou inválida (state). Tente entrar de novo.", "state");
    }
    states.delete(state);
  } else {
    const created = states.get(state);
    states.delete(state);
    if (!created || Date.now() - created > 10 * 60 * 1000) {
      throw oauthError("Sessão do Google expirada ou inválida (state). Tente entrar de novo.", "state");
    }
  }
  const clientId = process.env.GOOGLE_CLIENT_ID ?? "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET ?? "";
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    // Sem timeout, um Google lento deixava o callback pendurado até o
    // servidor cortar a conexão (10 s) sem redirecionar o usuário.
    signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: `${origin}/auth/google/callback`,
      grant_type: "authorization_code",
    }),
  });
  if (!tokenRes.ok) throw oauthError("O Google recusou a troca do código de login.", "google");
  const tokens = (await tokenRes.json()) as { id_token?: string };
  if (!tokens.id_token) throw oauthError("O Google não devolveu o token de identidade.", "google");
  const infoRes = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(tokens.id_token)}`,
    { signal: AbortSignal.timeout(8000) },
  );
  if (!infoRes.ok) throw oauthError("Não foi possível verificar a conta Google.", "google");
  const info = (await infoRes.json()) as TokenInfo;
  if (info.aud !== clientId) throw oauthError("Token do Google inválido para este app.", "google");
  if ((info.email_verified !== true && info.email_verified !== "true") || !info.email) {
    throw oauthError("O Google não confirmou o e-mail desta conta.", "conta");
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
    // Banner aleatório + cor do nome aleatória por padrão (decisão do
    // Allef, 2026-12-11; migração 0035): mesma regra do cadastro por
    // senha — a conta já nasce com um banner sorteado dos 85 e uma cor
    // sorteada da paleta. O banner sorteado ganha a linha em
    // owned_banners (registro de posse).
    const defaultBannerId = randomBannerId();
    user = {
      id: `usr-${Date.now()}-${randomHex(4)}`,
      username,
      email,
      displayName,
      provider: "google" as const,
      passwordHash: null,
      createdAt: now,
      // LGPD: o Google não fornece data de nascimento nem aceite — a
      // conta nasce sem consentimento e passa pela tela de aceite
      // (needsLgpdConsent) no primeiro login.
      dateOfBirth: null,
      consentPrivacyAt: null,
      consentTermsAt: null,
      consentVersion: null,
      // Powers liberados para os 100 primeiros (mesma regra do cadastro
      // por senha): conta nº all.length + 1.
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
  }

  // Login Google passa pelo MESMO caminho do login por senha
  // (startAuthSession): a conta garante a SUA linha de membro em cada
  // grupo — um login com Gmail nunca renomeia a linha de outra conta,
  // e dois Gmails diferentes ganham duas linhas (e dois nomes) distintos.
  const { token } = await startAuthSession(user);
  return token;
}
