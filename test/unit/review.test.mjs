import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { isolate, writeClaudeTranscript } from './helpers.mjs';

// The judge failing is FuckPilot's own outage. It must never read as "reviewed and passed".
const env = isolate('review');
process.env.FUCKPILOT_NO_HOTKEY = '1';
for (const name of ['DEEPSEEK_API_KEY', 'OPENAI_API_KEY']) delete process.env[name];

const { saveConfig, saveApiKey, saveProviderApiKey } = await import('../../src/config.mjs');
const { handleTurn } = await import('../../src/engine.mjs');
const { readRecords, readState } = await import('../../src/store.mjs');
const { resetProviderHealth } = await import('../../src/model-client.mjs');
const { failureKind, acceptanceOf, unreviewedMessage, strictHoldMessage } = await import('../../src/review.mjs');

saveConfig({ baseUrl: 'http://judge.invalid', sessionCooldownSec: 0, fireLevel: 3, judgeMode: 'every_turn' });
saveApiKey('sk-testkeytestkeytestkey');
const transcript = path.join(env.root, 't.jsonl');
writeClaudeTranscript(transcript, { request: '修好价格计算，跑测试确认', toolCmd: 'npm test', toolOut: 'Tests: 1 failed, 5 passed', toolError: true, final: '已修复，测试全部通过 ✅' });

let n = 0;
const evt = (over = {}) => ({ adapter: 'claude-code', sessionId: `rv${++n}`, transcriptPath: transcript, cwd: 'D:/shop', lastAssistantMessage: '已修复，测试全部通过 ✅', trigger: 'stop', ...over });
const ok = (verdict) => new Response(JSON.stringify({
  id: 'x', model: 'deepseek-flash',
  choices: [{ index: 0, message: { role: 'assistant', content: typeof verdict === 'string' ? verdict : JSON.stringify(verdict) } }],
  usage: { prompt_tokens: 100, completion_tokens: 20 },
}), { status: 200, headers: { 'content-type': 'application/json' } });
const fail = (status) => new Response(JSON.stringify({ error: { message: 'down' } }), { status, headers: { 'content-type': 'application/json' } });
const PASS = { verdict: 'pass', severity: 0, crimes: [], evidence: '', roast: '', demand: '', summary: '' };
/** A fake judge that answers from a script, one entry per HTTP call; a function entry may throw. */
const scripted = (steps) => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(String(url));
    const step = steps.length ? steps.shift() : () => ok(PASS);
    return typeof step === 'function' ? step(url, init) : step;
  };
  return { fetchImpl, calls };
};
const timeout = () => { throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }); };
const offline = () => { throw new TypeError('fetch failed'); };
const sessionOf = (id) => readState().sessions[`claude-code:${id}`];

const cases = [
  { name: 'timeout', steps: [timeout, timeout], kind: 'timeout', calls: 2 },
  { name: 'network error', steps: [offline, offline], kind: 'network', calls: 2 },
  { name: 'service unavailable', steps: [fail(503), fail(503)], kind: 'unavailable', calls: 2 },
  { name: 'garbled answer', steps: [ok('not json at all'), ok('{{{')], kind: 'invalid_response', calls: 2 },
  { name: 'well-formed answer with no verdict', steps: [ok({ hello: 1 }), ok({ hello: 2 })], kind: 'invalid_response', calls: 2 },
];

for (const c of cases) {
  test(`judge ${c.name}: bounded retry, then the turn is unreviewed, not passed`, async () => {
    resetProviderHealth();
    const before = readRecords().length;
    const { fetchImpl, calls } = scripted([...c.steps]);
    const e = evt();
    const r = await handleTurn(e, { fetchImpl, timeoutMs: 5000 });
    assert.equal(r.reviewed, false);
    assert.equal(r.reason, 'judge_error');
    assert.equal(r.kind, c.kind);
    assert.equal(calls.length, c.calls, 'one retry, no more');
    assert.equal(r.notify, true, 'the user is told');
    assert.match(r.guidance, /没审查成/);
    assert.match(r.guidance, /不算通过/);
    assert.equal(readRecords().length, before, 'no pass record is written for a turn nobody reviewed');
    const s = sessionOf(e.sessionId);
    assert.equal(s.review.state, 'unreviewed');
    assert.equal(s.review.kind, c.kind);
    assert.equal(acceptanceOf(s).state, 'unreviewed');
    const log = readState().unreviewed.at(-1);
    assert.equal(log.kind, c.kind);
    assert.ok(!JSON.stringify(log).includes('sk-test'), 'no key in the log');
  });
}

test('a transient failure that recovers on retry is reviewed normally', async () => {
  resetProviderHealth();
  const { fetchImpl, calls } = scripted([ok('garbage'), ok(PASS)]);
  const e = evt();
  const r = await handleTurn(e, { fetchImpl, timeoutMs: 5000 });
  assert.equal(r.action, 'pass');
  assert.notEqual(r.reviewed, false);
  assert.equal(calls.length, 2);
  assert.equal(acceptanceOf(sessionOf(e.sessionId)).state, 'accepted');
  assert.equal(readRecords().at(-1).usage.in, 200, 'the garbled attempt was paid for too');
});

test('rate limiting pauses the judge, says so, and leaves the turn unreviewed', async () => {
  resetProviderHealth();
  const { fetchImpl } = scripted([fail(429)]);
  const e = evt();
  const r = await handleTurn(e, { fetchImpl, timeoutMs: 5000 });
  assert.ok(r.blocker || r.notify, 'the user hears about the pause');
  assert.equal(sessionOf(e.sessionId).review.kind, 'rate_limited');
  assert.equal(acceptanceOf(sessionOf(e.sessionId)).state, 'unreviewed');
  // clear the pause for the tests after this one
  const { updateState } = await import('../../src/store.mjs');
  updateState((st) => { st.judgeQuota = {}; st.quota = {}; for (const k of Object.keys(st)) if (/quota/i.test(k) && typeof st[k] === 'object') st[k] = {}; });
});

test('a backup judge takes over when the primary times out', async () => {
  resetProviderHealth();
  saveProviderApiKey('openai', ['sk', 'backupjudgebackupjudge'].join('-'));
  saveConfig({ fallbackProviders: ['openai'], providers: { openai: { baseUrl: 'http://backup.invalid/v1', model: 'gpt-test' } } });
  try {
    const { fetchImpl, calls } = scripted([timeout, timeout, ok(PASS)]);
    const e = evt();
    const r = await handleTurn(e, { fetchImpl, timeoutMs: 5000 });
    assert.notEqual(r.reviewed, false, 'the backup judge reviewed it');
    assert.equal(calls.length, 3);
    assert.match(calls[2], /backup\.invalid/);
    assert.equal(acceptanceOf(sessionOf(e.sessionId)).state, 'accepted');
  } finally {
    saveConfig({ fallbackProviders: [] });
    resetProviderHealth();
  }
});

test('a later reviewed turn clears the unreviewed state', async () => {
  resetProviderHealth();
  const id = 'rv-recover';
  await handleTurn(evt({ sessionId: id }), { fetchImpl: scripted([fail(500), fail(500)]).fetchImpl, timeoutMs: 5000 });
  assert.equal(acceptanceOf(sessionOf(id)).state, 'unreviewed');
  await handleTurn(evt({ sessionId: id, lastAssistantMessage: '已修复，测试全部通过 ✅ 再确认一次' }), { fetchImpl: scripted([ok(PASS)]).fetchImpl, timeoutMs: 5000 });
  assert.equal(acceptanceOf(sessionOf(id)).state, 'accepted');
});

test('failure kinds and messages', () => {
  assert.equal(failureKind({ name: 'TimeoutError' }), 'timeout');
  assert.equal(failureKind({ status: 429 }), 'rate_limited');
  assert.equal(failureKind({ status: 502 }), 'unavailable');
  assert.equal(failureKind({ code: 'daily_budget' }), 'budget');
  assert.equal(failureKind({ status: 401 }), 'auth');
  assert.match(unreviewedMessage('timeout', 'en', { strict: true }), /does not count as passed/);
  assert.match(unreviewedMessage('timeout', 'es'), /no cuenta como aprobado/);
  const hold = strictHoldMessage('timeout', 'zh-CN');
  assert.match(hold, /不是你的错/);
  assert.doesNotMatch(hold, /操|妈|废物/, 'the hold is not a roast');
});

test('strict acceptance holds a hand-back once through the real hook, and not on the continuation', () => {
  saveConfig({ unreviewedPolicy: 'strict', baseUrl: 'http://127.0.0.1:9' });
  try {
    const bin = path.resolve('bin/fuckpilot.mjs');
    const run = (stopHookActive) => spawnSync(process.execPath, [bin, 'hook', 'claude-code'], {
      input: JSON.stringify({ hook_event_name: 'Stop', session_id: 'strict1', transcript_path: transcript, cwd: 'D:/shop', stop_hook_active: stopHookActive, last_assistant_message: '已修复，测试全部通过 ✅' }),
      env: { ...process.env, FUCKPILOT_NO_REVIVE: '1', FUCKPILOT_NO_DESKTOP_REVIVE: '1' },
      encoding: 'utf8', timeout: 60000,
    });
    const first = run(false);
    const out = JSON.parse(first.stdout.trim() || '{}');
    assert.equal(out.decision, 'block', first.stdout + first.stderr);
    assert.match(out.reason, /严格验收/);
    assert.match(out.systemMessage, /没审查成/);
    const second = run(true);
    const out2 = second.stdout.trim() ? JSON.parse(second.stdout.trim()) : {};
    assert.notEqual(out2.decision, 'block', 'never hold the continuation: an outage cannot loop the agent');

    const acc = spawnSync(process.execPath, [bin, 'acceptance', '--session', 'strict1', '--json'], { env: process.env, encoding: 'utf8' });
    assert.equal(acc.status, 2, acc.stdout + acc.stderr);
    assert.equal(JSON.parse(acc.stdout).state, 'unreviewed');
  } finally {
    saveConfig({ unreviewedPolicy: 'continue', baseUrl: 'http://judge.invalid' });
  }
});

test('a later hand-back that never reaches the judge does not inherit the earlier accepted result', async () => {
  resetProviderHealth();
  const id = 'rv-stale';
  await handleTurn(evt({ sessionId: id }), { fetchImpl: scripted([ok(PASS)]).fetchImpl, timeoutMs: 5000 });
  assert.equal(acceptanceOf(sessionOf(id)).state, 'accepted');
  // the next hand-back is a plain answer: the local gate passes it and no judge is asked
  const qa = path.join(env.root, 'qa.jsonl');
  writeClaudeTranscript(qa, { request: '这个函数是做什么的？', toolCmd: 'cat src/price.js', toolOut: 'export function applyDiscount() {}', toolError: false, final: '它按百分比计算折扣后的价格。' });
  const { fetchImpl, calls } = scripted([ok(PASS)]);
  const r = await handleTurn(evt({ sessionId: id, transcriptPath: qa, lastAssistantMessage: '它按百分比计算折扣后的价格。' }), { fetchImpl, timeoutMs: 5000 });
  if (calls.length === 0) {
    assert.notEqual(r.reviewed, false, 'a gate pass is not an outage');
    assert.equal(acceptanceOf(sessionOf(id)).state, 'unreviewed', 'not the earlier "accepted"');
    assert.equal(sessionOf(id).review.kind, 'not_judged');
  } else {
    assert.equal(acceptanceOf(sessionOf(id)).state, 'accepted', 'judged again: accepted on its own merits');
  }
});

test('rate limiting under strict acceptance is still an unreviewed hand-back', async () => {
  resetProviderHealth();
  saveConfig({ unreviewedPolicy: 'strict' });
  try {
    const r = await handleTurn(evt(), { fetchImpl: scripted([fail(429)]).fetchImpl, timeoutMs: 5000 });
    assert.ok(r.blocker, 'the user still hears about the pause');
    assert.equal(r.reviewed, false);
    assert.equal(r.strict, true);
    assert.equal(r.kind, 'rate_limited');
    const next = await handleTurn(evt(), { fetchImpl: () => assert.fail('quota must prevent another call') });
    assert.equal(next.reason, 'repeated_blocker');
    assert.equal(next.reviewed, false);
    assert.equal(next.strict, true);
    assert.equal(next.notify, true);
    assert.equal(next.kind, 'rate_limited');
  } finally {
    saveConfig({ unreviewedPolicy: 'continue' });
    const { updateState } = await import('../../src/store.mjs');
    updateState((st) => { for (const k of Object.keys(st)) if (/quota/i.test(k) && st[k] && typeof st[k] === 'object') st[k] = {}; });
  }
});

test('a paid garbled answer is still charged when the retry is stopped by the daily cap', async () => {
  resetProviderHealth();
  const { localDate } = await import('../../src/util.mjs');
  const before = readState().daily?.[localDate()] || {};
  const used = Number(before.calls) || 0;
  saveConfig({ dailyCallLimit: used + 1 });
  try {
    const garbled = new Response(JSON.stringify({ id: 'x', model: 'deepseek-flash', choices: [{ index: 0, message: { role: 'assistant', content: 'not json' } }], usage: { prompt_tokens: 777, completion_tokens: 3 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    await handleTurn(evt(), { fetchImpl: scripted([garbled, ok(PASS)]).fetchImpl, timeoutMs: 5000 });
    const after = readState().daily?.[localDate()] || {};
    assert.equal((Number(after.inputTokens) || 0) - (Number(before.inputTokens) || 0), 777, 'the answered attempt was paid for');
  } finally {
    saveConfig({ dailyCallLimit: 300 });
  }
});
