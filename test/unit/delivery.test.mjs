// State invariants only. Real client acceptance lives in test/e2e/delivery.e2e.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate } from './helpers.mjs';
import { computeStats, computeDailyReport, appendRecord, readRecords, readState, updateState } from '../../src/store.mjs';
import { circuitOpen, changeDelivery, reconcileDeliveries, RECEIPT_TIMEOUT_MS } from '../../src/delivery.mjs';
import { enqueue, takeQueued, handleTurn } from '../../src/engine.mjs';
import { antigravitySurface } from '../../src/antigravity-sidecar.mjs';
import { quickTargets } from '../../src/daemon/targets.mjs';
import { publicState, exportSnapshot, retryDelivery, roastNow } from '../../src/daemon/server.mjs';
import { saveConfig } from '../../src/config.mjs';
import { localDate } from '../../src/util.mjs';

const env = isolate('delivery');
test.after(() => env.cleanup());
const adapter = 'antigravity';
const message = '[FuckPilot roast]\nprivate feedback about a client regression';
function draft(id, sessionId = id) {
  const key = adapter + ':' + sessionId;
  const transcriptPath = path.join(env.root, sessionId + '.jsonl');
  updateState(state => {
    state.sessions[key] ||= { adapter, sessionId, transcriptPath, lastSeen: Date.now() };
  });
  appendRecord({ adapter, sessionId, id, message, roast: message, ts: Date.now(), verdict: 'roast', deliveryStatus: 'generated', delivered: false });
  return { key, transcriptPath, item: { text: message, recordId: id } };
}
const row = id => readRecords().find(r => r.id === id);

test('one isolated failure never leaks a command, draft, path or private session to the dashboard or export', () => {
  const sessionId = 'c8829946-2a29-4dfb-9236-128e50d5435a';
  const raw = 'Command failed: C:\\Users\\Private\\language_server.exe agentapi send-message --as-user ' + sessionId + ' ' + message;
  appendRecord({ adapter, id: 'legacy', sessionId, ts: Date.now(), verdict: 'roast', roast: message, message,
    deliveryError: raw, delivered: false, deliveredVia: 'agentapi', deliveredAt: Date.now() });
  updateState(s => {
    s.counters.lastError = { message: raw, status: 500, at: Date.now() };
    s.sessions[adapter + ':' + sessionId] = { adapter, sessionId, lastSeen: Date.now(), muted: true };
  });
  const dir = path.join(env.root, 'snapshot');
  exportSnapshot(dir, { redact: true });
  for (const state of [publicState(), JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'))]) {
    const json = JSON.stringify(state);
    for (const v of ['language_server.exe', 'Command failed', 'private feedback', 'Private', sessionId]) assert.equal(json.includes(v), false);
    assert.equal(state.recent[0].deliveryStatus, 'failed');
    assert.equal(state.recent[0].deliveredAt, undefined);
    assert.equal(state.stats.today.delivered, 0);
    assert.equal(state.pet.todayRoasts, 0);
    assert.equal(state.dailyReport.roasts, 0);
    assert.equal(state.shareCards.length, 0);
  }
});

test('retry targets the original queue, is atomic, respects opt-outs and does not regenerate', () => {
  const { key, item } = draft('original');
  assert.equal(enqueue(key, item), 1);
  const [claimed] = takeQueued(key);
  assert.equal(changeDelivery(item.recordId, 'failed', { attempt: claimed.attempt, code: 'hook_output' }), true);
  assert.equal(row('original').deliveredAt, undefined);
  draft('other');
  saveConfig({ enabled: false });
  assert.equal(retryDelivery('original').ok, false);
  saveConfig({ enabled: true });
  assert.equal(retryDelivery('original').delivery, 'queued');
  assert.equal(retryDelivery('original').ok, false);
  assert.equal(readState().queue[key].length, 1);
  const [retry] = takeQueued(key);
  assert.equal(retry.text, message);
  assert.equal(retry.recordId, 'original');
  assert.notEqual(retry.attempt, claimed.attempt);
  assert.equal(changeDelivery('original', 'sent', { attempt: claimed.attempt }), false);
  assert.equal(changeDelivery('original', 'sent', { attempt: retry.attempt }), true);
  assert.equal(changeDelivery('original', 'confirmed', { proof: 'host_ack' }), false);
  assert.equal(retryDelivery('original').ok, false);
  assert.equal(readRecords().filter(r => r.id === 'original').length, 1);
});

test('prior text, partial matches, tool output and assistant echoes cannot acknowledge a new hook submission', () => {
  const { key, item, transcriptPath } = draft('receipt');
  const log = (type, source, content) => fs.appendFileSync(transcriptPath, JSON.stringify({ type, source, content }) + '\n');
  log('SYSTEM_MESSAGE', 'SYSTEM', message);
  enqueue(key, item);
  const [claimed] = takeQueued(key);
  changeDelivery('receipt', 'sent', { attempt: claimed.attempt });
  log('GENERIC', 'MODEL', message);
  log('PLANNER_RESPONSE', 'MODEL', message);
  log('SYSTEM_MESSAGE', 'SYSTEM', message + ' in another message');
  reconcileDeliveries({ key });
  assert.equal(row('receipt').deliveryStatus, 'sent');
  reconcileDeliveries({ key, now: Date.now() + RECEIPT_TIMEOUT_MS + 1 });
  assert.equal(row('receipt').deliveryStatus, 'unconfirmed');
  assert.equal(row('receipt').diagnostic.code, 'receipt_timeout');
  assert.equal(retryDelivery('receipt').ok, false);
  assert.equal(computeStats(readRecords()).today.delivered, 0);
});

test('three consecutive errors pause only that session before queue drain, key lookup or model use', async () => {
  const key = 'antigravity:circuit';
  for (let n = 0; n < 3; n++) {
    const id = 'failed-' + n;
    const { item } = draft(id, 'circuit');
    assert.equal(enqueue(key, item), 1);
    const [claimed] = takeQueued(key);
    assert.equal(changeDelivery(id, 'failed', { code: 'hook_output', attempt: claimed.attempt }), true);
    assert.equal(changeDelivery(id, 'failed', { code: 'hook_output', attempt: claimed.attempt }), false);
  }
  const session = readState().sessions[key];
  assert.equal(circuitOpen(session), true);
  assert.equal(session.deliveryCircuit.count, 3);
  assert.equal(circuitOpen(session, session.deliveryCircuit.until + 1), false);
  assert.equal(retryDelivery('failed-2').reason, 'delivery_paused');
  assert.equal(enqueue(key, { text: message }), 0);
  assert.equal((await handleTurn({ adapter, sessionId: 'circuit', forced: true, items: [] })).reason, 'delivery_paused');
  assert.equal(enqueue('antigravity:unrelated', { text: message }), 1);
  assert.equal(computeStats(readRecords()).today.charsSaved, 0);
});

test('desktop targets bind full transcripts, reject ambiguity and never queue while offline', async () => {
  const profile = name => path.join(env.gemini, 'antigravity', 'brain', name, '.system_generated', 'logs');
  for (const id of ['desktop-aaa', 'desktop-bbb']) {
    fs.mkdirSync(profile(id), { recursive: true });
    const file = path.join(profile(id), id.endsWith('aaa') ? 'transcript_full.jsonl' : 'transcript.jsonl');
    fs.writeFileSync(file, '');
    const s = { adapter, sessionId: id, transcriptPath: file, lastSeen: Date.now() };
    assert.equal(antigravitySurface(s), 'app');
    assert.equal(antigravitySurface({ ...s, sessionId: 'other-session' }), null);
    updateState(state => { state.sessions['antigravity:' + id] = s; });
  }
  const targets = quickTargets(readState()).filter(t => t.surface === 'app');
  assert.equal(targets.length, 2);
  assert.equal((await roastNow()).reason, 'select_session');
  assert.equal((await roastNow('stale-reference')).reason, 'session_changed');
  const before = readRecords().length;
  for (const t of targets) {
    const result = await roastNow(t.ref);
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'sidecar_required');
    assert.equal(readState().queue[t.key], undefined);
  }
  assert.equal(readRecords().length, before);
  assert.ok(!JSON.stringify(publicState().quickTargets).includes('desktop-aaa'));
});

test('confirmation date, not generation date, controls daily totals and unconfirmed historical hooks never count', () => {
  const then = new Date(2026, 9, 10, 23, 58).getTime();
  const now = new Date(2026, 9, 11, 0, 1).getTime();
  const base = { adapter, verdict: 'roast', delivered: true, ts: then, message };
  const rows = [{ ...base, deliveredAt: now, deliveredVia: 'extension' },
    { ...base, deliveredVia: 'hook' }, { ...base, deliveredVia: 'agentapi' },
    { ...base, delivered: null }, { ...base, source: 'preview' }];
  const yesterday = computeDailyReport(rows, { date: localDate(then), now });
  const today = computeDailyReport(rows, { date: localDate(now), now });
  assert.equal(yesterday.delivered, 0);
  assert.equal(today.delivered, 1);
  assert.equal(today.charsSaved, message.length);
  assert.equal(computeStats(rows, now).today.roasts, today.roasts);
});

test('unknown outcomes never trip the breaker or reset the chase count', () => {
  const key = 'antigravity:unknown';
  for (let n = 0; n < 3; n++) {
    const id = 'unknown-' + n;
    const { item } = draft(id, 'unknown');
    enqueue(key, item);
    const [claimed] = takeQueued(key);
    assert.equal(changeDelivery(id, 'sent', { attempt: claimed.attempt }), true);
  }
  updateState(s => { Object.assign(s.sessions[key], { chain: 2, lastAction: 'roast' }); });
  reconcileDeliveries({ key, now: Date.now() + RECEIPT_TIMEOUT_MS + 1 });
  const session = readState().sessions[key];
  assert.equal(row('unknown-2').deliveryStatus, 'unconfirmed');
  assert.equal(circuitOpen(session), false);
  assert.equal(session.deliveryCircuit, undefined);
  assert.equal(session.chain, 2);
  assert.equal(session.lastAction, 'roast');
});

test('cancelled queues are not failures, and an undelivered order stops standing until it is retried', () => {
  const key = 'antigravity:standing';
  const { item } = draft('standing');
  updateState(s => { s.sessions[key].supervision = { directives: [{ id: 'standing', anchor: 'a', impact: 'blocks_delivery', message }] }; });
  enqueue(key, item);
  const [claimed] = takeQueued(key);
  assert.equal(changeDelivery('standing', 'failed', { attempt: claimed.attempt, code: 'hook_output' }), true);
  let s = readState().sessions[key];
  assert.equal(s.supervision.directives[0].retracted.reason, 'undelivered');
  assert.equal(retryDelivery('standing').ok, true);
  s = readState().sessions[key];
  assert.equal(s.supervision.directives[0].retracted, undefined);
  const { item: other } = draft('cancelled', 'standing');
  enqueue(key, other);
  const [c2] = takeQueued(key);
  const before = readState().sessions[key].deliveryCircuit?.count || 0;
  changeDelivery('cancelled', 'failed', { attempt: c2.attempt, code: 'queue_cancelled' });
  assert.equal(readState().sessions[key].deliveryCircuit?.count || 0, before);
});

test('the first-roast notice appended on hosts without a status line still confirms the message', () => {
  const { key, item, transcriptPath } = draft('noticed', 'noticed');
  fs.writeFileSync(transcriptPath, JSON.stringify({ type: 'USER_INPUT', source: 'USER_EXPLICIT', status: 'DONE', content: 'hi' }) + '\n');
  enqueue(key, item);
  const [claimed] = takeQueued(key);
  changeDelivery('noticed', 'sent', { attempt: claimed.attempt });
  fs.appendFileSync(transcriptPath, JSON.stringify({ type: 'SYSTEM_MESSAGE', source: 'SYSTEM', status: 'DONE',
    content: message + '\n\nℹ️ This is FuckPilot auto-roasting Antigravity. To stop it: type "fuckpilot shut up" here.' }) + '\n');
  reconcileDeliveries({ key });
  assert.equal(row('noticed').deliveryStatus, 'confirmed');
});
