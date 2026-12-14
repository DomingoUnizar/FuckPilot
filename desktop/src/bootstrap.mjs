import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { desktopT, initDesktopI18n, resolveDesktopLocale } from './i18n.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(DESKTOP_ROOT, '..');

const WIN_RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';

function exeName() {
  return process.platform === 'win32' ? 'node.exe' : 'node';
}

function winRegValueName() {
  return process.env.FUCKPILOT_AUTOSTART_REG_VALUE || 'FuckPilot';
}

function xdgAutostartFile() {
  return path.join(
    process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'),
    'autostart',
    'fuckpilot.desktop'
  );
}

export function resolveCoreDir(app) {
  if (app?.isPackaged) {
    return path.join(process.resourcesPath, 'core');
  }
  return REPO_ROOT;
}

export function resolveBundledNode(app, { locale } = {}) {
  const bin = exeName();
  if (app?.isPackaged) {
    return path.join(process.resourcesPath, 'runtime', bin);
  }
  const candidates = [
    path.join(DESKTOP_ROOT, 'stage', 'runtime', bin),
    path.join(DESKTOP_ROOT, 'vendor', 'runtime', `${process.platform}-${process.arch}`, bin),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  if (!process.versions?.electron) {
    return process.execPath;
  }
  const resolvedLocale = locale || resolveDesktopLocale({}, app?.getPreferredSystemLanguages?.());
  throw new Error(
    desktopT(resolvedLocale)('bootstrap.runtimeMissing', { paths: candidates.join(', ') })
  );
}

export function resolveDesktopExecutable() {
  return process.env.APPIMAGE || process.execPath;
}

async function importCore(coreDir, relPath) {
  return import(pathToFileURL(path.join(coreDir, relPath)).href);
}

function queryWinRunValue(name) {
  try {
    const out = execFileSync('reg.exe', ['query', WIN_RUN_KEY, '/v', name], {
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.includes('--background');
  } catch {
    return false;
  }
}

export function formatDesktopExec(executable) {
  const clean = String(executable || '').replace(/[\r\n\0]/g, '');
  if (!clean) return '';
  const escaped = clean.replace(/([\\"$`])/g, '\\$1').replace(/%/g, '%%');
  return `"${escaped}" --background`;
}

export function registerGlobalShortcut(
  globalShortcut,
  accelerator,
  callback,
  { env = process.env, platform = process.platform } = {}
) {
  if (env.FUCKPILOT_NO_HOTKEY) return { ok: false, skipped: 'env' };
  if (platform === 'linux' && !env.DISPLAY && !env.WAYLAND_DISPLAY) {
    return { ok: false, skipped: 'headless' };
  }
  if (!globalShortcut || typeof globalShortcut.register !== 'function') {
    return { ok: false, skipped: 'unavailable' };
  }
  try {
    const ok = Boolean(globalShortcut.register(accelerator, callback));
    return ok ? { ok: true } : { ok: false, skipped: 'rejected' };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

export function unregisterGlobalShortcuts(globalShortcut) {
  try {
    globalShortcut?.unregisterAll?.();
    return true;
  } catch {
    return false;
  }
}

export function getAutostartState({ app, desktopExecutable = resolveDesktopExecutable(), platform = process.platform } = {}) {
  if (platform === 'win32') {
    const overrideName = process.env.FUCKPILOT_AUTOSTART_REG_VALUE;
    if (overrideName) {
      return queryWinRunValue(overrideName);
    }
    if (queryWinRunValue('FuckPilot')) return true;
    try {
      const settings = app?.getLoginItemSettings?.({ path: desktopExecutable, args: ['--background'] });
      return Boolean(settings?.openAtLogin);
    } catch {
      return false;
    }
  }
  if (platform === 'darwin') {
    try {
      return Boolean(app?.getLoginItemSettings?.({ args: ['--background'] })?.openAtLogin);
    } catch {
      return false;
    }
  }
  try {
    const content = fs.readFileSync(xdgAutostartFile(), 'utf8');
    return content.includes('--background');
  } catch {
    return false;
  }
}

export async function setAutostart(
  enabled,
  { app, desktopExecutable = resolveDesktopExecutable(), coreDir = resolveCoreDir(app), platform = process.platform } = {}
) {
  const on = Boolean(enabled);
  const { unregisterCliAutostart } = await importCore(coreDir, 'src/installer.mjs');

  if (platform === 'win32') {
    const overrideName = process.env.FUCKPILOT_AUTOSTART_REG_VALUE;
    if (overrideName) {
      if (on && desktopExecutable) {
        try {
          execFileSync(
            'reg.exe',
            ['add', WIN_RUN_KEY, '/v', overrideName, '/t', 'REG_SZ', '/d', `"${desktopExecutable}" --background`, '/f'],
            { windowsHide: true, stdio: 'ignore' }
          );
        } catch {}
      } else {
        try {
          execFileSync('reg.exe', ['delete', WIN_RUN_KEY, '/v', overrideName, '/f'], {
            windowsHide: true,
            stdio: 'ignore',
          });
        } catch {}
      }
    } else {
      try {
        app?.setLoginItemSettings?.({
          openAtLogin: on,
          path: desktopExecutable,
          args: ['--background'],
          name: winRegValueName(),
        });
      } catch {
        // A pre-existing login entry does not prove this request succeeded.
        return false;
      }
    }
    if (on) {
      try { unregisterCliAutostart(); } catch {}
    }
  } else if (platform === 'darwin') {
    try {
      app?.setLoginItemSettings?.({
        openAtLogin: on,
        openAsHidden: true,
        args: ['--background'],
      });
    } catch {}
    if (on) {
      try { unregisterCliAutostart(); } catch {}
    }
  } else {
    const file = xdgAutostartFile();
    if (on) {
      const execLine = formatDesktopExec(desktopExecutable);
      if (execLine) {
        try {
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(
            file,
            `[Desktop Entry]\nType=Application\nName=FuckPilot\nExec=${execLine}\nX-GNOME-Autostart-enabled=true\n`
          );
          unregisterCliAutostart();
        } catch {}
      }
    } else {
      try {
        fs.unlinkSync(file);
      } catch {}
    }
  }

  return getAutostartState({ app, desktopExecutable, platform });
}

export async function bootstrapDesktop({
  app,
  coreDir = resolveCoreDir(app),
  bundledNode,
  desktopExecutable = resolveDesktopExecutable(),
  locale,
} = {}) {
  await initDesktopI18n(coreDir);
  const resolvedNode = bundledNode || resolveBundledNode(app, { locale });
  const { loadConfig } = await importCore(coreDir, 'src/config.mjs');
  const installer = await importCore(coreDir, 'src/installer.mjs');

  const firstDesktopSetup = loadConfig().installMode !== 'desktop';
  await installer.stopDaemon();

  const summary = await installer.install({
    sourceRoot: coreDir,
    runtimeNodeSrc: resolvedNode,
    preferBundledNode: true,
    autostart: false,
    start: false,
    installMode: 'desktop',
    desktopExecutable,
  });

  if (firstDesktopSetup && !process.env.FUCKPILOT_NO_AUTOSTART) {
    await setAutostart(true, { app, desktopExecutable, coreDir });
    installer.unregisterCliAutostart();
  }

  return { summary, firstDesktopSetup };
}
