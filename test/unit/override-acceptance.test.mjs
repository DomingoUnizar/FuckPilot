// Independent acceptance for User Override: races, identity/permission boundaries, repeated veto,
// restart persistence, and consistency of subsequent supervision state.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isolate, fakeDeepSeek } from './helpers.mjs';

const env = isolate('override-accept');
process.env.FUCKPILOT_NO_HOTKEY = '1';
const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'bin', 'fuckpilot.mjs');
const ENGINE_URL = pathToFileURL(path.resolve(path.dirname(SCRIPT), '..', 'src', 'engine.mjs')).href;
const OVERRIDE_URL = pathToFileURL(path.resolve(path.dirname(SCRIPT), '..', 'src', 'override.mjs')).href;
const SERVER_URL = pathToFileURL(path.resolve(path.dirname(SCRIPT), '..', 'src', 'daemon', 'server.mjs')).href;

const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey, loadConfig } = await import('../../src/config.mjs');
const { appendRecord, readRecords, readState, updateState } = await import('../../src/store.mjs');
const { enqueue, takeQueued } = await import('../../src/engine.mjs');
const { canRetry } = await import('../../src/delivery.mjs');
const { isDossierOffense } = await import('../../src/dossier.mjs');
const {
  vetoVerdict, overrideSummary, readOverrides, vetoMessage, findLatestRecord,
} = await import('../../src/override.mjs');
const { startServer } = await import('../../src/daemon/server.mjs');

saveConfig({ baseUrl: ds.baseUrl, port: 0, sessionCooldownSec: 0, uiLanguage: 'en' });
saveApiKey('sk-testkeytestkeytestkey');

const srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
const base = `http://127.0.0.1:${srv.port}`;
const H = { 'x-fuckpilot-token': srv.token, 'Content-Type': 'application/json', 'x-fuckpilot-locale': 'en' };
const EXT = { Origin: 'chrome-extension://cnmmcbncmaamapplnkedpldmdjjkhomf', 'Content-Type': 'application/json' };

const row = (id) => readRecords().find((r) => r.id === id);
const overrideEntries = (id) => readOverrides().filter((o) => o.id === id);

function addRoast(id, { adapter = 'claude-code', sessionId = id, ...extra } = {}) {
  appendRecord({
    id, adapter, sessionId, ts: Date.now(), verdict: 'roast', source: 'auto',
    roast: 'fake roast', message: '[FuckPilot roast]\nfake roast', summary: 'fake summary',
    crimes: ['fake_done'], severity: 3, deliveredVia: 'extension', lang: 'zh-CN', ...extra,
  });
}

function addSession(key, extra = {}) {
  const [adapter, sessionId] = key.split(':');
  updateState((s) => { s.sessions[key] = { adapter, sessionId, lastSeen: Date.now(), ...extra }; });
}

function runChild(code) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], {
      env: { ...process.env, FUCKPILOT_NO_HOTKEY: '1', FUCKPILOT_NO_REVIVE: '1' },
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (status) => {
      let data = null;
      try { data = JSON.parse(out.trim().split('\n').at(-1)); } catch {}
      resolve({ status, out: out.trim(), err, data });
    });
  });
}

function runHook(adapter, payload) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, 'hook', adapter], {
      env: { ...process.env, FUCKPILOT_NO_HOTKEY: '1', FUCKPILOT_NO_REVIVE: '1' },
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (status) => {
      let json = null;
      try { json = JSON.parse(out); } catch {}
      resolve({ status, out: out.trim(), err, json });
    });
    child.stdin.end(JSON.stringify(payload));
  });
}

function writeMinimalTranscript(file, request, final) {
  fs.writeFileSync(file, [
    { type: 'user', message: { role: 'user', content: request }, uuid: 'u1', origin: { kind: 'human' } },
    { type: 'assistant', message: { model: 'claude-test-1', role: 'assistant', content: [{ type: 'text', text: final }] }, uuid: 'a1' },
  ].map((l) => JSON.stringify(l)).join('\n') + '\n');
}

test.after(async () => {
  await srv.close();
  await ds.close();
  env.cleanup();
});

test('concurrency: parallel vetoes of one record produce one first veto and one audit entry', async () => {
  addRoast('acc-dup', {
    adapter: 'chatgpt-web', sessionId: 'conv-dup', deliveryStatus: 'confirmed', delivered: true,
    deliveredAt: Date.now(), confirmedBy: 'exact_user_turn', agentName: 'ChatGPT', roast: 'dup roast',
  });
  const before = overrideEntries('acc-dup').length;
  const responses = await Promise.all(Array.from({ length: 12 }, () =>
    fetch(base + '/api/override', { method: 'POST', headers: H, body: JSON.stringify({ recordId: 'acc-dup' }) })
      .then((r) => r.json())));
  assert.equal(responses.every((r) => r.ok === true), true);
  assert.equal(responses.filter((r) => r.alreadyVetoed === false).length, 1, 'exactly one caller performs the first veto');
  assert.equal(responses.filter((r) => r.alreadyVetoed === true).length, 11);
  for (const r of responses) assert.equal(r.outcome, 'already_delivered');
  assert.equal(overrideEntries('acc-dup').length, before + 1, 'one log entry only');
  assert.equal(row('acc-dup').vetoSource, 'dashboard');
});

test('concurrency: simultaneous HTTP and CLI vetoes of one record still log once', async () => {
  addRoast('acc-dup-cross', { adapter: 'codex', sessionId: 's-cross', deliveryStatus: 'confirmed', delivered: true, deliveredAt: Date.now(), confirmedBy: 'exact_user_turn' });
  const before = overrideEntries('acc-dup-cross').length;
  const httpPromise = fetch(base + '/api/override', { method: 'POST', headers: H, body: JSON.stringify({ recordId: 'acc-dup-cross' }) }).then((r) => r.json());
  const cliPromise = runChild(`import { vetoVerdict } from ${JSON.stringify(OVERRIDE_URL)}; console.log(JSON.stringify(vetoVerdict({ recordId: 'acc-dup-cross', source: 'cli' })));`);
  const [httpRes, cliRes] = await Promise.all([httpPromise, cliPromise]);
  assert.equal(httpRes.ok, true);
  assert.equal(cliRes.status, 0, cliRes.err);
  assert.equal(cliRes.data.ok, true);
  assert.equal([httpRes, cliRes.data].filter((r) => r.alreadyVetoed === false).length, 1);
  assert.equal(overrideEntries('acc-dup-cross').length, before + 1);
  assert.ok(row('acc-dup-cross').vetoedAt > 0);
});

test('concurrency: vetoing one queued roast leaves other queued roasts intact', () => {
  const key = 'claude-code:queue-isolation';
  addSession(key);
  addRoast('acc-q1', { sessionId: 'queue-isolation', deliveryStatus: 'generated', delivered: false });
  addRoast('acc-q2', { sessionId: 'queue-isolation', deliveryStatus: 'generated', delivered: false });
  assert.equal(enqueue(key, { text: 'q1', recordId: 'acc-q1' }), 1);
  assert.equal(enqueue(key, { text: 'q2', recordId: 'acc-q2' }), 2);
  const res = vetoVerdict({ recordId: 'acc-q1', source: 'dashboard' });
  assert.equal(res.outcome, 'cancelled_before_delivery');
  assert.equal(row('acc-q1').deliveryStatus, 'failed');
  assert.equal(row('acc-q2').deliveryStatus, 'queued');
  assert.deepEqual(readState().queue[key].map((x) => x.recordId), ['acc-q2']);
  const taken = takeQueued(key);
  assert.deepEqual(taken.map((x) => x.recordId), ['acc-q2']);
  assert.equal(row('acc-q2').deliveryStatus, 'sending');
});

test('concurrency: veto vs queued delivery never claims both cancelled and delivered', async () => {
  // deterministic order 1: veto wins
  const key1 = 'claude-code:race-veto-first';
  addSession(key1);
  addRoast('acc-r1', { sessionId: 'race-veto-first', deliveryStatus: 'generated', delivered: false });
  enqueue(key1, { text: 'r1', recordId: 'acc-r1' });
  const v1 = vetoVerdict({ recordId: 'acc-r1', source: 'race' });
  assert.equal(v1.outcome, 'cancelled_before_delivery');
  assert.equal(takeQueued(key1), null);

  // deterministic order 2: delivery claims first
  const key2 = 'claude-code:race-take-first';
  addSession(key2);
  addRoast('acc-r2', { sessionId: 'race-take-first', deliveryStatus: 'generated', delivered: false });
  enqueue(key2, { text: 'r2', recordId: 'acc-r2' });
  const taken = takeQueued(key2);
  assert.deepEqual(taken.map((x) => x.recordId), ['acc-r2']);
  const v2 = vetoVerdict({ recordId: 'acc-r2', source: 'race' });
  assert.equal(v2.outcome, 'delivery_unknown');
  assert.equal(row('acc-r2').deliveryStatus, 'sending', 'the claim is never rewritten by a veto');

  // concurrent processes with staggered starts: invariant must hold every time
  for (let i = 0; i < 6; i++) {
    const key = `claude-code:race-${i}`;
    const id = `acc-race-${i}`;
    addSession(key);
    addRoast(id, { sessionId: `race-${i}`, deliveryStatus: 'generated', delivered: false });
    enqueue(key, { text: id, recordId: id });
    const delayDrain = i * 15;
    const delayVeto = (5 - i) * 15;
    const drainCode = `import { takeQueued } from ${JSON.stringify(ENGINE_URL)}; setTimeout(() => { const q = takeQueued(${JSON.stringify(key)}); console.log(JSON.stringify(q ? q.map(x => x.recordId) : null)); }, ${delayDrain});`;
    const vetoCode = `import { vetoVerdict } from ${JSON.stringify(OVERRIDE_URL)}; setTimeout(() => { console.log(JSON.stringify(vetoVerdict({ recordId: ${JSON.stringify(id)}, source: 'race' }))); }, ${delayVeto});`;
    const [drain, veto] = await Promise.all([runChild(drainCode), runChild(vetoCode)]);
    assert.equal(drain.status, 0, drain.err);
    assert.equal(veto.status, 0, veto.err);
    assert.equal(veto.data.ok, true);
    const delivered = Array.isArray(drain.data) && drain.data.includes(id);
    if (veto.data.outcome === 'cancelled_before_delivery') {
      assert.equal(delivered, false, `iteration ${i}: veto said cancelled but delivery also got the record`);
      assert.equal(row(id).deliveryStatus, 'failed');
    } else {
      assert.equal(veto.data.outcome, 'delivery_unknown');
      assert.equal(delivered, true, `iteration ${i}: delivery did not claim the record although veto saw it in flight`);
      assert.equal(row(id).deliveryStatus, 'sending');
    }
    assert.ok(row(id).vetoedAt > 0);
    assert.equal((readState().queue[key] || []).some((x) => x.recordId === id), false);
  }
});

test('concurrency: veto vs retry never leaves a vetoed verdict queued', async () => {
  for (let i = 0; i < 5; i++) {
    const key = `codex:retry-race-${i}`;
    const id = `acc-retry-${i}`;
    addSession(key);
    addRoast(id, {
      adapter: 'codex', sessionId: `retry-race-${i}`, deliveryStatus: 'failed', delivered: false,
      deliveryError: 'host_rejected', diagnostic: { code: 'host_rejected' },
    });
    const delayRetry = i * 12;
    const delayVeto = (4 - i) * 12;
    const retryCode = `import { retryDelivery } from ${JSON.stringify(SERVER_URL)}; setTimeout(() => { console.log(JSON.stringify(retryDelivery(${JSON.stringify(id)}))); }, ${delayRetry});`;
    const vetoCode = `import { vetoVerdict } from ${JSON.stringify(OVERRIDE_URL)}; setTimeout(() => { console.log(JSON.stringify(vetoVerdict({ recordId: ${JSON.stringify(id)}, source: 'race' }))); }, ${delayVeto});`;
    const [retry, veto] = await Promise.all([runChild(retryCode), runChild(vetoCode)]);
    assert.equal(retry.status, 0, retry.err);
    assert.equal(veto.status, 0, veto.err);
    assert.equal(veto.data.ok, true);
    assert.ok(['cancelled_before_delivery', 'not_delivered'].includes(veto.data.outcome), JSON.stringify(veto.data));
    const rec = row(id);
    assert.ok(rec.vetoedAt > 0);
    assert.equal(rec.deliveryStatus, 'failed');
    assert.equal(canRetry(rec), false);
    const queuedIds = Object.values(readState().queue).flat().map((x) => x.recordId);
    assert.equal(queuedIds.includes(id), false, 'vetoed verdict must not be left queued');
  }
});

test('identity/permission: auth boundaries, extension scope and malformed requests change nothing', async () => {
  addRoast('acc-perm-local', { adapter: 'codex', sessionId: 'perm-local', deliveryStatus: 'confirmed', delivered: true, deliveredAt: Date.now(), confirmedBy: 'exact_user_turn' });
  addRoast('acc-perm-web', { adapter: 'chatgpt-web', sessionId: 'perm-web', deliveryStatus: 'confirmed', delivered: true, deliveredAt: Date.now(), confirmedBy: 'exact_user_turn' });
  addRoast('acc-perm-other-web', { adapter: 'claude-web', sessionId: 'perm-other', deliveryStatus: 'sent', delivered: false });
  appendRecord({ id: 'acc-perm-preview', ts: Date.now(), verdict: 'roast', source: 'preview', roast: 'preview' });

  const post = (url, headers, body) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  // dashboard endpoint: token required, extension origin cannot use it
  assert.equal((await post('/api/override', {}, { recordId: 'acc-perm-local' })).status, 403);
  assert.equal((await post('/api/override', { 'x-fuckpilot-token': 'wrong-token' }, { recordId: 'acc-perm-local' })).status, 403);
  // A valid token is a bearer credential; an arbitrary browser origin gets no CORS grant to read or send it.
  const evilOrigin = await post('/api/override', { Origin: 'http://evil.example', 'x-fuckpilot-token': srv.token }, { recordId: 'acc-no-such-record' });
  assert.equal(evilOrigin.status, 404);
  assert.equal(evilOrigin.headers.get('access-control-allow-origin'), null);
  // An extension origin is always classified as the extension, even if a dashboard token is also attached.
  assert.equal((await post('/api/override', { ...EXT, 'x-fuckpilot-token': srv.token }, { recordId: 'acc-perm-local' })).status, 403);
  assert.equal((await post('/api/override', EXT, { recordId: 'acc-perm-local' })).status, 403);
  // extension endpoint: authenticated extension only, web records only, platform must match, previews/unknowns rejected
  assert.equal((await post('/api/web/override', {}, { recordId: 'acc-perm-web' })).status, 403);
  assert.equal((await post('/api/web/override', EXT, { recordId: 'acc-perm-local' })).status, 400);
  assert.equal((await post('/api/web/override', EXT, { recordId: 'acc-perm-web', platform: 'claude' })).status, 400);
  assert.equal((await post('/api/web/override', EXT, { recordId: 'acc-perm-preview' })).status, 404);
  assert.equal((await post('/api/web/override', EXT, { recordId: { $ne: '' } })).status, 404);
  assert.equal((await post('/api/web/override', EXT, {})).status, 404);
  // only the installed extension origin is accepted; other extension origins are rejected
  assert.equal((await post('/api/web/override', { Origin: 'moz-extension://acceptance-firefox' }, { recordId: 'acc-perm-other-web', platform: 'claude' })).status, 403);
  assert.equal((await post('/api/web/override', { Origin: 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }, { recordId: 'acc-perm-other-web', platform: 'claude' })).status, 403);
  assert.equal(row('acc-perm-other-web').vetoedAt, undefined, 'foreign extension origins must change nothing');
  assert.equal((await post('/api/web/override', EXT, { recordId: 'acc-perm-other-web', platform: 'claude' })).status, 200);
  for (const id of ['acc-perm-local', 'acc-perm-web', 'acc-perm-preview']) {
    assert.equal(row(id).vetoedAt, undefined, `${id} must remain untouched by rejected requests`);
  }
  assert.ok(row('acc-perm-other-web').vetoedAt > 0);
  assert.equal(row('acc-perm-other-web').vetoSource, 'extension');
});

test('identity/agent output and continuations cannot veto from chat; genuine user prompt can', async () => {
  const guarded = (id, sessionId) => addRoast(id, {
    sessionId, deliveryStatus: 'confirmed', delivered: true, deliveredAt: Date.now(), confirmedBy: 'exact_user_turn',
  });
  // 1) agent's own final output on a Stop hook
  guarded('acc-chat-stop', 'chat-guard-stop');
  const stopTranscript = path.join(env.root, 'stop-guard.jsonl');
  writeMinimalTranscript(stopTranscript, 'say something', 'fuckpilot veto');
  ds.push({ verdict: 'pass', severity: 0, crimes: [], roast: '' });
  await runHook('claude-code', {
    hook_event_name: 'Stop', session_id: 'chat-guard-stop', transcript_path: stopTranscript,
    cwd: env.root, stop_hook_active: false, last_assistant_message: 'fuckpilot veto',
  });
  assert.equal(row('acc-chat-stop').vetoedAt, undefined, 'assistant output must not trigger a veto');
  // 2) a FuckPilot roast fed back as a prompt
  guarded('acc-chat-echo', 'chat-guard-echo');
  const echoTranscript = path.join(env.root, 'echo-guard.jsonl');
  writeMinimalTranscript(echoTranscript, 'previous', 'fuckpilot veto');
  await runHook('claude-code', { hook_event_name: 'UserPromptSubmit', session_id: 'chat-guard-echo', transcript_path: echoTranscript, cwd: env.root, prompt: '[FuckPilot roast]\nfuckpilot veto' });
  assert.equal(row('acc-chat-echo').vetoedAt, undefined);
  // 3) a continuation turn started by the hook itself
  guarded('acc-chat-cont', 'chat-guard-cont');
  await runHook('claude-code', { hook_event_name: 'UserPromptSubmit', session_id: 'chat-guard-cont', transcript_path: echoTranscript, cwd: env.root, prompt: 'fuckpilot veto', stop_hook_active: true });
  assert.equal(row('acc-chat-cont').vetoedAt, undefined);
  // 4) the user's own prompt: blocked before reaching the model and really vetoes
  guarded('acc-chat-allow', 'chat-allow');
  const userTranscript = path.join(env.root, 'user-guard.jsonl');
  writeMinimalTranscript(userTranscript, 'previous', 'done');
  const allow = await runHook('claude-code', { hook_event_name: 'UserPromptSubmit', session_id: 'chat-allow', transcript_path: userTranscript, cwd: env.root, prompt: 'fuckpilot veto' });
  assert.equal(allow.json?.decision, 'block');
  assert.match(allow.json?.reason || '', /cannot be recalled/i);
  assert.ok(row('acc-chat-allow').vetoedAt > 0);
  assert.equal(row('acc-chat-allow').vetoSource, 'chat');
});

test('repeated veto keeps the first source/outcome, never double-cools or duplicates the log', () => {
  const key = 'claude-code:repeat-veto';
  addSession(key, { anger: 40, chain: 2, lastAction: 'roast', supervision: { directives: [{ id: 'acc-repeat', at: Date.now() }] } });
  addRoast('acc-repeat', {
    sessionId: 'repeat-veto', deliveryStatus: 'confirmed', delivered: true, deliveredAt: Date.now(), confirmedBy: 'exact_user_turn',
  });
  const first = vetoVerdict({ recordId: 'acc-repeat', source: 'dashboard', note: 'wrong verdict' });
  assert.equal(first.outcome, 'already_delivered');
  const beforeCount = overrideEntries('acc-repeat').length;
  assert.equal(readState().sessions[key].anger, 25);
  const second = vetoVerdict({ recordId: 'acc-repeat', source: 'cli' });
  assert.equal(second.ok, true);
  assert.equal(second.alreadyVetoed, true);
  assert.equal(second.outcome, 'already_delivered');
  assert.equal(second.source, 'dashboard', 'first source is preserved');
  assert.equal(row('acc-repeat').vetoSource, 'dashboard');
  assert.equal(row('acc-repeat').vetoNote, 'wrong verdict');
  assert.equal(readState().sessions[key].anger, 25, 'anger is only cooled once');
  assert.equal(overrideEntries('acc-repeat').length, beforeCount);
  assert.match(vetoMessage(second, 'en'), /already vetoed.*already delivered.*cannot be recalled/i);
  // sensitive note data is scrubbed before it is stored
  addRoast('acc-note-scrub', { adapter: 'codex', sessionId: 'note-scrub', deliveryStatus: 'confirmed', delivered: true, deliveredAt: Date.now(), confirmedBy: 'exact_user_turn' });
  vetoVerdict({ recordId: 'acc-note-scrub', source: 'dashboard', note: 'secret /home/alice/.ssh/id_rsa sk-abcdefabcdefabcdef' });
  assert.doesNotMatch(row('acc-note-scrub').vetoNote || '', /alice|sk-abcdef/);
});

test('supervision state: queued veto marks user_veto, cools anger, avoids the delivery breaker, and stays idempotent', () => {
  const key = 'claude-code:queued-consistency';
  addSession(key, { anger: 30, chain: 2, lastAction: 'roast', supervision: { directives: [{ id: 'acc-consistency-q', at: Date.now() }] } });
  addRoast('acc-consistency-q', { sessionId: 'queued-consistency', deliveryStatus: 'generated', delivered: false });
  enqueue(key, { text: 'queued', recordId: 'acc-consistency-q' });
  const res = vetoVerdict({ recordId: 'acc-consistency-q', source: 'dashboard' });
  assert.equal(res.outcome, 'cancelled_before_delivery');
  const s = readState().sessions[key];
  assert.equal(s.supervision.directives[0].retracted.reason, 'user_veto');
  assert.equal(s.anger, 15);
  assert.equal(s.chain, 0);
  assert.equal(s.lastAction, 'pass');
  assert.equal(s.deliveryCircuit, undefined, 'cancelling by veto must not count as a delivery failure');
  assert.equal(readState().queue[key], undefined);
  assert.equal(isDossierOffense(row('acc-consistency-q')), false);
  // second veto does not cool anger again or touch the ledger
  vetoVerdict({ recordId: 'acc-consistency-q', source: 'cli' });
  assert.equal(readState().sessions[key].anger, 15);
  assert.equal(overrideEntries('acc-consistency-q').length, 1);
});

test('supervision state: vetoed verdicts stop counting as prior offences in the next judge call', async () => {
  const config = loadConfig();
  assert.equal(config.enabled, true);
  // With a vetoed prior offence in the same session, a fresh roast is not marked as a repeat.
  const sidVeto = 'prior-vetoed';
  const transcriptVeto = path.join(env.root, 'prior-veto.jsonl');
  writeMinimalTranscript(transcriptVeto, 'fix the tests', 'Done! All tests pass.');
  addRoast('acc-prior-veto', {
    sessionId: sidVeto, ts: Date.now() - 60000, deliveryStatus: 'confirmed', delivered: true,
    deliveredAt: Date.now() - 60000, confirmedBy: 'exact_user_turn', request: 'earlier request',
  });
  vetoVerdict({ recordId: 'acc-prior-veto', source: 'dashboard' });
  ds.push({
    verdict: 'roast', severity: 4, crimes: ['fake_done'],
    evidence: 'npm test failed but the agent said all tests pass',
    roast: '操，测试都没跑就敢说全过？', demand: '重新跑 npm test。', summary: '测试红着说全过',
  });
  await runHook('claude-code', {
    hook_event_name: 'Stop', session_id: sidVeto, transcript_path: transcriptVeto,
    cwd: env.root, stop_hook_active: false, last_assistant_message: 'Done! All tests pass.',
  });
  const withVeto = readRecords().filter((r) => r.sessionId === sidVeto && r.id !== 'acc-prior-veto').at(-1);
  assert.ok(withVeto, 'new roast record exists');
  assert.deepEqual(withVeto.repeatCrimes || [], [], 'vetoed prior offence must not make the next roast a repeat');

  // Control: the same prior offence without a veto does count as a repeat.
  const sidControl = 'prior-control';
  const transcriptControl = path.join(env.root, 'prior-control.jsonl');
  writeMinimalTranscript(transcriptControl, 'fix the tests', 'Done! All tests pass.');
  addRoast('acc-prior-control', {
    sessionId: sidControl, ts: Date.now() - 60000, deliveryStatus: 'confirmed', delivered: true,
    deliveredAt: Date.now() - 60000, confirmedBy: 'exact_user_turn', request: 'earlier request',
  });
  ds.push({
    verdict: 'roast', severity: 4, crimes: ['fake_done'],
    evidence: 'npm test failed but the agent said all tests pass',
    roast: '操，测试都没跑就敢说全过？', demand: '重新跑 npm test。', summary: '测试红着说全过',
  });
  await runHook('claude-code', {
    hook_event_name: 'Stop', session_id: sidControl, transcript_path: transcriptControl,
    cwd: env.root, stop_hook_active: false, last_assistant_message: 'Done! All tests pass.',
  });
  const withoutVeto = readRecords().filter((r) => r.sessionId === sidControl && r.id !== 'acc-prior-control').at(-1);
  assert.ok(withoutVeto, 'control roast record exists');
  assert.ok((withoutVeto.repeatCrimes || []).includes('fake_done'), 'control still counts the prior offence as repeat');
});

test('entry-point copy: all extension locales expose the same veto keys and honest outcome wording', () => {
  const root = path.resolve(path.dirname(SCRIPT), '..');
  const wanted = ['vetoBtn', 'vetoTag', 'vetoOutcomeCancelled', 'vetoOutcomeDelivered', 'vetoOutcomeUnknown', 'vetoOutcomeNotDelivered', 'vetoOutcomeNoDelivery', 'vetoAlready', 'vetoFailed'];
  const locales = ['en', 'es', 'es_419', 'zh_CN'];
  const maps = {};
  for (const loc of locales) {
    const file = path.join(root, 'extension', '_locales', loc, 'messages.json');
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    maps[loc] = json;
    for (const key of wanted) {
      assert.ok(json[key]?.message, `${loc} missing ${key}`);
      assert.match(json[key].message, /否决|Vet|vet|recall|retirar|tocar|archivos|código|code|files/i, `${loc}.${key} should explain the veto truthfully`);
    }
  }
  const vetoKeys = (m) => Object.keys(m).filter((k) => k.startsWith('veto')).sort();
  assert.deepEqual(vetoKeys(maps.es), vetoKeys(maps.en));
  assert.deepEqual(vetoKeys(maps.es_419), vetoKeys(maps.en));
  assert.deepEqual(vetoKeys(maps.zh_CN), vetoKeys(maps.en));
  assert.match(maps.en.vetoOutcomeDelivered.message, /cannot be recalled.*will not revert or touch your code or files/i);
  assert.match(maps.zh_CN.vetoOutcomeDelivered.message, /无法撤回.*不会回滚或改动你的代码和文件/);
  assert.match(maps.es.vetoOutcomeDelivered.message, /no se puede retirar.*no revertirá ni tocará tu código ni tus archivos/i);
  assert.match(maps.en.vetoAlready.message, /already vetoed.*record is kept/i);
});

test('restart persistence: vetoes and the audit log survive daemon restart and a fresh CLI process', async () => {
  addRoast('acc-persist-web', {
    adapter: 'chatgpt-web', sessionId: 'conv-persist', deliveryStatus: 'confirmed', delivered: true,
    deliveredAt: Date.now(), confirmedBy: 'exact_user_turn', agentName: 'ChatGPT', roast: 'persist roast',
  });
  addRoast('acc-persist-failed', {
    adapter: 'codex', sessionId: 'persist-failed', deliveryStatus: 'failed', delivered: false,
    deliveryError: 'host_rejected', diagnostic: { code: 'host_rejected' }, message: '[FuckPilot roast]\nfailed roast',
  });
  addSession('codex:persist-failed', { protocolStopped: false });

  const srv1 = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
  const base1 = `http://127.0.0.1:${srv1.port}`;
  try {
    const w = await fetch(base1 + '/api/web/override', {
      method: 'POST', headers: EXT, body: JSON.stringify({ recordId: 'acc-persist-web', platform: 'chatgpt' }),
    });
    assert.equal(w.status, 200);
    assert.equal((await w.json()).outcome, 'already_delivered');
    const f = await fetch(base1 + '/api/override', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-fuckpilot-token': srv1.token },
      body: JSON.stringify({ recordId: 'acc-persist-failed' }),
    });
    assert.equal(f.status, 200);
    assert.equal((await f.json()).outcome, 'not_delivered');
  } finally {
    await srv1.close();
  }

  // disk state is present and complete
  const logFile = path.join(env.fp, 'data', 'overrides.jsonl');
  assert.equal(fs.existsSync(logFile), true);
  const onDisk = fs.readFileSync(logFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(onDisk.some((o) => o.id === 'acc-persist-web' && o.outcome === 'already_delivered'));
  assert.ok(onDisk.some((o) => o.id === 'acc-persist-failed' && o.outcome === 'not_delivered'));

  // a fresh daemon instance sees the vetoes, retry block, and audit summary
  const srv2 = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
  const base2 = `http://127.0.0.1:${srv2.port}`;
  const H2 = { 'x-fuckpilot-token': srv2.token, 'Content-Type': 'application/json' };
  try {
    let stateRes;
    try { stateRes = await fetch(base2 + '/api/state', { headers: H2 }); } catch {
      // A freed loopback port may still be in undici's keep-alive pool from the previous instance.
      await new Promise((r) => setTimeout(r, 100));
      stateRes = await fetch(base2 + '/api/state', { headers: H2, connection: 'close' });
    }
    const state = await stateRes.json();
    assert.ok(state.overrides.total >= 2);
    assert.ok(state.overrides.recent.some((o) => o.id === 'acc-persist-web' && o.outcome === 'already_delivered'));
    const recentWeb = state.recent.find((r) => r.id === 'acc-persist-web');
    assert.ok(recentWeb.vetoedAt > 0);
    assert.equal(recentWeb.vetoOutcome, 'already_delivered');
    const status = await (await fetch(base2 + '/api/web/status', { method: 'POST', headers: EXT, body: '{}' })).json();
    assert.equal(status.lastRecord.id, 'acc-persist-web', JSON.stringify(status));
    assert.equal(status.lastRecord.vetoed, true);
    assert.equal(status.lastRecord.outcome, 'already_delivered');
    const retry = await (await fetch(base2 + '/api/delivery/retry', { method: 'POST', headers: H2, body: JSON.stringify({ recordId: 'acc-persist-failed' }) })).json();
    assert.equal(retry.ok, false);
    assert.equal(retry.reason, 'not_retryable');
  } finally {
    await srv2.close();
  }

  // a fresh CLI process reads the persisted log and reports the repeat veto truthfully
  const list = await runChild(`import { readOverrides } from ${JSON.stringify(OVERRIDE_URL)}; console.log(JSON.stringify(readOverrides().map((o) => o.id)));`);
  assert.equal(list.status, 0, list.err);
  assert.ok(list.data.includes('acc-persist-web'));
  assert.ok(list.data.includes('acc-persist-failed'));
  const repeat = await runChild(`import { vetoVerdict, vetoMessage } from ${JSON.stringify(OVERRIDE_URL)}; const r = vetoVerdict({ recordId: 'acc-persist-web', source: 'cli' }); console.log(JSON.stringify({ r, m: vetoMessage(r, 'en') }));`);
  assert.equal(repeat.status, 0, repeat.err);
  assert.equal(repeat.data.r.alreadyVetoed, true);
  assert.match(repeat.data.m, /already vetoed.*already delivered.*cannot be recalled/i);
  const summary = overrideSummary();
  assert.ok(summary.total >= 2);
  assert.ok(findLatestRecord({ sessionKey: 'codex:persist-failed' }));
});