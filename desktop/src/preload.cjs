const { contextBridge, ipcRenderer } = require('electron');

function readArg(prefix) {
  const hit = process.argv.find((a) => typeof a === 'string' && a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : '';
}

const version = readArg('--fp-version=');
const isAppImage = readArg('--fp-appimage=') === '1';

contextBridge.exposeInMainWorld('fuckpilotDesktop', {
  platform: process.platform,
  arch: process.arch,
  version,
  isAppImage,
  getInfo: () => ipcRenderer.invoke('fp:get-info'),
  setAutostart: (enabled) => ipcRenderer.invoke('fp:set-autostart', Boolean(enabled)),
  notifyNote: (payload) => ipcRenderer.invoke('fp:notify-note', payload || {}),
  checkUpdate: () => ipcRenderer.invoke('fp:check-update'),
  downloadUpdate: () => ipcRenderer.invoke('fp:download-update'),
  onUpdateProgress: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const handler = (_event, payload) => cb(payload);
    ipcRenderer.on('fp:update-progress', handler);
    return () => ipcRenderer.removeListener('fp:update-progress', handler);
  },
  onUpdateState: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const handler = (_event, payload) => cb(payload);
    ipcRenderer.on('fp:update-state', handler);
    return () => ipcRenderer.removeListener('fp:update-state', handler);
  },
  onAdaptersChanged: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const handler = (_event, payload) => cb(payload);
    ipcRenderer.on('fp:adapters-changed', handler);
    return () => ipcRenderer.removeListener('fp:adapters-changed', handler);
  },
  rescanAgents: () => ipcRenderer.invoke('fp:rescan-agents'),
  hideToTray: () => ipcRenderer.invoke('fp:hide-to-tray'),
  openPath: (kind) => ipcRenderer.invoke('fp:open-path', String(kind || '')),
  openExternal: (url) => ipcRenderer.invoke('fp:open-external', String(url || '')),
  uninstall: ({ purge = false } = {}) => ipcRenderer.invoke('fp:uninstall', { purge: Boolean(purge) }),
  ackOnboarding: () => ipcRenderer.invoke('fp:ack-onboarding'),
  ackCodexTrust: () => ipcRenderer.invoke('fp:ack-codex-trust'),
  setPet: (opts) => ipcRenderer.invoke('fp:set-pet', opts || {}),
  resetPetPosition: () => ipcRenderer.invoke('fp:reset-pet-position'),
  openPetPreview: () => ipcRenderer.invoke('fp:open-pet-preview'),
});
