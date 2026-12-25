// Helpers shared by the hook-based adapters: safe edits of agent config files, with backups.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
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

function insideTemp(file) {
  // the folder itself may be a link or an 8.3 short name, so compare resolved paths of what exists
  const real = (p) => {
    let head = path.resolve(p);
    const tail = [];
    while (!fs.existsSync(head) && path.dirname(head) !== head) { tail.unshift(path.basename(head)); head = path.dirname(head); }
    try { head = fs.realpathSync.native(head); } catch {}
    return path.join(head, ...tail);
  };
  const rel = path.relative(real(os.tmpdir()), real(file));
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * A hook outlives the program it calls. When that program runs from the system temp folder (a test run, an
 * unpacked build), the folder is cleaned one day and every agent keeps calling a file that is gone: it looks
 * connected and nobody watches it. So an agent's real config is never pointed at a script in temp. A config
 * that lives in temp as well belongs to the same throwaway setup and is fine.
 */
export function assertLastingTarget(configFile, script) {
  if (!script || !insideTemp(script) || insideTemp(configFile)) return;
  throw Object.assign(new Error(`Not connecting ${configFile}: this copy of FuckPilot runs from the temp folder (${script}) and will disappear. Install FuckPilot first.`), { code: 'temporary_install' });
}

export function writeConfigJSON(file, value) {
  ensureDir(path.dirname(file));
  writeJSONAtomic(file, value);
}

// A health check asks for Node once per hook command, and Windows can take half a second to answer.
let knownNode;

/** Where `node` resolves on PATH, or null. Remembered for five seconds. */
export function whichNode() {
  const key = hostPathKey();
  if (knownNode?.key !== key || knownNode.until <= Date.now()) knownNode = { key, file: findNode(), until: Date.now() + 5000 };
  return knownNode.file;
}

function findNode() {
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

// The agents' programs. Windows takes about 200 ms to find one, and seconds when it is busy, and the list of agents on the
// dashboard asks for all of them. So only the first search for a program is waited for: after five seconds the known
// answer still counts, and one search for all of them runs in the background. where.exe's PATH/PATHEXT order decides.
const windowsHosts = ['claude', 'codex', 'cursor', 'gemini', 'orca'];
let hostPaths;
let lookupPending;

export function resetHostPaths() {
  hostPaths = undefined;
  lookupPending = undefined;
}

function hostPathKey() {
  return JSON.stringify([process.cwd(), process.env.PATH, process.env.PATHEXT]);
}

function rememberHostPaths(key, names, lines) {
  if (hostPaths?.key !== key) hostPaths = { key, files: new Map() };
  const files = lines.split(/\r?\n/).map((s) => s.trim());
  for (const name of names) hostPaths.files.set(name, files.find((f) => path.win32.parse(f).name.toLowerCase() === name) || null);
  hostPaths.until = Date.now() + 5000;
}

/** Find all of them without holding anything up, unless that was done just now. A search failure never prevents anything. */
export function prefetchHostPaths() {
  if (process.platform !== 'win32') return;
  const key = hostPathKey();
  if (hostPaths?.key === key && hostPaths.until > Date.now() && windowsHosts.every((name) => hostPaths.files.has(name))) return;
  if (lookupPending?.key === key) return lookupPending.promise;
  const lookup = { key };
  lookupPending = lookup;
  lookup.promise = new Promise(resolve => {
    const found = (error, output) => {
      // Manual rescans invalidate in-flight results as well as cached entries.
      if (lookupPending === lookup) {
        if (!error || error.code === 1) rememberHostPaths(key, windowsHosts, output || '');
        lookupPending = undefined;
      }
      resolve();
    };
    // a refusal by Windows or by security software is thrown at once
    try { execFile('where.exe', windowsHosts, { encoding: 'utf8', windowsHide: true }, found); } catch (error) { found(error); }
  });
  return lookup.promise;
}

function searchWindows(cmd) {
  try {
    return execFileSync('where.exe', [cmd], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  } catch (error) {
    if (error.status === 1) return ''; // not found
    throw error;
  }
}

function windowsHostPath(cmd) {
  const key = hostPathKey();
  if (hostPaths?.key !== key || !hostPaths.files.has(cmd)) rememberHostPaths(key, [cmd], searchWindows(cmd));
  else if (hostPaths.until <= Date.now()) void prefetchHostPaths();
  return hostPaths.files.get(cmd);
}

export function which(cmd) {
  try {
    if (process.platform === 'win32') {
      if (windowsHosts.includes(cmd)) return windowsHostPath(cmd);
      return searchWindows(cmd).split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0] || null;
    }
    const out = execFileSync('sh', ['-c', `command -v ${cmd}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return out.trim() || null;
  } catch {
    return null;
  }
}

function isWindowsPath(p) {
  return /^[A-Za-z]:(?:[\\/]|$)/.test(p) || /^\\\\/.test(p);
}

export function normalizeCommandPath(p) {
  const raw = String(p || '').trim();
  if (!raw) return '';
  const win = process.platform === 'win32' || isWindowsPath(raw);
  const slash = raw.replace(/\\/g, '/');
  const isUnc = slash.startsWith('//');
  const norm = isUnc ? `//${path.posix.normalize(slash.slice(2))}` : path.posix.normalize(slash);
  return win ? norm.toLowerCase() : norm;
}

function portableCommandPath(p, shell) {
  const s = String(p || '');
  if (process.platform === 'win32' || shell === 'powershell' || shell === 'cmd' || isWindowsPath(s)) {
    return s.replace(/\\/g, '/');
  }
  return toPortablePath(s);
}

function assertSafeQuotedArg(value, label) {
  const s = String(value || '');
  if (!s || /["\r\n\0]/.test(s)) {
    throw new Error(`Unsafe characters in ${label}`);
  }
  return s;
}

function formatQuotedArg(value, shell) {
  const safe = assertSafeQuotedArg(value, 'hook command path');
  if (shell === 'powershell') {
    return `"${safe.replace(/([`$])/g, '`$1')}"`;
  }
  return `"${safe}"`;
}

function sameExecutablePath(a, b) {
  if (!a || !b) return false;
  if (isWindowsPath(a) || isWindowsPath(b)) {
    return normalizeCommandPath(a) === normalizeCommandPath(b);
  }
  return normalizeCommandPath(path.resolve(a)) === normalizeCommandPath(path.resolve(b));
}

/**
 * Build the hook command line. `node "<script>" hook <adapter>` works unchanged in sh, bash,
 * Git Bash, PowerShell and cmd, so we use it whenever `node` on PATH is the same Node we run on.
 * Otherwise we fall back to an absolute node path written for the shell the agent uses.
 * @param {string} adapterId
 * @param {{ shell?: 'posix'|'powershell'|'cmd', script?: string, nodePath?: string }} opts
 */
export function hookCommand(adapterId, opts = {}) {
  const script = portableCommandPath(opts.script || defaultScriptPath(), opts.shell);
  const nodeOnPath = opts.nodeOnPath !== undefined ? opts.nodeOnPath : whichNode();
  const nodePath = opts.nodePath || process.execPath;
  const sameNode = sameExecutablePath(nodeOnPath, nodePath);
  const quotedScript = formatQuotedArg(script, opts.shell);
  if (sameNode || (nodeOnPath && opts.allowAnyNode)) return `node ${quotedScript} hook ${adapterId}`;
  const exe = portableCommandPath(nodePath, opts.shell);
  const quotedExe = formatQuotedArg(exe, opts.shell);
  if (opts.shell === 'powershell') return `& ${quotedExe} ${quotedScript} hook ${adapterId}`;
  return `${quotedExe} ${quotedScript} hook ${adapterId}`;
}

export function defaultScriptPath() {
  if (process.env.FUCKPILOT_HOOK_SCRIPT) return process.env.FUCKPILOT_HOOK_SCRIPT;
  return path.join(fpPaths().app, 'bin', 'fuckpilot.mjs');
}

/** Config entry for `fuckpilot mcp --agent <id>` used by JSON-based MCP clients. */
export function mcpServerEntry(adapterId, opts = {}) {
  const script = portableCommandPath(opts.script || defaultScriptPath()).replace(/\\/g, '/');
  const nodeOnPath = opts.nodeOnPath !== undefined ? opts.nodeOnPath : whichNode();
  const nodePath = opts.nodePath || process.execPath;
  const sameNode = sameExecutablePath(nodeOnPath, nodePath);
  const command = sameNode || (nodeOnPath && opts.allowAnyNode) ? 'node' : nodePath.replace(/\\/g, '/');
  return { type: 'stdio', command, args: [script, 'mcp', '--agent', adapterId], env: {} };
}

/** Add/update mcpServers.fuckpilot in a JSON config without touching other servers. */
export function upsertJsonMcpServer(file, key, entry) {
  const doc = fs.existsSync(file) ? readConfigJSON(file) : {};
  const current = doc.mcpServers && typeof doc.mcpServers === 'object' && !Array.isArray(doc.mcpServers) ? doc.mcpServers : {};
  if (JSON.stringify(current[key]) === JSON.stringify(entry)) return { file, changed: false };
  const backup = backupFile(file);
  doc.mcpServers = { ...current, [key]: entry };
  writeConfigJSON(file, doc);
  return { file, backup, changed: true };
}

export function removeJsonMcpServer(file, key) {
  if (!fs.existsSync(file)) return { file, changed: false };
  const doc = readConfigJSON(file);
  if (!doc.mcpServers || typeof doc.mcpServers !== 'object' || !Object.hasOwn(doc.mcpServers, key)) return { file, changed: false };
  const backup = backupFile(file);
  delete doc.mcpServers[key];
  if (Object.keys(doc.mcpServers).length === 0) delete doc.mcpServers;
  if (Object.keys(doc).length === 0) fs.unlinkSync(file);
  else writeConfigJSON(file, doc);
  return { file, backup, changed: true };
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
const UNQUOTED_UNSAFE_RE = /[;|&<>`$\r\n\0]/;

function tokenizeCommand(cmd) {
  if (typeof cmd !== 'string' || /[\r\n\0]/.test(cmd)) return null;
  let s = cmd.trim();
  if (!s) return null;
  let hasCallOp = false;
  if (s.startsWith('&')) {
    hasCallOp = true;
    s = s.slice(1).trimStart();
  }
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (i >= s.length) break;
    const ch = s[i];
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      const start = i;
      while (i < s.length && s[i] !== quote) i++;
      if (i >= s.length) return null;
      let val = s.slice(start, i);
      if (hasCallOp && quote === '"') val = val.replace(/`([`$])/g, '$1');
      i++;
      if (i < s.length && !/\s/.test(s[i])) return null;
      tokens.push({ value: val, quoted: quote });
    } else {
      const start = i;
      while (i < s.length && !/\s/.test(s[i])) i++;
      const val = s.slice(start, i);
      if (val.includes('"') || val.includes("'") || UNQUOTED_UNSAFE_RE.test(val)) return null;
      tokens.push({ value: val, quoted: null });
    }
  }
  return { hasCallOp, tokens };
}

function probeNodeMajorVersion(exe) {
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(exe)) {
    if (/[%"&|<>^;\r\n\0]/.test(exe)) return false;
    const inner = `"${exe}" -p "process.versions.node.split(String.fromCharCode(46))[0]"`;
    const out = execFileSync('cmd.exe', ['/d', '/s', '/c', `"${inner}"`], {
      encoding: 'utf8',
      timeout: 3000,
      windowsHide: true,
      windowsVerbatimArguments: true,
    });
    return Number.parseInt(String(out || '').trim(), 10) >= 20;
  }
  const out = execFileSync(exe, ['-p', 'process.versions.node.split(".")[0]'], {
    encoding: 'utf8',
    timeout: 3000,
    windowsHide: true,
  });
  return Number.parseInt(String(out || '').trim(), 10) >= 20;
}

export function isValidNodeCommand(cmd, expectedScript, opts = {}) {
  try {
    if (typeof cmd !== 'string' || !expectedScript) return false;
    const parsed = tokenizeCommand(cmd);
    if (!parsed || parsed.tokens.length < 2) return false;
    const exeToken = parsed.tokens[0].value;
    const scriptRef = parsed.tokens[1].value;
    if (!exeToken || !scriptRef) return false;
    if (normalizeCommandPath(scriptRef) !== normalizeCommandPath(expectedScript)) return false;
    const resolveNodeOnPath = typeof opts.whichNode === 'function' ? opts.whichNode : whichNode;
    const exe = /^node(?:\.exe)?$/i.test(exeToken) ? resolveNodeOnPath() : exeToken;
    if (!exe || !fs.existsSync(exe)) return false;
    const cacheKey = normalizeCommandPath(exe);
    if (nodeVersionCache.has(cacheKey)) return nodeVersionCache.get(cacheKey);
    let ok = false;
    try {
      ok = probeNodeMajorVersion(exe);
    } catch (err) {
      // Right after sign-in or under full load any program can take this long to start. That is no verdict on the
      // command, and remembering it as one would keep every agent "broken" until FuckPilot is restarted.
      if (err.code === 'ETIMEDOUT') return true;
    }
    nodeVersionCache.set(cacheKey, ok);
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
