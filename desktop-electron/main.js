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

const { app, BrowserWindow, Tray, Menu, nativeImage, desktopCapturer, ipcMain, session, shell, clipboard } = require("electron");
const fs = require("node:fs");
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
// Bandeja do sistema (1.0.14): fechar a janela NÃO encerra o app — ele
// some da barra de tarefas e fica minimizado perto do relógio, com a
// voz/tela continuando. O app só sai de verdade pelo menu da bandeja
// ("Sair") ou pelo quit-and-install do atualizador.
let tray = null;
let isQuitting = false;

// "Fechar minimiza para a bandeja": preferência guardada num JSON em
// userData (não há estado do SO para ler aqui, ao contrário do
// auto-start). Padrão: ligado.
function trayPrefsPath() {
  return path.join(app.getPath("userData"), "finfo-prefs.json");
}

function getMinimizeToTrayState() {
  try {
    const raw = JSON.parse(fs.readFileSync(trayPrefsPath(), "utf8"));
    if (typeof raw.minimizeToTray === "boolean") return { ok: true, enabled: raw.minimizeToTray };
  } catch {
    /* sem arquivo ou corrompido: padrão ligado */
  }
  return { ok: true, enabled: true };
}

function setMinimizeToTrayState(want) {
  try {
    fs.mkdirSync(path.dirname(trayPrefsPath()), { recursive: true });
    fs.writeFileSync(trayPrefsPath(), JSON.stringify({ minimizeToTray: want === true }), "utf8");
  } catch (err) {
    console.error(`[finfo] falha ao gravar minimize-to-tray: ${err.message}`);
    return { ok: false, enabled: getMinimizeToTrayState().enabled };
  }
  const actual = getMinimizeToTrayState();
  return { ok: actual.enabled === want, enabled: actual.enabled };
}

function loadTrayIcon() {
  const candidates = [
    path.join(__dirname, "icon.png"),
    path.join(__dirname, "..", "desktop", "src-tauri", "icons", "icon.png"),
    path.join(__dirname, "..", "desktop", "src-tauri", "icons", "icon.ico"),
  ];
  for (const candidate of candidates) {
    try {
      const img = nativeImage.createFromPath(candidate);
      if (img && !img.isEmpty()) return img;
    } catch {
      /* tenta o próximo */
    }
  }
  return null;
}

function showMainWindow() {
  if (!mainWindow) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createTray() {
  if (tray) return;
  try {
    const icon = loadTrayIcon();
    if (!icon) {
      console.error("[finfo] bandeja: nenhum ícone do FinFo encontrado — bandeja desativada");
      return;
    }
    tray = new Tray(icon);
    tray.setToolTip("FinFo");
    tray.setContextMenu(
      Menu.buildFromTemplate([
        {
          label: "Abrir FinFo",
          click: () => showMainWindow(),
        },
        { type: "separator" },
        {
          label: "Sair",
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
      ]),
    );
    tray.on("click", () => showMainWindow());
    tray.on("double-click", () => showMainWindow());
    console.log("[finfo] bandeja criada (fechar minimiza para a bandeja)");
  } catch (err) {
    // Sem host de bandeja (ex.: Linux sem tray, Xvfb): o fechar-ainda-
    // minimiza continua valendo — a janela some e o processo fica vivo;
    // a restauração volta pela segunda instância / dock.
    tray = null;
    console.error(`[finfo] bandeja indisponível: ${err.message}`);
  }
}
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
// "auth" e "invite" como hostname nunca são códigos: sem essa guarda,
// finfo://auth?token=... viraria o código "AUTH" e finfo://invite/
// viraria "INVITE".
function parseInviteLink(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== `${PROTOCOL}:`) return null;
    const segments = url.pathname.split("/").filter(Boolean);
    if (url.hostname === "invite" && segments.length >= 1) {
      return segments[0].toUpperCase();
    }
    if (
      url.hostname &&
      url.hostname !== "auth" &&
      url.hostname !== "invite" &&
      /^[A-Za-z0-9-]+$/.test(url.hostname)
    ) {
      return url.hostname.toUpperCase();
    }
    return null;
  } catch {
    return null;
  }
}

// Entrega o convite ao app já aberto: o cliente abre a tela do convite
// (o código fica guardado em localStorage até o login).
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

// Entrega o convite ao app já aberto: o cliente abre a tela do convite
// (o código fica guardado em localStorage até o login) e avisa o renderer
// pela ponte do preload. App já carregado: entrega pelo evento, sem
// recarregar — recarregar derrubaria uma chamada de voz ativa. Janela
// ainda sem o app (ou em outra origem): navega para a rota de convite
// (o cliente também lê /invite/<code> da URL).
function deliverInvite(inviteUrl, code) {
  if (mainWindow.isMinimized()) mainWindow.restore();
  // A janela pode estar oculta (ex.: minimizada para a bandeja): focus()
  // sozinho não a mostra de volta.
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();
  let alreadyInApp = false;
  try {
    alreadyInApp =
      new URL(mainWindow.webContents.getURL()).origin ===
      new URL(APP_URL).origin;
  } catch {
    alreadyInApp = false;
  }
  if (alreadyInApp) {
    console.log(`[finfo] deep link de convite entregue por evento (sem recarregar): ${code}`);
  } else {
    mainWindow.loadURL(inviteUrl).catch((err) => {
      console.error(`[finfo] falha ao navegar para o convite: ${err.message}`);
    });
  }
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
  // do Chrome no desktop. O check handler precisa liberar os mesmos —
  // sem ele, a checagem de permissão (que roda antes do pedido) negaria
  // e a enumeração de microfones/fones viria sem rótulos. "fullscreen"
  // também é liberado: sem ele, requestFullscreen() da tela de
  // transmissão falha no .exe ("Permissions check failed") e o ⛶ não
  // maximiza nada — document.fullscreenEnabled continua true, então o
  // renderer não tem como detectar a negação sozinho.
  // "clipboard-sanitized-write" também é liberado (fix 2026-12-11): sem
  // ele, navigator.clipboard.writeText() rejeita com NotAllowedError no
  // app instalado e nenhum "Copiar" funcionava — os botões mostravam o
  // toast de sucesso mesmo com a cópia falhando. Só a ESCRITA é liberada;
  // "clipboard-read" continua negado (nenhum caminho do app precisa ler
  // o clipboard do sistema; a cópia usa o IPC finfo:write-clipboard).
  // As demais permissões continuam negadas, como antes (sem handler, o
  // padrão do Electron também é negar).
  const isAllowedPermission = (permission) =>
    permission === "media" ||
    permission === "display-capture" ||
    permission === "fullscreen" ||
    permission === "clipboard-sanitized-write";
  session.defaultSession.setPermissionRequestHandler(
    (_webContents, permission, callback) => {
      callback(isAllowedPermission(permission));
    },
  );
  session.defaultSession.setPermissionCheckHandler(
    (_webContents, permission) => isAllowedPermission(permission),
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
      // Transmissão em segundo plano (Go Live, Fase 0): sem isso o
      // Chromium aplica intensive throttling no renderer escondido
      // (timers até 1/min após ~5 min) e o heartbeat da sessão de
      // share (10 s, expiração 25 s no servidor) morre — a transmissão
      // e a voz caem com o app minimizado ou na bandeja. Custo: um
      // pouco mais de CPU/bateria em segundo plano — aceitável para um
      // app em chamada (o Discord faz o equivalente).
      backgroundThrottling: false,
    },
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  // Fechar minimiza para a bandeja (1.0.14, estilo Discord): o X esconde
  // a janela em vez de encerrar o processo — a voz e a tela continuam.
  // Sair de verdade só pelo menu da bandeja ("Sair"), pelo before-quit
  // (quit-and-install do atualizador) ou com o interruptor desligado em
  // Configurações → Geral.
  mainWindow.on("close", (event) => {
    if (!isQuitting && getMinimizeToTrayState().enabled) {
      event.preventDefault();
      mainWindow.hide();
      console.log("[finfo] fechar minimiza para a bandeja (app continua na voz)");
    }
  });

  // Links externos (ex.: links colados no chat) abrem no navegador padrão,
  // nunca dentro da janela do app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (new URL(url).origin !== new URL(APP_URL).origin) {
      void shell.openExternal(url);
      return { action: "deny" };
    }
    // Pop-out de transmissão (Go Live): a janela filha precisa da MESMA
    // ponte do preload (window.finfo — fechar por IPC, always-on-top).
    // Sem overrideBrowserWindowOptions o window.open nativo cria a janela
    // sem o preload e o pop-out fica sem fechar nem fixar no topo.
    return {
      action: "allow",
      overrideBrowserWindowOptions: {
        webPreferences: {
          preload: path.join(__dirname, "preload.js"),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          backgroundThrottling: false,
        },
      },
    };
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
    // preload no renderer (inclui captura, updater e auto-start) e sai.
    // Com FINFO_SMOKE_SESSION=<token> (token válido de um servidor de
    // teste em FINFO_URL), grava o token no localStorage, recarrega e
    // confirma que o app restaura a sessão sem mostrar a tela de login —
    // é o teste de "ficar logado" sem precisar do Windows.
    if (process.env.FINFO_SMOKE_TEST === "1") {
      setTimeout(() => {
        void (async () => {
          try {
            const smokeToken = process.env.FINFO_SMOKE_SESSION || "";
            // Restauração de sessão: na primeira carga o token ainda não
            // está guardado — grava e recarrega; o teste roda na segunda.
            if (smokeToken) {
              const stored = await mainWindow.webContents.executeJavaScript(
                "localStorage.getItem('tracfe_session_token')",
              );
              if (stored !== smokeToken) {
                await mainWindow.webContents.executeJavaScript(
                  `localStorage.setItem('tracfe_session_token', ${JSON.stringify(smokeToken)})`,
                );
                console.log("[finfo] smoke test: token gravado, recarregando para testar a restauração…");
                void mainWindow.loadURL(APP_URL);
                return;
              }
            }
            const info = await mainWindow.webContents.executeJavaScript(`(async () => {
              const f = window.finfo;
              if (!f) return { ok: false, reason: "window.finfo ausente" };
              const keys = ["isDesktop", "getVersion", "getPlatform", "onDeepLink", "listCaptureSources", "setCaptureSource", "getAudioInfo", "openGoogleAuth", "onAuthToken", "checkForUpdates", "downloadUpdate", "quitAndInstall", "onUpdateEvent", "getAutoStart", "setAutoStart", "getMinimizeToTray", "setMinimizeToTray"];
              const missing = keys.filter((k) => typeof f[k] !== "function");
              if (missing.length) return { ok: false, reason: "faltando: " + missing.join(", ") };
              const sources = await f.listCaptureSources();
              const audio = await f.getAudioInfo();
              // Updater em dev (não empacotado): a verificação devolve o
              // erro "dev" sem tentar — tem que resolver, nunca travar.
              const upd = await f.checkForUpdates();
              if (!upd || typeof upd.ok !== "boolean") return { ok: false, reason: "checkForUpdates sem resposta" };
              // Auto-start: coleta os valores do vai-e-volta (liga, lê,
              // desliga). A exigência é feita no main, abaixo — vale em
              // dev e no empacotado, porque no Linux o fallback XDG
              // funciona nos dois (em dev o Exec aponta para o binário
              // do Electron de desenvolvimento, e o teste termina sempre
              // DESLIGADO, sem deixar nada ligado).
              const auto0 = await f.getAutoStart();
              if (!auto0 || typeof auto0.enabled !== "boolean") return { ok: false, reason: "getAutoStart sem resposta" };
              const autoOn = await f.setAutoStart(true);
              if (!autoOn || typeof autoOn.enabled !== "boolean") return { ok: false, reason: "setAutoStart sem resposta" };
              const autoOnCheck = await f.getAutoStart();
              const autoOff = await f.setAutoStart(false);
              if (!autoOff || typeof autoOff.enabled !== "boolean") return { ok: false, reason: "setAutoStart(false) sem resposta" };
              return { ok: true, isDesktop: f.isDesktop(), sources: Array.isArray(sources) ? sources.length : -1, audio, updateCheck: upd, autoStart: { initial: auto0.enabled, setTrue: autoOn, afterTrue: autoOnCheck.enabled, setFalse: autoOff } };
            })()`);
            console.log(`[finfo] smoke test: ${JSON.stringify(info)}`);
            if (!info.ok) {
              console.error("[finfo] smoke test FALHOU");
              process.exitCode = 1;
            }
            // Auto-start: o vai-e-volta é exigido em dev e no empacotado
            // (no Linux o fallback XDG funciona nos dois). Termina sempre
            // DESLIGADO, venha de onde vier.
            if (info.ok) {
              const a = info.autoStart;
              if (!a || !a.setTrue.ok || a.setTrue.enabled !== true || a.afterTrue !== true || !a.setFalse.ok || a.setFalse.enabled !== false) {
                console.error(`[finfo] smoke test de auto-start FALHOU: ${JSON.stringify(a)}`);
                process.exitCode = 1;
              } else {
                console.log("[finfo] smoke test auto-start: vai-e-volta on->off ok");
              }
            }
            if (info.ok && smokeToken) {
              // Restauração de sessão: espera a tela principal (conta
              // nova, sem grupos) — a tela de login tem "Continuar com o
              // Google" e a principal não. O token tem que continuar
              // guardado no localStorage depois da restauração.
              let restored = null;
              for (let i = 0; i < 20; i++) {
                const text = await mainWindow.webContents.executeJavaScript(
                  "document.body.innerText || ''",
                );
                if (text.includes("Você ainda não tem nenhum grupo")) {
                  restored = { ok: true, marker: "empty-groups" };
                  break;
                }
                if (text.includes("Sala Principal")) {
                  restored = { ok: true, marker: "main-screen" };
                  break;
                }
                if (text.includes("Continuar com o Google")) {
                  restored = { ok: false, reason: "tela de login apareceu com token válido" };
                  break;
                }
                await new Promise((r) => setTimeout(r, 500));
              }
              if (!restored) restored = { ok: false, reason: "tela principal não apareceu em 10s" };
              const kept = await mainWindow.webContents.executeJavaScript(
                "localStorage.getItem('tracfe_session_token')",
              );
              console.log(`[finfo] smoke test sessão: ${JSON.stringify({ ...restored, tokenKept: kept === smokeToken })}`);
              if (!restored.ok || kept !== smokeToken) {
                console.error("[finfo] smoke test de sessão FALHOU");
                process.exitCode = 1;
              }
            }
          } catch (err) {
            console.error(`[finfo] smoke test FALHOU: ${err.message}`);
            process.exitCode = 1;
          }
          // app.exit (não app.quit): o quit não propaga process.exitCode
          // e o smoke marcaria 0 mesmo falhando.
          console.log("[finfo] smoke test encerrando");
          setTimeout(() => app.exit(process.exitCode ? 1 : 0), 500);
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
//
// O app verifica atualizações de dois jeitos:
//   - automático: ~12s depois de abrir (só no app empacotado), em silêncio
//     — sem popup quando já está atualizado; o resultado chega ao renderer
//     como evento (o usuário vê em Configurações → Atualizações, se abrir);
//   - manual: o renderer pede por IPC (botão "Verificar atualizações" em
//     Configurações → Atualizações) e controla download e instalação.
//
// O download NÃO é automático: quando há versão nova, o renderer avisa e
// o usuário escolhe baixar; depois de baixado, "Reiniciar e instalar"
// fecha o app e instala (autoUpdater.quitAndInstall). Nada aqui reinicia
// o app sozinho nem mostra popup do sistema — checkForUpdatesAndNotify
// NÃO é usado de propósito. Erros (sem internet, GitHub fora do ar,
// nenhuma release) viram evento de erro em pt-BR — nunca travam o app.
// ---------------------------------------------------------------------------

// Estado do updater (o renderer também espelha por eventos).
let updateCheckInFlight = false;
let updateAvailableVersion = null; // string | null
let updateDownloadedVersion = null; // string | null

function sendUpdateEvent(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("finfo:update-event", payload);
  }
}

// Mensagem amigável (pt-BR) para os erros mais comuns do updater; o erro
// cru vai para o log do main, sem vazar detalhe técnico para a tela.
function friendlyUpdateError(err) {
  const msg = String(err?.message ?? err ?? "");
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|network|offline|ERR_INTERNET_DISCONNECTED|ERR_NETWORK/i.test(msg)) {
    return "Sem conexão com a internet ou o GitHub está fora do ar. Verifique a conexão e tente de novo.";
  }
  if (/404|not found|no release/i.test(msg)) {
    return "Nenhuma versão mais recente encontrada na release do FinFo.";
  }
  return "Não foi possível verificar atualizações agora. Tente de novo em instantes.";
}

// Dispara uma verificação; devolve { ok } ou { ok: false, error }.
// Não deixa duas verificações rodarem ao mesmo tempo. O resultado chega
// ao renderer pelos eventos (checking/available/not-available/error);
// o retorno só diz se a verificação foi disparada.
async function triggerUpdateCheck() {
  if (updateCheckInFlight) return { ok: true, status: "checking" };
  updateCheckInFlight = true;
  try {
    await autoUpdater.checkForUpdates();
    return { ok: true };
  } catch (err) {
    // O evento "error" já avisa o renderer; aqui só devolve o motivo.
    return { ok: false, error: friendlyUpdateError(err) };
  } finally {
    updateCheckInFlight = false;
  }
}

// Atualizações do app (electron-updater): o renderer pede por IPC e o
// resultado volta por eventos ("finfo:update-event"). Em dev (não
// empacotado) não há feed de atualização — devolve erro "dev" sem
// tentar, para o cliente mostrar a mensagem certa. Registrados fora do
// setupAutoUpdater de propósito: o smoke test (dev) chama
// checkForUpdates e espera uma resposta graciosa, sem travar.
ipcMain.handle("finfo:check-for-updates", async () => {
  if (!app.isPackaged) return { ok: false, error: "dev" };
  try {
    return await triggerUpdateCheck();
  } catch (err) {
    return { ok: false, error: friendlyUpdateError(err) };
  }
});

ipcMain.handle("finfo:download-update", async () => {
  if (!app.isPackaged) return { ok: false, error: "dev" };
  if (!updateAvailableVersion) return { ok: false, error: "no-update" };
  try {
    await autoUpdater.downloadUpdate();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: friendlyUpdateError(err) };
  }
});

ipcMain.handle("finfo:quit-and-install", () => {
  if (!app.isPackaged) return false;
  if (!updateDownloadedVersion) return false;
  // Fecha o app e instala a atualização baixada (não volta daqui).
  isQuitting = true;
  autoUpdater.quitAndInstall();
  return true;
});

// Fechar minimiza para a bandeja (1.0.14): preferência guardada em
// userData (ver getMinimizeToTrayState), padrão ligado.
ipcMain.handle("finfo:get-minimize-to-tray", () => getMinimizeToTrayState());

ipcMain.handle("finfo:set-minimize-to-tray", (_event, enabled) => setMinimizeToTrayState(enabled === true));

// Iniciar com o Windows (auto-start).
//
// Windows/macOS: app.setLoginItemSettings do Electron (chave Run do
// registro no Windows, item de login no macOS) — o caminho oficial.
// Linux: o setLoginItemSettings do Electron é macOS + Windows APENAS —
// no Linux é um no-op silencioso (o suporte via portal XDG só chegou
// depois do Electron 44). No Linux, o caminho é o padrão XDG Autostart:
// um arquivo .desktop em ~/.config/autostart, lido e gravado aqui à mão.
// Nos dois casos o renderer lê o estado REAL do sistema operacional —
// nunca um flag guardado — então o toggle da tela reflete o que o SO vai
// fazer de verdade, mesmo que o usuário tenha mudado fora do app.
const AUTO_START_DESKTOP_FILE = "finfo-desktop.desktop";

function linuxAutostartPath() {
  const base = process.env.XDG_CONFIG_HOME || path.join(app.getPath("home"), ".config");
  return path.join(base, "autostart", AUTO_START_DESKTOP_FILE);
}

// No Linux, "ligado" = o arquivo existe e não está desativado (o GNOME
// Tweaks / editor de autostart do KDE desativam escrevendo Hidden=true
// ou X-GNOME-Autostart-enabled=false em vez de apagar o arquivo).
function linuxAutostartEnabled() {
  try {
    const content = fs.readFileSync(linuxAutostartPath(), "utf8");
    if (/^\s*Hidden\s*=\s*true\s*$/mi.test(content)) return false;
    if (/^\s*X-GNOME-Autostart-enabled\s*=\s*false\s*$/mi.test(content)) return false;
    return true;
  } catch {
    return false;
  }
}

function linuxSetAutostart(enabled) {
  const file = linuxAutostartPath();
  if (!enabled) {
    try {
      fs.unlinkSync(file);
    } catch {
      /* já não existia */
    }
    return;
  }
  const entry = [
    "[Desktop Entry]",
    "Type=Application",
    "Name=FinFo",
    "Comment=FinFo — comunidades privadas",
    `Exec="${process.execPath}"`,
    "Hidden=false",
    "X-GNOME-Autostart-enabled=true",
    "",
  ].join("\n");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, entry, "utf8");
}

function getAutoStartState() {
  if (process.platform === "linux") {
    return { ok: true, enabled: linuxAutostartEnabled() };
  }
  try {
    return { ok: true, enabled: app.getLoginItemSettings().openAtLogin === true };
  } catch (err) {
    console.error(`[finfo] falha ao ler auto-start: ${err.message}`);
    return { ok: false, enabled: false };
  }
}

function setAutoStartState(want) {
  try {
    if (process.platform === "linux") {
      linuxSetAutostart(want);
    } else {
      app.setLoginItemSettings({ openAtLogin: want });
    }
  } catch (err) {
    console.error(`[finfo] falha ao gravar auto-start: ${err.message}`);
    const current = getAutoStartState();
    return { ok: false, enabled: current.enabled };
  }
  const actual = getAutoStartState();
  if (actual.enabled !== want) {
    console.error(`[finfo] auto-start pedido ${want ? "ligado" : "desligado"} mas o SO devolveu ${actual.enabled}`);
  }
  return { ok: actual.enabled === want, enabled: actual.enabled };
}

ipcMain.handle("finfo:get-auto-start", () => getAutoStartState());

ipcMain.handle("finfo:set-auto-start", (_event, enabled) => setAutoStartState(enabled === true));

function setupAutoUpdater() {
  if (!app.isPackaged) {
    console.log("[finfo] updater desativado em dev (app não empacotado)");
    return;
  }
  // O download é manual (botão em Configurações → Atualizações); a
  // verificação automática só descobre que há versão nova. Instalar ao
  // fechar continua ligado: se o usuário baixou e fechou o app sem clicar
  // em "Reiniciar e instalar", a atualização instala no fechamento.
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on("checking-for-update", () => {
    console.log("[finfo] updater: verificando atualizações…");
    sendUpdateEvent({ type: "checking" });
  });
  autoUpdater.on("update-available", (info) => {
    updateAvailableVersion = info?.version ?? null;
    console.log(`[finfo] updater: atualização disponível (${updateAvailableVersion})`);
    sendUpdateEvent({ type: "available", version: updateAvailableVersion });
  });
  autoUpdater.on("update-not-available", () => {
    console.log("[finfo] updater: app atualizado");
    sendUpdateEvent({ type: "not-available" });
  });
  autoUpdater.on("download-progress", (progress) => {
    sendUpdateEvent({
      type: "progress",
      percent: Math.round(progress?.percent ?? 0),
      transferred: progress?.transferred ?? 0,
      total: progress?.total ?? 0,
    });
  });
  autoUpdater.on("update-downloaded", (info) => {
    updateDownloadedVersion = info?.version ?? updateAvailableVersion;
    console.log(`[finfo] updater: ${updateDownloadedVersion} baixada — pronta para instalar`);
    sendUpdateEvent({ type: "downloaded", version: updateDownloadedVersion });
  });
  autoUpdater.on("error", (err) => {
    console.warn(`[finfo] updater: ${err?.message ?? err}`);
    sendUpdateEvent({ type: "error", message: friendlyUpdateError(err) });
  });

  // Verificação automática, em silêncio, alguns segundos depois de abrir.
  // Sem popup quando já está atualizado — o resultado só aparece na aba
  // Atualizações (se o usuário abrir) ou no log do main.
  setTimeout(() => {
    void triggerUpdateCheck().catch((err) => {
      console.warn(`[finfo] updater (auto): ${err?.message ?? err}`);
    });
  }, 12000);
}

// ---------------------------------------------------------------------------
// Inicialização
// ---------------------------------------------------------------------------

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  // Segunda instância (ex.: clique num link finfo:// com o app aberto):
  // foca a janela existente e entrega o link. Se a janela estava
  // escondida na bandeja, mostra de volta (show() — restore() sozinho
  // não traz uma janela escondida).
  app.on("second-instance", (_event, argv) => {
    const link = deepLinkFromArgv(argv);
    if (link) handleDeepLink(link);
    showMainWindow();
  });

  // macOS: links finfo:// chegam por este evento.
  app.on("open-url", (event, url) => {
    event.preventDefault();
    handleDeepLink(url);
  });

  app.whenReady().then(() => {
    // Zoom da interface (Ctrl +/−/0) é do cliente (client/src/zoom.ts,
    // CSS zoom persistido) — o menu padrão do Electron tem os mesmos
    // atalhos nos roles zoomIn/zoomOut/resetZoom e aplicaria o zoom
    // nativo POR CIMA do do cliente. Menu próprio sem esses roles,
    // mantendo edição/recarregar/devtools/tela cheia.
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: "Editar",
          submenu: [
            { role: "undo", label: "Desfazer" },
            { role: "redo", label: "Refazer" },
            { type: "separator" },
            { role: "cut", label: "Recortar" },
            { role: "copy", label: "Copiar" },
            { role: "paste", label: "Colar" },
            { role: "selectAll", label: "Selecionar tudo" },
          ],
        },
        {
          label: "Exibir",
          submenu: [
            { role: "reload", label: "Recarregar" },
            { role: "toggleDevTools", label: "Ferramentas do desenvolvedor" },
            { type: "separator" },
            { role: "togglefullscreen", label: "Tela cheia" },
          ],
        },
      ]),
    );
    setupDesktopCapture();
    // Registra o protocolo finfo:// só no app empacotado: em dev o registro
    // apontaria para o binário do Electron de desenvolvimento. O instalador
    // NSIS também registra o protocolo (electron-builder.yml `protocols`);
    // este é o reforço em runtime, com log: o retorno ignorado escondia
    // falhas de registro — sem protocolo registrado, o clique em
    // finfo://invite/<code> no navegador morre em silêncio.
    if (app.isPackaged) {
      try {
        if (app.isDefaultProtocolClient(PROTOCOL)) {
          console.log(`[finfo] protocolo ${PROTOCOL}:// já registrado`);
        } else {
          const registered = app.setAsDefaultProtocolClient(PROTOCOL);
          console.log(`[finfo] protocolo ${PROTOCOL}:// registrado em runtime: ${registered}`);
          if (!registered) {
            console.error(`[finfo] ATENÇÃO: falha ao registrar o protocolo ${PROTOCOL}:// — links finfo:// não vão abrir o app`);
          }
        }
      } catch (err) {
        console.error(`[finfo] falha ao registrar o protocolo ${PROTOCOL}://: ${err.message}`);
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
    createTray();
    setupAutoUpdater();

    app.on("activate", () => {
      // macOS: clique no ícone do dock restaura a janela — inclusive
      // quando ela estava escondida na bandeja.
      if (mainWindow) showMainWindow();
      else createWindow();
    });
  });

  // Sair de verdade (menu da bandeja ou quit-and-install): marca o flag
  // ANTES das janelas fecharem, para o handler de "close" não esconder
  // a janela no lugar de encerrar o app.
  app.on("before-quit", () => {
    isQuitting = true;
  });

  app.on("window-all-closed", () => {
    if (process.platform === "darwin") return;
    // Com bandeja E o interruptor ligado, fechar a janela não fecha o
    // app: sem janelas e com tray, o processo fica vivo perto do
    // relógio. Com o interruptor desligado, fechar a janela fecha o
    // app de verdade (o "close" já não escondeu a janela).
    if (tray && !isQuitting && getMinimizeToTrayState().enabled) return;
    app.quit();
  });

  // Versão do app para a ponte do preload (o preload em sandbox não pode
  // ler o package.json diretamente).
  ipcMain.handle("finfo:get-version", () => app.getVersion());

  // Copiar para o clipboard do sistema (fix 2026-12-11): o renderer não
  // pode confiar em navigator.clipboard.writeText() no app instalado —
  // além da permissão, a API exige foco/ativação do usuário e falha em
  // silêncio em alguns estados da janela. O clipboard do main não tem
  // essas exigências e devolve se a escrita funcionou de verdade, para
  // o cliente só mostrar "copiado" quando copiou. Só escrita; nada lê
  // o clipboard por este canal. Texto vazio ou inválido → false.
  ipcMain.handle("finfo:write-clipboard", async (_event, text) => {
    try {
      if (typeof text !== "string" || text.length === 0) return false;
      await clipboard.writeText(text);
      return true;
    } catch (err) {
      console.error(`[finfo] falha ao escrever no clipboard: ${err.message}`);
      return false;
    }
  });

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

  // Pop-out da transmissão (Go Live, 1.0.20): a janela do pop-out (que é
  // uma BrowserWindow comum, aberta por window.open same-origin) pede
  // para ficar no topo — "Ficar no topo" / "Remover do topo", igual ao
  // Discord. Aplica na janela QUE ENVIOU o IPC (event.sender), nunca
  // na janela principal: o pop-out fixa a si mesmo. "screen-saver" é o
  // nível que fica acima até de apps em tela cheia.
  ipcMain.handle("finfo:set-always-on-top", (event, enabled) => {
    try {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win) return false;
      win.setAlwaysOnTop(enabled === true, "screen-saver");
      return true;
    } catch (err) {
      console.error(`[finfo] falha ao fixar janela no topo: ${err.message}`);
      return false;
    }
  });

  // Fechar janela pelo renderer — NUNCA chamar window.close() no
  // renderer: no Electron 44 ele destrói a janela sem passar pelo
  // handler de "close" do main (fechar-para-bandeja é contornado e a
  // presença some em < 10 s; provado no desenho de segundo plano).
  // Por IPC, o main fecha: na janela principal o handler de "close"
  // esconde para a bandeja (comportamento normal); no pop-out (janela
  // sem handler de bandeja) a janela é destruída de verdade.
  ipcMain.handle("finfo:close-window", (event) => {
    try {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win) return false;
      win.close();
      return true;
    } catch (err) {
      console.error(`[finfo] falha ao fechar janela: ${err.message}`);
      return false;
    }
  });

  // Keepalive de voz/share no processo main (Go Live, segundo plano,
  // Fase 0): o renderer entrega token + sala/peer/sessão e o main repete
  // os POSTs de presença (voiceHeartbeat 4 s, shareHeartbeat 10 s) com
  // o fetch do Node — imune ao intensive throttling do Chromium quando
  // a janela fica escondida/minimizada por muito tempo. O poll de
  // sinalização continua no renderer; o main só mantém a presença viva.
  // O token nunca é persistido em disco — vive só na memória do main.
  // 3 falhas seguidas num canal: avisa o renderer ("finfo:keepalive-lost")
  // e para aquele canal; o renderer decide o que mostrar.
  const keepaliveByContents = new Map();
  function stopKeepaliveFor(webContents) {
    const entry = keepaliveByContents.get(webContents);
    if (!entry) return;
    if (entry.voiceTimer) clearInterval(entry.voiceTimer);
    if (entry.shareTimer) clearInterval(entry.shareTimer);
    keepaliveByContents.delete(webContents);
  }
  async function postAction(action, args) {
    const res = await fetch(`${APP_URL}/actions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, args }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || typeof body.error === "string") {
      throw new Error(body.error || `Falha na ação ${action} (HTTP ${res.status}).`);
    }
    return body.data;
  }
  function startKeepalive(webContents, payload) {
    stopKeepaliveFor(webContents);
    const entry = {
      payload: {
        token: typeof payload.token === "string" ? payload.token : "",
        roomId: typeof payload.roomId === "string" ? payload.roomId : "",
        peerId: typeof payload.peerId === "string" ? payload.peerId : "",
        muted: payload.muted === true,
        sharing: payload.sharing === true,
        video: payload.video === true,
        shareSessionId: typeof payload.shareSessionId === "string" ? payload.shareSessionId : "",
      },
      voiceFails: 0,
      shareFails: 0,
      voiceTimer: null,
      shareTimer: null,
    };
    if (!entry.payload.token) return false;
    if (entry.payload.roomId && entry.payload.peerId) {
      entry.voiceTimer = setInterval(() => {
        void (async () => {
          try {
            const data = await postAction("voiceHeartbeat", {
              roomId: entry.payload.roomId,
              peerId: entry.payload.peerId,
              muted: entry.payload.muted,
              sharing: entry.payload.sharing,
              video: entry.payload.video,
              token: entry.payload.token,
            });
            entry.voiceFails = 0;
            if (data && data.present === false) {
              if (entry.voiceTimer) clearInterval(entry.voiceTimer);
              entry.voiceTimer = null;
              try {
                webContents.send("finfo:keepalive-lost", { channel: "voice", present: false });
              } catch {
                /* janela morta */
              }
            }
          } catch (err) {
            entry.voiceFails += 1;
            console.error(`[finfo] keepalive voz falhou (${entry.voiceFails}/3): ${err.message}`);
            if (entry.voiceFails >= 3) {
              if (entry.voiceTimer) clearInterval(entry.voiceTimer);
              entry.voiceTimer = null;
              try {
                webContents.send("finfo:keepalive-lost", { channel: "voice" });
              } catch {
                /* janela morta */
              }
            }
          }
        })();
      }, 4000);
    }
    if (entry.payload.shareSessionId) {
      entry.shareTimer = setInterval(() => {
        void (async () => {
          try {
            const data = await postAction("shareHeartbeat", {
              sessionId: entry.payload.shareSessionId,
              token: entry.payload.token,
            });
            entry.shareFails = 0;
            if (data && data.active === false) {
              if (entry.shareTimer) clearInterval(entry.shareTimer);
              entry.shareTimer = null;
              try {
                webContents.send("finfo:keepalive-lost", { channel: "share", active: false });
              } catch {
                /* janela morta */
              }
            }
          } catch (err) {
            entry.shareFails += 1;
            console.error(`[finfo] keepalive share falhou (${entry.shareFails}/3): ${err.message}`);
            if (entry.shareFails >= 3) {
              if (entry.shareTimer) clearInterval(entry.shareTimer);
              entry.shareTimer = null;
              try {
                webContents.send("finfo:keepalive-lost", { channel: "share" });
              } catch {
                /* janela morta */
              }
            }
          }
        })();
      }, 10_000);
    }
    keepaliveByContents.set(webContents, entry);
    webContents.once("destroyed", () => stopKeepaliveFor(webContents));
    return true;
  }
  ipcMain.handle("finfo:keepalive-start", (event, payload) => {
    try {
      return startKeepalive(event.sender, payload ?? {});
    } catch (err) {
      console.error(`[finfo] falha ao iniciar keepalive: ${err.message}`);
      return false;
    }
  });
  ipcMain.handle("finfo:keepalive-update", (event, patch) => {
    try {
      const entry = keepaliveByContents.get(event.sender);
      if (!entry) return false;
      if (patch && typeof patch === "object") {
        if (typeof patch.muted === "boolean") entry.payload.muted = patch.muted;
        if (typeof patch.sharing === "boolean") entry.payload.sharing = patch.sharing;
        if (typeof patch.video === "boolean") entry.payload.video = patch.video;
      }
      return true;
    } catch {
      return false;
    }
  });
  ipcMain.handle("finfo:keepalive-stop", (event) => {
    stopKeepaliveFor(event.sender);
    return true;
  });
}
