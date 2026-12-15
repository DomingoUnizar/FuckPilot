import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate, fakeDeepSeek, ROAST } from './helpers.mjs';
import { getProviderApiKey, saveProviderApiKey, saveConfig, loadConfig } from '../../src/config.mjs';
import { PROVIDER_CATALOG } from '../../src/providers.mjs';
import { fpPaths } from '../../src/paths.mjs';
import { readState, updateState, readRecords, emptyState } from '../../src/store.mjs';
import { startServer } from '../../src/daemon/server.mjs';
import { exportSnapshot } from '../../src/daemon/snapshot.mjs';
import { runDoctor } from '../../src/doctor.mjs';
import { BUNDLE_SCHEMA, importPortableBundle } from '../../src/backup.mjs';
import { handleTurn, takeQueued } from '../../src/engine.mjs';
import { localDate } from '../../src/util.mjs';
import { resetProviderHealth } from '../../src/model-client.mjs';
import { FuckPilotClient } from '../../sdk/typescript/index.js';

const env = isolate('accept-v12');
for (const provider of Object.values(PROVIDER_CATALOG)) {
  for (const name of provider.envVars) delete process.env[name];
}
process.env.APPDATA = path.join(env.root, 'appdata');
process.env.XDG_CONFIG_HOME = path.join(env.root, 'xdg');
const main = await fakeDeepSeek();
const backup = await fakeDeepSeek();
const daemon = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
const baseUrl = 'http://127.0.0.1:' + daemon.port;
const client = new FuckPilotClient({ baseUrl, token: daemon.token, adapter: 'accept', sessionId: 'audit' });
const secret = 'fixture-custom-credential';
const turn = (turnId) => ({
  turnId, items: [{ kind: 'user', text: '检查登录测试' }, { kind: 'assistant', text: '测试都过了' }],
});
const post = async (route, body) => {
  const res = await fetch(baseUrl + '/api/' + route, {
    method: 'POST', headers: { 'x-fuckpilot-token': daemon.token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, ...await res.json() };
};
const today = () => readState().daily[localDate()];

test.beforeEach(() => {
  resetProviderHealth();
  updateState((state) => { Object.assign(state, emptyState()); delete state.judgeQuota; });
  main.requests.length = backup.requests.length = 0;
  main.setFallback({ verdict: 'pass' });
  backup.setFallback({ verdict: 'pass' });
  saveConfig({
    provider: 'lmstudio', language: 'zh', sessionCooldownSec: 0, dailyCallLimit: 30, dailyTokenLimit: 2000000,
    fallbackProviders: ['custom'],
    providers: {
      lmstudio: { model: 'judge', baseUrl: main.baseUrl },
      custom: { model: 'backup', baseUrl: backup.baseUrl },
    },
  });
  saveProviderApiKey('custom', secret);
});

test('real router passes the same redacted case and instructions to the fallback', async () => {
  main.pushError(429);
  const input = turn('fallback');
  input.items[0].text += ' ' + secret;
  const verdict = await client.submitTurn(input);
  assert.equal(verdict.reason, 'judge_pass');
  const first = main.requests[0].body;
  const second = backup.requests[0].body;
  assert.equal(second.model, 'backup');
  assert.equal(backup.requests[0].headers.authorization, 'Bearer ' + secret);
  assert.equal(main.requests[0].headers.authorization, undefined);
  assert.equal(second.messages[0].content?.length > 100, true);
  assert.deepEqual(second.messages, first.messages);
  assert.match(second.messages[1].content, /检查登录测试/);
  assert.equal(JSON.stringify(first).includes(secret), false);
  assert.equal(fs.readFileSync(fpPaths().lastSent, 'utf8').includes(secret), false);
  assert.equal(JSON.stringify(readRecords().at(-1)).includes(secret), false);
});

test('daily call cap also gates internal retries, failover and voice requests', async () => {
  saveConfig({ dailyCallLimit: 1 });
  main.pushError(503);
  await client.submitTurn(turn('budget'));
  const learned = await post('voice/learn', { samples: ['到底跑没跑测试？'], useLLM: true, activate: false });
  assert.equal(learned.usedLLM, false);
  assert.equal(main.requests.length + backup.requests.length, 1);
  assert.equal(today().calls, 1);
});

test('zero token limit means unlimited for preview, failed previews still count', async () => {
  saveConfig({ dailyTokenLimit: 0 });
  assert.equal((await post('preview', {})).ok, true);
  main.pushError(401);
  assert.equal((await post('preview', {})).ok, false);
  assert.equal(today().calls, 2);
  assert.equal(today().inputTokens, 1200);
});

test('voice fallback sends the samples and accounts for both attempts', async () => {
  main.pushError(503);
  backup.push({ tone: '直接', best_samples: ['到底跑没跑测试？'] });
  const learned = await post('voice/learn', { samples: ['到底跑没跑测试？'], useLLM: true, activate: false });
  assert.equal(learned.usedLLM, true);
  assert.deepEqual(backup.requests[0].body.messages, main.requests[0].body.messages);
  assert.equal(today().calls, 2);
  assert.equal(today().outputTokens, 150);
});

test('a provider switch on the first write preserves the legacy profile on disk', () => {
  fs.writeFileSync(fpPaths().config, JSON.stringify({ configVersion: 1, baseUrl: main.baseUrl, model: 'legacy' }));
  saveConfig({ provider: 'lmstudio', providers: { lmstudio: { model: 'local', baseUrl: backup.baseUrl } } });
  assert.equal(loadConfig().providers.deepseek.model, 'legacy');
  assert.equal(loadConfig().providers.deepseek.baseUrl, main.baseUrl);
});

test('saved credentials stay on their configured endpoint and never enter a shared snapshot', async () => {
  const probe = await post('v1/providers/probe', { provider: 'custom', baseUrl: main.baseUrl, model: 'local' });
  assert.equal(probe.ok, false);
  assert.equal(main.requests.length, 0);
  const change = await post('v1/providers/select', { provider: 'custom', baseUrl: main.baseUrl, model: 'local' });
  assert.equal(change.ok, false);
  assert.equal(getProviderApiKey('custom').key, secret);
  const dir = path.join(env.root, 'snapshot');
  exportSnapshot(dir, { redact: true });
  const state = fs.readFileSync(path.join(dir, 'state.json'), 'utf8');
  assert.equal(state.includes('••••'), false);
  assert.equal(state.includes(backup.baseUrl), false);
});

test('invalid selection and imported URLs cannot replace a key or move its destination', async () => {
  const invalid = await post('v1/providers/select', {
    provider: 'custom', model: 'new', baseUrl: main.baseUrl + '/?query=x', apiKey: 'replacement',
  });
  assert.equal(invalid.ok, false);
  assert.equal(getProviderApiKey('custom').key, secret);
  for (const merge of [false, true]) {
    assert.throws(() => importPortableBundle({
      schema: BUNDLE_SCHEMA, config: { providers: { custom: { baseUrl: main.baseUrl } } },
      pinnedMoments: ['unexpected'],
    }, { merge }), /custom endpoint/);
    assert.equal(loadConfig().providers.custom.baseUrl, backup.baseUrl);
    assert.deepEqual(readState().pinnedMoments, []);
  }
  const valid = await post('v1/providers/select', {
    provider: 'custom', model: 'new', baseUrl: main.baseUrl, apiKey: 'replacement',
  });
  assert.equal(valid.ok, true);
  assert.equal(JSON.stringify(valid).includes('replacement'), false);
  assert.equal(getProviderApiKey('custom').key, 'replacement');
  assert.equal(loadConfig().providers.custom.baseUrl, main.baseUrl);
});

test('malformed provider content is retried once, every attempt counted, and never sent to another provider', async () => {
  main.pushRaw('invalid ' + secret);
  main.pushRaw('still invalid ' + secret);
  await assert.rejects(client.submitTurn(turn('bad-response')), error =>
    error.status === 502 && error.code === 'judge_error' && error.details.stage === 'generation' &&
    !JSON.stringify(error.details).includes(secret));
  assert.equal(main.requests.length, 2);
  assert.equal(backup.requests.length, 0);
  assert.equal(today().inputTokens, 2400);
  assert.equal(fs.readFileSync(fpPaths().hookLog, 'utf8').includes(secret), false);
  assert.equal((await client.submitTurn(turn('bad-response'))).reason, 'judge_pass');
});

test('stopping after a rate limit prevents any fallback request', async () => {
  const result = await handleTurn({ ...turn('stop-during-failover'), adapter: 'accept', sessionId: 'audit' }, {
    fetchImpl: async () => {
      await client.stopSession();
      return new Response('{}', { status: 429 });
    },
  });
  assert.equal(result.reason, 'session_stopped');
  assert.equal(today().calls, 1);
  assert.equal(backup.requests.length, 0);
});

test('competing previews reserve the final daily request once, including a possible rewrite', async () => {
  saveConfig({ dailyCallLimit: 1 });
  main.setFallback({ ...ROAST, roast: 'All your tests failed. Please fix them.' });
  const results = await Promise.all([post('preview', {}), post('preview', {})]);
  assert.equal(results.filter((result) => result.ok).length, 1);
  assert.equal(main.requests.length, 1);
  assert.equal(today().calls, 1);
});

test('doctor and web bridge agree on a keyless local route, including an explicit fallback', async () => {
  const report = await runDoctor({ verifyRemote: false });
  assert.equal(report.issues.some((issue) => issue.code === 'missing_api_key'), false);
  saveConfig({ provider: 'openai', fallbackProviders: ['ollama', 'lmstudio'] });
  assert.equal((await post('web/hello', { platform: 'chatgpt' })).configured, true);
  assert.equal((await client.submitTurn(turn('fallback-only'))).reason, 'judge_pass');
  assert.equal(main.requests.length, 1);
});

test('queue keeps unacknowledged items and a forced retry keeps its v1 identity', async () => {
  main.setFallback(ROAST);
  for (let i = 0; i < 4; i++) await client.submitTurn({ ...turn('q' + i), forced: true });
  const replay = turn('q0');
  replay.items[1].text += '！';
  const repeated = await client.submitTurn({ ...replay, forced: true });
  assert.equal(repeated.reason, 'duplicate');
  assert.equal(takeQueued('accept:audit'), null);
  assert.equal((await client.pollFeedback()).items.length, 4);
  assert.equal(main.requests.length, 4);
  const [first] = (await client.pollFeedback()).items;
  updateState((state) => { state.queue['accept:audit'][0].createdAt -= 7 * 3600e3; });
  assert.deepEqual((await client.acknowledge([first.id])).missing, [first.id]);
  assert.equal((await client.pollFeedback()).items.length, 3);
});

test('session stop survives ordinary inactive-session cleanup until explicit resume', async () => {
  await client.stopSession();
  updateState((state) => { state.sessions['accept:audit'].lastSeen = Date.now() - 15 * 86400e3; });
  assert.equal((await client.getSessionStatus()).stopped, true);
  assert.equal((await client.submitTurn(turn('after-stop'))).reason, 'session_stopped');
  assert.equal(main.requests.length, 0);
});

test.after(async () => {
  await daemon.close();
  await Promise.all([main.close(), backup.close()]);
  env.cleanup();
});
