const PET_WIDTH = 430;
const PET_HEIGHT = 184;
const PET_MARGIN = 24;
const MOVE_DEBOUNCE_MS = 400;

export function resolvePetBounds(savedPos, screenApi) {
  let display = null;
  const hasSaved = savedPos && Number.isFinite(Number(savedPos.x)) && Number.isFinite(Number(savedPos.y));
  try {
    if (hasSaved) {
      const rect = { x: Math.round(Number(savedPos.x)), y: Math.round(Number(savedPos.y)), width: PET_WIDTH, height: PET_HEIGHT };
      display = screenApi?.getDisplayMatching?.(rect)
        || screenApi?.getDisplayNearestPoint?.({ x: rect.x, y: rect.y })
        || screenApi?.getPrimaryDisplay?.();
    } else {
      display = screenApi?.getPrimaryDisplay?.();
    }
  } catch {}

  const wa = display?.workArea || display?.bounds || { x: 0, y: 0, width: 1280, height: 800 };
  const minX = Number(wa.x) || 0;
  const minY = Number(wa.y) || 0;
  const maxX = Math.max(minX, minX + (Number(wa.width) || 1280) - PET_WIDTH);
  const maxY = Math.max(minY, minY + (Number(wa.height) || 800) - PET_HEIGHT);

  if (hasSaved) {
    return {
      x: Math.min(maxX, Math.max(minX, Math.round(Number(savedPos.x)))),
      y: Math.min(maxY, Math.max(minY, Math.round(Number(savedPos.y)))),
      width: PET_WIDTH,
      height: PET_HEIGHT,
    };
  }

  return {
    x: Math.max(minX, minX + (Number(wa.width) || 1280) - PET_WIDTH - PET_MARGIN),
    y: Math.max(minY, minY + (Number(wa.height) || 800) - PET_HEIGHT - PET_MARGIN),
    width: PET_WIDTH,
    height: PET_HEIGHT,
  };
}

export function createPetController({ BrowserWindow, screen, dashboardOrigin, getConfig, saveConfig } = {}) {
  let win = null;
  let moveTimer = null;
  let ignoreMoveEvents = false;
  let lastPlacedPos = null;
  let destroyed = false;

  const cfgOf = () => {
    try {
      return getConfig?.() || {};
    } catch {
      return {};
    }
  };

  const applyClickThrough = (clickThrough) => {
    if (!win || win.isDestroyed?.()) return;
    try {
      const ignore = Boolean(clickThrough !== false);
      if (process.platform === 'linux') {
        win.setIgnoreMouseEvents?.(ignore);
      } else {
        win.setIgnoreMouseEvents?.(ignore, { forward: true });
      }
    } catch {}
  };

  const placeAt = (bounds) => {
    if (!win || win.isDestroyed?.()) return;
    ignoreMoveEvents = true;
    lastPlacedPos = { x: bounds.x, y: bounds.y };
    try {
      if (typeof win.setPosition === 'function') {
        win.setPosition(bounds.x, bounds.y, false);
      } else if (typeof win.setBounds === 'function') {
        win.setBounds(bounds, false);
      }
    } catch {} finally {
      ignoreMoveEvents = false;
    }
  };

  const ensureWindow = () => {
    if (destroyed || !BrowserWindow) return null;
    if (win && !win.isDestroyed?.()) return win;

    const cfg = cfgOf();
    const bounds = resolvePetBounds(cfg.desktopPetPosition, screen);

    try {
      win = new BrowserWindow({
        width: PET_WIDTH,
        height: PET_HEIGHT,
        x: bounds.x,
        y: bounds.y,
        frame: false,
        transparent: true,
        resizable: false,
        alwaysOnTop: true,
        skipTaskbar: true,
        focusable: false,
        hasShadow: false,
        show: false,
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });
    } catch {
      win = null;
      return null;
    }

    try {
      win.setAlwaysOnTop?.(true, 'floating');
    } catch {}

    try {
      win.webContents?.on?.('will-navigate', (event, targetUrl) => {
        try {
          const u = new URL(targetUrl);
          if (u.origin !== dashboardOrigin) event.preventDefault();
        } catch {
          event.preventDefault();
        }
      });
      win.webContents?.setWindowOpenHandler?.(() => ({ action: 'deny' }));
    } catch {}

    try {
      win.on?.('moved', () => {
        if (ignoreMoveEvents || destroyed || !win || win.isDestroyed?.()) return;
        try {
          const cur = win.getPosition?.();
          if (lastPlacedPos && Array.isArray(cur) && cur[0] === lastPlacedPos.x && cur[1] === lastPlacedPos.y) return;
        } catch {}
        lastPlacedPos = null;
        clearTimeout(moveTimer);
        moveTimer = setTimeout(() => {
          if (destroyed || !win || win.isDestroyed?.()) return;
          try {
            const pos = win.getPosition?.();
            if (Array.isArray(pos) && pos.length >= 2) {
              const clamped = resolvePetBounds({ x: pos[0], y: pos[1] }, screen);
              saveConfig?.({ desktopPetPosition: { x: clamped.x, y: clamped.y } });
            }
          } catch {}
        }, MOVE_DEBOUNCE_MS);
        moveTimer.unref?.();
      });
      win.on?.('closed', () => {
        clearTimeout(moveTimer);
        win = null;
      });
    } catch {}

    try {
      if (dashboardOrigin) {
        Promise.resolve(win.loadURL?.(`${dashboardOrigin}/pet.html`)).catch(() => {});
      }
    } catch {}

    return win;
  };

  function show() {
    const w = ensureWindow();
    if (!w || w.isDestroyed?.()) return false;
    const cfg = cfgOf();
    try {
      w.setAlwaysOnTop?.(true, 'floating');
    } catch {}
    placeAt(resolvePetBounds(cfg.desktopPetPosition, screen));
    try {
      if (typeof w.showInactive === 'function') w.showInactive();
      else w.show?.();
    } catch {}
    applyClickThrough(cfg.desktopPetClickThrough !== false);
    return true;
  }

  function hide() {
    if (!win || win.isDestroyed?.()) return false;
    try {
      win.hide?.();
    } catch {}
    return true;
  }

  function setClickThrough(enabled) {
    applyClickThrough(Boolean(enabled));
  }

  function resetPosition() {
    try {
      saveConfig?.({ desktopPetPosition: null });
    } catch {}
    const bounds = resolvePetBounds(null, screen);
    if (win && !win.isDestroyed?.()) {
      placeAt(bounds);
    }
    return { x: bounds.x, y: bounds.y };
  }

  function sync() {
    if (destroyed) return getStatus();
    const cfg = cfgOf();
    if (cfg.desktopPet === true) {
      show();
    } else {
      hide();
    }
    return getStatus();
  }

  function isVisible() {
    if (!win || win.isDestroyed?.()) return false;
    try {
      return Boolean(win.isVisible?.());
    } catch {
      return false;
    }
  }

  function getStatus() {
    const cfg = cfgOf();
    return {
      enabled: cfg.desktopPet === true,
      clickThrough: cfg.desktopPetClickThrough !== false,
      position: cfg.desktopPetPosition || null,
      visible: isVisible(),
      created: Boolean(win && !win.isDestroyed?.()),
    };
  }

  function destroy() {
    destroyed = true;
    clearTimeout(moveTimer);
    if (win && !win.isDestroyed?.()) {
      try {
        win.destroy?.();
      } catch {}
    }
    win = null;
  }

  return {
    sync,
    show,
    hide,
    setClickThrough,
    resetPosition,
    isVisible,
    getStatus,
    destroy,
  };
}
