import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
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

const { chatJSON, listModels, probeProvider, normalizeProviderBaseUrl } = await import('../../src/model-client.mjs');
const { saveConfig, getProviderApiKey } = await import('../../src/config.mjs');
const { handleTurn } = await import('../../src/engine.mjs');
const { readRecords } = await import('../../src/store.mjs');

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

test('the engine uses a keyless local provider end to end and still gates cloud providers without keys', async () => {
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
  assert.equal(cloud.action, 'pass');
  assert.equal(cloud.reason, 'no_key');
  assert.equal(requests.length, before);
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
    assert.equal(getProviderApiKey('openai').key, '', 'probe credentials must not be persisted');

    const unknown = await fetch(`${api}/api/v1/providers/probe`, {
      method: 'POST', headers, body: JSON.stringify({ provider: 'not-a-provider' }),
    });
    assert.equal(unknown.status, 400);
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
