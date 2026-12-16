// The daemon's HTTP surface: auth, host checks, state, config, extension bridge, export.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate, fakeDeepSeek, ROAST } from './helpers.mjs';

const env = isolate('daemon');
process.env.FUCKPILOT_NO_HOTKEY = '1';
const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, port: 23990 });
const { startServer, exportSnapshot } = await import('../../src/daemon/server.mjs');
const srv = await startServer({ quiet: true });
const base = `http://127.0.0.1:${srv.port}`;
const H = { 'x-fuckpilot-token': srv.token, 'Content-Type': 'application/json' };
const EXT = { Origin: 'chrome-extension://cnmmcbncmaamapplnkedpldmdjjkhomf', 'Content-Type': 'application/json' };

test('dashboard is served with the token injected and a strict CSP', async () => {
  const r = await fetch(base + '/');
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, new RegExp(`content="${srv.token}"`));
  assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal((await fetch(base + '/app.js')).status, 200);
  assert.equal((await fetch(base + '/../package.json')).status, 404);
});

test('API refuses callers without the token or an extension origin', async () => {
  assert.equal((await fetch(base + '/api/state')).status, 403);
  assert.equal((await fetch(base + '/api/state', { headers: { Origin: 'https://evil.example' } })).status, 403);
  const ext = await fetch(base + '/api/state', { headers: EXT });
  assert.equal(ext.status, 403); // extensions only get the web bridge
  assert.equal((await fetch(base + '/api/state', { headers: H })).status, 200);
});

test('DNS-rebinding guard: wrong Host header is rejected', async () => {
  const http = await import('node:http');
  const status = await new Promise((resolve) => {
    http.get({ host: '127.0.0.1', port: srv.port, path: '/api/ping', headers: { Host: 'evil.example:' + srv.port } }, (res) => resolve(res.statusCode));
  });
  assert.equal(status, 421);
});

test('config updates are whitelisted and sanitized', async () => {
  const r = await (await fetch(base + '/api/config', { method: 'POST', headers: H, body: JSON.stringify({ fireLevel: 9, persona: 'yin_yang', baseUrl: 'https://evil.example' }) })).json();
  assert.equal(r.config.fireLevel, 5);
  assert.equal(r.config.persona, 'yin_yang');
  assert.equal(r.config.baseUrl, ds.baseUrl);
});

test('key endpoint rejects malformed keys without calling out', async () => {
  const before = ds.requests.length;
  const r = await (await fetch(base + '/api/key', { method: 'POST', headers: H, body: JSON.stringify({ apiKey: 'hello' }) })).json();
  assert.deepEqual(r, { ok: false, reason: 'format' });
  assert.equal(ds.requests.length, before);
});

test('key endpoint verifies the key against the API before saving it', async () => {
  ds.pushRaw('{"ok":true}');
  const r = await (await fetch(base + '/api/key', { method: 'POST', headers: H, body: JSON.stringify({ apiKey: 'sk-abcdefghijklmnopqrstuvwx' }) })).json();
  assert.equal(r.ok, true);
  const st = await (await fetch(base + '/api/state', { headers: H })).json();
  assert.equal(st.key.present, true);
  assert.equal(st.key.masked, 'sk-ab••••uvwx');
  assert.ok(!JSON.stringify(st).includes('sk-abcdefghijklmnopqrstuvwx'));
});

test('a DeepSeek key already in the environment is offered, and adopted only on request', async () => {
  const { saveApiKey: save } = await import('../../src/config.mjs');
  save('');
  process.env.CODEX_DEEPSEEK_OFFICIAL_API_KEY = 'sk-detecteddetecteddetected';
  let st = await (await fetch(base + '/api/state', { headers: H })).json();
  assert.equal(st.key.present, false, 'never used silently');
  assert.deepEqual(st.key.detected, [{ source: 'CODEX_DEEPSEEK_OFFICIAL_API_KEY', masked: 'sk-de••••cted' }]);
  assert.equal((await (await fetch(base + '/api/key/use-detected', { method: 'POST', headers: H, body: JSON.stringify({ source: 'PATH' }) })).json()).ok, false);
  ds.pushRaw('{"ok":true}');
  const r = await (await fetch(base + '/api/key/use-detected', { method: 'POST', headers: H, body: JSON.stringify({ source: 'CODEX_DEEPSEEK_OFFICIAL_API_KEY' }) })).json();
  assert.equal(r.ok, true);
  assert.equal(ds.requests.at(-1).headers.authorization, 'Bearer sk-detecteddetecteddetected');
  st = await (await fetch(base + '/api/state', { headers: H })).json();
  assert.equal(st.key.present, true);
  delete process.env.CODEX_DEEPSEEK_OFFICIAL_API_KEY;
});

test('browser bridge: a web turn is judged and the roast comes back for the extension to send', async () => {
  saveConfig({ fireLevel: 3, persona: 'grumpy_senior' });
  saveApiKey('sk-testkeytestkeytestkey');
  const hello = await (await fetch(base + '/api/web/hello', { method: 'POST', headers: EXT, body: JSON.stringify({ platform: 'chatgpt' }) })).json();
  assert.equal(hello.ok, true);
  assert.equal(hello.hasKey, true);
  ds.push({ ...ROAST, crimes: ['perfunctory'], roast: '操，让你写代码，你给我写散文？' });
  const r = await (await fetch(base + '/api/web/turn', { method: 'POST', headers: EXT, body: JSON.stringify({ platform: 'chatgpt', conversationId: 'abc-123', userText: '给我一个可运行的 Python 脚本，统计文件行数', assistantText: '统计行数有很多方法，你可以考虑使用各种工具……', messageId: 'm1' }) })).json();
  assert.equal(r.action, 'roast');
  assert.match(r.message, /写散文/);
  const receipt = overrides => fetch(base + '/api/web/delivered', { method: 'POST', headers: EXT,
    body: JSON.stringify({ platform: 'chatgpt', conversationId: 'abc-123', recordId: r.recordId, attempt: r.attempt, ...overrides }) });
  assert.equal((await receipt({ ok: true })).status, 400);
  assert.equal((await receipt({ status: 'confirmed', proof: 'exact_user_turn' })).status, 409);
  assert.equal((await receipt({ status: 'sent', conversationId: 'another' })).status, 409);
  assert.equal((await receipt({ status: 'sent' })).status, 200);
  assert.equal((await receipt({ status: 'confirmed' })).status, 409);
  assert.equal((await receipt({ status: 'confirmed', proof: 'exact_user_turn' })).status, 200);
  assert.equal((await receipt({ status: 'failed' })).status, 409);
  const st = await (await fetch(base + '/api/state', { headers: H })).json();
  const rec = st.recent.find((x) => x.id === r.recordId);
  assert.equal(rec.delivered, true);
  assert.equal(rec.deliveredVia, 'extension');
  assert.equal(rec.agentName, 'ChatGPT');
  assert.ok(st.adapters.find((a) => a.id === 'chatgpt-web').lastSeen > 0);
});

test('roast-now on the latest web session queues it for the extension to pick up', async () => {
  ds.push({ ...ROAST, roast: '妈的，用户按了快捷键，说明你真的很欠。' });
  const r = await (await fetch(base + '/api/roast-now', { method: 'POST', headers: H, body: '{}' })).json();
  assert.equal(r.ok, true);
  assert.equal(r.delivery, 'queued');
  const p = await (await fetch(base + '/api/web/pending?platform=chatgpt&conversationId=abc-123', { headers: EXT })).json();
  assert.equal(p.items.length, 1);
  assert.match(p.items[0].text, /快捷键/);
  const again = await (await fetch(base + '/api/web/pending?platform=chatgpt&conversationId=abc-123', { headers: EXT })).json();
  assert.equal(again.items.length, 0);
  const [item] = p.items;
  const report = { platform: 'chatgpt', conversationId: 'abc-123', recordId: item.recordId,
    attempt: item.attempt, status: 'failed', code: 'draft_present', error: 'private raw command text' };
  const failed = await fetch(base + '/api/web/delivered', { method: 'POST', headers: EXT, body: JSON.stringify(report) });
  assert.equal(failed.status, 200);
  const state = await (await fetch(base + '/api/state', { headers: H })).json();
  const row = state.recent.find(x => x.id === item.recordId);
  assert.equal(row.deliveryStatus, 'failed');
  assert.equal(row.retryable, true);
  assert.equal(row.roast, undefined);
  assert.equal(row.diagnostic.code, 'draft_present');
  assert.equal(JSON.stringify(state).includes(report.error), false);
  assert.equal((await (await fetch(base + '/api/web/status', { headers: EXT })).json()).roasts, 1);
  const calls = ds.requests.length;
  const retry = headers => fetch(base + '/api/delivery/retry', { method: 'POST', headers, body: JSON.stringify({ recordId: item.recordId }) });
  assert.equal((await retry(EXT)).status, 403);
  const retries = await Promise.all([retry(H), retry(H)]);
  const results = await Promise.all(retries.map(x => x.json()));
  assert.equal(results.filter(x => x.delivery === 'queued').length, 1);
  assert.equal(ds.requests.length, calls);
  const next = await (await fetch(base + '/api/web/pending?platform=chatgpt&conversationId=abc-123', { headers: EXT })).json();
  assert.equal(next.items.length, 1);
  assert.equal(next.items[0].text, item.text);
  assert.notEqual(next.items[0].attempt, item.attempt);
  assert.equal((await fetch(base + '/api/web/delivered', { method: 'POST', headers: EXT, body: JSON.stringify(report) })).status, 409);
});

test('export writes a read-only snapshot; redaction strips prompts and paths', async () => {
  const out = path.join(env.root, 'snap');
  exportSnapshot(out, { redact: true });
  const st = JSON.parse(fs.readFileSync(path.join(out, 'state.json'), 'utf8'));
  assert.ok(fs.existsSync(path.join(out, 'index.html')));
  assert.equal(st.snapshot.redacted, true);
  assert.ok(st.recent.length > 0);
  assert.ok(st.recent.every((r) => r.request === '' && r.cwd === ''));
  assert.equal(st.key.masked, '');
});

test('adapter API returns user guidance outside the agent message and exposes the blocker in local status', async () => {
  const before = ds.requests.length;
  const post = (body) => fetch(base + '/api/adapter/turn', {
    method: 'POST', headers: H, body: JSON.stringify({ adapter: 'external', sessionId: 'denied', request: 'edit settings', ...body }),
  }).then((r) => r.json());
  const action = { name: 'Write', input: { file_path: 'settings.json', content: 'private edit' }, output: { status: 'denied' } };
  const r = await post({ actions: [action], finalMessage: 'Please approve this edit.' });
  assert.equal(r.action, 'pass');
  assert.equal(r.message, '');
  assert.equal(r.record, null);
  assert.match(r.guidance, /settings\.json/);
  assert.deepEqual(r.blocker, { kind: 'approval', operation: 'Write · settings.json' });
  assert.equal((await post({ actions: [action], continuation: true, forced: true })).reason, 'repeated_blocker');
  const state = await (await fetch(base + '/api/state', { headers: H })).json();
  assert.deepEqual(state.sessions.find((s) => s.adapter === 'external').blockers, [r.blocker]);
  const quota = await post({ turnId: 'new', items: [{ kind: 'runtime', status: 'quota_exhausted' }] });
  assert.equal(quota.blocker.kind, 'quota');
  assert.equal(ds.requests.length, before);
});

test('dossier API exposes the local long-term record and filters by subject', async () => {
  const { appendRecord } = await import('../../src/store.mjs');
  appendRecord({
    id: 'dossier-api-1',
    ts: Date.now(),
    verdict: 'roast',
    source: 'auto',
    delivered: true,
    deliveredVia: 'hook',
    deliveryStatus: 'confirmed',
    agentName: 'Claude Code',
    adapter: 'claude-code',
    model: 'claude-opus-5-5',
    sessionId: 'dossier-session',
    severity: 4,
    crimes: ['fake_done'],
    signals: ['pushes_work_to_user'],
    stubbornness: [],
    request: 'private request text',
  });
  assert.equal((await fetch(base + '/api/dossier')).status, 403);
  const all = await (await fetch(base + '/api/dossier', { headers: H })).json();
  const subject = all.subjects.find((s) => s.key === 'Claude Code · claude-opus-5-5');
  assert.ok(subject);
  assert.equal(subject.offenses, 1);
  assert.equal(subject.status, 'first');
  assert.equal(all.categories.length, 5);
  assert.equal(subject.categories.find((c) => c.id === 'manual_handoff').count, 1);
  assert.ok(!JSON.stringify(all).includes('private request text'));
  const scoped = await (await fetch(base + '/api/dossier?subject=opus-5-5', { headers: H })).json();
  assert.equal(scoped.subjects.length, 1);
  assert.equal(scoped.subjects[0].key, 'Claude Code · claude-opus-5-5');
  assert.equal((await fetch(base + '/api/dossier?subject=missing-model', { headers: H })).status, 404);
  const state = await (await fetch(base + '/api/state', { headers: H })).json();
  assert.ok(state.dossier.subjects.some((s) => s.key === 'Claude Code · claude-opus-5-5'));
  assert.equal(state.catalog.dossierCategories.length, 5);
});

test('FP-11: only the installed extension may use the web bridge, never the global hotkey', async () => {
  for (const scheme of ['chrome', 'moz', 'ms-browser']) {
    const headers = { ...EXT, Origin: scheme + '-extension://' + 'a'.repeat(32) };
    for (const route of ['/api/web/turn', '/api/roast-now', '/api/web/hello']) {
      const res = await fetch(base + route, { headers, method: 'POST', body: '{}' });
      assert.equal(res.status, 403);
      assert.equal(res.headers.get('access-control-allow-origin'), null);
      const preflight = await fetch(base + route, { headers, method: 'OPTIONS' });
      assert.equal(preflight.headers.get('access-control-allow-origin'), null);
    }
  }
  assert.equal((await fetch(base + '/api/roast-now', { method: 'POST', headers: EXT, body: '{}' })).status, 403);
});

test('FP-04/05: daily cap notice survives web, HTTP and v1 envelopes', async () => {
  const { updateState, todayBucket } = await import('../../src/store.mjs');
  saveConfig({ dailyCallLimit: 1, judgeMode: 'every_turn', unreviewedPolicy: 'strict' });
  updateState((state) => { todayBucket(state).calls = 1; });
  const request = 'fix login and run tests', final = 'Fixed, all tests passed.';
  const items = [{ kind: 'user', text: request, human: true }, { kind: 'assistant', text: final }];
  for (const [url, headers, body] of [
    ['/api/web/turn', EXT, { conversationId: 'cap-web', platform: 'chatgpt', userText: request, assistantText: final }],
    ['/api/adapter/turn', H, { adapter: 'contract-agent', sessionId: 'cap-legacy', items }],
    ['/api/v1/turns', H, { schema: 'fuckpilot.adapter.v1', adapter: 'contract-agent', sessionId: 'cap-v1', turnId: 'cap', delivery: 'sync', items }],
  ]) {
    const res = await fetch(base + url, { method: 'POST', headers, body: JSON.stringify(body) });
    const data = await res.json();
    assert.equal(data.reason, 'daily_call_limit', url + JSON.stringify(data));
    assert.equal(data.reviewed, false);
    assert.ok(data.strict && data.notify && data.guidance);
    assert.equal(data.message, '');
  }
});

test.after(async () => {
  await srv.close();
  await ds.close();
  env.cleanup();
});
