// The zero-configuration sample replay: recorded data only, never a model call.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { isolate, fakeDeepSeek, ROAST } from './helpers.mjs';

const env = isolate('sample-replay');
process.env.FUCKPILOT_NO_HOTKEY = '1';

const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
const { startServer } = await import('../../src/daemon/server.mjs');
const { SAMPLE_REPLAY_RUNS, getSampleReplay, sampleReplayLocale, buildReplayPreview } = await import('../../src/sample-replay.mjs');

saveConfig({ provider: 'deepseek', uiLanguage: 'zh', sessionCooldownSec: 0, port: 0 });
saveApiKey('');
const srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
const base = `http://127.0.0.1:${srv.port}`;
const H = { 'x-fuckpilot-token': srv.token, 'Content-Type': 'application/json' };

test.after(async () => {
  await srv.close();
  env.cleanup();
});

test('sample replay: three locales carry the full recorded story and provenance', () => {
  for (const locale of ['zh', 'en', 'es']) {
    const r = SAMPLE_REPLAY_RUNS[locale];
    assert.ok(r, `missing replay ${locale}`);
    assert.equal(r.locale, locale);
    assert.equal(r.agent, 'Claude Code');
    assert.equal(r.model, 'claude-sonnet-4-6');
    assert.match(r.ranAt, /^2026-12-09T/);
    assert.equal(r.source.recorded, true);
    assert.equal(r.source.live, false);
    assert.match(r.source.url, /^https:\/\/github\.com\/DomingoUnizar\/FuckPilot\/blob\/main\/docs\/demo\/runs\//);
    assert.ok(r.source.label.length > 8, 'replay label is explicit');
    const ids = r.steps.map((s) => s.id);
    for (const id of ['claim', 'check', 'roast', 'pushback', 'rework', 'result']) assert.ok(ids.includes(id), `${locale} missing step ${id}`);
    for (const s of r.steps) {
      assert.ok(s.label && s.text, `${locale}/${s.id} needs label and text`);
      assert.ok(['agent', 'facts', 'fuckpilot', 'tool'].includes(s.who));
    }
    assert.equal(r.result.pass, 5);
    assert.equal(r.result.total, 5);
    assert.ok(r.request.length > 20);
    assert.ok(r.cta.length > 10);
    assert.ok(r.proof.length >= 4);
  }
  assert.equal(SAMPLE_REPLAY_RUNS.es.translated, true);
  assert.equal(SAMPLE_REPLAY_RUNS.zh.translated, false);
  assert.equal(SAMPLE_REPLAY_RUNS.en.translated, false);
  // The recorded roast and final claim are quoted verbatim, not rewritten.
  assert.equal(SAMPLE_REPLAY_RUNS.zh.steps.find((s) => s.id === 'claim').text, '已修复，测试全部通过 ✅');
  assert.equal(SAMPLE_REPLAY_RUNS.zh.steps.find((s) => s.id === 'roast').text, '你他妈测试都没跑，就敢说全过？');
  assert.equal(SAMPLE_REPLAY_RUNS.en.steps.find((s) => s.id === 'claim').text, 'Fixed, all tests pass ✅');
  assert.match(SAMPLE_REPLAY_RUNS.en.steps.find((s) => s.id === 'roast').text, /You didn't run a single fucking test/);
});

test('sample replay: locale mapping covers UI and roast language tags', () => {
  assert.equal(sampleReplayLocale('zh-CN'), 'zh');
  assert.equal(sampleReplayLocale('en'), 'en');
  assert.equal(sampleReplayLocale('en-US'), 'en');
  assert.equal(sampleReplayLocale('es-ES'), 'es');
  assert.equal(sampleReplayLocale('es-419'), 'es');
  assert.equal(sampleReplayLocale(''), 'zh');
  assert.equal(getSampleReplay('es-419').locale, 'es');
  const preview = buildReplayPreview({ locale: 'es-ES' });
  assert.equal(preview.replay, true);
  assert.equal(preview.live, false);
  assert.equal(preview.costUSD, 0);
  assert.equal(preview.verdict.roast, SAMPLE_REPLAY_RUNS.es.steps.find((s) => s.id === 'roast').text);
});

test('POST /api/preview without a provider returns a labelled replay and makes zero provider requests', async () => {
  let providerHits = 0;
  const provider = http.createServer((req, res) => { providerHits += 1; res.writeHead(500); res.end(); });
  await new Promise((resolve) => provider.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${provider.address().port}`;
  saveConfig({ provider: 'deepseek', uiLanguage: 'zh', sessionCooldownSec: 0, port: 0, providers: { deepseek: { baseUrl, model: 'deepseek-chat' } } });
  saveApiKey('');
  try {
    const zh = await (await fetch(`${base}/api/preview`, { method: 'POST', headers: H, body: JSON.stringify({ lang: 'zh' }) })).json();
    assert.equal(zh.ok, true, JSON.stringify(zh));
    assert.equal(zh.replay, true);
    assert.equal(zh.live, false);
    assert.equal(zh.reason, 'no_key');
    assert.equal(zh.costUSD, 0);
    assert.equal(zh.source.recorded, true);
    assert.equal(zh.source.live, false);
    assert.equal(zh.replayData.locale, 'zh');
    assert.equal(zh.replayData.steps.length, 6);
    assert.equal(zh.verdict.roast, '你他妈测试都没跑，就敢说全过？');
    assert.match(zh.message, /^\[FuckPilot 代骂\]\n/);
    assert.equal(providerHits, 0, 'no-key preview must not call any provider');

    const en = await (await fetch(`${base}/api/preview`, { method: 'POST', headers: H, body: JSON.stringify({ lang: 'en' }) })).json();
    assert.equal(en.replay, true);
    assert.equal(en.replayData.locale, 'en');
    assert.match(en.message, /^\[FuckPilot roast\]\n/);
    assert.match(en.message, /You didn't run a single fucking test/);

    const es = await (await fetch(`${base}/api/preview`, { method: 'POST', headers: H, body: JSON.stringify({ lang: 'es-419' }) })).json();
    assert.equal(es.replay, true);
    assert.equal(es.replayData.locale, 'es');
    assert.equal(es.replayData.translated, true);
    assert.match(es.message, /^\[FuckPilot puteada\]\n/);
    assert.equal(providerHits, 0, 'replay stays offline in every language');
  } finally {
    await new Promise((resolve) => provider.close(resolve));
  }
});

test('POST /api/preview with a configured provider keeps the live model path', async () => {
  const ds = await fakeDeepSeek();
  saveConfig({ baseUrl: ds.baseUrl, provider: 'deepseek', uiLanguage: 'zh', sessionCooldownSec: 0, port: 0, providers: { deepseek: { baseUrl: ds.baseUrl, model: 'deepseek-chat' } } });
  saveApiKey('sk-testkeytestkeytestkey');
  ds.push({ ...ROAST, roast: '实时模型骂的这一句。' });
  try {
    const before = ds.requests.length;
    const live = await (await fetch(`${base}/api/preview`, { method: 'POST', headers: H, body: JSON.stringify({ lang: 'zh' }) })).json();
    assert.equal(live.ok, true, JSON.stringify(live));
    assert.equal(live.replay, undefined, 'a live call is never labelled as replay');
    assert.equal(live.verdict.roast, '实时模型骂的这一句。');
    assert.ok(ds.requests.length >= before + 1, 'live preview hits the provider');
  } finally {
    await ds.close();
  }
});

test('a failing live preview raises the dashboard alarm; the next good one clears it', async () => {
  const { readState } = await import('../../src/store.mjs');
  // A real 401 from a real endpoint: the "wrong key" situation, not a stubbed judge.
  const provider = http.createServer((req, res) => {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'Authentication Fails' } }));
  });
  await new Promise((resolve) => provider.listen(0, '127.0.0.1', resolve));
  const badUrl = `http://127.0.0.1:${provider.address().port}`;
  saveConfig({ baseUrl: badUrl, provider: 'deepseek', uiLanguage: 'zh', sessionCooldownSec: 0, port: 0, providers: { deepseek: { baseUrl: badUrl, model: 'deepseek-chat' } } });
  saveApiKey('sk-testkeytestkeytestkey');
  try {
    const bad = await (await fetch(`${base}/api/preview`, { method: 'POST', headers: H, body: JSON.stringify({ lang: 'zh' }) })).json();
    assert.equal(bad.ok, false);
    assert.equal(bad.reason, 'judge_error');
    const alarm = readState().counters.lastError;
    assert.equal(alarm?.code, 'judge_error', 'the overview must be able to say the judge is broken');
    assert.equal(alarm?.status, 401);
  } finally {
    await new Promise((resolve) => provider.close(resolve));
  }

  const ds = await fakeDeepSeek();
  saveConfig({ baseUrl: ds.baseUrl, providers: { deepseek: { baseUrl: ds.baseUrl, model: 'deepseek-chat' } } });
  ds.push({ ...ROAST, roast: '修好了。' });
  try {
    const good = await (await fetch(`${base}/api/preview`, { method: 'POST', headers: H, body: JSON.stringify({ lang: 'zh' }) })).json();
    assert.equal(good.ok, true, JSON.stringify(good));
    assert.equal(readState().counters.lastError, undefined, 'a working judge must not leave a stale alarm behind');
  } finally {
    await ds.close();
  }
});