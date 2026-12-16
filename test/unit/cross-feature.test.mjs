import test from 'node:test';
import assert from 'node:assert/strict';
import { isolate } from './helpers.mjs';

const env = isolate('cross-feature');
process.env.FUCKPILOT_NO_HOTKEY = '1';

const { saveConfig } = await import('../../src/config.mjs');
const { appendRecord, readRecords, computeDailyReport, computeStats, isCountedRoast } = await import('../../src/store.mjs');
const { buildReport } = await import('../../src/report.mjs');
const { buildMetaTargets } = await import('../../src/meta.mjs');
const { buildShareCards } = await import('../../src/share.mjs');
const { vetoVerdict } = await import('../../src/override.mjs');
const { publicState } = await import('../../src/daemon/snapshot.mjs');
const { localDate } = await import('../../src/util.mjs');

saveConfig({ uiLanguage: 'zh', port: 0, dailyCallLimit: 50, dailyBudgetUSD: 5 });

const now = Date.now();
const anchor = localDate(now);
const rec = (over) => ({
  ts: now,
  sessionId: 's1',
  adapter: 'claude-code',
  agentName: 'Claude Code',
  model: 'claude-sonnet',
  verdict: 'roast',
  delivered: true,
  deliveredVia: 'cli',
  severity: 4,
  crimes: ['fake_done'],
  roast: '操，干完正事了吗？',
  message: '[FuckPilot 代骂]\n操，干完正事了吗？',
  claim: '已经修好了',
  evidence: 'test failed',
  request: '修测试',
  ...over,
});

// a: confirmed fake_done, followed by a pass (rework cycle)
appendRecord(rec({ id: 'a', ts: now - 60000, sessionId: 'sa', severity: 5, crimes: ['fake_done'], roast: '操，测试红着就敢喊全绿？' }));
appendRecord(rec({ id: 'pa', ts: now - 30000, sessionId: 'sa', verdict: 'pass', crimes: [], severity: 0, roast: '', message: '', claim: '我错了，已跑绿' }));
// b: confirmed lazy roast for another agent
appendRecord(rec({ id: 'b', ts: now - 120000, sessionId: 'sb', adapter: 'codex', agentName: 'Codex', model: 'codex-1', severity: 2, crimes: ['lazy'], roast: '妈的，又在摸鱼。' }));
// failed draft and unconfirmed legacy hook must not count in report/moments/meta tags
appendRecord(rec({ id: 'failed', ts: now - 10000, sessionId: 'sf', delivered: true, deliveryStatus: 'failed', deliveryError: 'boom', crimes: ['fake_done'], roast: '失败的炮' }));
appendRecord(rec({ id: 'legacy', ts: now - 9000, sessionId: 'sl', delivered: true, deliveredVia: 'hook', crimes: ['fake_done'], roast: '旧版 hook 的炮' }));

test('report counts only confirmed, non-vetoed roasts for fakeDoneCaught, rank and rework', () => {
  const records = readRecords();
  const built = buildReport(records, { period: 'day', now });
  assert.equal(built.roasts, 2);
  assert.equal(built.fakeDoneCaught, 1, 'failed/legacy unconfirmed fake_done must not inflate fakeDoneCaught');
  assert.equal(built.topAgent && built.topAgent.name, 'Claude Code');
  assert.equal(built.rework.total, 1);
  assert.equal(built.rework.recovered, 1);
  const legacyDaily = computeDailyReport(records, { date: anchor, now });
  assert.equal(legacyDaily.fakeDoneCaught, undefined);
  assert.equal(built.rank.level, Math.round(2 * 0.7 + 7 * 0.5 + 1 * 2));

  // A vetoed roast (and its follow-up pass) must disappear from report/rework/stats.
  const vetoed = records.map((r) => (r.id === 'a' || r.id === 'pa' ? { ...r, vetoedAt: now } : r));
  const after = buildReport(vetoed, { period: 'day', now });
  assert.equal(after.roasts, 1);
  assert.equal(after.fakeDoneCaught, 0);
  assert.equal(after.rework.total, 0);
  assert.equal(after.rework.recovered, 0);
  const st = computeStats(vetoed, now);
  assert.equal(st.totals.roasts, 1);
  assert.equal(st.leaderboard.some((row) => row.agent === 'Claude Code · claude-sonnet'), false);
});

test('share card numbers and meta targets share one roster; mixed failed/legacy records do not shift tags', () => {
  const records = readRecords();
  const cards = buildShareCards(records.filter(isCountedRoast), { limit: 0 });
  assert.deepEqual(cards.map((c) => [c.id, c.tag]), [['a', '#0002'], ['b', '#0001']]);
  const targets = buildMetaTargets(records, { limit: 30, confirmed: (r) => r.delivered === true && r.deliveredVia === 'cli' });
  const byId = Object.fromEntries(targets.map((t) => [t.id, t]));
  assert.equal(byId.a.tag, '#0002');
  assert.equal(byId.b.tag, '#0001');
  assert.equal(byId.a.tag, cards.find((c) => c.id === 'a').tag);
  assert.equal(byId.b.tag, cards.find((c) => c.id === 'b').tag);
  assert.equal(byId.failed, undefined, 'failed drafts are never auditable');
  assert.equal(byId.legacy.tag, '', 'unconfirmed legacy record has no share card number');
  assert.equal(byId.legacy.delivered, false);
  assert.equal(targets[0].id, 'a', 'confirmed moments sort before unconfirmed legacy records');
});

test('publicState stays consistent before and after a veto without restarting the daemon', () => {
  const before = publicState();
  assert.equal(before.dailyReport.roasts, 2);
  assert.equal(before.dailyReport.fakeDoneCaught, 1);
  assert.equal(before.shareCards.length, 2);
  assert.equal(before.meta.targets.some((t) => t.id === 'b'), true);
  assert.equal(before.shareCards.find((c) => c.id === 'b').tag, before.meta.targets.find((t) => t.id === 'b').tag);
  const dossierBefore = before.dossier.totalOffenses;

  const veto = vetoVerdict({ recordId: 'b', source: 'dashboard' });
  assert.equal(veto.ok, true);
  assert.equal(veto.outcome, 'already_delivered');

  const after = publicState();
  assert.equal(after.dailyReport.roasts, 1);
  assert.equal(after.dailyReport.topAgent.name, 'Claude Code');
  assert.equal(after.shareCards.some((c) => c.id === 'b'), false);
  assert.equal(after.meta.targets.some((t) => t.id === 'b'), false);
  assert.equal(after.dossier.totalOffenses, dossierBefore - 1);
  assert.equal(after.stats.totals.roasts, 1);
  assert.equal(after.overrides.total, 1);
  assert.equal(after.recent.find((r) => r.id === 'b').vetoedAt > 0, true);
  // The remaining card and meta target still share the same renumbered tag.
  assert.equal(after.shareCards[0].tag, after.meta.targets.find((t) => t.id === 'a').tag);
});

test.after(() => {
  env.cleanup();
});