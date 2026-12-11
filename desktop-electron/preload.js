// FinFo desktop — preload (ponte segura entre o main e o renderer).
//
// Roda com contextIsolation + sandbox. O renderer NÃO tem acesso ao Node:
// só vê `window.finfo`, com esta superfície mínima:
//
//   window.finfo.isDesktop()        -> true (o cliente pode saber que está
//                                        no app, sem checar user agent)
//   window.finfo.getVersion()       -> Promise<string> com a versão do
//                                        app (package.json, via IPC)
//   window.finfo.writeClipboard(text) -> Promise<boolean>: escreve texto
//                                        no clipboard do sistema pelo main
//                                        (o renderer não pode confiar em
//                                        navigator.clipboard no app
//                                        instalado — ver main.js); false
//                                        se não copiou
//   window.finfo.getPlatform()      -> "win32" | "darwin" | "linux"
//   window.finfo.onDeepLink(cb)     -> registra cb({ code, url }) para
//                                        links finfo://invite/<code>
//                                        recebidos com o app aberto;
//                                        se o convite chegou antes da
//                                        assinatura, é entregue na hora
//                                        (buffer, igual ao token de login);
//                                        retorna função para cancelar
//   window.finfo.listCaptureSources() -> Promise<{ id, name, thumbnail,
//                                        appIcon }[]> com as telas e
//                                        janelas capturáveis (miniaturas
//                                        como data URL; ver main.js)
//   window.finfo.setCaptureSource(id, { audio }) -> grava a fonte para o
//                                        próximo getDisplayMedia (o
//                                        handler do main resolve com ela)
//   window.finfo.getAudioInfo()     -> Promise<{ native: true, platform }>
//                                        confirma o caminho de áudio
//                                        nativo do desktop
//   window.finfo.openGoogleAuth()   -> Promise<boolean>: abre o login
//                                        Google no navegador do sistema
//                                        (o Google bloqueia o login dentro
//                                        da janela do Electron); o token
//                                        volta por deep link finfo://auth
//   window.finfo.onAuthToken(cb)    -> registra cb({ token?, error? })
//                                        para o token do login Google que
//                                        voltou pelo deep link; retorna
//                                        função para cancelar
//   window.finfo.checkForUpdates()  -> Promise<{ ok, error? }>: pede uma
//                                        verificação de atualização (o
//                                        resultado chega por onUpdateEvent)
//   window.finfo.downloadUpdate()   -> Promise<{ ok, error? }>: baixa a
//                                        atualização disponível
//   window.finfo.quitAndInstall()   -> Promise<boolean>: fecha o app e
//                                        instala a atualização baixada
//   window.finfo.onUpdateEvent(cb)  -> registra cb(evento) para os eventos
//                                        do atualizador (checking /
//                                        available / not-available /
//                                        progress / downloaded / error);
//                                        retorna função para cancelar
//   window.finfo.getAutoStart()     -> Promise<{ ok, enabled }>: lê do
//                                        sistema operacional se o app abre
//                                        junto com o Windows (no Linux, o
//                                        arquivo .desktop em
//                                        ~/.config/autostart — o
//                                        setLoginItemSettings do Electron
//                                        não funciona lá)
//   window.finfo.setAutoStart(on)   -> Promise<{ ok, enabled }>: liga ou
//                                        desliga abrir junto com o Windows;
//                                        devolve o valor real aplicado
//   window.finfo.getMinimizeToTray() -> Promise<{ ok, enabled }>: lê se
//                                        fechar a janela minimiza para a
//                                        bandeja (padrão: ligado)
//   window.finfo.setMinimizeToTray(on) -> Promise<{ ok, enabled }>: liga
//                                        ou desliga "fechar minimiza para
//                                        a bandeja"
//
// Não há controles de janela aqui: a v1 usa a barra de título nativa.
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

const deepLinkListeners = new Set();
const authTokenListeners = new Set();
const updateListeners = new Set();

// Token do login Google que chegou antes de o cliente assinar onAuthToken
// (a entrega acontece no did-finish-load e o React pode ainda não ter
// montado o listener): fica guardado e é entregue na primeira assinatura.
let pendingAuthToken = null;

// Convite que chegou antes de o cliente assinar onDeepLink (mesma corrida
// do token: o main envia o evento e o React pode ainda não ter montado o
// listener): fica guardado e é entregue na primeira assinatura.
let pendingDeepLink = null;

ipcRenderer.on("finfo:deep-link", (_event, payload) => {
  if (deepLinkListeners.size === 0) {
    pendingDeepLink = payload;
    return;
  }
  for (const listener of [...deepLinkListeners]) {
    try {
      listener(payload);
    } catch (err) {
      console.error("[finfo] erro no listener de deep link:", err);
    }
  }
});

// Token do login Google que voltou pelo deep link finfo://auth
// ({ token } no sucesso, { error } na falha). O main só envia depois
// que o usuário completou o login no navegador do sistema.
ipcRenderer.on("finfo:auth-token", (_event, payload) => {
  if (authTokenListeners.size === 0) {
    pendingAuthToken = payload;
    return;
  }
  for (const listener of [...authTokenListeners]) {
    try {
      listener(payload);
    } catch (err) {
      console.error("[finfo] erro no listener de token de login:", err);
    }
  }
});

// Eventos do atualizador (electron-updater): checking, available,
// not-available, progress, downloaded, error. O main emite; o renderer
// assina por onUpdateEvent (o estado vive no React, não aqui).
ipcRenderer.on("finfo:update-event", (_event, payload) => {
  for (const listener of [...updateListeners]) {
    try {
      listener(payload);
    } catch (err) {
      console.error("[finfo] erro no listener de atualização:", err);
    }
  }
});

// Keepalive perdido (Go Live, segundo plano): o main não conseguiu
// manter a presença de voz/share viva (3 falhas seguidas ou sessão
// morta no servidor). O renderer assina por onKeepaliveLost.
const keepaliveLostListeners = new Set();
ipcRenderer.on("finfo:keepalive-lost", (_event, payload) => {
  for (const listener of [...keepaliveLostListeners]) {
    try {
      listener(payload);
    } catch (err) {
      console.error("[finfo] erro no listener de keepalive:", err);
    }
  }
});

contextBridge.exposeInMainWorld("finfo", {
  isDesktop: () => true,

  getVersion: () => ipcRenderer.invoke("finfo:get-version"),

  // Copiar para o clipboard do sistema pelo main (fix 2026-12-11):
  // navigator.clipboard.writeText() falha no app instalado (permissão
  // negada no renderer / falta de foco) e o renderer não tem como
  // saber se copiou. O main escreve com o clipboard do Electron e
  // devolve boolean — false também para texto inválido/vazio.
  writeClipboard: (text) => {
    if (typeof text !== "string" || text.length === 0) {
      return Promise.resolve(false);
    }
    return ipcRenderer.invoke("finfo:write-clipboard", text);
  },

  getPlatform: () => process.platform,

  onDeepLink: (callback) => {
    if (typeof callback !== "function") {
      throw new TypeError("onDeepLink espera uma função");
    }
    deepLinkListeners.add(callback);
    if (pendingDeepLink) {
      const payload = pendingDeepLink;
      pendingDeepLink = null;
      try {
        callback(payload);
      } catch (err) {
        console.error("[finfo] erro no listener de deep link:", err);
      }
    }
    return () => {
      deepLinkListeners.delete(callback);
    };
  },

  listCaptureSources: () => ipcRenderer.invoke("finfo:list-capture-sources"),

  setCaptureSource: (id, opts) => {
    if (typeof id !== "string" || !id) {
      return Promise.reject(new TypeError("setCaptureSource espera um id de fonte"));
    }
    return ipcRenderer.invoke("finfo:set-capture-source", id, {
      audio: opts?.audio === true,
    });
  },

  getAudioInfo: () => ipcRenderer.invoke("finfo:get-audio-info"),

  // Pop-out da transmissão (Go Live): fixa ESTA janela no topo
  // ("Ficar no topo" / "Remover do topo", igual ao Discord). O main
  // aplica na janela que enviou o IPC — o pop-out fixa a si mesmo.
  setAlwaysOnTop: (enabled) => ipcRenderer.invoke("finfo:set-always-on-top", enabled === true),

  // Fecha ESTA janela pelo main — nunca window.close() no renderer (ver
  // main.js: contorna o handler de fechar-para-bandeja no Electron 44).
  closeWindow: () => ipcRenderer.invoke("finfo:close-window"),

  // Keepalive de voz/share no processo main (Go Live, segundo plano):
  // o main repete os POSTs de presença (voiceHeartbeat 4 s,
  // shareHeartbeat 10 s) mesmo com o renderer escondido/throttled.
  // O token vive só na memória do main, nunca em disco.
  keepaliveStart: (payload) => ipcRenderer.invoke("finfo:keepalive-start", payload ?? {}),
  keepaliveUpdate: (patch) => ipcRenderer.invoke("finfo:keepalive-update", patch ?? {}),
  keepaliveStop: () => ipcRenderer.invoke("finfo:keepalive-stop"),
  onKeepaliveLost: (callback) => {
    if (typeof callback !== "function") {
      throw new TypeError("onKeepaliveLost espera uma função");
    }
    keepaliveLostListeners.add(callback);
    return () => keepaliveLostListeners.delete(callback);
  },

  // Login Google no desktop: abre /auth/google?desktop=1 no navegador do
  // sistema (o Google bloqueia o login dentro da janela do Electron) e
  // o token volta por deep link finfo://auth (ver onAuthToken).
  openGoogleAuth: () => ipcRenderer.invoke("finfo:open-google-auth"),

  // Registra cb({ token?, error? }) para o token do login Google que
  // voltou pelo deep link; retorna função para cancelar. Se o token já
  // chegou antes da assinatura (a entrega é no did-finish-load e o React
  // pode ainda não ter montado), entrega imediatamente.
  onAuthToken: (callback) => {
    if (typeof callback !== "function") {
      throw new TypeError("onAuthToken espera uma função");
    }
    authTokenListeners.add(callback);
    if (pendingAuthToken) {
      const payload = pendingAuthToken;
      pendingAuthToken = null;
      try {
        callback(payload);
      } catch (err) {
        console.error("[finfo] erro no listener de token de login:", err);
      }
    }
    return () => {
      authTokenListeners.delete(callback);
    };
  },

  // Atualizações do app (electron-updater, provedor GitHub): o resultado
  // da verificação/download chega por onUpdateEvent; o retorno do invoke
  // só diz se a ação foi disparada ({ ok, error? } — "dev" no modo de
  // desenvolvimento, "no-update" quando não há o que baixar).
  checkForUpdates: () => ipcRenderer.invoke("finfo:check-for-updates"),

  downloadUpdate: () => ipcRenderer.invoke("finfo:download-update"),

  quitAndInstall: () => ipcRenderer.invoke("finfo:quit-and-install"),

  // Registra cb(evento) para os eventos do atualizador; retorna função
  // para cancelar. Eventos: { type: "checking" }, { type: "available",
  // version }, { type: "not-available" }, { type: "progress", percent,
  // transferred, total }, { type: "downloaded", version },
  // { type: "error", message }.
  onUpdateEvent: (callback) => {
    if (typeof callback !== "function") {
      throw new TypeError("onUpdateEvent espera uma função");
    }
    updateListeners.add(callback);
    return () => {
      updateListeners.delete(callback);
    };
  },

  // Iniciar com o Windows: lê (get) e grava (set) a configuração real
  // do sistema operacional (app.setLoginItemSettings no main). O set
  // devolve o valor aplicado — o renderer mostra o que o SO vai fazer,
  // não um palpite.
  getAutoStart: () => ipcRenderer.invoke("finfo:get-auto-start"),

  setAutoStart: (enabled) => ipcRenderer.invoke("finfo:set-auto-start", enabled === true),

  // Fechar minimiza para a bandeja (1.0.14): preferência guardada no main
  // (userData), padrão ligado. O set devolve o valor aplicado.
  getMinimizeToTray: () => ipcRenderer.invoke("finfo:get-minimize-to-tray"),

  setMinimizeToTray: (enabled) => ipcRenderer.invoke("finfo:set-minimize-to-tray", enabled === true),
});
