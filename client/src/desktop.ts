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
