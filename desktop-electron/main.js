// FinFo desktop — processo principal (Electron).
//
// A janela carrega o MESMO cliente React da web (a URL hospedada), como o
// app Tauri faz: o cliente chama a API por caminhos relativos (mesma origem)
// e o login Google usa redirect para o domínio hospedado. Embutir o
// client/dist local (file://) quebraria isso sem mudanças no cliente, por
// isso a v1 carrega a URL remota — ver desktop-electron/README.md.
//
// Segurança: contextIsolation ON, nodeIntegration OFF, sandbox ON. O
// renderer só vê o que o preload expõe em `window.finfo`.
"use strict";

const { app, BrowserWindow, ipcMain, shell } = require("electron");
const path = require("node:path");
const { autoUpdater } = require("electron-updater");

const PROD_URL = "https://finfo.rtsystems.app";
const DEV_URL = "http://localhost:3000";
const PROTOCOL = "finfo";

// URL que a janela carrega:
//   FINFO_URL (se definida) > URL de produção (app empacotado)
//   > servidor local (dev, sem empacotar).
function resolveAppUrl() {
  const fromEnv = (process.env.FINFO_URL || "").trim();
  if (fromEnv) return fromEnv.replace(/\/+$/, "");
  return app.isPackaged ? PROD_URL : DEV_URL;
}

const APP_URL = resolveAppUrl();

let mainWindow = null;
// Link finfo:// recebido antes da janela existir / terminar de carregar.
let pendingDeepLink = null;

// ---------------------------------------------------------------------------
// Deep links: finfo://invite/<code>
// ---------------------------------------------------------------------------

// Extrai o código de convite de uma URL finfo://. Aceita
// finfo://invite/FNF-XXXX (e, por tolerância, finfo://FNF-XXXX).
function parseInviteLink(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== `${PROTOCOL}:`) return null;
    const segments = url.pathname.split("/").filter(Boolean);
    if (url.hostname === "invite" && segments.length >= 1) {
      return segments[0].toUpperCase();
    }
    if (url.hostname && /^[A-Za-z0-9-]+$/.test(url.hostname)) {
      return url.hostname.toUpperCase();
    }
    return null;
  } catch {
    return null;
  }
}

// Entrega o convite ao app já aberto: navega para a rota de convite (o
// cliente já sabe lidar com /invite/<code>, inclusive guardando o código
// em localStorage até o login) e avisa o renderer pela ponte do preload.
function handleDeepLink(raw) {
  const code = parseInviteLink(raw);
  if (!code) {
    console.warn(`[finfo] deep link ignorado (formato desconhecido): ${raw}`);
    return;
  }
  console.log(`[finfo] deep link de convite: ${code}`);
  const inviteUrl = `${APP_URL}/invite/${code}`;
  if (!mainWindow) {
    pendingDeepLink = inviteUrl;
    return;
  }
  deliverInvite(inviteUrl, code);
}

function deliverInvite(inviteUrl, code) {
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
  // Navegar é o mecanismo principal (o cliente lê /invite/<code> da URL).
  // O evento é um extra para um futuro hook do cliente (ver README).
  mainWindow.loadURL(inviteUrl).catch((err) => {
    console.error(`[finfo] falha ao navegar para o convite: ${err.message}`);
  });
  mainWindow.webContents.send("finfo:deep-link", { code, url: inviteUrl });
}

// Links finfo:// passados na linha de comando (Windows: o SO entrega a URL
// como argumento quando o app já está rodando ou ao abrir o app pelo link).
function deepLinkFromArgv(argv) {
  const found = argv.find(
    (arg) => typeof arg === "string" && arg.startsWith(`${PROTOCOL}://`),
  );
  return found || null;
}

// ---------------------------------------------------------------------------
// Janela principal
// ---------------------------------------------------------------------------

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1180,
    minHeight: 700,
    title: "FinFo",
    backgroundColor: "#0e0e13",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  // Links externos (ex.: links colados no chat) abrem no navegador padrão,
  // nunca dentro da janela do app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (new URL(url).origin !== new URL(APP_URL).origin) {
      void shell.openExternal(url);
      return { action: "deny" };
    }
    return { action: "allow" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== new URL(APP_URL).origin) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });

  // Bloqueia webviews embutidas (o cliente não usa nenhuma).
  mainWindow.webContents.on("will-attach-webview", (event) => {
    event.preventDefault();
  });

  mainWindow.webContents.on("did-finish-load", () => {
    console.log(`[finfo] janela carregada: ${mainWindow.webContents.getURL()}`);
    if (pendingDeepLink) {
      const url = pendingDeepLink;
      pendingDeepLink = null;
      const code = parseInviteLink(
        url.replace(APP_URL, `${PROTOCOL}:/`),
      );
      deliverInvite(url, code || "");
    }
    // Smoke test local (FINFO_SMOKE_TEST=1): sai sozinho após carregar.
    if (process.env.FINFO_SMOKE_TEST === "1") {
      console.log("[finfo] smoke test ok — encerrando");
      setTimeout(() => app.quit(), 1000);
    }
  });

  mainWindow.webContents.on(
    "did-fail-load",
    (_event, errorCode, errorDescription, validatedURL) => {
      console.error(
        `[finfo] falha ao carregar ${validatedURL}: ${errorCode} ${errorDescription}`,
      );
    },
  );

  const startUrl = pendingDeepLink || APP_URL;
  pendingDeepLink = null;
  console.log(`[finfo] carregando ${startUrl}`);
  void mainWindow.loadURL(startUrl);
}

// ---------------------------------------------------------------------------
// Auto-updater (electron-updater, provedor GitHub)
// ---------------------------------------------------------------------------

function setupAutoUpdater() {
  if (!app.isPackaged) {
    console.log("[finfo] updater desativado em dev (app não empacotado)");
    return;
  }
  autoUpdater.autoDownload = true;
  autoUpdater.on("checking-for-update", () => {
    console.log("[finfo] updater: verificando atualizações…");
  });
  autoUpdater.on("update-available", (info) => {
    console.log(`[finfo] updater: atualização disponível (${info.version})`);
  });
  autoUpdater.on("update-not-available", () => {
    console.log("[finfo] updater: app atualizado");
  });
  autoUpdater.on("update-downloaded", (info) => {
    console.log(
      `[finfo] updater: ${info.version} baixada — será instalada ao fechar o app`,
    );
  });
  autoUpdater.on("error", (err) => {
    // Esperado enquanto o repo for privado: releases privadas não são
    // baixáveis anonimamente. Ver desktop-electron/README.md.
    console.warn(`[finfo] updater: ${err.message}`);
  });
  void autoUpdater.checkForUpdatesAndNotify().catch((err) => {
    console.warn(`[finfo] updater: ${err.message}`);
  });
}

// ---------------------------------------------------------------------------
// Inicialização
// ---------------------------------------------------------------------------

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  // Segunda instância (ex.: clique num link finfo:// com o app aberto):
  // foca a janela existente e entrega o link.
  app.on("second-instance", (_event, argv) => {
    const link = deepLinkFromArgv(argv);
    if (link) handleDeepLink(link);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  // macOS: links finfo:// chegam por este evento.
  app.on("open-url", (event, url) => {
    event.preventDefault();
    handleDeepLink(url);
  });

  app.whenReady().then(() => {
    // Registra o protocolo finfo:// só no app empacotado: em dev o registro
    // apontaria para o binário do Electron de desenvolvimento.
    if (app.isPackaged) {
      if (!app.isDefaultProtocolClient(PROTOCOL)) {
        app.setAsDefaultProtocolClient(PROTOCOL);
      }
    }

    const firstLink = deepLinkFromArgv(process.argv);
    if (firstLink) {
      const code = parseInviteLink(firstLink);
      if (code) pendingDeepLink = `${APP_URL}/invite/${code}`;
    }

    createWindow();
    setupAutoUpdater();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  // Versão do app para a ponte do preload (o preload em sandbox não pode
  // ler o package.json diretamente).
  ipcMain.handle("finfo:get-version", () => app.getVersion());
}
