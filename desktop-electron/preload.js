// FinFo desktop — preload (ponte segura entre o main e o renderer).
//
// Roda com contextIsolation + sandbox. O renderer NÃO tem acesso ao Node:
// só vê `window.finfo`, com esta superfície mínima:
//
//   window.finfo.isDesktop()        -> true (o cliente pode saber que está
//                                        no app, sem checar user agent)
//   window.finfo.getVersion()       -> Promise<string> com a versão do
//                                        app (package.json, via IPC)
//   window.finfo.getPlatform()      -> "win32" | "darwin" | "linux"
//   window.finfo.onDeepLink(cb)     -> registra cb({ code, url }) para
//                                        links finfo://invite/<code>
//                                        recebidos com o app aberto;
//                                        retorna função para cancelar
//
// Não há controles de janela aqui: a v1 usa a barra de título nativa.
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

const deepLinkListeners = new Set();

ipcRenderer.on("finfo:deep-link", (_event, payload) => {
  for (const listener of [...deepLinkListeners]) {
    try {
      listener(payload);
    } catch (err) {
      console.error("[finfo] erro no listener de deep link:", err);
    }
  }
});

contextBridge.exposeInMainWorld("finfo", {
  isDesktop: () => true,

  getVersion: () => ipcRenderer.invoke("finfo:get-version"),

  getPlatform: () => process.platform,

  onDeepLink: (callback) => {
    if (typeof callback !== "function") {
      throw new TypeError("onDeepLink espera uma função");
    }
    deepLinkListeners.add(callback);
    return () => {
      deepLinkListeners.delete(callback);
    };
  },
});
