// Install / uninstall FuckPilot: copy the app to ~/.fuckpilot/app, deploy the 破甲提示词,
// wire every agent found on this machine, register autostart, start the daemon.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { fpPaths, PACKAGE_ROOT, BUNDLED_PROMPT } from './paths.mjs';
import { ensureDir, readJSON, writeJSONAtomic, isPidAlive, appendLog, sleepSync } from './util.mjs';
import { HOOK_ADAPTERS, connectAdapter, shouldAutoWireAdapter, recordAdapterWired } from './adapters/index.mjs';
import { codexStep } from './codex-approval.mjs';
import { isValidNodeCommand, prefetchHostPaths } from './adapters/common.mjs';
import { saveConfig, saveApiKey, loadConfig } from './config.mjs';
import { resolveUiLocale } from './i18n/index.mjs';
import { createCliT } from './i18n/cli.mjs';

const APP_ENTRIES = ['bin', 'src', 'prompts', 'schema', 'docs/protocol', 'dashboard', 'extension', 'package.json', 'README.md', 'README.zh-CN.md', 'README.es.md', 'LICENSE'];

export function appScript() {
  return path.join(fpPaths().app, 'bin', 'fuckpilot.mjs');
}

function samePath(a, b) {
  return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
}

function fileSha256(file) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.allocUnsafe(64 * 1024);
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, n));
    }
    return hash.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

function renameWithRetry(from, to) {
  for (let i = 0; ; i++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (err) {
      if (i >= 20 || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code)) throw err;
      sleepSync(25);
    }
  }
}

export function syncRuntime(srcNodeBin) {
  const p = fpPaths();
  ensureDir(p.runtime);
  const nodeBin = p.nodeBin;
  if (fs.existsSync(nodeBin) && fileSha256(srcNodeBin) === fileSha256(nodeBin)) {
    return { copied: false, nodeBin };
  }
  const staging = `${nodeBin}.new`;
  const old = `${nodeBin}.old`;
  try { fs.rmSync(staging, { force: true }); } catch {}
  try { fs.rmSync(old, { force: true }); } catch {}
  fs.copyFileSync(srcNodeBin, staging);
  if (process.platform !== 'win32') fs.chmodSync(staging, 0o755);
  const hadExisting = fs.existsSync(nodeBin);
  if (hadExisting) renameWithRetry(nodeBin, old);
  try {
    renameWithRetry(staging, nodeBin);
  } catch (err) {
    if (hadExisting && fs.existsSync(old) && !fs.existsSync(nodeBin)) {
      try { renameWithRetry(old, nodeBin); } catch {}
    }
    throw err;
  }
  try { fs.rmSync(old, { force: true }); } catch {}
  return { copied: true, nodeBin };
}

function prepareAppCopy(sourceRoot) {
  const { app } = fpPaths();
  if (samePath(sourceRoot, app)) return { app, entries: null };
  const staging = `${app}.new`;
  fs.rmSync(staging, { recursive: true, force: true });
  ensureDir(staging);
  const entries = APP_ENTRIES.map(entry => [path.join(sourceRoot, entry), path.join(staging, entry)])
    .filter(([from]) => fs.existsSync(from));
  return { app, staging, entries };
}

function activateAppCopy({ app, staging }) {
  const old = `${app}.old`;
  fs.rmSync(old, { recursive: true, force: true });
  if (fs.existsSync(app)) fs.renameSync(app, old);
  try {
    fs.renameSync(staging, app);
  } catch (error) {
    if (fs.existsSync(old) && !fs.existsSync(app)) fs.renameSync(old, app);
    throw error;
  }
  fs.rmSync(old, { recursive: true, force: true });
  return { copied: true, app };
}

export function copyApp({ sourceRoot = PACKAGE_ROOT } = {}) {
  const plan = prepareAppCopy(sourceRoot);
  if (!plan.entries) return { copied: false, app: plan.app };
  for (const [from, to] of plan.entries) fs.cpSync(from, to, { recursive: true });
  return activateAppCopy(plan);
}

async function copyDesktopApp(sourceRoot) {
  const plan = prepareAppCopy(sourceRoot);
  if (!plan.entries) return { copied: false, app: plan.app };
  // Independent top-level directories can be staged together. Never activate
  // a partial copy, and let every writer finish before deleting failed staging.
  const results = await Promise.allSettled(plan.entries.map(([from, to]) =>
    fs.promises.cp(from, to, { recursive: true })));
  const failure = results.find(item => item.status === 'rejected');
  if (failure) {
    fs.rmSync(plan.staging, { recursive: true, force: true });
    throw failure.reason;
  }
  return activateAppCopy(plan);
}

export function deployPrompt(sourceRoot = PACKAGE_ROOT) {
  const p = fpPaths();
  ensureDir(p.prompts);
  const srcPrompt = path.join(sourceRoot, 'prompts', '破甲提示词.md');
  const bundled = fs.readFileSync(fs.existsSync(srcPrompt) ? srcPrompt : BUNDLED_PROMPT, 'utf8');
  let backup = null;
  if (fs.existsSync(p.promptFile)) {
    const current = fs.readFileSync(p.promptFile, 'utf8');
    if (current === bundled) return { file: p.promptFile, backup: null, changed: false };
    backup = path.join(p.prompts, `破甲提示词.${new Date().toISOString().replace(/[:.]/g, '-')}.bak.md`);
    fs.copyFileSync(p.promptFile, backup);
  }
  fs.writeFileSync(p.promptFile, bundled);
  return { file: p.promptFile, backup, changed: true };
}

/** `fuckpilot` command in ~/.fuckpilot/bin (the install scripts put that folder on PATH). */
export function writeShim(script = appScript(), { nodePath = process.execPath } = {}) {
  const dir = ensureDir(fpPaths().bin);
  if (process.platform === 'win32') {
    const file = path.join(dir, 'fuckpilot.cmd');
    fs.writeFileSync(file, `@echo off\r\nchcp 65001 >nul 2>nul\r\n"${nodePath}" "${script}" %*\r\n`);
    return { file, dir };
  }
  const file = path.join(dir, 'fuckpilot');
  fs.writeFileSync(file, `#!/bin/sh\nexec "${nodePath}" "${script}" "$@"\n`, { mode: 0o755 });
  return { file, dir };
}

// --- autostart ---------------------------------------------------------------

function startupVbsPath() {
  return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'FuckPilot.vbs');
}

function launchAgentPath() {
  return path.join(os.homedir(), 'Library', 'LaunchAgents', 'dev.fuckpilot.daemon.plist');
}

function xdgAutostartPath() {
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'autostart', 'fuckpilot.desktop');
}

export function registerAutostart(script = appScript(), { nodePath = process.execPath } = {}) {
  const node = nodePath;
  if (process.platform === 'win32') {
    const file = startupVbsPath();
    ensureDir(path.dirname(file));
    // window style 0 = hidden; no console flashes at login
    const vbs = `' FuckPilot daemon, started hidden at login\r\nSet sh = CreateObject("WScript.Shell")\r\nsh.Run """${node}"" ""${script}"" daemon", 0, False\r\n`;
    fs.writeFileSync(file, vbs);
    return { file };
  }
  if (process.platform === 'darwin') {
    const file = launchAgentPath();
    ensureDir(path.dirname(file));
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    // KeepAlive/SuccessfulExit=false: launchd restarts it after a crash, but not after `fuckpilot stop`
    fs.writeFileSync(
      file,
      `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n<key>Label</key><string>dev.fuckpilot.daemon</string>\n<key>ProgramArguments</key><array><string>${esc(node)}</string><string>${esc(script)}</string><string>daemon</string><string>--quiet</string></array>\n<key>RunAtLoad</key><true/>\n<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>\n<key>ThrottleInterval</key><integer>30</integer>\n<key>StandardErrorPath</key><string>${esc(fpPaths().daemonLog)}</string>\n</dict></plist>\n`
    );
    return { file };
  }
  const file = xdgAutostartPath();
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, `[Desktop Entry]\nType=Application\nName=FuckPilot\nExec="${node}" "${script}" daemon\nX-GNOME-Autostart-enabled=true\nNoDisplay=true\n`);
  return { file };
}

export function unregisterCliAutostart() {
  for (const f of [startupVbsPath(), launchAgentPath()]) {
    try { fs.unlinkSync(f); } catch {}
  }
  try {
    const file = xdgAutostartPath();
    const content = fs.readFileSync(file, 'utf8');
    if (content.includes('daemon') && !content.includes('--background')) {
      fs.unlinkSync(file);
    }
  } catch {}
}

export function unregisterDesktopAutostart() {
  if (process.platform === 'win32') {
    const regName = process.env.FUCKPILOT_AUTOSTART_REG_VALUE || 'FuckPilot';
    try {
      execFileSync('reg.exe', ['delete', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', regName, '/f'], {
        windowsHide: true,
        stdio: 'ignore',
      });
    } catch {}
  } else if (process.platform === 'linux') {
    try {
      const file = xdgAutostartPath();
      const content = fs.readFileSync(file, 'utf8');
      if (content.includes('--background')) fs.unlinkSync(file);
    } catch {}
  } else if (process.platform === 'darwin') {
    try { fs.unlinkSync(launchAgentPath()); } catch {}
  }
}

export function unregisterAutostart() {
  for (const f of [startupVbsPath(), launchAgentPath(), xdgAutostartPath()]) {
    try { fs.unlinkSync(f); } catch {}
  }
  unregisterDesktopAutostart();
}

// --- browser extension -----------------------------------------------------------

export function extensionDir() {
  const script = loadConfig().installedScript;
  return script ? path.join(path.dirname(path.dirname(script)), 'extension') : path.join(PACKAGE_ROOT, 'extension');
}

function findBrowser() {
  if (process.platform !== 'win32') return null;
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA || '';
  return [
    path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ].find((b) => b && fs.existsSync(b)) || null;
}

/**
 * Browsers do not let a program install an unpacked extension, so we do everything around the last two
 * clicks: open the browser's extensions page and the extension folder side by side. The user switches on
 * Developer mode and drags the folder in. Nothing to type, nothing to copy.
 */
export function openExtensionSetup({ dryRun = false } = {}) {
  const dir = extensionDir();
  if (!fs.existsSync(path.join(dir, 'manifest.json'))) return { ok: false, reason: 'missing', dir };
  const opened = [];
  if (!dryRun) {
    const quiet = { detached: true, stdio: 'ignore', windowsHide: true };
    const run = (cmd, args) => {
      try { spawn(cmd, args, quiet).on('error', () => {}).unref(); return true; } catch { return false; }
    };
    if (process.platform === 'win32') {
      if (run('explorer.exe', [dir])) opened.push('folder');
      const exe = findBrowser();
      if (exe && run(exe, [/msedge/i.test(exe) ? 'edge://extensions' : 'chrome://extensions'])) opened.push(/msedge/i.test(exe) ? 'Edge' : 'Chrome');
    } else if (process.platform === 'darwin') {
      if (run('open', [dir])) opened.push('folder');
      if (run('open', ['-a', 'Google Chrome', 'chrome://extensions'])) opened.push('Chrome');
    } else {
      if (run('xdg-open', [dir])) opened.push('folder');
      for (const b of ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge']) {
        if (fs.existsSync(`/usr/bin/${b}`) && run(b, [b.includes('edge') ? 'edge://extensions' : 'chrome://extensions'])) { opened.push(b); break; }
      }
    }
  }
  return { ok: true, dir, opened };
}

// --- daemon process -----------------------------------------------------------

export function daemonInfo() {
  const info = readJSON(fpPaths().daemonInfo, null);
  if (info && isPidAlive(info.pid)) return info;
  return null;
}

export async function startDaemon(script = appScript(), { waitMs = 6000, nodePath = process.execPath } = {}) {
  // starting it (by hand or by the installer) re-enables the hooks' automatic restart
  if (loadConfig().daemon === 'off') saveConfig({ daemon: 'on' });
  const running = daemonInfo();
  if (running && (await ping(running.port))) return { started: false, ...running };
  ensureDir(fpPaths().logs);
  const child = spawn(nodePath, [script, 'daemon'], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env },
  });
  child.unref();
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 200));
    const info = daemonInfo();
    if (info && (await ping(info.port))) return { started: true, ...info };
  }
  const t = createCliT(resolveUiLocale(loadConfig()));
  return { started: false, error: t('installerDaemonStartFailed', { log: fpPaths().daemonLog }) };
}

/** @param {{ forGood?: boolean }} o forGood: the user asked for it, so hooks must not bring it back */
export async function stopDaemon({ forGood = false } = {}) {
  if (forGood) saveConfig({ daemon: 'off' });
  const info = readJSON(fpPaths().daemonInfo, null);
  if (!info) return { stopped: false };
  try {
    await fetch(`http://127.0.0.1:${info.port}/api/shutdown`, { method: 'POST', headers: { 'x-fuckpilot-token': info.token }, signal: AbortSignal.timeout(2000) });
  } catch {}
  await new Promise((r) => setTimeout(r, 400));
  if (isPidAlive(info.pid)) {
    try { process.kill(info.pid); } catch {}
  }
  try { fs.unlinkSync(fpPaths().daemonInfo); } catch {}
  return { stopped: true };
}

export async function ping(port, { timeoutMs = 1500 } = {}) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/ping`, { signal: AbortSignal.timeout(timeoutMs) });
    return r.ok;
  } catch {
    return false;
  }
}

// --- install / uninstall -----------------------------------------------------------

export async function install({
  adapters = null,
  autostart = true,
  start = true,
  dev = false,
  apiKey = '',
  log = () => {},
  sourceRoot = PACKAGE_ROOT,
  runtimeNodeSrc = null,
  nodePath = null,
  preferBundledNode = false,
  installMode = 'cli',
  desktopExecutable = '',
} = {}) {
  const p = fpPaths();
  ensureDir(p.home);
  ensureDir(p.data);
  ensureDir(p.logs);
  const summary = { app: null, runtime: null, prompt: null, adapters: [], autostart: null, daemon: null, notes: [] };

  const t = createCliT(resolveUiLocale(loadConfig()));
  const hostSearch = installMode === 'desktop' && process.versions.electron && !adapters ? prefetchHostPaths() : null;
  const app = dev ? { copied: false, app: PACKAGE_ROOT }
    : installMode === 'desktop' ? await copyDesktopApp(sourceRoot) : copyApp({ sourceRoot });
  summary.app = app.app;
  const script = dev ? path.join(PACKAGE_ROOT, 'bin', 'fuckpilot.mjs') : appScript();
  log(t('installerLogApp', { path: app.app }));

  let resolvedNodePath = nodePath || process.execPath;
  if (runtimeNodeSrc) {
    summary.runtime = syncRuntime(runtimeNodeSrc);
    if (!nodePath) resolvedNodePath = summary.runtime.nodeBin;
    log(t('installerLogRuntime', { path: summary.runtime.nodeBin }));
  }

  summary.prompt = deployPrompt(sourceRoot);
  log(t('installerLogPrompt', { file: summary.prompt.file }) + (summary.prompt.backup ? t('installerLogPromptBackup', { backup: summary.prompt.backup }) : ''));

  if (!fs.existsSync(p.config)) saveConfig({});
  if (apiKey) saveApiKey(apiKey, 'deepseek');

  if (hostSearch) await hostSearch;
  const explicitAdapters = Array.isArray(adapters) ? adapters : null;
  const wireCfg = loadConfig();
  for (const a of Object.values(HOOK_ADAPTERS)) {
    let alreadyInstalled = false;
    try { alreadyInstalled = a.isInstalled(); } catch {}
    const detected = explicitAdapters ? explicitAdapters.includes(a.id) : Boolean(a.detect().present);
    // Automatic wiring respects "autoWire off", paused agents and agents the user explicitly disconnected.
    // Already wired agents are still refreshed, so updates never break working hooks.
    const wanted = explicitAdapters
      ? detected
      : detected && (alreadyInstalled || shouldAutoWireAdapter(a.id, wireCfg));
    if (!wanted) {
      summary.adapters.push({ id: a.id, name: a.name, installed: false, skipped: t('installerAdapterSkipped') });
      continue;
    }
    try {
      const adapterOpts = { script };
      if (preferBundledNode) {
        adapterOpts.nodeOnPath = null;
        adapterOpts.nodePath = resolvedNodePath;
        if (a.id === 'codex') {
          adapterOpts.preserveValid = (h) => isValidNodeCommand(h?.command, script);
        }
      }
      // The desktop app opens its window first; its server settles things with Codex right after.
      const r = installMode === 'desktop' ? a.install(adapterOpts) : await connectAdapter(a.id, adapterOpts, { asked: Boolean(explicitAdapters) });
      // An explicit Wire choice (install --adapters / Wire button) overrides a previous disconnect.
      if (explicitAdapters && explicitAdapters.includes(a.id)) recordAdapterWired(a.id);
      const connected = !r.approval || r.approval.state === 'approved';
      const note = connected ? r.note : codexStep(r.approval.state, t);
      summary.adapters.push({ id: a.id, name: a.name, installed: true, connected, file: r.file, backup: r.backup, note });
      if (note) summary.notes.push(note);
      log(t('installerLogAdapterWired', { name: a.name, file: r.file }));
      if (r.approval?.state === 'approved') log(t('codexAllowed', { count: r.approval.hooks }));
    } catch (err) {
      summary.adapters.push({ id: a.id, name: a.name, installed: false, error: err.message });
      log(t('installerLogAdapterFailed', { name: a.name, error: err.message }));
    }
  }

  try {
    summary.shim = writeShim(script, { nodePath: resolvedNodePath });
  } catch (err) {
    summary.shim = { error: err.message };
  }

  if (autostart) {
    try {
      summary.autostart = registerAutostart(script, { nodePath: resolvedNodePath });
    } catch (err) {
      summary.autostart = { error: err.message };
    }
  }
  if (start) {
    // a running daemon still has the old code loaded; restart it on upgrade
    if (app.copied && daemonInfo()) await stopDaemon();
    summary.daemon = await startDaemon(script, { nodePath: resolvedNodePath });
  }
  const cfgPatch = {
    installedAt: loadConfig().installedAt || Date.now(),
    installedScript: script,
    installMode,
  };
  if (runtimeNodeSrc || (installMode === 'desktop' && nodePath)) {
    cfgPatch.installedRuntime = resolvedNodePath;
  }
  if (desktopExecutable) {
    cfgPatch.desktopExecutable = desktopExecutable;
  }
  saveConfig(cfgPatch);
  appendLog(p.daemonLog, `installed (dev=${dev}, mode=${installMode}) script=${script}`);
  return summary;
}

function removeLocalBinSymlink() {
  const linkPath = path.join(os.homedir(), '.local', 'bin', 'fuckpilot');
  try {
    const st = fs.lstatSync(linkPath);
    if (!st.isSymbolicLink()) return;
    let target;
    try {
      target = fs.realpathSync(linkPath);
    } catch {
      target = path.resolve(path.dirname(linkPath), fs.readlinkSync(linkPath));
    }
    let binDir;
    try {
      binDir = fs.realpathSync(fpPaths().bin);
    } catch {
      binDir = path.resolve(fpPaths().bin);
    }
    const rel = path.relative(binDir, target);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
      fs.unlinkSync(linkPath);
    }
  } catch {}
}

export async function uninstall({ purge = false, desktop = false } = {}) {
  const out = { adapters: [], daemon: null, purged: false };
  out.daemon = await stopDaemon({ forGood: true });
  for (const a of Object.values(HOOK_ADAPTERS)) {
    try { out.adapters.push({ id: a.id, ...a.uninstall() }); } catch (err) { out.adapters.push({ id: a.id, error: err.message }); }
  }
  unregisterAutostart();
  removeLocalBinSymlink();
  if (purge) {
    fs.rmSync(fpPaths().home, { recursive: true, force: true, maxRetries: 30, retryDelay: 200 });
    out.purged = true;
  } else if (desktop) {
    const p = fpPaths();
    for (const target of [p.app, p.runtime, p.bin, p.daemonInfo]) {
      try { fs.rmSync(target, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 }); } catch {}
    }
  }
  return out;
}

export function writeDaemonInfo(info) {
  writeJSONAtomic(fpPaths().daemonInfo, info, 0o600);
}
