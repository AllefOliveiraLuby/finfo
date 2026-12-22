// Cliente do gateway WebSocket (tempo real estilo Discord).
//
// Protocolo (server/src/dev-gateway.ts): Hello op 10 com
// heartbeat_interval → Identify op 2 {token} (token de sessão do
// cliente web, OAuth ou bot) → READY op 0 com session_id → Heartbeat
// op 1 periódico / ACK op 11 → dispatches op 0 {t, s, d}. Ao cair,
// tenta Resume op 6 {token, session_id, seq}; se o servidor recusar,
// reidentifica. Reconexão com backoff exponencial (1s → 30s).
//
// O hook só entrega eventos; quem decide o que invalidar é o App
// (React Query). Polling continua como fallback em intervalos maiores.
import { useEffect, useRef } from "react";

export type GatewayEvent = { t: string; s: number | null; d: Record<string, unknown> };

// Com o gateway no ar, as consultas repetidas só servem de garantia e
// podem esperar mais.
let live = false;
export const gatewayLive = (): boolean => live;

export function useGateway(token: string | null, onEvent: (ev: GatewayEvent) => void): void {
  const handlerRef = useRef(onEvent);
  handlerRef.current = onEvent;

  useEffect(() => {
    if (!token) return;
    let closed = false;
    let ws: WebSocket | null = null;
    let heartbeat: number | null = null;
    let reconnect: number | null = null;
    let attempt = 0;
    let sessionId: string | null = null;
    let seq: number | null = null;
    let acked = true;

    const stopHeartbeat = () => {
      if (heartbeat !== null) window.clearInterval(heartbeat);
      heartbeat = null;
    };

    const connect = () => {
      if (closed) return;
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      ws = new WebSocket(`${proto}//${window.location.host}/gateway`);

      ws.onmessage = (msg) => {
        let payload: { op?: number; t?: string; s?: number; d?: Record<string, unknown> };
        try {
          payload = JSON.parse(String(msg.data)) as typeof payload;
        } catch {
          return;
        }
        if (payload.op === 10) {
          const interval = Number(payload.d?.heartbeat_interval ?? 30000);
          acked = true;
          stopHeartbeat();
          heartbeat = window.setInterval(() => {
            if (!acked) {
              ws?.close();
              return;
            }
            acked = false;
            ws?.send(JSON.stringify({ op: 1, d: seq }));
          }, Math.max(5000, interval));
          if (sessionId) {
            ws?.send(JSON.stringify({ op: 6, d: { token, session_id: sessionId, seq, compact: true } }));
          } else {
            ws?.send(JSON.stringify({ op: 2, d: { token, compact: true } }));
          }
          return;
        }
        if (payload.op === 11) {
          acked = true;
          return;
        }
        if (payload.op === 0 && payload.t) {
          if (typeof payload.s === "number") seq = payload.s;
          if (payload.t === "READY" || payload.t === "RESUMED") live = true;
          if (payload.t === "READY") {
            sessionId = typeof payload.d?.session_id === "string" ? payload.d.session_id : null;
            attempt = 0;
          }
          if (payload.t === "RESUMED") attempt = 0;
          handlerRef.current({ t: payload.t, s: payload.s ?? null, d: payload.d ?? {} });
        }
      };

      ws.onclose = (ev) => {
        stopHeartbeat();
        ws = null;
        live = false;
        if (closed) return;
        // 4004/4009 = sessão inválida/expirada: reidentifica do zero.
        if (ev.code === 4004 || ev.code === 4009) {
          sessionId = null;
          seq = null;
        }
        attempt += 1;
        const delay = Math.min(30000, 1000 * 2 ** Math.min(attempt, 5));
        reconnect = window.setTimeout(connect, delay);
      };
      ws.onerror = () => {
        try {
          ws?.close();
        } catch {
          /* já fechado */
        }
      };
    };

    connect();
    return () => {
      closed = true;
      stopHeartbeat();
      if (reconnect !== null) window.clearTimeout(reconnect);
      try {
        ws?.close();
      } catch {
        /* já fechado */
      }
    };
  }, [token]);
}
