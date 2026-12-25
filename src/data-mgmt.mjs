// Local data footprint and history clearing for the dashboard.
// Everything here is local-only: it measures files under FUCKPILOT_HOME and can archive-and-clear
// the user's roast history on explicit confirmation. Config, API keys, the personal voice profile
// and earlier backups are never touched. Nothing in this module talks to a model.
import fs from 'node:fs';
import path from 'node:path';
import { fpPaths } from './paths.mjs';
import { ensureDir } from './util.mjs';
import { readState, writeState, invalidateRecordsCache, getRecordsRevision } from './store.mjs';

function pathSize(p) {
  let st;
  try { st = fs.statSync(p); } catch { return 0; }
  if (st.isFile()) return st.size;
  if (!st.isDirectory()) return 0;
  let total = 0;
  let entries = [];
  try { entries = fs.readdirSync(p, { withFileTypes: true }); } catch { return 0; }
  for (const e of entries) total += pathSize(path.join(p, e.name));
  return total;
}

function countLines(p) {
  try {
    return fs.readFileSync(p, 'utf8').split('\n').filter((l) => l.trim()).length;
  } catch { return 0; }
}

// Relative labels only; the dashboard shows the home folder next to them.
const ITEMS = [
  ['records', 'data/roasts.jsonl'],
  ['overrides', 'data/overrides.jsonl'],
  ['state', 'data/state.json'],
  ['lastSent', 'data/last-sent.txt'],
  ['archive', 'data/archive'],
  ['cursorResults', 'data/cursor-results'],
  ['logs', 'logs'],
  ['backups', 'backups'],
  ['voice', 'voice-profile.json'],
  ['config', 'config.json'],
];

export function dataSummary() {
  const p = fpPaths();
  const files = ITEMS.map(([id, rel]) => {
    const abs = path.join(p.home, rel);
    return { id, rel, bytes: pathSize(abs) };
  });
  const records = files.find((f) => f.id === 'records')?.bytes || 0;
  return {
    ok: true,
    home: p.home,
    totalBytes: pathSize(p.home),
    records: { count: countLines(p.records), bytes: records },
    overrides: { count: countLines(p.overrides) },
    files,
  };
}

function copyDir(src, dest) {
  ensureDir(dest);
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, e.name);
    const to = path.join(dest, e.name);
    if (e.isDirectory()) copyDir(from, to);
    else if (e.isFile()) fs.copyFileSync(from, to);
  }
}

/**
 * Archive then clear the local roast history. Requires `confirm === true`; anything else is a no-op.
 * Clears: roasts.jsonl, overrides.jsonl, meta-reviews.json, last-sent.txt, data/archive/, and the
 * state buckets that describe history (daily counters, dedupe, queue, pinned moments).
 * Keeps: config.json, secrets.json, voice-profile.json, personas/, workshop, logs, backups.
 * The cleared files are copied to backups/cleared-history-<timestamp>/ first, so this is reversible. What Cursor's hooks
 * reported (kept for a day to judge the running conversations) just goes: it is no history, and no copy should stay.
 */
export function clearHistory({ confirm } = {}) {
  if (confirm !== true) return { ok: false, code: 'confirm_required' };
  const p = fpPaths();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const relBackup = `backups/cleared-history-${stamp}`;
  const backupDir = ensureDir(path.join(p.home, relBackup));
  const cleared = [];
  let recordsCleared = 0;

  const files = [
    ['data/roasts.jsonl', p.records],
    ['data/overrides.jsonl', p.overrides],
    ['data/meta-reviews.json', p.metaReviews],
    ['data/last-sent.txt', p.lastSent],
  ];
  for (const [rel, abs] of files) {
    if (!fs.existsSync(abs)) continue;
    if (rel === 'data/roasts.jsonl') recordsCleared = countLines(abs);
    fs.copyFileSync(abs, path.join(backupDir, path.basename(abs)));
    fs.rmSync(abs, { force: true });
    cleared.push(rel);
  }
  const archiveDir = path.join(p.data, 'archive');
  if (fs.existsSync(archiveDir)) {
    copyDir(archiveDir, path.join(backupDir, 'archive'));
    fs.rmSync(archiveDir, { recursive: true, force: true });
    cleared.push('data/archive');
  }

  fs.rmSync(p.cursorResults, { recursive: true, force: true });

  const state = readState();
  const hadDaily = Object.keys(state.daily || {}).length;
  state.daily = {};
  state.dedupe = [];
  state.queue = {};
  state.pinnedMoments = [];
  // without the records after it, an old failure would look like the latest news
  if (state.counters) delete state.counters.lastError;
  writeState(state);
  invalidateRecordsCache();

  return {
    ok: true,
    cleared,
    recordsCleared,
    dailyBucketsCleared: hadDaily,
    archivedTo: relBackup,
    revision: getRecordsRevision(),
  };
}