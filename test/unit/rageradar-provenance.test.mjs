// Source traceability for every RageRadar platform: canonical original URLs, original dates/authors/evidence,
// live link-content consistency before publishing, and a website guard that hides unverified legacy records.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { politeness } from '../../rageradar/http.mjs';
import { run, itemId } from '../../rageradar/run.mjs';
import {
  validateSourceUrl, validAuthor, validPostedAt, validEvidence, rawProvenance,
  verifySourceConsistency, isTraceableRecord,
} from '../../rageradar/provenance.mjs';

politeness.enabled = false;
const now = Date.parse('2026-12-14T10:00:00Z');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rageradar-prov-'));
const env = { RAGERADAR_LLM_URL: 'https://llm.test/v1/chat/completions', RAGERADAR_LLM_KEY: 'k', RAGERADAR_LLM_MODEL: 'm' };

test('provenance: canonical original-post URLs are accepted for every platform; search pages are rejected', () => {
  const good = [
    ['hn', 'https://news.ycombinator.com/item?id=123', '123'],
    ['bluesky', 'https://bsky.app/profile/alice.bsky.social/post/3kabc', 'at://did:plc:abc/app.bsky.feed.post/3kabc'],
    ['cursor-forum', 'https://forum.cursor.com/t/bug-report/123', '123'],
    ['openai-forum', 'https://community.openai.com/t/some-slug/456', '456'],
    ['github', 'https://github.com/owner/repo/issues/7', 'owner/repo#7'],
    ['devto', 'https://dev.to/alice/my-post-123', '123'],
    ['v2ex', 'https://www.v2ex.com/t/42', '42'],
    ['mastodon', 'https://mastodon.social/@alice/99', '99'],
    ['bilibili', 'https://www.bilibili.com/video/BV1aaaaaaaaa', 'BV1aaaaaaaaa'],
    ['reddit', 'https://www.reddit.com/r/ClaudeCode/comments/abc123/title/', 'abc123'],
    ['x', 'https://x.com/devuser/status/12345', '12345'],
    ['youtube', 'https://www.youtube.com/watch?v=ytHigh00001', 'ytHigh00001'],
  ];
  for (const [source, url, id] of good) assert.equal(validateSourceUrl(source, url, id).ok, true, `${source} canonical URL`);

  const bad = [
    ['google', 'https://www.google.com/search?q=claude+code', '1'],
    ['hn', 'https://hn.algolia.com/?query=claude', '123'],
    ['hn', 'https://news.ycombinator.com/item?id=999', '123'],
    ['reddit', 'https://www.reddit.com/search/?q=claude', 'abc123'],
    ['x', 'https://x.com/search?q=claude', '12345'],
    ['x', 'https://x.com/i/web/status/12345', '12345'],
    ['x', 'https://x.com/devuser/status/999', '12345'],
    ['youtube', 'https://www.youtube.com/results?search_query=claude', 'ytHigh00001'],
    ['bilibili', 'https://search.bilibili.com/all?keyword=claude', 'BV1aaaaaaaaa'],
    ['devto', 'https://dev.to/alice', '123'],
    ['github', 'https://github.com/owner/repo/issues/7', 'owner/repo#8'],
    ['reddit', 'http://www.reddit.com/r/x/comments/abc123/title/', 'abc123'],
  ];
  for (const [source, url, id] of bad) assert.equal(validateSourceUrl(source, url, id).ok, false, `reject ${source} ${url}`);
});

test('provenance: author, original time and verbatim evidence are mandatory', () => {
  assert.equal(validAuthor('alice'), true);
  for (const author of ['', '   ', '[deleted]', 'unknown', 'anonymous', 'line\nbreak']) assert.equal(validAuthor(author), false);
  assert.equal(validPostedAt('2026-07-01T00:00:00Z', now).ok, true);
  assert.equal(validPostedAt('2027-01-01T00:00:00Z', now).ok, false);
  assert.equal(validPostedAt('not-a-date', now).ok, false);
  assert.equal(validEvidence('Claude Code said all tests pass, but it had commented out the failing test and hardcoded the expected value.'), true);
  assert.equal(validEvidence('too short'), false);

  const base = {
    source: 'hn', sourceId: '123', url: 'https://news.ycombinator.com/item?id=123', author: 'alice',
    postedAt: '2026-07-01T00:00:00Z', title: '', text: 'Claude Code said all tests pass, but it had commented out the failing test and hardcoded the expected value.',
  };
  assert.equal(rawProvenance(base, now).ok, true);
  assert.ok(rawProvenance({ ...base, author: '' }, now).issues.includes('author'));
  assert.ok(rawProvenance({ ...base, url: 'https://hn.algolia.com/' }, now).issues.includes('link:not_canonical'));
  assert.ok(rawProvenance({ ...base, postedAt: '2030-01-01T00:00:00Z' }, now).issues.includes('postedAt'));
});

test('provenance: live check must confirm url, author, date and evidence text', () => {
  const record = {
    source: 'hn', sourceId: '123', url: 'https://news.ycombinator.com/item?id=123', author: 'alice',
    postedAt: '2026-07-01T00:00:00Z', lang: 'en',
    quote: { text: 'Claude Code said all tests pass, but it had commented out the failing test and hardcoded the expected value.' },
  };
  const live = {
    alive: true, url: 'https://news.ycombinator.com/item?id=123', author: 'alice',
    postedAt: '2026-07-01T00:02:00Z', title: '', text: 'Claude Code said all tests pass, but it had commented out the failing test and hardcoded the expected value. What a mess.',
  };
  assert.equal(verifySourceConsistency(record, live, { nowMs: now }).ok, true);
  assert.ok(verifySourceConsistency(record, { ...live, url: 'https://news.ycombinator.com/news' }, { nowMs: now }).issues.some((i) => i.startsWith('live_url')));
  assert.ok(verifySourceConsistency(record, { ...live, author: 'bob' }, { nowMs: now }).issues.includes('author_mismatch'));
  assert.ok(verifySourceConsistency(record, { ...live, postedAt: '2026-07-01T01:00:00Z' }, { nowMs: now }).issues.includes('date_mismatch'));
  assert.ok(verifySourceConsistency(record, { ...live, text: 'A completely different story about something else entirely.' }, { nowMs: now }).issues.includes('content_mismatch'));
  assert.ok(verifySourceConsistency(record, { alive: true, url: live.url, author: live.author, postedAt: live.postedAt }, { nowMs: now }).issues.includes('live_content_missing'));

  // Legacy records may adopt a missing author from the live source, but still need matching URL/date/evidence.
  const legacy = { ...record, author: '' };
  assert.equal(verifySourceConsistency(legacy, live, { nowMs: now }).ok, false);
  const adopted = verifySourceConsistency(legacy, live, { nowMs: now, allowMissingAuthor: true });
  assert.equal(adopted.ok, true);
  assert.equal(adopted.author, 'alice');
});

test('provenance: website guard hides legacy or incomplete records', () => {
  const ok = {
    origin: 'external', source: 'hn', sourceId: '123', url: 'https://news.ycombinator.com/item?id=123', author: 'alice',
    postedAt: '2026-07-01T00:00:00Z', quote: { text: 'Claude Code said all tests pass, but it had commented out the failing test and hardcoded the expected value.' },
    checks: { provenance: true },
  };
  assert.equal(isTraceableRecord(ok, now), true);
  assert.equal(isTraceableRecord({ ...ok, checks: {} }, now), false, 'legacy published records without provenance are hidden');
  assert.equal(isTraceableRecord({ ...ok, author: '' }, now), false);
  assert.equal(isTraceableRecord({ ...ok, url: 'https://www.google.com/search?q=x' }, now), false);
  assert.equal(isTraceableRecord({ ...ok, quote: null }, now), false);
  assert.equal(isTraceableRecord({ origin: 'user', id: 'us-1' }, now), true, 'user submissions keep their own labelled path');
});

function modelFetch() {
  return async (url, init) => {
    const { posts } = JSON.parse(JSON.parse(init.body).messages[1].content);
    const results = posts.map((p) => ({
      i: p.i, incident: true, agent: 'claude-code', category: 'destructive',
      evidence: 'Claude Code said all tests pass, but it had commented out the failing test and hardcoded the expected value.',
      specificity: 9, resonance: 9, relevance: 9, virality: 8, privacy_risk: false,
      title: { zh: '它把失败的测试注释掉了', en: 'It commented out the failing test', es: 'Comentó el test que fallaba' },
      summary: { zh: '然后说全部通过。', en: 'Then it said all tests pass.', es: 'Y dijo que todo pasaba.' },
    }));
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ results }) } }] }), { status: 200 });
  };
}

const post = {
  source: 'hn', sourceId: '777', url: 'https://news.ycombinator.com/item?id=777', title: '', community: 'news.ycombinator.com',
  author: 'alice', lang: 'en', postedAt: '2026-12-13T00:00:00Z', engagement: { n: 300 }, links: [],
  text: 'Claude Code said all tests pass, but it had commented out the failing test and hardcoded the expected value.',
};

test('run: live source mismatch rejects the post; unverified content is never published', async () => {
  const variants = [
    ['wrong author', { author: 'bob' }],
    ['search-page link', { url: 'https://news.ycombinator.com/news' }],
    ['changed content', { text: 'This post is now about a completely different topic.' }],
  ];
  for (const [name, over] of variants) {
    const data = tmp();
    const adapters = {
      hn: {
        collect: async () => ({ items: [post], cursor: {} }),
        check: async () => ({ alive: true, engagement: { n: 500 }, url: post.url, author: 'alice', postedAt: post.postedAt, title: '', text: post.text, ...over }),
      },
    };
    const log = await run({ data, model: true, cards: false, site: false, analyze: 5 }, { fetchImpl: modelFetch(), adapters, now: () => now, log: () => {}, env });
    assert.equal(log.counts.published, 0, `${name} must not publish`);
    assert.equal(log.counts.rejected, 1, `${name} is rejected`);
    const feed = JSON.parse(fs.readFileSync(path.join(data, 'feed.en.json'), 'utf8'));
    assert.equal(feed.items.length, 0, `${name} leaves the public feed empty`);
  }

  const data = tmp();
  const adapters = {
    hn: {
      collect: async () => ({ items: [post], cursor: {} }),
      check: async () => ({ alive: true, engagement: { n: 500 }, url: post.url, author: 'alice', postedAt: post.postedAt, title: '', text: post.text }),
    },
  };
  const log = await run({ data, model: true, cards: false, site: false, analyze: 5 }, { fetchImpl: modelFetch(), adapters, now: () => now, log: () => {}, env });
  assert.equal(log.counts.published, 1);
  const record = JSON.parse(fs.readFileSync(path.join(data, 'items', `${itemId('hn', '777')}.json`), 'utf8'));
  assert.equal(record.author, 'alice');
  assert.equal(record.url, post.url);
  assert.equal(record.postedAt, new Date(post.postedAt).toISOString());
  assert.equal(record.checks.provenance, true);
  const feed = JSON.parse(fs.readFileSync(path.join(data, 'feed.en.json'), 'utf8'));
  assert.equal(feed.items[0].author, 'alice');
  assert.equal(feed.items[0].provenance.verified, true);
  assert.equal(feed.items[0].sourceId, '777');
  assert.ok(feed.items[0].quote.text.includes('commented out the failing test'));
});
