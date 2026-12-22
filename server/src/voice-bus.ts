// Avisos da voz em memória: quem espera sinais ou mudança de presença é
// acordado na hora, em vez de perguntar ao banco a cada 600 ms. Os dados
// continuam no SQLite; aqui só existe o "tem novidade". Vale para um
// processo só, como o resto do estado efêmero da voz.

/** Espera máxima de uma consulta: abaixo dos 10 s de ociosidade em que o
 * Bun (e muitos proxies) derrubam a conexão. */
export const VOICE_WAIT_MAX_MS = 8000;

type Wake = "news" | "timeout" | "replaced";

// O número começa no relógio para seguir crescendo depois de um reinício.
let lastSeq = Date.now();
const bootSeq = lastSeq;
const seqByRoom = new Map<string, number>();
const joinedAt = new Map<string, number>();
const peerKey = (roomId: string, peerId: string) => `${roomId}\n${peerId}`;

/** Quem espera algo. "pending" cobre o aviso que chega entre a leitura do
 * banco e o começo da espera: sem ele esse aviso se perderia. */
class Waiter {
  private pending = false;
  private replaced = false;
  private resolve: ((why: Wake) => void) | null = null;

  wake(): void {
    if (this.resolve) this.resolve("news");
    else this.pending = true;
  }

  replace(): void {
    this.replaced = true;
    this.resolve?.("replaced");
  }

  wait(ms: number): Promise<Wake> {
    if (this.replaced) return Promise.resolve("replaced");
    if (this.pending) {
      this.pending = false;
      return Promise.resolve("news");
    }
    if (ms <= 0) return Promise.resolve("timeout");
    return new Promise((done) => {
      const timer = setTimeout(() => this.resolve?.("timeout"), ms);
      this.resolve = (why) => {
        clearTimeout(timer);
        this.resolve = null;
        done(why);
      };
    });
  }
}

const peerWaiters = new Map<string, Waiter>();
const roomWaiters = new Map<string, Set<Waiter>>();

/** Um peer tem uma espera por vez: a nova encerra a anterior, que pode ser
 * de uma aba que já fechou e levaria embora o sinal da sessão nova. */
export function openPeerWaiter(roomId: string, peerId: string): { wait: Waiter["wait"]; close: () => void } {
  const key = peerKey(roomId, peerId);
  peerWaiters.get(key)?.replace();
  const waiter = new Waiter();
  peerWaiters.set(key, waiter);
  const room = watchRooms([roomId], waiter);
  return {
    wait: (ms) => waiter.wait(ms),
    close: () => {
      room();
      if (peerWaiters.get(key) === waiter) peerWaiters.delete(key);
    },
  };
}

/** Espera mudança de presença em qualquer uma das salas. */
export function openRoomsWaiter(roomIds: string[]): { wait: Waiter["wait"]; close: () => void } {
  const waiter = new Waiter();
  return { wait: (ms) => waiter.wait(ms), close: watchRooms(roomIds, waiter) };
}

function watchRooms(roomIds: string[], waiter: Waiter): () => void {
  for (const id of roomIds) {
    const set = roomWaiters.get(id) ?? new Set<Waiter>();
    set.add(waiter);
    roomWaiters.set(id, set);
  }
  return () => {
    for (const id of roomIds) {
      const set = roomWaiters.get(id);
      set?.delete(waiter);
      if (set?.size === 0) roomWaiters.delete(id);
    }
  };
}

/** Chegou sinal para este peer. */
export function notifySignal(roomId: string, peerId: string): void {
  peerWaiters.get(peerKey(roomId, peerId))?.wake();
}

/** Alguém entrou, saiu ou mudou de estado nesta sala. */
export function bumpPresence(roomId: string): void {
  lastSeq = Math.max(lastSeq + 1, Date.now());
  seqByRoom.set(roomId, lastSeq);
  for (const waiter of roomWaiters.get(roomId) ?? []) waiter.wake();
}

/** Versão da presença da sala. Ler ANTES de consultar os participantes:
 * assim a lista é sempre tão nova quanto a versão, ou mais. */
export function presenceSeq(roomId: string): number {
  return seqByRoom.get(roomId) ?? bootSeq;
}

/** Registra a entrada do peer. Muda a cada entrada, para os outros saberem
 * que ele voltou e que a conexão antiga com ele não serve mais. */
export function markJoined(roomId: string, peerId: string): void {
  joinedAt.set(peerKey(roomId, peerId), Math.max(Date.now(), (joinedAt.get(peerKey(roomId, peerId)) ?? 0) + 1));
}

export function clearJoined(roomId: string, peerId: string): void {
  joinedAt.delete(peerKey(roomId, peerId));
}

/** null sem registro (servidor reiniciou no meio da chamada). */
export function joinedAtOf(roomId: string, peerId: string): number | null {
  return joinedAt.get(peerKey(roomId, peerId)) ?? null;
}

// Tempo parado esperando não é lentidão do servidor: sai das métricas.
const waited = new WeakMap<object, number>();
export function addWaited(args: object, ms: number): void {
  waited.set(args, (waited.get(args) ?? 0) + ms);
}
export function takeWaited(args: unknown): number {
  return typeof args === "object" && args !== null ? (waited.get(args) ?? 0) : 0;
}
