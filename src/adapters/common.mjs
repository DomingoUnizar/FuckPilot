// Helpers shared by the hook-based adapters: safe edits of agent config files, with backups.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fpPaths } from '../paths.mjs';
import { ensureDir, readJSON, writeJSONAtomic, toPortablePath } from '../util.mjs';

export const HOOK_MARK_RE = /fuckpilot(\.mjs)?["']?\s+hook\s/i;

export function isOurCommand(cmd) {
  return typeof cmd === 'string' && HOOK_MARK_RE.test(cmd);
}

export function backupFile(file) {
  if (!fs.existsSync(file)) return null;
  const dir = ensureDir(fpPaths().backups);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dest = path.join(dir, `${path.basename(path.dirname(file))}-${path.basename(file)}.${stamp}.bak`);
  fs.copyFileSync(file, dest);
  return dest;
}

export function readConfigJSON(file) {
  const value = readJSON(file, {});
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${file} is not a JSON object; refusing to edit it`);
  }
  return value;
}

export function writeConfigJSON(file, value) {
  ensureDir(path.dirname(file));
  writeJSONAtomic(file, value);
}

/** Where `node` resolves on PATH, or null. */
export function whichNode() {
  try {
    if (process.platform === 'win32') {
      const out = execFileSync('where.exe', ['node'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
      return out.split(/\r?\n/).map((s) => s.trim()).find((s) => /node(\.exe)?$/i.test(s)) || null;
    }
    const out = execFileSync('sh', ['-c', 'command -v node'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return out.trim() || null;
  } catch {
    return null;
  }
}

export function which(cmd) {
  try {
    if (process.platform === 'win32') {
      const out = execFileSync('where.exe', [cmd], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
      return out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0] || null;
    }
    const out = execFileSync('sh', ['-c', `command -v ${cmd}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return out.trim() || null;
  } catch {
    return null;
  }
}

/**
 * Build the hook command line. `node "<script>" hook <adapter>` works unchanged in sh, bash,
 * Git Bash, PowerShell and cmd, so we use it whenever `node` on PATH is the same Node we run on.
 * Otherwise we fall back to an absolute node path written for the shell the agent uses.
 * @param {string} adapterId
 * @param {{ shell?: 'posix'|'powershell'|'cmd', script?: string, nodePath?: string }} opts
 */
export function hookCommand(adapterId, opts = {}) {
  const script = toPortablePath(opts.script || defaultScriptPath());
  const nodeOnPath = opts.nodeOnPath !== undefined ? opts.nodeOnPath : whichNode();
  const nodePath = opts.nodePath || process.execPath;
  const sameNode = nodeOnPath && path.resolve(nodeOnPath).toLowerCase() === path.resolve(nodePath).toLowerCase();
  if (sameNode || (nodeOnPath && opts.allowAnyNode)) return `node "${script}" hook ${adapterId}`;
  const exe = toPortablePath(nodePath);
  if (opts.shell === 'powershell') return `& "${exe}" "${script}" hook ${adapterId}`;
  return `"${exe}" "${script}" hook ${adapterId}`;
}

export function defaultScriptPath() {
  if (process.env.FUCKPILOT_HOOK_SCRIPT) return process.env.FUCKPILOT_HOOK_SCRIPT;
  return path.join(fpPaths().app, 'bin', 'fuckpilot.mjs');
}

/**
 * Claude Code and Codex share the same hooks layout:
 *   hooks: { Event: [ { matcher?, hooks: [ { type, command, timeout, ... } ] } ] }
 * Remove our old entries, keep everyone else's, then append ours.
 *
 * `preserve`: when our entry for an event already runs the same command, leave it exactly as it is and
 * where it is. Codex trusts hooks by the hash of their definition and their position, so rewriting an
 * unchanged hook on every update would make the user approve it again; with this it stays approved.
 */
export function upsertMatcherHooks(hooks, specs, { preserve = false, preserveValid = null } = {}) {
  const out = { ...(hooks || {}) };
  const keep = new Map();
  if (preserve) {
    for (const [event, spec] of Object.entries(specs || {})) {
      const groups = Array.isArray(out[event]) ? out[event] : [];
      const same = (h) => isOurCommand(h?.command) && h.command === spec.command && (spec.commandWindows === undefined || h.commandWindows === spec.commandWindows);
      const valid = (h) => same(h) || (typeof preserveValid === 'function' && isOurCommand(h?.command) && !!preserveValid(h, spec, event));
      const idx = groups.findIndex((g) => Array.isArray(g?.hooks) && g.hooks.some(valid));
      if (idx >= 0) keep.set(event, idx);
    }
  }
  for (const [event, groups] of Object.entries(out)) {
    if (!Array.isArray(groups)) continue;
    out[event] = groups
      .map((g, i) => (keep.get(event) === i ? g : g && Array.isArray(g.hooks) ? { ...g, hooks: g.hooks.filter((h) => !isOurCommand(h?.command) && !isOurCommand(h?.commandWindows)) } : g))
      .filter((g) => !(g && Array.isArray(g.hooks) && g.hooks.length === 0));
    if (out[event].length === 0) delete out[event];
  }
  for (const [event, spec] of Object.entries(specs || {})) {
    if (keep.has(event)) continue;
    const { matcher, ...handler } = spec;
    const group = { ...(matcher !== undefined ? { matcher } : {}), hooks: [{ type: 'command', ...handler }] };
    out[event] = [...(out[event] || []), group];
  }
  return out;
}

export function removeMatcherHooks(hooks) {
  return upsertMatcherHooks(hooks, {});
}

export function hasMatcherHooks(hooks, event = 'Stop') {
  const groups = hooks?.[event];
  return Array.isArray(groups) && groups.some((g) => Array.isArray(g?.hooks) && g.hooks.some((h) => isOurCommand(h?.command)));
}

const nodeVersionCache = new Map();

function normalizeCommandPath(p) {
  const s = String(p).replace(/\\/g, '/');
  return process.platform === 'win32' ? s.toLowerCase() : s;
}

export function isValidNodeCommand(cmd, expectedScript) {
  try {
    if (typeof cmd !== 'string' || !expectedScript) return false;
    const trimmed = cmd.trim();
    let exe = null;
    let scriptRef = null;
    let m = /^node\s+(?:"([^"]+)"|(\S+))/i.exec(trimmed);
    if (m) {
      exe = whichNode();
      scriptRef = m[1] || m[2];
    } else if ((m = /^(?:&\s+)?"([^"]+)"\s+(?:"([^"]+)"|(\S+))/.exec(trimmed))) {
      exe = m[1];
      scriptRef = m[2] || m[3];
    }
    if (!exe || !scriptRef) return false;
    if (normalizeCommandPath(scriptRef) !== normalizeCommandPath(expectedScript)) return false;
    if (nodeVersionCache.has(exe)) return nodeVersionCache.get(exe);
    let ok = false;
    try {
      if (fs.existsSync(exe)) {
        const out = execFileSync(exe, ['-p', 'process.versions.node.split(".")[0]'], {
          encoding: 'utf8',
          timeout: 3000,
          windowsHide: true,
        });
        ok = Number.parseInt(String(out).trim(), 10) >= 20;
      }
    } catch {
      ok = false;
    }
    nodeVersionCache.set(exe, ok);
    return ok;
  } catch {
    return false;
  }
}

/** Read all of stdin (hook input). Resolves '' if nothing arrives. */
export function readStdin(timeoutMs = 4000) {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) return resolve('');
    let data = '';
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(data); } };
    const t = setTimeout(finish, timeoutMs);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => {
      data += c;
      // some hosts keep stdin open after writing the payload; stop as soon as it parses
      if (data.trimEnd().endsWith('}')) {
        try { JSON.parse(data); clearTimeout(t); finish(); } catch {}
      }
    });
    process.stdin.on('end', () => { clearTimeout(t); finish(); });
    process.stdin.on('error', () => { clearTimeout(t); finish(); });
  });
}
