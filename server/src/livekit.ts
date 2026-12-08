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
    canPublishData: false,
  });
  return at.toJwt();
}
