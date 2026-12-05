// Axiom desktop shell: starts the local server in-process and opens the window.
"use strict";

const { app, BrowserWindow, Menu, dialog, ipcMain, nativeTheme, net: electronNet, safeStorage, screen, session, shell } = require("electron");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

const APP_ID = "com.axiom.app";
const PREFERRED_PORT = 4319;
const isDev = !app.isPackaged;

app.setAppUserModelId(APP_ID);
// For testing: keep window prefs, logs and the instance lock out of the real profile.
// The app was called Axiom before; keep its settings folder so nothing is lost on update.
if (process.env.AXIOM_USER_DATA) app.setPath("userData", process.env.AXIOM_USER_DATA);
else app.setPath("userData", path.join(app.getPath("appData"), "Axiom"));
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}
nativeTheme.themeSource = "dark";

const ROOT = path.join(__dirname, "..");
const RES = isDev ? path.join(ROOT, "resources") : process.resourcesPath;
const ICON = path.join(RES, "icons", process.platform === "win32" ? "icon.ico" : "icon.png");

// ---------- logging ----------
const logDir = path.join(app.getPath("userData"), "logs");
fs.mkdirSync(logDir, { recursive: true });
const logFile = path.join(logDir, "axiom.log");
try {
  if (fs.existsSync(logFile) && fs.statSync(logFile).size > 2e6) fs.renameSync(logFile, `${logFile}.old`);
} catch {}
function log(...a) {
  const line = `[${new Date().toISOString()}] ${a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")}\n`;
  try {
    fs.appendFileSync(logFile, line);
  } catch {}
  if (isDev) process.stdout.write(line);
}
process.on("uncaughtException", (e) => log("uncaught", String(e && e.stack ? e.stack : e)));
process.on("unhandledRejection", (e) => log("unhandled", String(e && e.stack ? e.stack : e)));

// ---------- window prefs ----------
const prefsFile = path.join(app.getPath("userData"), "desktop.json");
let prefs = {};
try {
  prefs = JSON.parse(fs.readFileSync(prefsFile, "utf8"));
} catch {}
function savePrefs() {
  try {
    fs.writeFileSync(prefsFile, JSON.stringify(prefs, null, 2));
  } catch (e) {
    log("prefs write failed", String(e));
  }
}

function savedBounds(width, height) {
  const b = prefs.mainBounds;
  if (!b || !(b.width > 0) || !(b.height > 0)) return { width, height };
  const area = screen.getDisplayMatching(b).workArea;
  const onScreen = b.x + b.width > area.x + 60 && b.x < area.x + area.width - 60 && b.y >= area.y - 10 && b.y < area.y + area.height - 60;
  const size = { width: Math.min(b.width, area.width), height: Math.min(b.height, area.height) };
  return onScreen ? { ...size, x: b.x, y: b.y } : size;
}

// ---------- server ----------
function portFree(p) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.listen(p, "127.0.0.1", () => s.close(() => resolve(true)));
  });
}

/** 1.x ran its server as a child process; a stale one can hold the port after an update. */
function killStaleServer() {
  const pidFile = path.join(app.getPath("userData"), "server.pid");
  try {
    const pid = Number(fs.readFileSync(pidFile, "utf8"));
    if (pid && pid !== process.pid) process.kill(pid);
    fs.unlinkSync(pidFile);
    log("stopped stale 1.x server", pid);
  } catch {}
}

async function pickPort() {
  if (await portFree(PREFERRED_PORT)) return PREFERRED_PORT;
  killStaleServer();
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 60));
    if (await portFree(PREFERRED_PORT)) return PREFERRED_PORT;
  }
  for (let p = PREFERRED_PORT + 1; p < PREFERRED_PORT + 40; p++) if (await portFree(p)) return p;
  return 0;
}

let serverMod = null;
let origin = "";

async function startServer() {
  process.env.AXIOM_RESOURCES = RES;
  process.env.AXIOM_STATIC = path.join(ROOT, "dist");
  process.env.AXIOM_NODE_COMMAND = process.execPath;
  process.env.AXIOM_DESKTOP = "1";
  process.env.AXIOM_VERSION = app.getVersion();
  if (!process.env.AXIOM_DATA_DIR) process.env.AXIOM_DATA_DIR = path.join(os.homedir(), ".axiom");
  serverMod = require(path.join(ROOT, "dist-server", "server.cjs"));
  // Keep API keys encrypted on disk with the OS keychain when it's available.
  try {
    if (safeStorage.isEncryptionAvailable()) {
      serverMod.setSecretCodec({
        encrypt: (plain) => safeStorage.encryptString(plain).toString("base64"),
        decrypt: (sealed) => safeStorage.decryptString(Buffer.from(sealed, "base64")),
      });
    }
  } catch (e) {
    log("keychain unavailable", String(e));
  }
  // Use the browser engine's network stack when a proxy is in use, so VPN apps
  // that work as a proxy, system proxies and PAC files all apply.
  try {
    await serverMod.setNetworkHost({
      fetch: (input, init) => electronNet.fetch(input, init),
      setProxy: (cfg) => session.defaultSession.setProxy(cfg),
      resolveProxy: (url) => session.defaultSession.resolveProxy(url),
    });
  } catch (e) {
    log("proxy setup failed", String(e));
  }
  const port = await pickPort();
  const { port: actual } = await serverMod.start({ port, host: "127.0.0.1" });
  origin = `http://127.0.0.1:${actual}`;
  log("server on", origin, "data", process.env.AXIOM_DATA_DIR);
}

// ---------- window ----------
let win = null;
let quitting = false;

function createWindow() {
  const bounds = savedBounds(1400, 900);
  win = new BrowserWindow({
    ...bounds,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: "Teach Me",
    icon: fs.existsSync(ICON) ? ICON : undefined,
    backgroundColor: "#000000",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "hidden",
    titleBarOverlay: process.platform === "darwin" ? undefined : { color: "#000000", symbolColor: "#a1a1aa", height: 44 },
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      spellcheck: true,
      backgroundThrottling: false,
      // The bot's voice plays as soon as it has something to say.
      autoplayPolicy: "no-user-gesture-required",
    },
  });
  if (prefs.mainBounds && prefs.mainBounds.maximized) win.maximize();

  let saveT = null;
  const saveBounds = () => {
    if (!win || win.isDestroyed()) return;
    prefs.mainBounds = { ...win.getNormalBounds(), maximized: win.isMaximized() };
    savePrefs();
  };
  const soon = () => {
    clearTimeout(saveT);
    saveT = setTimeout(saveBounds, 400);
  };
  win.on("resize", soon);
  win.on("move", soon);
  win.on("maximize", saveBounds);
  win.on("unmaximize", saveBounds);

  win.once("ready-to-show", () => win.show());
  if (process.env.AXIOM_SELFTEST) {
    // Load, wait, save a screenshot, quit. Used to check a build boots.
    win.webContents.once("did-finish-load", () =>
      setTimeout(async () => {
        try {
          const img = await win.webContents.capturePage();
          fs.writeFileSync(process.env.AXIOM_SELFTEST, img.toPNG());
          log("selftest screenshot", process.env.AXIOM_SELFTEST);
        } catch (e) {
          log("selftest failed", String(e));
        }
        quitting = true;
        win.__flushed = true;
        app.quit();
      }, 4000),
    );
  }
  win.loadURL(origin).catch((e) => log("load failed", String(e)));

  // Links open in the real browser; the window never navigates away from Axiom.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url) && !url.startsWith(origin)) shell.openExternal(url);
    else if (url.startsWith(origin)) return { action: "allow" };
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith(origin)) {
      e.preventDefault();
      if (/^https?:\/\//.test(url)) shell.openExternal(url);
    }
  });

  // Spelling suggestions and copy/paste on right click.
  win.webContents.on("context-menu", (_e, p) => {
    const items = [];
    for (const s of p.dictionarySuggestions || []) items.push({ label: s, click: () => win.webContents.replaceMisspelling(s) });
    if (p.misspelledWord) items.push({ label: "Add to dictionary", click: () => win.webContents.session.addWordToSpellCheckerDictionary(p.misspelledWord) }, { type: "separator" });
    if (p.isEditable) items.push({ role: "cut" }, { role: "copy" }, { role: "paste" }, { type: "separator" }, { role: "selectAll" });
    else if (p.selectionText) items.push({ role: "copy" });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });

  win.webContents.on("render-process-gone", (_e, d) => {
    log("renderer gone", d);
    if (!quitting && win && !win.isDestroyed()) win.reload();
  });

  // Save unsaved work before the window goes away.
  win.on("close", (e) => {
    saveBounds();
    if (win.__flushed) return;
    e.preventDefault();
    const done = () => {
      if (!win || win.isDestroyed()) return;
      win.__flushed = true;
      win.close();
    };
    const t = setTimeout(done, 2000);
    win.webContents
      .executeJavaScript("window.__axiomFlush ? window.__axiomFlush().then(() => true) : true", true)
      .catch(() => {})
      .finally(() => {
        clearTimeout(t);
        done();
      });
  });
  win.on("closed", () => {
    win = null;
  });
}

// ---------- updates ----------
let updater = null;
let updateState = { status: "idle" };
function sendUpdate(s) {
  updateState = s;
  if (win && !win.isDestroyed()) win.webContents.send("axiom:update", s);
}
function setupUpdates() {
  // Microsoft Store installs are updated by the Store.
  if (isDev || process.windowsStore) return;
  try {
    updater = require("electron-updater").autoUpdater;
  } catch (e) {
    log("updater unavailable", String(e));
    return;
  }
  updater.logger = { info: (m) => log("[update]", m), warn: (m) => log("[update]", m), error: (m) => log("[update:err]", m), debug: () => {} };
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on("update-available", (i) => sendUpdate({ status: "available", version: i.version }));
  updater.on("update-not-available", () => sendUpdate({ status: "none" }));
  updater.on("download-progress", (p) => sendUpdate({ status: "progress", percent: p.percent, version: updateState.version }));
  updater.on("update-downloaded", (i) => sendUpdate({ status: "ready", version: i.version }));
  updater.on("error", (e) => {
    log("update error", String(e));
    sendUpdate({ status: "error" });
  });
  const check = () => updater.checkForUpdates().catch((e) => log("update check failed", String(e)));
  setTimeout(check, 15000);
  setInterval(check, 4 * 60 * 60 * 1000);
}

// ---------- IPC ----------
ipcMain.handle("axiom:openPath", (_e, p) => {
  const dataDir = process.env.AXIOM_DATA_DIR;
  if (typeof p !== "string" || !dataDir || !path.resolve(p).startsWith(path.resolve(dataDir))) return;
  return shell.openPath(p);
});
ipcMain.handle("axiom:openExternal", (_e, url) => {
  if (typeof url === "string" && /^https?:\/\//.test(url)) return shell.openExternal(url);
});
ipcMain.handle("axiom:dataDir", () => process.env.AXIOM_DATA_DIR);
ipcMain.handle("axiom:checkUpdates", async () => {
  if (process.windowsStore) return { status: "store" };
  if (!updater) return { status: isDev ? "none" : "error" };
  try {
    const r = await updater.checkForUpdates();
    if (!r || !r.updateInfo || r.updateInfo.version === app.getVersion()) return { status: "none" };
    return { status: "available", version: r.updateInfo.version };
  } catch (e) {
    log("manual update check failed", String(e));
    return { status: "error" };
  }
});
ipcMain.on("axiom:installUpdate", () => {
  if (!updater) return;
  quitting = true;
  if (win) win.__flushed = true;
  updater.quitAndInstall(true, true);
});
ipcMain.on("axiom:version", (e) => {
  e.returnValue = app.getVersion();
});

// ---------- lockdown ----------
// No webviews, no navigation away from Axiom, no new windows, in any frame.
app.on("web-contents-created", (_e, contents) => {
  contents.on("will-attach-webview", (e) => e.preventDefault());
  contents.on("will-navigate", (e, url) => {
    if (!origin || !url.startsWith(origin)) e.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });
});

// ---------- lifecycle ----------
app.on("second-instance", () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
});

app.whenReady().then(async () => {
  // macOS needs an app menu for Cmd+Q and Cmd+C/V; Windows and Linux use none.
  Menu.setApplicationMenu(process.platform === "darwin" ? Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }]) : null);
  // Clipboard, and the microphone for voice mode (audio only, Axiom's own pages only).
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb, details) => {
    if (permission === "clipboard-sanitized-write" || permission === "clipboard-read") return cb(true);
    if (permission === "media") {
      const own = !!origin && String(details?.requestingUrl || details?.securityOrigin || "").startsWith(origin);
      const audioOnly = Array.isArray(details?.mediaTypes) && details.mediaTypes.length > 0 && details.mediaTypes.every((t) => t === "audio");
      if (!own || !audioOnly) return cb(false);
      if (process.platform === "darwin") {
        const { systemPreferences } = require("electron");
        return void systemPreferences
          .askForMediaAccess("microphone")
          .then(cb)
          .catch(() => cb(false));
      }
      return cb(true);
    }
    cb(false);
  });
  try {
    await startServer();
  } catch (e) {
    log("server failed", String(e && e.stack ? e.stack : e));
    dialog.showErrorBox("Teach Me couldn't start", `${e && e.message ? e.message : e}\n\nDetails are in ${logFile}`);
    app.quit();
    return;
  }
  createWindow();
  setupUpdates();
});

app.on("before-quit", () => {
  quitting = true;
});
app.on("window-all-closed", async () => {
  try {
    if (serverMod) await serverMod.shutdown();
  } catch {}
  app.quit();
});
app.on("activate", () => {
  if (!win && origin) createWindow();
});
