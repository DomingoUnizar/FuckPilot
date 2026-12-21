import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, Notification, screen, shell } from 'electron';
import {
  bootstrapDesktop,
  getAutostartState,
  registerGlobalShortcut,
  resolveBundledNode,
  resolveCoreDir,
  resolveDesktopExecutable,
  setAutostart,
  unregisterGlobalShortcuts,
} from './bootstrap.mjs';
import { createTray } from './tray.mjs';
import { createPetController } from './pet.mjs';
import { desktopIntlTag, desktopT, initDesktopI18n, resolveDesktopLocale } from './i18n.mjs';
import { resolveMainWindowBounds, MIN_WINDOW_WIDTH, MIN_WINDOW_HEIGHT } from './window-bounds.mjs';
import { checkForUpdates, downloadAndApplyUpdate } from './updater.mjs';
import { performDesktopUninstall } from './uninstall.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_DIR = path.resolve(__dirname, '..');
const DESKTOP_PKG = JSON.parse(fs.readFileSync(path.join(DESKTOP_DIR, 'package.json'), 'utf8'));
const DESKTOP_VERSION = DESKTOP_PKG.version;

const args = process.argv.slice(1);
const isUninstallCleanup = args.includes('--uninstall-cleanup');
const isPurge = args.includes('--purge');
const isBackground = args.includes('--background');
const isSmokeTest = args.includes('--smoke-test');
const isUpdatedLaunch = args.includes('--updated');

const coreDir = resolveCoreDir(app);

async function importCore(relPath) {
  return import(pathToFileURL(path.join(coreDir, relPath)).href);
}

if (isUninstallCleanup) {
  try {
    const installer = await importCore('src/installer.mjs');
    await installer.uninstall({ purge: isPurge, desktop: true });
  } catch (err) {
    console.error(err);
    app.exit(1);
  }
  app.exit(0);
}

const allowMulti = process.env.FUCKPILOT_ALLOW_MULTI_INSTANCE === '1';
if (!allowMulti && !app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

await initDesktopI18n(coreDir);
let bootConfig = {};
try {
  const { loadConfig } = await importCore('src/config.mjs');
  bootConfig = loadConfig();
} catch {}

const getPreferredLangs = () => {
  try {
    return app.getPreferredSystemLanguages?.();
  } catch {
    return undefined;
  }
};

let activeLocale = resolveDesktopLocale(bootConfig, getPreferredLangs());
try {
  app.commandLine?.appendSwitch?.('lang', desktopIntlTag(activeLocale));
} catch {}

let mainWindow = null;
let petPreviewWindow = null;
let petCtrl = null;
let trayCtrl = null;
let srv = null;
let isQuitting = false;
let trayCreated = false;
let updateState = null;
let notifiedUpdateVersion = null;
let boundsSaveTimer = null;

function applyAppMenu(locale) {
  try {
    if (process.platform !== 'darwin') {
      Menu.setApplicationMenu?.(null);
      return;
    }
    const t = desktopT(locale);
    const menu = Menu.buildFromTemplate([
      {
        label: t('menu.app'),
        submenu: [
          { role: 'about', label: t('menu.about') },
          { type: 'separator' },
          { role: 'hide', label: t('menu.hide') },
          { role: 'hideOthers', label: t('menu.hideOthers') },
          { role: 'unhide', label: t('menu.showAll') },
          { type: 'separator' },
          { role: 'quit', label: t('menu.quit') },
        ],
      },
      {
        label: t('menu.edit'),
        submenu: [
          { role: 'undo', label: t('menu.undo') },
          { role: 'redo', label: t('menu.redo') },
          { type: 'separator' },
          { role: 'cut', label: t('menu.cut') },
          { role: 'copy', label: t('menu.copy') },
          { role: 'paste', label: t('menu.paste') },
          { role: 'selectAll', label: t('menu.selectAll') },
        ],
      },
      {
        label: t('menu.window'),
        submenu: [
          { role: 'minimize', label: t('menu.minimize') },
          { role: 'close', label: t('menu.close') },
        ],
      },
    ]);
    Menu.setApplicationMenu?.(menu);
  } catch {}
}

function syncLocale(cfg) {
  const nextLocale = resolveDesktopLocale(cfg, getPreferredLangs());
  if (nextLocale === activeLocale) return;
  activeLocale = nextLocale;
  const t = desktopT(activeLocale);
  try {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setTitle?.(t('window.mainTitle'));
  } catch {}
  try {
    if (petPreviewWindow && !petPreviewWindow.isDestroyed()) petPreviewWindow.setTitle?.(t('window.petPreviewTitle'));
  } catch {}
  applyAppMenu(activeLocale);
}

function notifyUser(title, body) {
  if (isSmokeTest) return;
  try {
    if (Notification.isSupported()) {
      new Notification({ title, body }).show();
    }
  } catch {}
}

async function showErrorDialog(title, message) {
  if (isSmokeTest || !app.isReady?.()) return;
  const t = desktopT(activeLocale);
  try {
    await dialog.showMessageBox(mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined, {
      type: 'error',
      title,
      message,
      buttons: [t('dialog.ok')],
      defaultId: 0,
      noLink: true,
    });
  } catch {}
}

function showDashboard() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// Opens the dashboard on its Community tab (ways to contribute, roadmap, contributors).
function showCommunity() {
  showDashboard();
  mainWindow?.webContents?.executeJavaScript?.("location.hash = '#tab=community'").catch?.(() => {});
}

app.on('second-instance', () => {
  showDashboard();
});

app.on('window-all-closed', (e) => {
  if (!isQuitting) e.preventDefault?.();
});

app.on('before-quit', () => {
  isQuitting = true;
  unregisterGlobalShortcuts(globalShortcut);
});

async function closeServer() {
  if (!srv?.close) return;
  let timer;
  try {
    await Promise.race([
      srv.close(),
      new Promise((r) => {
        timer = setTimeout(r, 2000);
        timer.unref?.();
      }),
    ]);
  } catch {} finally {
    clearTimeout(timer);
  }
}

app.on('will-quit', async () => {
  clearTimeout(boundsSaveTimer);
  boundsSaveTimer = null;
  try {
    petCtrl?.destroy();
  } catch {}
  try {
    if (petPreviewWindow && !petPreviewWindow.isDestroyed()) petPreviewWindow.destroy();
  } catch {}
  try {
    trayCtrl?.destroy();
  } catch {}
  await closeServer();
});

function resolveWindowIcon() {
  return process.platform === 'win32'
    ? path.join(DESKTOP_DIR, 'build', 'icon.ico')
    : path.join(DESKTOP_DIR, 'build', 'icons', '256x256.png');
}

async function main() {
  await app.whenReady();
  applyAppMenu(activeLocale);

  let bundledNode;
  const desktopExecutable = resolveDesktopExecutable();

  try {
    bundledNode = resolveBundledNode(app, { locale: activeLocale });
    await bootstrapDesktop({ app, coreDir, bundledNode, desktopExecutable, locale: activeLocale });
  } catch (err) {
    const t = desktopT(activeLocale);
    const errMsg = err?.message || String(err);
    notifyUser(t('bootstrap.setupFailedTitle'), t('bootstrap.setupFailedBody', { error: errMsg }));
    await showErrorDialog(t('bootstrap.setupFailedTitle'), t('bootstrap.setupFailedBody', { error: errMsg }));
    throw err;
  }

  const [
    { startServer, roastNow },
    { loadConfig, saveConfig, availableProviders },
    { fpPaths },
    { readState, readRecords, computeStats },
    { HOOK_ADAPTERS, adapterStatus, shouldAutoWireAdapter, invalidateAdapterCache },
    { isValidNodeCommand, defaultScriptPath, resetHostPaths },
    { currentAngerSummary },
    { loadVoiceProfile },
  ] = await Promise.all([
    importCore('src/daemon/server.mjs'),
    importCore('src/config.mjs'),
    importCore('src/paths.mjs'),
    importCore('src/store.mjs'),
    importCore('src/adapters/index.mjs'),
    importCore('src/adapters/common.mjs'),
    importCore('src/anger.mjs'),
    importCore('src/voice.mjs'),
  ]);

  syncLocale(loadConfig());

  try {
    srv = await startServer({
      quiet: true,
      enableHotkey: false,
      manageSignals: false,
      onShutdown: () => {
        isQuitting = true;
        app.quit();
      },
      onStateChange: () => {
        syncLocale(loadConfig());
        trayCtrl?.refresh();
        if (!isSmokeTest) petCtrl?.sync();
      },
    });
  } catch (err) {
    const t = desktopT(activeLocale);
    const errMsg = err?.message || String(err);
    notifyUser(t('notify.daemonErrorTitle'), t('notify.daemonErrorBody', { error: errMsg }));
    await showErrorDialog(t('notify.daemonErrorTitle'), t('notify.daemonErrorBody', { error: errMsg }));
    throw err;
  }

  const dashboardOrigin = `http://127.0.0.1:${srv.port}`;

  petCtrl = createPetController({
    BrowserWindow,
    screen,
    dashboardOrigin,
    getConfig: loadConfig,
    saveConfig,
    getPreferredLangs,
  });

  const getTrayState = () => {
    const cfg = loadConfig();
    const st = readState();
    const vp = loadVoiceProfile();
    const today = computeStats(readRecords()).today;
    return {
      hasKey: availableProviders(cfg).length > 0,
      todayRoasts: today.delivered,
      anger: currentAngerSummary(st, { patience: vp?.patience || 'normal', ceiling: cfg.fireLevel }),
    };
  };

  const runRoastNow = async () => {
    const t = desktopT(activeLocale);
    try {
      const res = await roastNow();
      if (res?.guidance) notifyUser('FuckPilot', res.guidance);
      else {
        const status = res?.delivery;
        const key = status === 'confirmed' ? 'notify.roastConfirmed' : status === 'queued' ? 'notify.roastQueued'
          : ['sent', 'unconfirmed'].includes(status) ? 'notify.roastPending'
            : res?.reason === 'select_session' ? 'notify.selectSession' : 'notify.roastUnavailable';
        notifyUser(t('notify.roastTitle'), t(key));
      }
      trayCtrl?.refresh();
      return res;
    } catch (err) {
      notifyUser(t('notify.roastTitle'), t('notify.roastUnavailable'));
      return { ok: false, reason: 'error' };
    }
  };

  // Opening Settings and performing a rescan read the OS setting. Normal
  // control changes must not run a synchronous registry query per refresh.
  let autostart = getAutostartState({ app, desktopExecutable });
  const rescanAdapters = async () => {
    autostart = getAutostartState({ app, desktopExecutable });
    resetHostPaths();
    invalidateAdapterCache();
    const cfg = loadConfig();
    const autoWire = cfg.autoWire !== false;
    const script = cfg.installedScript || defaultScriptPath();
    const opts = {
      script,
      nodeOnPath: null,
      nodePath: cfg.installedRuntime || bundledNode,
    };
    const wired = [];
    if (autoWire) {
      for (const a of Object.values(HOOK_ADAPTERS)) {
        try {
          if (a.detect().present && !a.isInstalled() && shouldAutoWireAdapter(a.id, cfg)) {
            const perAdapter = a.id === 'codex'
              ? { ...opts, preserveValid: (h) => isValidNodeCommand(h?.command, script) }
              : opts;
            a.install(perAdapter);
            wired.push(a.name || a.id);
          }
        } catch {}
      }
    }
    trayCtrl?.refresh();
    return { adapters: adapterStatus(), wired, autoWire };
  };

  // Agents installed after FuckPilot (e.g. the user adds Cursor next week) get wired without
  // hunting for a "re-scan" button. Throttled so focus/blur loops never hammer agent config files.
  // The initial install already scanned the hosts. Don't block the first
  // focused frame repeating the same work. Manual rescan is never throttled.
  let lastAutoRescanAt = Date.now();
  const autoRescanAdapters = async () => {
    if (isSmokeTest) return;
    const now = Date.now();
    if (now - lastAutoRescanAt < 15000) return;
    lastAutoRescanAt = now;
    try {
      const { wired } = await rescanAdapters();
      if (!wired.length) return;
      let visible = false;
      try {
        visible = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible?.() && mainWindow.isFocused?.());
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('fp:adapters-changed', { wired });
      } catch {}
      if (!visible) {
        const t = desktopT(activeLocale);
        notifyUser(t('notify.agentsWiredTitle'), t('notify.agentsWiredBody', { agents: wired.join(' · ') }));
      }
    } catch {}
  };

  const runUpdateCheck = async ({ notify = false } = {}) => {
    const t = desktopT(activeLocale);
    updateState = await checkForUpdates({
      currentVersion: DESKTOP_VERSION,
      platform: process.platform,
      arch: process.arch,
      isAppImage: Boolean(process.env.APPIMAGE),
      locale: activeLocale,
    });
    try {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('fp:update-state', updateState);
    } catch {}
    if (updateState?.status === 'available' && updateState.latestVersion) {
      if (notify || notifiedUpdateVersion !== updateState.latestVersion) {
        notifiedUpdateVersion = updateState.latestVersion;
        notifyUser(
          t('notify.updateAvailableTitle'),
          t('notify.updateAvailableBody', { v: updateState.latestVersion })
        );
      }
    } else if (notify && updateState?.status === 'error') {
      notifyUser(
        t('notify.updateErrorTitle'),
        t('notify.updateErrorBody', { error: updateState.error || '' })
      );
    }
    trayCtrl?.refresh();
    return updateState;
  };

  try {
    trayCtrl = await createTray({
      app,
      coreDir,
      getState: getTrayState,
      getConfig: loadConfig,
      getAutostart: () => autostart,
      getUpdateState: () => updateState,
      onOpenDashboard: showDashboard,
      onToggleEnabled: (enabled) => {
        saveConfig({ enabled });
        trayCtrl?.refresh();
      },
      onRoastNow: runRoastNow,
      onSetFire: (fireLevel) => {
        saveConfig({ fireLevel });
        trayCtrl?.refresh();
      },
      onToggleAutostart: async (enabled) => {
        autostart = await setAutostart(enabled, { app, desktopExecutable, coreDir });
        trayCtrl?.refresh();
      },
      onCheckUpdate: async () => {
        await runUpdateCheck({ notify: true });
        showDashboard();
      },
      onRescan: rescanAdapters,
      onOpenCommunity: showCommunity,
      onTogglePet: (enabled) => {
        saveConfig({ desktopPet: Boolean(enabled) });
        if (!isSmokeTest) petCtrl?.sync();
        trayCtrl?.refresh();
      },
      onTogglePetClickThrough: (clickThrough) => {
        saveConfig({ desktopPetClickThrough: Boolean(clickThrough) });
        if (!isSmokeTest) petCtrl?.sync();
        trayCtrl?.refresh();
      },
      onResetPetPosition: () => {
        petCtrl?.resetPosition();
        trayCtrl?.refresh();
      },
      onToggleTts: (enabled) => {
        const cur = loadConfig();
        saveConfig({ tts: { ...(cur.tts || {}), enabled: Boolean(enabled) } });
        if (!enabled) {
          try { srv?.tts?.stop?.(); } catch {}
        }
        trayCtrl?.refresh();
      },
      onStopTts: () => {
        try {
          if (srv?.tts?.stop) {
            srv.tts.stop();
            return;
          }
          if (srv?.port && srv?.token) {
            fetch(`http://127.0.0.1:${srv.port}/api/tts/stop`, {
              method: 'POST',
              headers: { 'x-fuckpilot-token': srv.token },
            }).catch(() => {});
          }
        } catch {}
      },
      onQuit: () => {
        isQuitting = true;
        app.quit();
      },
    });
    trayCreated = true;
  } catch {
    trayCreated = false;
  }

  if (!isSmokeTest) {
    registerGlobalShortcut(globalShortcut, 'CommandOrControl+Alt+Shift+F', () => {
      runRoastNow();
    });
  }

  const initialBounds = resolveMainWindowBounds(loadConfig().desktopWindowBounds, screen);
  mainWindow = new BrowserWindow({
    ...initialBounds,
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    backgroundColor: '#0b0b0e',
    show: !isBackground && !isSmokeTest,
    title: desktopT(activeLocale)('window.mainTitle'),
    icon: resolveWindowIcon(),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
      additionalArguments: [
        `--fp-version=${DESKTOP_VERSION}`,
        `--fp-appimage=${process.env.APPIMAGE ? '1' : '0'}`,
      ],
    },
  });

  const scheduleBoundsSave = () => {
    if (isSmokeTest || !mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized?.() || mainWindow.isMaximized?.()) return;
    clearTimeout(boundsSaveTimer);
    boundsSaveTimer = setTimeout(() => {
      boundsSaveTimer = null;
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (mainWindow.isMinimized?.() || mainWindow.isMaximized?.()) return;
      try {
        const b = mainWindow.getNormalBounds?.() || mainWindow.getBounds?.();
        if (b) saveConfig({ desktopWindowBounds: { x: b.x, y: b.y, width: b.width, height: b.height } });
      } catch {}
    }, 400);
    boundsSaveTimer.unref?.();
  };
  mainWindow.on('resized', scheduleBoundsSave);
  mainWindow.on('moved', scheduleBoundsSave);
  mainWindow.on('closed', () => {
    clearTimeout(boundsSaveTimer);
    boundsSaveTimer = null;
    mainWindow = null;
  });

  mainWindow.setMenuBarVisibility?.(false);

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      const u = new URL(targetUrl);
      if (u.origin !== dashboardOrigin) {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const u = new URL(url);
      if (u.protocol === 'https:') shell.openExternal(url);
    } catch {}
    return { action: 'deny' };
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  ipcMain.handle('fp:get-info', () => {
    autostart = getAutostartState({ app, desktopExecutable });
    return {
      version: DESKTOP_VERSION,
      platform: process.platform,
      arch: process.arch,
      isAppImage: Boolean(process.env.APPIMAGE),
      isPackaged: Boolean(app.isPackaged),
      port: srv.port,
      autostart,
      updateState,
      coreDir,
      dataDir: fpPaths().home,
      pet: petCtrl?.getStatus?.() || null,
    };
  });

  ipcMain.handle('fp:set-autostart', async (_event, enabled) => {
    const actual = await setAutostart(Boolean(enabled), { app, desktopExecutable, coreDir });
    autostart = actual;
    trayCtrl?.refresh();
    return { ok: true, enabled: actual };
  });

  ipcMain.handle('fp:notify-note', (_event, payload = {}) => {
    const title = String(payload?.title || 'Notes for my human').slice(0, 120);
    const body = String(payload?.body || '').slice(0, 400);
    if (!Notification.isSupported()) return { ok: false, reason: 'unsupported' };
    const note = new Notification({ title, body });
    note.on('click', () => {
      showDashboard();
      mainWindow?.webContents?.executeJavaScript?.("location.hash = '#tab=notes'").catch?.(() => {});
    });
    note.show();
    return { ok: true };
  });

  ipcMain.handle('fp:check-update', async () => runUpdateCheck());

  ipcMain.handle('fp:download-update', async () => {
    const t = desktopT(activeLocale);
    if (!updateState || updateState.status !== 'available') {
      await runUpdateCheck();
    }
    if (!updateState || updateState.status !== 'available') {
      return { ok: false, error: updateState?.error || t('updater.noUpdateAvailable') };
    }
    notifyUser(
      t('notify.updateDownloadingTitle'),
      t('notify.updateDownloadingBody', { v: updateState.latestVersion })
    );
    try {
      const result = await downloadAndApplyUpdate({
        updateInfo: updateState,
        app,
        installDir: app.isPackaged && process.platform === 'win32' ? path.dirname(process.execPath) : undefined,
        locale: activeLocale,
        onProgress: (progress) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('fp:update-progress', progress);
          }
        },
        onBeforeQuit: async () => {
          isQuitting = true;
          try {
            await srv?.close?.();
          } catch {}
          app.quit();
        },
      });
      return { ok: true, ...result };
    } catch (err) {
      notifyUser(
        t('notify.updateErrorTitle'),
        t('notify.updateErrorBody', { error: err?.message || String(err) })
      );
      throw err;
    }
  });

  ipcMain.handle('fp:rescan-agents', async () => {
    const { adapters, wired, autoWire } = await rescanAdapters();
    return { ok: true, adapters, wired, autoWire };
  });

  ipcMain.handle('fp:hide-to-tray', () => {
    mainWindow?.hide();
    return { ok: true };
  });

  ipcMain.handle('fp:open-path', async (_event, kind) => {
    const paths = fpPaths();
    const map = {
      data: paths.home,
      logs: paths.logs,
      extension: path.join(coreDir, 'extension'),
    };
    const target = map[kind];
    if (!target) return { ok: false, error: 'Unknown path kind' };
    fs.mkdirSync(target, { recursive: true });
    const errMsg = await shell.openPath(target);
    return errMsg ? { ok: false, error: errMsg } : { ok: true, path: target };
  });

  ipcMain.handle('fp:open-external', async (_event, targetUrl) => {
    const u = new URL(String(targetUrl || ''));
    if (u.protocol !== 'https:') {
      throw new Error('Only https URLs are allowed');
    }
    await shell.openExternal(u.toString());
    return { ok: true };
  });

  ipcMain.handle('fp:uninstall', async (_event, opts = {}) =>
    performDesktopUninstall({
      purge: Boolean(opts?.purge),
      app,
      coreDir,
      desktopExecutable,
      locale: activeLocale,
      onBeforeQuit: async () => {
        isQuitting = true;
        try {
          await srv?.close?.();
        } catch {}
      },
    })
  );

  ipcMain.handle('fp:ack-onboarding', () => {
    saveConfig({ onboardingDone: true });
    return { ok: true };
  });

  ipcMain.handle('fp:ack-codex-trust', () => {
    saveConfig({ codexTrustAcknowledged: true });
    return { ok: true };
  });

  ipcMain.handle('fp:set-pet', (_event, opts = {}) => {
    const patch = {};
    if (opts && typeof opts.enabled === 'boolean') patch.desktopPet = opts.enabled;
    if (opts && typeof opts.clickThrough === 'boolean') patch.desktopPetClickThrough = opts.clickThrough;
    if (Object.keys(patch).length) saveConfig(patch);
    if (!isSmokeTest) petCtrl?.sync();
    trayCtrl?.refresh();
    return { ok: true, pet: petCtrl?.getStatus?.() || null };
  });

  ipcMain.handle('fp:reset-pet-position', () => {
    const position = petCtrl?.resetPosition?.() || null;
    trayCtrl?.refresh();
    return { ok: true, position, pet: petCtrl?.getStatus?.() || null };
  });

  ipcMain.handle('fp:open-pet-preview', async () => {
    if (petPreviewWindow && !petPreviewWindow.isDestroyed()) {
      petPreviewWindow.focus();
      return { ok: true };
    }
    petPreviewWindow = new BrowserWindow({
      width: 454,
      height: 224,
      resizable: false,
      title: desktopT(activeLocale)('window.petPreviewTitle'),
      icon: resolveWindowIcon(),
      backgroundColor: '#0b0b0e',
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    petPreviewWindow.setMenuBarVisibility?.(false);
    petPreviewWindow.webContents.on('will-navigate', (event, targetUrl) => {
      try {
        const u = new URL(targetUrl);
        if (u.origin !== dashboardOrigin) event.preventDefault();
      } catch {
        event.preventDefault();
      }
    });
    petPreviewWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    petPreviewWindow.on('closed', () => { petPreviewWindow = null; });
    await petPreviewWindow.loadURL(`${dashboardOrigin}/pet.html`);
    return { ok: true };
  });

  const loaded = new Promise((resolve) => {
    mainWindow.webContents.once('did-finish-load', resolve);
  });
  await mainWindow.loadURL(`${dashboardOrigin}/`);
  await loaded;

  if (isSmokeTest) {
    const preloadOk = await mainWindow.webContents.executeJavaScript(
      'Boolean(window.fuckpilotDesktop && typeof window.fuckpilotDesktop.getInfo === "function")'
    );
    let pingOk = false;
    try {
      const pingRes = await fetch(`${dashboardOrigin}/api/ping`);
      pingOk = pingRes.ok;
    } catch {}

    const petReady = Boolean(petCtrl && typeof petCtrl.getStatus === 'function' && petCtrl.getStatus());

    const report = {
      ok: Boolean(preloadOk && pingOk && petReady),
      preloadOk: Boolean(preloadOk),
      pingOk,
      petReady,
      trayCreated,
      autostartRegistered: getAutostartState({ app, desktopExecutable }),
      port: srv.port,
      version: DESKTOP_VERSION,
      platform: process.platform,
      arch: process.arch,
    };
    if (process.env.FUCKPILOT_SMOKE_REPORT) {
      fs.mkdirSync(path.dirname(process.env.FUCKPILOT_SMOKE_REPORT), { recursive: true });
      fs.writeFileSync(process.env.FUCKPILOT_SMOKE_REPORT, JSON.stringify(report, null, 2));
    }

    isQuitting = true;
    try {
      petCtrl?.destroy();
    } catch {}
    try {
      if (petPreviewWindow && !petPreviewWindow.isDestroyed()) petPreviewWindow.destroy();
    } catch {}
    try {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.destroy();
    } catch {}
    unregisterGlobalShortcuts(globalShortcut);
    try {
      trayCtrl?.destroy();
    } catch {}
    await closeServer();
    app.exit(report.ok ? 0 : 1);
    return;
  }

  petCtrl?.sync();

  if (isUpdatedLaunch) {
    setTimeout(() => {
      const t = desktopT(activeLocale);
      notifyUser(t('notify.updatedTitle'), t('notify.updatedBody', { v: DESKTOP_VERSION }));
    }, 1500).unref?.();
  }

  mainWindow.on('show', () => { autoRescanAdapters(); });
  mainWindow.on('focus', () => { autoRescanAdapters(); });
  const autoRescanTimer = setInterval(() => { autoRescanAdapters(); }, 60_000);
  autoRescanTimer.unref?.();

  if (loadConfig().autoCheckUpdates !== false) {
    setTimeout(() => {
      runUpdateCheck().catch(() => {});
    }, 30000).unref();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
