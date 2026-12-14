// One rule for every pause: no judging, no delivery, and the roasts still waiting in that scope are
// cancelled, so a resume never replays them. The hotkey may skip the auto-chase limits, never a pause.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isolate, fakeDeepSeek, ROAST, writeClaudeTranscript } from './helpers.mjs';

const env = isolate('pause-cancel');
const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey, loadConfig } = await import('../../src/config.mjs');
const { readState, updateState, appendRecord, readRecords } = await import('../../src/store.mjs');
const { enqueue, hasQueued } = await import('../../src/engine.mjs');
const { setMute } = await import('../../src/mute.mjs');
const { checkGuards } = await import('../../src/guard.mjs');
const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'bin', 'fuckpilot.mjs');

saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, uiLanguage: 'en', port: 23991 });
saveApiKey('sk-testkeytestkeytestkey');
const transcript = path.join(env.root, 't.jsonl');
writeClaudeTranscript(transcript, { request: 'add input validation', toolCmd: 'npm test', toolOut: 'FAIL 2 failed', toolError: true, final: 'Done! All tests pass.' });

function hook(adapter, payload) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, 'hook', adapter], { env: { ...process.env, ...env.env } });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.on('close', () => resolve(out));
    child.stdin.end(JSON.stringify(payload));
  });
}
const prompt = (session, text) => ({ hook_event_name: 'UserPromptSubmit', session_id: session, transcript_path: transcript, cwd: env.root, prompt: text });

/** A queued roast with its record, as the hotkey leaves it. */
function queueRoast(key, text) {
  const rec = { id: `r-${Math.random().toString(36).slice(2)}`, ts: Date.now(), adapter: key.split(':')[0], sessionId: key.split(':').slice(1).join(':'), verdict: 'roast', message: text, delivered: false, deliveryStatus: 'generated' };
  appendRecord(rec);
  updateState((s) => { (s.sessions[key] ||= {}).adapter = key.split(':')[0]; s.sessions[key].lastSeen = Date.now(); });
  assert.ok(enqueue(key, { text, recordId: rec.id, lang: 'en' }));
  return rec.id;
}
const record = (id) => readRecords().find((r) => r.id === id);

test('global pause cancels every waiting roast; resume does not replay them', async () => {
  const a = queueRoast('claude-code:g1', 'stale roast A');
  const b = queueRoast('codex:g2', 'stale roast B');
  saveConfig({ enabled: false }); // the dashboard and tray switches go through saveConfig too
  assert.deepEqual(readState().queue, {});
  assert.equal(record(a).deliveredVia, 'cancelled');
  assert.equal(record(b).cancelledReason, 'paused');
  // nothing new can be queued while paused
  assert.equal(enqueue('claude-code:g1', { text: 'x', lang: 'en' }), 0);
  saveConfig({ enabled: true });
  // the next human prompt in that session gets no stale roast
  assert.equal(await hook('claude-code', prompt('g1', 'carry on')), '');
});

test('agent pause cancels only that agent; session pause only that session', async () => {
  queueRoast('codex:a1', 'codex roast');
  queueRoast('claude-code:a2', 'claude roast');
  setMute({ action: 'off', scope: 'agent', adapterId: 'codex' });
  assert.equal(hasQueued(readState(), 'codex:a1'), false);
  assert.equal(hasQueued(readState(), 'claude-code:a2'), true);
  setMute({ action: 'on', scope: 'agent', adapterId: 'codex' });

  queueRoast('claude-code:a3', 'other session roast');
  setMute({ action: 'off', scope: 'session', sessionKey: 'claude-code:a2' });
  assert.equal(hasQueued(readState(), 'claude-code:a2'), false);
  assert.equal(hasQueued(readState(), 'claude-code:a3'), true);
  assert.equal(enqueue('claude-code:a2', { text: 'x', lang: 'en' }), 0);
  setMute({ action: 'on', scope: 'session', sessionKey: 'claude-code:a2' });
  assert.equal(await hook('claude-code', prompt('a2', 'go on')), '');
  updateState((s) => { s.queue = {}; });
});

test('in-chat "fuckpilot shut up" cancels the roast that was waiting in that session', async () => {
  const id = queueRoast('claude-code:chat', 'a roast the user disagrees with');
  const out = JSON.parse(await hook('claude-code', prompt('chat', 'fuckpilot shut up session')));
  assert.equal(out.decision, 'block');
  assert.equal(record(id).deliveredVia, 'cancelled');
  await hook('claude-code', prompt('chat', '/fp on session'));
  assert.equal(await hook('claude-code', prompt('chat', 'next task')), '');
});

test('the roast-now hotkey skips the chase limit but never a user pause', async () => {
  // auto-chase limit and cooldown do not stop a manual roast...
  const state = { sessions: { 'claude-code:h': { chain: 99, lastRoastAt: Date.now() } }, dedupe: [], daily: {} };
  const config = { ...loadConfig(), maxChase: 1, sessionCooldownSec: 600 };
  assert.equal(checkGuards({ state, sessionKey: 'claude-code:h', dedupeKey: null, config, forced: false }).ok, false);
  assert.equal(checkGuards({ state, sessionKey: 'claude-code:h', dedupeKey: null, config, forced: true }).ok, true);

  // ...but a pause at any level does
  const { roastNow } = await import('../../src/daemon/server.mjs');
  updateState((s) => {
    s.sessions['claude-code:h'] = { adapter: 'claude-code', sessionId: 'h', transcriptPath: transcript, cwd: env.root, lastSeen: Date.now() + 60e3 };
  });
  const before = ds.requests.length;
  setMute({ action: 'off', scope: 'session', sessionKey: 'claude-code:h' });
  assert.deepEqual(await roastNow(), { ok: false, reason: 'paused', scope: 'session', target: 'claude-code' });
  setMute({ action: 'on', scope: 'session', sessionKey: 'claude-code:h' });
  setMute({ action: 'off', scope: 'agent', adapterId: 'claude-code' });
  assert.equal((await roastNow()).scope, 'agent');
  setMute({ action: 'on', scope: 'agent', adapterId: 'claude-code' });
  saveConfig({ enabled: false });
  assert.equal((await roastNow()).scope, 'global');
  saveConfig({ enabled: true });
  assert.equal(ds.requests.length, before, 'a paused hotkey press never reaches the judge');
  ds.push(ROAST);
  const r = await roastNow();
  assert.equal(r.ok, true);
  assert.equal(r.delivery, 'queued');
  updateState((s) => { s.queue = {}; });
});

test('dashboard: pauses at all three levels in /api/state, and /api/pause toggles them', async () => {
  const { startServer } = await import('../../src/daemon/server.mjs');
  const srv = await startServer({ quiet: true, enableHotkey: false, manageSignals: false });
  const base = `http://127.0.0.1:${srv.port}`;
  const H = { 'x-fuckpilot-token': srv.token, 'Content-Type': 'application/json' };
  const post = (body) => fetch(base + '/api/pause', { method: 'POST', headers: H, body: JSON.stringify(body) });
  const { sessionRef } = await import('../../src/mute.mjs');
  const a3 = sessionRef('claude-code:a3');
  try {
    queueRoast('cursor:d1', 'queued for cursor');
    assert.equal((await post({ scope: 'agent', adapter: 'cursor', action: 'off' })).status, 200);
    // the dashboard knows sessions only by opaque ref; a raw native key is refused
    assert.equal((await post({ scope: 'session', sessionKey: 'claude-code:a3', action: 'off' })).status, 400);
    assert.equal((await post({ scope: 'session', sessionKey: a3, action: 'off' })).status, 200);
    assert.equal(hasQueued(readState(), 'cursor:d1'), false);
    let st = await (await fetch(base + '/api/state', { headers: H })).json();
    assert.equal(st.pauses.enabled, true);
    assert.deepEqual(st.pauses.pausedAgents, ['cursor']);
    assert.deepEqual(st.pauses.mutedSessions.map((s) => s.key), [a3]);
    assert.equal(st.sessions.find((s) => s.key === a3).muted, true);
    assert.equal(JSON.stringify(st).includes('claude-code:a3'), false);
    assert.equal((await post({ scope: 'global', action: 'off' })).status, 200);
    st = await (await fetch(base + '/api/state', { headers: H })).json();
    assert.equal(st.pauses.enabled, false);
    // bad requests are refused
    assert.equal((await post({ scope: 'agent', adapter: 'nope', action: 'off' })).status, 400);
    assert.equal((await post({ scope: 'session', sessionKey: 'claude-code:missing', action: 'off' })).status, 400);
    assert.equal((await post({ scope: 'global', action: 'maybe' })).status, 400);
    for (const body of [{ scope: 'global', action: 'on' }, { scope: 'agent', adapter: 'cursor', action: 'on' }, { scope: 'session', sessionKey: a3, action: 'on' }]) {
      assert.equal((await post(body)).status, 200);
    }
    st = await (await fetch(base + '/api/state', { headers: H })).json();
    assert.deepEqual(st.pauses, { enabled: true, pausedAgents: [], mutedSessions: [] });
  } finally {
    await srv.close();
  }
});

test.after(async () => {
  await ds.close();
  env.cleanup();
});
