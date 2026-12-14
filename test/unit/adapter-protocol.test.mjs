import test from 'node:test';
import assert from 'node:assert/strict';
import { isolate, fakeDeepSeek, ROAST } from './helpers.mjs';

const env = isolate('adapter-protocol');
process.env.FUCKPILOT_NO_HOTKEY = '1';
const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
saveConfig({
  enabled: true,
  baseUrl: ds.baseUrl,
  model: 'deepseek-flash',
  language: 'zh',
  judgeMode: 'every',
  sessionCooldownSec: 0,
  minSeverity: 1,
  dailyCallLimit: 1000,
  dailyBudgetUSD: 20,
  maxRoastsPerSessionHour: 100,
});
saveApiKey('sk-testkeytestkeytestkey');
const { startServer } = await import('../../src/daemon/server.mjs');
const { handleTurn, sessionKeyOf } = await import('../../src/engine.mjs');
const { readState, readRecords } = await import('../../src/store.mjs');
const {
  ADAPTER_PROTOCOL, ADAPTER_SCHEMA, protocolDescriptor, validateSupportDeclaration,
} = await import('../../src/adapter-protocol.mjs');
const srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
const base = `http://127.0.0.1:${srv.port}`;
const H = { 'x-fuckpilot-token': srv.token, 'Content-Type': 'application/json' };

function envelope(sessionId, turnId, delivery = 'queue') {
  return {
    schema: ADAPTER_PROTOCOL,
    adapter: 'contract-agent',
    sessionId,
    turnId,
    agentName: 'Contract Agent',
    delivery,
    items: [
      { kind: 'user', text: '修好登录并运行测试', human: true },
      { kind: 'tool', name: 'Bash', input: 'npm test', output: '1 failed', isError: true, exitCode: 1 },
      { kind: 'assistant', text: '全部测试都通过了。' },
    ],
  };
}

async function post(route, body, headers = H) {
  return fetch(base + route, { method: 'POST', headers, body: JSON.stringify(body) });
}

function openAiVerdict(verdict = ROAST) {
  return new Response(JSON.stringify({
    id: 'contract-race', model: 'deepseek-flash',
    choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify(verdict) } }],
    usage: { prompt_tokens: 100, completion_tokens: 50 },
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

test('protocol discovery exposes the shipped schema and evidence-gated support levels', () => {
  const descriptor = protocolDescriptor();
  assert.equal(descriptor.schema, 'fuckpilot.adapter.v1');
  assert.equal(ADAPTER_SCHEMA.required.includes('turnId'), false);
  assert.deepEqual(descriptor.supportLevels, ['full', 'listen-only', 'experimental']);
  assert.equal(descriptor.features.explicitAcknowledgement, true);
  assert.equal(descriptor.features.safeStop, true);
  assert.throws(() => validateSupportDeclaration({ level: 'full', evidence: {} }), /safeStop|listen/);

  const mockEvidence = { status: 'verified', kind: 'contract', reference: 'test/unit/adapter-protocol.test.mjs', verifiedAt: new Date().toISOString() };
  assert.throws(
    () => validateSupportDeclaration({ level: 'listen-only', evidence: { listen: mockEvidence } }),
    /host-e2e evidence/,
  );
  const hostEvidence = { ...mockEvidence, kind: 'host-e2e', reference: 'docs/verification/example.json' };
  const evidence = Object.fromEntries(['listen', 'roast', 'feedback', 'safeStop'].map((key) => [key, hostEvidence]));
  assert.equal(validateSupportDeclaration({ level: 'full', evidence }).level, 'full');
  assert.equal(validateSupportDeclaration({ level: 'experimental', evidence: {} }).level, 'experimental');
});

test('v1 endpoints require daemon auth and reject unsupported versions before judging', async () => {
  assert.equal((await fetch(`${base}/api/v1/protocol`)).status, 403);
  const descriptor = await (await fetch(`${base}/api/v1/protocol`, { headers: H })).json();
  assert.equal(descriptor.schemaDocument.$defs.supportLevel.enum.length, 3);

  const before = ds.requests.length;
  const bad = await post('/api/v1/turns', { ...envelope('bad-version', 'bad-1'), schema: 'fuckpilot.adapter.v2' });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).code, 'unsupported_protocol_version');
  const unknown = await post('/api/v1/turns', { ...envelope('bad-field', 'bad-2'), apiKey: 'must-not-be-here' });
  assert.equal(unknown.status, 400);
  assert.equal(ds.requests.length, before);
});

test('queued feedback is at-least-once until ACK and duplicate turns do not judge twice', async () => {
  ds.push(ROAST);
  const response = await (await post('/api/v1/turns', envelope('reliable', 'turn-1'))).json();
  assert.equal(response.ok, true);
  assert.equal(response.action, 'roast');
  assert.equal(response.message, '');
  assert.equal(response.feedback.pending, 1);
  assert.ok(response.recordId);

  const session = { schema: ADAPTER_PROTOCOL, adapter: 'contract-agent', sessionId: 'reliable' };
  const first = await (await post('/api/v1/feedback/poll', session)).json();
  const second = await (await post('/api/v1/feedback/poll', session)).json();
  assert.equal(first.items.length, 1);
  assert.equal(second.items[0].id, first.items[0].id, 'polling must not consume feedback');
  assert.match(first.items[0].text, /测试/);

  const ack = await (await post('/api/v1/feedback/ack', {
    ...session, feedbackIds: [first.items[0].id], delivered: true, via: 'contract-host',
  })).json();
  assert.deepEqual(ack.acknowledged, [first.items[0].id]);
  assert.deepEqual(ack.missing, []);
  const drained = await (await post('/api/v1/feedback/poll', session)).json();
  assert.equal(drained.items.length, 0);
  const record = readRecords().find((item) => item.id === response.recordId);
  assert.equal(record.delivered, true);
  assert.equal(record.deliveredVia, 'contract-host');

  const incomplete = await post('/api/v1/feedback/ack', { ...session, feedbackIds: [first.items[0].id] });
  assert.equal(incomplete.status, 400);
  const repeatAck = await (await post('/api/v1/feedback/ack', { ...session, delivered: true, feedbackIds: [first.items[0].id] })).json();
  assert.deepEqual(repeatAck.acknowledged, []);
  assert.deepEqual(repeatAck.missing, [first.items[0].id]);

  const calls = ds.requests.length;
  const duplicate = await (await post('/api/v1/turns', envelope('reliable', 'turn-1'))).json();
  assert.equal(duplicate.action, 'pass');
  assert.equal(duplicate.reason, 'duplicate');
  assert.equal(ds.requests.length, calls);
});

test('sync feedback requires a post-submission ACK scoped to the original client and record', async () => {
  const identity = { schema: ADAPTER_PROTOCOL, adapter: 'contract-agent', sessionId: 'sync-receipt' };
  ds.push(ROAST);
  const sent = await (await post('/api/v1/turns', envelope(identity.sessionId, 'turn-sync', 'sync'))).json();
  const record = () => readRecords().find(r => r.id === sent.recordId);
  assert.equal(record().deliveryStatus, 'sending');
  assert.equal(record().delivered, false);
  const ack = { ...identity, feedbackIds: [sent.recordId], delivered: false, error: 'diagnostic-must-not-leak' };
  const mismatch = await (await post('/api/v1/feedback/ack', { ...ack, sessionId: 'elsewhere' })).json();
  assert.deepEqual(mismatch.acknowledged, []);
  const rejected = await (await post('/api/v1/feedback/ack', ack)).json();
  assert.deepEqual(rejected.acknowledged, [sent.recordId]);
  assert.equal(record().deliveryStatus, 'failed');
  assert.equal(record().deliveredAt, undefined);
  assert.ok(!JSON.stringify(record()).includes(ack.error));
  const stale = await (await post('/api/v1/feedback/ack', { ...ack, delivered: true })).json();
  assert.deepEqual(stale.missing, [sent.recordId]);
});

test('safe stop discards queued feedback, blocks new calls, and requires explicit resume', async () => {
  const session = { schema: ADAPTER_PROTOCOL, adapter: 'contract-agent', sessionId: 'safe-stop' };
  ds.push(ROAST);
  const judged = await (await post('/api/v1/turns', envelope('safe-stop', 'stop-1'))).json();
  assert.equal(judged.action, 'roast');
  assert.equal((await (await post('/api/v1/feedback/poll', session)).json()).items.length, 1);

  const stopped = await (await post('/api/v1/session/stop', session)).json();
  assert.equal(stopped.stopped, true);
  assert.equal(stopped.discarded, 1);
  const after = await (await post('/api/v1/feedback/poll', session)).json();
  assert.equal(after.stopped, true);
  assert.deepEqual(after.items, []);

  const calls = ds.requests.length;
  const blocked = await (await post('/api/v1/turns', envelope('safe-stop', 'stop-2'))).json();
  assert.equal(blocked.action, 'pass');
  assert.equal(blocked.reason, 'session_stopped');
  assert.equal(ds.requests.length, calls);
  const status = await (await fetch(`${base}/api/v1/session?${new URLSearchParams(session)}`, { headers: H })).json();
  assert.equal(status.stopped, true);
  assert.equal(status.present, true);

  assert.equal((await (await post('/api/v1/session/resume', session)).json()).stopped, false);
  ds.push(ROAST);
  const resumed = await (await post('/api/v1/turns', envelope('safe-stop', 'stop-3'))).json();
  assert.equal(resumed.action, 'roast');
  assert.equal((await (await post('/api/v1/feedback/poll', session)).json()).items.length, 1);
});

test('stopping during an in-flight judgement invalidates the late roast', async () => {
  const adapter = 'race-agent';
  const sessionId = 'race-session';
  let release;
  let announce;
  const gate = new Promise((resolve) => { release = resolve; });
  const started = new Promise((resolve) => { announce = resolve; });
  const pending = handleTurn({
    adapter, sessionId, trigger: 'api', turnId: 'race-turn', items: envelope(sessionId, 'race-turn').items,
  }, {
    fetchImpl: async () => { announce(); await gate; return openAiVerdict(); },
  });
  await started;
  const session = { schema: ADAPTER_PROTOCOL, adapter, sessionId };
  const stopped = await (await post('/api/v1/session/stop', session)).json();
  assert.equal(stopped.stopped, true);
  release();
  const result = await pending;
  assert.equal(result.action, 'pass');
  assert.equal(result.reason, 'session_stopped');
  const key = sessionKeyOf(adapter, sessionId);
  assert.equal(readState().sessions[key].protocolStopped, true);
  assert.equal(readRecords().some((record) => record.adapter === adapter), false);
  assert.deepEqual((await (await post('/api/v1/feedback/poll', session)).json()).items, []);
});

test('runtime blockers are returned through v1 without a model call', async () => {
  const calls = ds.requests.length;
  const body = {
    schema: ADAPTER_PROTOCOL,
    adapter: 'runtime-agent', sessionId: 'initializing', delivery: 'queue',
    items: [{ kind: 'runtime', status: 'workspace_initializing' }],
  };
  const result = await (await post('/api/v1/turns', body)).json();
  assert.equal(result.action, 'pass', JSON.stringify(result));
  assert.equal(result.reason, 'objective_blocker');
  assert.equal(result.blocker.kind, 'initializing');
  assert.equal(ds.requests.length, calls);
});

test.after(async () => {
  await srv.close();
  await ds.close();
  env.cleanup();
});
