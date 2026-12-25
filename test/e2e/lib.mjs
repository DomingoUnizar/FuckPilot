// Helpers for end-to-end runs against REAL agents installed on this machine.
import './by-name-only.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SCRIPT = path.join(REPO, 'bin', 'fuckpilot.mjs').replace(/\\/g, '/');

export function scratchDir(name) {
  const base = process.env.KIROCREW_SCRATCH || path.join(os.tmpdir(), 'fuckpilot-e2e');
  const dir = path.join(base, name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function findCodex() {
  if (process.env.CODEX_BIN && fs.existsSync(process.env.CODEX_BIN)) return process.env.CODEX_BIN;
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where.exe' : 'which', ['codex'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const first = out.split(/\r?\n/).find(Boolean);
    if (first) return first.trim();
  } catch {}
  if (process.platform === 'win32') {
    // the Codex desktop app (MSIX) ships the CLI inside its package; WindowsApps itself is not listable
    try {
      const loc = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-AppxPackage -Name OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation'], { encoding: 'utf8', windowsHide: true }).trim();
      const exe = loc && path.join(loc, 'app', 'resources', 'codex.exe');
      if (exe && fs.existsSync(exe)) return exe;
    } catch {}
  }
  return null;
}

/**
 * How to spawn Codex without a shell: { file, prefix }. A Windows npm install exposes only
 * shims (codex / codex.cmd), so run its codex.js with this Node instead.
 */
export function codexCommand() {
  const found = findCodex();
  if (!found) return null;
  if (process.platform !== 'win32' || /\.exe$/i.test(found)) return { file: found, prefix: [] };
  const js = path.join(path.dirname(found), 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  return fs.existsSync(js) ? { file: process.execPath, prefix: [js] } : null;
}

export function findClaude() {
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where.exe' : 'which', ['claude'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return out.split(/\r?\n/).find(Boolean)?.trim() || null;
  } catch {
    return null;
  }
}

/** The hook command exactly as the installer would write it, pointed at this checkout. */
export function hookCmd(adapter) {
  return `node "${SCRIPT}" hook ${adapter}`;
}

export function run(file, args, { cwd, env, timeoutMs = 600000, input } = {}) {
  return new Promise((resolve) => {
    const child = spawn(file, args, { cwd, env: { ...process.env, ...env }, windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
    const t = setTimeout(() => child.kill(), timeoutMs);
    child.on('close', (code) => {
      clearTimeout(t);
      resolve({ code, stdout, stderr });
    });
  });
}

export function codexHookOverrides(adapterCmd) {
  const c = adapterCmd.replace(/'/g, "''");
  return [
    '-c', `hooks.Stop=[{hooks=[{type='command',command='${c}',timeout=120,statusMessage='FuckPilot'}]}]`,
    '-c', `hooks.PostToolUse=[{matcher='*',hooks=[{type='command',command='${c}',timeout=60}]}]`,
    '-c', `hooks.UserPromptSubmit=[{hooks=[{type='command',command='${c}',timeout=15}]}]`,
  ];
}

export function writeProject(dir, files) {
  for (const [rel, content] of Object.entries(files)) {
    const f = path.join(dir, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, content);
  }
}

export function latestCodexRollout(sinceMs) {
  const root = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions');
  let best = null;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.jsonl')) {
        const m = fs.statSync(p).mtimeMs;
        if (m >= sinceMs && (!best || m > best.m)) best = { p, m };
      }
    }
  };
  try { walk(root); } catch {}
  return best?.p || null;
}
