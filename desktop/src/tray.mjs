import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ASSETS_DIR = path.resolve(__dirname, '..', 'assets');

const LABELS = {
  zh: {
    listening: (n) => `监听中 · 今日代骂 ${n} 次`,
    paused: '已暂停',
    noKey: '缺弹药 · 请先设置 DeepSeek Key',
    open: '打开驾驶舱',
    autoRoast: '自动开喷',
    roastNow: '立即开骂',
    fireLevel: (n) => `火力等级 (${n}/5)`,
    fireChoice: (n) => `${n} 级`,
    autostart: '开机自启',
    checkUpdate: '检查更新',
    updateReady: (v) => `发现新版本 v${v}`,
    rescan: '重新检测智能体',
    pet: '桌面嘴替宠物',
    petClickThrough: '宠物鼠标穿透',
    petResetPos: '重置宠物位置',
    tts: '语音代骂',
    ttsStop: '停止朗读',
    quit: '退出 FuckPilot',
    anger: (n) => `愤怒 ${n}%`,
    tooltip: (status) => `FuckPilot — ${status}`,
  },
  en: {
    listening: (n) => `Listening · ${n} roasts today`,
    paused: 'Paused',
    noKey: 'No ammo · Set DeepSeek Key',
    open: 'Open Dashboard',
    autoRoast: 'Auto-Roast',
    roastNow: 'Roast Now',
    fireLevel: (n) => `Fire Level (${n}/5)`,
    fireChoice: (n) => `Level ${n}`,
    autostart: 'Launch at Login',
    checkUpdate: 'Check for Updates',
    updateReady: (v) => `Update Ready v${v}`,
    rescan: 'Re-scan Agents',
    pet: 'Desktop Floating Pet',
    petClickThrough: 'Pet Click-Through',
    petResetPos: 'Reset Pet Position',
    tts: 'Voice Roast (TTS)',
    ttsStop: 'Stop Speaking',
    quit: 'Quit FuckPilot',
    anger: (n) => `Anger ${n}%`,
    tooltip: (status) => `FuckPilot — ${status}`,
  },
};

function resolveIconPath(assetsDir, enabled, platform = process.platform) {
  if (platform === 'darwin') {
    return path.join(assetsDir, 'tray-macTemplate.png');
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

  let systemLanguage = () => 'en';
  if (coreDir) {
    try {
      ({ systemLanguage } = await import(pathToFileURL(path.join(coreDir, 'src', 'lang.mjs')).href));
    } catch {}
  }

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
    const uiLang = cfg.uiLanguage === 'en' ? 'en' : cfg.uiLanguage === 'zh' ? 'zh' : systemLanguage();
    const L = LABELS[uiLang === 'zh' ? 'zh' : 'en'];

    const hasKey = Boolean(st.hasKey);
    const enabled = cfg.enabled !== false;
    const todayRoasts = Number(st.todayRoasts || 0);
    const fireLevel = Number(cfg.fireLevel || 5);
    const petEnabled = Boolean(cfg.desktopPet);
    const petClickThrough = cfg.desktopPetClickThrough !== false;
    const ttsEnabled = Boolean(cfg.tts?.enabled);
    const autostart = Boolean(getAutostart?.());
    const angerLevel = Math.min(100, Math.max(0, Math.round(Number(st.anger?.level ?? st.angerLevel) || 0)));

    const statusText = !hasKey ? L.noKey : enabled ? L.listening(todayRoasts) : L.paused;
    const tooltipStatus = hasKey && (angerLevel > 0 || cfg.angerMode === 'progressive')
      ? `${statusText} · ${L.anger(angerLevel)}`
      : statusText;
    tray.setImage(makeImage(enabled && hasKey));
    tray.setToolTip(L.tooltip(tooltipStatus));

    const fireSubmenu = [1, 2, 3, 4, 5].map((lvl) => ({
      label: L.fireChoice(lvl),
      type: 'radio',
      checked: fireLevel === lvl,
      click: () => onSetFire?.(lvl),
    }));

    const updateLabel =
      updateState?.status === 'available' && updateState.latestVersion
        ? L.updateReady(updateState.latestVersion)
        : L.checkUpdate;

    const menu = Menu.buildFromTemplate([
      { label: statusText, enabled: false },
      { type: 'separator' },
      { label: L.open, click: () => onOpenDashboard?.() },
      {
        label: L.autoRoast,
        type: 'checkbox',
        checked: enabled,
        click: () => onToggleEnabled?.(!enabled),
      },
      { label: L.roastNow, accelerator: accel, click: () => onRoastNow?.() },
      { label: L.fireLevel(fireLevel), submenu: fireSubmenu },
      { type: 'separator' },
      {
        label: L.pet,
        type: 'checkbox',
        checked: petEnabled,
        click: () => onTogglePet?.(!petEnabled),
      },
      {
        label: L.petClickThrough,
        type: 'checkbox',
        checked: petClickThrough,
        enabled: petEnabled,
        click: () => onTogglePetClickThrough?.(!petClickThrough),
      },
      {
        label: L.petResetPos,
        click: () => onResetPetPosition?.(),
      },
      { type: 'separator' },
      {
        label: L.tts,
        type: 'checkbox',
        checked: ttsEnabled,
        click: () => onToggleTts?.(!ttsEnabled),
      },
      {
        label: L.ttsStop,
        click: () => onStopTts?.(),
      },
      { type: 'separator' },
      {
        label: L.autostart,
        type: 'checkbox',
        checked: autostart,
        click: () => onToggleAutostart?.(!autostart),
      },
      { label: updateLabel, click: () => onCheckUpdate?.() },
      { label: L.rescan, click: () => onRescan?.() },
      { type: 'separator' },
      { label: L.quit, click: () => onQuit?.() },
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
