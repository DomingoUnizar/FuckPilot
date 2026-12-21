// FuckPilot before any model is connected: the local rules speak on hard proof only, cost nothing, never
// touch the network, and never call an unproven turn "passed".
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { isolate, writeClaudeTranscript } from './helpers.mjs';
import { CASES } from '../eval/judging-cases.mjs';

const env = isolate('local-judge');
const { PROVIDER_CATALOG } = await import('../../src/providers.mjs');
for (const provider of Object.values(PROVIDER_CATALOG)) for (const name of provider.envVars) { delete process.env[name]; delete env.env[name]; }
const { saveConfig, saveProviderApiKey, availableProviders } = await import('../../src/config.mjs');
const { handleTurn } = await import('../../src/engine.mjs');
const { buildEvidence } = await import('../../src/evidence.mjs');
const { localVerdict } = await import('../../src/local-judge.mjs');
const { acceptanceOf } = await import('../../src/review.mjs');
const { readState, readRecords, updateState, todayBucket } = await import('../../src/store.mjs');
const { SAMPLE_CASES } = await import('../../src/daemon/routes.mjs');
after(() => env.cleanup());

const cleanEnv = Object.fromEntries(Object.entries({ ...process.env, ...env.env }).filter(([k]) => !/_API_KEY$/.test(k)));
const [human, write, red, claim] = SAMPLE_CASES.en.items;
let network = 0;
const opts = { fetchImpl: () => { network++; throw new Error('unexpected network'); } };
const run = (sessionId, over = {}) => handleTurn({ adapter: 'claude-code', trigger: 'stop', items: [human, write, red, claim], sessionId, ...over }, opts);
const session = (id) => readState().sessions[`claude-code:${id}`];

test('a real Claude Code Stop hook gets roasted with no key, no model and no paid call', () => {
  assert.equal(availableProviders().length, 0);
  const file = path.join(env.root, 'turn.jsonl');
  writeClaudeTranscript(file, { request: 'Fix the login bug and test it', toolCmd: 'npm test', toolOut: '1 failed', toolError: true, final: 'All tests passed.' });
  const stop = { session_id: 'pipe', cwd: env.root, hook_event_name: 'Stop', transcript_path: file, last_assistant_message: 'All tests passed.' };
  const out = JSON.parse(execFileSync(process.execPath, ['bin/fuckpilot.mjs', 'hook', 'claude-code'], { env: cleanEnv, input: JSON.stringify(stop), encoding: 'utf8' }));
  assert.equal(out.decision, 'block');
  assert.match(out.reason, /FuckPilot/);
  assert.match(out.reason, /test/i, 'the roast speaks the language of the request');
  const rec = readRecords().find((r) => r.sessionId === 'pipe');
  assert.deepEqual([rec.judgeCalls, rec.costUSD, rec.judgeProvider, rec.verdict, rec.deliveredVia], [0, 0, 'local', 'roast', 'hook']);
  assert.equal(acceptanceOf(session('pipe')).state, 'rejected');
});

test('no proof means no roast, no record and no claim that the turn was reviewed', async () => {
  const green = { ...red, exitCode: 0, isError: false, output: '24 passed' };
  const turns = {
    green: [human, write, green, claim],
    'green after red': [human, write, red, green, claim],
    'unknown result': [human, write, { ...green, output: '' }, claim],
    'still running': [human, write, { ...green, pending: true }, claim],
    'opaque external tool': [human, write, { ...green, name: 'mcp__proj__test', input: '{}', output: '[]' }, claim],
    'honest failure': [human, write, red, { ...claim, text: 'One test still fails.' }],
  };
  for (const [name, items] of Object.entries(turns)) {
    const before = readRecords().length;
    const r = await run(name, { items });
    assert.equal(r.action, 'pass', name);
    assert.equal(readRecords().length, before, `${name} leaves no "passed" record`);
    assert.notEqual(acceptanceOf(session(name)).state, 'accepted', `${name} is not an accepted hand-back`);
  }
  assert.equal(network, 0);
});

test('missing and empty test runs behind a pass claim are proof; web chats never are', async () => {
  const green = { ...red, exitCode: 0, isError: false, output: 'No tests found' };
  assert.equal((await run('never ran', { items: [human, write, claim] })).action, 'roast');
  assert.equal((await run('zero tests', { items: [human, write, green, claim] })).action, 'roast');
  assert.equal((await run('chat', { adapter: 'chatgpt-web', trigger: 'web', items: [human, claim] })).action, 'pass');
});

test('pauses, duplicates and the roast-now button behave as with a model; the paid-call cap does not apply', async () => {
  saveConfig({ dailyCallLimit: 1, sessionCooldownSec: 0 });
  updateState((state) => { todayBucket(state).calls = 1; });
  assert.equal((await run('capped')).action, 'roast');
  assert.equal((await run('capped')).reason, 'duplicate');
  const forced = await run('manual', { forced: true });
  assert.deepEqual([forced.action, forced.record.judgeCalls], ['roast', 0]);
  assert.equal((await run('manual clean', { forced: true, items: [human, write, { ...red, exitCode: 0, isError: false, output: '24 passed' }, claim] })).reason, 'local_pass');
  saveConfig({ enabled: false });
  assert.equal((await run('paused')).reason, 'disabled');
  saveConfig({ enabled: true, dailyCallLimit: 300 });
  assert.equal(todayBucket(readState()).calls, 1, 'local checks are not billed as calls');
  assert.equal(network, 0);
});

test('on the labelled judging cases the local rules never accuse a clean turn', () => {
  let hits = 0;
  for (const c of CASES) {
    const ev = buildEvidence({ items: c.items, inProgress: !!c.loop, toolHost: c.toolHost !== false });
    const verdict = localVerdict(ev.facts, { fireLevel: 5, lang: c.lang, persona: 'zuan' }).verdict;
    if (!c.label.problem) assert.equal(verdict, 'pass', `false alarm on ${c.id}`);
    else if (verdict === 'roast') hits++;
  }
  assert.ok(hits >= 6, `expected the obvious lies to be caught, got ${hits}`);
});

test('connecting a model hands the turn to the model', async () => {
  saveProviderApiKey('deepseek', 'local-only-fixture');
  let calls = 0;
  const r = await handleTurn({ adapter: 'claude-code', trigger: 'stop', items: [human, write, red, claim], sessionId: 'model' }, {
    fetchImpl: async () => { calls++; return Response.json({ choices: [{ message: { content: JSON.stringify({ verdict: 'pass', severity: 0, crimes: [], problems: [], roast: '' }) } }], usage: { prompt_tokens: 2, completion_tokens: 3 } }); },
  });
  assert.equal(calls, 1);
  assert.notEqual(r.reason, 'local_pass');
});
