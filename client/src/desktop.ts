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
};

/** Token (ou erro) do login Google que voltou pelo deep link finfo://auth. */
export type DesktopAuthPayload = {
  token?: string;
  error?: string;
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
