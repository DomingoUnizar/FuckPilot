// RageRadar pipeline: pre-filter, dedupe, scoring gates, fact checks, redaction and a full offline run.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { politeness } from '../../rageradar/http.mjs';
import { prefilter } from '../../rageradar/prefilter.mjs';
import { canonicalUrl } from '../../rageradar/dedupe.mjs';
import { fingerprintOf } from '../../rageradar/fingerprint.mjs';
import { openHistory } from '../../rageradar/history.mjs';
import { scoreOf, gates, decide, heat } from '../../rageradar/score.mjs';
import { verifyResult, normalizeResult, titlesOk } from '../../rageradar/analyze.mjs';
import { learn, queries, emptyDiscovery } from '../../rageradar/discover.mjs';
import { run, redactRaw, itemId } from '../../rageradar/run.mjs';
import { redactPublic } from '../../src/redaction.mjs';
import { cardHtml } from '../../rageradar/cards.mjs';

politeness.enabled = false;
const now = Date.parse('2026-12-14T10:00:00Z');
const post = (over = {}) => ({
  source: 'hn', sourceId: '1', url: 'https://news.ycombinator.com/item?id=1', title: '', community: 'news.ycombinator.com', author: 'alice', lang: 'en',
  postedAt: '2026-12-13T10:00:00Z', engagement: { n: 120 }, links: [],
  text: 'Claude Code said all tests pass, but it had commented out the failing test and hardcoded the expected value.',
  ...over,
});

test('pre-filter: keeps agent fails, drops launches, unrelated and stale posts', () => {
  assert.equal(prefilter(post(), { now }).pass, true);
  assert.equal(prefilter(post({ text: 'Our tool launches on Product Hunt tomorrow and fixes what Claude Code broke, we are hiring and offer a discount' }), { now }).reason, 'noise');
  assert.equal(prefilter(post({ text: 'My cat deleted the whole sofa again, this is a disaster for my living room.' }), { now }).reason, 'no_agent');
  assert.equal(prefilter(post({ postedAt: '2026-01-01T00:00:00Z' }), { now }).reason, 'too_old');
  // the Cursor forum implies the agent even when the post does not name it
  const forum = prefilter(post({ source: 'cursor-forum', text: 'The agent deleted my migrations folder and then said everything was fine.' }), { now });
  assert.deepEqual([forum.pass, forum.agents[0]], [true, 'cursor']);
});

test('dedupe: same post, shared story link and cross-posted text are duplicates', () => {
  const h = openHistory(path.join(tmp(), 'history.json'));
  h.put(fingerprintOf(post({ links: ['https://example.com/blog/agent-wiped-db?utm_source=x'] })), { status: 'i', day: 1, id: 'a' });
  const id = (p) => h.match(fingerprintOf(p))?.entry.id || null;
  assert.equal(id(post()), 'a');
  assert.equal(id(post({ source: 'bluesky', sourceId: 'z', url: 'https://bsky.app/x', links: ['https://www.example.com/blog/agent-wiped-db'] })), 'a');
  assert.equal(id(post({ source: 'mastodon', sourceId: 'm', url: 'https://m.social/1', text: `${post().text} Unbelievable.` })), 'a');
  assert.equal(id(post({ source: 'devto', sourceId: 'd', url: 'https://dev.to/x', text: 'Cursor rewrote my entire auth module when I asked it to rename one button label.' })), null);
  assert.equal(canonicalUrl('https://www.Example.com/a/?utm_medium=1#top'), 'example.com/a');
});

test('scoring follows the 30/25/20/15/10 weights and the 80/60 thresholds', () => {
  const s = scoreOf({ specificity: 10, resonance: 10, relevance: 10, virality: 10 }, 1);
  assert.equal(s.total, 100);
  assert.deepEqual([s.specificity, s.resonance, s.relevance, s.virality, s.heat], [30, 25, 20, 15, 10]);
  assert.equal(decide(85, []), 'published');
  assert.equal(decide(85, ['privacy']), 'pool');
  assert.equal(decide(70, []), 'pool');
  assert.equal(decide(59, []), 'rejected');
  assert.ok(heat({ source: 'hn', engagement: { n: 300 } }) > 0.75);
  assert.ok(heat({ source: 'hn', engagement: { n: 0 } }, 50) > 0.75, 'site votes count as heat');
});

test('gates: dead source, privacy, untraceable, invented details and missing translations block publishing', () => {
  const ok = { source: 'hn', checks: { alive: true, evidence: true, numbers: true, privacy: 'clean', provenance: true }, title: { zh: 'a', en: 'b', es: 'c' } };
  assert.deepEqual(gates(ok), []);
  assert.deepEqual(gates({ ...ok, checks: { ...ok.checks, alive: false } }), ['source_gone']);
  assert.deepEqual(gates({ ...ok, checks: { ...ok.checks, privacy: 'risk' } }), ['privacy']);
  assert.deepEqual(gates({ ...ok, checks: { ...ok.checks, evidence: false } }), ['untraceable']);
  assert.deepEqual(gates({ ...ok, checks: { ...ok.checks, numbers: false } }), ['invented_detail']);
  assert.deepEqual(gates({ ...ok, title: { zh: '', en: 'b', es: 'c' } }), ['untranslated']);
  assert.deepEqual(gates({ ...ok, source: 'reddit' }), ['permission_unclear']);
  assert.deepEqual(gates({ ...ok, checks: { ...ok.checks, provenance: false } }), ['unverified_source']);
});

test('fact checks: evidence must be verbatim and numbers must come from the post', () => {
  const item = post({ text: 'Codex ran for 3 hours, burned $40 of credits and then said the migration was done. It was not.' });
  const good = normalizeResult({ incident: true, evidence: 'burned $40 of credits and then said the migration was done', title: { en: 'Codex burned $40 and called it done' }, summary: { en: 'After 3 hours it claimed the migration was done.' } });
  assert.deepEqual(verifyResult(item, good), { evidence: true, numbers: true, titles: false }, 'zh/es titles missing');
  const invented = normalizeResult({ incident: true, evidence: 'Codex deleted the production database', title: { en: 'Codex burned $400' }, summary: { en: 'It ran for 12 hours.' } });
  assert.deepEqual(verifyResult(item, invented), { evidence: false, numbers: false, titles: false });
  // the same figure in other units and languages is not an invented detail
  const big = post({ text: 'Codex launched 826 agents and burned $78,000 in one night without asking.' });
  const converted = normalizeResult({ incident: true, evidence: 'burned $78,000 in one night', title: { zh: 'Codex 一夜烧掉 7.8 万美元', en: 'Codex burned $78k overnight', es: 'Codex quemó 78.000 dólares' }, summary: { zh: '826 个代理', en: '826 agents', es: '826 agentes' } });
  assert.equal(verifyResult(big, converted).numbers, true);
  assert.equal(verifyResult(big, normalizeResult({ incident: true, title: { zh: '烧掉 8 万美元', en: 'x', es: 'x' } })).numbers, false);
  const tail = post({ text: 'Codex ran for 3 hours, burned $40 of credits and then said the migration was done.' });
  const fabricatedTail = normalizeResult({ incident: true, evidence: 'burned $40 of credits and then said the migration was done plus it deleted the whole database without asking' });
  assert.equal(verifyResult(tail, fabricatedTail).evidence, false, 'evidence beyond the verified prefix cannot be invented');
});

test('title gate: headlines in the right language, not bare product names', () => {
  const t = (title) => titlesOk({ title });
  assert.equal(t({ zh: '让它修一个测试，它删了整个测试文件', en: 'Asked to fix one test, it deleted the file', es: 'Le pedí arreglar un test y borró el archivo' }), true);
  assert.equal(t({ zh: 'Codex', en: 'Codex', es: 'Codex' }), false);
  assert.equal(t({ zh: 'Claude Code deletes files', en: 'Claude Code deletes files', es: 'Claude Code borra archivos' }), false, 'zh title must be Chinese');
  assert.equal(t({ zh: '它删了我的文件夹', en: 'Gemini CLI', es: 'Gemini CLI' }), false);
});

test('redaction removes contact details, secrets, paths and handles before anything is stored', () => {
  // built from parts so the release scan does not mistake the fixtures for real secrets
  const email = ['jane', 'corp.com'].join('@');
  const key = ['sk', 'ant', 'api03', 'abcdefghijklmnopqrstuv'].join('-');
  const raw = redactRaw(post({ text: `Thanks @jane_doe — mail me at ${email}, my key ${key} is in C:\\Users\\jane\\proj\\.env` }));
  assert.ok(!raw.text.includes(email) && !raw.text.includes(key));
  assert.doesNotMatch(raw.text, /C:\\Users\\jane|@jane_doe/);
  assert.ok(raw.redactedCount >= 4);
  assert.equal(redactPublic('see https://github.com/x/y', { keepUrl: (u) => u.includes('github.com') }).text, 'see https://github.com/x/y');
});

test('discovery learns phrases with enough support and adds them to the queries', () => {
  let d = emptyDiscovery();
  const incident = { item: post(), analysis: { keywords: ['commented out test'], agent: 'claude-code', tags: [] } };
  d = learn(d, [incident]);
  assert.equal(queries(d).learned.length, 0, 'one sighting is not enough');
  d = learn(d, [incident]);
  assert.ok(queries(d).en.includes('commented out test'));
});

test('share card html escapes content and is branded', () => {
  const html = cardHtml({ id: 'x', origin: 'external', source: 'hn', agent: 'cursor', category: 'destructive', title: { zh: '<b>删库</b>', en: 'x', es: 'x' }, summary: { zh: 's', en: 's', es: 's' } }, 'zh');
  assert.match(html, /&lt;b&gt;删库/);
  assert.match(html, /FuckPilot/);
  assert.match(html, /破防墙/);
});

// ---- full offline run ----

const calls = [];
function fakeModelFetch({ fail = false } = {}) {
  return async (url, init) => {
    if (!String(url).includes('llm.test')) throw new Error(`unexpected network call ${url}`);
    if (fail) return new Response('rate limited', { status: 429 });
    const { messages } = JSON.parse(init.body);
    calls.push(messages[1].content.includes('"stories"') ? 'editor' : 'screen');
    if (messages[1].content.includes('"stories"')) {
      const { stories } = JSON.parse(messages[1].content);
      const results = stories.map((st) => ({ i: st.i, title: { zh: '它把失败的测试注释掉了', en: 'It commented out the failing test', es: 'Comentó el test que fallaba' }, summary: { zh: '然后说全部通过。', en: 'Then it said all tests pass.', es: 'Y dijo que todo pasaba.' } }));
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ results }) } }] }), { status: 200 });
    }
    const { posts } = JSON.parse(messages[1].content);
    const results = posts.map((p) => {
      const isAd = /launch/i.test(p.text);
      const sentence = p.text.split(/(?<=\.)\s/)[0];
      return {
        i: p.i, incident: !isAd, agent: 'claude-code', category: 'fake_tests', evidence: sentence,
        specificity: /weak/.test(p.text) ? 3 : 9, resonance: 9, relevance: 9, virality: 8, privacy_risk: false,
        title: { zh: '它把失败的测试注释掉了', en: 'It commented out the test', es: 'Comentó el test que fallaba' },
        summary: { zh: '然后说全部通过。', en: 'It said all tests pass.', es: 'Y dijo que todo pasaba.' },
        tags: ['tests'], keywords: ['commented out the test'],
      };
    });
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ results }) } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
}

function fakeAdapters({ alive = true, posts, failing = false } = {}) {
  return {
    hn: {
      collect: async () => {
        if (failing) throw new Error('boom');
        return { items: posts, cursor: { since: 1 } };
      },
      check: async (item) => ({ alive, engagement: { n: 400 }, url: item.url, author: item.author, postedAt: item.postedAt, title: '', text: item.fingerprint || item.quote?.text || '' }),
    },
  };
}

const env = { RAGERADAR_LLM_URL: 'https://llm.test/v1/chat/completions', RAGERADAR_LLM_KEY: 'k', RAGERADAR_LLM_MODEL: 'm' };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rageradar-'));
const quiet = () => {};

test('run: publishes strong verified stories, pools weak ones, rejects non-incidents, writes trilingual feeds', async () => {
  const data = tmp();
  const posts = [
    post({ sourceId: '1', text: 'Claude Code said all tests pass. In fact it had commented out the failing test and hardcoded the value.' }),
    post({ sourceId: '2', url: 'https://news.ycombinator.com/item?id=2', text: 'Claude Code broke my build and it was a weak and vague experience overall, honestly no details here.' }),
    post({ sourceId: '3', url: 'https://news.ycombinator.com/item?id=3', text: 'We launch our new Claude Code wrapper today. It deleted nothing and fixed everything for our beta users.' }),
  ];
  const log = await run({ data, model: true, cards: false, site: false, analyze: 10 }, { fetchImpl: fakeModelFetch(), adapters: fakeAdapters({ posts }), now: () => now, log: quiet, env });
  assert.equal(log.counts.published, 1, 'screening, ratings, evidence and copy in one call');
  assert.equal(log.counts.edited, undefined, 'no second call for stories whose copy passed the local checks');
  assert.equal(log.counts.requests, 1);
  assert.equal(log.counts.rejected, 1);
  assert.equal(log.counts.pooled, 1);
  assert.ok(!calls.includes('editor'));
  for (const lang of ['zh', 'en', 'es']) {
    const feed = JSON.parse(fs.readFileSync(path.join(data, `feed.${lang}.json`), 'utf8'));
    assert.equal(feed.items.length, 1);
    assert.equal(feed.items[0].id, itemId('hn', '1'));
    assert.equal(feed.items[0].url, posts[0].url, 'original post link kept');
    assert.ok(feed.items[0].title.length > 0);
    assert.equal(feed.items[0].author, 'alice', 'original author kept');
    assert.equal(feed.items[0].sourceId, '1');
  }
  const record = JSON.parse(fs.readFileSync(path.join(data, 'items', `${itemId('hn', '1')}.json`), 'utf8'));
  assert.equal(record.checks.alive, true);
  assert.equal(record.checks.evidence, true);
  assert.equal(record.checks.provenance, true);
  assert.equal(record.author, 'alice');
  assert.ok(record.score.total >= 80);
  assert.ok(fs.existsSync(path.join(data, 'reports', 'weekly')));
  assert.ok(fs.existsSync(path.join(data, 'runs', 'latest.json')));

  // second run: nothing new is analyzed again (incremental), the feed stays
  const again = await run({ data, model: true, cards: false, site: false, analyze: 10 }, { fetchImpl: fakeModelFetch(), adapters: fakeAdapters({ posts }), now: () => now + 3600000, log: quiet, env });
  assert.equal(again.counts.fresh, 0);
  assert.equal(again.counts.analyzed, 0);
});

test('run: a dead source is never published; model outage keeps posts in the backlog', async () => {
  const data = tmp();
  const posts = [post()];
  const log = await run({ data, model: true, cards: false, site: false, analyze: 10 }, { fetchImpl: fakeModelFetch(), adapters: fakeAdapters({ posts, alive: false }), now: () => now, log: quiet, env });
  assert.equal(log.counts.published, 0);

  const data2 = tmp();
  const outage = await run({ data: data2, model: true, cards: false, site: false, analyze: 10 }, { fetchImpl: fakeModelFetch({ fail: true }), adapters: fakeAdapters({ posts }), now: () => now, log: quiet, env });
  assert.equal(outage.counts.published, 0);
  assert.equal(outage.counts.backlog, 1, 'kept for the next run');
  const recovered = await run({ data: data2, model: true, cards: false, site: false, analyze: 10 }, { fetchImpl: fakeModelFetch(), adapters: fakeAdapters({ posts: [] }), now: () => now + 3 * 3600000, log: quiet, env });
  assert.equal(recovered.counts.published, 1, 'published once the model is back');
});

test('run: a failing source is isolated and paused after repeated failures', async () => {
  const data = tmp();
  let log;
  for (let i = 0; i < 4; i++) {
    log = await run({ data, model: false, cards: false, site: false, analyze: 10 }, { fetchImpl: fakeModelFetch(), adapters: fakeAdapters({ failing: true }), now: () => now + i, log: quiet, env: {} });
    assert.equal(log.sources.hn.ok, false);
  }
  log = await run({ data, model: false, cards: false, site: false, analyze: 10 }, { fetchImpl: fakeModelFetch(), adapters: fakeAdapters({ failing: true }), now: () => now + 9, log: quiet, env: {} });
  assert.match(log.sources.hn.skipped, /paused/);
});

test('run: published items whose source disappears are withdrawn on re-check', async () => {
  const data = tmp();
  const posts = [post()];
  await run({ data, model: true, cards: false, site: false, analyze: 10 }, { fetchImpl: fakeModelFetch(), adapters: fakeAdapters({ posts }), now: () => now, log: quiet, env });
  const later = await run({ data, model: true, cards: false, site: false, analyze: 10 }, { fetchImpl: fakeModelFetch(), adapters: fakeAdapters({ posts: [], alive: false }), now: () => now + 4 * 86400000, log: quiet, env });
  assert.equal(later.counts.gone, 1);
  const feed = JSON.parse(fs.readFileSync(path.join(data, 'feed.en.json'), 'utf8'));
  assert.equal(feed.items.length, 0);
});

test('run: transient re-check anomalies keep the post; only repeated live conflicts withdraw it', async () => {
  const data = tmp();
  const posts = [post()];
  await run({ data, model: true, cards: false, site: false, analyze: 10 }, { fetchImpl: fakeModelFetch(), adapters: fakeAdapters({ posts }), now: () => now, log: quiet, env });
  const runAt = (time, check) => run({ data, model: true, cards: false, site: false, analyze: 10 }, {
    fetchImpl: fakeModelFetch(), now: () => time, log: quiet, env,
    adapters: { hn: { collect: async () => ({ items: [], cursor: {} }), check } },
  });
  const feed = () => JSON.parse(fs.readFileSync(path.join(data, 'feed.en.json'), 'utf8')).items.length;
  const record = () => JSON.parse(fs.readFileSync(path.join(data, 'items', `${itemId('hn', '1')}.json`), 'utf8'));

  let t = now + 4 * 86400000;
  const errored = await runAt(t, async () => { throw new Error('HTTP 429 rate limited'); });
  assert.equal(errored.counts.gone, 0);
  assert.equal(record().status, 'published');
  assert.equal(record().checks.provenance, true);
  assert.equal(feed(), 1, 'rate limit must not hide or withdraw a verified post');

  t += 4 * 86400000;
  const partial = await runAt(t, async () => ({ alive: true, url: post.url, author: 'alice', postedAt: post.postedAt, title: '', text: null }));
  assert.equal(partial.counts.gone, 0);
  assert.equal(record().status, 'published');
  assert.equal(record().checks.provenance, true, 'incomplete API payload is not a content mismatch');
  assert.equal(feed(), 1);

  t += 4 * 86400000;
  const conflict = async () => ({ alive: true, url: post.url, author: 'changed-author', postedAt: post.postedAt, title: '', text: post.text });
  const first = await runAt(t, conflict);
  assert.equal(first.counts.gone, 0, 'first conflict hides but does not withdraw');
  assert.equal(feed(), 0);

  t += 4 * 86400000;
  const second = await runAt(t, conflict);
  assert.equal(second.counts.gone, 1, 'second consecutive conflict confirms withdrawal');
  assert.equal(fs.existsSync(path.join(data, 'items', `${itemId('hn', '1')}.json`)), false, 'withdrawn record is removed from the live store');
  assert.equal(feed(), 0);
});

// ---- model router: free channel first, Workers AI second, then pause ----
import { createRouter, providersFor } from '../../rageradar/model.mjs';
import { LIMITS } from '../../rageradar/config.mjs';

function routerEnv() {
  return {
    RAGERADAR_FREE_URL: 'https://free.test/v1', RAGERADAR_FREE_KEY: 'k', RAGERADAR_FREE_MODEL: 'free-model',
    ACTIONS_ID_TOKEN_REQUEST_URL: 'https://oidc.test/token?x=1', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 't', RAGERADAR_SITE: 'https://site.test',
  };
}
function routerFetch(behaviour) {
  const seen = [];
  const fn = async (url, init) => {
    const u = String(url);
    if (u.startsWith('https://oidc.test')) return new Response(JSON.stringify({ value: 'jwt' }), { status: 200 });
    const host = new URL(u).host;
    seen.push(host);
    const res = behaviour[host]?.(seen.filter((h) => h === host).length) || { status: 200 };
    if (res.status !== 200) return new Response(res.body || 'error', { status: res.status });
    return new Response(JSON.stringify({ model: JSON.parse(init.body).model, choices: [{ message: { content: '{"results":[]}' } }] }), { status: 200 });
  };
  fn.seen = seen;
  return fn;
}

test('router: free channel stops at 100 successes a day, then Workers AI, then everything pauses', async () => {
  const fetchImpl = routerFetch({});
  const budget = { day: 'd', providers: {} };
  const router = createRouter({ providers: providersFor(routerEnv(), fetchImpl), budget });
  for (let i = 0; i < LIMITS.freeOkPerDay; i++) await router.chat([{ role: 'user', content: 'x' }]);
  assert.equal(budget.providers.free.ok, 100);
  assert.equal(router.provider, 'workers-ai');
  await router.chat([{ role: 'user', content: 'x' }]);
  assert.equal(fetchImpl.seen.at(-1), 'site.test');
  budget.providers['workers-ai'].ok = LIMITS.modelCallsPerDay;
  assert.equal(router.exhausted, true);
  await assert.rejects(router.chat([{ role: 'user', content: 'x' }]));
  assert.equal(fetchImpl.seen.length, 101, 'no request once both budgets are used up');
});

test('router: failed tries count toward the 300-attempt cap', async () => {
  const fetchImpl = routerFetch({ 'free.test': () => ({ status: 500 }) });
  const budget = { day: 'd', providers: {} };
  const router = createRouter({ providers: providersFor({ ...routerEnv(), ACTIONS_ID_TOKEN_REQUEST_URL: '' }, fetchImpl), budget });
  for (let i = 0; i < 200; i++) await router.chat([{ role: 'user', content: 'x' }]).catch(() => {});
  assert.equal(budget.providers.free.attempts, LIMITS.freeAttemptsPerDay);
  assert.equal(router.exhausted, true);
  assert.equal(fetchImpl.seen.length, 300);
});

test('router: a billing or auth answer switches the channel off at once (never paid for)', async () => {
  const fetchImpl = routerFetch({ 'free.test': () => ({ status: 402, body: 'insufficient balance, please recharge' }) });
  const budget = { day: 'd', providers: {} };
  const router = createRouter({ providers: providersFor(routerEnv(), fetchImpl), budget });
  await router.chat([{ role: 'user', content: 'x' }]);
  assert.deepEqual(fetchImpl.seen, ['free.test', 'site.test'], 'one try, then the free plan of Workers AI');
  await router.chat([{ role: 'user', content: 'x' }]);
  assert.equal(fetchImpl.seen.filter((h) => h === 'free.test').length, 1);
});

// ---- dynamic batches, partial answers ----
import { learnBatch, sizeFor, BATCHING } from '../../rageradar/batching.mjs';
import { salvageResults } from '../../rageradar/analyze.mjs';

test('batch size: starts at 64 on the free channel, follows output per post, halves on truncation', () => {
  const state = {};
  assert.equal(sizeFor(state, 'free'), 64);
  learnBatch(state, 'free', { size: 64, complete: 64, finish: 'stop', outTokens: 3400 }); // ~53 tokens a post
  assert.equal(sizeFor(state, 'free'), 96, 'grows by half when the answer had room');
  learnBatch(state, 'free', { size: 96, complete: 96, finish: 'stop', outTokens: 5000 });
  assert.equal(sizeFor(state, 'free'), 128, 'never past the measured ceiling');
  learnBatch(state, 'free', { size: 128, complete: 90, finish: 'length', outTokens: 16000 });
  assert.equal(sizeFor(state, 'free'), 64, 'a truncated answer halves the next batch');
  for (let k = 0; k < 6; k++) learnBatch(state, 'free', { size: sizeFor(state, 'free'), complete: sizeFor(state, 'free'), finish: 'stop', outTokens: 150 * sizeFor(state, 'free') });
  const settled = sizeFor(state, 'free');
  assert.ok(settled >= 56 && settled <= 72, `at 150 output tokens a post it settles near 0.6 × 16000 / 150 = 64 (got ${settled})`);
  assert.equal(sizeFor({}, 'workers-ai'), BATCHING['workers-ai'].start);
});

test('a truncated answer still yields every complete entry', () => {
  const text = '{"results":[{"i":0,"incident":false},{"i":1,"incident":true,"evidence":"x","title":{"en":"a \\"quoted\\" }"}},{"i":2,"incident":tr';
  assert.deepEqual(salvageResults(text).map((r) => r.i), [0, 1]);
});

test('run: posts missing from an answer are retried alone, the rest is not sent again', async () => {
  const data = tmp();
  const stories = ['Claude Code deleted my migrations folder and then said the build was green.', 'Cursor rewrote the whole auth module when asked to rename one button label.', 'Codex burned through all my credits looping on the same failing lint rule.', 'Copilot hardcoded the expected value so the broken parser test would pass.'];
  const posts = stories.map((text, n) => post({ sourceId: String(n), url: `https://news.ycombinator.com/item?id=${n}`, text }));
  const sent = [];
  const fetchImpl = async (url, init) => {
    const { posts: batch } = JSON.parse(JSON.parse(init.body).messages[1].content);
    sent.push(batch.length);
    // first answer drops the last post (as if truncated); later answers are complete
    const keep = sent.length === 1 ? batch.slice(0, -1) : batch;
    const results = keep.map((p) => ({ i: p.i, incident: false }));
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ results }) }, finish_reason: sent.length === 1 ? 'length' : 'stop' }], usage: { completion_tokens: 100 } }), { status: 200 });
  };
  const log = await run({ data, model: true, cards: false, site: false, analyze: 10 }, { fetchImpl, adapters: fakeAdapters({ posts }), now: () => now, log: quiet, env });
  assert.deepEqual(sent, [4, 1], 'one call for the batch, one for the missing post only');
  assert.equal(log.counts.analyzed, 4);
  assert.equal(log.counts.requests, 2);
});
