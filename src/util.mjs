import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function readJSON(file, fallback = null) {
  try {
    const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    if (!text.trim()) return fallback;
    return JSON.parse(text);
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
}

export function readJSONRecoverable(file, fallback = null) {
  try {
    const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    if (!text.trim()) return fallback;
    return JSON.parse(text);
  } catch (err) {
    if (err?.code === 'ENOENT') return fallback;
    if (err instanceof SyntaxError || err?.name === 'SyntaxError') {
      try {
        fs.copyFileSync(file, `${file}.corrupt.${Date.now()}`);
      } catch {}
      return fallback;
    }
    throw err;
  }
}

/** Write a file so readers never see half of it: write a temp file, then rename over the target. */
export function writeFileAtomic(file, content, mode) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, content, mode ? { mode } : undefined);
  for (let i = 0; ; i++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (err) {
      // Windows refuses to rename over a file another process has open; retry briefly.
      if (i >= 20 || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code)) {
        try { fs.unlinkSync(tmp); } catch {}
        throw err;
      }
      sleepSync(25);
    }
  }
}

export function writeJSONAtomic(file, value, mode) {
  writeFileAtomic(file, JSON.stringify(value, null, 2) + '\n', mode);
}

export function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function sha1(text) {
  return crypto.createHash('sha1').update(String(text)).digest('hex');
}

/** Fingerprint of a file's content, '' when there is no such file. */
export function fileDigest(file) {
  try { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); } catch { return ''; }
}

/** Stable session key shared by hooks, daemon, and engine without importing the engine in hot paths. */
export function sessionKeyOf(adapter, sessionId) {
  return `${adapter}:${sessionId || 'default'}`;
}

export function newId(prefix = 'r') {
  return `${prefix}_${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
}

/** Cut text to at most `max` characters, keeping the head and the tail. */
export function clip(text, max) {
  const s = String(text ?? '');
  if (s.length <= max) return s;
  if (max < 40) return s.slice(0, max);
  const head = Math.ceil(max * 0.65);
  const tail = max - head - 20;
  return `${s.slice(0, head)}\n…[省略 ${s.length - head - tail} 字]…\n${s.slice(s.length - tail)}`;
}

export function oneLine(text, max = 200) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

export function localDate(ts = Date.now()) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function appendLog(file, message) {
  try {
    ensureDir(path.dirname(file));
    const line = `[${new Date().toISOString()}] ${message}\n`;
    // keep the log from growing without bound
    try {
      const st = fs.statSync(file);
      if (st.size > 2 * 1024 * 1024) fs.renameSync(file, file + '.old');
    } catch {}
    fs.appendFileSync(file, line);
  } catch {
    // logging must never break a hook
  }
}

export function isPidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

/** Forward-slash path that works inside cmd, PowerShell and bash hook commands on Windows. */
export function toPortablePath(p) {
  return process.platform === 'win32' ? p.replace(/\\/g, '/') : p;
}

export function deepMerge(base, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return patch === undefined ? base : patch;
  const out = { ...(base && typeof base === 'object' && !Array.isArray(base) ? base : {}) };
  for (const [k, v] of Object.entries(patch)) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) ? deepMerge(out[k], v) : v;
  }
  return out;
}
