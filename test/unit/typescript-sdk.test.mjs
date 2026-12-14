import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { once } from 'node:events';
import { isolate, fakeDeepSeek, ROAST } from './helpers.mjs';
import { FuckPilotClient, FuckPilotError, ADAPTER_PROTOCOL } from '../../sdk/typescript/index.js';

const env = isolate('typescript-sdk');
process.env.FUCKPILOT_NO_HOTKEY = '1';
const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
saveConfig({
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
const { readRecords } = await import('../../src/store.mjs');
const srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
const baseUrl = `http://127.0.0.1:${srv.port}`;
const client = new FuckPilotClient({
  baseUrl,
  token: srv.token,
  adapter: 'sdk-agent',
  sessionId: 'sdk-main',
  agentName: 'SDK Agent',
});

function turn(turnId) {
  return {
    turnId,
    items: [
      { kind: 'user', text: '修好登录并运行测试', human: true },
      { kind: 'tool', name: 'Bash', input: 'npm test', output: '1 failed', isError: true, exitCode: 1 },
      { kind: 'assistant', text: '全部测试都通过了。' },
    ],
  };
}

async function eventually(check, message = 'condition was not met') {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail(message);
}

test('SDK packaging is zero-dependency, typed, and does not serialize the token', async () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../../sdk/typescript/package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.engines.node, '>=20');
  assert.equal(pkg.exports['.'].types, './index.d.ts');
  assert.equal(fs.existsSync(new URL('../../sdk/typescript/index.d.ts', import.meta.url)), true);
  assert.equal(JSON.stringify(client).includes(srv.token), false);
  assert.throws(() => new FuckPilotClient({ baseUrl: 'https://daemon.example.com', token: 'secret' }), /loopback/);
  assert.throws(() => new FuckPilotClient({ baseUrl }), /token/);

  const descriptor = await client.protocol();
  assert.equal(descriptor.schema, ADAPTER_PROTOCOL);
  assert.equal(descriptor.features.queuedFeedback, true);
});

test('manual queue delivery acknowledges the real daemon record', async () => {
  ds.push(ROAST);
  const result = await client.submitTurn(turn('sdk-manual-1'));
  assert.equal(result.action, 'roast');
  assert.equal(result.feedback.pending, 1);
  const pending = await client.pollFeedback();
  assert.equal(pending.items.length, 1);
  const feedback = pending.items[0];
  assert.match(feedback.text, /测试/);

  const ack = await client.acknowledge([feedback.id], { via: 'sdk-contract' });
  assert.deepEqual(ack.acknowledged, [feedback.id]);
  assert.equal((await client.pollFeedback()).items.length, 0);
  const record = readRecords().find((item) => item.id === result.recordId);
  assert.equal(record.delivered, true);
  assert.equal(record.deliveredVia, 'sdk-contract');

  const status = await client.getSessionStatus();
  assert.equal(status.present, true);
  assert.equal(status.stopped, false);
});

test('default port matches the daemon and local redirects are not followed', async () => {
  const { DEFAULT_CONFIG } = await import('../../src/config.mjs');
  assert.equal(new URL(new FuckPilotClient({ token: srv.token }).baseUrl).port, String(DEFAULT_CONFIG.port));
  const paths = [];
  const redirect = http.createServer((req, res) => {
    paths.push(req.url);
    if (paths.length === 1) res.writeHead(302, { Location: '/unexpected' });
    res.end();
  });
  redirect.listen(0, '127.0.0.1');
  await once(redirect, 'listening');
  try {
    const sdk = new FuckPilotClient({ baseUrl: 'http://127.0.0.1:' + redirect.address().port, token: 'fixture' });
    await assert.rejects(sdk.protocol(), { code: 'network_error' });
    assert.deepEqual(paths, ['/api/v1/protocol']);
  } finally {
    redirect.close();
  }
});

test('stopping in a delivery callback discards the rest of the polled batch', async () => {
  const sdk = new FuckPilotClient({ baseUrl, token: srv.token, adapter: 'sdk-agent', sessionId: 'batch' });
  for (const id of ['one', 'two']) {
    ds.push(ROAST);
    await sdk.submitTurn(turn(id));
  }
  assert.equal((await sdk.pollFeedback()).items.length, 2);
  const outcome = await sdk.startFeedbackLoop({
    deliver: async () => { await sdk.stopSession(); }, pollIntervalMs: 50, signal: AbortSignal.timeout(3000),
  });
  assert.deepEqual(outcome, { reason: 'session_stopped', delivered: 0 });
});

test('automatic feedback loop ACKs only after host delivery and can be aborted', async () => {
  const loopClient = new FuckPilotClient({ baseUrl, token: srv.token, adapter: 'sdk-agent', sessionId: 'sdk-loop' });
  ds.push(ROAST);
  const judged = await loopClient.submitTurn(turn('sdk-loop-1'));
  assert.equal(judged.action, 'roast');
  const abort = new AbortController();
  const delivered = [];
  const running = loopClient.startFeedbackLoop({
    signal: abort.signal,
    pollIntervalMs: 50,
    via: 'sdk-loop-host',
    deliver: async (text, item) => { delivered.push({ text, id: item.id }); return true; },
  });
  await eventually(() => readRecords().find((item) => item.id === judged.recordId)?.delivered === true, 'feedback was not acknowledged');
  abort.abort();
  const outcome = await running;
  assert.equal(outcome.reason, 'aborted');
  assert.equal(outcome.delivered, 1);
  assert.equal(delivered.length, 1);
  assert.equal((await loopClient.pollFeedback()).items.length, 0);
  assert.equal(readRecords().find((item) => item.id === judged.recordId).deliveredVia, 'sdk-loop-host');
});

test('a failed host callback is not ACKed and remains available for retry', async () => {
  const retryClient = new FuckPilotClient({ baseUrl, token: srv.token, adapter: 'sdk-agent', sessionId: 'sdk-retry' });
  ds.push(ROAST);
  const judged = await retryClient.submitTurn(turn('sdk-retry-1'));
  assert.equal(judged.action, 'roast');
  const abort = new AbortController();
  const errors = [];
  const running = retryClient.startFeedbackLoop({
    signal: abort.signal,
    pollIntervalMs: 50,
    deliver: async () => { throw new Error('host input is unavailable'); },
    onError: async (error, item) => { errors.push({ error: error.message, id: item.id }); abort.abort(); },
  });
  const outcome = await running;
  assert.equal(outcome.delivered, 0);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].error, 'host input is unavailable');
  const pending = await retryClient.pollFeedback();
  assert.equal(pending.items.length, 1);
  assert.equal(pending.items[0].id, errors[0].id);
  assert.equal(readRecords().find((item) => item.id === judged.recordId).delivered, false);
  await retryClient.stopSession();
});

test('void host callbacks never ACK and repeated exceptions pause the feedback loop', async () => {
  for (const ambiguous of [true, false]) {
    const client = new FuckPilotClient({ baseUrl, token: srv.token, adapter: 'sdk-agent', sessionId: 'pause-' + ambiguous });
    ds.push(ROAST);
    const turnResult = await client.submitTurn(turn('pause-' + ambiguous));
    let calls = 0;
    const outcome = await client.startFeedbackLoop({
      signal: AbortSignal.timeout(3000), pollIntervalMs: 50, onError: () => {},
      deliver() { calls++; if (!ambiguous) throw new Error('not available'); },
    });
    assert.equal(calls, ambiguous ? 1 : 3);
    assert.deepEqual(outcome, { reason: 'delivery_paused', delivered: 0 });
    assert.equal(readRecords().find(r => r.id === turnResult.recordId).delivered, false);
    await client.stopSession();
  }
});

test('authentication, timeout, blocker, and safe-stop surfaces use typed SDK results', async () => {
  const wrong = new FuckPilotClient({ baseUrl, token: '0'.repeat(48), adapter: 'sdk-agent', sessionId: 'wrong-auth' });
  await assert.rejects(wrong.protocol(), (error) => error instanceof FuckPilotError && error.status === 403);

  const slow = new FuckPilotClient({
    baseUrl,
    token: srv.token,
    adapter: 'sdk-agent',
    sessionId: 'timeout',
    timeoutMs: 15,
    fetch: async (_url, options) => new Promise((_, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
    }),
  });
  await assert.rejects(slow.protocol(), (error) => error instanceof FuckPilotError && error.code === 'timeout');

  const runtimeClient = new FuckPilotClient({ baseUrl, token: srv.token, adapter: 'sdk-agent', sessionId: 'sdk-blocker' });
  const before = ds.requests.length;
  const blocked = await runtimeClient.submitTurn({ items: [{ kind: 'runtime', status: 'workspace_initializing' }] });
  assert.equal(blocked.action, 'pass');
  assert.equal(blocked.reason, 'objective_blocker');
  assert.equal(blocked.blocker.kind, 'initializing');
  assert.equal(ds.requests.length, before);

  const stopClient = new FuckPilotClient({ baseUrl, token: srv.token, adapter: 'sdk-agent', sessionId: 'sdk-stop' });
  ds.push(ROAST);
  await stopClient.submitTurn(turn('sdk-stop-1'));
  const stopped = await stopClient.stopSession();
  assert.equal(stopped.stopped, true);
  assert.equal(stopped.discarded, 1);
  assert.equal((await stopClient.pollFeedback()).items.length, 0);
  const calls = ds.requests.length;
  const silent = await stopClient.submitTurn(turn('sdk-stop-2'));
  assert.equal(silent.reason, 'session_stopped');
  assert.equal(ds.requests.length, calls);
  assert.equal((await stopClient.resumeSession()).stopped, false);
});

test.after(async () => {
  await srv.close();
  await ds.close();
  env.cleanup();
});
