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

const { app, BrowserWindow, desktopCapturer, ipcMain, session, shell } = require("electron");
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
// Guarda a URL finfo:// crua (convite ou login Google); a entrega acontece
// no did-finish-load, quando o renderer já existe.
let pendingDeepLink = null;

// ---------------------------------------------------------------------------
// Deep links: finfo://invite/<code> e finfo://auth?token=... / ?error=...
// ---------------------------------------------------------------------------

// Extrai o token (ou o erro) de um link finfo://auth. Aceita
// finfo://auth?token=<sessão> e finfo://auth?error=<motivo>.
function parseAuthLink(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== `${PROTOCOL}:` || url.hostname !== "auth") return null;
    const token = url.searchParams.get("token") || "";
    const error = url.searchParams.get("error") || "";
    if (!token && !error) return null;
    return { token, error };
  } catch {
    return null;
  }
}

// Entrega o token do login Google ao app já aberto: foca a janela e envia
// o token ao renderer pela ponte do preload (o cliente guarda a sessão e
// entra, como no /?token=... do fluxo web). Sem navegação: o app já está
// na tela de login.
function deliverAuthToken(payload) {
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
  console.log("[finfo] deep link de login Google recebido");
  mainWindow.webContents.send("finfo:auth-token", payload);
}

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
  // Login Google primeiro: "auth" também casaria com o padrão de convite
  // (hostname alfanumérico), então o auth tem que ser testado antes.
  const auth = parseAuthLink(raw);
  if (auth) {
    if (!mainWindow) {
      pendingDeepLink = raw;
      return;
    }
    deliverAuthToken(auth);
    return;
  }
  const code = parseInviteLink(raw);
  if (!code) {
    console.warn(`[finfo] deep link ignorado (formato desconhecido): ${raw}`);
    return;
  }
  console.log(`[finfo] deep link de convite: ${code}`);
  const inviteUrl = `${APP_URL}/invite/${code}`;
  if (!mainWindow) {
    pendingDeepLink = raw;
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
// Captura de tela nativa (desktopCapturer + setDisplayMediaRequestHandler)
//
// Fluxo (pré-seleção, estilo Discord): o renderer lista as fontes por IPC,
// o usuário escolhe no modal próprio, o renderer grava a escolha com
// `finfo:set-capture-source` e só então chama `getDisplayMedia` — o
// handler abaixo intercepta QUALQUER getDisplayMedia (P2P e SFU) e resolve
// com a fonte gravada + áudio do sistema (loopback). A escolha é de uso
// único: é limpa a cada pedido, gravada ou não. Sem escolha gravada, o
// handler resolve com a primeira tela — nunca trava o pedido.
// O caminho antigo (getUserMedia com chromeMediaSource: 'desktop') está
// depreciado/removido — NÃO usar.
// ---------------------------------------------------------------------------

// Escolha gravada pelo renderer para o próximo getDisplayMedia.
let pendingCaptureSource = null; // { id: string, audio: boolean } | null

async function listCaptureSources() {
  const sources = await desktopCapturer.getSources({
    types: ["screen", "window"],
    thumbnailSize: { width: 320, height: 180 },
    fetchWindowIcons: true,
  });
  return sources.map((s) => ({
    id: s.id,
    name: s.name,
    thumbnail: s.thumbnail.isEmpty() ? "" : s.thumbnail.toDataURL(),
    appIcon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : "",
  }));
}

function setupDesktopCapture() {
  // Libera microfone/câmera e captura de tela sem o sermão de permissão
  // do Chrome no desktop. O check handler precisa liberar os mesmos dois
  // — sem ele, a checagem de permissão (que roda antes do pedido) negaria
  // e a enumeração de microfones/fones viria sem rótulos. As demais
  // permissões continuam negadas, como antes (sem handler, o padrão do
  // Electron também é negar).
  const isNativeMedia = (permission) =>
    permission === "media" || permission === "display-capture";
  session.defaultSession.setPermissionRequestHandler(
    (_webContents, permission, callback) => {
      callback(isNativeMedia(permission));
    },
  );
  session.defaultSession.setPermissionCheckHandler(
    (_webContents, permission) => isNativeMedia(permission),
  );

  session.defaultSession.setDisplayMediaRequestHandler(
    async (request, callback) => {
      try {
        const sources = await desktopCapturer.getSources({
          types: ["screen", "window"],
        });
        const choice = pendingCaptureSource;
        pendingCaptureSource = null;
        // Valida o id contra um getSources fresco (não confia cegamente
        // no que veio do renderer): a janela pode ter fechado no meio.
        let video = null;
        if (choice) {
          video = sources.find((s) => s.id === choice.id) ?? null;
        }
        if (!video) {
          video =
            sources.find((s) => s.id.startsWith("screen:")) ??
            sources[0] ??
            null;
        }
        if (!video) {
          // Nenhuma fonte no sistema: resolve vazio em vez de travar.
          callback({ video: undefined, audio: undefined });
          return;
        }
        // Áudio do sistema (loopback) só no Windows e só quando o pedido
        // trouxe áudio E a escolha marcou áudio (telas; janelas não têm).
        const audio =
          request.audioRequested && choice?.audio ? "loopback" : undefined;
        callback({ video, audio });
      } catch (err) {
        console.error(`[finfo] falha no handler de captura: ${err.message}`);
        pendingCaptureSource = null;
        callback({ video: undefined, audio: undefined });
      }
    },
  );

  ipcMain.handle("finfo:list-capture-sources", async () => {
    try {
      return await listCaptureSources();
    } catch (err) {
      console.error(`[finfo] list-capture-sources: ${err.message}`);
      return [];
    }
  });

  ipcMain.handle("finfo:set-capture-source", (_event, id, opts) => {
    if (typeof id !== "string" || !id) return false;
    pendingCaptureSource = { id, audio: opts?.audio === true };
    return true;
  });

  ipcMain.handle("finfo:get-audio-info", () => ({
    native: true,
    platform: process.platform,
  }));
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
      // O renderer já existe: entrega o link guardado (convite ou token
      // do login Google). O handleDeepLink decide o tipo.
      const raw = pendingDeepLink;
      pendingDeepLink = null;
      handleDeepLink(raw);
    }
    // Smoke test local (FINFO_SMOKE_TEST=1): verifica a superfície do
    // preload no renderer (inclui a nova superfície de captura) e sai.
    if (process.env.FINFO_SMOKE_TEST === "1") {
      setTimeout(() => {
        void (async () => {
          try {
            const info = await mainWindow.webContents.executeJavaScript(`(async () => {
              const f = window.finfo;
              if (!f) return { ok: false, reason: "window.finfo ausente" };
              const keys = ["isDesktop", "getVersion", "getPlatform", "onDeepLink", "listCaptureSources", "setCaptureSource", "getAudioInfo", "openGoogleAuth", "onAuthToken"];
              const missing = keys.filter((k) => typeof f[k] !== "function");
              if (missing.length) return { ok: false, reason: "faltando: " + missing.join(", ") };
              const sources = await f.listCaptureSources();
              const audio = await f.getAudioInfo();
              return { ok: true, isDesktop: f.isDesktop(), sources: Array.isArray(sources) ? sources.length : -1, audio };
            })()`);
            console.log(`[finfo] smoke test: ${JSON.stringify(info)}`);
            if (!info.ok) {
              console.error("[finfo] smoke test FALHOU");
              process.exitCode = 1;
            }
          } catch (err) {
            console.error(`[finfo] smoke test FALHOU: ${err.message}`);
            process.exitCode = 1;
          }
          console.log("[finfo] smoke test ok — encerrando");
          setTimeout(() => app.quit(), 500);
        })();
      }, 500);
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

  // Se o app abriu por um link de convite, carrega direto a rota do
  // convite (a entrega do evento acontece no did-finish-load, pelo
  // pendingDeepLink guardado). Link de login Google não muda a URL inicial:
  // o token chega pelo evento depois do carregamento. O auth tem que ser
  // excluído aqui: "auth" também casaria com o padrão de convite e o app
  // abriria em /invite/AUTH (convite inválido).
  let startUrl = APP_URL;
  if (pendingDeepLink && !parseAuthLink(pendingDeepLink)) {
    const code = parseInviteLink(pendingDeepLink);
    if (code) startUrl = `${APP_URL}/invite/${code}`;
  }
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
    setupDesktopCapture();
    // Registra o protocolo finfo:// só no app empacotado: em dev o registro
    // apontaria para o binário do Electron de desenvolvimento.
    if (app.isPackaged) {
      if (!app.isDefaultProtocolClient(PROTOCOL)) {
        app.setAsDefaultProtocolClient(PROTOCOL);
      }
    }

    // Link finfo:// na linha de comando (convite ou token do login
    // Google): guarda cru e entrega no did-finish-load, quando o renderer
    // já existe.
    const firstLink = deepLinkFromArgv(process.argv);
    if (firstLink) {
      pendingDeepLink = firstLink;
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

  // Login Google no desktop: o Google bloqueia o login dentro da janela
  // do Electron (user agent com "Electron" → fluxo restrito
  // GeneralOAuthLite / "This browser or app may not be secure"). O padrão
  // certo é abrir a autenticação no navegador do sistema e voltar por
  // deep link finfo://auth?token=... — o callback do servidor detecta o
  // fluxo desktop (?desktop=1) e devolve o token por lá. O renderer nunca
  // navega para /auth/google dentro do app.
  ipcMain.handle("finfo:open-google-auth", async () => {
    try {
      await shell.openExternal(`${APP_URL}/auth/google?desktop=1`);
      return true;
    } catch (err) {
      console.error(`[finfo] falha ao abrir o navegador para o login Google: ${err.message}`);
      return false;
    }
  });
}
