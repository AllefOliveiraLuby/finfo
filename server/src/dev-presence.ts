// Rich Presence do FinFo (Fase 4) — presença em memória, sem tabela.
//
// Uma presença é `{ name, details, state }` (ex.: name "Jogo da Velha",
// details "X 2 × 1 O", state "Na sala Sala Principal"). Ela pertence a
// uma conta de usuário e é guardada só em memória: um restart do
// servidor limpa todas as presenças — igual ao Discord, onde a presença
// é estado efêmero da sessão, não dado persistente.
//
// Quem muda a presença chama daqui (dev-api.ts / actions.ts) e depois
// despacha PRESENCE_UPDATE para cada grupo do usuário com
// broadcastPresence() (dev-gateway.ts). Quem lê a presença (loadState
// em actions.ts, GET /api/v1/groups/:id/members e
// GET /api/v1/groups/:id/presence em dev-api.ts) lê deste módulo.
//
// Bots não têm presença na v1: o POST /api/v1/users/@me/presence só
// aceita token de usuário.

export interface Presence {
  name: string;
  details: string;
  state: string;
}

export const PRESENCE_NAME_MAX = 128;
export const PRESENCE_DETAILS_MAX = 128;
export const PRESENCE_STATE_MAX = 128;

const store = new Map<string, Presence>();

/** A presença atual de uma conta (null = sem presença). */
export function getPresence(userId: string): Presence | null {
  const p = store.get(userId);
  return p ? { ...p } : null;
}

/** Define (ou limpa, com null) a presença de uma conta. */
export function setPresence(userId: string, presence: Presence | null): void {
  if (presence) store.set(userId, { ...presence });
  else store.delete(userId);
}

/** Presenças das contas dadas, só as que têm presença definida. */
export function presencesForUserIds(userIds: string[]): Map<string, Presence> {
  const out = new Map<string, Presence>();
  for (const id of userIds) {
    const p = store.get(id);
    if (p) out.set(id, { ...p });
  }
  return out;
}

export type ParsedPresenceInput =
  | { kind: "clear" }
  | { kind: "set"; presence: Presence }
  | { kind: "error"; message: string };

function checkString(value: unknown, field: string, max: number, required: boolean): string | null {
  if (value === undefined || value === null) {
    if (required) return `${field} é obrigatório para definir a presença.`;
    return null;
  }
  if (typeof value !== "string") return `${field} precisa ser uma string.`;
  if (required && value.trim().length < 1) return `${field} é obrigatório para definir a presença.`;
  if (value.trim().length > max) return `${field} precisa ter no máximo ${max} caracteres.`;
  return null;
}

/**
 * Valida o corpo de POST /api/v1/users/@me/presence (ou de
 * setMyPresence): `{}` ou `{name: ""}` limpa a presença; `{name,
 * details?, state?}` define. Devolve `{kind:"error", message}` em vez
 * de lançar — quem chama traduz para o formato de erro dele (400 na
 * API v1, Error na action).
 */
export function parsePresenceInput(body: unknown): ParsedPresenceInput {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { kind: "error", message: "Corpo da requisição inválido (esperado um objeto JSON)." };
  }
  const b = body as Record<string, unknown>;
  const hasName = typeof b.name === "string" && b.name.trim().length > 0;
  const hasDetails = typeof b.details === "string" && b.details.trim().length > 0;
  const hasState = typeof b.state === "string" && b.state.trim().length > 0;
  if (!hasName && !hasDetails && !hasState) {
    // Corpo vazio (ou só com strings vazias): limpar a presença.
    return { kind: "clear" };
  }
  if (!hasName) {
    return { kind: "error", message: "name é obrigatório para definir a presença." };
  }
  for (const [value, field, max, required] of [
    [b.name, "name", PRESENCE_NAME_MAX, true],
    [b.details, "details", PRESENCE_DETAILS_MAX, false],
    [b.state, "state", PRESENCE_STATE_MAX, false],
  ] as const) {
    const err = checkString(value, field, max, required);
    if (err) return { kind: "error", message: err };
  }
  return {
    kind: "set",
    presence: {
      name: (b.name as string).trim(),
      details: typeof b.details === "string" ? b.details.trim() : "",
      state: typeof b.state === "string" ? b.state.trim() : "",
    },
  };
}
