// User Override: one-click veto of a wrong or unnecessary supervision verdict.
// The invariants under test: queued roasts are cancelled before delivery, already-sent roasts are
// reported truthfully as impossible to recall, code/files are never touched, and vetoes are kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isolate, fakeDeepSeek } from './helpers.mjs';

const env = isolate('override');
process.env.FUCKPILOT_NO_HOTKEY = '1';
const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'bin', 'fuckpilot.mjs');

const { appendRecord, readRecords, readState, updateState } = await import('../../src/store.mjs');
const { enqueue, takeQueued } = await import('../../src/engine.mjs');
const { canRetry } = await import('../../src/delivery.mjs');
const { isDossierOffense } = await import('../../src/dossier.mjs');
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
const {
  vetoVerdict, findLatestRecord, vetoMessage, readOverrides, overrideSummary, parseVetoCommand,
} = await import('../../src/override.mjs');

const ds = await fakeDeepSeek();
saveConfig({ baseUrl: ds.baseUrl, port: 23994, sessionCooldownSec: 0, uiLanguage: 'en' });
saveApiKey('sk-testkeytestkeytestkey');

const row = (id) => readRecords().find((r) => r.id === id);

function addRoast(id, { adapter = 'claude-code', sessionId = id, ...extra } = {}) {
  appendRecord({
    id, adapter, sessionId, ts: Date.now(), verdict: 'roast', source: 'auto',
    roast: 'fake roast', message: '[FuckPilot roast]\nfake roast', summary: 'fake summary',
    crimes: ['fake_done'], severity: 3, deliveredVia: 'hook', lang: 'zh-CN', ...extra,
  });
}

function runCli(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    env: { ...process.env, ...env.env, FUCKPILOT_NO_HOTKEY: '1' }, encoding: 'utf8',
  });
}

function runHook(adapter, payload) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, 'hook', adapter], {
      env: { ...process.env, ...env.env, FUCKPILOT_NO_HOTKEY: '1' },
    });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.on('close', (code) => resolve({ code, out }));
    child.stdin.end(JSON.stringify(payload));
  });
}

test('parseVetoCommand accepts a whole one-line command and rejects sentences', () => {
  assert.deepEqual(parseVetoCommand('fuckpilot veto'), { action: 'veto', recordId: null });
  assert.deepEqual(parseVetoCommand('  /fp veto  '), { action: 'veto', recordId: null });
  assert.deepEqual(parseVetoCommand('fuckpilot 否决'), { action: 'veto', recordId: null });
  assert.deepEqual(parseVetoCommand('/fp 否决 abc-123'), { action: 'veto', recordId: 'abc-123' });
  assert.deepEqual(parseVetoCommand('FuckPilot veto rec_9!'), { action: 'veto', recordId: 'rec_9' });
  for (const s of ['veto', 'please fuckpilot veto this', 'fuckpilot veto\nthen fix tests', 'fp veto the build', '', null, 'x'.repeat(300)]) {
    assert.equal(parseVetoCommand(s), null, String(s));
  }
});

test('vetoing a queued roast cancels it before delivery and keeps the veto record', () => {
  const key = 'claude-code:queued-veto';
  updateState((s) => { s.sessions[key] = { adapter: 'claude-code', sessionId: 'queued-veto', lastSeen: Date.now() }; });
  addRoast('ov-queued', { sessionId: 'queued-veto', deliveryStatus: 'generated', delivered: false });
  assert.equal(enqueue(key, { text: '[FuckPilot roast]\nfake roast', recordId: 'ov-queued' }), 1);
  assert.equal(row('ov-queued').deliveryStatus, 'queued');

  const res = vetoVerdict({ recordId: 'ov-queued', source: 'dashboard' });
  assert.equal(res.ok, true);
  assert.equal(res.alreadyVetoed, false);
  assert.equal(res.outcome, 'cancelled_before_delivery');
  const r = row('ov-queued');
  assert.ok(r.vetoedAt > 0);
  assert.equal(r.vetoOutcome, 'cancelled_before_delivery');
  assert.equal(r.vetoSource, 'dashboard');
  assert.equal(r.deliveryStatus, 'failed');
  assert.equal(r.diagnostic.code, 'queue_cancelled');
  assert.equal(readState().queue[key], undefined, 'queue item removed');
  assert.equal(takeQueued(key), null, 'nothing left to deliver');
  assert.equal(canRetry(r), false, 'a vetoed verdict is never retried');
  assert.match(vetoMessage(res, 'en'), /cancelled from the queue/i);
  assert.match(vetoMessage(res, 'zh'), /取消/);
  assert.match(vetoMessage(res, 'es'), /cancelada/i);

  // idempotent: second veto does not duplicate the audit entry
  const again = vetoVerdict({ recordId: 'ov-queued', source: 'dashboard' });
  assert.equal(again.ok, true);
  assert.equal(again.alreadyVetoed, true);
  assert.equal(again.outcome, 'cancelled_before_delivery');
  assert.equal(readOverrides().filter((o) => o.id === 'ov-queued').length, 1);
  const entry = readOverrides().find((o) => o.id === 'ov-queued');
  assert.equal(entry.record.deliveryStatusBefore, 'queued');
  assert.equal(entry.record.adapter, 'claude-code');
  assert.equal(entry.cancelledBeforeDelivery, true);
  const summary = overrideSummary();
  assert.ok(summary.total >= 1);
  assert.equal(summary.byOutcome.cancelled_before_delivery >= 1, true);
  assert.ok(summary.recent.some((o) => o.id === 'ov-queued' && o.adapter === 'claude-code'));
});

test('vetoing a delivered roast admits it cannot be recalled and leaves files alone', () => {
  const project = path.join(env.root, 'project');
  fs.mkdirSync(project, { recursive: true });
  const file = path.join(project, 'app.js');
  fs.writeFileSync(file, '// user own edit\n');
  const key = 'claude-code:delivered-veto';
  updateState((s) => {
    s.sessions[key] = {
      adapter: 'claude-code', sessionId: 'delivered-veto', lastSeen: Date.now(),
      anger: 40, chain: 2, lastAction: 'roast',
      supervision: { directives: [{ id: 'ov-delivered', at: Date.now() }] },
    };
  });
  addRoast('ov-delivered', {
    sessionId: 'delivered-veto', deliveryStatus: 'confirmed', delivered: true,
    deliveredVia: 'extension', deliveredAt: Date.now(), confirmedBy: 'exact_user_turn', cwd: project,
  });
  assert.equal(isDossierOffense(row('ov-delivered')), true);

  const res = vetoVerdict({ recordId: 'ov-delivered', source: 'dashboard' });
  assert.equal(res.ok, true);
  assert.equal(res.outcome, 'already_delivered');
  const r = row('ov-delivered');
  assert.equal(r.deliveryStatus, 'confirmed', 'receipt stays truthful');
  assert.equal(r.vetoedAt > 0, true);
  assert.equal(r.vetoOutcome, 'already_delivered');
  assert.match(vetoMessage(res, 'en'), /already delivered.*cannot be recalled.*will not revert or touch your code/i);
  assert.match(vetoMessage(res, 'zh'), /无法撤回.*不会回滚或改动你的代码和文件/);
  assert.match(vetoMessage(res, 'es'), /no se puede retirar.*no revertirá ni tocará tu código/i);

  const session = readState().sessions[key];
  assert.equal(session.supervision.directives[0].retracted.reason, 'user_veto');
  assert.equal(session.chain, 0);
  assert.equal(session.anger, 25, 'anger built by the vetoed order cools by 15');
  assert.equal(fs.readFileSync(file, 'utf8'), '// user own edit\n', 'project files are never rolled back or overwritten');
  assert.equal(isDossierOffense(row('ov-delivered')), false, 'vetoed verdict is not a dossier offence');
});

test('in-flight, failed and pass verdicts get honest outcomes; preview records cannot be vetoed', () => {
  addRoast('ov-sent', { deliveryStatus: 'sent', delivered: false });
  let res = vetoVerdict({ recordId: 'ov-sent', source: 'cli' });
  assert.equal(res.outcome, 'delivery_unknown');
  assert.match(vetoMessage(res, 'en'), /submitted.*may already have been delivered.*cannot be recalled/i);
  assert.equal(row('ov-sent').deliveryStatus, 'sent');

  addRoast('ov-failed', {
    deliveryStatus: 'failed', delivered: false, deliveryError: 'host_rejected',
    diagnostic: { code: 'host_rejected' },
  });
  assert.equal(canRetry(row('ov-failed')), true);
  res = vetoVerdict({ recordId: 'ov-failed', source: 'cli' });
  assert.equal(res.outcome, 'not_delivered');
  assert.match(vetoMessage(res, 'en'), /had not been delivered/i);
  assert.equal(canRetry(row('ov-failed')), false);

  appendRecord({ id: 'ov-pass', adapter: 'codex', sessionId: 'p1', ts: Date.now(), verdict: 'pass', source: 'auto', summary: 'fine' });
  res = vetoVerdict({ recordId: 'ov-pass', source: 'cli' });
  assert.equal(res.ok, true);
  assert.equal(res.outcome, 'no_delivery');
  assert.match(vetoMessage(res, 'es'), /no envió ningún mensaje/i);
  assert.ok(row('ov-pass').vetoedAt > 0);

  appendRecord({ id: 'ov-preview', ts: Date.now(), verdict: 'roast', source: 'preview', roast: 'preview' });
  res = vetoVerdict({ recordId: 'ov-preview' });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'not_vetoable');
  assert.equal(row('ov-preview').vetoedAt, undefined);

  assert.equal(vetoVerdict({ recordId: 'does-not-exist' }).ok, false);
  assert.match(vetoMessage({ ok: false, code: 'record_not_found' }, 'en'), /No supervision verdict found/i);
});

test('findLatestRecord scopes to a session key and ignores previews', () => {
  const latest = findLatestRecord({ sessionKey: 'claude-code:delivered-veto' });
  assert.equal(latest.id, 'ov-delivered');
  const global = findLatestRecord();
  assert.ok(global && global.source !== 'preview');
  assert.equal(findLatestRecord({ sessionKey: 'claude-code:none' }), null);
});

test('CLI `fuckpilot veto` one-shot vetoes the latest verdict and can list the log', () => {
  appendRecord({ id: 'ov-cli-latest', adapter: 'codex', sessionId: 'cli', ts: Date.now() + 5, verdict: 'pass', source: 'auto', summary: 'ok' });
  const r = runCli(['veto']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(row('ov-cli-latest').vetoedAt > 0);
  assert.equal(row('ov-cli-latest').vetoSource, 'cli');

  appendRecord({ id: 'ov-cli-by-id', adapter: 'codex', sessionId: 'cli', ts: Date.now() + 6, verdict: 'pass', source: 'auto', summary: 'ok' });
  const r2 = runCli(['veto', 'ov-cli-by-id']);
  assert.equal(r2.status, 0, r2.stderr);
  assert.ok(row('ov-cli-by-id').vetoedAt > 0);

  const list = runCli(['veto', '--list', '--json']);
  assert.equal(list.status, 0, list.stderr);
  const entries = JSON.parse(list.stdout);
  assert.ok(entries.some((o) => o.id === 'ov-cli-by-id'));
  assert.ok(entries.some((o) => o.id === 'ov-queued'));

  const missing = runCli(['veto', 'no-such-record']);
  assert.equal(missing.status, 1);
});

test('in-chat "fuckpilot veto" blocks the prompt and vetoes the latest verdict in that session', async () => {
  const transcript = path.join(env.root, 'hook-transcript.jsonl');
  fs.writeFileSync(transcript, [
    { type: 'user', message: { role: 'user', content: 'do the task' }, uuid: 'u1', origin: { kind: 'human' } },
    { type: 'assistant', message: { model: 'claude-test', role: 'assistant', content: [{ type: 'text', text: 'done' }] }, uuid: 'a1' },
  ].map((l) => JSON.stringify(l)).join('\n') + '\n');
  addRoast('ov-chat', {
    sessionId: 'chat-veto', ts: Date.now() + 10, deliveryStatus: 'confirmed', delivered: true,
    deliveredVia: 'extension', deliveredAt: Date.now(), confirmedBy: 'exact_user_turn',
  });
  const prompt = { hook_event_name: 'UserPromptSubmit', session_id: 'chat-veto', transcript_path: transcript, cwd: env.root, prompt: 'fuckpilot veto' };
  const out = await runHook('claude-code', prompt);
  const json = JSON.parse(out.out);
  assert.equal(json.decision, 'block');
  assert.match(json.reason, /cannot be recalled/i);
  assert.ok(row('ov-chat').vetoedAt > 0);
  assert.equal(row('ov-chat').vetoSource, 'chat');
});

test('HTTP: dashboard veto requires the token; extension veto is limited to web records', async () => {
  const { startServer } = await import('../../src/daemon/server.mjs');
  const srv = await startServer({ quiet: true, enableHotkey: false });
  const base = `http://127.0.0.1:${srv.port}`;
  const H = { 'x-fuckpilot-token': srv.token, 'Content-Type': 'application/json', 'x-fuckpilot-locale': 'en' };
  const EXT = { Origin: 'chrome-extension://cnmmcbncmaamapplnkedpldmdjjkhomf', 'Content-Type': 'application/json' };
  try {
    // seed web records for the extension bridge
    addRoast('ov-web', { adapter: 'chatgpt-web', sessionId: 'conv-1', deliveryStatus: 'confirmed', delivered: true,
      deliveredVia: 'extension', deliveredAt: Date.now(), confirmedBy: 'exact_user_turn', agentName: 'ChatGPT', roast: 'web roast text' });
    addRoast('ov-local', { adapter: 'codex', sessionId: 'local-1', deliveryStatus: 'confirmed', delivered: true,
      deliveredVia: 'extension', deliveredAt: Date.now(), confirmedBy: 'exact_user_turn' });
    addRoast('ov-web-platform', { adapter: 'claude-web', sessionId: 'conv-2', deliveryStatus: 'sent', delivered: false,
      deliveredVia: 'extension', agentName: 'Claude' });

    assert.equal((await fetch(base + '/api/override', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ recordId: 'ov-local' }) })).status, 403);
    assert.equal((await fetch(base + '/api/override', { method: 'POST', headers: EXT, body: JSON.stringify({ recordId: 'ov-local' }) })).status, 403);
    assert.equal((await fetch(base + '/api/web/override', { method: 'POST', headers: H, body: JSON.stringify({ recordId: 'ov-local' }) })).status, 400);
    assert.equal((await fetch(base + '/api/web/override', { method: 'POST', headers: EXT, body: JSON.stringify({ recordId: 'ov-local' }) })).status, 400);
    assert.equal(row('ov-local').vetoedAt, undefined);

    const statusBefore = await (await fetch(base + '/api/web/status', { method: 'POST', headers: EXT, body: '{}' })).json();
    assert.equal(statusBefore.lastRecord.id, 'ov-web');
    assert.equal(statusBefore.lastRecord.text, 'web roast text');
    assert.equal(statusBefore.lastRecord.vetoed, false);

    const mismatched = await fetch(base + '/api/web/override', { method: 'POST', headers: EXT, body: JSON.stringify({ recordId: 'ov-web-platform', platform: 'chatgpt' }) });
    assert.equal(mismatched.status, 400);

    const extVeto = await fetch(base + '/api/web/override', { method: 'POST', headers: EXT, body: JSON.stringify({ recordId: 'ov-web', platform: 'chatgpt' }) });
    assert.equal(extVeto.status, 200);
    const ev = await extVeto.json();
    assert.equal(ev.outcome, 'already_delivered');
    assert.match(ev.message, /cannot be recalled/i);
    assert.equal(row('ov-web').vetoSource, 'extension');

    const statusAfter = await (await fetch(base + '/api/web/status', { method: 'POST', headers: EXT, body: '{}' })).json();
    assert.equal(statusAfter.lastRecord.vetoed, true);

    // a queued local roast vetoed from the dashboard route is cancelled before delivery
    const key = 'codex:api-queued';
    updateState((s) => { s.sessions[key] = { adapter: 'codex', sessionId: 'api-queued', lastSeen: Date.now() }; });
    addRoast('ov-api-queued', { adapter: 'codex', sessionId: 'api-queued', deliveryStatus: 'generated', delivered: false });
    assert.equal(enqueue(key, { text: 'queued text', recordId: 'ov-api-queued' }), 1);
    const dash = await fetch(base + '/api/override', { method: 'POST', headers: H, body: JSON.stringify({ recordId: 'ov-api-queued' }) });
    assert.equal(dash.status, 200);
    const dv = await dash.json();
    assert.equal(dv.outcome, 'cancelled_before_delivery');
    assert.equal(readState().queue[key], undefined);

    const state = await (await fetch(base + '/api/state', { headers: H })).json();
    assert.ok(state.overrides.total >= 1);
    assert.ok(state.overrides.recent.some((o) => o.id === 'ov-web'));
    const recentWeb = state.recent.find((x) => x.id === 'ov-web');
    assert.ok(recentWeb.vetoedAt > 0);
    assert.equal(recentWeb.vetoOutcome, 'already_delivered');
    // vetoed verdicts are not retryable in the public state either
    const recentQueued = state.recent.find((x) => x.id === 'ov-api-queued');
    assert.equal(recentQueued.retryable, false);
  } finally {
    await srv.close();
    await ds.close();
    env.cleanup();
  }
});