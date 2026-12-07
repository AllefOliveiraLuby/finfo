// FinFo Activity SDK (Fase 4) — a ponte postMessage entre a página de
// uma Activity (aberta num iframe dentro do FinFo) e o FinFo.
//
// Uso na página da atividade — sem build, só o <script>:
//
//   <script src="https://finfo.rtsystems.app/activity-sdk.js"></script>
//   <script>
//     const ctx = await FinfoActivity.getContext();
//     // ctx.user, ctx.group, ctx.room, ctx.voice, ctx.activity
//     FinfoActivity.setActivity({ name: "Jogo da Velha", details: "X 2 × 1 O" });
//     FinfoActivity.onEvent("closed", () => { /* o painel foi fechado */ });
//   </script>
//
// Segurança (o essencial): o SDK descobre a origem do FinFo pelo
// <script> que o carregou e SÓ fala com ela — envia postMessage com
// targetOrigin igual a essa origem e ignora qualquer mensagem que não
// venha dela. A página da atividade nunca recebe tokens nem segredos:
// o contexto é só perfil público, grupo, sala e estado de voz.
//
// O arquivo é TypeScript sem dependências e sem imports; o servidor
// serve o JS transpilado em GET /activity-sdk.js (ver server.ts), por
// isso NÃO use aqui imports, enums nem APIs de build — só JS/TS plano.
// A referência completa está em docs/finfo-api.md §4.3.

interface ActivityUser {
  id: string;
  username: string;
  displayName: string;
}

interface ActivityContext {
  user: ActivityUser;
  group: { id: string; name: string; icon: string };
  room: { id: string; name: string };
  /** Se quem lançou a atividade está na voz da sala. */
  voice: { inVoice: boolean };
  activity: { id: string; appId: string; appName: string; name: string; url: string };
}

interface ActivityPresence {
  name?: string;
  details?: string;
  state?: string;
}

type ActivityEventHandler = (data: unknown) => void;

interface FinfoActivityApi {
  getContext: () => Promise<ActivityContext>;
  setActivity: (activity: ActivityPresence) => void;
  close: () => void;
  onEvent: (type: string, handler: ActivityEventHandler) => void;
  offEvent: (type: string, handler: ActivityEventHandler) => void;
  onMessage: (handler: (message: unknown) => void) => void;
}

(function () {
  // A origem do FinFo é a origem do <script> que carregou este SDK.
  // Sem ela, o SDK não envia nem aceita nada (não roda fora do iframe
  // do FinFo por acidente).
  var hostOrigin: string | null = null;
  try {
    var script = document.currentScript as HTMLScriptElement | null;
    if (script && script.src) hostOrigin = new URL(script.src).origin;
  } catch {
    hostOrigin = null;
  }

  var nextId = 1;
  var pending = new Map<number, { resolve: (ctx: ActivityContext) => void; reject: (err: Error) => void }>();
  var eventHandlers = new Map<string, Set<ActivityEventHandler>>();
  var messageHandlers = new Set<(message: unknown) => void>();

  function post(message: Record<string, unknown>): void {
    if (!hostOrigin) return;
    try {
      window.parent.postMessage(message, hostOrigin);
    } catch {
      // O iframe foi fechado no meio do envio: nada a fazer.
    }
  }

  function onWindowMessage(event: MessageEvent): void {
    // Só o FinFo fala com a atividade — qualquer outra origem é ignorada.
    if (!hostOrigin || event.origin !== hostOrigin) return;
    var data = event.data as Record<string, unknown> | null;
    if (!data || typeof data !== "object") return;
    for (const h of messageHandlers) {
      try {
        h(data);
      } catch {
        // Um handler não pode derrubar os outros.
      }
    }
    if (data.type === "finfo:context" && typeof data.id === "number") {
      var waiter = pending.get(data.id);
      if (waiter) {
        pending.delete(data.id);
        waiter.resolve(data.context as ActivityContext);
      }
      return;
    }
    if (data.type === "finfo:event" && typeof data.event === "string") {
      var handlers = eventHandlers.get(data.event);
      if (handlers) {
        for (const h of handlers) {
          try {
            h(data.data ?? null);
          } catch {
            // Um handler não pode derrubar os outros.
          }
        }
      }
    }
  }

  window.addEventListener("message", onWindowMessage);

  var api: FinfoActivityApi = {
    getContext: function (): Promise<ActivityContext> {
      return new Promise(function (resolve, reject) {
        if (!hostOrigin) {
          reject(new Error("FinFo Activity SDK: origem do FinFo não encontrada (o SDK precisa ser carregado de /activity-sdk.js)."));
          return;
        }
        var id = nextId++;
        pending.set(id, { resolve: resolve, reject: reject });
        post({ type: "finfo:get-context", id: id });
        // Sem resposta em 10 s, a espera morre em vez de travar a página.
        window.setTimeout(function () {
          if (pending.has(id)) {
            pending.delete(id);
            reject(new Error("FinFo Activity SDK: o FinFo não respondeu a getContext()."));
          }
        }, 10_000);
      });
    },

    // A presença do usuário vira a atividade (o FinFo mostra "Jogando
    // <name>" na lista de membros e despacha PRESENCE_UPDATE).
    setActivity: function (activity: ActivityPresence): void {
      post({ type: "finfo:set-activity", activity: activity });
    },

    // Pede ao FinFo para fechar o painel da atividade.
    close: function (): void {
      post({ type: "finfo:close" });
    },

    onEvent: function (type: string, handler: ActivityEventHandler): void {
      var set = eventHandlers.get(type);
      if (!set) {
        set = new Set();
        eventHandlers.set(type, set);
      }
      set.add(handler);
    },

    offEvent: function (type: string, handler: ActivityEventHandler): void {
      var set = eventHandlers.get(type);
      if (set) set.delete(handler);
    },

    onMessage: function (handler: (message: unknown) => void): void {
      messageHandlers.add(handler);
    },
  };

  (window as unknown as { FinfoActivity: FinfoActivityApi }).FinfoActivity = api;

  // Avisa o FinFo que a atividade carregou: o host responde com o
  // contexto atual (o mesmo de getContext(), sem id).
  post({ type: "finfo:ready" });
})();
