// Go Live via SFU (LiveKit) — emissão de tokens JWT para a sala de tela.
//
// Arquitetura (ver docs/go-live-sfu.md):
// - O SFU (LiveKit) NÃO roda dentro do app FinFo na RTCloud: a RTCloud
//   expõe uma única porta HTTP (80) por app, e um SFU precisa da porta de
//   sinalização (7880 TCP) + faixa UDP de mídia (50000–60000) + TURN. O
//   LiveKit roda ao lado — LiveKit Cloud (gerenciado) ou um VPS próprio —
//   e o servidor FinFo só assina os tokens de acesso à sala de tela.
// - Sem LIVEKIT_URL/LIVEKIT_API_KEY/LIVEKIT_API_SECRET configurados, o
//   cliente usa o caminho antigo (P2P direto), que continua funcionando.
// - O token vale 6h, só para a sala `finfo-tela-<roomId>` da sala de voz,
//   com permissão de publicar e assistir. A identidade é o peerId da voz,
//   para o palco saber quem está transmitindo.
import { createHmac } from "node:crypto";
import { AccessToken } from "livekit-server-sdk";

export const LIVEKIT_URL = process.env.LIVEKIT_URL ?? "";
const LIVEKIT_API_KEY = process.env.LIVEKIT_API_KEY ?? "";
const LIVEKIT_API_SECRET = process.env.LIVEKIT_API_SECRET ?? "";

export function isLiveKitConfigured(): boolean {
  return Boolean(LIVEKIT_URL && LIVEKIT_API_KEY && LIVEKIT_API_SECRET);
}

/** Nome da sala de tela no SFU, derivada da sala de voz. */
export function liveKitRoomName(voiceRoomId: string): string {
  return `finfo-tela-${voiceRoomId}`;
}

// ---------------------------------------------------------------------------
// TURN (relay) para a voz P2P — 1.0.14.
//
// O problema: a voz é P2P em malha com SÓ um STUN público. Dois pares
// atrás de NATs restritivos (ex.: Allef ↔ Magri) nunca estabelecem
// conexão direta — o ICE falha nos dois sentidos — enquanto outros pares
// (Allef ↔ Cleiciano) conectam direto. Sem relay, esse par fica mudo
// para sempre, mesmo com microfone e autoplay funcionando.
//
// O fix usa o TURN embutido do próprio LiveKit na VPS
// (srv2249740.hstgr.cloud:3478, UDP + TCP), já ligado no livekit.yaml
// (`turn.enabled: true`). O TURN do LiveKit aceita o esquema REST de
// credencial efêmera (o mesmo do coturn `use-auth-secret`, validado
// contra as chaves de API do livekit.yaml):
//   username   = "<expiração unix>:<LIVEKIT_API_KEY>"
//   credential = base64(HMAC-SHA1(LIVEKIT_API_SECRET, username))
// O segredo NUNCA sai do servidor: o cliente recebe só a credencial
// com validade curta (6h, igual ao token LiveKit) e a usa no
// RTCPeerConnection. Sem LiveKit configurado, volta só o STUN — o
// comportamento antigo, sem quebrar nada.
// ---------------------------------------------------------------------------

/** Validade da credencial TURN em segundos (6h, igual ao token LiveKit). */
export const TURN_CREDENTIAL_TTL_SECONDS = 6 * 60 * 60;

export type TurnIceServer = {
  urls: string[];
  username?: string;
  credential?: string;
};

/** Host do TURN, derivado do LIVEKIT_URL (wss://host:7880 -> host). */
export function turnHost(): string | null {
  if (!LIVEKIT_URL) return null;
  try {
    return new URL(LIVEKIT_URL).hostname || null;
  } catch {
    return null;
  }
}

/**
 * Emite uma credencial TURN efêmera para o TURN embutido do LiveKit.
 * Devolve null sem LiveKit configurado. `nowSeconds` só existe para
 * teste (fixar a expiração); em produção usa a hora atual.
 */
export function mintTurnCredentials(nowSeconds?: number): {
  iceServer: TurnIceServer;
  username: string;
  credential: string;
  expiresAt: number;
} | null {
  const host = turnHost();
  if (!isLiveKitConfigured() || !host) return null;
  const now = nowSeconds ?? Math.floor(Date.now() / 1000);
  const expiresAt = now + TURN_CREDENTIAL_TTL_SECONDS;
  const username = `${expiresAt}:${LIVEKIT_API_KEY}`;
  const credential = createHmac("sha1", LIVEKIT_API_SECRET)
    .update(username)
    .digest("base64");
  return {
    iceServer: {
      urls: [`turn:${host}:3478`, `turn:${host}:3478?transport=tcp`],
      username,
      credential,
    },
    username,
    credential,
    expiresAt,
  };
}

/** Servidores ICE para a voz P2P: STUN sempre + TURN (relay) quando há LiveKit. */
export function getIceServers(): { iceServers: TurnIceServer[]; turnConfigured: boolean; expiresAt: number | null } {
  const stun: TurnIceServer = { urls: ["stun:stun.l.google.com:19302"] };
  const turn = mintTurnCredentials();
  if (!turn) return { iceServers: [stun], turnConfigured: false, expiresAt: null };
  return { iceServers: [stun, turn.iceServer], turnConfigured: true, expiresAt: turn.expiresAt };
}

export async function mintLiveKitToken(opts: {
  identity: string;
  displayName: string;
  voiceRoomId: string;
  // 1.0.7.1: só quem está na voz com aquele peerId publica tela; o
  // espectador recebe um token só de assinatura (canPublish: false).
  canPublish: boolean;
}): Promise<string> {
  if (!isLiveKitConfigured()) {
    throw new Error(
      "LiveKit não configurado no servidor (LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET).",
    );
  }
  const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
    identity: opts.identity,
    name: opts.displayName,
    ttl: "6h",
  });
  at.addGrant({
    room: liveKitRoomName(opts.voiceRoomId),
    roomJoin: true,
    canPublish: opts.canPublish,
    canSubscribe: true,
    // Mensagens curtas entre quem transmite e quem assiste (contagem de
    // espectadores, qualidade, "com áudio", transmissão pausada). Quem só
    // assiste também precisa: é ele que avisa que entrou e que saiu.
    canPublishData: true,
  });
  return at.toJwt();
}
