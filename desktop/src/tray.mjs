import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { desktopT, initDesktopI18n, resolveDesktopLocale } from './i18n.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ASSETS_DIR = path.resolve(__dirname, '..', 'assets');

function resolveIconPath(assetsDir, enabled, platform = process.platform) {
  if (platform === 'darwin') {
    return path.join(assetsDir, enabled ? 'tray-macTemplate.png' : 'tray-pausedTemplate.png');
  }
  const suffix = platform === 'win32' ? 'ico' : 'png';
  return path.join(assetsDir, `tray-${enabled ? 'active' : 'paused'}.${suffix}`);
}

export async function createTray({
  app,
  coreDir,
  assetsDir = DEFAULT_ASSETS_DIR,
  Tray: TrayCtor,
  Menu: MenuCtor,
  nativeImage: nativeImageMod,
  getState,
  getConfig,
  getAutostart = () => false,
  getUpdateState = () => null,
  onOpenDashboard,
  onToggleEnabled,
  onRoastNow,
  onSetFire,
  onToggleAutostart,
  onCheckUpdate,
  onRescan,
  onOpenCommunity,
  onTogglePet,
  onTogglePetClickThrough,
  onResetPetPosition,
  onToggleTts,
  onStopTts,
  onQuit,
} = {}) {
  let Tray = TrayCtor;
  let Menu = MenuCtor;
  let nativeImage = nativeImageMod;
  if (!Tray || !Menu || !nativeImage) {
    const electron = await import('electron');
    Tray = Tray || electron.Tray;
    Menu = Menu || electron.Menu;
    nativeImage = nativeImage || electron.nativeImage;
  }

  await initDesktopI18n(coreDir);

  const getPreferredLangs = () => {
    try {
      return app?.getPreferredSystemLanguages?.();
    } catch {
      return undefined;
    }
  };

  const initialCfg = getConfig?.() || {};
  const makeImage = (enabled) => {
    const img = nativeImage.createFromPath(resolveIconPath(assetsDir, enabled));
    if (process.platform === 'darwin' && typeof img.setTemplateImage === 'function') {
      img.setTemplateImage(true);
    }
    return img;
  };

  const tray = new Tray(makeImage(initialCfg.enabled !== false));
  const accel = process.platform === 'darwin' ? 'Command+Alt+Shift+F' : 'Ctrl+Alt+Shift+F';

  function refresh() {
    const cfg = getConfig?.() || {};
    const st = getState?.() || {};
    const updateState = getUpdateState?.();
    const locale = resolveDesktopLocale(cfg, getPreferredLangs());
    const t = desktopT(locale);

    const hasKey = Boolean(st.hasKey);
    const enabled = cfg.enabled !== false;
    const todayRoasts = Number(st.todayRoasts || 0);
    const fireLevel = Number(cfg.fireLevel || 5);
    const petEnabled = Boolean(cfg.desktopPet);
    const petClickThrough = cfg.desktopPetClickThrough !== false;
    const ttsEnabled = Boolean(cfg.tts?.enabled);
    const autostart = Boolean(getAutostart?.());
    const angerLevel = Math.min(100, Math.max(0, Math.round(Number(st.anger?.level ?? st.angerLevel) || 0)));

    // without a model the local rules are on duty, so only a pause turns the flame grey
    const statusText = !enabled ? t('tray.paused') : t(hasKey ? 'tray.listening' : 'tray.local', { n: todayRoasts });
    const tooltipStatus = enabled && (angerLevel > 0 || cfg.angerMode === 'progressive')
      ? `${statusText} · ${t('tray.anger', { n: angerLevel })}`
      : statusText;
    tray.setImage(makeImage(enabled));
    tray.setToolTip(t('tray.tooltip', { status: tooltipStatus }));

    const fireSubmenu = [1, 2, 3, 4, 5].map((lvl) => ({
      label: t('tray.fireChoice', { n: lvl }),
      type: 'radio',
      checked: fireLevel === lvl,
      click: () => onSetFire?.(lvl),
    }));

    const updateLabel =
      updateState?.status === 'available' && updateState.latestVersion
        ? t('tray.updateReady', { v: updateState.latestVersion })
        : t('tray.checkUpdate');

    const menu = Menu.buildFromTemplate([
      { label: statusText, enabled: false },
      { type: 'separator' },
      { label: t('tray.open'), click: () => onOpenDashboard?.() },
      {
        label: t('tray.autoRoast'),
        type: 'checkbox',
        checked: enabled,
        click: () => onToggleEnabled?.(!enabled),
      },
      { label: t('tray.roastNow'), accelerator: accel, click: () => onRoastNow?.() },
      { label: t('tray.fireLevel', { n: fireLevel }), submenu: fireSubmenu },
      { type: 'separator' },
      {
        label: t('tray.pet'),
        type: 'checkbox',
        checked: petEnabled,
        click: () => onTogglePet?.(!petEnabled),
      },
      {
        label: t('tray.petClickThrough'),
        type: 'checkbox',
        checked: petClickThrough,
        enabled: petEnabled,
        click: () => onTogglePetClickThrough?.(!petClickThrough),
      },
      {
        label: t('tray.petResetPos'),
        click: () => onResetPetPosition?.(),
      },
      { type: 'separator' },
      {
        label: t('tray.tts'),
        type: 'checkbox',
        checked: ttsEnabled,
        click: () => onToggleTts?.(!ttsEnabled),
      },
      {
        label: t('tray.ttsStop'),
        click: () => onStopTts?.(),
      },
      { type: 'separator' },
      {
        label: t('tray.autostart'),
        type: 'checkbox',
        checked: autostart,
        click: () => onToggleAutostart?.(!autostart),
      },
      { label: updateLabel, click: () => onCheckUpdate?.() },
      { label: t('tray.rescan'), click: () => onRescan?.() },
      { label: t('tray.community'), click: () => onOpenCommunity?.() },
      { type: 'separator' },
      { label: t('tray.quit'), click: () => onQuit?.() },
    ]);

    tray.setContextMenu(menu);
  }

  tray.on('click', () => onOpenDashboard?.());
  tray.on('double-click', () => onOpenDashboard?.());
  refresh();

  return {
    tray,
    refresh,
    destroy: () => tray.destroy(),
  };
}
