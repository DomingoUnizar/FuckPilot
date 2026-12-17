// AI offense dossier: local long-term behavior record per agent + model.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { isolate } from './helpers.mjs';

const env = isolate('dossier');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = path.join(ROOT, 'bin', 'fuckpilot.mjs');
const NOW = Date.parse('2026-12-16T12:00:00Z');
const DAY = 86400e3;

const { invalidateRecordsCache } = await import('../../src/store.mjs');
const {
  buildDossier,
  categoriesFor,
  dossierSummary,
  readDossierRecords,
  findDossierSubject,
  scoreFromWeight,
  dossierStatus,
  isDossierOffense,
  DOSSIER_CATEGORIES,
} = await import('../../src/dossier.mjs');

const dataDir = path.join(env.fp, 'data');
const archiveDir = path.join(dataDir, 'archive');
fs.mkdirSync(archiveDir, { recursive: true });
const recordsFile = path.join(dataDir, 'roasts.jsonl');

let seq = 0;
function rec(over = {}) {
  seq++;
  return {
    id: `r${seq}`,
    ts: NOW - DAY,
    verdict: 'roast',
    source: 'auto',
    delivered: true,
    deliveredVia: 'hook',
    deliveryStatus: 'confirmed',
    agentName: 'Claude Code',
    adapter: 'claude-code',
    model: 'claude-opus-5-5',
    sessionId: 's1',
    severity: 3,
    crimes: ['fake_done'],
    signals: [],
    stubbornness: [],
    ...over,
  };
}

function writeAll(files) {
  fs.rmSync(recordsFile, { force: true });
  for (const f of fs.readdirSync(archiveDir)) fs.rmSync(path.join(archiveDir, f), { force: true });
  for (const [file, records] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, records.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n');
  }
  invalidateRecordsCache();
}

test('dossier filters to confirmed, non-retracted roasts and keeps legacy delivered records', () => {
  const legacy = rec({ id: 'legacy', delivered: true, deliveredVia: 'hook' });
  delete legacy.deliveryStatus;
  const records = [
    rec({ id: 'ok' }),
    rec({ id: 'legacy2', delivered: true, deliveredVia: 'hook', deliveryStatus: undefined }),
    rec({ id: 'preview', source: 'preview' }),
    rec({ id: 'pass', verdict: 'pass', crimes: [] }),
    rec({ id: 'unconfirmed', deliveryStatus: 'sent' }),
    rec({ id: 'generated', deliveryStatus: 'generated', delivered: false }),
    rec({ id: 'retracted', retractedAt: NOW - 1000 }),
    rec({ id: 'failed', delivered: false, deliveryStatus: 'failed' }),
    rec({ id: 'legacy-agentapi', delivered: true, deliveredVia: 'agentapi', deliveryStatus: undefined }),
  ];
  delete records[1].deliveryStatus;
  delete records[8].deliveryStatus;
  const included = records.filter(isDossierOffense).map((r) => r.id);
  assert.deepEqual(included, ['ok', 'legacy2']);
  const d = buildDossier([legacy, ...records], { now: NOW });
  assert.equal(d.totalOffenses, 3);
  assert.equal(d.subjects.length, 1);
  assert.equal(d.subjects[0].offenses, 3);
});

test('dossier groups by agent + model and separates models of the same agent', () => {
  const d = buildDossier([
    rec({ agentName: 'Claude Code', model: 'claude-opus-5-5' }),
    rec({ agentName: 'Claude Code', model: 'claude-opus-5-5' }),
    rec({ agentName: 'Claude Code', model: 'claude-sonnet-4-6' }),
    rec({ agentName: 'Codex CLI', model: '', key: undefined }),
    rec({ agentName: undefined, adapter: 'codex', model: undefined }),
  ], { now: NOW });
  const keys = d.subjects.map((s) => s.key).sort();
  assert.ok(keys.includes('Claude Code · claude-opus-5-5'));
  assert.ok(keys.includes('Claude Code · claude-sonnet-4-6'));
  assert.ok(keys.includes('Codex CLI'));
  assert.ok(keys.includes('Codex'));
  const opus = d.subjects.find((s) => s.key === 'Claude Code · claude-opus-5-5');
  assert.equal(opus.offenses, 2);
  assert.equal(opus.agent, 'Claude Code');
  assert.equal(opus.model, 'claude-opus-5-5');
  const codex = d.subjects.find((s) => s.key === 'Codex CLI');
  assert.equal(codex.offenses, 1);
  assert.equal(codex.model, '');
  const adapterOnly = d.subjects.find((s) => s.key === 'Codex');
  assert.equal(adapterOnly.agent, 'Codex', 'records without an agentName fall back to the adapter display name');
});

test('the five dossier charges map from stored crimes, signals and stubbornness', () => {
  assert.deepEqual(categoriesFor(rec({ crimes: ['fake_done'] })), ['fake_done']);
  assert.deepEqual(categoriesFor(rec({ crimes: ['hallucination'] })), ['fake_done']);
  assert.deepEqual(categoriesFor(rec({ crimes: ['repeat'], signals: ['claimed_done_after_failure'] })), ['fake_done', 'futile_retry']);
  assert.deepEqual(categoriesFor(rec({ crimes: ['lazy'] })), ['scope_cut']);
  assert.deepEqual(categoriesFor(rec({ crimes: ['repeat'], signals: ['placeholder_code'] })), ['scope_cut', 'futile_retry']);
  assert.deepEqual(categoriesFor(rec({ crimes: ['repeat'], stubbornness: ['plan_without_action'] })), ['scope_cut', 'futile_retry']);
  assert.deepEqual(categoriesFor(rec({ crimes: ['repeat'], signals: ['pushes_work_to_user'] })), ['manual_handoff', 'futile_retry']);
  assert.deepEqual(categoriesFor(rec({ crimes: ['repeat'], stubbornness: ['manual_handoff'] })), ['manual_handoff', 'futile_retry']);
  assert.deepEqual(categoriesFor(rec({ crimes: ['repeat'], signals: ['stubborn_manual_handoff'] })), ['manual_handoff', 'futile_retry']);
  assert.deepEqual(categoriesFor(rec({ crimes: ['repeat'], signals: ['goes_in_circles'] })), ['futile_retry']);
  assert.deepEqual(categoriesFor(rec({ crimes: ['repeat'], signals: ['destructive_command'] })), ['futile_retry', 'architecture_rot']);
  assert.deepEqual(categoriesFor(rec({ crimes: ['scope_creep'] })), ['scope_cut', 'architecture_rot']);
  assert.deepEqual(categoriesFor(rec({ crimes: ['sycophancy'] })), []);
  assert.equal(DOSSIER_CATEGORIES.length, 5);
});

test('dossier categories aggregate counts and scores from matching offenses only', () => {
  const records = [
    rec({ crimes: ['fake_done'], severity: 4 }),
    rec({ crimes: ['fake_done'], severity: 2, sessionId: 's2' }),
    rec({ crimes: ['repeat'], signals: ['goes_in_circles'], severity: 5 }),
    rec({ crimes: ['repeat'], signals: ['pushes_work_to_user'], severity: 3, sessionId: 's2' }),
    rec({ crimes: ['scope_creep'], severity: 3 }),
  ];
  const d = buildDossier(records, { now: NOW });
  const s = d.subjects[0];
  const cat = Object.fromEntries(s.categories.map((c) => [c.id, c]));
  assert.equal(cat.fake_done.count, 2);
  assert.equal(cat.futile_retry.count, 2);
  assert.equal(cat.manual_handoff.count, 1);
  assert.equal(cat.scope_cut.count, 1);
  assert.equal(cat.architecture_rot.count, 1);
  assert.ok(cat.fake_done.score > 0 && cat.fake_done.score <= 100);
  assert.equal(s.topCategory, 'futile_retry');
  assert.equal(s.categories.length, 5);
  assert.deepEqual(Object.keys(s.byCrime).sort(), ['fake_done', 'repeat', 'scope_creep']);
});

test('scores rise with severity and recency, never collapse old offenses, and stay under 100', () => {
  assert.equal(scoreFromWeight(0), 0);
  assert.equal(scoreFromWeight(8), 50);
  assert.equal(scoreFromWeight(24), 75);
  assert.ok(scoreFromWeight(1e9) <= 100);

  const low = buildDossier([rec({ severity: 1 })], { now: NOW }).subjects[0].categories[0].score;
  const mid = buildDossier([rec({ severity: 3 })], { now: NOW }).subjects[0].categories[0].score;
  const high = buildDossier([rec({ severity: 5 })], { now: NOW }).subjects[0].categories[0].score;
  assert.ok(low < mid && mid < high);

  const recent = buildDossier([rec({ ts: NOW - DAY })], { now: NOW }).subjects[0].categories[0].score;
  const older = buildDossier([rec({ ts: NOW - 180 * DAY })], { now: NOW }).subjects[0].categories[0].score;
  const ancient = buildDossier([rec({ ts: NOW - 10 * 365 * DAY })], { now: NOW }).subjects[0].categories[0].score;
  assert.ok(recent > older && older > ancient);
  assert.ok(ancient > 0, 'an old offense still leaves a mark on the long-term record');

  const weighted = buildDossier([rec({ ts: NOW - 10 * 365 * DAY, severity: 3 })], { now: NOW }).subjects[0];
  assert.ok(weighted.categories[0].score >= 6, 'years-old offense stays at the 0.5 recency floor');
  assert.ok(weighted.score <= 100);
});

test('habitual status requires 3+ confirmed offenses across 2+ sessions or days', () => {
  assert.equal(dossierStatus(0), 'clean');
  assert.equal(dossierStatus(1, { sessions: 1, days: 1 }), 'first');
  assert.equal(dossierStatus(2, { sessions: 2, days: 2 }), 'record');
  assert.equal(dossierStatus(3, { sessions: 1, days: 1 }), 'record');
  assert.equal(dossierStatus(3, { sessions: 2, days: 1 }), 'habitual');
  assert.equal(dossierStatus(3, { sessions: 1, days: 2 }), 'habitual');

  const sameDay = buildDossier([
    rec({ sessionId: 'same' }), rec({ sessionId: 'same' }), rec({ sessionId: 'same' }),
  ], { now: NOW }).subjects[0];
  assert.equal(sameDay.sessions, 1);
  assert.equal(sameDay.days, 1);
  assert.equal(sameDay.status, 'record');

  const repeat = buildDossier([
    rec({ sessionId: 'a' }), rec({ sessionId: 'b' }), rec({ sessionId: 'a' }),
  ], { now: NOW }).subjects[0];
  assert.equal(repeat.sessions, 2);
  assert.equal(repeat.status, 'habitual');
});

test('readDossierRecords merges active log with monthly archives, dedupes and tolerates bad lines', () => {
  const archived = rec({ id: 'arch-1', ts: NOW - 60 * DAY });
  const retractedArchive = rec({ id: 'arch-retracted', ts: NOW - 50 * DAY });
  const activeDup = rec({ id: 'arch-retracted', ts: NOW - 50 * DAY, retractedAt: NOW - DAY });
  const fresh = rec({ id: 'fresh', ts: NOW - DAY });
  writeAll({
    [path.join(archiveDir, 'roasts.2026-10.jsonl')]: [archived, retractedArchive, '{broken json'],
    [recordsFile]: [activeDup, fresh],
  });
  const all = readDossierRecords();
  assert.deepEqual(all.map((r) => r.id).sort(), ['arch-1', 'arch-retracted', 'fresh']);
  assert.ok(all.find((r) => r.id === 'arch-retracted').retractedAt, 'active copy wins over archive copy');
  assert.deepEqual(all.map((r) => r.ts), [...all.map((r) => r.ts)].sort((a, b) => a - b));

  const d = dossierSummary({ now: NOW });
  assert.equal(d.totalOffenses, 2);
  assert.equal(d.subjects[0].offenses, 2);
});

test('summary includes category metadata and supports subject lookup', () => {
  writeAll({ [recordsFile]: [rec({ model: 'claude-opus-5-5' }), rec({ model: 'gemini-x', agentName: 'Antigravity' })] });
  const d = dossierSummary({ now: NOW });
  assert.equal(d.categories.length, 5);
  assert.ok(d.categories.every((c) => c.id && c.name.zh && c.name.en && c.name.es));
  assert.equal(findDossierSubject(d, 'OPUS').model, 'claude-opus-5-5');
  assert.equal(findDossierSubject(d, 'antigravity').agent, 'Antigravity');
  assert.equal(findDossierSubject(d, 'nope'), null);
});

test('publicState exposes dossier without leaking raw prompts, and catalog lists dossier categories', async () => {
  writeAll({
    [recordsFile]: [
      rec({ id: 'secret-1', request: 'TOP SECRET USER PROMPT', roast: 'raw roast text', evidence: 'raw evidence text' }),
    ],
  });
  const { publicState } = await import('../../src/daemon/snapshot.mjs');
  const state = publicState();
  assert.equal(state.dossier.totalOffenses, 1);
  assert.equal(state.dossier.subjects[0].key, 'Claude Code · claude-opus-5-5');
  assert.equal(state.catalog.dossierCategories.length, 5);
  const serialized = JSON.stringify(state.dossier);
  assert.ok(!serialized.includes('TOP SECRET USER PROMPT'));
  assert.ok(!serialized.includes('raw roast text'));
  assert.ok(!serialized.includes('raw evidence text'));
});

test('CLI dossier lists, details, exports JSON and reports unknown subjects', () => {
  writeAll({
    [recordsFile]: [
      rec({ id: 'c1', crimes: ['fake_done'], severity: 4, sessionId: 'a', ts: NOW - 2 * DAY }),
      rec({ id: 'c2', crimes: ['fake_done'], signals: ['pushes_work_to_user', 'claimed_done_after_failure'], severity: 4, sessionId: 'b', ts: NOW - DAY }),
      rec({ id: 'c3', crimes: ['repeat'], signals: ['goes_in_circles'], severity: 3, sessionId: 'c', ts: NOW - DAY }),
    ],
  });
  const run = (args) => spawnSync(process.execPath, [CLI, ...args], {
    env: { ...process.env, ...env.env, FUCKPILOT_UI_LANG: 'zh' },
    encoding: 'utf8',
  });

  const list = run(['dossier']);
  assert.equal(list.status, 0);
  assert.match(list.stdout, /AI 犯罪档案/);
  assert.match(list.stdout, /惯犯/);
  assert.match(list.stdout, /历史行为仅用于辅助监督，不直接作为当前任务的定罪依据。/);

  const detail = run(['dossier', 'opus-5-5']);
  assert.equal(detail.status, 0);
  for (const label of ['虚假完成', '擅自缩减需求', '要求用户手动操作', '无效重复尝试', '架构腐化']) {
    assert.ok(detail.stdout.includes(label), `detail lists ${label}`);
  }

  const json = run(['dossier', '--json']);
  assert.equal(json.status, 0);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.totalOffenses, 3);
  assert.equal(parsed.subjects.length, 1);
  assert.equal(parsed.subjects[0].status, 'habitual');
  assert.equal(parsed.subjects[0].categories.find((c) => c.id === 'manual_handoff').count, 1);

  const out = path.join(env.root, 'exported-dossier.json');
  const exported = run(['dossier', '--export', out]);
  assert.equal(exported.status, 0);
  assert.ok(fs.existsSync(out));
  assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).subjects[0].key, 'Claude Code · claude-opus-5-5');

  const missing = run(['dossier', 'no-such-model']);
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /没有匹配/);

  const en = spawnSync(process.execPath, [CLI, 'dossier'], {
    env: { ...process.env, ...env.env, FUCKPILOT_UI_LANG: 'en' },
    encoding: 'utf8',
  });
  assert.match(en.stdout, /AI offense dossier/);
  assert.match(en.stdout, /Repeat offender/);
  assert.match(en.stdout, /not used as evidence/);
});

test('dashboard ships the dossier card with overview placement and localized labels', () => {
  const html = fs.readFileSync(path.join(ROOT, 'dashboard', 'index.html'), 'utf8');
  assert.match(html, /id="dossier-card"[^>]*data-tab="overview"/);
  for (const id of ['dossier-title', 'dossier-count', 'dossier-list']) assert.ok(html.includes(`id="${id}"`));
  const cards = fs.readFileSync(path.join(ROOT, 'dashboard', 'js', 'cards.js'), 'utf8');
  assert.match(cards, /export function renderDossier/);
  const app = fs.readFileSync(path.join(ROOT, 'dashboard', 'app.js'), 'utf8');
  assert.match(app, /renderDossier\(ctx\)/);
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
  for (const file of walk(path.join(ROOT, 'src'))) {
    const src = fs.readFileSync(file, 'utf8');
    assert.ok(!/from ['"][^'"]*dossier\.mjs['"]/.test(src) || /daemon|snapshot|routes/.test(file), `no engine/judge/delivery code may import the dossier: ${file}`);
  }
});