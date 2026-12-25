// Local data summary and archive-then-clear history. No network, no model calls.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { isolate } from './helpers.mjs';

const env = isolate('data-mgmt');

const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
const { appendRecord, readRecords, updateState, readState, writeState } = await import('../../src/store.mjs');
const { dataSummary, clearHistory } = await import('../../src/data-mgmt.mjs');
const { fpPaths } = await import('../../src/paths.mjs');

saveConfig({ uiLanguage: 'zh', dailyCallLimit: 500 });
saveApiKey('sk-testkeytestkeytestkey');
appendRecord({ id: 'a', adapter: 'claude-code', agentName: 'Claude Code', ts: Date.now(), verdict: 'roast', roast: 'x', delivered: true });
appendRecord({ id: 'b', adapter: 'codex', agentName: 'Codex', ts: Date.now(), verdict: 'pass', summary: 'ok' });
updateState((s) => { s.daily['2026-12-19'] = { calls: 3, costUSD: 0.01, roasts: 1 }; s.dedupe.push('x'); s.pinnedMoments.push('a'); });

test('dataSummary reports local record count and footprints without throwing on missing dirs', () => {
  const s = dataSummary();
  assert.equal(s.ok, true);
  assert.equal(s.records.count, 2);
  assert.ok(s.totalBytes > 0);
  assert.ok(Array.isArray(s.files) && s.files.length >= 9);
  assert.ok(!JSON.stringify(s.files).includes(env.fp), 'no absolute local paths are echoed');
});

test('clearHistory refuses to run without explicit confirmation and changes nothing', () => {
  const before = readRecords().length;
  const r = clearHistory({});
  assert.equal(r.ok, false);
  assert.equal(r.code, 'confirm_required');
  assert.equal(readRecords().length, before);
  assert.equal(readState().daily['2026-12-19'].calls, 3);
});

test('clearHistory archives then clears records, state buckets and meta files, keeping config, key and voice profile', () => {
  const p = fpPaths();
  fs.writeFileSync(p.voiceProfile, JSON.stringify({ words: ['x'] }));
  fs.mkdirSync(path.join(p.data, 'archive'), { recursive: true });
  fs.writeFileSync(path.join(p.data, 'archive', 'roasts.2026-11.jsonl'), '{"id":"old"}\n');
  const backupBefore = fs.existsSync(path.join(p.home, 'backups')) ? fs.readdirSync(path.join(p.home, 'backups')).length : 0;
  const failed = readState();
  failed.counters.lastError = { at: Date.now() - 60_000, code: 'judge_error', status: 401 };
  writeState(failed);

  fs.mkdirSync(p.cursorResults, { recursive: true });
  fs.writeFileSync(path.join(p.cursorResults, 'x.jsonl'), '{"turn":"1","output":"what a command printed"}\n');

  const r = clearHistory({ confirm: true });
  assert.equal(r.ok, true);
  assert.equal(r.recordsCleared, 2);
  assert.equal(fs.existsSync(p.cursorResults), false, 'what commands printed in Cursor is not history: it goes for good');
  assert.ok(r.cleared.includes('data/roasts.jsonl'));
  assert.ok(r.cleared.includes('data/archive'));
  assert.equal(readRecords().length, 0);
  const st = readState();
  assert.deepEqual(st.daily, {});
  assert.deepEqual(st.dedupe, []);
  assert.equal(st.counters.lastError, undefined, 'an old failure does not become the latest news');
  assert.deepEqual(st.pinnedMoments, []);
  assert.equal(fs.existsSync(path.join(p.data, 'archive')), false);
  // archived copy is readable and complete
  const backupDir = path.join(p.home, r.archivedTo);
  assert.equal(fs.readdirSync(backupDir).includes('roasts.jsonl'), true);
  assert.equal(fs.readFileSync(path.join(backupDir, 'roasts.jsonl'), 'utf8').trim().split('\n').length, 2);
  assert.equal(fs.existsSync(path.join(backupDir, 'archive', 'roasts.2026-11.jsonl')), true);
  assert.equal(fs.readdirSync(path.join(p.home, 'backups')).length, backupBefore + 1);
  // config, key and voice profile survive
  const cfg = JSON.parse(fs.readFileSync(p.config, 'utf8'));
  assert.equal(cfg.dailyCallLimit, 500);
  assert.equal(fs.existsSync(p.secrets), true);
  assert.equal(fs.existsSync(p.voiceProfile), true);
});

test.after(() => env.cleanup());