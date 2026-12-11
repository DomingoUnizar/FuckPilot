// Durable state. Hooks from several agents can run at once, so every read-modify-write of
// state.json happens under a lock file. Verdicts go to an append-only JSONL log.
import fs from 'node:fs';
import path from 'node:path';
import { fpPaths } from './paths.mjs';
import { ensureDir, readJSONRecoverable, writeFileAtomic, writeJSONAtomic, sleepSync, localDate, isPidAlive } from './util.mjs';
import { ADAPTER_NAMES } from './catalog.mjs';
import { FEEDBACK_MAX_AGE_MS } from './adapter-protocol.mjs';

const LOCK_STALE_MS = 20000;
const LOCK_DEAD_PID_MIN_AGE_MS = 100;

export function withLock(fn) {
  const p = fpPaths();
  ensureDir(p.data);
  const deadline = Date.now() + 8000;
  let fd = null;
  while (fd === null) {
    try {
      fd = fs.openSync(p.lock, 'wx');
      fs.writeSync(fd, String(process.pid));
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      try {
        const st = fs.statSync(p.lock);
        const age = Date.now() - st.mtimeMs;
        if (age >= LOCK_STALE_MS) {
          fs.unlinkSync(p.lock);
        } else if (age >= LOCK_DEAD_PID_MIN_AGE_MS) {
          const pid = Number.parseInt(fs.readFileSync(p.lock, 'utf8').trim(), 10);
          if (Number.isInteger(pid) && pid > 0 && pid !== process.pid && !isPidAlive(pid)) {
            const st2 = fs.statSync(p.lock);
            if (st2.ino === st.ino && st2.mtimeMs === st.mtimeMs) {
              fs.unlinkSync(p.lock);
            }
          }
        }
      } catch {}
      if (Date.now() > deadline) throw new Error('state lock timeout');
      sleepSync(20);
    }
  }
  try {
    return fn();
  } finally {
    try { fs.closeSync(fd); } catch {}
    try { fs.unlinkSync(p.lock); } catch {}
  }
}

const MAX_PINNED_MOMENTS = 100;

function normalizePinnedMoments(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const id = typeof raw === 'string' ? raw.trim() : String(raw || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out.length > MAX_PINNED_MOMENTS ? out.slice(-MAX_PINNED_MOMENTS) : out;
}

export function emptyState() {
  return { version: 1, sessions: {}, dedupe: [], daily: {}, queue: {}, counters: {}, pinnedMoments: [] };
}

export function readState() {
  const s = readJSONRecoverable(fpPaths().state, null);
  if (!s || typeof s !== 'object' || Array.isArray(s)) return emptyState();
  const merged = { ...emptyState(), ...s };
  merged.pinnedMoments = normalizePinnedMoments(merged.pinnedMoments);
  return merged;
}

export function writeState(state) {
  // keep the state file small
  if (state.dedupe.length > 800) state.dedupe = state.dedupe.slice(-800);
  state.pinnedMoments = normalizePinnedMoments(state.pinnedMoments);
  const cutoff = Date.now() - 14 * 86400e3;
  for (const [k, s] of Object.entries(state.sessions)) {
    if (!s.lastSeen) s.lastSeen = Date.now();
    else if (!s.protocolStopped && s.lastSeen < cutoff) delete state.sessions[k];
  }
  for (const [key, queue] of Object.entries(state.queue)) {
    const fresh = queue.filter((item) => Date.now() - item.createdAt < FEEDBACK_MAX_AGE_MS);
    if (fresh.length) state.queue[key] = fresh;
    else delete state.queue[key];
  }
  const days = Object.keys(state.daily).sort();
  while (days.length > 60) delete state.daily[days.shift()];
  writeJSONAtomic(fpPaths().state, state);
}

export function updateState(mutator) {
  return withLock(() => {
    const state = readState();
    const result = mutator(state);
    writeState(state);
    return result;
  });
}

export function setMomentPinned(recordId, pinned = true) {
  const id = String(recordId || '').trim();
  if (!id) throw new Error('recordId is required');
  const nextPinned = Boolean(pinned);
  return updateState((state) => {
    const current = normalizePinnedMoments(state.pinnedMoments).filter((item) => item !== id);
    if (nextPinned) current.push(id);
    state.pinnedMoments = current.length > MAX_PINNED_MOMENTS ? current.slice(-MAX_PINNED_MOMENTS) : current;
    return { recordId: id, pinned: nextPinned, pinnedMoments: state.pinnedMoments };
  });
}

export function todayBucket(state, ts = Date.now()) {
  const day = localDate(ts);
  if (!state.daily[day]) state.daily[day] = { calls: 0, inputTokens: 0, outputTokens: 0, costUSD: 0, roasts: 0, passes: 0 };
  return state.daily[day];
}

// --- verdict log -------------------------------------------------------------

const DEFAULT_COMPACT_MAX_BYTES = 5 * 1024 * 1024;
const DEFAULT_COMPACT_KEEP_COUNT = 3000;

let recordsCache = null;
let recordsRev = 0;

export function getRecordsRevision() {
  return recordsRev;
}

export function invalidateRecordsCache() {
  recordsCache = null;
  recordsRev++;
}

function compactRecordsUnlocked({ maxBytes = DEFAULT_COMPACT_MAX_BYTES, keepCount = DEFAULT_COMPACT_KEEP_COUNT } = {}) {
  const p = fpPaths();
  let st;
  try {
    st = fs.statSync(p.records);
  } catch (err) {
    if (err.code === 'ENOENT') return { compacted: false, kept: 0, archived: 0 };
    throw err;
  }

  const text = fs.readFileSync(p.records, 'utf8');
  const records = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      records.push(JSON.parse(line));
    } catch {}
  }

  const safeKeepCount = Math.max(0, Math.floor(Number(keepCount) || 0));
  if (st.size <= maxBytes && records.length <= safeKeepCount) {
    return { compacted: false, kept: records.length, archived: 0 };
  }

  let targetKeep = safeKeepCount;
  if (records.length <= targetKeep && st.size > maxBytes) {
    targetKeep = records.length > 1 ? Math.floor(records.length / 2) : records.length;
  }

  const kept = targetKeep > 0 ? records.slice(-targetKeep) : [];
  const overflow = targetKeep > 0 ? records.slice(0, Math.max(0, records.length - targetKeep)) : records;
  if (overflow.length === 0) {
    return { compacted: false, kept: records.length, archived: 0 };
  }

  const archiveDir = ensureDir(path.join(p.data, 'archive'));
  const byMonth = new Map();
  for (const r of overflow) {
    const ym = localDate(Number(r?.ts) || Date.now()).slice(0, 7);
    if (!byMonth.has(ym)) byMonth.set(ym, []);
    byMonth.get(ym).push(r);
  }

  const archiveFiles = [];
  for (const [ym, group] of byMonth.entries()) {
    const archiveFile = path.join(archiveDir, `roasts.${ym}.jsonl`);
    fs.appendFileSync(archiveFile, group.map((r) => JSON.stringify(r)).join('\n') + '\n');
    archiveFiles.push(archiveFile);
  }

  const nextContent = kept.length ? kept.map((r) => JSON.stringify(r)).join('\n') + '\n' : '';
  writeFileAtomic(p.records, nextContent);
  invalidateRecordsCache();

  return {
    compacted: true,
    kept: kept.length,
    archived: overflow.length,
    archiveFiles,
  };
}

export function compactRecords(opts = {}) {
  return withLock(() => compactRecordsUnlocked(opts));
}

export function appendRecord(record) {
  const p = fpPaths();
  ensureDir(p.data);
  withLock(() => {
    fs.appendFileSync(p.records, JSON.stringify(record) + '\n');
    invalidateRecordsCache();
    try {
      const st = fs.statSync(p.records);
      if (st.size > DEFAULT_COMPACT_MAX_BYTES) {
        compactRecordsUnlocked({ maxBytes: DEFAULT_COMPACT_MAX_BYTES, keepCount: DEFAULT_COMPACT_KEEP_COUNT });
      }
    } catch {}
  });
}

export function readRecords({ limit = 0, filter } = {}) {
  const p = fpPaths();
  let st;
  try {
    st = fs.statSync(p.records);
  } catch (err) {
    if (err.code === 'ENOENT') {
      if (recordsCache) {
        recordsCache = null;
        recordsRev++;
      }
      return [];
    }
    throw err;
  }

  let all;
  if (
    recordsCache &&
    recordsCache.path === p.records &&
    recordsCache.mtimeMs === st.mtimeMs &&
    recordsCache.size === st.size
  ) {
    all = recordsCache.records;
  } else {
    let text;
    try {
      text = fs.readFileSync(p.records, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') {
        if (recordsCache) {
          recordsCache = null;
          recordsRev++;
        }
        return [];
      }
      throw err;
    }
    const parsed = [];
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        parsed.push(JSON.parse(line));
      } catch {}
    }
    recordsCache = { path: p.records, mtimeMs: st.mtimeMs, size: st.size, records: parsed };
    recordsRev++;
    all = parsed;
  }

  const out = filter ? all.filter(filter) : all;
  if (limit > 0) return out.slice(-limit);
  return filter ? out : out.slice();
}

export function updateRecord(id, patch) {
  // rewrite in place (records file stays modest; delivery status updates are rare)
  return withLock(() => {
    const p = fpPaths();
    let text;
    try { text = fs.readFileSync(p.records, 'utf8'); } catch { return false; }
    let found = false;
    const lines = text.split('\n').map((line) => {
      if (!line.trim()) return line;
      try {
        const r = JSON.parse(line);
        if (r.id === id) { found = true; return JSON.stringify({ ...r, ...patch }); }
      } catch {}
      return line;
    });
    if (found) {
      writeFileAtomic(p.records, lines.join('\n'));
      invalidateRecordsCache();
    }
    return found;
  });
}

// --- statistics -------------------------------------------------------------

// Typing speeds used to turn "characters the user did not have to type" into minutes.
const CJK_CHARS_PER_MIN = 60;
const LATIN_CHARS_PER_MIN = 200;

export function typingMinutes(text) {
  const s = String(text || '');
  const cjk = (s.match(/[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/g) || []).length;
  const other = s.length - cjk;
  return cjk / CJK_CHARS_PER_MIN + other / LATIN_CHARS_PER_MIN;
}

export function agentKey(r) {
  return `${r.agentName || r.adapter}${r.model ? ' · ' + r.model : ''}`;
}

export function computeStats(records, now = Date.now()) {
  const today = localDate(now);
  const real = records.filter((r) => r.source !== 'preview');
  const roasts = real.filter((r) => r.verdict === 'roast');
  const delivered = roasts.filter((r) => r.delivered !== false);
  const judged = real.filter((r) => r.verdict === 'roast' || r.verdict === 'pass');
  const todays = (arr) => arr.filter((r) => localDate(r.ts) === today);

  const chars = delivered.reduce((n, r) => n + (r.message || r.roast || '').length, 0);
  const minutes = delivered.reduce((n, r) => n + typingMinutes(r.message || r.roast || ''), 0);

  const crimeCounts = {};
  for (const r of roasts) for (const c of r.crimes || []) crimeCounts[c] = (crimeCounts[c] || 0) + 1;

  const board = new Map();
  for (const r of judged) {
    const key = agentKey(r);
    if (!board.has(key)) {
      board.set(key, { agent: key, adapter: r.adapter, agentName: r.agentName, model: r.model || '', roasts: 0, passes: 0, severity: 0, crimes: {}, lastCrimeAt: 0, worst: null });
    }
    const b = board.get(key);
    if (r.verdict === 'roast') {
      b.roasts++;
      b.severity += r.severity || 0;
      b.lastCrimeAt = Math.max(b.lastCrimeAt, r.ts);
      for (const c of r.crimes || []) b.crimes[c] = (b.crimes[c] || 0) + 1;
      if (!b.worst || (r.severity || 0) >= (b.worst.severity || 0)) b.worst = { roast: r.roast, severity: r.severity, ts: r.ts, crimes: r.crimes };
    } else {
      b.passes++;
    }
  }
  const leaderboard = [...board.values()]
    .map((b) => ({
      ...b,
      topCrime: Object.entries(b.crimes).sort((a, c) => c[1] - a[1])[0]?.[0] || null,
      dumbRate: b.roasts + b.passes ? b.roasts / (b.roasts + b.passes) : 0,
    }))
    .sort((a, b) => b.severity - a.severity || b.roasts - a.roasts);

  const best = [...roasts].sort((a, b) => (b.severity || 0) - (a.severity || 0) || b.ts - a.ts)[0] || null;

  return {
    totals: {
      judged: judged.length,
      roasts: roasts.length,
      delivered: delivered.length,
      passes: judged.length - roasts.length,
      charsSaved: chars,
      minutesSaved: Math.round(minutes * 10) / 10,
      chases: roasts.filter((r) => r.chase > 0).length,
    },
    today: {
      judged: todays(judged).length,
      roasts: todays(roasts).length,
      delivered: todays(delivered).length,
      charsSaved: todays(delivered).reduce((n, r) => n + (r.message || r.roast || '').length, 0),
      // 愤怒指数: how much of today's agent work deserved a roast, weighted by how bad it was
      angerIndex: todays(judged).length
        ? Math.round((todays(roasts).reduce((n, r) => n + (r.severity || 0), 0) / (5 * todays(judged).length)) * 100)
        : null,
    },
    crimeCounts,
    leaderboard,
    best: best && { id: best.id, roast: best.roast, agent: agentKey(best), severity: best.severity, crimes: best.crimes, ts: best.ts },
  };
}

export function computeDailyReport(records, { date = localDate(), now = Date.now() } = {}) {
  const real = (records || []).filter((r) => r && r.source !== 'preview');
  const dateSet = new Set([localDate(now)]);
  for (const r of real) {
    if (r.ts) dateSet.add(localDate(r.ts));
  }
  const availableDates = [...dateSet].sort((a, b) => b.localeCompare(a)).slice(0, 30);

  const day = real.filter((r) => r.ts && localDate(r.ts) === date);
  const judged = day.filter((r) => r.verdict === 'roast' || r.verdict === 'pass');
  const roasts = judged.filter((r) => r.verdict === 'roast');
  const delivered = roasts.filter((r) => r.delivered !== false);
  const passes = judged.length - roasts.length;

  const charsSaved = delivered.reduce((n, r) => n + (r.message || r.roast || '').length, 0);
  const minutesSaved = Math.round(delivered.reduce((n, r) => n + typingMinutes(r.message || r.roast || ''), 0) * 10) / 10;

  const byAgent = new Map();
  for (const r of judged) {
    const name = r.agentName || ADAPTER_NAMES[r.adapter] || r.adapter || 'Unknown';
    if (!byAgent.has(name)) {
      byAgent.set(name, { name, adapter: r.adapter || '', roasts: 0, passes: 0, severity: 0, charsSaved: 0, crimes: {} });
    }
    const a = byAgent.get(name);
    if (r.verdict === 'roast') {
      a.roasts++;
      a.severity += r.severity || 0;
      if (r.delivered !== false) a.charsSaved += (r.message || r.roast || '').length;
      for (const c of r.crimes || []) a.crimes[c] = (a.crimes[c] || 0) + 1;
    } else {
      a.passes++;
    }
  }

  const totalRoasts = roasts.length;
  const agents = [...byAgent.values()]
    .map((a) => ({
      name: a.name,
      adapter: a.adapter,
      roasts: a.roasts,
      passes: a.passes,
      severity: a.severity,
      charsSaved: a.charsSaved,
      topCrime: Object.entries(a.crimes).sort((x, y) => y[1] - x[1])[0]?.[0] || null,
      pct: totalRoasts > 0 ? Math.round((a.roasts / totalRoasts) * 100) : 0,
    }))
    .sort((a, b) => b.roasts - a.roasts || b.severity - a.severity);

  const best = [...roasts].sort((a, b) => (b.severity || 0) - (a.severity || 0) || b.ts - a.ts)[0] || null;

  return {
    date,
    roasts: roasts.length,
    delivered: delivered.length,
    passes,
    judged: judged.length,
    charsSaved,
    minutesSaved,
    agents,
    bestRoast: best && {
      id: best.id,
      roast: best.roast,
      agent: best.agentName || ADAPTER_NAMES[best.adapter] || best.adapter || 'Unknown',
      severity: best.severity,
      crimes: best.crimes || [],
      ts: best.ts,
    },
    availableDates,
  };
}
