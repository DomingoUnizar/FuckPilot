import path from 'node:path';
import { pathToFileURL } from 'node:url';

async function loadDefaultCore() {
  const candidates = [new URL('../../dashboard/i18n/core.js', import.meta.url).href];
  if (typeof process !== 'undefined' && process.resourcesPath) {
    candidates.push(pathToFileURL(path.join(process.resourcesPath, 'core', 'dashboard', 'i18n', 'core.js')).href);
  }
  for (const href of candidates) {
    try {
      return await import(href);
    } catch {}
  }
  return null;
}

let coreMod = await loadDefaultCore();

function requireCore() {
  if (!coreMod) {
    throw new Error('Desktop i18n core module is not initialized; call initDesktopI18n(coreDir) first.');
  }
  return coreMod;
}

export async function initDesktopI18n(coreDir) {
  if (coreDir) {
    coreMod = await import(pathToFileURL(path.join(coreDir, 'dashboard', 'i18n', 'core.js')).href);
    return coreMod;
  }
  const loaded = await loadDefaultCore();
  if (!loaded) {
    throw new Error('Desktop i18n core module (dashboard/i18n/core.js) not found');
  }
  coreMod = loaded;
  return coreMod;
}

export const DESKTOP_CATALOG = {
  zh: {
    'tray.listening': '监听中 · 今日代骂 {n} 次',
    'tray.paused': '已暂停',
    'tray.local': '本地代骂中 · 今日代骂 {n} 次',
    'tray.open': '打开驾驶舱',
    'tray.autoRoast': '自动开喷',
    'tray.roastNow': '立即开骂',
    'tray.fireLevel': '火力等级 ({n}/5)',
    'tray.fireChoice': '{n} 级',
    'tray.autostart': '开机自启',
    'tray.checkUpdate': '检查更新',
    'tray.updateReady': '发现新版本 v{v}',
    'tray.rescan': '重新检测智能体',
    'tray.community': '参与社区',
    'tray.pet': '桌面嘴替宠物',
    'tray.petClickThrough': '宠物鼠标穿透',
    'tray.petResetPos': '重置宠物位置',
    'tray.tts': '语音代骂',
    'tray.ttsStop': '停止朗读',
    'tray.quit': '退出 FuckPilot',
    'tray.anger': '愤怒 {n}%',
    'tray.tooltip': 'FuckPilot — {status}',

    'notify.roastTitle': 'FuckPilot 代骂',
    'notify.roastQueued': '消息已排队，等待客户端接收',
    'notify.roastConfirmed': '客户端已确认收到消息',
    'notify.roastPending': '已提交，等待客户端确认',
    'notify.selectSession': '请在控制台选择目标会话',
    'notify.roastUnavailable': '未能发送，请在控制台查看投递状态',
    'notify.roastDelivered': '已向 {target} 送出代骂（{delivery}）',
    'notify.roastFailed': '快捷键代骂未能发送：{reason}',
    'notify.updateAvailableTitle': 'FuckPilot 发现新版本',
    'notify.updateAvailableBody': '新版本 v{v} 已可下载更新。',
    'notify.updateDownloadingTitle': '正在下载 FuckPilot 更新',
    'notify.updateDownloadingBody': '正在下载 v{v}…',
    'notify.updateErrorTitle': 'FuckPilot 更新失败',
    'notify.updateErrorBody': '更新检查或下载失败：{error}',
    'notify.updatedTitle': 'FuckPilot 已更新',
    'notify.updatedBody': '已升级到 v{v}，原来的配置和历史记录都已保留。',
    'notify.agentsWiredTitle': '已自动接入新的智能体',
    'notify.agentsWiredBody': '检测到并接入了：{agents}',
    'notify.daemonErrorTitle': 'FuckPilot 后台服务异常',
    'notify.daemonErrorBody': '本地服务启动或运行失败：{error}',

    'updater.noUpdateAvailable': '当前已是最新版本',
    'updater.noAsset': '未找到当前平台的安装包资源',
    'updater.missingSha256': '缺少更新包的 SHA-256 校验值',
    'updater.notSigned': 'v{v} 的更新包没有通过 FuckPilot 的签名校验，可能被人动过手脚。已经拦下，不会安装。',
    'updater.downloadFailed': '下载失败：HTTP {status}',
    'updater.sha256Mismatch': 'SHA-256 校验不匹配：期望 {expected}，实际 {actual}',
    'updater.checkFailed': '检查更新失败：HTTP {status}',
    'updater.tooManyRedirects': '获取更新时重定向次数过多',
    'updater.downloadStalled': '下载卡住了（长时间没有收到数据），请检查网络后重试',

    'bootstrap.runtimeMissing': '未找到内置 Node 运行时（{paths}）。请先运行 "node desktop/scripts/fetch-runtime.mjs"。',
    'bootstrap.setupFailedTitle': 'FuckPilot 初始化失败',
    'bootstrap.setupFailedBody': '桌面初始化失败：{error}',

    'dialog.ok': '确定',
    'dialog.cancel': '取消',
    'dialog.confirm': '确认',
    'dialog.close': '关闭',
    'dialog.retry': '重试',
    'dialog.keepData': '保留数据',
    'dialog.deleteAll': '全部删除',

    'uninstall.title': '卸载 FuckPilot',
    'uninstall.confirmKeep': '确认卸载 FuckPilot 桌面应用并移除智能体钩子？~/.fuckpilot 中的配置和历史记录将保留。',
    'uninstall.confirmPurge': '确认彻底卸载 FuckPilot？这会移除全部钩子、桌面应用，并永久删除 ~/.fuckpilot（配置、API Key 和历史记录）！',
    'uninstall.manualAptMessage': '核心与钩子已移除。请运行以下命令卸载系统安装包：{command}',

    'window.mainTitle': 'FuckPilot 驾驶舱',
    'window.petPreviewTitle': 'FuckPilot 桌面宠物',
    'pet.windowTitle': 'FuckPilot 桌面宠物',

    'menu.app': 'FuckPilot',
    'menu.about': '关于 FuckPilot',
    'menu.hide': '隐藏 FuckPilot',
    'menu.hideOthers': '隐藏其他',
    'menu.showAll': '全部显示',
    'menu.quit': '退出 FuckPilot',
    'menu.edit': '编辑',
    'menu.undo': '撤销',
    'menu.redo': '重做',
    'menu.cut': '剪切',
    'menu.copy': '复制',
    'menu.paste': '粘贴',
    'menu.selectAll': '全选',
    'menu.window': '窗口',
    'menu.minimize': '最小化',
    'menu.close': '关闭窗口',
  },
  en: {
    'tray.listening': 'Listening · {n} roasts today',
    'tray.paused': 'Paused',
    'tray.local': 'On duty without a model · {n} roasts today',
    'tray.open': 'Open Dashboard',
    'tray.autoRoast': 'Auto-Roast',
    'tray.roastNow': 'Roast Now',
    'tray.fireLevel': 'Fire Level ({n}/5)',
    'tray.fireChoice': 'Level {n}',
    'tray.autostart': 'Launch at Login',
    'tray.checkUpdate': 'Check for Updates',
    'tray.updateReady': 'Update Ready v{v}',
    'tray.rescan': 'Re-scan Agents',
    'tray.community': 'Join the Community',
    'tray.pet': 'Desktop Floating Pet',
    'tray.petClickThrough': 'Pet Click-Through',
    'tray.petResetPos': 'Reset Pet Position',
    'tray.tts': 'Voice Roast (TTS)',
    'tray.ttsStop': 'Stop Speaking',
    'tray.quit': 'Quit FuckPilot',
    'tray.anger': 'Anger {n}%',
    'tray.tooltip': 'FuckPilot — {status}',

    'notify.roastTitle': 'FuckPilot Roast',
    'notify.roastQueued': 'Queued, waiting for the client.',
    'notify.roastConfirmed': 'Delivery confirmed.',
    'notify.roastPending': 'Submitted, waiting for confirmation.',
    'notify.selectSession': 'Choose the target conversation in the dashboard.',
    'notify.roastUnavailable': 'Could not send. Check delivery in the dashboard.',
    'notify.roastDelivered': 'Roast {delivery} -> {target}',
    'notify.roastFailed': 'Hotkey roast failed: {reason}',
    'notify.updateAvailableTitle': 'FuckPilot Update Ready',
    'notify.updateAvailableBody': 'Version v{v} is ready to download.',
    'notify.updateDownloadingTitle': 'Downloading FuckPilot Update',
    'notify.updateDownloadingBody': 'Downloading v{v}…',
    'notify.updateErrorTitle': 'FuckPilot Update Error',
    'notify.updateErrorBody': 'Update failed: {error}',
    'notify.updatedTitle': 'FuckPilot Updated',
    'notify.updatedBody': 'Upgraded to v{v}. Your settings and history are intact.',
    'notify.agentsWiredTitle': 'New Agent Connected',
    'notify.agentsWiredBody': 'Detected and connected: {agents}',
    'notify.daemonErrorTitle': 'FuckPilot Daemon Error',
    'notify.daemonErrorBody': 'Local daemon failed: {error}',

    'updater.noUpdateAvailable': 'No update available',
    'updater.noAsset': 'No update asset available to download',
    'updater.missingSha256': 'Missing expected SHA-256 checksum for update',
    'updater.notSigned': 'The v{v} update does not carry a valid FuckPilot signature, so someone may have tampered with it. It was blocked and will not be installed.',
    'updater.downloadFailed': 'Download failed: HTTP {status}',
    'updater.sha256Mismatch': 'SHA-256 mismatch: expected {expected}, got {actual}',
    'updater.checkFailed': 'HTTP {status} checking updates',
    'updater.tooManyRedirects': 'Too many redirects while fetching update',
    'updater.downloadStalled': 'Download stalled (no data received). Check your network and try again.',

    'bootstrap.runtimeMissing': 'Bundled Node runtime not found ({paths}). Run "node desktop/scripts/fetch-runtime.mjs" first.',
    'bootstrap.setupFailedTitle': 'FuckPilot Setup Failed',
    'bootstrap.setupFailedBody': 'Desktop bootstrap failed: {error}',

    'dialog.ok': 'OK',
    'dialog.cancel': 'Cancel',
    'dialog.confirm': 'Confirm',
    'dialog.close': 'Close',
    'dialog.retry': 'Retry',
    'dialog.keepData': 'Keep Data',
    'dialog.deleteAll': 'Delete All',

    'uninstall.title': 'Uninstall FuckPilot',
    'uninstall.confirmKeep': 'Uninstall FuckPilot desktop app and remove agent hooks? Your ~/.fuckpilot config and history will be kept.',
    'uninstall.confirmPurge': 'Completely uninstall FuckPilot? This removes all hooks, the desktop app, and permanently deletes ~/.fuckpilot (config, API key, history)!',
    'uninstall.manualAptMessage': 'Core removed. Run "{command}" to remove the system package.',

    'window.mainTitle': 'FuckPilot Dashboard',
    'window.petPreviewTitle': 'FuckPilot Pet',
    'pet.windowTitle': 'FuckPilot Floating Pet',

    'menu.app': 'FuckPilot App',
    'menu.about': 'About FuckPilot',
    'menu.hide': 'Hide FuckPilot',
    'menu.hideOthers': 'Hide Others',
    'menu.showAll': 'Show All',
    'menu.quit': 'Quit FuckPilot',
    'menu.edit': 'Edit',
    'menu.undo': 'Undo',
    'menu.redo': 'Redo',
    'menu.cut': 'Cut',
    'menu.copy': 'Copy',
    'menu.paste': 'Paste',
    'menu.selectAll': 'Select All',
    'menu.window': 'Window',
    'menu.minimize': 'Minimize',
    'menu.close': 'Close Window',
  },
  es: {
    'tray.listening': 'Escuchando · {n} broncas hoy',
    'tray.paused': 'En pausa',
    'tray.local': 'De guardia sin modelo · {n} broncas hoy',
    'tray.open': 'Abrir panel',
    'tray.autoRoast': 'Bronca automática',
    'tray.roastNow': 'Echar bronca ahora',
    'tray.fireLevel': 'Nivel de fuego ({n}/5)',
    'tray.fireChoice': 'Nivel {n}',
    'tray.autostart': 'Iniciar al arrancar',
    'tray.checkUpdate': 'Buscar actualizaciones',
    'tray.updateReady': 'Actualización lista v{v}',
    'tray.rescan': 'Volver a detectar agentes',
    'tray.community': 'Únete a la comunidad',
    'tray.pet': 'Mascota flotante',
    'tray.petClickThrough': 'Clic transparente en mascota',
    'tray.petResetPos': 'Restablecer posición de mascota',
    'tray.tts': 'Bronca por voz (TTS)',
    'tray.ttsStop': 'Detener voz',
    'tray.quit': 'Salir de FuckPilot',
    'tray.anger': 'Furia {n}%',
    'tray.tooltip': 'FuckPilot · {status}',

    'notify.roastTitle': 'Bronca de FuckPilot',
    'notify.roastQueued': 'En cola, a la espera del cliente.',
    'notify.roastConfirmed': 'Entrega confirmada.',
    'notify.roastPending': 'Enviado, pendiente de confirmación.',
    'notify.selectSession': 'Elige una conversación en el panel.',
    'notify.roastUnavailable': 'No se pudo enviar. Revisa el estado en el panel.',
    'notify.roastDelivered': 'Bronca enviada ({delivery}) -> {target}',
    'notify.roastFailed': 'Falló la bronca por atajo: {reason}',
    'notify.updateAvailableTitle': 'Actualización de FuckPilot lista',
    'notify.updateAvailableBody': 'La versión v{v} ya está lista para descargar.',
    'notify.updateDownloadingTitle': 'Descargando actualización de FuckPilot',
    'notify.updateDownloadingBody': 'Descargando v{v}…',
    'notify.updateErrorTitle': 'Error de actualización de FuckPilot',
    'notify.updateErrorBody': 'Falló la actualización: {error}',
    'notify.updatedTitle': 'FuckPilot actualizado',
    'notify.updatedBody': 'Actualizado a v{v}. Tu configuración e historial siguen intactos.',
    'notify.agentsWiredTitle': 'Nuevo agente conectado',
    'notify.agentsWiredBody': 'Detectado y conectado: {agents}',
    'notify.daemonErrorTitle': 'Error del servicio de FuckPilot',
    'notify.daemonErrorBody': 'El servicio local falló: {error}',

    'updater.noUpdateAvailable': 'No hay actualizaciones disponibles',
    'updater.noAsset': 'No hay paquete disponible para descargar',
    'updater.missingSha256': 'Falta la suma de verificación SHA-256 esperada',
    'updater.notSigned': 'La actualización v{v} no lleva una firma válida de FuckPilot y alguien podría haberla manipulado. Se ha bloqueado y no se instalará.',
    'updater.downloadFailed': 'Falló la descarga: HTTP {status}',
    'updater.sha256Mismatch': 'La suma SHA-256 no coincide: se esperaba {expected}, se obtuvo {actual}',
    'updater.checkFailed': 'Error HTTP {status} al buscar actualizaciones',
    'updater.tooManyRedirects': 'Demasiadas redirecciones al obtener la actualización',
    'updater.downloadStalled': 'La descarga se quedó bloqueada (sin datos). Revisa la conexión e inténtalo de nuevo.',

    'bootstrap.runtimeMissing': 'No se encontró el entorno Node integrado ({paths}). Ejecuta primero "node desktop/scripts/fetch-runtime.mjs".',
    'bootstrap.setupFailedTitle': 'Error de configuración de FuckPilot',
    'bootstrap.setupFailedBody': 'Falló la configuración inicial: {error}',

    'dialog.ok': 'Aceptar',
    'dialog.cancel': 'Cancelar',
    'dialog.confirm': 'Confirmar',
    'dialog.close': 'Cerrar',
    'dialog.retry': 'Reintentar',
    'dialog.keepData': 'Conservar datos',
    'dialog.deleteAll': 'Eliminar todo',

    'uninstall.title': 'Desinstalar FuckPilot',
    'uninstall.confirmKeep': '¿Desinstalar la app de escritorio de FuckPilot y quitar los hooks de agentes? Tu configuración e historial en ~/.fuckpilot se conservarán.',
    'uninstall.confirmPurge': '¿Desinstalar FuckPilot por completo? Esto quita todos los hooks, la app de escritorio y elimina de forma permanente ~/.fuckpilot (configuración, clave de API e historial).',
    'uninstall.manualAptMessage': 'Núcleo eliminado. Ejecuta "{command}" para quitar el paquete del sistema.',

    'window.mainTitle': 'Panel de FuckPilot',
    'window.petPreviewTitle': 'Mascota de FuckPilot',
    'pet.windowTitle': 'Mascota flotante de FuckPilot',

    'menu.app': 'Aplicación FuckPilot',
    'menu.about': 'Acerca de FuckPilot',
    'menu.hide': 'Ocultar FuckPilot',
    'menu.hideOthers': 'Ocultar otros',
    'menu.showAll': 'Mostrar todo',
    'menu.quit': 'Salir de FuckPilot',
    'menu.edit': 'Edición',
    'menu.undo': 'Deshacer',
    'menu.redo': 'Rehacer',
    'menu.cut': 'Cortar',
    'menu.copy': 'Copiar',
    'menu.paste': 'Pegar',
    'menu.selectAll': 'Seleccionar todo',
    'menu.window': 'Ventana',
    'menu.minimize': 'Minimizar',
    'menu.close': 'Cerrar ventana',
  },
  'es-ES': {
    'notify.roastFailed': 'La bronca por atajo ha petado: {reason}',
    'notify.daemonErrorBody': 'El servicio local ha petado: {error}',
    'notify.updateErrorBody': 'La actualización ha petado: {error}',
    'updater.downloadFailed': 'La descarga ha fallado: HTTP {status}',
    'updater.downloadStalled': 'La descarga se ha quedado colgada (sin datos). Comprueba la conexión e inténtalo otra vez.',
    'bootstrap.runtimeMissing': 'No se ha encontrado el entorno Node integrado ({paths}). Ejecuta primero "node desktop/scripts/fetch-runtime.mjs".',
    'bootstrap.setupFailedBody': 'La configuración en este ordenador ha petado: {error}',
  },
  'es-419': {
    'tray.listening': 'Escuchando · {n} puteadas hoy',
    'tray.local': 'De guardia sin modelo · {n} puteadas hoy',
    'tray.autoRoast': 'Auto-puteada',
    'tray.roastNow': 'Putear ahora',
    'tray.tts': 'Puteada por voz (TTS)',
    'notify.roastTitle': 'Puteada de FuckPilot',
    'notify.roastDelivered': 'Puteada enviada ({delivery}) -> {target}',
    'notify.roastFailed': 'Falló la puteada por atajo: {reason}',
    'notify.daemonErrorBody': 'El servicio local falló: {error}',
    'notify.updateErrorBody': 'Falló la actualización: {error}',
    'bootstrap.setupFailedBody': 'Falló la configuración en esta computadora: {error}',
  },
};

export function resolveDesktopLocale(config = {}, preferredSystemLangs) {
  const core = requireCore();
  if (config?.uiLanguage && config.uiLanguage !== 'auto') {
    return core.normalizeUiLocale(config.uiLanguage) || 'en';
  }
  const tags = [];
  const envOverride = typeof process !== 'undefined' && process.env?.FUCKPILOT_UI_LANG;
  if (envOverride) tags.push(envOverride);

  if (Array.isArray(preferredSystemLangs) && preferredSystemLangs.length > 0) {
    tags.push(...preferredSystemLangs);
  } else if (typeof preferredSystemLangs === 'string' && preferredSystemLangs.trim()) {
    tags.push(preferredSystemLangs);
  } else {
    for (const k of ['LC_ALL', 'LC_MESSAGES', 'LANG']) {
      const v = typeof process !== 'undefined' ? process.env?.[k] : '';
      if (v) tags.push(v);
    }
    try {
      const intlLoc = Intl.DateTimeFormat().resolvedOptions().locale;
      if (intlLoc) tags.push(intlLoc);
    } catch {}
  }

  return core.localeFromList(tags);
}

export function desktopT(locale) {
  return requireCore().createT(DESKTOP_CATALOG, locale);
}

export function desktopIntlTag(locale) {
  return requireCore().intlTag(locale);
}
