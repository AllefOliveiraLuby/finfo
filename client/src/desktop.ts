// Ponte do app de desktop (Electron) — ver desktop-electron/preload.js.
//
// No web, `window.finfo` não existe e tudo aqui degrada para `false` /
// erro capturado, sem tocar no comportamento do navegador. No app de
// desktop, o preload expõe `window.finfo` com contextIsolation ON — o
// renderer nunca vê o Node, só estes canais IPC nomeados.
export type CaptureSource = {
  /** Id do desktopCapturer: "screen:..." para telas, "window:..." para janelas. */
  id: string;
  /** Nome da tela ("Tela 1") ou título da janela. */
  name: string;
  /** Miniatura 320x180 como data URL (PNG), ou "" se indisponível. */
  thumbnail: string;
  /** Ícone do app dono da janela como data URL (PNG); "" para telas. */
  appIcon: string;
};

export type FinfoDesktopApi = {
  isDesktop: () => boolean;
  getVersion: () => Promise<string>;
  /**
   * Escreve texto no clipboard do sistema pelo main (fix 2026-12-11).
   * O renderer não pode confiar em navigator.clipboard.writeText() no
   * app instalado (permissão clipboard-sanitized-write negada no
   * renderer / falta de foco) — o main escreve com o clipboard do
   * Electron e devolve se copiou de verdade. false para texto
   * inválido/vazio ou se a escrita falhar.
   */
  writeClipboard: (text: string) => Promise<boolean>;
  getPlatform: () => string;
  onDeepLink: (cb: (payload: { code: string; url: string }) => void) => () => void;
  /** Lista telas e janelas capturáveis (miniaturas incluídas). */
  listCaptureSources: () => Promise<CaptureSource[]>;
  /**
   * Grava a fonte escolhida para o PRÓXIMO getDisplayMedia. O handler do
   * main valida o id contra um getSources fresco e limpa a escolha depois
   * de usar (uso único). `audio: true` pede o áudio do sistema (loopback,
   * só no Windows e só faz sentido para telas).
   */
  setCaptureSource: (id: string, opts?: { audio?: boolean }) => Promise<boolean>;
  /** Confirma o caminho de áudio nativo do desktop. */
  getAudioInfo: () => Promise<{ native: boolean; platform: string }>;
  /**
   * Pop-out da transmissão (Go Live): fixa ESTA janela no topo
   * ("Ficar no topo" / "Remover do topo", igual ao Discord). O main
   * aplica na janela que enviou o IPC — o pop-out fixa a si mesmo.
   * false no web ou se falhar.
   */
  setAlwaysOnTop: (enabled: boolean) => Promise<boolean>;
  /**
   * Fecha ESTA janela pelo main. Nunca window.close() no renderer — no
   * Electron 44 ele destrói a janela sem passar pelo handler de
   * fechar-para-bandeja do main (a presença some em < 10 s). Na janela
   * principal o handler esconde para a bandeja; no pop-out a janela é
   * destruída de verdade. false no web ou se falhar.
   */
  closeWindow: () => Promise<boolean>;
  /**
   * Inicia o keepalive de voz/share no processo main (Go Live, segundo
   * plano, Fase 0): o main repete os POSTs de presença (voiceHeartbeat
   * 4 s, shareHeartbeat 10 s) mesmo com o renderer escondido/throttled.
   * O token vive só na memória do main, nunca em disco. Chamar de novo
   * substitui o registro anterior. false no web ou se falhar.
   */
  keepaliveStart: (payload: KeepalivePayload) => Promise<boolean>;
  /** Atualiza mudo/compartilhando/câmera do registro de keepalive. */
  keepaliveUpdate: (patch: { muted?: boolean; sharing?: boolean; video?: boolean }) => Promise<boolean>;
  /** Para o keepalive do main (saiu da voz e da sessão de share). */
  keepaliveStop: () => Promise<boolean>;
  /**
   * Registra cb para quando o main perder o keepalive (3 falhas
   * seguidas ou sessão morta no servidor); retorna unsubscribe.
   */
  onKeepaliveLost: (cb: (payload: KeepaliveLostPayload) => void) => () => void;
  /**
   * Abre o login Google no navegador do sistema (o Google bloqueia o
   * login dentro da janela do Electron). O token volta por deep link
   * finfo://auth — ver onAuthToken. false se não conseguiu abrir.
   */
  openGoogleAuth: () => Promise<boolean>;
  /** Registra cb para o token do login Google que voltou pelo deep link. */
  onAuthToken: (cb: (payload: DesktopAuthPayload) => void) => () => void;
  /**
   * Pede uma verificação de atualização (electron-updater, provedor
   * GitHub). O resultado chega por onUpdateEvent; o retorno só diz se a
   * verificação foi disparada. Em dev, { ok: false, error: "dev" }.
   */
  checkForUpdates: () => Promise<UpdateActionResult>;
  /**
   * Baixa a atualização disponível (só depois de um evento "available").
   * Sem atualização disponível, { ok: false, error: "no-update" }.
   */
  downloadUpdate: () => Promise<UpdateActionResult>;
  /**
   * Fecha o app e instala a atualização já baixada. false se não há nada
   * baixado (ou em dev — não faz nada).
   */
  quitAndInstall: () => Promise<boolean>;
  /** Registra cb para os eventos do atualizador; retorna unsubscribe. */
  onUpdateEvent: (cb: (event: UpdateEvent) => void) => () => void;
  /**
   * Lê do sistema operacional se o app abre junto com o Windows
   * (app.getLoginItemSettings). `enabled` é o valor real do SO.
   */
  getAutoStart: () => Promise<AutoStartResult>;
  /**
   * Liga/desliga abrir junto com o Windows. Devolve o valor real
   * aplicado pelo SO (`ok: false` se não aplicou).
   */
  setAutoStart: (enabled: boolean) => Promise<AutoStartResult>;
  /**
   * Lê se fechar a janela minimiza para a bandeja (padrão: ligado).
   * Preferência guardada no main (userData), não no SO.
   */
  getMinimizeToTray: () => Promise<AutoStartResult>;
  /**
   * Liga/desliga "fechar minimiza para a bandeja". Devolve o valor
   * aplicado (`ok: false` se não aplicou).
   */
  setMinimizeToTray: (enabled: boolean) => Promise<AutoStartResult>;
};

/** Token (ou erro) do login Google que voltou pelo deep link finfo://auth. */
export type DesktopAuthPayload = {
  token?: string;
  error?: string;
};

/**
 * Evento do atualizador do app (Electron), emitido pelo main e entregue
 * pelo preload via onUpdateEvent. A versão é a da release mais recente
 * (ex.: "1.0.1"); "error" traz a mensagem já em pt-BR, pronta para a tela.
 */
export type UpdateEvent =
  | { type: "checking" }
  | { type: "available"; version: string | null }
  | { type: "not-available" }
  | { type: "progress"; percent: number; transferred: number; total: number }
  | { type: "downloaded"; version: string | null }
  | { type: "error"; message: string };

/** Resposta dos IPCs de auto-start: ok quando o SO aplicou o valor pedido. */
export type AutoStartResult = {
  ok: boolean;
  /** Valor real aplicado no sistema operacional. */
  enabled: boolean;
};

/** Resposta dos IPCs de atualização: ok quando a ação foi disparada. */
export type UpdateActionResult = {
  ok: boolean;
  /**
   * "dev" = app não empacotado (modo de desenvolvimento);
   * "no-update" = não há atualização disponível para baixar;
   * "unknown" = a ponte não respondeu.
   */
  error?: string;
  /** "checking" quando já há uma verificação em andamento. */
  status?: string;
};

/** Registro do keepalive no main (Go Live, segundo plano, Fase 0). */
export type KeepalivePayload = {
  token: string;
  roomId?: string;
  peerId?: string;
  muted?: boolean;
  sharing?: boolean;
  video?: boolean;
  shareSessionId?: string;
};

/** Aviso do main quando o keepalive se perde. */
export type KeepaliveLostPayload = {
  channel?: string;
  present?: boolean;
  active?: boolean;
};

declare global {
  interface Window {
    finfo?: FinfoDesktopApi;
  }
}

/** true só dentro do app Electron (o preload responde `true`). */
export function isDesktopApp(): boolean {
  try {
    return window.finfo?.isDesktop?.() === true;
  } catch {
    return false;
  }
}

/** true quando o id é de uma tela inteira (e não de uma janela). */
export function isScreenSourceId(id: string): boolean {
  return id.startsWith("screen:");
}

/** Lista as fontes de captura no desktop; [] no web ou se falhar. */
export async function listCaptureSources(): Promise<CaptureSource[]> {
  try {
    const list = await window.finfo?.listCaptureSources?.();
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/**
 * Abre o login Google no navegador do sistema (só no desktop; no web
 * devolve false e o cliente usa a navegação normal para /auth/google).
 */
export async function openGoogleAuth(): Promise<boolean> {
  try {
    return (await window.finfo?.openGoogleAuth?.()) === true;
  } catch {
    return false;
  }
}

/** Grava a escolha para o próximo getDisplayMedia; false no web/falha. */
export async function setCaptureSource(id: string, opts?: { audio?: boolean }): Promise<boolean> {
  try {
    return (await window.finfo?.setCaptureSource?.(id, opts)) === true;
  } catch {
    return false;
  }
}

/**
 * Pop-out da transmissão (Go Live): fixa ESTA janela no topo ("Ficar
 * no topo" / "Remover do topo"). Só existe no app de desktop — no web
 * devolve false e o botão de fixar nem aparece.
 */
export async function setAlwaysOnTop(enabled: boolean): Promise<boolean> {
  try {
    return (await window.finfo?.setAlwaysOnTop?.(enabled)) === true;
  } catch {
    return false;
  }
}

/**
 * Fecha ESTA janela pelo main (ver FinfoDesktopApi.closeWindow). No web
 * devolve false — a janela do navegador não pode ser fechada por script.
 */
export async function closeWindow(): Promise<boolean> {
  try {
    return (await window.finfo?.closeWindow?.()) === true;
  } catch {
    return false;
  }
}

/**
 * Inicia/substitui o keepalive de voz/share no processo main. No web
 * devolve false (o renderer mantém os heartbeats sozinho).
 */
export async function keepaliveStart(payload: KeepalivePayload): Promise<boolean> {
  try {
    return (await window.finfo?.keepaliveStart?.(payload)) === true;
  } catch {
    return false;
  }
}

/** Atualiza mudo/compartilhando/câmera do registro de keepalive. */
export async function keepaliveUpdate(patch: { muted?: boolean; sharing?: boolean; video?: boolean }): Promise<boolean> {
  try {
    return (await window.finfo?.keepaliveUpdate?.(patch)) === true;
  } catch {
    return false;
  }
}

/** Para o keepalive do main. */
export async function keepaliveStop(): Promise<boolean> {
  try {
    return (await window.finfo?.keepaliveStop?.()) === true;
  } catch {
    return false;
  }
}

/**
 * Assina o aviso de keepalive perdido; retorna unsubscribe. No web,
 * devolve um unsubscribe vazio.
 */
export function onKeepaliveLost(cb: (payload: KeepaliveLostPayload) => void): () => void {
  try {
    return window.finfo?.onKeepaliveLost?.(cb) ?? (() => {});
  } catch {
    return () => {};
  }
}

/** Versão do app instalado (package.json); null no web ou se falhar. */
export async function getAppVersion(): Promise<string | null> {
  try {
    const v = await window.finfo?.getVersion?.();
    return typeof v === "string" && v ? v : null;
  } catch {
    return null;
  }
}

/**
 * Escreve texto no clipboard do sistema (fix 2026-12-11); devolve se
 * copiou de verdade. No desktop, usa o clipboard do Electron via IPC
 * (não depende da permissão do renderer nem de foco); no web, usa a
 * API padrão do navegador. false no web, sem ponte, ou se falhar.
 */
export async function writeClipboard(text: string): Promise<boolean> {
  try {
    const ok = await window.finfo?.writeClipboard?.(text);
    return ok === true;
  } catch {
    return false;
  }
}

/**
 * Pede uma verificação de atualização; o resultado chega por
 * onUpdateEvent. No web, { ok: false, error: "unknown" }.
 */
export async function checkForUpdates(): Promise<UpdateActionResult> {
  try {
    const res = await window.finfo?.checkForUpdates?.();
    return res && typeof res === "object" ? res : { ok: false, error: "unknown" };
  } catch {
    return { ok: false, error: "unknown" };
  }
}

/** Baixa a atualização disponível; o progresso chega por onUpdateEvent. */
export async function downloadUpdate(): Promise<UpdateActionResult> {
  try {
    const res = await window.finfo?.downloadUpdate?.();
    return res && typeof res === "object" ? res : { ok: false, error: "unknown" };
  } catch {
    return { ok: false, error: "unknown" };
  }
}

/** Fecha o app e instala a atualização baixada; false no web/falha. */
export async function quitAndInstall(): Promise<boolean> {
  try {
    return (await window.finfo?.quitAndInstall?.()) === true;
  } catch {
    return false;
  }
}

/**
 * Assina os eventos do atualizador; retorna unsubscribe. No web, devolve
 * um unsubscribe vazio (nenhum evento chega).
 */
export function onUpdateEvent(cb: (event: UpdateEvent) => void): () => void {
  try {
    return window.finfo?.onUpdateEvent?.(cb) ?? (() => {});
  } catch {
    return () => {};
  }
}

/**
 * Lê do sistema operacional se o app abre junto com o Windows. No web,
 * { ok: false, enabled: false }.
 */
export async function getAutoStart(): Promise<AutoStartResult> {
  try {
    const res = await window.finfo?.getAutoStart?.();
    return res && typeof res === "object" && typeof res.enabled === "boolean"
      ? res
      : { ok: false, enabled: false };
  } catch {
    return { ok: false, enabled: false };
  }
}

/**
 * Liga/desliga abrir junto com o Windows; devolve o valor real aplicado
 * pelo SO. No web, { ok: false, enabled: false }.
 */
export async function setAutoStart(enabled: boolean): Promise<AutoStartResult> {
  try {
    const res = await window.finfo?.setAutoStart?.(enabled);
    return res && typeof res === "object" && typeof res.enabled === "boolean"
      ? res
      : { ok: false, enabled: false };
  } catch {
    return { ok: false, enabled: false };
  }
}

/**
 * Lê se fechar a janela minimiza para a bandeja (padrão: ligado).
 * No web, { ok: false, enabled: false }.
 */
export async function getMinimizeToTray(): Promise<AutoStartResult> {
  try {
    const res = await window.finfo?.getMinimizeToTray?.();
    return res && typeof res === "object" && typeof res.enabled === "boolean"
      ? res
      : { ok: false, enabled: false };
  } catch {
    return { ok: false, enabled: false };
  }
}

/**
 * Liga/desliga "fechar minimiza para a bandeja"; devolve o valor
 * aplicado. No web, { ok: false, enabled: false }.
 */
export async function setMinimizeToTray(enabled: boolean): Promise<AutoStartResult> {
  try {
    const res = await window.finfo?.setMinimizeToTray?.(enabled);
    return res && typeof res === "object" && typeof res.enabled === "boolean"
      ? res
      : { ok: false, enabled: false };
  } catch {
    return { ok: false, enabled: false };
  }
}
