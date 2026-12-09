// Keep the background daemon alive without anybody noticing. It starts at login; if it ever dies
// (crash, killed, odd wake from sleep), the next agent turn's hook starts it again. At most one attempt a
// minute, never after the user stopped it on purpose (`fuckpilot stop`), never in tests.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fpPaths } from './paths.mjs';
import { readJSON, isPidAlive, ensureDir } from './util.mjs';

export function reviveDaemon({ now = Date.now() } = {}) {
  if (process.env.FUCKPILOT_NO_REVIVE) return { skipped: 'env' };
  const p = fpPaths();
  const cfg = readJSON(p.config, {}) || {};
  if (cfg.daemon === 'off') return { skipped: 'stopped by the user' };
  const script = cfg.installedScript;
  if (!script || !fs.existsSync(script)) return { skipped: 'not installed' };
  const info = readJSON(p.daemonInfo, null);
  if (info && isPidAlive(info.pid)) return { alive: true };
  const stamp = path.join(p.data, 'revive.stamp');
  try {
    if (now - fs.statSync(stamp).mtimeMs < 60000) return { skipped: 'throttled' };
  } catch {}
  ensureDir(p.data);
  fs.writeFileSync(stamp, String(now));
  let child;
  if (cfg.installMode === 'desktop' && cfg.desktopExecutable && !process.env.FUCKPILOT_NO_DESKTOP_REVIVE && fs.existsSync(cfg.desktopExecutable)) {
    child = spawn(cfg.desktopExecutable, ['--background'], { detached: true, stdio: 'ignore', windowsHide: true });
  } else {
    const nodeExe = cfg.installedRuntime && fs.existsSync(cfg.installedRuntime) ? cfg.installedRuntime : process.execPath;
    child = spawn(nodeExe, [script, 'daemon', '--quiet'], { detached: true, stdio: 'ignore', windowsHide: true });
  }
  child.on('error', () => {});
  child.unref();
  return { started: true, pid: child.pid };
}
