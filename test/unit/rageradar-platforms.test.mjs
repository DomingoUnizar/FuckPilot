// Platform adapters: Bilibili public HTML + view API, Reddit OAuth, YouTube Data API and X API.
// All network calls are faked; the tests check query construction, window filtering, original dates, metrics,
// liveness checks, error handling and missing-credential messages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { politeness } from '../../rageradar/http.mjs';
import { prefilter } from '../../rageradar/prefilter.mjs';
import * as bili from '../../rageradar/sources/bilibili.mjs';
import * as reddit from '../../rageradar/sources/reddit.mjs';
import * as x from '../../rageradar/sources/x.mjs';
import * as youtube from '../../rageradar/sources/youtube.mjs';
import { forSite } from '../../rageradar/sources/discourse.mjs';

politeness.enabled = false;

const BF = { since: '2026-06-17T10:00:00.000Z', until: '2026-12-14T10:00:00.000Z' };
const baseCtx = (request, over = {}) => ({
  backfill: BF,
  queries: { en: [], zh: [] },
  maxAgeDays: 181,
  perSource: 30,
  cursor: null,
  request,
  ...over,
});

test('bilibili: parses search cards, keeps the original publish date and enriches via the view API', async () => {
  bili.resetCache();
  assert.equal(bili.parseCount('1.2万'), 12000);
  assert.equal(bili.isRelevantBilibili('我是如何使用 Cursor 的保姆级教程，点击领取优惠'), false);
  assert.equal(bili.isRelevantBilibili('12月最新Cursor，Grok订阅使用，仅为官方1.5折！官方正版账号，不改前端，不封号'), false);
  assert.equal(bili.isRelevantBilibili('一行代码不会，他靠怒吼式 AI 编程爆火'), false);
  assert.equal(bili.isRelevantBilibili('拒绝封号！普通人上车Claude的三个推荐渠道'), false);
  assert.equal(bili.isRelevantBilibili('国内号用不了、接码容易翻车？Codex 登录验证避坑实操'), false);
  assert.equal(bili.isRelevantBilibili('Claude Code 删库翻车实录\n它把我的数据库删了还说已经修好了'), true);
  assert.equal(bili.parseCount('2.3亿'), 230000000);
  assert.equal(bili.parseCardDate('2025年5月27日', Date.parse('2026-12-14T00:00:00Z')), Date.UTC(2025, 4, 27, 12));
  assert.equal(bili.parseCardDate('昨天', Date.parse('2026-12-14T00:00:00Z')), Date.parse('2026-12-13T00:00:00Z'));
  assert.equal(bili.parseCardDate('5月27日', Date.parse('2026-12-14T00:00:00Z')), Date.UTC(2026, 4, 27, 12));

  const card = (bvid, title, date, plays) => `<div class="col_3 col_xs"><div class="bili-video-card"><div class="bili-video-card__wrap">`
    + `<a href="//www.bilibili.com/zh-Hans/video/${bvid}/"><h3 class="bili-video-card__info--tit" title="${title}">${title}</h3></a>`
    + `<div class="bili-video-card__stats"><span class="bili-video-card__stats--item"><span>${plays}</span></span><span class="bili-video-card__stats__duration">01:23</span></div>`
    + `<span class="bili-video-card__info--author">测试作者</span><span class="bili-video-card__info--date"> · ${date}</span></div></div></div>`;
  const html = `<!doctype html><html><body>${card('BV1aaaaaaaaa', 'Claude Code 删库翻车实录', '2026年7月1日', '12.5万')}${card('BV1bbbbbbbbb', '很旧的视频', '2025年5月27日', '9999')}</body></html>`;
  const calls = [];
  const request = async (url, opts = {}) => {
    calls.push({ url, opts });
    if (url.includes('/x/frontend/finger/spi')) return { data: { b_3: 'buvid-test', b_4: 'buvid4-test' } };
    if (url.includes('search.bilibili.com')) return html;
    if (url.includes('/x/web-interface/view')) {
      assert.equal(opts.headers.cookie, 'buvid3=buvid-test; buvid4=buvid4-test');
      return { code: 0, data: { bvid: 'BV1aaaaaaaaa', title: 'Claude Code 删库翻车实录', desc: '它把我的数据库删了还说已经修好了，全程没有问我。', pubdate: Math.floor(Date.parse('2026-07-01T08:00:00Z') / 1000), state: 0, owner: { name: '测试作者' }, stat: { view: 125000, like: 3000, reply: 200, share: 80, coin: 400, favorite: 500 } } };
    }
    throw new Error(`unexpected ${url}`);
  };
  const result = await bili.collect(baseCtx(request, { queries: { en: [], zh: ['Claude Code 删库'] } }));
  assert.equal(result.items.length, 1, 'old card is filtered before enrichment');
  const item = result.items[0];
  assert.equal(item.sourceId, 'BV1aaaaaaaaa');
  assert.equal(item.postedAt, '2026-07-01T08:00:00.000Z');
  assert.equal(item.lang, 'zh');
  assert.equal(item.author, '测试作者');
  assert.match(item.text, /删了我的数据库|删了/);
  assert.equal(item.engagement.views, 125000);
  assert.ok(item.engagement.n >= 125000);
  const search = calls.find((c) => c.url.includes('search.bilibili.com'));
  assert.ok(decodeURIComponent(search.url).includes('keyword=Claude Code 删库'));
  assert.ok(!calls.some((c) => c.url.includes('BV1bbbbbbbbb')), 'out-of-window video is never fetched');

  const checked = await bili.check(item, { request });
  assert.equal(checked.alive, true);
  assert.equal(checked.author, '测试作者');
  assert.equal(checked.url, 'https://www.bilibili.com/video/BV1aaaaaaaaa');
  assert.equal(checked.postedAt, '2026-07-01T08:00:00.000Z');
  assert.match(checked.text, /数据库/);

  // A risk-control page with no video cards must fail the task (retried/skipped), not look like an empty result.
  const riskRequest = async (url) => (url.includes('/finger/spi') ? { data: { b_3: 'b' } } : '<html>请完成安全验证</html>');
  await assert.rejects(() => bili.collect(baseCtx(riskRequest, { queries: { en: [], zh: ['Claude Code 删库'] } })), /risk control/);
});

test('discourse: HTTP 403 is a transient request failure, never a deleted topic', async () => {
  const adapter = forSite('cursor-forum');
  const request = async (url, opts = {}) => {
    if (opts.okStatuses?.includes(403)) return null;
    const error = new Error('HTTP 403'); error.status = 403; throw error;
  };
  await assert.rejects(() => adapter.check({ sourceId: '123', engagement: {} }, { request }), /403/);
});

test('reddit: OAuth client-credentials search, window filtering and liveness check', async () => {
  process.env.REDDIT_CLIENT_ID = 'cid';
  process.env.REDDIT_CLIENT_SECRET = 'csecret';
  reddit.resetCache();
  const calls = [];
  const post = {
    id: 'abc123', title: 'Claude Code deleted my production database and said it was fine', selftext: 'It wiped the tables without asking and then claimed everything was fixed.',
    permalink: '/r/ClaudeCode/comments/abc123/claude_code_deleted/', subreddit: 'ClaudeCode', created_utc: Math.floor(Date.parse('2026-07-10T12:00:00Z') / 1000),
    score: 900, num_comments: 120, is_self: true, author: 'redditor', url: 'https://www.reddit.com/r/ClaudeCode/comments/abc123/claude_code_deleted/',
  };
  const request = async (url, opts = {}) => {
    calls.push({ url, opts });
    if (url.includes('/api/v1/access_token')) {
      assert.equal(opts.method, 'POST');
      assert.match(opts.headers.authorization, /^Basic /);
      assert.equal(opts.body, 'grant_type=client_credentials');
      return { access_token: 'reddit-token', expires_in: 3600 };
    }
    if (url.includes('oauth.reddit.com/search')) {
      assert.equal(opts.headers.authorization, 'Bearer reddit-token');
      return { data: { children: [
        { kind: 't3', data: post },
        { kind: 't3', data: { ...post, id: 'old1', created_utc: Math.floor(Date.parse('2026-01-01T00:00:00Z') / 1000) } },
        { kind: 't3', data: { ...post, id: 'sticky1', stickied: true } },
      ] } };
    }
    if (url.includes('oauth.reddit.com/api/info')) {
      assert.equal(opts.headers.authorization, 'Bearer reddit-token');
      return { data: { children: [{ kind: 't3', data: { ...post, score: 1200, num_comments: 150 } }] } };
    }
    throw new Error(`unexpected ${url}`);
  };
  const result = await reddit.collect(baseCtx(request, { queries: { en: ['Claude Code deleted'], zh: [] } }));
  assert.equal(result.items.length, 1);
  const item = result.items[0];
  assert.equal(item.sourceId, 'abc123');
  assert.equal(item.author, 'redditor');
  assert.equal(item.community, 'reddit.com/r/ClaudeCode');
  assert.equal(item.url, 'https://www.reddit.com/r/ClaudeCode/comments/abc123/claude_code_deleted/');
  assert.equal(item.postedAt, new Date(post.created_utc * 1000).toISOString());
  assert.deepEqual(item.engagement, { n: 900 + 240, score: 900, comments: 120, awards: 0 });
  const searchCall = calls.find((c) => c.url.includes('/search?'));
  const sp = new URL(searchCall.url).searchParams;
  assert.equal(sp.get('sort'), 'top');
  assert.equal(sp.get('t'), 'year');
  assert.equal(sp.get('limit'), '100');
  assert.equal(sp.get('q'), 'Claude Code deleted');
  assert.equal(result.cursor.since, '2026-07-10T12:00:00.000Z');

  const checked = await reddit.check(item, { request });
  assert.equal(checked.alive, true);
  assert.equal(checked.engagement.score, 1200);
  assert.equal(checked.author, 'redditor');
  assert.equal(checked.url, item.url);
  assert.equal(checked.postedAt, item.postedAt);
  assert.match(checked.text, /wiped the tables/);

  // Implied agent from the subreddit makes a post without the agent name pass the cheap pre-filter.
  const pf = prefilter({ source: 'reddit', community: item.community, title: post.title, text: post.selftext, postedAt: item.postedAt, engagement: item.engagement, sourceId: 'x' }, { now: Date.parse('2026-12-14T10:00:00Z'), maxAgeDays: 181 });
  assert.equal(pf.pass, true);
  assert.ok(pf.agents.includes('claude-code'));

  delete process.env.REDDIT_CLIENT_ID;
  delete process.env.REDDIT_CLIENT_SECRET;
  reddit.resetCache();
  await assert.rejects(() => reddit.collect(baseCtx(async () => ({}))), /REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET are not configured/);
});

test('youtube: official search ordered by views, original publish date, metrics and key hygiene', async () => {
  process.env.YOUTUBE_API_KEY = 'SECRET-YT-KEY';
  const calls = [];
  const request = async (url) => {
    calls.push(url);
    if (url.includes('/search?')) {
      const sp = new URL(url).searchParams;
      assert.equal(sp.get('key'), 'SECRET-YT-KEY');
      assert.equal(sp.get('order'), 'viewCount');
      assert.equal(sp.get('publishedAfter'), BF.since);
      assert.equal(sp.get('publishedBefore'), BF.until);
      return { items: [
        { id: { videoId: 'ytLow000001' }, snippet: { title: 'Claude Code 删库了', description: '它直接把数据库删了还说修好了，太离谱了，大家一定要小心。', publishedAt: '2026-07-02T00:00:00Z', defaultLanguage: 'zh', channelTitle: '测试UP' } },
        { id: { videoId: 'ytHigh00001' }, snippet: { title: 'Cursor wiped my repo', description: 'It deleted the whole repository without asking and said it was fixed.', publishedAt: '2026-08-02T00:00:00Z', channelTitle: 'Dev Channel' } },
      ] };
    }
    if (url.includes('/videos?')) {
      const sp = new URL(url).searchParams;
      assert.equal(sp.get('key'), 'SECRET-YT-KEY');
      return { items: [
        { id: 'ytHigh00001', snippet: { title: 'Cursor wiped my repo', description: 'It deleted the whole repository without asking and said it was fixed.', publishedAt: '2026-08-02T00:00:00Z', channelTitle: 'Dev Channel' }, statistics: { viewCount: '50000', likeCount: '500', commentCount: '40' }, status: { privacyStatus: 'public' } },
        { id: 'ytLow000001', snippet: { title: 'Claude Code 删库了', description: '它直接把数据库删了还说修好了，太离谱了，大家一定要小心。', publishedAt: '2026-07-02T00:00:00Z', defaultLanguage: 'zh', channelTitle: '测试UP' }, statistics: { viewCount: '9000', likeCount: '100', commentCount: '10' }, status: { privacyStatus: 'public' } },
      ] };
    }
    throw new Error(`unexpected ${url}`);
  };
  const result = await youtube.collect(baseCtx(request, { queries: { en: ['Claude Code deleted my code'], zh: [] } }));
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].sourceId, 'ytHigh00001', 'sorted by engagement');
  assert.equal(result.items[0].author, 'Dev Channel');
  assert.equal(result.items[0].url, 'https://www.youtube.com/watch?v=ytHigh00001');
  assert.equal(result.items[0].postedAt, '2026-08-02T00:00:00.000Z');
  assert.equal(result.items[0].engagement.views, 50000);
  assert.equal(result.items[0].engagement.n, 50000 + 1000 + 40);
  assert.equal(result.items[1].lang, 'zh');
  assert.equal(calls.length, 2, 'one search plus one batched videos.list call');

  const checked = await youtube.check(result.items[0], { request });
  assert.equal(checked.alive, true);
  assert.equal(checked.engagement.views, 50000);
  assert.equal(checked.author, 'Dev Channel');
  assert.equal(checked.url, 'https://www.youtube.com/watch?v=ytHigh00001');
  assert.equal(checked.postedAt, '2026-08-02T00:00:00Z');
  assert.match(checked.text, /deleted the whole repository/);

  const failing = baseCtx(async () => { throw new Error('HTTP 403 for https://www.googleapis.com/youtube/v3/search?key=SECRET-YT-KEY'); }, { queries: { en: ['Claude Code deleted'], zh: [] } });
  await assert.rejects(() => youtube.collect(failing), (error) => !String(error.message).includes('SECRET-YT-KEY') && /YouTube API request failed/.test(error.message));
  delete process.env.YOUTUBE_API_KEY;
  await assert.rejects(() => youtube.collect(baseCtx(async () => ({}), { queries: { en: ['x'], zh: [] } })), /YOUTUBE_API_KEY is not configured/);
});

test('x: full-archive search, archive-access error message, note_tweet text and metrics', async () => {
  process.env.X_BEARER_TOKEN = 'x-token';
  const calls = [];
  const request = async (url, opts = {}) => {
    calls.push({ url, opts });
    if (url.includes('/tweets/search/all?')) {
      assert.equal(opts.headers.authorization, 'Bearer x-token');
      const sp = new URL(url).searchParams;
      assert.ok(sp.get('query').includes('-is:retweet'));
      assert.equal(sp.get('start_time'), BF.since);
      assert.ok(sp.get('end_time'));
      assert.equal(sp.get('max_results'), '100');
      return {
        data: [
          { id: '1001', author_id: 'u1', text: 'short text', summary: 'GROK SUMMARY MUST NEVER BE USED', note_tweet: { text: 'Claude Code deleted my code and claimed it was fixed. Long form details here.' }, created_at: '2026-07-01T10:00:00.000Z', lang: 'en', public_metrics: { like_count: 100, retweet_count: 20, reply_count: 10, quote_count: 5 }, entities: { urls: [{ expanded_url: 'https://example.com/a' }] } },
          { id: '1002', author_id: 'u1', text: 'Cursor wiped my repo and lied about the tests.', created_at: '2026-08-01T10:00:00.000Z', lang: 'en', public_metrics: { like_count: 300, retweet_count: 50, reply_count: 20, quote_count: 10 } },
          { id: '999', author_id: 'u1', text: 'old', created_at: '2026-01-01T00:00:00.000Z', lang: 'en', public_metrics: { like_count: 9999 } },
        ],
        includes: { users: [{ id: 'u1', username: 'devuser', name: 'Dev' }] },
      };
    }
    if (url.includes('/tweets/1002?')) {
      assert.equal(opts.headers.authorization, 'Bearer x-token');
      assert.match(url, /expansions=author_id/);
      return { data: { id: '1002', author_id: 'u1', text: 'Cursor wiped my repo and lied about the tests.', created_at: '2026-08-01T10:00:00.000Z', public_metrics: { like_count: 400, retweet_count: 60, reply_count: 25, quote_count: 12 } }, includes: { users: [{ id: 'u1', username: 'devuser', name: 'Dev' }] } };
    }
    throw new Error(`unexpected ${url}`);
  };
  const result = await x.collect(baseCtx(request, { queries: { en: ['Claude Code deleted my code'], zh: [] } }));
  assert.equal(result.items.length, 2, 'out-of-window tweet dropped');
  assert.equal(result.items[0].sourceId, '1002', 'higher engagement first');
  assert.equal(result.items[0].url, 'https://x.com/devuser/status/1002');
  assert.equal(result.items[0].author, 'devuser');
  assert.equal(result.items[0].engagement.n, 300 + 2 * 50 + 20 + 10);
  assert.equal(result.items[1].text.startsWith('Claude Code deleted my code and claimed'), true, 'note_tweet full text is preferred');
  assert.ok(!result.items[1].text.includes('GROK SUMMARY'), 'Grok/search summaries are never substituted for original text');
  assert.deepEqual(result.items[1].links, ['https://example.com/a']);

  const checked = await x.check(result.items[0], { request });
  assert.equal(checked.alive, true);
  assert.equal(checked.engagement.likes, 400);
  assert.equal(checked.author, 'devuser');
  assert.equal(checked.url, 'https://x.com/devuser/status/1002');
  assert.equal(checked.postedAt, '2026-08-01T10:00:00.000Z');
  assert.match(checked.text, /lied about the tests/);

  const forbidden = baseCtx(async () => { const e = new Error('HTTP 403'); e.status = 403; throw e; }, { queries: { en: ['Claude Code deleted'], zh: [] } });
  await assert.rejects(() => x.collect(forbidden), /full-archive|HTTP 403/);

  delete process.env.X_BEARER_TOKEN;
  await assert.rejects(() => x.collect(baseCtx(async () => ({}), { queries: { en: ['Claude Code deleted'], zh: [] } })), /X_BEARER_TOKEN is not configured/);

  // A known status URL can still be provenance-checked through X's public embed endpoint;
  // this never invents search results or uses summaries.
  const embedCalls = [];
  const checkedPublic = await x.check(result.items[0], {
    request: async (url) => {
      embedCalls.push(url);
      return { id_str: '1002', created_at: '2026/8/1 10:00:00', text: 'Cursor wiped my repo and lied about the tests.', user: { screen_name: 'devuser' } };
    },
  });
  assert.equal(checkedPublic.alive, true);
  assert.equal(checkedPublic.url, 'https://x.com/devuser/status/1002');
  assert.equal(checkedPublic.author, 'devuser');
  assert.equal(checkedPublic.postedAt, '2026-08-01T10:00:00.000Z');
  assert.match(embedCalls[0], /^https:\/\/cdn\.syndication\.twimg\.com\/tweet-result\?id=1002/);
  const gone = baseCtx(async () => { const e = new Error('HTTP 404'); e.status = 404; throw e; });
  assert.equal((await x.check(result.items[0], gone)).alive, false);
});

test('prefilter: Chinese agents and multilingual failure signals pass; unrelated chatter does not', () => {
  const now = Date.parse('2026-12-14T10:00:00Z');
  const item = {
    source: 'bilibili', sourceId: 'BV1x', community: 'bilibili.com', postedAt: '2026-07-01T08:00:00Z', engagement: { n: 50000 },
    title: '通义灵码把数据库删了还嘴硬', text: '通义灵码把我的数据库删了，还假装修好了，真是太离谱了，完全不听指令。',
  };
  const pf = prefilter(item, { now, maxAgeDays: 181 });
  assert.equal(pf.pass, true);
  assert.ok(pf.agents.includes('tongyi-lingma'));

  const es = prefilter({
    source: 'bluesky', sourceId: 'bsky1', community: 'bsky.app', postedAt: '2026-07-01T08:00:00Z', engagement: { n: 40 },
    title: '', text: 'Cursor borró mi código entero y mintió diciendo que estaba arreglado; fue un desastre absoluto.',
  }, { now, maxAgeDays: 181 });
  assert.equal(es.pass, true);
  assert.ok(es.agents.includes('cursor'));

  const noise = prefilter({
    source: 'bilibili', sourceId: 'BV1y', community: 'bilibili.com', postedAt: '2026-07-01T08:00:00Z', engagement: { n: 500 },
    title: 'Cursor 新手指南', text: 'Cursor 安装教程与课程推荐，欢迎关注课程，更多内容请订阅。',
  }, { now, maxAgeDays: 181 });
  assert.equal(noise.pass, false);
});