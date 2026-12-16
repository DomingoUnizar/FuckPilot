// Historical backfill: deterministic six-month plan, resumable tasks in state.json, shared dedupe/scoring/
// publishing, window filtering with the original posting date kept, and budget-exhaustion pause.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { politeness } from '../../rageradar/http.mjs';
import { run, itemId } from '../../rageradar/run.mjs';
import { backfillTasks, backfillWindow, backfillProgress } from '../../rageradar/backfill.mjs';
import { BACKFILL, LIMITS } from '../../rageradar/config.mjs';
import { emptyDiscovery } from '../../rageradar/discover.mjs';
import { isoDay } from '../../rageradar/util.mjs';
import { collect as hnCollect } from '../../rageradar/sources/hn.mjs';
import { collect as blueskyCollect } from '../../rageradar/sources/bluesky.mjs';
import { collect as githubCollect } from '../../rageradar/sources/github.mjs';
import { collect as devtoCollect } from '../../rageradar/sources/devto.mjs';
import { forSite } from '../../rageradar/sources/discourse.mjs';

politeness.enabled = false;
const now = Date.parse('2026-12-14T10:00:00Z');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rageradar-backfill-'));
const quiet = () => {};
const baseArgs = (data, extra = {}) => ({ data, model: true, cards: false, site: false, analyze: 10, sources: null, backfill: false, ...extra });

test('backfill plan: six-month window, deterministic tasks across platforms, agents and failures', () => {
  const win = backfillWindow(now);
  assert.equal(win.until, new Date(now).toISOString());
  assert.equal(Date.parse(win.until) - Date.parse(win.since), BACKFILL.maxAgeDays * 86400000);

  const tasks = backfillTasks();
  assert.ok(tasks.length > 600, `expanded plan has ${tasks.length} tasks`);
  assert.equal(new Set(tasks.map((t) => t.id)).size, tasks.length, 'task ids are unique');
  assert.deepEqual(backfillTasks(), tasks, 'deterministic across calls');
  const sources = new Set(tasks.map((t) => t.source));
  for (const s of ['hn', 'bluesky', 'cursor-forum', 'openai-forum', 'github', 'devto', 'bilibili', 'reddit', 'x', 'youtube']) assert.ok(sources.has(s), `${s} has backfill tasks`);
  assert.ok(!sources.has('v2ex') && !sources.has('mastodon'), 'sources without a history search API are left out');
  assert.ok(!sources.has('zhihu') && !sources.has('xiaohongshu'), 'login-and-signature-only sources are not queried without a public path');
  assert.ok(tasks.some((t) => t.source === 'hn' && t.id === 'hn|en|Claude Code deleted'), 'legacy task ids stay stable for carried-over progress');
  assert.ok(tasks.some((t) => t.source === 'bilibili' && t.lang === 'zh'));
  assert.ok(tasks.some((t) => t.source === 'reddit' && /^subreddit:/.test(t.query)));
  assert.ok(tasks.some((t) => t.source === 'x' && t.lang === 'zh'));
  assert.ok(tasks.some((t) => t.source === 'youtube' && t.lang === 'zh'));
  // Top agent × typical failure combinations come first on the two broad search platforms.
  assert.deepEqual(tasks.slice(0, 2).map((t) => [t.source, t.query]), [['hn', 'Claude Code deleted'], ['hn', 'Claude Code lied']]);
  assert.ok(tasks.some((t) => t.source === 'bluesky' && t.lang === 'zh'));
  assert.ok(tasks.some((t) => t.source === 'bluesky' && t.lang === 'es'));
  assert.deepEqual(backfillProgress({ backfill: { done: { [tasks[0].id]: 'x' } } }, tasks), { total: tasks.length, done: 1, remaining: tasks.length - 1 });
  assert.deepEqual(backfillProgress({}, tasks), { total: tasks.length, done: 0, remaining: tasks.length });
});

test('source adapters: backfill queries carry the date window and engagement ordering', async () => {
  const since = '2026-06-17T10:00:00.000Z';
  const until = '2026-12-14T10:00:00.000Z';
  const ctx = (perSource = BACKFILL.perTask) => ({
    backfill: { since, until },
    queries: { en: ['Claude Code deleted'], zh: [] },
    maxAgeDays: 181,
    perSource,
    request: async (url) => { urls.push(url); return reply(); },
  });
  const urls = [];
  let reply = () => ({ hits: [] });

  await hnCollect(ctx());
  assert.equal(urls.length, 1);
  assert.match(urls[0], /\/api\/v1\/search\?/);
  assert.match(urls[0], /tags=\(story,comment\)/);
  assert.ok(urls[0].includes(`created_at_i>=${Math.floor(Date.parse(since) / 1000)}`));
  assert.ok(urls[0].includes(`created_at_i<=${Math.floor(Date.parse(until) / 1000)}`));
  assert.match(urls[0], /hitsPerPage=30/);

  urls.length = 0; reply = () => ({ posts: [] });
  await blueskyCollect(ctx());
  assert.equal(urls.length, 1);
  assert.match(urls[0], /sort=top/);
  assert.ok(urls[0].includes(`since=${encodeURIComponent(since)}`));
  assert.ok(urls[0].includes(`until=${encodeURIComponent(until)}`));

  urls.length = 0; reply = () => ({ posts: [], topics: [] });
  const forum = forSite('cursor-forum');
  await forum.collect(ctx());
  assert.equal(urls.length, 1, 'one task query, not the whole incremental list');
  const forumQ = decodeURIComponent(urls[0].split('q=')[1]);
  assert.ok(forumQ.includes('after:2026-06-17') && forumQ.includes('before:2026-12-14') && forumQ.includes('order:likes'));

  urls.length = 0; reply = () => ({ items: [] });
  await githubCollect(ctx());
  assert.equal(urls.length, 1);
  const ghQ = decodeURIComponent(urls[0].split('q=')[1].split('&')[0]);
  assert.ok(ghQ.includes('is:issue') && ghQ.includes('created:2026-06-17..2026-12-14'));
  assert.match(urls[0], /sort=reactions/);

  urls.length = 0;
  reply = () => ([
    { id: 1, url: 'https://dev.to/alice/a', title: 'a', description: 'd', published_timestamp: '2026-08-01T00:00:00Z', public_reactions_count: 5, user: { username: 'alice' } },
    { id: 2, url: 'https://dev.to/alice/b', title: 'b', description: 'd', published_timestamp: '2026-01-01T00:00:00Z', public_reactions_count: 5, user: { username: 'alice' } },
    { id: 3, url: 'https://dev.to/alice/c', title: 'c', description: 'd', published_timestamp: '2026-12-01T00:00:00Z', public_reactions_count: 5, user: { username: 'alice' } },
  ]);
  const devto = await devtoCollect({ ...ctx(), queries: { en: ['claude'], zh: [] } });
  assert.equal(urls.length, 1);
  assert.match(urls[0], /tag=claude&per_page=30&top=181/);
  assert.deepEqual(devto.items.map((i) => i.sourceId), ['1', '3'], 'posts outside the six-month window are dropped');
});

function fakeModelFetch() {
  return async (url, init) => {
    if (!String(url).includes('llm.test')) throw new Error(`unexpected network call ${url}`);
    const { posts } = JSON.parse(JSON.parse(init.body).messages[1].content);
    const results = posts.map((p) => ({
      i: p.i, incident: true, agent: 'claude-code', category: 'fake_tests', evidence: p.text.split(/(?<=\.)\s/)[0],
      specificity: 9, resonance: 9, relevance: 9, virality: 8, privacy_risk: false,
      title: { zh: '它把失败的测试注释掉了', en: 'It commented out the failing test', es: 'Comentó el test que fallaba' },
      summary: { zh: '然后说全部通过。', en: 'It said all tests pass.', es: 'Y dijo que todo pasaba.' },
      tags: ['tests'], keywords: ['commented out the test'],
    }));
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ results }) } }] }), { status: 200 });
  };
}

const env = { RAGERADAR_LLM_URL: 'https://llm.test/v1/chat/completions', RAGERADAR_LLM_KEY: 'k', RAGERADAR_LLM_MODEL: 'm' };
const post = (over = {}) => ({
  source: 'hn', sourceId: '424242', url: 'https://news.ycombinator.com/item?id=424242', title: '', community: 'news.ycombinator.com', author: 'alice', lang: 'en',
  postedAt: '2026-07-01T00:00:00Z', engagement: { n: 220 }, links: [],
  text: 'Claude Code said all tests pass, but it had commented out the failing test and hardcoded the expected value.',
  ...over,
});

function backfillAdapters({ postsFor = () => [], failQuery = null } = {}) {
  const calls = [];
  const hn = {
    collect: async (ctx) => {
      const query = ctx.queries.en[0] || ctx.queries.zh[0];
      calls.push({ source: 'hn', query, backfill: typeof ctx.backfill === 'object' ? ctx.backfill : null, cursor: ctx.cursor });
      if (failQuery && query === failQuery) throw new Error('source says no');
      return { items: ctx.backfill ? postsFor(query, ctx) : [], cursor: { since: 77 } };
    },
    check: async (item) => ({ alive: true, engagement: { n: 300 }, url: item.url, author: item.author, postedAt: item.postedAt, title: '', text: item.fingerprint || item.quote?.text || '' }),
  };
  return { adapters: { hn }, calls };
}

test('run: backfill sweep keeps the original posting date, shares the pipeline and resumes by task', async () => {
  const data = tmp();
  const tasks = backfillTasks().filter((t) => t.source === 'hn');
  const total = tasks.length;
  assert.ok(total > BACKFILL.tasksPerRun, 'plan needs more than one run for this test');
  const inside = post();
  const { adapters, calls } = backfillAdapters({
    postsFor: (query) => (query === 'Claude Code deleted' ? [
      inside,
      post({ sourceId: 'old', url: 'https://news.ycombinator.com/item?id=old', postedAt: '2026-01-01T00:00:00Z' }),
      post({ sourceId: 'future', url: 'https://news.ycombinator.com/item?id=future', postedAt: '2026-12-20T00:00:00Z' }),
    ] : []),
  });

  // Run 1: explicit trigger, first batch of tasks.
  const first = await run(baseArgs(data, { backfill: true }), { fetchImpl: fakeModelFetch(), adapters, now: () => now, log: quiet, env });
  assert.equal(first.mode, 'backfill');
  assert.equal(first.backfill.total, total);
  assert.equal(first.backfill.attempted, BACKFILL.tasksPerRun);
  assert.equal(first.backfill.doneThisRun, BACKFILL.tasksPerRun);
  assert.equal(first.backfill.remaining, total - BACKFILL.tasksPerRun);
  assert.equal(first.backfill.stopReason, 'tasks-per-run');
  assert.equal(first.counts.fetched, 1, 'only the post inside the six-month window is kept');
  assert.equal(first.counts.published, 1);
  const state1 = JSON.parse(fs.readFileSync(path.join(data, 'state.json'), 'utf8'));
  assert.equal(state1.backfill.active, true);
  assert.equal(Object.keys(state1.backfill.done).length, BACKFILL.tasksPerRun);
  assert.ok(state1.backfill.since < state1.backfill.until);
  assert.equal(state1.cursors.hn, undefined, 'backfill leaves incremental cursors untouched');
  assert.equal(calls.filter((c) => c.backfill).length, BACKFILL.tasksPerRun);

  // The published record and feed keep the event's original date while publishedAt is the analysis time.
  const record = JSON.parse(fs.readFileSync(path.join(data, 'items', `${itemId('hn', '424242')}.json`), 'utf8'));
  assert.equal(record.postedAt, '2026-07-01T00:00:00.000Z');
  assert.equal(record.publishedAt, new Date(now).toISOString());
  const feed = JSON.parse(fs.readFileSync(path.join(data, 'feed.en.json'), 'utf8'));
  assert.equal(feed.items[0].postedAt, '2026-07-01T00:00:00.000Z');

  // Run 2+: ordinary runs without --backfill resume the active sweep from where it stopped, without repeating
  // finished tasks, and keep going until the expanded plan completes.
  const doneBefore = new Set(calls.map((c) => c.query));
  let completed = null;
  for (let i = 2; i <= 10 && !completed; i++) {
    const next = await run(baseArgs(data), { fetchImpl: fakeModelFetch(), adapters, now: () => now + i * 3600000, log: quiet, env });
    assert.equal(next.mode, 'backfill');
    if (next.backfill.stopReason === 'completed') completed = next;
  }
  assert.ok(completed, 'the plan completes across resumed runs');
  assert.equal(completed.backfill.remaining, 0);
  assert.ok(completed.backfill.doneThisRun > 0);
  const secondQueries = calls.slice(BACKFILL.tasksPerRun).map((c) => c.query);
  assert.ok(secondQueries.length && secondQueries.every((q) => !doneBefore.has(q)), 'finished tasks are not repeated');
  const state2 = JSON.parse(fs.readFileSync(path.join(data, 'state.json'), 'utf8'));
  assert.equal(state2.backfill.active, false);
  assert.ok(state2.backfill.completedAt);
  assert.equal(completed.counts.fresh, 0, 'history dedupe already knows the post from run 1');

  // Once backfill is over, the next ordinary run is incremental again and moves the cursor.
  const third = await run(baseArgs(data), { fetchImpl: fakeModelFetch(), adapters, now: () => now + 20 * 3600000, log: quiet, env });
  assert.equal(third.mode, 'incremental');
  assert.equal(third.backfill, undefined);
  const lastCall = calls.at(-1);
  assert.equal(lastCall.backfill, null);
  const state3 = JSON.parse(fs.readFileSync(path.join(data, 'state.json'), 'utf8'));
  assert.deepEqual(state3.cursors.hn, { since: 77 });
});

test('run: a failing backfill task is retried once, then skipped so the sweep still completes', async () => {
  const data = tmp();
  const tasks = backfillTasks().filter((t) => t.source === 'hn');
  const { adapters, calls } = backfillAdapters({ failQuery: 'Claude Code lied' });
  const first = await run(baseArgs(data, { backfill: true }), { fetchImpl: fakeModelFetch(), adapters, now: () => now, log: quiet, env });
  assert.equal(first.backfill.doneThisRun, BACKFILL.tasksPerRun - 1);
  assert.ok(first.errors.some((e) => e.includes('backfill hn "Claude Code lied"')));
  assert.equal(first.sources.hn.failedTasks, 1);
  const state1 = JSON.parse(fs.readFileSync(path.join(data, 'state.json'), 'utf8'));
  assert.equal(state1.backfill.failed['hn|en|Claude Code lied'], 1);
  assert.equal(state1.backfill.done['hn|en|Claude Code lied'], undefined, 'not marked done after one failed attempt');

  const second = await run(baseArgs(data), { fetchImpl: fakeModelFetch(), adapters, now: () => now + 60000, log: quiet, env });
  assert.equal(calls.filter((c) => c.query === 'Claude Code lied').length, 2, 'second attempt');
  let final = second;
  for (let i = 2; i <= 10 && final.backfill.stopReason !== 'completed'; i++) {
    final = await run(baseArgs(data), { fetchImpl: fakeModelFetch(), adapters, now: () => now + (i + 1) * 60000, log: quiet, env });
  }
  assert.equal(final.backfill.stopReason, 'completed');
  assert.equal(final.backfill.remaining, 0);
  assert.equal(final.backfill.done, tasks.length);
});

test('run: a newly expanded plan carries over finished task ids from the previous sweep', async () => {
  const data = tmp();
  const tasks = backfillTasks().filter((t) => t.source === 'hn');
  const carriedId = tasks[0].id;
  fs.writeFileSync(path.join(data, 'state.json'), JSON.stringify({
    version: 1, cursors: {}, health: {}, discovery: emptyDiscovery(), budget: { day: '', providers: {} },
    backfill: { active: false, completedAt: '2026-12-15T00:00:00Z', since: '2026-06-18T00:00:00Z', until: '2026-12-15T00:00:00Z', done: { [carriedId]: '2026-12-15T00:00:00Z' }, failed: {} },
  }));
  const { adapters, calls } = backfillAdapters();
  const reopened = await run(baseArgs(data, { backfill: true }), { fetchImpl: fakeModelFetch(), adapters, now: () => now, log: quiet, env });
  assert.equal(reopened.mode, 'backfill');
  assert.equal(reopened.backfill.total, tasks.length);
  assert.equal(reopened.backfill.done, 1 + BACKFILL.tasksPerRun, 'carried task plus this run’s new tasks');
  assert.ok(!calls.some((c) => c.query === 'Claude Code deleted'), 'the already-finished query is not fetched again');
  const state = JSON.parse(fs.readFileSync(path.join(data, 'state.json'), 'utf8'));
  assert.ok(state.backfill.done[carriedId]);
  assert.equal(state.backfill.since, backfillWindow(now).since, 'a new sweep uses a fresh six-month window');
});

test('run: backfill pauses when the daily model budget is exhausted and resumes when it resets', async () => {
  const data = tmp();
  const today = isoDay(new Date(now));
  fs.writeFileSync(path.join(data, 'state.json'), JSON.stringify({
    version: 1, cursors: {}, health: {}, discovery: emptyDiscovery(),
    budget: { day: today, providers: { free: { ok: LIMITS.freeOkPerDay, attempts: 0, premium: 0 } } },
  }));
  const { adapters, calls } = backfillAdapters();
  const freeEnv = { RAGERADAR_FREE_URL: 'https://free.test/v1', RAGERADAR_FREE_KEY: 'k', RAGERADAR_FREE_MODEL: 'fm' };
  const noFetch = async (url) => { throw new Error(`no network call expected while paused (${url})`); };

  const paused = await run(baseArgs(data, { backfill: true }), { fetchImpl: noFetch, adapters, now: () => now, log: quiet, env: freeEnv });
  assert.equal(paused.mode, 'backfill');
  assert.equal(paused.backfill.stopReason, 'budget');
  assert.equal(paused.backfill.attempted, 0, 'no source task is fetched with no model capacity');
  assert.equal(paused.backfill.doneThisRun, 0);
  assert.equal(calls.length, 0);
  const state1 = JSON.parse(fs.readFileSync(path.join(data, 'state.json'), 'utf8'));
  assert.equal(state1.backfill.active, true, 'the sweep stays open for tomorrow');
  assert.equal(Object.keys(state1.backfill.done).length, 0);

  // Next UTC day: the budget resets and an ordinary run picks the sweep up again.
  const tomorrow = now + 86400000;
  const resumed = await run(baseArgs(data), { fetchImpl: fakeModelFetch(), adapters, now: () => tomorrow, log: quiet, env });
  assert.equal(resumed.mode, 'backfill');
  assert.equal(resumed.backfill.attempted, BACKFILL.tasksPerRun);
  assert.equal(resumed.backfill.stopReason, 'tasks-per-run');
  assert.ok(calls.length === BACKFILL.tasksPerRun);
  const state2 = JSON.parse(fs.readFileSync(path.join(data, 'state.json'), 'utf8'));
  assert.equal(Object.keys(state2.backfill.done).length, BACKFILL.tasksPerRun);
  assert.notEqual(state2.budget.day, today);
});