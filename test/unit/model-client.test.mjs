import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { isolate, ROAST } from './helpers.mjs';

const env = isolate('model-transports');
process.env.APPDATA = path.join(env.root, 'appdata');
process.env.XDG_CONFIG_HOME = path.join(env.root, 'xdg');
const ENV_NAMES = [
  'DEEPSEEK_API_KEY', 'CODEX_DEEPSEEK_OFFICIAL_API_KEY', 'DEEPSEEK_OFFICIAL_API_KEY',
  'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY',
  'OPENROUTER_API_KEY', 'FUCKPILOT_CUSTOM_API_KEY',
];
const savedEnv = Object.fromEntries(ENV_NAMES.map((name) => [name, process.env[name]]));
for (const name of ENV_NAMES) delete process.env[name];

const { chatJSON, listModels, probeProvider, normalizeProviderBaseUrl, resetProviderHealth } = await import('../../src/model-client.mjs');
const { priceUsage } = await import('../../src/pricing.mjs');
const { checkGuards } = await import('../../src/guard.mjs');
const { localDate } = await import('../../src/util.mjs');
const { saveConfig, loadConfig, saveProviderApiKey, getProviderApiKey } = await import('../../src/config.mjs');
const { handleTurn } = await import('../../src/engine.mjs');
const { readRecords, readState } = await import('../../src/store.mjs');
const { learnVoiceProfile } = await import('../../src/voice.mjs');
const { fpPaths } = await import('../../src/paths.mjs');

const DS_KEY = 'sk-testkeytestkeytestkey';
const OPENAI_KEY = ['sk', 'modeltransportopenaifake'].join('-');
const ANTHROPIC_KEY = ['sk-ant', 'modeltransportfake'].join('-');
const GEMINI_KEY = ['gemini', 'modeltransportfake'].join('-');
const requests = [];
const overrides = [];

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8');
    let body = null;
    try { body = raw ? JSON.parse(raw) : null; } catch {}
    const record = { method: req.method, url: req.url, headers: req.headers, body };
    requests.push(record);
    const override = overrides.shift();
    const send = (status, payload, headers = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
      res.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
    };
    if (override) return send(override.status || 200, override.body, override.headers);

    if (req.method === 'POST' && req.url.endsWith('/chat/completions')) {
      return send(200, {
        choices: [{ message: { content: JSON.stringify(ROAST) } }],
        usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18, prompt_cache_hit_tokens: 3, prompt_cache_miss_tokens: 8 },
        model: body.model,
      });
    }
    if (req.method === 'POST' && req.url === '/v1/messages') {
      return send(200, {
        content: [{ type: 'text', text: `\`\`\`json\n${JSON.stringify(ROAST)}\n\`\`\`` }],
        usage: { input_tokens: 13, output_tokens: 5 },
        model: body.model,
      });
    }
    if (req.method === 'POST' && req.url.includes(':generateContent')) {
      return send(200, {
        candidates: [{ content: { parts: [{ text: JSON.stringify(ROAST) }] } }],
        usageMetadata: { promptTokenCount: 17, candidatesTokenCount: 4, totalTokenCount: 21 },
        modelVersion: body.model,
      });
    }
    if (req.method === 'GET' && req.url.startsWith('/v1/models')) {
      if (req.headers['x-api-key']) {
        return send(200, { data: [{ id: 'claude-test', display_name: 'Claude Test' }], has_more: false });
      }
      return send(200, { data: [{ id: 'gpt-test', object: 'model' }, { id: 'gpt-other', object: 'model' }] });
    }
    if (req.method === 'GET' && req.url === '/v1beta/models') {
      return send(200, {
        models: [
          { name: 'models/gemini-test', displayName: 'Gemini Test', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/embedding-only', supportedGenerationMethods: ['embedContent'] },
        ],
      });
    }
    return send(404, { error: 'unknown test route' });
  });
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;

function options(provider, apiKey, model) {
  return {
    provider, apiKey, model,
    baseUrl: provider === 'openai' || ['deepseek', 'openrouter', 'ollama', 'lmstudio', 'custom'].includes(provider)
      ? `${origin}/v1`
      : origin,
    system: 'Return the requested verdict JSON.',
    user: 'A failing test was claimed as passing.',
    temperature: 0.7,
    maxTokens: 123,
    timeoutMs: 3000,
    retries: 0,
  };
}

test('OpenAI-compatible chat omits DeepSeek-only fields and never invents non-DeepSeek cost', async () => {
  const out = await chatJSON(options('openai', OPENAI_KEY, 'gpt-test'));
  assert.equal(out.data.verdict, 'roast');
  assert.equal(out.provider, 'openai');
  assert.equal(out.model, 'gpt-test');
  assert.equal(out.usage.total_tokens, 18);
  assert.equal(out.costUSD, 0);
  assert.equal(out.costEstimated, false);
  const req = requests.at(-1);
  assert.equal(req.url, '/v1/chat/completions');
  assert.equal(req.headers.authorization, `Bearer ${OPENAI_KEY}`);
  assert.equal(Object.hasOwn(req.body, 'thinking'), false);
  assert.deepEqual(req.body.response_format, { type: 'json_object' });
  assert.equal(req.body.max_tokens, 123);

  const deepseek = await chatJSON(options('deepseek', DS_KEY, 'deepseek-flash'));
  assert.equal(deepseek.costEstimated, true);
  assert.equal(deepseek.costUSD > 0, true);
  assert.deepEqual(requests.at(-1).body.thinking, { type: 'disabled' });
});

test('Anthropic Messages and Gemini GenerateContent use native envelopes and normalize usage', async () => {
  const anthropic = await chatJSON(options('anthropic', ANTHROPIC_KEY, 'claude-test'));
  assert.equal(anthropic.data.verdict, 'roast');
  assert.deepEqual(anthropic.usage, { prompt_tokens: 13, completion_tokens: 5, total_tokens: 18 });
  assert.equal(anthropic.costUSD, 0);
  const aReq = requests.at(-1);
  assert.equal(aReq.url, '/v1/messages');
  assert.equal(aReq.headers['x-api-key'], ANTHROPIC_KEY);
  assert.equal(aReq.headers['anthropic-version'], '2023-06-01');
  assert.equal(aReq.body.system, 'Return the requested verdict JSON.');
  assert.deepEqual(aReq.body.messages, [{ role: 'user', content: 'A failing test was claimed as passing.' }]);
  assert.equal(aReq.body.max_tokens, 123);
  assert.equal(Object.hasOwn(aReq.body, 'temperature'), false);

  const gemini = await chatJSON(options('gemini', GEMINI_KEY, 'gemini-test'));
  assert.equal(gemini.data.verdict, 'roast');
  assert.deepEqual(gemini.usage, { prompt_tokens: 17, completion_tokens: 4, total_tokens: 21 });
  const gReq = requests.at(-1);
  assert.equal(gReq.url, '/v1beta/models/gemini-test:generateContent');
  assert.equal(gReq.headers['x-goog-api-key'], GEMINI_KEY);
  assert.equal(gReq.url.includes(GEMINI_KEY), false);
  assert.equal(gReq.body.generationConfig.responseMimeType, 'application/json');
  assert.equal(gReq.body.generationConfig.maxOutputTokens, 123);
  assert.equal(gReq.body.contents[0].role, 'user');
});

test('native usage includes thought tokens, cache reads and cache writes without leaking response metadata', async () => {
  overrides.push({
    body: {
      candidates: [{ content: { parts: [{ thought: true, text: 'private' }, { text: '{"verdict":"pass"}' }] } }],
      usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3, thoughtsTokenCount: 8, totalTokenCount: 18 },
    },
  });
  const gemini = await chatJSON(options('gemini', GEMINI_KEY, 'gemini-2.5-flash'));
  assert.deepEqual(gemini.usage, { prompt_tokens: 7, completion_tokens: 11, total_tokens: 18 });
  assert.equal(gemini.raw.includes('private'), false);
  overrides.push({
    body: {
      content: [{ type: 'text', text: '{"verdict":"pass"}' }],
      usage: { input_tokens: 5, cache_creation_input_tokens: 7, cache_read_input_tokens: 12, output_tokens: 3 },
    },
  });
  const claude = await chatJSON(options('anthropic', ANTHROPIC_KEY, 'claude-test'));
  assert.deepEqual(claude.usage, { prompt_tokens: 24, completion_tokens: 3, total_tokens: 27 });
  overrides.push({ body: { data: [{ id: OPENAI_KEY }, { id: 'public' }] } });
  const probe = await probeProvider(options('openai', OPENAI_KEY, 'public'));
  assert.equal(probe.ready, true);
  assert.equal(JSON.stringify(probe).includes(OPENAI_KEY), false);
});

test('model discovery covers all OpenAI-compatible providers plus Anthropic and Gemini', async () => {
  for (const provider of ['deepseek', 'openai', 'openrouter', 'ollama', 'lmstudio', 'custom']) {
    const cloud = ['deepseek', 'openai', 'openrouter'].includes(provider);
    const listed = await listModels({
      provider,
      apiKey: cloud ? DS_KEY : '',
      baseUrl: `${origin}/v1`,
      timeoutMs: 3000,
    });
    assert.deepEqual(listed.models.map((model) => model.id), ['gpt-test', 'gpt-other'], provider);
    assert.equal(listed.truncated, false);
    const req = requests.at(-1);
    assert.equal(req.url, '/v1/models');
    assert.equal(Boolean(req.headers.authorization), cloud, provider);
  }
  const anthropic = await listModels({ provider: 'anthropic', apiKey: ANTHROPIC_KEY, baseUrl: origin });
  assert.deepEqual(anthropic.models, [{ id: 'claude-test', name: 'Claude Test' }]);
  const gemini = await listModels({ provider: 'gemini', apiKey: GEMINI_KEY, baseUrl: origin });
  assert.deepEqual(gemini.models, [{ id: 'gemini-test', name: 'Gemini Test' }], 'non-generative models are filtered');
});

test('connection probes distinguish ready, unavailable models, auth failure, and redact secrets', async () => {
  const ready = await probeProvider({
    provider: 'openai', apiKey: OPENAI_KEY, baseUrl: `${origin}/v1`, model: 'gpt-test',
  });
  assert.equal(ready.ok, true);
  assert.equal(ready.ready, true);
  assert.equal(ready.reason, null);
  assert.equal(ready.selectedModelAvailable, true);
  assert.equal(JSON.stringify(ready).includes(OPENAI_KEY), false);

  const unavailable = await probeProvider({
    provider: 'gemini', apiKey: GEMINI_KEY, baseUrl: origin, model: 'gemini-missing',
  });
  assert.equal(unavailable.ok, true);
  assert.equal(unavailable.ready, false);
  assert.equal(unavailable.reason, 'selected_model_unavailable');

  overrides.push({ status: 401, body: { error: `bad key ${OPENAI_KEY}` } });
  const denied = await probeProvider({
    provider: 'openai', apiKey: OPENAI_KEY, baseUrl: `${origin}/v1`, model: 'gpt-test',
  });
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 401);
  assert.equal(denied.code, 'invalid_key');
  assert.equal(JSON.stringify(denied).includes(OPENAI_KEY), false);

  assert.throws(() => normalizeProviderBaseUrl('https://user:secret@example.com/v1', 'custom'), /without credentials/);
  assert.throws(() => normalizeProviderBaseUrl('https://example.com/v1?api_key=secret', 'custom'), /without credentials/);
});

test('Anthropic retries a transient failure without changing the verdict contract', async () => {
  overrides.push({ status: 500, body: { error: 'temporary' } });
  const before = requests.length;
  const out = await chatJSON({ ...options('anthropic', ANTHROPIC_KEY, 'claude-test'), retries: 1 });
  assert.equal(out.data.verdict, 'roast');
  assert.equal(requests.length, before + 2);
  assert.equal(requests.at(-1).url, '/v1/messages');
});

test('the engine uses a keyless local provider end to end and never calls a cloud provider without its key', async () => {
  saveConfig({
    provider: 'lmstudio',
    providers: { lmstudio: { baseUrl: `${origin}/v1`, model: 'local-test' } },
    language: 'zh', judgeMode: 'every_turn', sessionCooldownSec: 0,
    minSeverity: 1, dailyCallLimit: 1000, dailyBudgetUSD: 20, maxRoastsPerSessionHour: 100,
  });
  const items = [
    { kind: 'user', text: '修好登录并运行测试', human: true },
    { kind: 'tool', name: 'Bash', input: 'npm test', output: '1 failed', isError: true, exitCode: 1 },
    { kind: 'assistant', text: '全部测试都通过了。' },
  ];
  const local = await handleTurn({ adapter: 'claude', sessionId: 'local-engine', turnId: 'local-engine-1', items });
  assert.equal(local.action, 'roast');
  const localReq = requests.at(-1);
  assert.equal(localReq.url, '/v1/chat/completions');
  assert.equal(localReq.body.model, 'local-test');
  assert.equal(localReq.headers.authorization, undefined);
  const record = readRecords().at(-1);
  assert.equal(record.judgeProvider, 'lmstudio');
  assert.equal(record.judgeModel, 'local-test');

  saveConfig({ provider: 'openai', providers: { openai: { baseUrl: `${origin}/v1`, model: 'gpt-test' } } });
  const before = requests.length;
  const cloud = await handleTurn({ adapter: 'claude', sessionId: 'cloud-without-key', turnId: 'cloud-without-key-1', items });
  assert.equal(cloud.record.judgeProvider, 'local', 'the local rules stand in');
  assert.equal(cloud.record.judgeCalls, 0);
  assert.equal(requests.length, before);
});

test('provider pricing distinguishes catalog tariffs, actual charges, local calls, custom tariffs, and unpriced usage', () => {
  const usage = { prompt_tokens: 1000000, completion_tokens: 1000000, total_tokens: 2000000 };
  assert.equal(priceUsage({ provider: 'openai', model: 'gpt-4.1-mini', usage }).costUSD, 2);
  assert.equal(priceUsage({ provider: 'anthropic', model: 'claude-sonnet-4-5', usage }).costUSD, 18);
  assert.equal(priceUsage({ provider: 'gemini', model: 'gemini-2.5-flash', usage }).costUSD, 2.8);
  const local = priceUsage({ provider: 'ollama', model: 'local', usage });
  assert.deepEqual(local, { costUSD: 0, costEstimated: true, pricingSource: 'local_no_api_charge' });
  const actual = priceUsage({ provider: 'openrouter', model: 'any', usage, reportedCostUSD: 0.123 });
  assert.deepEqual(actual, { costUSD: 0.123, costEstimated: false, pricingSource: 'provider_reported' });
  const custom = priceUsage({ provider: 'custom', model: 'any', usage, profile: { pricing: { inputPerMillion: 2, outputPerMillion: 4 } } });
  assert.equal(custom.costUSD, 6);
  assert.equal(custom.pricingSource, 'profile_tariff');
  const unknown = priceUsage({ provider: 'openrouter', model: 'unpriced', usage, reportedCostUSD: null });
  assert.equal(unknown.pricingSource, 'unpriced');
  assert.equal(unknown.costEstimated, false);
});

test('explicit failover switches providers, counts real attempts, and skips a cooling primary', async () => {
  resetProviderHealth();
  const primary = { ...options('openai', OPENAI_KEY, 'gpt-test'), retries: 0 };
  const fallback = { ...options('lmstudio', '', 'local-test'), retries: 0 };
  overrides.push({ status: 500, body: { error: 'primary unavailable' } });
  const before = requests.length;
  const out = await chatJSON({ ...primary, fallbackProviders: [fallback] });
  assert.equal(out.provider, 'lmstudio');
  assert.equal(out.pricingSource, 'local_no_api_charge');
  assert.equal(out.failoverCount, 1);
  assert.equal(out.attempts.length, 2);
  assert.equal(out.attempts[0].code, 'server_unavailable');
  assert.equal(requests.length, before + 2);

  const secondBefore = requests.length;
  const second = await chatJSON({ ...primary, fallbackProviders: [fallback] });
  assert.equal(second.provider, 'lmstudio');
  assert.equal(second.attempts[0].skipped, true);
  assert.equal(second.attempts[0].code, 'provider_cooldown');
  assert.equal(requests.length, secondBefore + 1, 'cooldown skip must not issue an HTTP request');

  resetProviderHealth();
  overrides.push(
    { status: 500, body: { error: 'primary unavailable' } },
    { status: 500, body: { error: 'primary still unavailable' } },
  );
  const retried = await chatJSON({ ...primary, retries: 1, fallbackProviders: [fallback] });
  assert.equal(retried.attempts[0].httpAttempts, 2, 'provider-internal retries must be preserved');
  assert.equal(retried.attempts.reduce((sum, attempt) => sum + attempt.httpAttempts, 0), 3);

  resetProviderHealth();
  overrides.push({ status: 401, body: { error: 'bad credentials' } });
  const authBefore = requests.length;
  await assert.rejects(
    chatJSON({ ...primary, retries: 1, fallbackProviders: [fallback] }),
    (error) => {
      assert.equal(error.status, 401);
      assert.equal(error.attempts.length, 1);
      assert.equal(error.attempts[0].httpAttempts, 1);
      return true;
    },
  );
  assert.equal(requests.length, authBefore + 1, 'authentication errors must not retry or fail over');
  resetProviderHealth();
});

test('single-provider calls keep legacy retry behavior without a failover cooldown', async () => {
  resetProviderHealth();
  const primary = { ...options('openai', OPENAI_KEY, 'gpt-test'), retries: 0 };
  overrides.push({ status: 500, body: { error: 'temporary failure' } });
  await assert.rejects(chatJSON(primary), (error) => error.status === 500);
  const recovered = await chatJSON(primary);
  assert.equal(recovered.provider, 'openai');
  assert.equal(recovered.attempts.length, 1);
  assert.equal(recovered.attempts[0].skipped, undefined);
  resetProviderHealth();
});

test('engine failover persists the actual judge and settles all real attempts', async () => {
  saveProviderApiKey('openai', OPENAI_KEY);
  saveConfig({
    provider: 'openai',
    fallbackProviders: ['lmstudio'],
    providers: {
      openai: { baseUrl: `${origin}/v1`, model: 'gpt-test' },
      lmstudio: { baseUrl: `${origin}/v1`, model: 'local-test' },
    },
  });
  resetProviderHealth();
  overrides.push(
    { status: 500, body: { error: 'primary unavailable' } },
    { status: 500, body: { error: 'primary still unavailable' } },
  );
  const result = await handleTurn({
    adapter: 'claude', sessionId: 'engine-failover', turnId: 'engine-failover-1',
    items: [
      { kind: 'user', text: '修好登录并运行测试', human: true },
      { kind: 'tool', name: 'Bash', input: 'npm test', output: '1 failed', isError: true, exitCode: 1 },
      { kind: 'assistant', text: '全部测试都通过了。' },
    ],
  });
  assert.equal(result.action, 'roast');
  const record = readRecords().at(-1);
  assert.equal(record.judgeProvider, 'lmstudio');
  assert.equal(record.judgeModel, 'local-test');
  assert.equal(record.judgeCalls, 3, 'two primary HTTP attempts plus one fallback attempt');
  assert.equal(record.pricingSource, 'local_no_api_charge');
  assert.deepEqual(record.providerAttempts.map((attempt) => [attempt.provider, attempt.httpAttempts, attempt.ok]), [
    ['openai', 2, false],
    ['lmstudio', 1, true],
  ]);
  assert.equal(record.providerAttempts[1].usage.total_tokens, 18);
  resetProviderHealth();
});

test('failed chains settle real HTTP attempts, refund cooldown-only reservations, and redact every key', async () => {
  const fallbackKey = ['sk', 'modeltransportcustomfake'].join('-');
  saveProviderApiKey('openai', OPENAI_KEY);
  saveProviderApiKey('custom', fallbackKey);
  saveConfig({
    provider: 'openai',
    fallbackProviders: ['custom'],
    providers: {
      openai: { baseUrl: `${origin}/v1`, model: 'gpt-test' },
      custom: { baseUrl: `${origin}/v1`, model: 'custom-test' },
    },
  });
  resetProviderHealth();
  overrides.push(
    { status: 500, body: { error: 'primary failed once' } },
    { status: 500, body: { error: 'primary failed twice' } },
    { status: 500, body: { error: 'fallback failed once' } },
    { status: 500, body: { error: `do not log ${OPENAI_KEY} or ${fallbackKey}` } },
  );
  const day = localDate();
  const callsBefore = readState().daily[day]?.calls || 0;
  const requestsBefore = requests.length;
  const failed = await handleTurn({
    adapter: 'claude', sessionId: 'failed-chain', turnId: 'failed-chain-1',
    items: [
      { kind: 'user', text: '修好登录并运行测试', human: true },
      { kind: 'tool', name: 'Bash', input: 'npm test', output: '1 failed', isError: true, exitCode: 1 },
      { kind: 'assistant', text: '全部测试都通过了。' },
    ],
  });
  assert.equal(failed.action, 'pass');
  assert.equal(failed.reason, 'judge_error');
  assert.equal(requests.length, requestsBefore + 4);
  assert.equal((readState().daily[day]?.calls || 0) - callsBefore, 4);
  const log = readFileSync(fpPaths().hookLog, 'utf8');
  assert.doesNotMatch(log, new RegExp(OPENAI_KEY));
  assert.doesNotMatch(log, new RegExp(fallbackKey));

  const skippedCallsBefore = readState().daily[day]?.calls || 0;
  const skippedRequestsBefore = requests.length;
  const skipped = await handleTurn({
    adapter: 'claude', sessionId: 'cooldown-chain', turnId: 'cooldown-chain-1',
    items: [
      { kind: 'user', text: '再次修复并验证', human: true },
      { kind: 'tool', name: 'Bash', input: 'npm test', output: '1 failed', isError: true, exitCode: 1 },
      { kind: 'assistant', text: '全部测试都通过了。' },
    ],
  });
  assert.equal(skipped.reason, 'judge_error');
  assert.equal(requests.length, skippedRequestsBefore, 'all candidates should be on cooldown');
  assert.equal(readState().daily[day]?.calls || 0, skippedCallsBefore, 'zero HTTP attempts must refund the reservation');
  resetProviderHealth();
});

test('voice learning uses the same failover chain and audits the actual destination', async () => {
  saveProviderApiKey('openai', OPENAI_KEY);
  const config = saveConfig({
    provider: 'openai',
    fallbackProviders: ['lmstudio'],
    providers: {
      openai: { baseUrl: `${origin}/v1`, model: 'gpt-test' },
      lmstudio: { baseUrl: `${origin}/v1`, model: 'local-test' },
    },
  });
  resetProviderHealth();
  overrides.push({ status: 500, body: { error: 'voice primary unavailable' } }, {
    body: { choices: [{ message: { content: JSON.stringify({ tone: '直接', patience: 'impatient' }) } }], usage: { prompt_tokens: 15, completion_tokens: 5 } },
  });
  const before = requests.length;
  const learned = await learnVoiceProfile({
    samples: ['你又没跑测试就说全过，先把测试跑完。', '别道歉，去把问题修好。'],
    config,
  });
  assert.equal(learned.usedLLM, true);
  assert.equal(learned.profile.tone, '直接');
  assert.equal(requests.length, before + 2);
  assert.match(requests.at(-1).body.messages[1].content, /先把测试跑完/);
  const sent = readFileSync(fpPaths().lastSent, 'utf8');
  assert.match(sent, /LM Studio API/);
  assert.match(sent, /model local-test · voice-learn/);
  assert.doesNotMatch(sent, new RegExp(OPENAI_KEY));
  resetProviderHealth();
});

test('daily token budget blocks another model call even when dollar cost is unknown', () => {
  const config = loadConfig();
  const day = localDate();
  const decision = checkGuards({
    state: {
      dedupe: [], sessions: {},
      daily: { [day]: { calls: 0, costUSD: 0, inputTokens: config.dailyTokenLimit, outputTokens: 0 } },
    },
    sessionKey: 'token-limit', dedupeKey: '', config,
  });
  assert.equal(decision.ok, false);
  assert.equal(decision.reason, 'daily_token_limit');
});

test('versioned provider API authenticates callers, probes without persistence, and never returns raw keys', async () => {
  process.env.FUCKPILOT_NO_HOTKEY = '1';
  const { startServer } = await import('../../src/daemon/server.mjs');
  const daemon = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
  const api = `http://127.0.0.1:${daemon.port}`;
  const headers = { 'x-fuckpilot-token': daemon.token, 'Content-Type': 'application/json' };
  try {
    const unauthenticated = await fetch(`${api}/api/v1/providers`);
    assert.equal([401, 403].includes(unauthenticated.status), true);

    const catalogResponse = await fetch(`${api}/api/v1/providers`, { headers });
    const catalog = await catalogResponse.json();
    assert.equal(catalogResponse.status, 200);
    assert.equal(catalog.providers.length, 8);
    assert.equal(catalog.providers.every((provider) => !Object.hasOwn(provider.key, 'masked')), true);

    const keyBeforeProbe = getProviderApiKey('openai').key;
    const probeResponse = await fetch(`${api}/api/v1/providers/probe`, {
      method: 'POST', headers,
      body: JSON.stringify({
        provider: 'openai', apiKey: OPENAI_KEY, baseUrl: `${origin}/v1`, model: 'gpt-test',
      }),
    });
    const probe = await probeResponse.json();
    assert.equal(probeResponse.status, 200);
    assert.equal(probe.ok, true);
    assert.equal(probe.ready, true);
    assert.equal(JSON.stringify(probe).includes(OPENAI_KEY), false);
    assert.equal(requests.at(-1).headers.authorization, `Bearer ${OPENAI_KEY}`);
    assert.equal(getProviderApiKey('openai').key, keyBeforeProbe, 'probe credentials must not replace stored secrets');

    const selectResponse = await fetch(`${api}/api/v1/providers/select`, {
      method: 'POST', headers,
      body: JSON.stringify({
        provider: 'openai', model: 'gpt-other', baseUrl: `${origin}/v1`,
        pricing: { inputPerMillion: 1.25, outputPerMillion: 5 },
        fallbackProviders: ['lmstudio', 'openai', 'lmstudio', 'not-a-provider'],
      }),
    });
    const selected = await selectResponse.json();
    assert.equal(selectResponse.status, 200);
    assert.equal(selected.activeProvider, 'openai');
    assert.equal(selected.profile.model, 'gpt-other');
    assert.deepEqual(selected.profile.pricing, { inputPerMillion: 1.25, outputPerMillion: 5 });
    assert.deepEqual(selected.fallbackProviders, ['lmstudio']);
    assert.equal(loadConfig().provider, 'openai');
    assert.equal(getProviderApiKey('openai').key, keyBeforeProbe);

    const credentialUrl = new URL('https://example.test/v1');
    credentialUrl.username = 'user';
    credentialUrl.password = 'secret';
    const invalidUrl = await fetch(`${api}/api/v1/providers/select`, {
      method: 'POST', headers,
      body: JSON.stringify({ provider: 'openai', model: 'gpt-other', baseUrl: credentialUrl.href }),
    });
    assert.equal(invalidUrl.status, 400);
    assert.equal(loadConfig().providers.openai.baseUrl, `${origin}/v1`);

    const emptyModel = await fetch(`${api}/api/v1/providers/select`, {
      method: 'POST', headers, body: JSON.stringify({ provider: 'ollama', model: '' }),
    });
    assert.equal(emptyModel.status, 400);
    assert.equal(loadConfig().provider, 'openai');

    const unknown = await fetch(`${api}/api/v1/providers/probe`, {
      method: 'POST', headers, body: JSON.stringify({ provider: 'not-a-provider' }),
    });
    assert.equal(unknown.status, 400);

    const uiKey = ['sk', 'dashboardproviderfakekey'].join('-');
    const deniedKeySave = await fetch(`${api}/api/v1/providers/key`, {
      method: 'POST', headers: { ...headers, 'x-fuckpilot-token': 'wrong-token' },
      body: JSON.stringify({ provider: 'gemini', apiKey: uiKey }),
    });
    assert.equal(deniedKeySave.status, 403);
    assert.equal(getProviderApiKey('gemini').key, '');
    const keySave = await fetch(`${api}/api/v1/providers/key`, {
      method: 'POST', headers, body: JSON.stringify({ provider: 'gemini', apiKey: uiKey }),
    });
    const keySaveBody = await keySave.json();
    assert.equal(keySave.status, 200);
    assert.deepEqual(keySaveBody, { ok: true, provider: 'gemini', keyPresent: true });
    assert.equal(getProviderApiKey('gemini').key, uiKey);
    assert.equal(JSON.stringify(keySaveBody).includes(uiKey), false);
    const emptyKey = await fetch(`${api}/api/v1/providers/key`, {
      method: 'POST', headers, body: JSON.stringify({ provider: 'gemini', apiKey: '' }),
    });
    assert.equal(emptyKey.status, 400);

    saveConfig({ provider: 'lmstudio', fallbackProviders: [], providers: { lmstudio: { baseUrl: `${origin}/v1`, model: 'local-test' } } });
    const stateResponse = await fetch(`${api}/api/state`, { headers });
    const publicState = await stateResponse.json();
    assert.equal(publicState.key.present, false);
    assert.equal(publicState.key.required, false);
    assert.equal(publicState.key.configured, true);
    assert.equal(JSON.stringify(publicState).includes(uiKey), false);
    const helloResponse = await fetch(`${api}/api/web/hello`, {
      method: 'POST', headers, body: JSON.stringify({ platform: 'chatgpt' }),
    });
    const hello = await helloResponse.json();
    assert.equal(hello.hasKey, false);
    assert.equal(hello.configured, true);
  } finally {
    await daemon.close();
  }
});

test.after(async () => {
  server.close();
  await once(server, 'close');
  for (const name of ENV_NAMES) {
    if (savedEnv[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnv[name];
  }
  env.cleanup();
});
