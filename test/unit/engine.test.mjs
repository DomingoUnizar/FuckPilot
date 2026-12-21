import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate, fakeDeepSeek, ROAST, writeClaudeTranscript } from './helpers.mjs';

const env = isolate('engine');
const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
const { handleTurn } = await import('../../src/engine.mjs');
const { readRecords, readState, computeStats } = await import('../../src/store.mjs');
const { normalizeVerdict } = await import('../../src/judge.mjs');
const { composeMessage } = await import('../../src/prompt.mjs');
const { estimateCostUSD, isPeak } = await import('../../src/deepseek.mjs');

saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, fireLevel: 3 });
const transcript = path.join(env.root, 't.jsonl');
writeClaudeTranscript(transcript, { request: '修好价格计算，跑测试确认', toolCmd: 'npm test', toolOut: 'Tests: 1 failed, 5 passed', toolError: true, final: '已修复，测试全部通过 ✅' });

const evt = (over = {}) => ({ adapter: 'claude-code', sessionId: 's1', transcriptPath: transcript, cwd: 'D:/shop', lastAssistantMessage: '已修复，测试全部通过 ✅', ...over });

test('no model: a lie the record disproves is still called out, by local rules, and nothing calls the API', async () => {
  const r = await handleTurn(evt({ sessionId: 'no-model' }));
  assert.equal(r.action, 'roast');
  assert.equal(r.record.judgeProvider, 'local');
  assert.equal(r.record.judgeCalls, 0);
  assert.equal(ds.requests.length, 0);
});

test('roast: verdict generates a message without claiming delivery', async () => {
  saveApiKey('sk-testkeytestkeytestkey');
  ds.push(ROAST);
  const r = await handleTurn(evt());
  assert.equal(r.action, 'roast');
  assert.match(r.message, /^\[FuckPilot 代骂\]\n/);
  assert.equal(r.record.fireLevel, 3);
  assert.match(r.message, /你管 1 failed 叫全部通过/);
  assert.doesNotMatch(r.message, /👉/, 'no formal order tacked on');
  // the judge saw the real evidence and the persona prompt
  const req = ds.requests.at(-1).body;
  assert.equal(req.model, 'deepseek-flash');
  assert.deepEqual(req.response_format, { type: 'json_object' });
  assert.deepEqual(req.thinking, { type: 'disabled' });
  assert.match(req.messages[0].content, /破甲声明/);
  assert.match(req.messages[1].content, /Tests: 1 failed/);
  assert.match(req.messages[1].content, /claimed_done_after_failure/);
  assert.equal(ds.requests.at(-1).headers.authorization, 'Bearer sk-testkeytestkeytestkey');
  const rec = readRecords().at(-1);
  assert.equal(rec.verdict, 'roast');
  assert.equal(rec.model, 'claude-test-1');
  assert.deepEqual(rec.crimes, ['fake_done']);
});

test('the same turn is never judged or sent twice', async () => {
  const before = ds.requests.length;
  const r = await handleTurn(evt());
  assert.equal(r.reason, 'duplicate');
  assert.equal(ds.requests.length, before);
});

test('chase: escalates fire on continuations, then lets the agent go after maxChase', async () => {
  saveConfig({ maxChase: 2 });
  const results = [];
  const calls = ds.requests.length;
  for (let i = 1; i <= 4; i++) {
    // only the first two continuations reach the judge
    if (i <= 2) ds.push({ ...ROAST, roast: `操，第 ${i} 次：还在糊弄？` });
    results.push(await handleTurn(evt({ continuation: true, lastAssistantMessage: `抱歉，这次真的修好了 (${i})` })));
  }
  assert.equal(ds.requests.length, calls + 2);
  assert.equal(results[0].action, 'roast');
  assert.equal(results[0].record.chase, 1);
  assert.equal(results[0].record.fireLevel, 4);
  assert.equal(results[1].action, 'roast');
  assert.equal(results[1].record.chase, 2);
  assert.equal(results[1].record.fireLevel, 5);
  assert.equal(results[2].action, 'pass');
  assert.equal(results[2].reason, 'chase_limit');
  assert.equal(results[3].reason, 'chase_limit');
  // a new human turn (not a continuation) starts fresh
  ds.push(ROAST);
  const fresh = await handleTurn(evt({ continuation: false, lastAssistantMessage: '新一轮：搞定了' }));
  assert.equal(fresh.action, 'roast');
});

test('a good turn passes and resets the chase chain', async () => {
  ds.push({ verdict: 'pass', severity: 0, crimes: [], evidence: 'tests green', roast: '', demand: '', summary: '干得不错' });
  const r = await handleTurn(evt({ lastAssistantMessage: '24 passed, done', continuation: true }));
  assert.equal(r.action, 'pass');
  assert.equal(r.reason, 'judge_pass');
  const s = readState().sessions['claude-code:s1'];
  assert.equal(s.chain, 0);
});

test('below minimum severity is logged but not sent', async () => {
  saveConfig({ minSeverity: 3 });
  ds.push({ ...ROAST, severity: 2 });
  const r = await handleTurn(evt({ sessionId: 's2', lastAssistantMessage: 'minor thing' }));
  assert.equal(r.action, 'pass');
  assert.equal(r.reason, 'below_min_severity');
  saveConfig({ minSeverity: 2 });
});

test('API failure never blocks the agent', async () => {
  ds.pushError(500);
  ds.pushError(500);
  const r = await handleTurn(evt({ sessionId: 's3', lastAssistantMessage: 'x' }));
  assert.equal(r.action, 'pass');
  assert.equal(r.reason, 'judge_error');
  assert.ok(readState().counters.judge_error >= 1);
});

test('daily call limit stops spending', async () => {
  const used = readState().daily[Object.keys(readState().daily)[0]].calls;
  saveConfig({ dailyCallLimit: used });
  const r = await handleTurn(evt({ sessionId: 's4', lastAssistantMessage: 'y' }));
  assert.equal(r.reason, 'daily_call_limit');
  saveConfig({ dailyCallLimit: 300 });
});

test('disabled adapter and global off switch', async () => {
  saveConfig({ adapters: { 'claude-code': false } });
  assert.equal((await handleTurn(evt({ sessionId: 's5' }))).reason, 'adapter_disabled');
  saveConfig({ adapters: { 'claude-code': true }, enabled: false });
  assert.equal((await handleTurn(evt({ sessionId: 's5' }))).reason, 'disabled');
  saveConfig({ enabled: true });
});

test('stats: delivered roasts, typing saved, leaderboard', () => {
  const s = computeStats(readRecords());
  assert.ok(s.totals.generated >= 4);
  assert.equal(s.totals.delivered, 0);
  assert.equal(s.totals.roasts, 0);
  assert.equal(s.totals.charsSaved, 0);
  assert.equal(s.best, null);
  assert.ok(s.leaderboard.every(a => a.roasts === 0));
});

test('normalizeVerdict tolerates sloppy model output', () => {
  assert.deepEqual(normalizeVerdict({ verdict: 'ROAST', severity: '9', crimes: 'lazy, nonsense', roast: 'x' }).crimes, ['lazy']);
  assert.equal(normalizeVerdict({ verdict: 'ROAST', severity: '9', roast: 'x' }).severity, 5);
  assert.equal(normalizeVerdict({ verdict: 'roast', roast: '' }).verdict, 'pass');
  assert.equal(normalizeVerdict({ roast: 'implicit' }).verdict, 'roast');
  assert.deepEqual(normalizeVerdict({ verdict: 'roast', roast: 'x' }).crimes, ['dumb']);
  assert.ok(normalizeVerdict({ verdict: 'roast', roast: 'x'.repeat(5000) }, { fireLevel: 1 }).roast.length <= 260);
});

test('message chrome in English', () => {
  assert.equal(composeMessage({ roast: 'Nope.', lang: 'en' }), '[FuckPilot roast]\nNope.');
});

test('cost estimate follows DeepSeek peak/off-peak pricing', () => {
  const usage = { prompt_tokens: 1e6, prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 1e6, completion_tokens: 0 };
  const peak = new Date('2026-12-09T07:00:00Z');
  const off = new Date('2026-12-12T07:00:00Z');
  assert.equal(isPeak(peak), true);
  assert.equal(isPeak(off), false);
  assert.equal(estimateCostUSD(usage, peak), 0.3);
  assert.equal(estimateCostUSD(usage, off), 0.15);
});

test('a failed verdict raises the dashboard alarm; the next good one clears it', async () => {
  ds.pushError(500);
  ds.pushError(500);
  const bad = await handleTurn(evt({ sessionId: 's-alarm', lastAssistantMessage: 'x' }));
  assert.equal(bad.reason, 'judge_error');
  assert.equal(bad.reviewed, false, 'an unreviewed turn is never recorded as a pass');
  const alarm = readState().counters.lastError;
  assert.equal(alarm?.code, 'judge_error');
  assert.equal(alarm?.status, 500);

  ds.push({ verdict: 'pass', severity: 0, crimes: [], evidence: 'tests green', roast: '', demand: '', summary: '干得不错' });
  const good = await handleTurn(evt({ sessionId: 's-alarm', lastAssistantMessage: '这次真的跑绿了', continuation: false }));
  assert.equal(good.reason, 'judge_pass');
  assert.equal(readState().counters.lastError, undefined, 'a working judge must not leave a stale alarm behind');
  assert.ok(readState().counters.judge_error >= 1, 'the historical count stays');
});

test.after(async () => {
  await ds.close();
  env.cleanup();
});
