import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { resolveCoreDir, resolveDesktopExecutable } from './bootstrap.mjs';
import { desktopT, initDesktopI18n, resolveDesktopLocale } from './i18n.mjs';

export async function performDesktopUninstall({
  purge = false,
  app,
  coreDir = resolveCoreDir(app),
  desktopExecutable = resolveDesktopExecutable(),
  spawnFn = spawn,
  trashItemFn,
  onBeforeQuit,
  locale,
} = {}) {
  await initDesktopI18n(coreDir);
  let resolvedLocale = locale;
  if (!resolvedLocale) {
    let cfg = {};
    try {
      const { loadConfig } = await import(pathToFileURL(path.join(coreDir, 'src', 'config.mjs')).href);
      cfg = loadConfig();
    } catch {}
    resolvedLocale = resolveDesktopLocale(cfg, app?.getPreferredSystemLanguages?.());
  }
  const t = desktopT(resolvedLocale);
  try {
    app?.setLoginItemSettings?.({ openAtLogin: false });
  } catch {}

  const installer = await import(pathToFileURL(path.join(coreDir, 'src', 'installer.mjs')).href);
  await installer.uninstall({ purge: Boolean(purge), desktop: true });

  if (process.platform === 'win32') {
    const uninstaller = path.join(path.dirname(desktopExecutable), 'Uninstall FuckPilot.exe');
    if (fs.existsSync(uninstaller)) {
      const args = purge ? ['/S', '/PURGE'] : ['/S'];
      await onBeforeQuit?.();
      const child = spawnFn(uninstaller, args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.unref?.();
      setTimeout(() => app?.quit?.(), 150);
      return { ok: true, uninstalledCore: true, removingApp: 'nsis_uninstaller', uninstaller };
    }
    return { ok: true, uninstalledCore: true, removingApp: 'dev_mode' };
  }

  if (process.platform === 'darwin') {
    const match = /^(.*\.app)\/Contents\/MacOS\//.exec(desktopExecutable);
    if (match) {
      const appBundle = match[1];
      const trash =
        trashItemFn ||
        (async (p) => {
          const electron = await import('electron');
          return electron.shell.trashItem(p);
        });
      await onBeforeQuit?.();
      await trash(appBundle);
      setTimeout(() => app?.quit?.(), 150);
      return { ok: true, uninstalledCore: true, removingApp: 'mac_app_trashed', appBundle };
    }
    return { ok: true, uninstalledCore: true, removingApp: 'dev_mode' };
  }

  if (process.env.APPIMAGE) {
    const appImage = process.env.APPIMAGE;
    await onBeforeQuit?.();
    try {
      fs.unlinkSync(appImage);
    } catch {
      if (trashItemFn) await trashItemFn(appImage);
    }
    setTimeout(() => app?.quit?.(), 150);
    return { ok: true, uninstalledCore: true, removingApp: 'appimage_removed', path: appImage };
  }

  if (desktopExecutable.startsWith('/opt/FuckPilot') || fs.existsSync('/opt/FuckPilot')) {
    const command = purge ? 'sudo apt purge fuckpilot' : 'sudo apt remove fuckpilot';
    return {
      ok: true,
      uninstalledCore: true,
      manualPackageCommand: command,
      message: t('uninstall.manualAptMessage', { command }),
    };
  }

  return { ok: true, uninstalledCore: true, removingApp: 'dev_mode' };
}
