// Long-term dedupe and idempotency of RageRadar: cross-day, cross-platform, cross-language, similar fails of
// different users, backlog, interrupted and repeated runs. Deterministic, no network, no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { politeness } from '../../rageradar/http.mjs';
import { run, itemId } from '../../rageradar/run.mjs';
import { anchors, identityLinks, fingerprintOf, relation, sameEvent, simhash, hamming } from '../../rageradar/fingerprint.mjs';
import { openHistory } from '../../rageradar/history.mjs';

politeness.enabled = false;
const DAY = 86400000;
const T0 = Date.parse('2026-12-14T10:00:00Z');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rr-dedupe-'));
const env = { RAGERADAR_LLM_URL: 'https://llm.test/v1/chat/completions', RAGERADAR_LLM_KEY: 'k', RAGERADAR_LLM_MODEL: 'm' };

const canonical = (source, id) => {
  if (source === 'hn') return { sourceId: id, url: `https://news.ycombinator.com/item?id=${id}` };
  if (source === 'v2ex') return { sourceId: id, url: `https://www.v2ex.com/t/${id}` };
  if (source === 'mastodon') return { sourceId: id, url: `https://mastodon.social/@alice/${id}` };
  if (source === 'bluesky') return { sourceId: `at://did:plc:test/app.bsky.feed.post/${id}`, url: `https://bsky.app/profile/test.bsky.social/post/${id}` };
  if (source === 'github') return { sourceId: `acme/app#${id}`, url: `https://github.com/acme/app/issues/${id}` };
  return { sourceId: id, url: `https://forum.cursor.com/t/topic/${id}` };
};
const post = (source, sourceId, text, over = {}) => ({
  source, ...canonical(source, sourceId), title: '', community: source, author: 'alice', lang: 'en',
  postedAt: '2026-12-13T10:00:00Z', engagement: { n: 300 }, links: [], text, ...over,
});

// fake model: every post is an incident; title/summary echo the start of the post so different stories differ
function model() {
  const seen = [];
  const fetchImpl = async (url, init) => {
    const { messages } = JSON.parse(init.body);
    const { posts } = JSON.parse(messages[1].content);
    seen.push(posts.length);
    const results = posts.map((p) => {
      const first = p.text.split(/(?<=\.)\s/)[0];
      const gist = first.replace(/[^\w\s$,.]/g, '').slice(0, 80);
      return {
        i: p.i, incident: true, agent: /cursor/i.test(p.text) ? 'cursor' : 'claude-code', category: 'destructive', evidence: first,
        specificity: 9, resonance: 9, relevance: 9, virality: 8, privacy_risk: false,
        title: { zh: '智能体把文件删光了', en: `Agent wiped files: ${gist.slice(0, 40)}`, es: 'El agente borró los archivos' },
        summary: { zh: '它删了文件还说没事。', en: gist, es: 'Borró archivos y dijo que todo iba bien.' },
      };
    });
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ results }) }, finish_reason: 'stop' }], usage: { completion_tokens: 50 } }), { status: 200 });
  };
  fetchImpl.calls = seen;
  return fetchImpl;
}

// adapters for several sources; `feed` maps source → posts returned this run
const adapters = (feed, { alive = true } = {}) => Object.fromEntries(['hn', 'bluesky', 'v2ex', 'mastodon', 'github'].map((id) => [id, {
  collect: async () => ({ items: feed[id] || [], cursor: {} }),
  check: async (item) => ({ alive, engagement: { n: 300 }, url: item.url, author: item.author, postedAt: item.postedAt, title: '', text: item.fingerprint || item.quote?.text || '' }),
}]));

const go = (data, feed, at, fetchImpl, extra = {}) => run({ data, model: true, cards: false, site: false, analyze: 50 }, { fetchImpl, adapters: adapters(feed), now: () => at, log: () => {}, env, ...extra });
const feedOf = (data) => JSON.parse(fs.readFileSync(path.join(data, 'feed.en.json'), 'utf8')).items;

const STORY_EN = 'Claude Code ran rm -rf on my build folder and wiped 2,146 files from the release branch v2.1.111. Then it said the cleanup was done and the tests in deploy.yml were green.';
const STORY_ZH = 'Claude Code 在 release 分支 v2.1.111 上执行了 rm -rf，一下删掉 2,146 个文件，还说 deploy.yml 里的测试全绿，清理完成。太离谱了，彻底破防。';
const OTHER_USER = 'Cursor deleted my whole components folder while renaming one button and then claimed everything still compiled fine, which was a lie.';
const OTHER_USER2 = 'Cursor deleted the migrations directory during a small refactor and insisted the database was untouched, but staging was broken.';

// ---- fingerprints ----

test('fingerprints: anchors survive translation, docs links do not identify events', () => {
  const en = anchors(STORY_EN);
  const zh = anchors(STORY_ZH);
  assert.ok(en.filter((a) => zh.includes(a)).length >= 3, 'number, version, command and file are shared');
  assert.deepEqual(anchors('Codex burned $78,000 overnight'), anchors('Codex 一夜烧掉 7.8万美元'));
  assert.deepEqual(identityLinks(['https://docs.anthropic.com/en/docs/claude-code/settings', 'https://github.com/anthropics/claude-code', 'https://cursor.com/pricing']), []);
  assert.equal(identityLinks(['https://github.com/anthropics/claude-code/issues/123', 'https://news.ycombinator.com/item?id=9']).length, 2);
});

test('fingerprints: cross-post, cross-language and similar-but-different are told apart', () => {
  const a = fingerprintOf(post('hn', '1', STORY_EN));
  const zh = fingerprintOf(post('v2ex', '2', STORY_ZH, { lang: 'zh' }));
  const copy = fingerprintOf(post('mastodon', '3', `${STORY_EN} Unreal.`));
  const linking = fingerprintOf(post('bluesky', '4', 'Look at this mess, wow.', { links: ['https://news.ycombinator.com/item?id=1'] }));
  const u1 = fingerprintOf(post('hn', '5', OTHER_USER));
  const u2 = fingerprintOf(post('github', '6', OTHER_USER2));
  assert.equal(relation(zh, a, { agentsA: ['claude-code'], agentsB: ['claude-code'] }), 'cross-language');
  assert.equal(relation(copy, a), 'cross-post');
  assert.equal(relation(linking, a), 'cross-post');
  assert.equal(relation(u1, u2, { agentsA: ['cursor'], agentsB: ['cursor'] }), null, 'two users, two incidents');
  // after analysis: same wording but nothing specific in common → related, never merged
  const s = simhash('Cursor deleted a folder and claimed it was fine during a small refactor');
  assert.equal(sameEvent({ agent: 'cursor', summarySim: s, anchors: [] }, { agent: 'cursor', summarySim: s, anchors: [] }), 'related');
  assert.equal(sameEvent({ agent: 'cursor', summarySim: s, anchors: ['a1', 'a2', 'a3'] }, { agent: 'cursor', summarySim: s, anchors: ['a1', 'a2'] }), 'same');
  assert.ok(hamming(simhash(STORY_EN), simhash(`${STORY_EN} Unreal.`)) <= 4);
});

test('history: persists across restarts and keeps the seen-set for 400 days', () => {
  const dir = tmp();
  const file = path.join(dir, 'history.json');
  const h = openHistory(file);
  const f = fingerprintOf(post('hn', '1', STORY_EN));
  h.markSeen(f.key, 100);
  h.put(f, { status: 'i', day: 100, agents: ['claude-code'], id: 'rr-x' });
  h.save(file, 300);
  const again = openHistory(file);
  assert.equal(again.hasSeen(f.key), true);
  assert.equal(again.match(fingerprintOf(post('mastodon', '9', `${STORY_EN} Unreal.`))).entry.id, 'rr-x');
  again.save(file, 501);
  assert.equal(openHistory(file).hasSeen(f.key), false, 'seen-set pruned after 400 days');
  assert.equal(openHistory(file).get(f.key).id, 'rr-x', 'fingerprints are kept');
});

// ---- runs ----

test('cross-day: a post seen months ago is not analyzed or published again, even after its record was pruned', async () => {
  const data = tmp();
  const m = model();
  await go(data, { hn: [post('hn', '1', STORY_EN)] }, T0, m);
  assert.deepEqual(m.calls, [1]);
  // simulate pruning of the working records (expired items, old rejected list, old seen-set)
  const db = JSON.parse(fs.readFileSync(path.join(data, 'db.json'), 'utf8'));
  db.items = [];
  fs.writeFileSync(path.join(data, 'db.json'), JSON.stringify(db));
  const later = await go(data, { hn: [post('hn', '1', STORY_EN, { postedAt: new Date(T0 + 89 * DAY).toISOString() })] }, T0 + 90 * DAY, m);
  assert.equal(later.counts.fresh, 0);
  assert.deepEqual(m.calls, [1], 'no second model call');
});

test('cross-platform: a repost and a post linking to the story join the event instead of being analyzed', async () => {
  const data = tmp();
  const m = model();
  const log = await go(data, {
    hn: [post('hn', '1', STORY_EN)],
    mastodon: [post('mastodon', '2', `${STORY_EN} Unreal.`)],
    bluesky: [post('bluesky', '3', 'Claude Code wiped a release branch and said it was done. Brutal thread.', { links: ['https://news.ycombinator.com/item?id=1'] })],
  }, T0, m);
  assert.deepEqual(m.calls, [1], 'one post analyzed, two reposts skipped');
  assert.equal(log.counts.dupKinds['cross-post'], 2);
  const [item] = feedOf(data);
  assert.deepEqual(item.alsoOn.map((r) => r.source).sort(), ['bluesky', 'mastodon']);
});

test('cross-language: a Chinese retelling joins the English story, same run or days later', async () => {
  const data = tmp();
  const m = model();
  await go(data, { hn: [post('hn', '1', STORY_EN)] }, T0, m);
  const log = await go(data, { v2ex: [post('v2ex', '7', STORY_ZH, { lang: 'zh', postedAt: '2026-12-15T10:00:00Z' })] }, T0 + 2 * DAY, m);
  assert.deepEqual(m.calls, [1]);
  assert.equal(log.counts.dupKinds['cross-language'], 1);
  assert.equal(feedOf(data).length, 1);
  assert.equal(feedOf(data)[0].alsoOn[0].kind, 'cross-language');
});

test('similar fails of different users stay separate stories', async () => {
  const data = tmp();
  const m = model();
  const log = await go(data, { hn: [post('hn', '5', OTHER_USER)], github: [post('github', '6', OTHER_USER2)] }, T0, m);
  assert.equal(log.counts.duplicates, 0);
  assert.equal(feedOf(data).length, 2);
});

test('backlog: a queued post takes part in dedupe; its repost is merged, not analyzed', async () => {
  const data = tmp();
  const down = async () => new Response('busy', { status: 503 });
  const first = await go(data, { hn: [post('hn', '1', STORY_EN)] }, T0, down);
  assert.equal(first.counts.backlog, 1);
  const m = model();
  const log = await go(data, { mastodon: [post('mastodon', '2', `${STORY_EN} Unreal.`)] }, T0 + 3 * 3600000, m);
  assert.deepEqual(m.calls, [1], 'only the queued original is analyzed');
  assert.equal(log.counts.dupKinds['cross-post'], 1);
  const [item] = feedOf(data);
  assert.equal(item.id, itemId('hn', '1'));
  assert.equal(item.alsoOn[0].source, 'mastodon');
});

test('interrupted run: answers already paid for are reused, nothing is published twice', async () => {
  const data = tmp();
  const m = model();
  const feed = { hn: [post('hn', '1', STORY_EN)], github: [post('github', '6', OTHER_USER2)] };
  await assert.rejects(go(data, feed, T0, m, { hooks: { afterAnalysis: () => { throw new Error('runner killed'); } } }));
  assert.deepEqual(m.calls, [2]);
  // what the workflow keeps after a failed run: only the analysis cache
  for (const f of fs.readdirSync(data)) if (f !== 'cache') fs.rmSync(path.join(data, f), { recursive: true, force: true });
  const log = await go(data, feed, T0 + 3600000, m);
  assert.deepEqual(m.calls, [2], 'no new model call after the crash');
  assert.equal(log.counts.fromCache, 2);
  assert.equal(feedOf(data).length, 2);
});

test('repeated run: running again on the same input changes nothing and calls nothing', async () => {
  const data = tmp();
  const m = model();
  const feed = { hn: [post('hn', '1', STORY_EN)], mastodon: [post('mastodon', '2', `${STORY_EN} Unreal.`)], github: [post('github', '6', OTHER_USER2)] };
  await go(data, feed, T0, m);
  const before = fs.readFileSync(path.join(data, 'feed.en.json'), 'utf8');
  const again = await go(data, feed, T0, m);
  assert.deepEqual(m.calls, [2]);
  assert.equal(again.counts.fresh, 0);
  assert.equal(fs.readFileSync(path.join(data, 'feed.en.json'), 'utf8'), before);
});

test('post-analysis: a retelling the pre-checks cannot tie is merged once the model has summarized it', async () => {
  const data = tmp();
  const m = model();
  // two languages, only two shared specifics: not enough to merge before analysis, enough after
  const en = 'Claude Code wiped 2,146 files with rm -rf and said it was done.';
  const es = 'Claude Code wiped 2,146 files with rm -rf and said it was done. Increíble, borró todo.';
  await go(data, { hn: [post('hn', '1', en)] }, T0, m);
  const log = await go(data, { mastodon: [post('mastodon', '9', es, { lang: 'es' })] }, T0 + DAY, m);
  assert.equal(feedOf(data).length, 1);
  assert.equal(log.counts.dupKinds['same-event'], 1, 'merged after analysis, not before');
  assert.deepEqual(m.calls, [1, 1], 'the retelling did cost one analysis: the price of not merging blindly');
});

test('cross-language in the same run: only one of the two is analyzed', async () => {
  const data = tmp();
  const m = model();
  await go(data, { hn: [post('hn', '1', STORY_EN)], v2ex: [post('v2ex', '7', STORY_ZH, { lang: 'zh' })] }, T0, m);
  assert.deepEqual(m.calls, [1]);
  assert.equal(feedOf(data).length, 1);
});

test('a repost of a rejected post is not analyzed again', async () => {
  const data = tmp();
  const calls = [];
  const no = async (url, init) => { const { posts } = JSON.parse(JSON.parse(init.body).messages[1].content); calls.push(posts.length); return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ results: posts.map((p) => ({ i: p.i, incident: false })) }) } }] }), { status: 200 }); };
  await go(data, { hn: [post('hn', '1', STORY_EN)] }, T0, no);
  const log = await go(data, { mastodon: [post('mastodon', '2', `${STORY_EN} Unreal.`)] }, T0 + 40 * DAY, no);
  assert.deepEqual(calls, [1]);
  assert.equal(log.counts.dupKinds['cross-post'], 1);
});

test('bug-report boilerplate (versions, OS, dates) never makes two different reports look alike', () => {
  const env = (v) => `\nVersion: ${v} (user setup)\nVSCode Version: 1.105.1\nDate: 2026-04-19T19:33:58.189Z\nElectron: 39.8.1\nChromium: 142.0.7444.265\nNode.js: 22.22.1\nOS: Windows_NT x64 10.0.19045`;
  const a = fingerprintOf(post('cursor-forum', '1', `The agent prompt box swallows my backspace key and retypes old text.${env('3.1.17')}`));
  const b = fingerprintOf(post('cursor-forum', '2', `模型自己编了一段 user_query 当成我的输入去执行。${env('3.5.33')}`, { lang: 'zh' }));
  assert.equal(relation(a, b, { agentsA: ['cursor'], agentsB: ['cursor'] }), null);
  assert.equal(a.anchors.length, 0, 'environment block is not an anchor');
});
